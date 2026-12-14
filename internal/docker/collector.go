package docker

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"termdock/internal/models"
	"termdock/internal/sshclient"
)

var safeContainerID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)

// Collector inspects and controls Docker containers and images over SSH.
type Collector struct {
	sshMgr *sshclient.Manager
}

// NewCollector creates a Docker collector backed by the SSH session manager.
func NewCollector(sshMgr *sshclient.Manager) *Collector {
	return &Collector{sshMgr: sshMgr}
}

type rawDockerPS struct {
	ID         string `json:"ID"`
	Names      string `json:"Names"`
	Image      string `json:"Image"`
	Command    string `json:"Command"`
	CreatedAt  string `json:"CreatedAt"`
	RunningFor string `json:"RunningFor"`
	State      string `json:"State"`
	Status     string `json:"Status"`
	Ports      string `json:"Ports"`
	Networks   string `json:"Networks"`
	Size       string `json:"Size"`
}

type rawDockerStats struct {
	ID       string `json:"ID"`
	Name     string `json:"Name"`
	CPUPerc  string `json:"CPUPerc"`
	MemUsage string `json:"MemUsage"`
	MemPerc  string `json:"MemPerc"`
	NetIO    string `json:"NetIO"`
	BlockIO  string `json:"BlockIO"`
}

type rawDockerImage struct {
	ID           string `json:"ID"`
	Repository   string `json:"Repository"`
	Tag          string `json:"Tag"`
	Size         string `json:"Size"`
	CreatedSince string `json:"CreatedSince"`
}

// GetOverview retrieves Docker version, container list (with live resource stats),
// and local images from the remote host.
func (c *Collector) GetOverview(sessionID string) (models.DockerOverview, error) {
	overview := models.DockerOverview{
		Containers: []models.DockerContainer{},
		Images:     []models.DockerImage{},
	}

	verOut, err := c.sshMgr.RunCommand(sessionID, "command -v docker >/dev/null 2>&1 && docker version --format '{{.Server.Version}}' 2>&1 || echo '__NO_DOCKER__'")
	verTrim := strings.TrimSpace(verOut)
	if verTrim == "__NO_DOCKER__" {
		overview.Installed = false
		overview.Running = false
		overview.Error = "远程服务器未安装 Docker"
		return overview, nil
	}
	overview.Installed = true
	if err != nil || strings.Contains(strings.ToLower(verTrim), "cannot connect") || strings.Contains(strings.ToLower(verTrim), "permission denied") {
		overview.Running = false
		overview.Error = "无法连接 Docker 守护进程（请确认 Docker 已启动且当前用户有权限）: " + verTrim
		return overview, nil
	}
	overview.Running = true
	overview.Version = verTrim

	// Fetch containers
	psOut, err := c.sshMgr.RunCommand(sessionID, `docker ps -a --no-trunc --format '{{json .}}'`)
	if err != nil && strings.TrimSpace(psOut) == "" {
		overview.Error = fmt.Sprintf("获取容器列表失败: %v", err)
		return overview, nil
	}

	statsMap := make(map[string]rawDockerStats)
	statsOut, statsErr := c.sshMgr.RunCommand(sessionID, `docker stats --no-stream --no-trunc --format '{{json .}}'`)
	if statsErr == nil {
		for _, line := range strings.Split(statsOut, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			var st rawDockerStats
			if json.Unmarshal([]byte(line), &st) == nil {
				statsMap[st.ID] = st
				if len(st.ID) >= 12 {
					statsMap[st.ID[:12]] = st
				}
			}
		}
	}

	for _, line := range strings.Split(psOut, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		var item rawDockerPS
		if err := json.Unmarshal([]byte(line), &item); err != nil {
			continue
		}
		shortID := item.ID
		if len(shortID) > 12 {
			shortID = shortID[:12]
		}
		dc := models.DockerContainer{
			ID:         item.ID,
			ShortID:    shortID,
			Names:      strings.TrimPrefix(item.Names, "/"),
			Image:      item.Image,
			Command:    item.Command,
			CreatedAt:  item.CreatedAt,
			RunningFor: item.RunningFor,
			State:      strings.ToLower(item.State),
			Status:     item.Status,
			Ports:      item.Ports,
			Networks:   item.Networks,
			Size:       item.Size,
			CPUPercent: "-",
			MemUsage:   "-",
			MemPercent: "-",
			NetIO:      "-",
			BlockIO:    "-",
		}
		if st, ok := statsMap[item.ID]; ok {
			dc.CPUPercent = st.CPUPerc
			dc.MemUsage = st.MemUsage
			dc.MemPercent = st.MemPerc
			dc.NetIO = st.NetIO
			dc.BlockIO = st.BlockIO
		} else if st, ok := statsMap[shortID]; ok {
			dc.CPUPercent = st.CPUPerc
			dc.MemUsage = st.MemUsage
			dc.MemPercent = st.MemPerc
			dc.NetIO = st.NetIO
			dc.BlockIO = st.BlockIO
		}

		overview.Containers = append(overview.Containers, dc)
		overview.ContainersTotal++
		switch dc.State {
		case "running":
			overview.ContainersRunning++
		case "paused":
			overview.ContainersPaused++
		default:
			overview.ContainersStopped++
		}
	}

	// Fetch images
	imgOut, imgErr := c.sshMgr.RunCommand(sessionID, `docker images --format '{{json .}}'`)
	if imgErr == nil {
		for _, line := range strings.Split(imgOut, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			var img rawDockerImage
			if err := json.Unmarshal([]byte(line), &img); err != nil {
				continue
			}
			overview.Images = append(overview.Images, models.DockerImage{
				ID:           img.ID,
				Repository:   img.Repository,
				Tag:          img.Tag,
				Size:         img.Size,
				CreatedSince: img.CreatedSince,
			})
		}
	}
	overview.ImagesCount = len(overview.Images)

	return overview, nil
}

// ContainerAction executes a lifecycle action (start, stop, restart, pause, unpause, remove).
func (c *Collector) ContainerAction(sessionID, containerID, action string) (string, error) {
	if !safeContainerID.MatchString(containerID) {
		return "", errors.New("非法的容器 ID")
	}
	var cmd string
	switch action {
	case "start":
		cmd = "docker start " + containerID
	case "stop":
		cmd = "docker stop " + containerID
	case "restart":
		cmd = "docker restart " + containerID
	case "pause":
		cmd = "docker pause " + containerID
	case "unpause":
		cmd = "docker unpause " + containerID
	case "remove":
		cmd = "docker rm -f " + containerID
	default:
		return "", fmt.Errorf("不支持的容器操作: %s", action)
	}
	return c.sshMgr.RunCommand(sessionID, cmd)
}

// GetContainerLogs retrieves the last N lines of a container's stdout/stderr logs.
func (c *Collector) GetContainerLogs(sessionID, containerID string, tail int) (string, error) {
	if !safeContainerID.MatchString(containerID) {
		return "", errors.New("非法的容器 ID")
	}
	if tail <= 0 || tail > 2000 {
		tail = 200
	}
	cmd := fmt.Sprintf("docker logs --tail %d --timestamps %s 2>&1", tail, containerID)
	return c.sshMgr.RunCommand(sessionID, cmd)
}
