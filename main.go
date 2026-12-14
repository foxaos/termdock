package main

import (
	"embed"
	"log"
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
	"termdock/internal/docker"
	"termdock/internal/filetransfer"
	"termdock/internal/models"
	"termdock/internal/monitor"
	"termdock/internal/screen"
	"termdock/internal/sshclient"
	"termdock/internal/storage"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func main() {
	store, err := storage.NewStore()
	if err != nil {
		log.Fatalf("初始化本地连接存储失败: %v", err)
	}

	var app *application.App

	sshMgr := sshclient.NewManager(
		func(sessionID string, base64Data string) {
			if app != nil {
				app.Event.Emit("ssh:output", map[string]string{
					"sessionId": sessionID,
					"data":      base64Data,
				})
			}
		},
		func(sessionID string, reason string) {
			if app != nil {
				app.Event.Emit("ssh:closed", map[string]string{
					"sessionId": sessionID,
					"reason":    reason,
				})
			}
		},
	)

	fileMgr := filetransfer.NewManager(sshMgr, func(progress models.TransferProgress) {
		if app != nil {
			app.Event.Emit("transfer:progress", progress)
		}
	})

	monCollector := monitor.NewCollector(sshMgr)
	dockerCollector := docker.NewCollector(sshMgr)
	screenMgr := screen.NewManager(sshMgr)

	appSvc := &AppService{}
	connSvc := &ConnectionService{store: store}
	sshSvc := &SSHService{store: store, sshMgr: sshMgr, fileMgr: fileMgr}
	fileSvc := &FileService{store: store, fileMgr: fileMgr}
	monSvc := &MonitorService{collector: monCollector}
	dockerSvc := &DockerService{collector: dockerCollector}
	screenSvc := &ScreenService{manager: screenMgr}

	app = application.New(application.Options{
		Name:        "TermDock",
		Description: "Windows SSH / SFTP / FTP 桌面客户端（含服务器资源监控、Docker 与 Screen 管理）",
		Icon:        appIcon,
		LogLevel:    slog.LevelWarn,
		Services: []application.Service{
			application.NewService(appSvc),
			application.NewService(connSvc),
			application.NewService(sshSvc),
			application.NewService(fileSvc),
			application.NewService(monSvc),
			application.NewService(dockerSvc),
			application.NewService(screenSvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Windows: application.WindowsOptions{
			DisableQuitOnLastWindowClosed: false,
		},
	})

	appSvc.app = app

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "TermDock — SSH / FTP 客户端 & 服务器监控",
		Width:            1360,
		Height:           860,
		MinWidth:         1024,
		MinHeight:        680,
		BackgroundColour: application.NewRGB(15, 23, 42),
		URL:              "/",
	})
	win.Center()

	defer func() {
		fileMgr.CloseAll()
		sshMgr.CloseAll()
	}()

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
