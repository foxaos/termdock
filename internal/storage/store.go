package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"termdock/internal/models"
)

const encPrefix = "enc:v1:"

type bootstrapConfig struct {
	DataDir  string `json:"dataDir"`
	Language string `json:"language,omitempty"`
}

type exportEnvelope struct {
	Version     string                    `json:"version"`
	ExportedAt  string                    `json:"exportedAt"`
	Connections []models.ConnectionConfig `json:"connections"`
}

// Store manages persisted SSH, RDP, VNC, and FTP/FTPS connections, UI language,
// and customizable data/cache directory.
type Store struct {
	mu             sync.RWMutex
	defaultDataDir string
	bootstrapFile  string
	dataDir        string
	cacheDir       string
	filePath       string
	language       string
	key            []byte
	legacyKey      []byte
	items          map[string]models.ConnectionConfig
}

func normalizeLanguage(lang string) string {
	l := strings.ToLower(strings.TrimSpace(lang))
	if strings.HasPrefix(l, "en") {
		return "en"
	}
	return "zh"
}

// NewStore initializes a connection store using the configured custom data directory
// (if set in %APPDATA%\TermDock\settings.json) or the default %APPDATA%\TermDock directory.
func NewStore() (*Store, error) {
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		cfgDir = "."
	}
	defaultDir := filepath.Join(cfgDir, "TermDock")
	if err := os.MkdirAll(defaultDir, 0o700); err != nil {
		return nil, fmt.Errorf("create default config directory: %w", err)
	}

	bootstrapFile := filepath.Join(defaultDir, "settings.json")
	activeDir := defaultDir
	lang := "zh"
	if raw, err := os.ReadFile(bootstrapFile); err == nil {
		var bc bootstrapConfig
		if json.Unmarshal(raw, &bc) == nil {
			if strings.TrimSpace(bc.DataDir) != "" {
				activeDir = filepath.Clean(bc.DataDir)
			}
			if strings.TrimSpace(bc.Language) != "" {
				lang = normalizeLanguage(bc.Language)
			}
		}
	}

	if err := ensureDataDirs(activeDir); err != nil {
		// Fall back to default directory if custom drive/path is currently unavailable.
		activeDir = defaultDir
		_ = ensureDataDirs(activeDir)
	}

	s := &Store{
		defaultDataDir: defaultDir,
		bootstrapFile:  bootstrapFile,
		dataDir:        activeDir,
		cacheDir:       filepath.Join(activeDir, "cache"),
		filePath:       filepath.Join(activeDir, "connections.json"),
		language:       lang,
		key:            deriveMachineKey("termdock-portable-machine-key-v2"),
		legacyKey:      deriveMachineKey(defaultDir),
		items:          make(map[string]models.ConnectionConfig),
	}
	if err := s.load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	return s, nil
}

func ensureDataDirs(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.MkdirAll(filepath.Join(dir, "cache"), 0o700)
}

func defaultPortForProtocol(p models.Protocol) int {
	switch p {
	case models.ProtocolSSH:
		return 22
	case models.ProtocolRDP:
		return 3389
	case models.ProtocolVNC:
		return 5900
	default:
		return 21
	}
}

func deriveMachineKey(salt string) []byte {
	host, _ := os.Hostname()
	user := os.Getenv("USERNAME")
	if user == "" {
		user = os.Getenv("USER")
	}
	sum := sha256.Sum256([]byte("termdock-secret-v1|" + host + "|" + user + "|" + salt))
	return sum[:]
}

func encryptWithKey(key []byte, plain string) (string, error) {
	if plain == "" || strings.HasPrefix(plain, encPrefix) {
		return plain, nil
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plain), nil)
	return encPrefix + base64.StdEncoding.EncodeToString(sealed), nil
}

func decryptWithKey(key []byte, cipherText string) (string, bool) {
	if !strings.HasPrefix(cipherText, encPrefix) {
		return cipherText, true
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(cipherText, encPrefix))
	if err != nil {
		return "", false
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", false
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", false
	}
	if len(raw) < gcm.NonceSize() {
		return "", false
	}
	nonce, data := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, data, nil)
	if err != nil {
		return "", false
	}
	return string(plain), true
}

func (s *Store) decrypt(cipherText string) string {
	if plain, ok := decryptWithKey(s.key, cipherText); ok {
		return plain
	}
	if plain, ok := decryptWithKey(s.legacyKey, cipherText); ok {
		return plain
	}
	return ""
}

func (s *Store) decryptSensitiveFields(c *models.ConnectionConfig) {
	c.Password = s.decrypt(c.Password)
	c.Passphrase = s.decrypt(c.Passphrase)
	c.SSHTunnelPass = s.decrypt(c.SSHTunnelPass)
	c.SSHTunnelPassphrase = s.decrypt(c.SSHTunnelPassphrase)
}

func sanitizeConnectionFields(cfg *models.ConnectionConfig, defaultGroup string) {
	cfg.Name = strings.TrimSpace(cfg.Name)
	cfg.Host = strings.TrimSpace(cfg.Host)
	cfg.Username = strings.TrimSpace(cfg.Username)
	cfg.Group = strings.TrimSpace(cfg.Group)
	cfg.PrivateKeyPath = strings.TrimSpace(cfg.PrivateKeyPath)
	cfg.Domain = strings.TrimSpace(cfg.Domain)
	cfg.SSHTunnelConnID = strings.TrimSpace(cfg.SSHTunnelConnID)
	cfg.SSHTunnelHost = strings.TrimSpace(cfg.SSHTunnelHost)
	cfg.SSHTunnelUser = strings.TrimSpace(cfg.SSHTunnelUser)
	cfg.SSHTunnelKeyPath = strings.TrimSpace(cfg.SSHTunnelKeyPath)

	if cfg.Protocol == "" {
		cfg.Protocol = models.ProtocolSSH
	}
	if cfg.Port <= 0 || cfg.Port > 65535 {
		cfg.Port = defaultPortForProtocol(cfg.Protocol)
	}
	if cfg.SSHTunnelPort < 0 || cfg.SSHTunnelPort > 65535 {
		cfg.SSHTunnelPort = 22
	}
	if cfg.Name == "" {
		if cfg.Username != "" {
			cfg.Name = fmt.Sprintf("%s@%s", cfg.Username, cfg.Host)
		} else {
			cfg.Name = fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
		}
	}
	if cfg.Group == "" {
		cfg.Group = defaultGroup
	}
	if cfg.AuthType == "" {
		cfg.AuthType = models.AuthPassword
	}
}

func (s *Store) defaultGroupNameLocked() string {
	if s.language == "en" {
		return "Default"
	}
	return "默认分组"
}

func (s *Store) load() error {
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		return err
	}
	var list []models.ConnectionConfig
	if err := json.Unmarshal(raw, &list); err != nil {
		return fmt.Errorf("parse connections file: %w", err)
	}
	next := make(map[string]models.ConnectionConfig, len(list))
	for _, c := range list {
		s.decryptSensitiveFields(&c)
		next[c.ID] = c
	}
	s.items = next
	return nil
}

func (s *Store) persistLocked() error {
	if err := ensureDataDirs(s.dataDir); err != nil {
		return err
	}
	list := make([]models.ConnectionConfig, 0, len(s.items))
	for _, c := range s.items {
		cp := c
		var err error
		if cp.Password, err = encryptWithKey(s.key, cp.Password); err != nil {
			return err
		}
		if cp.Passphrase, err = encryptWithKey(s.key, cp.Passphrase); err != nil {
			return err
		}
		if cp.SSHTunnelPass, err = encryptWithKey(s.key, cp.SSHTunnelPass); err != nil {
			return err
		}
		if cp.SSHTunnelPassphrase, err = encryptWithKey(s.key, cp.SSHTunnelPassphrase); err != nil {
			return err
		}
		list = append(list, cp)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].Group != list[j].Group {
			return list[i].Group < list[j].Group
		}
		return list[i].Name < list[j].Name
	})
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	tmpPath := s.filePath + ".tmp"
	if err := os.WriteFile(tmpPath, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmpPath, s.filePath)
}

func (s *Store) saveBootstrapLocked() error {
	raw, err := json.MarshalIndent(bootstrapConfig{
		DataDir:  s.dataDir,
		Language: s.language,
	}, "", "  ")
	if err != nil {
		return err
	}
	tmpPath := s.bootstrapFile + ".tmp"
	if err := os.WriteFile(tmpPath, raw, 0o600); err == nil {
		if err := os.Rename(tmpPath, s.bootstrapFile); err == nil {
			return nil
		}
	}
	return os.WriteFile(s.bootstrapFile, raw, 0o600)
}

func (s *Store) settingsLocked() models.AppSettings {
	return models.AppSettings{
		DataDir:         s.dataDir,
		DefaultDataDir:  s.defaultDataDir,
		CacheDir:        s.cacheDir,
		ConnectionsFile: s.filePath,
		Language:        s.language,
	}
}

// GetLanguage returns the persisted UI language ("zh" or "en").
func (s *Store) GetLanguage() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.language == "" {
		return "zh"
	}
	return s.language
}

// SetLanguage updates and persists the UI language ("zh" or "en").
func (s *Store) SetLanguage(lang string) (models.AppSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.language = normalizeLanguage(lang)
	if err := s.saveBootstrapLocked(); err != nil {
		return s.settingsLocked(), fmt.Errorf("保存界面语言设置失败: %w", err)
	}
	return s.settingsLocked(), nil
}

// GetSettings returns the current active data/cache directory and language configuration.
func (s *Store) GetSettings() models.AppSettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.settingsLocked()
}

// SetDataDir switches the data and cache storage directory to newDir.
func (s *Store) SetDataDir(newDir string, migrate bool) (models.AppSettings, error) {
	cleaned := filepath.Clean(strings.TrimSpace(newDir))
	if cleaned == "" || cleaned == "." {
		return models.AppSettings{}, errors.New("请选择有效的目录路径")
	}
	if err := ensureDataDirs(cleaned); err != nil {
		return models.AppSettings{}, fmt.Errorf("无法创建或访问目录 (%s): %w", cleaned, err)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.dataDir = cleaned
	s.cacheDir = filepath.Join(cleaned, "cache")
	s.filePath = filepath.Join(cleaned, "connections.json")

	if err := s.saveBootstrapLocked(); err != nil {
		return models.AppSettings{}, fmt.Errorf("保存目录设置失败: %w", err)
	}

	if migrate {
		if err := s.persistLocked(); err != nil {
			return models.AppSettings{}, fmt.Errorf("迁移连接数据到新目录失败: %w", err)
		}
	} else {
		if err := s.load(); err != nil {
			if errors.Is(err, os.ErrNotExist) {
				s.items = make(map[string]models.ConnectionConfig)
			} else {
				return models.AppSettings{}, err
			}
		}
	}

	return s.settingsLocked(), nil
}

// ResetDataDir restores the data/cache directory to the default OS AppData folder.
func (s *Store) ResetDataDir(migrate bool) (models.AppSettings, error) {
	s.mu.RLock()
	def := s.defaultDataDir
	s.mu.RUnlock()
	return s.SetDataDir(def, migrate)
}

// ExportToFile writes all saved connections to a portable JSON file.
func (s *Store) ExportToFile(filePath string) (int, error) {
	if strings.TrimSpace(filePath) == "" {
		return 0, errors.New("导出路径不能为空")
	}
	list := s.List()
	env := exportEnvelope{
		Version:     "1.2",
		ExportedAt:  time.Now().Format(time.RFC3339),
		Connections: list,
	}
	raw, err := json.MarshalIndent(env, "", "  ")
	if err != nil {
		return 0, fmt.Errorf("序列化连接数据失败: %w", err)
	}
	if err := os.WriteFile(filePath, raw, 0o600); err != nil {
		return 0, fmt.Errorf("写入导出文件失败: %w", err)
	}
	return len(list), nil
}

// ImportFromFile imports connections from a JSON file (supports envelope or raw array).
// mode: "merge" (default) or "replace".
func (s *Store) ImportFromFile(filePath string, mode string) (models.ImportResult, error) {
	if strings.TrimSpace(filePath) == "" {
		return models.ImportResult{}, errors.New("导入文件路径不能为空")
	}
	raw, err := os.ReadFile(filePath)
	if err != nil {
		return models.ImportResult{}, fmt.Errorf("读取导入文件失败: %w", err)
	}

	var incoming []models.ConnectionConfig
	var env exportEnvelope
	if err := json.Unmarshal(raw, &env); err == nil && env.Connections != nil {
		incoming = env.Connections
	} else {
		if err := json.Unmarshal(raw, &incoming); err != nil {
			return models.ImportResult{}, fmt.Errorf("JSON 格式无效，无法解析连接列表: %w", err)
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if mode == "replace" {
		s.items = make(map[string]models.ConnectionConfig)
	}

	now := time.Now().Format(time.RFC3339)
	defaultGroup := s.defaultGroupNameLocked()
	var res models.ImportResult
	for _, cfg := range incoming {
		if strings.TrimSpace(cfg.Host) == "" {
			res.Skipped++
			continue
		}
		// Decrypt if importing directly from a raw encrypted connections.json backup
		s.decryptSensitiveFields(&cfg)
		sanitizeConnectionFields(&cfg, defaultGroup)

		if cfg.ID == "" {
			cfg.ID = uuid.NewString()
		}
		if cfg.CreatedAt == "" {
			cfg.CreatedAt = now
		}
		cfg.UpdatedAt = now

		if _, exists := s.items[cfg.ID]; exists {
			res.Updated++
		} else {
			res.Imported++
		}
		s.items[cfg.ID] = cfg
	}

	res.Total = len(s.items)
	if err := s.persistLocked(); err != nil {
		return models.ImportResult{}, fmt.Errorf("保存导入结果失败: %w", err)
	}
	return res, nil
}

// List returns all saved connections sorted by group and name.
func (s *Store) List() []models.ConnectionConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()

	list := make([]models.ConnectionConfig, 0, len(s.items))
	for _, c := range s.items {
		list = append(list, c)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].Group != list[j].Group {
			return list[i].Group < list[j].Group
		}
		return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name)
	})
	return list
}

// Get retrieves a connection by ID.
func (s *Store) Get(id string) (models.ConnectionConfig, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c, ok := s.items[id]
	return c, ok
}

// Save creates or updates a connection configuration.
func (s *Store) Save(cfg models.ConnectionConfig) (models.ConnectionConfig, error) {
	if strings.TrimSpace(cfg.Host) == "" {
		return models.ConnectionConfig{}, errors.New("主机地址不能为空")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	sanitizeConnectionFields(&cfg, s.defaultGroupNameLocked())

	now := time.Now().Format(time.RFC3339)
	if cfg.ID == "" {
		cfg.ID = uuid.NewString()
		cfg.CreatedAt = now
	} else if existing, ok := s.items[cfg.ID]; ok {
		cfg.CreatedAt = existing.CreatedAt
	} else {
		cfg.CreatedAt = now
	}
	cfg.UpdatedAt = now

	s.items[cfg.ID] = cfg
	if err := s.persistLocked(); err != nil {
		return models.ConnectionConfig{}, err
	}
	return cfg, nil
}

// Delete removes a connection by ID.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, ok := s.items[id]; !ok {
		return errors.New("未找到指定的连接配置")
	}
	delete(s.items, id)
	return s.persistLocked()
}

// Duplicate clones an existing connection with a new ID.
func (s *Store) Duplicate(id string) (models.ConnectionConfig, error) {
	orig, ok := s.Get(id)
	if !ok {
		return models.ConnectionConfig{}, errors.New("未找到指定的连接配置")
	}
	orig.ID = ""
	if s.GetLanguage() == "en" {
		orig.Name = orig.Name + " (Copy)"
	} else {
		orig.Name = orig.Name + " (副本)"
	}
	return s.Save(orig)
}
