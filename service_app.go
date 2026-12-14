package main

import (
	"errors"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// AppService exposes native Windows dialogs and app-level helpers to the frontend.
type AppService struct {
	app *application.App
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
		return "", errors.New("应用尚未初始化")
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle("选择要上传的本地文件").
		AddFilter("所有文件 (*.*)", "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickPrivateKeyFile opens a native Windows file picker for SSH private keys.
func (s *AppService) PickPrivateKeyFile() (string, error) {
	if s.app == nil {
		return "", errors.New("应用尚未初始化")
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle("选择 SSH 私钥文件").
		AddFilter("私钥文件 (*.pem;*.key;*.ppk;*)", "*.pem;*.key;*.ppk;*").
		AddFilter("所有文件 (*.*)", "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickDownloadPath opens a native Windows save dialog for downloading a remote file.
func (s *AppService) PickDownloadPath(defaultFilename string) (string, error) {
	if s.app == nil {
		return "", errors.New("应用尚未初始化")
	}
	path, err := s.app.Dialog.SaveFile().
		SetMessage("选择文件保存位置").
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
		return "", errors.New("应用尚未初始化")
	}
	if strings.TrimSpace(title) == "" {
		title = "选择数据缓存目录"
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
		return "", errors.New("应用尚未初始化")
	}
	path, err := s.app.Dialog.OpenFile().
		SetTitle("选择要导入的连接配置文件 (.json)").
		AddFilter("JSON 文件 (*.json)", "*.json").
		AddFilter("所有文件 (*.*)", "*.*").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}

// PickExportJSONPath opens a native Windows save dialog for exporting connection JSON.
func (s *AppService) PickExportJSONPath(defaultFilename string) (string, error) {
	if s.app == nil {
		return "", errors.New("应用尚未初始化")
	}
	if strings.TrimSpace(defaultFilename) == "" {
		defaultFilename = "termdock-connections.json"
	}
	path, err := s.app.Dialog.SaveFile().
		SetMessage("导出连接配置到 JSON 文件").
		SetFilename(defaultFilename).
		AddFilter("JSON 文件 (*.json)", "*.json").
		PromptForSingleSelection()
	if isCancelledErr(err) {
		return "", nil
	}
	return path, err
}
