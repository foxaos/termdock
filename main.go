package main

import (
	"embed"
	"log"
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
	"termdock/internal/desktop"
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

	var (
		app        *application.App
		fileMgr    *filetransfer.Manager
		desktopMgr *desktop.Manager
	)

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
			if desktopMgr != nil {
				desktopMgr.CloseBySSHSession(sessionID)
			}
			if fileMgr != nil {
				fileMgr.CleanupSFTP(sessionID)
			}
			if app != nil {
				app.Event.Emit("ssh:closed", map[string]string{
					"sessionId": sessionID,
					"reason":    reason,
				})
			}
		},
	)

	fileMgr = filetransfer.NewManager(sshMgr, func(progress models.TransferProgress) {
		if app != nil {
			app.Event.Emit("transfer:progress", progress)
		}
	})

	desktopMgr = desktop.NewManager(
		store,
		sshMgr,
		func(frame models.DesktopFrameEvent) {
			if app != nil {
				app.Event.Emit("desktop:frame", frame)
			}
		},
		func(desktopID string, text string) {
			if app != nil {
				app.Event.Emit("desktop:clipboard", map[string]string{
					"desktopId": desktopID,
					"text":      text,
				})
			}
		},
		func(desktopID string, reason string) {
			if app != nil {
				app.Event.Emit("desktop:closed", map[string]string{
					"desktopId": desktopID,
					"reason":    reason,
				})
			}
		},
	)

	monCollector := monitor.NewCollector(sshMgr)
	dockerCollector := docker.NewCollector(sshMgr)
	screenMgr := screen.NewManager(sshMgr)

	appSvc := &AppService{store: store}
	connSvc := &ConnectionService{store: store}
	sshSvc := &SSHService{store: store, sshMgr: sshMgr, fileMgr: fileMgr, desktopMgr: desktopMgr}
	fileSvc := &FileService{store: store, fileMgr: fileMgr}
	monSvc := &MonitorService{collector: monCollector}
	dockerSvc := &DockerService{collector: dockerCollector}
	screenSvc := &ScreenService{manager: screenMgr}
	desktopSvc := &DesktopService{manager: desktopMgr}

	app = application.New(application.Options{
		Name:        "TermDock",
		Description: "Windows SSH / Remote Desktop (RDP & VNC) / SFTP / FTP Client",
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
			application.NewService(desktopSvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Windows: application.WindowsOptions{
			DisableQuitOnLastWindowClosed: false,
		},
	})

	appSvc.app = app

	winTitle := "TermDock — SSH / 远程桌面 (Windows & Ubuntu) / FTP 运维客户端"
	if store.GetLanguage() == "en" {
		winTitle = "TermDock — SSH / Remote Desktop (Windows & Ubuntu) / FTP Client"
	}

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            winTitle,
		Width:              1180,
		Height:             740,
		MinWidth:           760,
		MinHeight:          540,
		BackgroundColour: application.NewRGB(15, 23, 42),
		URL:              "/",
	})
	win.Center()

	defer func() {
		desktopMgr.CloseAll()
		fileMgr.CloseAll()
		sshMgr.CloseAll()
	}()

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
