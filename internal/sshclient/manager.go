package sshclient

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/ssh"
	"termdock/internal/models"
)

// OutputHandler receives real-time base64-encoded terminal output.
type OutputHandler func(sessionID string, base64Data string)

// CloseHandler is invoked when an interactive SSH session exits.
type CloseHandler func(sessionID string, reason string)

// Session encapsulates an active SSH connection and its interactive PTY shell.
type Session struct {
	Info      models.SessionInfo
	Config    models.ConnectionConfig
	Client    *ssh.Client
	ShellSess *ssh.Session
	Stdin     io.WriteCloser

	mu       sync.Mutex
	closed   bool
	stopKeep chan struct{}
}

// Manager manages all active SSH sessions.
type Manager struct {
	mu       sync.RWMutex
	sessions map[string]*Session
	onOutput OutputHandler
	onClose  CloseHandler
}

// NewManager creates a new SSH session manager.
func NewManager(onOutput OutputHandler, onClose CloseHandler) *Manager {
	return &Manager{
		sessions: make(map[string]*Session),
		onOutput: onOutput,
		onClose:  onClose,
	}
}

// DialSSH establishes a raw *ssh.Client from a ConnectionConfig.
func DialSSH(cfg models.ConnectionConfig) (*ssh.Client, error) {
	var authMethods []ssh.AuthMethod

	host := strings.TrimSpace(cfg.Host)
	if host == "" {
		return nil, errors.New("主机地址不能为空")
	}
	user := strings.TrimSpace(cfg.Username)
	keyPath := strings.TrimSpace(cfg.PrivateKeyPath)

	switch cfg.AuthType {
	case models.AuthPrivateKey:
		if keyPath == "" {
			return nil, errors.New("请选择 SSH 私钥文件")
		}
		keyBytes, err := os.ReadFile(keyPath)
		if err != nil {
			return nil, fmt.Errorf("读取私钥文件失败: %w", err)
		}
		var signer ssh.Signer
		if cfg.Passphrase != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase(keyBytes, []byte(cfg.Passphrase))
		} else {
			signer, err = ssh.ParsePrivateKey(keyBytes)
		}
		if err != nil {
			return nil, fmt.Errorf("解析私钥失败: %w", err)
		}
		authMethods = append(authMethods, ssh.PublicKeys(signer))
	default:
		authMethods = append(authMethods, ssh.Password(cfg.Password))
		authMethods = append(authMethods, ssh.KeyboardInteractive(
			func(_, _ string, questions []string, _ []bool) ([]string, error) {
				answers := make([]string, len(questions))
				for i := range questions {
					answers[i] = cfg.Password
				}
				return answers, nil
			},
		))
	}

	sshCfg := &ssh.ClientConfig{
		User:            user,
		Auth:            authMethods,
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
		Timeout:         15 * time.Second,
	}

	port := cfg.Port
	if port <= 0 || port > 65535 {
		port = 22
	}
	addr := net.JoinHostPort(host, fmt.Sprintf("%d", port))
	client, err := ssh.Dial("tcp", addr, sshCfg)
	if err != nil {
		return nil, fmt.Errorf("SSH 连接失败 (%s): %w", addr, err)
	}
	return client, nil
}

// Connect opens an SSH connection and starts an interactive PTY shell.
func (m *Manager) Connect(cfg models.ConnectionConfig, cols, rows int) (models.SessionInfo, error) {
	if cols <= 0 {
		cols = 120
	}
	if rows <= 0 {
		rows = 32
	}

	client, err := DialSSH(cfg)
	if err != nil {
		return models.SessionInfo{}, err
	}

	shellSess, err := client.NewSession()
	if err != nil {
		_ = client.Close()
		return models.SessionInfo{}, fmt.Errorf("创建 SSH 会话失败: %w", err)
	}

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.TTY_OP_ISPEED: 14400,
		ssh.TTY_OP_OSPEED: 14400,
	}
	if err := shellSess.RequestPty("xterm-256color", rows, cols, modes); err != nil {
		_ = shellSess.Close()
		_ = client.Close()
		return models.SessionInfo{}, fmt.Errorf("申请伪终端 (PTY) 失败: %w", err)
	}

	stdin, err := shellSess.StdinPipe()
	if err != nil {
		_ = shellSess.Close()
		_ = client.Close()
		return models.SessionInfo{}, err
	}
	stdout, err := shellSess.StdoutPipe()
	if err != nil {
		_ = shellSess.Close()
		_ = client.Close()
		return models.SessionInfo{}, err
	}
	stderr, err := shellSess.StderrPipe()
	if err != nil {
		_ = shellSess.Close()
		_ = client.Close()
		return models.SessionInfo{}, err
	}

	if err := shellSess.Shell(); err != nil {
		_ = shellSess.Close()
		_ = client.Close()
		return models.SessionInfo{}, fmt.Errorf("启动远程 Shell 失败: %w", err)
	}

	port := cfg.Port
	if port <= 0 || port > 65535 {
		port = 22
	}

	sessionID := uuid.NewString()
	info := models.SessionInfo{
		SessionID:    sessionID,
		ConnectionID: cfg.ID,
		Name:         cfg.Name,
		Protocol:     models.ProtocolSSH,
		Host:         strings.TrimSpace(cfg.Host),
		Port:         port,
		Username:     strings.TrimSpace(cfg.Username),
		Status:       "connected",
		ConnectedAt:  time.Now().Format(time.RFC3339),
	}

	sess := &Session{
		Info:      info,
		Config:    cfg,
		Client:    client,
		ShellSess: shellSess,
		Stdin:     stdin,
		stopKeep:  make(chan struct{}),
	}

	m.mu.Lock()
	m.sessions[sessionID] = sess
	m.mu.Unlock()

	go m.pipeStream(sessionID, stdout)
	go m.pipeStream(sessionID, stderr)
	go m.keepaliveLoop(sessionID, sess)
	go m.waitSession(sessionID, sess)

	return info, nil
}

// CloneSession duplicates an active SSH terminal session into a brand-new independent PTY tab
// (MobaXterm-style "Duplicate tab"), reusing the active session's credentials safely.
func (m *Manager) CloneSession(sourceSessionID string, cols, rows int) (models.SessionInfo, error) {
	srcSess, err := m.GetSession(sourceSessionID)
	if err != nil {
		return models.SessionInfo{}, err
	}
	return m.Connect(srcSess.Config, cols, rows)
}

func (m *Manager) pipeStream(sessionID string, r io.Reader) {
	buf := make([]byte, 8192)
	for {
		n, err := r.Read(buf)
		if n > 0 && m.onOutput != nil {
			encoded := base64.StdEncoding.EncodeToString(buf[:n])
			m.onOutput(sessionID, encoded)
		}
		if err != nil {
			return
		}
	}
}

func sendKeepaliveWithTimeout(client *ssh.Client, timeout time.Duration) error {
	errCh := make(chan error, 1)
	go func() {
		_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
		errCh <- err
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case err := <-errCh:
		return err
	case <-timer.C:
		return errors.New("keepalive timeout")
	}
}

func (m *Manager) keepaliveLoop(sessionID string, sess *Session) {
	ticker := time.NewTicker(25 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-sess.stopKeep:
			return
		case <-ticker.C:
			if err := sendKeepaliveWithTimeout(sess.Client, 10*time.Second); err != nil {
				m.closeSession(sessionID, sess, "SSH 保活检测超时，连接已断开", true)
				return
			}
		}
	}
}

func (m *Manager) waitSession(sessionID string, sess *Session) {
	err := sess.ShellSess.Wait()
	reason := "会话已关闭"
	if err != nil {
		reason = err.Error()
	}
	m.closeSession(sessionID, sess, reason, true)
}

func (m *Manager) closeSession(sessionID string, sess *Session, reason string, notify bool) {
	sess.mu.Lock()
	alreadyClosed := sess.closed
	if !alreadyClosed {
		sess.closed = true
		close(sess.stopKeep)
	}
	sess.mu.Unlock()

	if alreadyClosed {
		return
	}

	m.mu.Lock()
	delete(m.sessions, sessionID)
	m.mu.Unlock()

	_ = sess.ShellSess.Close()
	_ = sess.Client.Close()

	if notify && m.onClose != nil {
		m.onClose(sessionID, reason)
	}
}

// WriteInput sends user keystrokes to the remote PTY.
func (m *Manager) WriteInput(sessionID string, data string) error {
	sess, err := m.GetSession(sessionID)
	if err != nil {
		return err
	}
	sess.mu.Lock()
	defer sess.mu.Unlock()
	if sess.closed {
		return errors.New("SSH 会话已断开")
	}
	_, err = sess.Stdin.Write([]byte(data))
	return err
}

// BroadcastInput concurrently writes input/command data to multiple SSH sessions
// (MobaXterm MultiExec / Multi-terminal broadcast).
func (m *Manager) BroadcastInput(sessionIDs []string, data string) []models.BroadcastResult {
	seen := make(map[string]struct{}, len(sessionIDs))
	unique := make([]string, 0, len(sessionIDs))
	for _, id := range sessionIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if _, exists := seen[id]; !exists {
			seen[id] = struct{}{}
			unique = append(unique, id)
		}
	}

	results := make([]models.BroadcastResult, len(unique))
	if len(unique) == 0 || data == "" {
		for i, id := range unique {
			results[i] = models.BroadcastResult{SessionID: id, Success: true}
		}
		return results
	}

	var wg sync.WaitGroup
	wg.Add(len(unique))
	for i, sid := range unique {
		go func(idx int, targetID string) {
			defer wg.Done()
			err := m.WriteInput(targetID, data)
			if err != nil {
				results[idx] = models.BroadcastResult{
					SessionID: targetID,
					Success:   false,
					Error:     err.Error(),
				}
			} else {
				results[idx] = models.BroadcastResult{
					SessionID: targetID,
					Success:   true,
				}
			}
		}(i, sid)
	}
	wg.Wait()
	return results
}

// Resize updates the remote PTY window size.
func (m *Manager) Resize(sessionID string, cols, rows int) error {
	sess, err := m.GetSession(sessionID)
	if err != nil {
		return err
	}
	if cols <= 0 || rows <= 0 {
		return nil
	}
	return sess.ShellSess.WindowChange(rows, cols)
}

// RunCommand executes a non-interactive command over an independent SSH channel
// on the existing TCP connection (does not affect the user's interactive shell).
func (m *Manager) RunCommand(sessionID string, command string) (string, error) {
	sess, err := m.GetSession(sessionID)
	if err != nil {
		return "", err
	}
	cmdSess, err := sess.Client.NewSession()
	if err != nil {
		return "", fmt.Errorf("打开 SSH 执行通道失败: %w", err)
	}
	defer cmdSess.Close()

	var stdout, stderr bytes.Buffer
	cmdSess.Stdout = &stdout
	cmdSess.Stderr = &stderr

	if err := cmdSess.Run(command); err != nil {
		errText := stderr.String()
		if errText == "" {
			errText = err.Error()
		}
		return stdout.String(), fmt.Errorf("%s", errText)
	}
	return stdout.String(), nil
}

// RunCommandWithStdin executes a non-interactive command with supplied stdin data
// over an independent SSH channel (used e.g. for sudo -S password piping).
func (m *Manager) RunCommandWithStdin(sessionID string, command string, stdinData string) (string, error) {
	sess, err := m.GetSession(sessionID)
	if err != nil {
		return "", err
	}
	cmdSess, err := sess.Client.NewSession()
	if err != nil {
		return "", fmt.Errorf("打开 SSH 执行通道失败: %w", err)
	}
	defer cmdSess.Close()

	var stdout, stderr bytes.Buffer
	cmdSess.Stdin = strings.NewReader(stdinData)
	cmdSess.Stdout = &stdout
	cmdSess.Stderr = &stderr

	if err := cmdSess.Run(command); err != nil {
		errText := stderr.String()
		if errText == "" {
			errText = err.Error()
		}
		return stdout.String(), fmt.Errorf("%s", errText)
	}
	return stdout.String(), nil
}

// GetSession returns an active SSH session by ID.
func (m *Manager) GetSession(sessionID string) (*Session, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	sess, ok := m.sessions[sessionID]
	if !ok {
		return nil, errors.New("SSH 会话不存在或已断开")
	}
	return sess, nil
}

// Disconnect terminates an active SSH session initiated by the user.
func (m *Manager) Disconnect(sessionID string) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return nil
	}
	m.closeSession(sessionID, sess, "用户主动断开连接", false)
	return nil
}

// CloseAll disconnects all active SSH sessions on application exit.
func (m *Manager) CloseAll() {
	m.mu.RLock()
	ids := make([]string, 0, len(m.sessions))
	for id := range m.sessions {
		ids = append(ids, id)
	}
	m.mu.RUnlock()

	for _, id := range ids {
		_ = m.Disconnect(id)
	}
}
