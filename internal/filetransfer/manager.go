package filetransfer

import (
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jlaffaye/ftp"
	"github.com/pkg/sftp"
	"termdock/internal/models"
	"termdock/internal/sshclient"
)

// ProgressHandler emits real-time upload/download progress updates.
type ProgressHandler func(progress models.TransferProgress)

type ftpSession struct {
	info   models.SessionInfo
	config models.ConnectionConfig
	conn   *ftp.ServerConn
	mu     sync.Mutex
}

type sftpSession struct {
	client *sftp.Client
	mu     sync.Mutex
}

// Manager provides unified remote file operations over SFTP (for SSH sessions)
// and FTP / FTPS, plus local PC filesystem browsing.
type Manager struct {
	mu          sync.RWMutex
	sshMgr      *sshclient.Manager
	sftpClients map[string]*sftpSession
	ftpClients  map[string]*ftpSession
	onProgress  ProgressHandler
}

// NewManager creates a unified SFTP/FTP file manager.
func NewManager(sshMgr *sshclient.Manager, onProgress ProgressHandler) *Manager {
	return &Manager{
		sshMgr:      sshMgr,
		sftpClients: make(map[string]*sftpSession),
		ftpClients:  make(map[string]*ftpSession),
		onProgress:  onProgress,
	}
}

func dialAndLoginFTP(cfg models.ConnectionConfig) (*ftp.ServerConn, string, error) {
	host := strings.TrimSpace(cfg.Host)
	port := cfg.Port
	if port <= 0 || port > 65535 {
		port = 21
	}
	addr := net.JoinHostPort(host, fmt.Sprintf("%d", port))
	opts := []ftp.DialOption{
		ftp.DialWithTimeout(15 * time.Second),
	}
	if cfg.Protocol == models.ProtocolFTPS {
		opts = append(opts, ftp.DialWithExplicitTLS(&tls.Config{
			ServerName:         host,
			InsecureSkipVerify: true,
		}))
	}

	conn, err := ftp.Dial(addr, opts...)
	if err != nil {
		return nil, "", fmt.Errorf("FTP 连接失败 (%s): %w", addr, err)
	}
	user := strings.TrimSpace(cfg.Username)
	if user == "" {
		user = "anonymous"
	}
	if err := conn.Login(user, cfg.Password); err != nil {
		_ = conn.Quit()
		return nil, "", fmt.Errorf("FTP 登录失败: %w", err)
	}
	return conn, user, nil
}

// ensureFTPConnectedLocked transparently reconnects if the FTP server dropped an idle control connection.
// Caller must hold fs.mu.
func ensureFTPConnectedLocked(fs *ftpSession) error {
	if fs.conn != nil {
		if err := fs.conn.NoOp(); err == nil {
			return nil
		}
		_ = fs.conn.Quit()
		fs.conn = nil
	}
	conn, _, err := dialAndLoginFTP(fs.config)
	if err != nil {
		return err
	}
	fs.conn = conn
	return nil
}

// ConnectFTP establishes an FTP or FTPS session and returns its SessionInfo.
func (m *Manager) ConnectFTP(cfg models.ConnectionConfig) (models.SessionInfo, error) {
	conn, user, err := dialAndLoginFTP(cfg)
	if err != nil {
		return models.SessionInfo{}, err
	}

	port := cfg.Port
	if port <= 0 || port > 65535 {
		port = 21
	}

	sessionID := uuid.NewString()
	info := models.SessionInfo{
		SessionID:    sessionID,
		ConnectionID: cfg.ID,
		Name:         cfg.Name,
		Protocol:     cfg.Protocol,
		Host:         strings.TrimSpace(cfg.Host),
		Port:         port,
		Username:     user,
		Status:       "connected",
		ConnectedAt:  time.Now().Format(time.RFC3339),
	}

	m.mu.Lock()
	m.ftpClients[sessionID] = &ftpSession{
		info:   info,
		config: cfg,
		conn:   conn,
	}
	m.mu.Unlock()

	return info, nil
}

// DisconnectFTP closes an active FTP/FTPS session.
func (m *Manager) DisconnectFTP(sessionID string) error {
	m.mu.Lock()
	fs, ok := m.ftpClients[sessionID]
	if ok {
		delete(m.ftpClients, sessionID)
	}
	m.mu.Unlock()

	if !ok {
		return nil
	}
	fs.mu.Lock()
	defer fs.mu.Unlock()
	if fs.conn != nil {
		return fs.conn.Quit()
	}
	return nil
}

// CleanupSFTP closes any cached SFTP subsystem client for a disconnected SSH session.
func (m *Manager) CleanupSFTP(sessionID string) {
	m.mu.Lock()
	sc, ok := m.sftpClients[sessionID]
	if ok {
		delete(m.sftpClients, sessionID)
	}
	m.mu.Unlock()
	if ok {
		sc.mu.Lock()
		_ = sc.client.Close()
		sc.mu.Unlock()
	}
}

// CloseAll shuts down all FTP and SFTP clients.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	ftpMap := m.ftpClients
	sftpMap := m.sftpClients
	m.ftpClients = make(map[string]*ftpSession)
	m.sftpClients = make(map[string]*sftpSession)
	m.mu.Unlock()

	for _, fs := range ftpMap {
		fs.mu.Lock()
		if fs.conn != nil {
			_ = fs.conn.Quit()
		}
		fs.mu.Unlock()
	}
	for _, sc := range sftpMap {
		sc.mu.Lock()
		_ = sc.client.Close()
		sc.mu.Unlock()
	}
}

func isSFTPConnLost(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, io.EOF) || errors.Is(err, sftp.ErrSSHFxConnectionLost) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "connection lost") || strings.Contains(msg, "eof")
}

func (m *Manager) getSFTP(sessionID string) (*sftpSession, error) {
	m.mu.RLock()
	sc, ok := m.sftpClients[sessionID]
	m.mu.RUnlock()
	if ok {
		return sc, nil
	}

	sshSess, err := m.sshMgr.GetSession(sessionID)
	if err != nil {
		return nil, err
	}
	client, err := sftp.NewClient(sshSess.Client)
	if err != nil {
		return nil, fmt.Errorf("初始化 SFTP 子系统失败: %w", err)
	}
	newSess := &sftpSession{client: client}

	m.mu.Lock()
	if existing, exists := m.sftpClients[sessionID]; exists {
		m.mu.Unlock()
		_ = client.Close()
		return existing, nil
	}
	m.sftpClients[sessionID] = newSess
	m.mu.Unlock()
	return newSess, nil
}

func (m *Manager) getFTP(sessionID string) (*ftpSession, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	fs, ok := m.ftpClients[sessionID]
	return fs, ok
}

// GetHomeDir returns the initial remote directory for an SFTP or FTP session.
func (m *Manager) GetHomeDir(sessionID string) (string, error) {
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		if err := ensureFTPConnectedLocked(fs); err != nil {
			return "/", err
		}
		dir, err := fs.conn.CurrentDir()
		if err != nil || dir == "" {
			return "/", nil
		}
		return dir, nil
	}
	sc, err := m.getSFTP(sessionID)
	if err != nil {
		return "/", err
	}
	sc.mu.Lock()
	dir, err := sc.client.Getwd()
	sc.mu.Unlock()
	if isSFTPConnLost(err) {
		m.CleanupSFTP(sessionID)
	}
	if err != nil || dir == "" {
		return "/", nil
	}
	return dir, nil
}

// ListDir lists files and folders in remotePath.
func (m *Manager) ListDir(sessionID string, remotePath string) ([]models.FileEntry, error) {
	if remotePath == "" {
		remotePath = "/"
	}
	remotePath = path.Clean(remotePath)

	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		if err := ensureFTPConnectedLocked(fs); err != nil {
			return nil, err
		}
		entries, err := fs.conn.List(remotePath)
		if err != nil {
			return nil, fmt.Errorf("读取 FTP 目录失败: %w", err)
		}
		res := make([]models.FileEntry, 0, len(entries))
		for _, e := range entries {
			if e.Name == "." || e.Name == ".." {
				continue
			}
			isDir := e.Type == ftp.EntryTypeFolder
			mode := "-rw-r--r--"
			if isDir {
				mode = "drwxr-xr-x"
			}
			res = append(res, models.FileEntry{
				Name:    e.Name,
				Path:    path.Join(remotePath, e.Name),
				Size:    int64(e.Size),
				IsDir:   isDir,
				Mode:    mode,
				ModTime: e.Time.Format("2006-01-02 15:04:05"),
			})
		}
		sortEntries(res)
		return res, nil
	}

	sc, err := m.getSFTP(sessionID)
	if err != nil {
		return nil, err
	}
	sc.mu.Lock()
	infos, err := sc.client.ReadDir(remotePath)
	if err != nil && isSFTPConnLost(err) {
		sc.mu.Unlock()
		m.CleanupSFTP(sessionID)
		sc, err = m.getSFTP(sessionID)
		if err != nil {
			return nil, err
		}
		sc.mu.Lock()
		infos, err = sc.client.ReadDir(remotePath)
	}
	if err != nil {
		sc.mu.Unlock()
		return nil, fmt.Errorf("读取 SFTP 目录失败: %w", err)
	}

	res := make([]models.FileEntry, 0, len(infos))
	for _, info := range infos {
		entryPath := path.Join(remotePath, info.Name())
		isDir := info.IsDir()
		size := info.Size()
		if info.Mode()&os.ModeSymlink != 0 {
			if targetInfo, stErr := sc.client.Stat(entryPath); stErr == nil {
				isDir = targetInfo.IsDir()
				size = targetInfo.Size()
			}
		}
		res = append(res, models.FileEntry{
			Name:    info.Name(),
			Path:    entryPath,
			Size:    size,
			IsDir:   isDir,
			Mode:    info.Mode().String(),
			ModTime: info.ModTime().Format("2006-01-02 15:04:05"),
		})
	}
	sc.mu.Unlock()
	sortEntries(res)
	return res, nil
}

func sortEntries(entries []models.FileEntry) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
}

// MakeDir creates a directory on the remote server.
func (m *Manager) MakeDir(sessionID, remotePath string) error {
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		if err := ensureFTPConnectedLocked(fs); err != nil {
			return err
		}
		return fs.conn.MakeDir(remotePath)
	}
	sc, err := m.getSFTP(sessionID)
	if err != nil {
		return err
	}
	sc.mu.Lock()
	defer sc.mu.Unlock()
	return sc.client.MkdirAll(remotePath)
}

// Rename renames or moves a remote file or folder.
func (m *Manager) Rename(sessionID, oldPath, newPath string) error {
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		if err := ensureFTPConnectedLocked(fs); err != nil {
			return err
		}
		return fs.conn.Rename(oldPath, newPath)
	}
	sc, err := m.getSFTP(sessionID)
	if err != nil {
		return err
	}
	sc.mu.Lock()
	defer sc.mu.Unlock()
	return sc.client.Rename(oldPath, newPath)
}

// Delete removes a remote file or directory (recursively for real directories, never following symlinks).
func (m *Manager) Delete(sessionID, remotePath string, isDir bool) error {
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		if err := ensureFTPConnectedLocked(fs); err != nil {
			return err
		}
		if isDir {
			return fs.conn.RemoveDirRecur(remotePath)
		}
		return fs.conn.Delete(remotePath)
	}
	sc, err := m.getSFTP(sessionID)
	if err != nil {
		return err
	}
	sc.mu.Lock()
	defer sc.mu.Unlock()
	if lstat, lErr := sc.client.Lstat(remotePath); lErr == nil && lstat.Mode()&os.ModeSymlink != 0 {
		return sc.client.Remove(remotePath)
	}
	if isDir {
		return removeSFTPDirRecursive(sc.client, remotePath)
	}
	return sc.client.Remove(remotePath)
}

func removeSFTPDirRecursive(client *sftp.Client, dir string) error {
	if lstat, err := client.Lstat(dir); err == nil && lstat.Mode()&os.ModeSymlink != 0 {
		return client.Remove(dir)
	}
	entries, err := client.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		full := path.Join(dir, entry.Name())
		if entry.Mode()&os.ModeSymlink != 0 {
			if err := client.Remove(full); err != nil {
				return err
			}
			continue
		}
		if entry.IsDir() {
			if err := removeSFTPDirRecursive(client, full); err != nil {
				return err
			}
		} else {
			if err := client.Remove(full); err != nil {
				return err
			}
		}
	}
	return client.RemoveDirectory(dir)
}

// UploadItems batch-uploads multiple local files and/or folders recursively into remoteDir.
func (m *Manager) UploadItems(sessionID string, localPaths []string, remoteDir string) error {
	if len(localPaths) == 0 {
		return nil
	}
	var firstErr error
	for _, lp := range localPaths {
		stat, err := os.Stat(lp)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		if stat.IsDir() {
			if err := m.uploadDirRecursive(sessionID, lp, path.Join(remoteDir, filepath.Base(lp))); err != nil && firstErr == nil {
				firstErr = err
			}
		} else {
			if _, err := m.UploadFile(sessionID, lp, remoteDir); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

func (m *Manager) uploadDirRecursive(sessionID, localDir, remoteDir string) error {
	_ = m.MakeDir(sessionID, remoteDir)
	entries, err := os.ReadDir(localDir)
	if err != nil {
		return err
	}
	var firstErr error
	for _, e := range entries {
		lp := filepath.Join(localDir, e.Name())
		if e.IsDir() {
			if err := m.uploadDirRecursive(sessionID, lp, path.Join(remoteDir, e.Name())); err != nil && firstErr == nil {
				firstErr = err
			}
		} else {
			if _, err := m.UploadFile(sessionID, lp, remoteDir); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

// DownloadItems batch-downloads multiple remote files and/or folders recursively into localDir.
func (m *Manager) DownloadItems(sessionID string, items []models.RemoteTransferItem, localDir string) error {
	if len(items) == 0 {
		return nil
	}
	var firstErr error
	for _, item := range items {
		if item.IsDir {
			targetDir := filepath.Join(localDir, item.Name)
			if err := m.downloadDirRecursive(sessionID, item.Path, targetDir); err != nil && firstErr == nil {
				firstErr = err
			}
		} else {
			targetFile := filepath.Join(localDir, item.Name)
			if _, err := m.DownloadFile(sessionID, item.Path, targetFile); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

func (m *Manager) downloadDirRecursive(sessionID, remoteDir, localDir string) error {
	if err := os.MkdirAll(localDir, 0o755); err != nil {
		return err
	}
	entries, err := m.ListDir(sessionID, remoteDir)
	if err != nil {
		return err
	}
	var firstErr error
	for _, e := range entries {
		target := filepath.Join(localDir, e.Name)
		if e.IsDir {
			if err := m.downloadDirRecursive(sessionID, e.Path, target); err != nil && firstErr == nil {
				firstErr = err
			}
		} else {
			if _, err := m.DownloadFile(sessionID, e.Path, target); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

// UploadFile uploads a single local Windows file into remoteDir with live progress events.
func (m *Manager) UploadFile(sessionID, localPath, remoteDir string) (models.TransferProgress, error) {
	stat, err := os.Stat(localPath)
	if err != nil {
		return models.TransferProgress{}, fmt.Errorf("读取本地文件失败: %w", err)
	}
	if stat.IsDir() {
		return models.TransferProgress{}, errors.New("请使用 UploadItems 上传目录")
	}

	fileName := filepath.Base(localPath)
	remotePath := path.Join(remoteDir, fileName)
	taskID := uuid.NewString()

	progress := models.TransferProgress{
		TaskID:     taskID,
		SessionID:  sessionID,
		Direction:  "upload",
		LocalPath:  localPath,
		RemotePath: remotePath,
		FileName:   fileName,
		TotalBytes: stat.Size(),
		Status:     "running",
	}
	m.emitProgress(progress)

	localFile, err := os.Open(localPath)
	if err != nil {
		progress.Status = "error"
		progress.Error = err.Error()
		m.emitProgress(progress)
		return progress, err
	}
	defer localFile.Close()

	pr := &progressReader{
		reader:    localFile,
		progress:  progress,
		startedAt: time.Now(),
		onUpdate:  m.emitProgress,
	}

	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		if err = ensureFTPConnectedLocked(fs); err == nil {
			err = fs.conn.Stor(remotePath, pr)
		}
		fs.mu.Unlock()
	} else {
		var sc *sftpSession
		sc, err = m.getSFTP(sessionID)
		if err == nil {
			sc.mu.Lock()
			var dst *sftp.File
			dst, err = sc.client.Create(remotePath)
			if err == nil {
				_, err = io.Copy(dst, pr)
				_ = dst.Close()
			}
			sc.mu.Unlock()
			if isSFTPConnLost(err) {
				m.CleanupSFTP(sessionID)
			}
		}
	}

	if err != nil {
		pr.progress.Status = "error"
		pr.progress.Error = err.Error()
		m.emitProgress(pr.progress)
		return pr.progress, fmt.Errorf("上传失败: %w", err)
	}

	pr.progress.SentBytes = stat.Size()
	pr.progress.Percent = 100
	pr.progress.Status = "completed"
	m.emitProgress(pr.progress)
	return pr.progress, nil
}

// DownloadFile downloads a remote file to localPath with live progress events.
// It opens the remote stream BEFORE creating/truncating localPath so remote permission errors
// never leave 0-byte local files or clobber existing files.
func (m *Manager) DownloadFile(sessionID, remotePath, localPath string) (models.TransferProgress, error) {
	fileName := path.Base(remotePath)
	taskID := uuid.NewString()

	progress := models.TransferProgress{
		TaskID:     taskID,
		SessionID:  sessionID,
		Direction:  "download",
		LocalPath:  localPath,
		RemotePath: remotePath,
		FileName:   fileName,
		Status:     "running",
	}

	if dir := filepath.Dir(localPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return progress, fmt.Errorf("创建本地目录失败: %w", err)
		}
	}

	var (
		totalSize int64
		err       error
	)

	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		if cErr := ensureFTPConnectedLocked(fs); cErr != nil {
			fs.mu.Unlock()
			progress.Status = "error"
			progress.Error = cErr.Error()
			m.emitProgress(progress)
			return progress, cErr
		}
		if sz, szErr := fs.conn.FileSize(remotePath); szErr == nil {
			totalSize = sz
		}
		progress.TotalBytes = totalSize
		m.emitProgress(progress)

		resp, rErr := fs.conn.Retr(remotePath)
		if rErr != nil {
			fs.mu.Unlock()
			progress.Status = "error"
			progress.Error = rErr.Error()
			m.emitProgress(progress)
			return progress, fmt.Errorf("FTP 下载失败: %w", rErr)
		}

		localFile, cErr := os.Create(localPath)
		if cErr != nil {
			_ = resp.Close()
			fs.mu.Unlock()
			progress.Status = "error"
			progress.Error = cErr.Error()
			m.emitProgress(progress)
			return progress, fmt.Errorf("创建本地文件失败: %w", cErr)
		}

		pr := &progressReader{
			reader:    resp,
			progress:  progress,
			startedAt: time.Now(),
			onUpdate:  m.emitProgress,
		}
		_, err = io.Copy(localFile, pr)
		_ = localFile.Close()
		_ = resp.Close()
		fs.mu.Unlock()
		progress = pr.progress
		if err != nil {
			_ = os.Remove(localPath)
		}
	} else {
		sc, sErr := m.getSFTP(sessionID)
		if sErr != nil {
			return progress, sErr
		}
		sc.mu.Lock()
		if st, stErr := sc.client.Stat(remotePath); stErr == nil {
			totalSize = st.Size()
		}
		progress.TotalBytes = totalSize
		m.emitProgress(progress)

		src, oErr := sc.client.Open(remotePath)
		if oErr != nil {
			sc.mu.Unlock()
			if isSFTPConnLost(oErr) {
				m.CleanupSFTP(sessionID)
			}
			progress.Status = "error"
			progress.Error = oErr.Error()
			m.emitProgress(progress)
			return progress, fmt.Errorf("SFTP 打开远程文件失败: %w", oErr)
		}

		localFile, cErr := os.Create(localPath)
		if cErr != nil {
			_ = src.Close()
			sc.mu.Unlock()
			progress.Status = "error"
			progress.Error = cErr.Error()
			m.emitProgress(progress)
			return progress, fmt.Errorf("创建本地文件失败: %w", cErr)
		}

		pr := &progressReader{
			reader:    src,
			progress:  progress,
			startedAt: time.Now(),
			onUpdate:  m.emitProgress,
		}
		_, err = io.Copy(localFile, pr)
		_ = localFile.Close()
		_ = src.Close()
		sc.mu.Unlock()
		progress = pr.progress
		if err != nil {
			_ = os.Remove(localPath)
			if isSFTPConnLost(err) {
				m.CleanupSFTP(sessionID)
			}
		}
	}

	if err != nil {
		progress.Status = "error"
		progress.Error = err.Error()
		m.emitProgress(progress)
		return progress, fmt.Errorf("下载失败: %w", err)
	}

	if progress.TotalBytes > 0 {
		progress.SentBytes = progress.TotalBytes
	}
	progress.Percent = 100
	progress.Status = "completed"
	m.emitProgress(progress)
	return progress, nil
}

func (m *Manager) emitProgress(p models.TransferProgress) {
	if m.onProgress != nil {
		m.onProgress(p)
	}
}

type progressReader struct {
	reader     io.Reader
	progress   models.TransferProgress
	startedAt  time.Time
	lastEmitAt time.Time
	onUpdate   ProgressHandler
}

func (pr *progressReader) Read(p []byte) (int, error) {
	n, err := pr.reader.Read(p)
	if n > 0 {
		pr.progress.SentBytes += int64(n)
		now := time.Now()
		if now.Sub(pr.lastEmitAt) >= 120*time.Millisecond {
			elapsed := now.Sub(pr.startedAt).Seconds()
			if elapsed > 0 {
				pr.progress.SpeedBytesPerSec = float64(pr.progress.SentBytes) / elapsed
			}
			if pr.progress.TotalBytes > 0 {
				pct := float64(pr.progress.SentBytes) / float64(pr.progress.TotalBytes) * 100
				if pct > 100 {
					pct = 100
				}
				pr.progress.Percent = pct
			}
			pr.lastEmitAt = now
			if pr.onUpdate != nil {
				pr.onUpdate(pr.progress)
			}
		}
	}
	return n, err
}
