package filetransfer

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"termdock/internal/models"
)

// GetLocalHomeDir returns the user's home directory on the local PC.
func (m *Manager) GetLocalHomeDir() string {
	dir, err := os.UserHomeDir()
	if err != nil || dir == "" {
		if runtime.GOOS == "windows" {
			return `C:\`
		}
		return "/"
	}
	return filepath.Clean(dir)
}

// ListLocalDrives returns available drive roots on Windows (e.g., C:\, D:\) or ["/"] on Unix.
func (m *Manager) ListLocalDrives() []string {
	if runtime.GOOS != "windows" {
		return []string{"/"}
	}
	var drives []string
	for ch := 'A'; ch <= 'Z'; ch++ {
		root := fmt.Sprintf("%c:\\", ch)
		if info, err := os.Stat(root); err == nil && info.IsDir() {
			drives = append(drives, root)
		}
	}
	if len(drives) == 0 {
		drives = append(drives, `C:\`)
	}
	return drives
}

// GetLocalParentDir computes the parent directory of localPath safely across Windows drives.
func (m *Manager) GetLocalParentDir(localPath string) string {
	cleaned := filepath.Clean(localPath)
	parent := filepath.Dir(cleaned)
	if parent == "" || parent == "." {
		return cleaned
	}
	return parent
}

// ListLocalDir lists files and folders in a local directory.
func (m *Manager) ListLocalDir(localPath string) ([]models.FileEntry, error) {
	if strings.TrimSpace(localPath) == "" {
		localPath = m.GetLocalHomeDir()
	}
	cleaned := filepath.Clean(localPath)
	// On Windows, "C:" without trailing backslash refers to current dir on C:; normalize to "C:\"
	if runtime.GOOS == "windows" && len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += `\`
	}

	dirEntries, err := os.ReadDir(cleaned)
	if err != nil {
		return nil, fmt.Errorf("读取本地目录失败 (%s): %w", cleaned, err)
	}

	res := make([]models.FileEntry, 0, len(dirEntries))
	for _, de := range dirEntries {
		info, err := de.Info()
		if err != nil {
			continue
		}
		res = append(res, models.FileEntry{
			Name:    de.Name(),
			Path:    filepath.Join(cleaned, de.Name()),
			Size:    info.Size(),
			IsDir:   de.IsDir(),
			Mode:    info.Mode().String(),
			ModTime: info.ModTime().Format("2006-01-02 15:04:05"),
		})
	}
	sortEntries(res)
	return res, nil
}

// MakeLocalDir creates a folder on the local machine.
func (m *Manager) MakeLocalDir(localPath string) error {
	return os.MkdirAll(localPath, 0o755)
}

// RenameLocal renames or moves a local file or directory.
func (m *Manager) RenameLocal(oldPath, newPath string) error {
	return os.Rename(oldPath, newPath)
}

// DeleteLocal deletes a local file or directory recursively.
func (m *Manager) DeleteLocal(localPath string) error {
	return os.RemoveAll(localPath)
}
