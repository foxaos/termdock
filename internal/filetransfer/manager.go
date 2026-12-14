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

// ConnectFTP establishes an FTP or FTPS session and returns its SessionInfo.
func (m *Manager) ConnectFTP(cfg models.ConnectionConfig) (models.SessionInfo, error) {
	addr := net.JoinHostPort(cfg.Host, fmt.Sprintf("%d", cfg.Port))
	opts := []ftp.DialOption{
		ftp.DialWithTimeout(15 * time.Second),
	}
	if cfg.Protocol == models.ProtocolFTPS {
		opts = append(opts, ftp.DialWithExplicitTLS(&tls.Config{
			ServerName:         cfg.Host,
			InsecureSkipVerify: true,
		}))
	}

	conn, err := ftp.Dial(addr, opts...)
	if err != nil {
		return models.SessionInfo{}, fmt.Errorf("FTP 连接失败 (%s): %w", addr, err)
	}
	user := cfg.Username
	if user == "" {
		user = "anonymous"
	}
	if err := conn.Login(user, cfg.Password); err != nil {
		_ = conn.Quit()
		return models.SessionInfo{}, fmt.Errorf("FTP 登录失败: %w", err)
	}

	sessionID := uuid.NewString()
	info := models.SessionInfo{
		SessionID:    sessionID,
		ConnectionID: cfg.ID,
		Name:         cfg.Name,
		Protocol:     cfg.Protocol,
		Host:         cfg.Host,
		Port:         cfg.Port,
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
	return fs.conn.Quit()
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
		_ = fs.conn.Quit()
		fs.mu.Unlock()
	}
	for _, sc := range sftpMap {
		sc.mu.Lock()
		_ = sc.client.Close()
		sc.mu.Unlock()
	}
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
	sc = &sftpSession{client: client}
	m.mu.Lock()
	m.sftpClients[sessionID] = sc
	m.mu.Unlock()
	return sc, nil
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
	defer sc.mu.Unlock()
	dir, err := sc.client.Getwd()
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
	defer sc.mu.Unlock()

	infos, err := sc.client.ReadDir(remotePath)
	if err != nil {
		return nil, fmt.Errorf("读取 SFTP 目录失败: %w", err)
	}
	res := make([]models.FileEntry, 0, len(infos))
	for _, info := range infos {
		res = append(res, models.FileEntry{
			Name:    info.Name(),
			Path:    path.Join(remotePath, info.Name()),
			Size:    info.Size(),
			IsDir:   info.IsDir(),
			Mode:    info.Mode().String(),
			ModTime: info.ModTime().Format("2006-01-02 15:04:05"),
		})
	}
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

// Delete removes a remote file or directory (recursively for directories).
func (m *Manager) Delete(sessionID, remotePath string, isDir bool) error {
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
		defer fs.mu.Unlock()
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
	if isDir {
		return removeSFTPDirRecursive(sc.client, remotePath)
	}
	return sc.client.Remove(remotePath)
}

func removeSFTPDirRecursive(client *sftp.Client, dir string) error {
	entries, err := client.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		full := path.Join(dir, entry.Name())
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
		err = fs.conn.Stor(remotePath, pr)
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

	localFile, err := os.Create(localPath)
	if err != nil {
		return progress, fmt.Errorf("创建本地文件失败: %w", err)
	}
	defer localFile.Close()

	var totalSize int64
	if fs, ok := m.getFTP(sessionID); ok {
		fs.mu.Lock()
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
		pr := &progressReader{
			reader:    resp,
			progress:  progress,
			startedAt: time.Now(),
			onUpdate:  m.emitProgress,
		}
		_, err = io.Copy(localFile, pr)
		_ = resp.Close()
		fs.mu.Unlock()
		progress = pr.progress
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
			progress.Status = "error"
			progress.Error = oErr.Error()
			m.emitProgress(progress)
			return progress, fmt.Errorf("SFTP 打开远程文件失败: %w", oErr)
		}
		pr := &progressReader{
			reader:    src,
			progress:  progress,
			startedAt: time.Now(),
			onUpdate:  m.emitProgress,
		}
		_, err = io.Copy(localFile, pr)
		_ = src.Close()
		sc.mu.Unlock()
		progress = pr.progress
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
