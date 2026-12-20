package main

import (
	"termdock/internal/desktop"
	"termdock/internal/models"
)

// DesktopService exposes Windows & Ubuntu/Linux Remote Desktop (RDP & embedded VNC)
// operations to the Wails v3 frontend.
type DesktopService struct {
	manager *desktop.Manager
}

// ConnectSaved starts an RDP or VNC remote desktop session from a saved connection ID.
func (s *DesktopService) ConnectSaved(connectionID string) (models.DesktopSessionInfo, error) {
	return s.manager.ConnectFromSaved(connectionID)
}

// ConnectCustom starts an RDP or VNC session with custom parameters (including SSH-tunneled desktop).
func (s *DesktopService) ConnectCustom(opts models.DesktopLaunchOptions) (models.DesktopSessionInfo, error) {
	return s.manager.ConnectCustom(opts)
}

// Disconnect terminates an active RDP or VNC session and any associated SSH tunnel.
func (s *DesktopService) Disconnect(desktopID string) error {
	return s.manager.Disconnect(desktopID)
}

// SendPointer forwards mouse movement, button clicks, and scroll wheel events to a VNC session.
func (s *DesktopService) SendPointer(desktopID string, buttonMask int, x, y int) error {
	return s.manager.SendPointer(desktopID, buttonMask, x, y)
}

// SendKey forwards X11 keysym press/release events to a VNC session.
func (s *DesktopService) SendKey(desktopID string, keysym uint32, down bool) error {
	return s.manager.SendKey(desktopID, keysym, down)
}

// SendClipboard copies text into the remote VNC desktop clipboard.
func (s *DesktopService) SendClipboard(desktopID string, text string) error {
	return s.manager.SendClipboard(desktopID, text)
}

// RefreshFrame requests a full screen refresh for an active VNC session.
func (s *DesktopService) RefreshFrame(desktopID string) error {
	return s.manager.RequestFullFrame(desktopID)
}

// SetQuality dynamically adjusts VNC JPEG streaming quality (35..95).
func (s *DesktopService) SetQuality(desktopID string, quality int) error {
	return s.manager.SetQuality(desktopID, quality)
}

// ProbeSSHDesktop inspects an active SSH server for Ubuntu/Linux or Windows remote desktop capabilities.
func (s *DesktopService) ProbeSSHDesktop(sshSessionID string) (models.RemoteDesktopProbe, error) {
	return s.manager.ProbeRemoteDesktop(sshSessionID)
}

// StartRemoteVNC starts a VNC desktop display (e.g. :1 on port 5901) on a remote Ubuntu/Linux server.
func (s *DesktopService) StartRemoteVNC(sshSessionID string, displayNum int, geometry string, vncPassword string) (models.DesktopSetupResult, error) {
	return s.manager.StartRemoteVNC(sshSessionID, displayNum, geometry, vncPassword)
}

// StopRemoteVNC stops a running VNC display on a remote Ubuntu/Linux server.
func (s *DesktopService) StopRemoteVNC(sshSessionID string, display string) error {
	return s.manager.StopRemoteVNC(sshSessionID, display)
}

// SetupRemoteDesktop automatically installs XFCE4 + TigerVNC ("vnc") or XFCE4 + XRDP ("xrdp") over SSH.
func (s *DesktopService) SetupRemoteDesktop(sshSessionID string, mode string, vncPassword string) (models.DesktopSetupResult, error) {
	return s.manager.SetupRemoteDesktop(sshSessionID, mode, vncPassword)
}
