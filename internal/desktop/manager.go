package desktop

import (
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"termdock/internal/models"
	"termdock/internal/sshclient"
	"termdock/internal/storage"
)

type activeDesktop struct {
	info   models.DesktopSessionInfo
	tunnel *LocalTunnel
	vnc    *VNCClient
	rdp    *RDPSession
}

// Manager coordinates active RDP and embedded VNC remote desktop sessions and SSH tunnels.
type Manager struct {
	store       *storage.Store
	sshMgr      *sshclient.Manager
	onFrame     func(ev models.DesktopFrameEvent)
	onClipboard func(desktopID string, text string)
	onClose     func(desktopID string, reason string)

	mu       sync.RWMutex
	sessions map[string]*activeDesktop
}

// NewManager initializes the remote desktop session manager.
func NewManager(
	store *storage.Store,
	sshMgr *sshclient.Manager,
	onFrame func(ev models.DesktopFrameEvent),
	onClipboard func(desktopID string, text string),
	onClose func(desktopID string, reason string),
) *Manager {
	return &Manager{
		store:       store,
		sshMgr:      sshMgr,
		onFrame:     onFrame,
		onClipboard: onClipboard,
		onClose:     onClose,
		sessions:    make(map[string]*activeDesktop),
	}
}

// ConnectFromSaved opens a remote desktop session (RDP or VNC) from a saved ConnectionConfig ID.
func (m *Manager) ConnectFromSaved(connectionID string) (models.DesktopSessionInfo, error) {
	cfg, ok := m.store.Get(connectionID)
	if !ok {
		return models.DesktopSessionInfo{}, errors.New("未找到指定的远程桌面连接配置")
	}

	proto := strings.ToLower(string(cfg.Protocol))
	if proto != "rdp" && proto != "vnc" {
		proto = "rdp"
	}

	opts := models.DesktopLaunchOptions{
		ConnectionID:   cfg.ID,
		Protocol:       proto,
		DesktopOS:      cfg.DesktopOS,
		Host:           cfg.Host,
		Port:           cfg.Port,
		Username:       cfg.Username,
		Password:       cfg.Password,
		Domain:         cfg.Domain,
		Width:          cfg.DesktopWidth,
		Height:         cfg.DesktopHeight,
		Fullscreen:     cfg.DesktopFullscreen,
		Quality:        75,
		RedirectAudio:  cfg.RDPAudio,
		RedirectDrives: cfg.RDPDrives,
		AdminSession:   cfg.RDPAdmin,
		Title:          cfg.Name,
	}

	return m.openDesktop(opts, &cfg)
}

// ConnectCustom opens an RDP or VNC session with explicit options (e.g. tunneled over an active SSH session).
func (m *Manager) ConnectCustom(opts models.DesktopLaunchOptions) (models.DesktopSessionInfo, error) {
	var savedCfg *models.ConnectionConfig
	if opts.ConnectionID != "" {
		if c, ok := m.store.Get(opts.ConnectionID); ok {
			savedCfg = &c
			if opts.Password == "" {
				opts.Password = c.Password
			}
			if opts.Username == "" {
				opts.Username = c.Username
			}
			if opts.Host == "" {
				opts.Host = c.Host
			}
		}
	}
	return m.openDesktop(opts, savedCfg)
}

func (m *Manager) openDesktop(opts models.DesktopLaunchOptions, savedCfg *models.ConnectionConfig) (models.DesktopSessionInfo, error) {
	proto := strings.ToLower(strings.TrimSpace(opts.Protocol))
	if proto != "vnc" && proto != "rdp" {
		return models.DesktopSessionInfo{}, fmt.Errorf("不支持的远程桌面协议: %s", opts.Protocol)
	}

	if opts.Port <= 0 || opts.Port > 65535 {
		if proto == "vnc" {
			opts.Port = 5900
		} else {
			opts.Port = 3389
		}
	}

	var tunnel *LocalTunnel
	var err error
	targetHost := strings.TrimSpace(opts.Host)

	// Case 1: Tunnel over an already-open interactive SSH session
	if strings.TrimSpace(opts.SSHSessionID) != "" {
		sshSess, sErr := m.sshMgr.GetSession(opts.SSHSessionID)
		if sErr != nil {
			return models.DesktopSessionInfo{}, fmt.Errorf("关联的 SSH 会话已断开: %w", sErr)
		}
		remoteTargetHost := targetHost
		if remoteTargetHost == "" || remoteTargetHost == sshSess.Config.Host {
			remoteTargetHost = "127.0.0.1"
		}
		if opts.Username == "" {
			opts.Username = sshSess.Config.Username
		}
		if opts.Password == "" {
			opts.Password = sshSess.Config.Password
		}
		if opts.Title == "" {
			opts.Title = sshSess.Config.Name + " (远程桌面)"
		}
		tunnel, err = StartLocalTunnel(sshSess.Client, false, remoteTargetHost, opts.Port)
		if err != nil {
			return models.DesktopSessionInfo{}, err
		}
		if targetHost == "" {
			targetHost = sshSess.Config.Host
		}
	} else if savedCfg != nil && savedCfg.UseSSHTunnel {
		// Case 2: Saved connection configured with an SSH Jump/Tunnel host
		tunnelCfg, tErr := m.buildTunnelSSHConfig(*savedCfg)
		if tErr != nil {
			return models.DesktopSessionInfo{}, tErr
		}
		sshCli, dErr := sshclient.DialSSH(tunnelCfg)
		if dErr != nil {
			return models.DesktopSessionInfo{}, fmt.Errorf("建立远程桌面 SSH 加密隧道失败: %w", dErr)
		}
		remoteTargetHost := targetHost
		if remoteTargetHost == "" || remoteTargetHost == tunnelCfg.Host {
			remoteTargetHost = "127.0.0.1"
		}
		tunnel, err = StartLocalTunnel(sshCli, true, remoteTargetHost, opts.Port)
		if err != nil {
			return models.DesktopSessionInfo{}, err
		}
	}

	if targetHost == "" {
		if tunnel != nil {
			tunnel.Close()
		}
		return models.DesktopSessionInfo{}, errors.New("远程桌面主机地址不能为空")
	}

	dialAddr := net.JoinHostPort(targetHost, fmt.Sprintf("%d", opts.Port))
	localAddr := ""
	tunneled := false
	if tunnel != nil {
		dialAddr = tunnel.LocalAddr()
		localAddr = dialAddr
		tunneled = true
	}

	desktopID := uuid.NewString()
	displayName := strings.TrimSpace(opts.Title)
	if displayName == "" {
		displayName = fmt.Sprintf("%s:%d", targetHost, opts.Port)
	}

	info := models.DesktopSessionInfo{
		DesktopID:    desktopID,
		ConnectionID: opts.ConnectionID,
		SSHSessionID: opts.SSHSessionID,
		Protocol:     proto,
		DesktopOS:    opts.DesktopOS,
		Name:         displayName,
		Host:         targetHost,
		Port:         opts.Port,
		Username:     opts.Username,
		LocalAddr:    localAddr,
		Tunneled:     tunneled,
		Width:        opts.Width,
		Height:       opts.Height,
		ConnectedAt:  time.Now().Format(time.RFC3339),
	}

	entry := &activeDesktop{
		info:   info,
		tunnel: tunnel,
	}

	if proto == "vnc" {
		vncCli, vErr := ConnectVNC(
			desktopID,
			dialAddr,
			opts.Password,
			opts.Quality,
			m.onFrame,
			m.onClipboard,
			m.handleSessionClosed,
		)
		if vErr != nil {
			if tunnel != nil {
				tunnel.Close()
			}
			return models.DesktopSessionInfo{}, vErr
		}
		entry.vnc = vncCli
		entry.info.Width = vncCli.Width()
		entry.info.Height = vncCli.Height()
		entry.info.DesktopName = vncCli.DesktopName()
		entry.info.Status = "connected"
	} else {
		cacheDir := m.store.GetSettings().CacheDir
		rdpSess, rErr := LaunchRDP(
			desktopID,
			dialAddr,
			tunneled,
			opts,
			cacheDir,
			m.handleSessionClosed,
		)
		if rErr != nil {
			if tunnel != nil {
				tunnel.Close()
			}
			return models.DesktopSessionInfo{}, rErr
		}
		entry.rdp = rdpSess
		entry.info.Status = "launched"
		entry.info.Message = "已启动 Windows 原生高清远程桌面窗口"
	}

	m.mu.Lock()
	m.sessions[desktopID] = entry
	m.mu.Unlock()

	return entry.info, nil
}

func (m *Manager) buildTunnelSSHConfig(cfg models.ConnectionConfig) (models.ConnectionConfig, error) {
	if strings.TrimSpace(cfg.SSHTunnelConnID) != "" {
		ref, ok := m.store.Get(cfg.SSHTunnelConnID)
		if !ok {
			return models.ConnectionConfig{}, errors.New("关联的 SSH 隧道连接配置不存在，请重新编辑保存")
		}
		return ref, nil
	}
	tunnelHost := strings.TrimSpace(cfg.SSHTunnelHost)
	if tunnelHost == "" {
		tunnelHost = strings.TrimSpace(cfg.Host)
	}
	if tunnelHost == "" {
		return models.ConnectionConfig{}, errors.New("已启用 SSH 隧道，但未填写 SSH 跳板机地址或关联 SSH 连接")
	}
	port := cfg.SSHTunnelPort
	if port <= 0 || port > 65535 {
		port = 22
	}
	authType := cfg.SSHTunnelAuthType
	if authType == "" {
		if strings.TrimSpace(cfg.SSHTunnelKeyPath) != "" && cfg.SSHTunnelPass == "" {
			authType = models.AuthPrivateKey
		} else {
			authType = models.AuthPassword
		}
	}
	tunnelUser := strings.TrimSpace(cfg.SSHTunnelUser)
	if tunnelUser == "" {
		tunnelUser = strings.TrimSpace(cfg.Username)
	}
	return models.ConnectionConfig{
		Host:           tunnelHost,
		Port:           port,
		Username:       tunnelUser,
		AuthType:       authType,
		Password:       cfg.SSHTunnelPass,
		PrivateKeyPath: strings.TrimSpace(cfg.SSHTunnelKeyPath),
		Passphrase:     cfg.SSHTunnelPassphrase,
	}, nil
}

func (m *Manager) handleSessionClosed(desktopID string, reason string) {
	m.mu.Lock()
	entry, ok := m.sessions[desktopID]
	if ok {
		delete(m.sessions, desktopID)
	}
	m.mu.Unlock()

	if ok && entry.tunnel != nil {
		entry.tunnel.Close()
	}
	if m.onClose != nil {
		m.onClose(desktopID, reason)
	}
}

func (m *Manager) getVNC(desktopID string) (*VNCClient, error) {
	m.mu.RLock()
	entry, ok := m.sessions[desktopID]
	m.mu.RUnlock()
	if !ok || entry.vnc == nil {
		return nil, errors.New("VNC 远程桌面会话不存在或已断开")
	}
	return entry.vnc, nil
}

// SendPointer forwards mouse events to an active VNC desktop session.
func (m *Manager) SendPointer(desktopID string, buttonMask int, x, y int) error {
	cli, err := m.getVNC(desktopID)
	if err != nil {
		return err
	}
	return cli.SendPointer(uint8(buttonMask&0xff), x, y)
}

// SendKey forwards keyboard X11 keysym events to an active VNC desktop session.
func (m *Manager) SendKey(desktopID string, keysym uint32, down bool) error {
	cli, err := m.getVNC(desktopID)
	if err != nil {
		return err
	}
	return cli.SendKey(keysym, down)
}

// SendClipboard syncs text to the remote VNC desktop clipboard.
func (m *Manager) SendClipboard(desktopID string, text string) error {
	cli, err := m.getVNC(desktopID)
	if err != nil {
		return err
	}
	return cli.SendClipboard(text)
}

// RequestFullFrame forces a full non-incremental screen refresh on an active VNC session.
func (m *Manager) RequestFullFrame(desktopID string) error {
	cli, err := m.getVNC(desktopID)
	if err != nil {
		return err
	}
	return cli.RequestFullFrame()
}

// SetQuality dynamically updates the JPEG encoding quality (35..95) of an active VNC session.
func (m *Manager) SetQuality(desktopID string, quality int) error {
	cli, err := m.getVNC(desktopID)
	if err != nil {
		return err
	}
	cli.SetQuality(quality)
	return nil
}

// Disconnect terminates an active RDP or VNC desktop session and closes its SSH tunnel.
func (m *Manager) Disconnect(desktopID string) error {
	m.mu.Lock()
	entry, ok := m.sessions[desktopID]
	if ok {
		delete(m.sessions, desktopID)
	}
	m.mu.Unlock()

	if !ok {
		return nil
	}
	if entry.vnc != nil {
		entry.vnc.Close()
	}
	if entry.rdp != nil {
		entry.rdp.Close()
	}
	if entry.tunnel != nil {
		entry.tunnel.Close()
	}
	return nil
}

// CloseBySSHSession closes any tunneled desktop sessions bound to a closing SSH session.
func (m *Manager) CloseBySSHSession(sshSessionID string) {
	if strings.TrimSpace(sshSessionID) == "" {
		return
	}
	m.mu.RLock()
	var ids []string
	for id, entry := range m.sessions {
		if entry.info.SSHSessionID == sshSessionID {
			ids = append(ids, id)
		}
	}
	m.mu.RUnlock()

	for _, id := range ids {
		_ = m.Disconnect(id)
	}
}

// CloseAll terminates all active remote desktop sessions and tunnels on app exit.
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
