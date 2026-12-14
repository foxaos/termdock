package main

import (
	"termdock/internal/models"
	"termdock/internal/screen"
)

// ScreenService exposes remote GNU screen session management to the frontend.
type ScreenService struct {
	manager *screen.Manager
}

// GetScreenOverview checks screen installation and lists all screen sessions.
func (s *ScreenService) GetScreenOverview(sessionID string) (models.ScreenOverview, error) {
	return s.manager.GetOverview(sessionID)
}

// InstallScreen automatically installs GNU screen on the remote Linux host.
func (s *ScreenService) InstallScreen(sessionID string) (models.ScreenInstallResult, error) {
	return s.manager.InstallScreen(sessionID)
}

// CreateScreenSession creates a new detached GNU screen session.
func (s *ScreenService) CreateScreenSession(sessionID, name, initialCmd string) (models.ScreenSession, error) {
	return s.manager.CreateSession(sessionID, name, initialCmd)
}

// DeleteScreenSession terminates or wipes a GNU screen session.
func (s *ScreenService) DeleteScreenSession(sessionID, screenID string) error {
	return s.manager.DeleteSession(sessionID, screenID)
}

// DetachScreenSession detaches an attached GNU screen session without killing it.
func (s *ScreenService) DetachScreenSession(sessionID, screenID string) error {
	return s.manager.DetachSession(sessionID, screenID)
}

// WipeDeadScreenSessions removes all dead GNU screen sockets.
func (s *ScreenService) WipeDeadScreenSessions(sessionID string) (string, error) {
	return s.manager.WipeDeadSessions(sessionID)
}

// SendScreenCommand sends a shell command line into a running GNU screen session.
func (s *ScreenService) SendScreenCommand(sessionID, screenID, command string) error {
	return s.manager.SendCommand(sessionID, screenID, command)
}
