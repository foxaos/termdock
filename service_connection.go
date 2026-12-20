package main

import (
	"errors"

	"termdock/internal/models"
	"termdock/internal/storage"
)

// ConnectionService exposes SSH/FTP connection CRUD, import/export, language, and data directory settings.
type ConnectionService struct {
	store *storage.Store
}

// ListConnections returns all saved connections.
func (s *ConnectionService) ListConnections() []models.ConnectionConfig {
	return s.store.List()
}

// SaveConnection creates or updates a connection.
func (s *ConnectionService) SaveConnection(cfg models.ConnectionConfig) (models.ConnectionConfig, error) {
	return s.store.Save(cfg)
}

// DeleteConnection deletes a connection by ID.
func (s *ConnectionService) DeleteConnection(id string) error {
	return s.store.Delete(id)
}

// DuplicateConnection duplicates an existing connection.
func (s *ConnectionService) DuplicateConnection(id string) (models.ConnectionConfig, error) {
	return s.store.Duplicate(id)
}

// GetConnection fetches a single connection by ID.
func (s *ConnectionService) GetConnection(id string) (models.ConnectionConfig, error) {
	cfg, ok := s.store.Get(id)
	if !ok {
		return models.ConnectionConfig{}, errors.New("连接配置不存在")
	}
	return cfg, nil
}

// ExportConnections writes all saved connections to a portable JSON file.
func (s *ConnectionService) ExportConnections(filePath string) (int, error) {
	return s.store.ExportToFile(filePath)
}

// ImportConnections loads connections from a JSON file ("merge" or "replace").
func (s *ConnectionService) ImportConnections(filePath string, mode string) (models.ImportResult, error) {
	return s.store.ImportFromFile(filePath, mode)
}

// GetAppSettings returns the current data/cache directory paths and UI language.
func (s *ConnectionService) GetAppSettings() models.AppSettings {
	return s.store.GetSettings()
}

// GetLanguage returns the persisted UI language ("zh" or "en").
func (s *ConnectionService) GetLanguage() string {
	return s.store.GetLanguage()
}

// SetLanguage updates and persists the UI language ("zh" or "en").
func (s *ConnectionService) SetLanguage(lang string) (models.AppSettings, error) {
	return s.store.SetLanguage(lang)
}

// SetDataDir switches the data/cache directory and optionally migrates existing connections.
func (s *ConnectionService) SetDataDir(newDir string, migrate bool) (models.AppSettings, error) {
	return s.store.SetDataDir(newDir, migrate)
}

// ResetDataDir restores the default data/cache directory.
func (s *ConnectionService) ResetDataDir(migrate bool) (models.AppSettings, error) {
	return s.store.ResetDataDir(migrate)
}
