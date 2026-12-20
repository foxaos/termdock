package desktop

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"termdock/internal/models"
)

// RDPSession manages a native Windows Remote Desktop (mstsc.exe) session
// with automatic credential registration (cmdkey) and optional SSH tunnel cleanup.
type RDPSession struct {
	desktopID       string
	rdpFilePath     string
	tempCredTargets []string
	cmd             *exec.Cmd
	onClose         func(desktopID string, reason string)

	mu     sync.Mutex
	closed bool
}

func deleteCmdKeyTargets(targets []string) {
	for _, t := range targets {
		ck := exec.Command("cmdkey", "/delete:"+t)
		hideWindow(ck)
		_ = ck.Run()
	}
}

// LaunchRDP verifies TCP reachability, prepares an .rdp profile and Windows Vault credential,
// and launches the native OS RDP client (mstsc.exe on Windows).
func LaunchRDP(
	desktopID string,
	targetAddr string,
	isTunneled bool,
	opts models.DesktopLaunchOptions,
	cacheDir string,
	onClose func(desktopID string, reason string),
) (*RDPSession, error) {
	// Pre-flight TCP reachability check so unreachable hosts/firewalls fail fast with a clear message
	probeConn, err := net.DialTimeout("tcp", targetAddr, 8*time.Second)
	if err != nil {
		return nil, fmt.Errorf("无法连接到远程桌面端口 (%s)，请确认目标主机已开启远程桌面(RDP/xrdp)且防火墙放行: %w", targetAddr, err)
	}
	_ = probeConn.Close()

	if runtime.GOOS != "windows" {
		return nil, fmt.Errorf("原生 RDP 客户端 (mstsc.exe) 仅在 Windows 系统上运行；Linux 目标也可切换为内置 VNC 模式连接")
	}

	if err := os.MkdirAll(cacheDir, 0o700); err != nil {
		cacheDir = os.TempDir()
	}

	hostOnly, portStr, splitErr := net.SplitHostPort(targetAddr)
	if splitErr != nil {
		hostOnly = targetAddr
		portStr = "3389"
	}

	fullUser := strings.TrimSpace(opts.Username)
	if strings.TrimSpace(opts.Domain) != "" && fullUser != "" && !strings.Contains(fullUser, `\`) && !strings.Contains(fullUser, "@") {
		fullUser = strings.TrimSpace(opts.Domain) + `\` + fullUser
	}

	var tempCredTargets []string
	if fullUser != "" && opts.Password != "" {
		targets := []string{"TERMSRV/" + hostOnly}
		if portStr != "" && portStr != "3389" {
			targets = append(targets, fmt.Sprintf("TERMSRV/%s:%s", hostOnly, portStr))
		}
		for _, t := range targets {
			ck := exec.Command("cmdkey", "/generic:"+t, "/user:"+fullUser, "/pass:"+opts.Password)
			hideWindow(ck)
			_ = ck.Run()
			if isTunneled {
				tempCredTargets = append(tempCredTargets, t)
			}
		}
	}

	width := opts.Width
	height := opts.Height
	if width <= 0 {
		width = 1600
	}
	if height <= 0 {
		height = 900
	}

	screenMode := 1
	if opts.Fullscreen {
		screenMode = 2
	}
	audioMode := 2 // Do not play
	if opts.RedirectAudio {
		audioMode = 0 // Play on this computer
	}
	driveFlag := 0
	if opts.RedirectDrives {
		driveFlag = 1
	}

	lines := []string{
		fmt.Sprintf("full address:s:%s", targetAddr),
		fmt.Sprintf("screen mode id:i:%d", screenMode),
		"use multimon:i:0",
		fmt.Sprintf("desktopwidth:i:%d", width),
		fmt.Sprintf("desktopheight:i:%d", height),
		"session bpp:i:32",
		"compression:i:1",
		"keyboardhook:i:2",
		"audiocapturemode:i:0",
		"videoplaybackmode:i:1",
		"connection type:i:7",
		"networkautodetect:i:1",
		"bandwidthautodetect:i:1",
		"displayconnectionbar:i:1",
		"enableworkspacereconnect:i:0",
		"Smart Sizing:i:1",
		"smart sizing:i:1",
		"dynamic resolution:i:1",
		"redirectclipboard:i:1",
		fmt.Sprintf("audiomode:i:%d", audioMode),
		fmt.Sprintf("redirectdrives:i:%d", driveFlag),
		"authentication level:i:0",
		"prompt for credentials:i:0",
		"negotiate security layer:i:1",
		"enablecredsspsupport:i:1",
	}
	if fullUser != "" {
		lines = append(lines, fmt.Sprintf("username:s:%s", fullUser))
	}

	rdpFilePath := filepath.Join(cacheDir, fmt.Sprintf("termdock-rdp-%s.rdp", desktopID))
	// Prepend UTF-8 BOM so mstsc.exe handles non-ASCII usernames/paths cleanly
	content := "\xEF\xBB\xBF" + strings.Join(lines, "\r\n") + "\r\n"
	if err := os.WriteFile(rdpFilePath, []byte(content), 0o600); err != nil {
		deleteCmdKeyTargets(tempCredTargets)
		return nil, fmt.Errorf("生成临时 RDP 配置文件失败: %w", err)
	}

	args := []string{rdpFilePath}
	if opts.AdminSession {
		args = append(args, "/admin")
	}
	if opts.Fullscreen {
		args = append(args, "/f")
	}

	cmd := exec.Command("mstsc.exe", args...)
	if err := cmd.Start(); err != nil {
		_ = os.Remove(rdpFilePath)
		deleteCmdKeyTargets(tempCredTargets)
		return nil, fmt.Errorf("启动 Windows 远程桌面 (mstsc.exe) 失败: %w", err)
	}

	sess := &RDPSession{
		desktopID:       desktopID,
		rdpFilePath:     rdpFilePath,
		tempCredTargets: tempCredTargets,
		cmd:             cmd,
		onClose:         onClose,
	}

	go sess.waitProcess()
	return sess, nil
}

func (r *RDPSession) waitProcess() {
	err := r.cmd.Wait()
	reason := "RDP 远程桌面窗口已关闭"
	if err != nil {
		reason = fmt.Sprintf("RDP 会话已结束 (%v)", err)
	}
	r.cleanupAndNotify(reason)
}

func (r *RDPSession) cleanupAndNotify(reason string) {
	r.mu.Lock()
	already := r.closed
	r.closed = true
	r.mu.Unlock()

	if already {
		return
	}

	// Clean up temporary .rdp file and ephemeral 127.0.0.1 tunnel credentials
	if r.rdpFilePath != "" {
		_ = os.Remove(r.rdpFilePath)
	}
	deleteCmdKeyTargets(r.tempCredTargets)

	if r.onClose != nil {
		r.onClose(r.desktopID, reason)
	}
}

// Close terminates the active mstsc.exe process (if running) and cleans up temporary resources.
func (r *RDPSession) Close() {
	r.mu.Lock()
	proc := (*os.Process)(nil)
	if !r.closed && r.cmd != nil {
		proc = r.cmd.Process
	}
	r.mu.Unlock()

	if proc != nil {
		_ = proc.Kill()
	}
	r.cleanupAndNotify("用户主动关闭 RDP 会话")
}
