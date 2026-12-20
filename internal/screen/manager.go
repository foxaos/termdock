package screen

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"termdock/internal/models"
	"termdock/internal/sshclient"
)

var (
	safeScreenName   = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$`)
	safeScreenID     = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.:@-]{0,160}$`)
	screenLineRegexp = regexp.MustCompile(`^\s*(\d+)\.([^\s\t]+)\s+(.+)$`)
	parenGroupRegexp = regexp.MustCompile(`\(([^)]+)\)`)
	windowItemRegexp = regexp.MustCompile(`(\d+)([*\-$!?&@]?)\s+([^\s]+)`)
)

// Manager inspects, installs, and manages GNU screen sessions over SSH.
type Manager struct {
	sshMgr *sshclient.Manager
}

// NewManager creates a GNU screen manager backed by the SSH session manager.
func NewManager(sshMgr *sshclient.Manager) *Manager {
	return &Manager{sshMgr: sshMgr}
}

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "'\"'\"'") + "'"
}

func (m *Manager) checkInstalled(sessionID string) (bool, string, error) {
	cmd := `if command -v screen >/dev/null 2>&1; then echo "__SCREEN_OK__"; screen -v 2>&1 || true; else echo "__NO_SCREEN__"; fi`
	out, err := m.sshMgr.RunCommand(sessionID, cmd)
	if err != nil && strings.TrimSpace(out) == "" {
		return false, "", err
	}
	trimmed := strings.TrimSpace(out)
	if strings.Contains(trimmed, "__NO_SCREEN__") {
		return false, "", nil
	}
	if strings.Contains(trimmed, "__SCREEN_OK__") {
		lines := strings.Split(trimmed, "\n")
		version := ""
		for _, line := range lines {
			line = strings.TrimSpace(line)
			if line != "" && line != "__SCREEN_OK__" {
				version = line
				break
			}
		}
		return true, version, nil
	}
	return false, "", nil
}

// GetOverview returns GNU screen installation status and all screen sessions on the remote host.
func (m *Manager) GetOverview(sessionID string) (models.ScreenOverview, error) {
	overview := models.ScreenOverview{
		Sessions: []models.ScreenSession{},
	}

	installed, version, err := m.checkInstalled(sessionID)
	if err != nil {
		overview.Error = fmt.Sprintf("检查 screen 安装状态失败: %v", err)
		return overview, nil
	}
	if !installed {
		overview.Installed = false
		return overview, nil
	}

	overview.Installed = true
	overview.Version = version

	lsOut, lsErr := m.sshMgr.RunCommand(sessionID, "LC_ALL=C screen -ls 2>&1 || true")
	if lsErr != nil && strings.TrimSpace(lsOut) == "" {
		overview.Error = fmt.Sprintf("获取 screen 会话列表失败: %v", lsErr)
		return overview, nil
	}

	sessions := parseScreenList(lsOut)
	for i := range sessions {
		if sessions[i].State != "dead" {
			sessions[i].Windows = m.queryInnerWindows(sessionID, sessions[i].FullID)
		}
		overview.Total++
		switch sessions[i].State {
		case "attached":
			overview.AttachedCount++
		case "detached":
			overview.DetachedCount++
		case "dead":
			overview.DeadCount++
		}
	}
	overview.Sessions = sessions
	return overview, nil
}

func (m *Manager) queryInnerWindows(sessionID, fullID string) []models.ScreenWindow {
	if !safeScreenID.MatchString(fullID) {
		return []models.ScreenWindow{}
	}
	cmd := fmt.Sprintf(
		`if command -v timeout >/dev/null 2>&1; then timeout 1 screen -S %s -Q windows 2>/dev/null || true; fi`,
		shellQuote(fullID),
	)
	out, err := m.sshMgr.RunCommand(sessionID, cmd)
	if err != nil {
		return []models.ScreenWindow{}
	}
	return parseInnerWindows(out)
}

func parseScreenList(raw string) []models.ScreenSession {
	sessions := []models.ScreenSession{}
	for _, line := range strings.Split(raw, "\n") {
		// Screen session lines are indented with tab or spaces
		if !strings.HasPrefix(line, "\t") && !strings.HasPrefix(line, " ") {
			continue
		}
		matches := screenLineRegexp.FindStringSubmatch(line)
		if len(matches) < 4 {
			continue
		}
		pid := strings.TrimSpace(matches[1])
		name := strings.TrimSpace(matches[2])
		rest := strings.TrimSpace(matches[3])
		fullID := pid + "." + name

		groups := parenGroupRegexp.FindAllStringSubmatch(rest, -1)
		createdAt := ""
		rawStatus := ""
		for _, g := range groups {
			val := strings.TrimSpace(g[1])
			lower := strings.ToLower(val)
			if strings.Contains(lower, "attached") ||
				strings.Contains(lower, "detached") ||
				strings.Contains(lower, "dead") ||
				strings.Contains(lower, "removed") ||
				strings.Contains(lower, "private") ||
				strings.Contains(lower, "multi") {
				rawStatus = val
			} else if createdAt == "" {
				createdAt = val
			}
		}
		if rawStatus == "" && len(groups) > 0 {
			rawStatus = strings.TrimSpace(groups[len(groups)-1][1])
		}

		lowerStatus := strings.ToLower(rawStatus)
		state := "unknown"
		isActive := false
		isMulti := strings.Contains(lowerStatus, "multi")

		switch {
		case strings.Contains(lowerStatus, "dead") || strings.Contains(lowerStatus, "removed"):
			state = "dead"
		case strings.Contains(lowerStatus, "attached"):
			state = "attached"
			isActive = true
		case strings.Contains(lowerStatus, "detached"):
			state = "detached"
		}

		sessions = append(sessions, models.ScreenSession{
			FullID:    fullID,
			PID:       pid,
			Name:      name,
			CreatedAt: createdAt,
			RawStatus: rawStatus,
			State:     state,
			IsActive:  isActive,
			IsMulti:   isMulti,
			Windows:   []models.ScreenWindow{},
		})
	}
	return sessions
}

func parseInnerWindows(raw string) []models.ScreenWindow {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" ||
		strings.Contains(trimmed, "No screen session") ||
		strings.Contains(trimmed, "Unknown") ||
		strings.Contains(trimmed, "Usage:") {
		return []models.ScreenWindow{}
	}
	// GNU screen `-Q windows` format example: "0$ bash  1* top  2- vim"
	matches := windowItemRegexp.FindAllStringSubmatch(trimmed, -1)
	if len(matches) == 0 {
		return []models.ScreenWindow{}
	}
	result := make([]models.ScreenWindow, 0, len(matches))
	for _, m := range matches {
		idx := m[1]
		flag := m[2]
		title := m[3]
		result = append(result, models.ScreenWindow{
			Index:  idx,
			Title:  title,
			Active: flag == "*",
		})
	}
	return result
}

// InstallScreen detects the remote package manager and automatically installs GNU screen.
func (m *Manager) InstallScreen(sessionID string) (models.ScreenInstallResult, error) {
	res := models.ScreenInstallResult{}

	installed, version, err := m.checkInstalled(sessionID)
	if err == nil && installed {
		res.Installed = true
		res.AlreadyPresent = true
		res.Version = version
		res.Output = "screen 已安装: " + version
		return res, nil
	}

	sess, err := m.sshMgr.GetSession(sessionID)
	if err != nil {
		res.Error = err.Error()
		return res, err
	}

	// Detect UID and package manager
	envOut, err := m.sshMgr.RunCommand(sessionID, `
uid=$(id -u 2>/dev/null || echo 1000)
pm=""
for p in apt-get dnf yum apk pacman zypper; do
  if command -v "$p" >/dev/null 2>&1; then
    pm="$p"
    break
  fi
done
sudo_mode="none"
if [ "$uid" = "0" ]; then
  sudo_mode="root"
elif command -v sudo >/dev/null 2>&1; then
  if sudo -n true 2>/dev/null; then
    sudo_mode="nopass"
  else
    sudo_mode="pass"
  fi
fi
echo "UID=$uid"
echo "PM=$pm"
echo "SUDO=$sudo_mode"
`)
	if err != nil && strings.TrimSpace(envOut) == "" {
		res.Error = fmt.Sprintf("检测远程系统环境失败: %v", err)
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
		res.Error = "未识别到受支持的包管理器（apt-get / dnf / yum / apk / pacman / zypper），请手动安装 screen"
		return res, nil
	}

	var installBody string
	switch pm {
	case "apt-get":
		installBody = "DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq screen"
	case "dnf":
		installBody = "dnf install -y -q screen"
	case "yum":
		installBody = "yum install -y -q screen"
	case "apk":
		installBody = "apk add --no-cache screen"
	case "pacman":
		installBody = "pacman -Sy --noconfirm screen"
	case "zypper":
		installBody = "zypper --non-interactive install screen"
	}

	var out string
	var runErr error

	switch sudoMode {
	case "root":
		out, runErr = m.sshMgr.RunCommand(sessionID, fmt.Sprintf("sh -c %s 2>&1", shellQuote(installBody)))
	case "nopass":
		out, runErr = m.sshMgr.RunCommand(sessionID, fmt.Sprintf("sudo -n sh -c %s 2>&1", shellQuote(installBody)))
	case "pass":
		if sess.Config.Password == "" {
			res.Error = "当前非 root 用户且需要 sudo 密码，但连接配置中未保存密码（私钥登录），请在终端手动执行 sudo 安装 screen"
			return res, nil
		}
		out, runErr = m.sshMgr.RunCommandWithStdin(
			sessionID,
			fmt.Sprintf("sudo -S -p '' sh -c %s 2>&1", shellQuote(installBody)),
			sess.Config.Password+"\n",
		)
	default:
		res.Error = "当前用户既不是 root 也未安装 sudo，无法自动安装 screen，请联系管理员或切换 root 安装"
		return res, nil
	}

	res.Output = strings.TrimSpace(out)

	// Re-check installation result
	ok, ver, _ := m.checkInstalled(sessionID)
	if ok {
		res.Installed = true
		res.Version = ver
		return res, nil
	}

	if runErr != nil {
		res.Error = fmt.Sprintf("自动安装 screen 失败 (%s): %v", pm, runErr)
	} else {
		res.Error = fmt.Sprintf("已执行 %s 安装命令，但仍未检测到 screen 可执行文件", pm)
	}
	return res, nil
}

// CreateSession creates a new detached GNU screen session and returns its metadata.
func (m *Manager) CreateSession(sessionID, name, initialCmd string) (models.ScreenSession, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "win-" + time.Now().Format("150405")
	}
	if !safeScreenName.MatchString(name) {
		return models.ScreenSession{}, errors.New("窗口名称只能包含字母、数字、下划线、短横线或点，且需以字母或数字开头（最长 64 字符）")
	}

	var cmd string
	initialCmd = strings.TrimSpace(initialCmd)
	if initialCmd == "" {
		cmd = fmt.Sprintf("screen -dmS %s", shellQuote(name))
	} else {
		// Keep the screen session alive after the initial command finishes
		wrapped := fmt.Sprintf("%s; exec ${SHELL:-/bin/sh}", initialCmd)
		cmd = fmt.Sprintf("screen -dmS %s sh -c %s", shellQuote(name), shellQuote(wrapped))
	}

	if _, err := m.sshMgr.RunCommand(sessionID, cmd); err != nil {
		return models.ScreenSession{}, fmt.Errorf("创建 screen 窗口失败: %w", err)
	}

	// Give screen a brief moment to create its socket
	time.Sleep(150 * time.Millisecond)

	lsOut, _ := m.sshMgr.RunCommand(sessionID, "LC_ALL=C screen -ls 2>&1 || true")
	sessions := parseScreenList(lsOut)
	for _, s := range sessions {
		if s.Name == name && s.State != "dead" {
			return s, nil
		}
	}

	return models.ScreenSession{
		FullID:   name,
		Name:     name,
		State:    "detached",
		IsActive: false,
		Windows:  []models.ScreenWindow{},
	}, nil
}

// DeleteSession terminates a screen session (or wipes it if dead).
func (m *Manager) DeleteSession(sessionID, screenID string) error {
	if !safeScreenID.MatchString(screenID) {
		return errors.New("非法的 screen 会话 ID")
	}
	cmd := fmt.Sprintf(
		"screen -S %s -X quit >/dev/null 2>&1 || true; screen -wipe %s >/dev/null 2>&1 || true",
		shellQuote(screenID),
		shellQuote(screenID),
	)
	_, err := m.sshMgr.RunCommand(sessionID, cmd)
	return err
}

// DetachSession detaches an attached screen session without terminating it.
func (m *Manager) DetachSession(sessionID, screenID string) error {
	if !safeScreenID.MatchString(screenID) {
		return errors.New("非法的 screen 会话 ID")
	}
	cmd := fmt.Sprintf("screen -d %s 2>&1", shellQuote(screenID))
	_, err := m.sshMgr.RunCommand(sessionID, cmd)
	return err
}

// WipeDeadSessions cleans up all dead screen sockets.
func (m *Manager) WipeDeadSessions(sessionID string) (string, error) {
	return m.sshMgr.RunCommand(sessionID, "LC_ALL=C screen -wipe 2>&1 || true")
}

// SendCommand injects a command string followed by Enter into a running screen session.
func (m *Manager) SendCommand(sessionID, screenID, command string) error {
	if !safeScreenID.MatchString(screenID) {
		return errors.New("非法的 screen 会话 ID")
	}
	command = strings.TrimRight(command, "\r\n")
	if command == "" {
		return errors.New("命令不能为空")
	}
	cmd := fmt.Sprintf("screen -S %s -X stuff %s", shellQuote(screenID), shellQuote(command+"\n"))
	_, err := m.sshMgr.RunCommand(sessionID, cmd)
	return err
}
