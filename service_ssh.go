package main

import (
	"errors"

	"termdock/internal/desktop"
	"termdock/internal/filetransfer"
	"termdock/internal/models"
	"termdock/internal/sshclient"
	"termdock/internal/storage"
)

// SSHService exposes interactive SSH terminal operations, session cloning, and multi-terminal broadcast.
type SSHService struct {
	store      *storage.Store
	sshMgr     *sshclient.Manager
	fileMgr    *filetransfer.Manager
	desktopMgr *desktop.Manager
}

// Connect opens a new SSH interactive session using a saved connection ID.
func (s *SSHService) Connect(connectionID string, cols, rows int) (models.SessionInfo, error) {
	cfg, ok := s.store.Get(connectionID)
	if !ok {
		return models.SessionInfo{}, errors.New("未找到指定的连接配置")
	}
	return s.sshMgr.Connect(cfg, cols, rows)
}

// CloneSession duplicates an existing SSH terminal tab (falls back to saved connectionID if source tab disconnected).
func (s *SSHService) CloneSession(sessionID string, fallbackConnectionID string, cols, rows int) (models.SessionInfo, error) {
	if sessionID != "" {
		if info, err := s.sshMgr.CloneSession(sessionID, cols, rows); err == nil {
			return info, nil
		}
	}
	if fallbackConnectionID != "" {
		return s.Connect(fallbackConnectionID, cols, rows)
	}
	return models.SessionInfo{}, errors.New("原终端会话已断开且无法获取连接配置")
}

// Disconnect closes an active SSH session, its cached SFTP client, and any SSH-tunneled desktop session.
func (s *SSHService) Disconnect(sessionID string) error {
	if s.desktopMgr != nil {
		s.desktopMgr.CloseBySSHSession(sessionID)
	}
	if s.fileMgr != nil {
		s.fileMgr.CleanupSFTP(sessionID)
	}
	return s.sshMgr.Disconnect(sessionID)
}

// WriteInput writes terminal keystrokes to the remote PTY.
func (s *SSHService) WriteInput(sessionID string, data string) error {
	return s.sshMgr.WriteInput(sessionID, data)
}

// BroadcastInput concurrently writes keystrokes or commands to multiple SSH sessions.
func (s *SSHService) BroadcastInput(sessionIDs []string, data string) []models.BroadcastResult {
	return s.sshMgr.BroadcastInput(sessionIDs, data)
}

// Resize adjusts the remote PTY dimensions.
func (s *SSHService) Resize(sessionID string, cols, rows int) error {
	return s.sshMgr.Resize(sessionID, cols, rows)
}
