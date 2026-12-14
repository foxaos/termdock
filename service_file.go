package main

import (
	"errors"

	"termdock/internal/filetransfer"
	"termdock/internal/models"
	"termdock/internal/storage"
)

// FileService exposes unified local PC, SFTP, and FTP/FTPS file management to the frontend.
type FileService struct {
	store   *storage.Store
	fileMgr *filetransfer.Manager
}

// --- Local PC filesystem methods ---

func (s *FileService) GetLocalHomeDir() string {
	return s.fileMgr.GetLocalHomeDir()
}

func (s *FileService) ListLocalDrives() []string {
	return s.fileMgr.ListLocalDrives()
}

func (s *FileService) GetLocalParentDir(localPath string) string {
	return s.fileMgr.GetLocalParentDir(localPath)
}

func (s *FileService) ListLocalDir(localPath string) ([]models.FileEntry, error) {
	return s.fileMgr.ListLocalDir(localPath)
}

func (s *FileService) MakeLocalDir(localPath string) error {
	return s.fileMgr.MakeLocalDir(localPath)
}

func (s *FileService) RenameLocal(oldPath, newPath string) error {
	return s.fileMgr.RenameLocal(oldPath, newPath)
}

func (s *FileService) DeleteLocal(localPath string) error {
	return s.fileMgr.DeleteLocal(localPath)
}

// --- Remote SFTP / FTP / FTPS methods ---

func (s *FileService) ConnectFTP(connectionID string) (models.SessionInfo, error) {
	cfg, ok := s.store.Get(connectionID)
	if !ok {
		return models.SessionInfo{}, errors.New("未找到指定的连接配置")
	}
	return s.fileMgr.ConnectFTP(cfg)
}

func (s *FileService) DisconnectFTP(sessionID string) error {
	return s.fileMgr.DisconnectFTP(sessionID)
}

func (s *FileService) GetHomeDir(sessionID string) (string, error) {
	return s.fileMgr.GetHomeDir(sessionID)
}

func (s *FileService) ListDir(sessionID, remotePath string) ([]models.FileEntry, error) {
	return s.fileMgr.ListDir(sessionID, remotePath)
}

func (s *FileService) MakeDir(sessionID, remotePath string) error {
	return s.fileMgr.MakeDir(sessionID, remotePath)
}

func (s *FileService) Rename(sessionID, oldPath, newPath string) error {
	return s.fileMgr.Rename(sessionID, oldPath, newPath)
}

func (s *FileService) Delete(sessionID, remotePath string, isDir bool) error {
	return s.fileMgr.Delete(sessionID, remotePath, isDir)
}

func (s *FileService) UploadFile(sessionID, localPath, remoteDir string) (models.TransferProgress, error) {
	return s.fileMgr.UploadFile(sessionID, localPath, remoteDir)
}

func (s *FileService) DownloadFile(sessionID, remotePath, localPath string) (models.TransferProgress, error) {
	return s.fileMgr.DownloadFile(sessionID, remotePath, localPath)
}

// UploadItems batch-uploads multiple local files/folders to remoteDir.
func (s *FileService) UploadItems(sessionID string, localPaths []string, remoteDir string) error {
	return s.fileMgr.UploadItems(sessionID, localPaths, remoteDir)
}

// DownloadItems batch-downloads multiple remote files/folders to localDir.
func (s *FileService) DownloadItems(sessionID string, items []models.RemoteTransferItem, localDir string) error {
	return s.fileMgr.DownloadItems(sessionID, items, localDir)
}
