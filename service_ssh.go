package main

import (
	"errors"

	"termdock/internal/filetransfer"
	"termdock/internal/models"
	"termdock/internal/sshclient"
	"termdock/internal/storage"
)

// SSHService exposes interactive SSH terminal operations to the frontend.
type SSHService struct {
	store   *storage.Store
	sshMgr  *sshclient.Manager
	fileMgr *filetransfer.Manager
}

// Connect opens a new SSH interactive session using a saved connection ID.
func (s *SSHService) Connect(connectionID string, cols, rows int) (models.SessionInfo, error) {
	cfg, ok := s.store.Get(connectionID)
	if !ok {
		return models.SessionInfo{}, errors.New("未找到指定的连接配置")
	}
	return s.sshMgr.Connect(cfg, cols, rows)
}

// Disconnect closes an active SSH session and its associated SFTP client.
func (s *SSHService) Disconnect(sessionID string) error {
	s.fileMgr.CleanupSFTP(sessionID)
	return s.sshMgr.Disconnect(sessionID)
}

// WriteInput writes terminal keystrokes to the remote PTY.
func (s *SSHService) WriteInput(sessionID string, data string) error {
	return s.sshMgr.WriteInput(sessionID, data)
}

// Resize adjusts the remote PTY dimensions.
func (s *SSHService) Resize(sessionID string, cols, rows int) error {
	return s.sshMgr.Resize(sessionID, cols, rows)
}
