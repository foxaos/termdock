package main

import (
	"errors"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
	"termdock/internal/storage"
)

// AppService exposes native Windows dialogs and app-level helpers to the frontend.
type AppService struct {
	app   *application.App
	store *storage.Store
}

func (s *AppService) isEnglish() bool {
	return s.store != nil && s.store.GetLanguage() == "en"
}

func (s *AppService) notInitErr() error {
	if s.isEnglish() {
		return errors.New("application not initialized")
	}
	return errors.New("应用尚未初始化")
}

func isCancelledErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "cancel")
}

// PickUploadFile opens a native Windows file picker for uploading a local file.
func (s *AppService) PickUploadFile() (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	title := "选择要上传的本地文件"
	allLabel := "所有文件 (*.*)"
	if s.isEnglish() {
		title = "Select Local File to Upload"
		allLabel = "All Files (*.*)"
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle(title).
		AddFilter(allLabel, "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickPrivateKeyFile opens a native Windows file picker for SSH private keys.
func (s *AppService) PickPrivateKeyFile() (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	title := "选择 SSH 私钥文件"
	keyLabel := "私钥文件 (*.pem;*.key;*.ppk;*)"
	allLabel := "所有文件 (*.*)"
	if s.isEnglish() {
		title = "Select SSH Private Key File"
		keyLabel = "Private Key Files (*.pem;*.key;*.ppk;*)"
		allLabel = "All Files (*.*)"
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle(title).
		AddFilter(keyLabel, "*.pem;*.key;*.ppk;*").
		AddFilter(allLabel, "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickDownloadPath opens a native Windows save dialog for downloading a remote file.
func (s *AppService) PickDownloadPath(defaultFilename string) (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	msg := "选择文件保存位置"
	if s.isEnglish() {
		msg = "Save Downloaded File As"
	}
	path, err := s.app.Dialog.SaveFile().
		SetMessage(msg).
		SetFilename(defaultFilename).
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickDirectory opens a native Windows folder selection dialog.
func (s *AppService) PickDirectory(title string) (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	if strings.TrimSpace(title) == "" {
		if s.isEnglish() {
			title = "Select Data & Cache Directory"
		} else {
			title = "选择数据缓存目录"
		}
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle(title).
		CanChooseDirectories(true).
		CanChooseFiles(false).
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickImportJSONFile opens a native Windows file picker for importing connection JSON.
func (s *AppService) PickImportJSONFile() (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	title := "选择要导入的连接配置文件 (.json)"
	jsonLabel := "JSON 文件 (*.json)"
	allLabel := "所有文件 (*.*)"
	if s.isEnglish() {
		title = "Select Connection Config File (.json) to Import"
		jsonLabel = "JSON Files (*.json)"
		allLabel = "All Files (*.*)"
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle(title).
		AddFilter(jsonLabel, "*.json").
		AddFilter(allLabel, "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickExportJSONPath opens a native Windows save dialog for exporting connection JSON.
func (s *AppService) PickExportJSONPath(defaultFilename string) (string, error) {
	if s.app == nil {
		return "", s.notInitErr()
	}
	if strings.TrimSpace(defaultFilename) == "" {
		defaultFilename = "termdock-connections.json"
	}
	msg := "导出连接配置到 JSON 文件"
	jsonLabel := "JSON 文件 (*.json)"
	if s.isEnglish() {
		msg = "Export Connections to JSON File"
		jsonLabel = "JSON Files (*.json)"
	}
	path, err := s.app.Dialog.SaveFile().
		SetMessage(msg).
		SetFilename(defaultFilename).
		AddFilter(jsonLabel, "*.json").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}
