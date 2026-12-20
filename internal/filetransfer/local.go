package filetransfer

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"termdock/internal/models"
)

func normalizeLocalPath(localPath string) string {
	cleaned := filepath.Clean(strings.TrimSpace(localPath))
	if runtime.GOOS == "windows" && len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += `\`
	}
	return cleaned
}

// GetLocalHomeDir returns the user's home directory on the local PC.
func (m *Manager) GetLocalHomeDir() string {
	dir, err := os.UserHomeDir()
	if err != nil || dir == "" {
		if runtime.GOOS == "windows" {
			return `C:\`
		}
		return "/"
	}
	return normalizeLocalPath(dir)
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
	cleaned := normalizeLocalPath(localPath)
	parent := filepath.Dir(cleaned)
	if parent == "" || parent == "." {
		return cleaned
	}
	return normalizeLocalPath(parent)
}

// ListLocalDir lists files and folders in a local directory.
func (m *Manager) ListLocalDir(localPath string) ([]models.FileEntry, error) {
	if strings.TrimSpace(localPath) == "" {
		localPath = m.GetLocalHomeDir()
	}
	cleaned := normalizeLocalPath(localPath)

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
		isDir := de.IsDir()
		size := info.Size()
		if info.Mode()&os.ModeSymlink != 0 {
			if targetInfo, stErr := os.Stat(filepath.Join(cleaned, de.Name())); stErr == nil {
				isDir = targetInfo.IsDir()
				size = targetInfo.Size()
			}
		}
		res = append(res, models.FileEntry{
			Name:    de.Name(),
			Path:    filepath.Join(cleaned, de.Name()),
			Size:    size,
			IsDir:   isDir,
			Mode:    info.Mode().String(),
			ModTime: info.ModTime().Format("2006-01-02 15:04:05"),
		})
	}
	sortEntries(res)
	return res, nil
}

// MakeLocalDir creates a folder on the local machine.
func (m *Manager) MakeLocalDir(localPath string) error {
	return os.MkdirAll(normalizeLocalPath(localPath), 0o755)
}

// RenameLocal renames or moves a local file or directory.
func (m *Manager) RenameLocal(oldPath, newPath string) error {
	return os.Rename(normalizeLocalPath(oldPath), normalizeLocalPath(newPath))
}

// DeleteLocal deletes a local file or directory recursively (without following top-level symlinks).
func (m *Manager) DeleteLocal(localPath string) error {
	cleaned := normalizeLocalPath(localPath)
	if info, err := os.Lstat(cleaned); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return os.Remove(cleaned)
	}
	return os.RemoveAll(cleaned)
}
