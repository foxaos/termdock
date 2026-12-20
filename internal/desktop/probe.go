package desktop

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"termdock/internal/models"
)

var (
	safeGeometryRegexp = regexp.MustCompile(`^[0-9]{3,4}x[0-9]{3,4}$`)
	safeDisplayRegexp  = regexp.MustCompile(`^:[0-9]{1,2}$`)
	listenPortRegexp   = regexp.MustCompile(`([0-9.*:\[\]a-fA-F%_-]+):(59[0-1][0-9])\b`)
	procInfoRegexp     = regexp.MustCompile(`users:\(\("([^"]+)",pid=([0-9]+)`)
)

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "'\"'\"'") + "'"
}

// ProbeRemoteDesktop inspects an active SSH host (Ubuntu/Linux or Windows OpenSSH)
// to detect desktop environments, running VNC displays (5900-5919), and RDP/xrdp (3389).
func (m *Manager) ProbeRemoteDesktop(sshSessionID string) (models.RemoteDesktopProbe, error) {
	probe := models.RemoteDesktopProbe{
		OSFamily:    "unknown",
		VNCDisplays: []models.VNCDisplayItem{},
	}

	unameOut, err := m.sshMgr.RunCommand(sshSessionID, "uname -s 2>/dev/null")
	trimmedUname := strings.TrimSpace(unameOut)

	// Check if target is Windows OpenSSH server when POSIX uname is absent
	if err != nil || (!strings.Contains(trimmedUname, "Linux") && !strings.Contains(trimmedUname, "Darwin") && !strings.Contains(trimmedUname, "BSD")) {
		winOut, winErr := m.sshMgr.RunCommand(sshSessionID, "cmd /c \"ver & netstat -an\"")
		if winErr == nil && (strings.Contains(strings.ToLower(winOut), "windows") || strings.Contains(winOut, ":3389")) {
			probe.OSFamily = "windows"
			probe.DesktopEnv = "Windows Explorer GUI"
			probe.XRDPInstalled = true
			for _, line := range strings.Split(winOut, "\n") {
				t := strings.TrimSpace(line)
				if strings.Contains(strings.ToLower(t), "microsoft windows") && probe.OSPrettyName == "" {
					probe.OSPrettyName = t
				}
				if strings.Contains(t, ":3389 ") && strings.Contains(strings.ToUpper(t), "LISTENING") {
					probe.XRDPRunning = true
					probe.RDPPort = 3389
				}
				for p := 5900; p <= 5909; p++ {
					tag := fmt.Sprintf(":%d ", p)
					if strings.Contains(t, tag) && strings.Contains(strings.ToUpper(t), "LISTENING") {
						probe.VNCInstalled = true
						probe.VNCDisplays = append(probe.VNCDisplays, models.VNCDisplayItem{
							Display: fmt.Sprintf(":%d", p-5900),
							Port:    p,
							Process: "Windows VNC Server",
							Listen:  "0.0.0.0",
						})
					}
				}
			}
			if probe.OSPrettyName == "" {
				probe.OSPrettyName = "Microsoft Windows"
			}
			probe.RecommendedMode = "rdp"
			return probe, nil
		}
		if err != nil {
			probe.Error = fmt.Sprintf("探测远程系统失败: %v", err)
			return probe, nil
		}
	}

	probe.OSFamily = "linux"
	script := `
echo "===OS==="
(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"') || uname -sr
echo "===DE==="
if command -v xfce4-session >/dev/null 2>&1; then echo "XFCE4"
elif command -v gnome-session >/dev/null 2>&1 || command -v gnome-shell >/dev/null 2>&1; then echo "GNOME"
elif command -v startplasma-x11 >/dev/null 2>&1; then echo "KDE Plasma"
elif command -v mate-session >/dev/null 2>&1; then echo "MATE"
elif command -v startlxqt >/dev/null 2>&1; then echo "LXQt"
elif command -v startlxde >/dev/null 2>&1; then echo "LXDE"
else echo ""
fi
echo "===XRDP_BIN==="
command -v xrdp 2>/dev/null || true
echo "===VNC_BIN==="
for b in tigervncserver vncserver tightvncserver x11vnc Xtigervnc Xvnc; do
  if command -v "$b" >/dev/null 2>&1; then echo "$b"; break; fi
done
echo "===PORTS==="
(ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null || ss -tln 2>/dev/null || netstat -tln 2>/dev/null) || true
echo "===VNCLIST==="
(vncserver -list 2>/dev/null || tigervncserver -list 2>/dev/null) || true
`
	out, runErr := m.sshMgr.RunCommand(sshSessionID, script)
	if runErr != nil && strings.TrimSpace(out) == "" {
		probe.Error = fmt.Sprintf("检测 Linux 桌面环境失败: %v", runErr)
		return probe, nil
	}

	section := ""
	seenPorts := make(map[int]bool)

	for _, rawLine := range strings.Split(out, "\n") {
		line := strings.TrimSpace(rawLine)
		switch line {
		case "===OS===", "===DE===", "===XRDP_BIN===", "===VNC_BIN===", "===PORTS===", "===VNCLIST===":
			section = line
			continue
		}
		if line == "" {
			continue
		}

		switch section {
		case "===OS===":
			if probe.OSPrettyName == "" {
				probe.OSPrettyName = line
			}
		case "===DE===":
			if probe.DesktopEnv == "" {
				probe.DesktopEnv = line
			}
		case "===XRDP_BIN===":
			probe.XRDPInstalled = true
		case "===VNC_BIN===":
			if probe.VNCServerBin == "" {
				probe.VNCInstalled = true
				probe.VNCServerBin = line
			}
		case "===PORTS===":
			if strings.Contains(line, ":3389 ") || strings.HasSuffix(line, ":3389") || strings.Contains(line, ":3389\t") {
				probe.XRDPRunning = true
				probe.XRDPInstalled = true
				probe.RDPPort = 3389
			}
			if m := listenPortRegexp.FindStringSubmatch(line); len(m) == 3 {
				port, _ := strconv.Atoi(m[2])
				if port >= 5900 && port <= 5919 && !seenPorts[port] {
					seenPorts[port] = true
					probe.VNCInstalled = true
					listenHost := strings.Trim(m[1], "[]")
					procName := "VNC Server"
					pid := ""
					if pm := procInfoRegexp.FindStringSubmatch(line); len(pm) == 3 {
						procName = pm[1]
						pid = pm[2]
					}
					probe.VNCDisplays = append(probe.VNCDisplays, models.VNCDisplayItem{
						Display: fmt.Sprintf(":%d", port-5900),
						Port:    port,
						PID:     pid,
						Process: procName,
						Listen:  listenHost,
					})
				}
			}
		case "===VNCLIST===":
			fields := strings.Fields(line)
			if len(fields) >= 2 && strings.HasPrefix(fields[0], ":") {
				dispNum, convErr := strconv.Atoi(strings.TrimPrefix(fields[0], ":"))
				if convErr == nil && dispNum >= 0 && dispNum <= 19 {
					port := 5900 + dispNum
					if !seenPorts[port] {
						seenPorts[port] = true
						probe.VNCInstalled = true
						probe.VNCDisplays = append(probe.VNCDisplays, models.VNCDisplayItem{
							Display: fields[0],
							Port:    port,
							PID:     fields[1],
							Process: "Xvnc",
							Listen:  "127.0.0.1",
						})
					}
				}
			}
		}
	}

	switch {
	case len(probe.VNCDisplays) > 0:
		probe.RecommendedMode = "vnc"
	case probe.XRDPRunning:
		probe.RecommendedMode = "rdp"
	case probe.VNCInstalled && probe.DesktopEnv != "":
		probe.RecommendedMode = "vnc"
	default:
		probe.RecommendedMode = "setup"
	}

	return probe, nil
}

// StartRemoteVNC configures ~/.vnc/passwd and ~/.vnc/xstartup (plus ~/.config/tigervnc for Ubuntu 24.04+)
// and launches a VNC display on Ubuntu/Linux.
func (m *Manager) StartRemoteVNC(sshSessionID string, displayNum int, geometry string, vncPassword string) (models.DesktopSetupResult, error) {
	res := models.DesktopSetupResult{
		Mode: "vnc",
	}

	sess, err := m.sshMgr.GetSession(sshSessionID)
	if err != nil {
		res.Error = err.Error()
		return res, err
	}

	if displayNum <= 0 || displayNum > 19 {
		displayNum = 1
	}
	geometry = strings.TrimSpace(geometry)
	if !safeGeometryRegexp.MatchString(geometry) {
		geometry = "1600x900"
	}

	pw := strings.TrimSpace(vncPassword)
	if pw == "" {
		pw = sess.Config.Password
	}
	if len(pw) < 6 {
		res.Error = "VNC 桌面密码长度至少需要 6 位，请在输入框中设置 VNC 密码"
		return res, nil
	}

	disp := fmt.Sprintf(":%d", displayNum)
	port := 5900 + displayNum
	res.Display = disp
	res.Port = port

	startScript := fmt.Sprintf(`
set -e
mkdir -p "$HOME/.vnc" "$HOME/.config/tigervnc"
chmod 700 "$HOME/.vnc" "$HOME/.config/tigervnc"

read -r VNC_PW
if command -v vncpasswd >/dev/null 2>&1; then
  printf '%%s\n' "$VNC_PW" | vncpasswd -f > "$HOME/.vnc/passwd"
  chmod 600 "$HOME/.vnc/passwd"
  cp -f "$HOME/.vnc/passwd" "$HOME/.config/tigervnc/passwd" 2>/dev/null || true
  chmod 600 "$HOME/.config/tigervnc/passwd" 2>/dev/null || true
fi

if [ ! -x "$HOME/.vnc/xstartup" ]; then
  cat > "$HOME/.vnc/xstartup" << 'EOF'
#!/bin/sh
unset SESSION_MANAGER
unset DBUS_SESSION_BUS_ADDRESS
export XKL_XMODMAP_DISABLE=1
[ -r "$HOME/.Xresources" ] && xrdb "$HOME/.Xresources"

launch_de() {
  if command -v dbus-launch >/dev/null 2>&1; then
    exec dbus-launch --exit-with-session "$@"
  else
    exec "$@"
  fi
}

if command -v startxfce4 >/dev/null 2>&1; then
  launch_de startxfce4
elif command -v mate-session >/dev/null 2>&1; then
  launch_de mate-session
elif command -v startlxqt >/dev/null 2>&1; then
  launch_de startlxqt
elif command -v startlxde >/dev/null 2>&1; then
  launch_de startlxde
elif command -v gnome-session >/dev/null 2>&1; then
  export XDG_SESSION_TYPE=x11
  export GDK_BACKEND=x11
  launch_de gnome-session
elif command -v x-window-manager >/dev/null 2>&1; then
  exec x-window-manager
else
  exec xterm
fi
EOF
  chmod 755 "$HOME/.vnc/xstartup"
fi

if [ ! -x "$HOME/.config/tigervnc/xstartup" ]; then
  cp -f "$HOME/.vnc/xstartup" "$HOME/.config/tigervnc/xstartup" 2>/dev/null || true
  chmod 755 "$HOME/.config/tigervnc/xstartup" 2>/dev/null || true
fi

VNC_CMD=""
for b in tigervncserver vncserver tightvncserver; do
  if command -v "$b" >/dev/null 2>&1; then VNC_CMD="$b"; break; fi
done

if [ -z "$VNC_CMD" ]; then
  if command -v x11vnc >/dev/null 2>&1; then
    nohup x11vnc -forever -shared -rfbport %d -passwd "$VNC_PW" >/tmp/termdock_x11vnc.log 2>&1 &
    sleep 1
    echo "Started x11vnc on port %d"
    exit 0
  fi
  echo "__NO_VNC_BIN__"
  exit 1
fi

"$VNC_CMD" -kill %s >/dev/null 2>&1 || true
"$VNC_CMD" %s -geometry %s -depth 24 2>&1
`, port, port, shellQuote(disp), shellQuote(disp), shellQuote(geometry))

	out, runErr := m.sshMgr.RunCommandWithStdin(
		sshSessionID,
		fmt.Sprintf("sh -c %s 2>&1", shellQuote(startScript)),
		pw+"\n",
	)
	res.Output = strings.TrimSpace(out)

	if strings.Contains(out, "__NO_VNC_BIN__") {
		res.Error = "远程主机尚未安装 VNC 服务端（TigerVNC / TightVNC / x11vnc），请先点击“一键部署桌面服务”"
		return res, nil
	}
	if runErr != nil {
		res.Error = fmt.Sprintf("启动 VNC 桌面 (%s) 失败: %v", disp, runErr)
		return res, nil
	}

	res.Success = true
	return res, nil
}

// StopRemoteVNC stops a running VNC display (e.g. ":1") on the remote Linux host.
func (m *Manager) StopRemoteVNC(sshSessionID string, display string) error {
	display = strings.TrimSpace(display)
	if !safeDisplayRegexp.MatchString(display) {
		return errors.New("非法的 VNC 显示编号（示例 :1）")
	}
	cmd := fmt.Sprintf(
		`for b in tigervncserver vncserver tightvncserver; do if command -v "$b" >/dev/null 2>&1; then "$b" -kill %s 2>&1 && exit 0; fi; done`,
		shellQuote(display),
	)
	_, err := m.sshMgr.RunCommand(sshSessionID, cmd)
	return err
}

// SetupRemoteDesktop automatically installs XFCE4 + TigerVNC (mode="vnc") or XFCE4 + XRDP (mode="xrdp")
// on Ubuntu / Debian / RHEL / Fedora hosts over SSH.
func (m *Manager) SetupRemoteDesktop(sshSessionID string, mode string, vncPassword string) (models.DesktopSetupResult, error) {
	if mode != "xrdp" {
		mode = "vnc"
	}
	res := models.DesktopSetupResult{Mode: mode}

	sess, err := m.sshMgr.GetSession(sshSessionID)
	if err != nil {
		res.Error = err.Error()
		return res, err
	}

	envOut, err := m.sshMgr.RunCommand(sshSessionID, `
uid=$(id -u 2>/dev/null || echo 1000)
pm=""
for p in apt-get dnf yum; do
  if command -v "$p" >/dev/null 2>&1; then pm="$p"; break; fi
done
sudo_mode="none"
if [ "$uid" = "0" ]; then
  sudo_mode="root"
elif command -v sudo >/dev/null 2>&1; then
  if sudo -n true 2>/dev/null; then sudo_mode="nopass"; else sudo_mode="pass"; fi
fi
echo "PM=$pm"
echo "SUDO=$sudo_mode"
`)
	if err != nil && strings.TrimSpace(envOut) == "" {
		res.Error = fmt.Sprintf("检测远程包管理器失败: %v", err)
		return res, nil
	}

	var pm, sudoMode string
	for _, line := range strings.Split(envOut, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "PM=") {
			pm = strings.TrimPrefix(line, "PM=")
		} else if strings.HasPrefix(line, "SUDO=") {
			sudoMode = strings.TrimPrefix(line, "SUDO=")
		}
	}
	res.PackageManager = pm

	if pm == "" {
		res.Error = "未识别到 apt-get / dnf / yum 包管理器，请手动在远程终端安装桌面环境与 VNC/XRDP"
		return res, nil
	}

	var installBody string
	switch pm {
	case "apt-get":
		if mode == "xrdp" {
			installBody = "export DEBIAN_FRONTEND=noninteractive && apt-get update -qq && apt-get install -y -qq xfce4 xfce4-goodies dbus-x11 xrdp && adduser xrdp ssl-cert >/dev/null 2>&1 || true && (systemctl enable --now xrdp || service xrdp restart)"
		} else {
			installBody = "export DEBIAN_FRONTEND=noninteractive && apt-get update -qq && apt-get install -y -qq xfce4 xfce4-goodies dbus-x11 x11-xserver-utils tigervnc-standalone-server tigervnc-common"
		}
	case "dnf":
		if mode == "xrdp" {
			installBody = "dnf install -y epel-release >/dev/null 2>&1 || true; dnf install -y xfce4-session xfwm4 xfce4-panel xfce4-terminal dbus-x11 xrdp && systemctl enable --now xrdp"
		} else {
			installBody = "dnf install -y epel-release >/dev/null 2>&1 || true; dnf install -y xfce4-session xfwm4 xfce4-panel xfce4-terminal dbus-x11 tigervnc-server"
		}
	case "yum":
		if mode == "xrdp" {
			installBody = "yum install -y epel-release >/dev/null 2>&1 || true; yum install -y xfce4-session xfwm4 xfce4-panel xfce4-terminal dbus-x11 xrdp && systemctl enable --now xrdp"
		} else {
			installBody = "yum install -y epel-release >/dev/null 2>&1 || true; yum install -y xfce4-session xfwm4 xfce4-panel xfce4-terminal dbus-x11 tigervnc-server"
		}
	}

	var out string
	var runErr error
	switch sudoMode {
	case "root":
		out, runErr = m.sshMgr.RunCommand(sshSessionID, fmt.Sprintf("sh -c %s 2>&1", shellQuote(installBody)))
	case "nopass":
		out, runErr = m.sshMgr.RunCommand(sshSessionID, fmt.Sprintf("sudo -n sh -c %s 2>&1", shellQuote(installBody)))
	case "pass":
		if sess.Config.Password == "" {
			res.Error = "当前非 root 用户且需要 sudo 密码，但此 SSH 连接使用私钥登录未保存密码，请在终端手动执行安装"
			return res, nil
		}
		out, runErr = m.sshMgr.RunCommandWithStdin(
			sshSessionID,
			fmt.Sprintf("sudo -S -p '' sh -c %s 2>&1", shellQuote(installBody)),
			sess.Config.Password+"\n",
		)
	default:
		res.Error = "当前用户既非 root 也无 sudo 权限，无法自动安装桌面组件"
		return res, nil
	}

	res.Output = strings.TrimSpace(out)
	if runErr != nil {
		res.Error = fmt.Sprintf("安装远程桌面服务失败 (%s): %v", pm, runErr)
		return res, nil
	}

	if mode == "xrdp" {
		_, _ = m.sshMgr.RunCommand(sshSessionID, `echo "xfce4-session" > "$HOME/.xsession" && chmod 644 "$HOME/.xsession"`)
		res.Success = true
		res.Port = 3389
		return res, nil
	}

	// Automatically start VNC display :1 after installing XFCE4 + TigerVNC
	startRes, _ := m.StartRemoteVNC(sshSessionID, 1, "1600x900", vncPassword)
	if startRes.Output != "" {
		res.Output = res.Output + "\n\n" + startRes.Output
	}
	if !startRes.Success {
		res.Error = startRes.Error
		return res, nil
	}

	res.Success = true
	res.Display = startRes.Display
	res.Port = startRes.Port
	return res, nil
}
