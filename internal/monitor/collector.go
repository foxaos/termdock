package monitor

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"termdock/internal/models"
	"termdock/internal/sshclient"
)

// Collector gathers Linux server telemetry (CPU, Memory, Swap, Disk, Network)
// over an existing SSH connection without installing any remote agent.
type Collector struct {
	sshMgr *sshclient.Manager
}

// NewCollector creates a server metrics collector.
func NewCollector(sshMgr *sshclient.Manager) *Collector {
	return &Collector{sshMgr: sshMgr}
}

// probeScript collects all telemetry in one lightweight SSH round-trip.
// It samples /proc/stat twice with a 350ms gap to compute real-time CPU usage.
const probeScript = `
echo "===HOSTNAME==="
hostname 2>/dev/null || uname -n
echo "===OS==="
(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"') || uname -s
echo "===KERNEL==="
uname -r
echo "===ARCH==="
uname -m
echo "===UPTIME==="
cat /proc/uptime 2>/dev/null || echo "0 0"
echo "===LOADAVG==="
cat /proc/loadavg 2>/dev/null || echo "0 0 0"
echo "===CPUINFO==="
(grep -m1 'model name' /proc/cpuinfo 2>/dev/null | cut -d: -f2-) || uname -p
echo "===CPUCORES==="
nproc 2>/dev/null || grep -c '^processor' /proc/cpuinfo 2>/dev/null || echo 1
echo "===CPU1==="
head -n1 /proc/stat 2>/dev/null
sleep 0.35
echo "===CPU2==="
head -n1 /proc/stat 2>/dev/null
echo "===MEMINFO==="
cat /proc/meminfo 2>/dev/null
echo "===DISKS==="
df -B1 -P -T 2>/dev/null | tail -n +2
echo "===NET==="
tail -n +3 /proc/net/dev 2>/dev/null
`

// Collect fetches a fresh ServerMetrics snapshot for an active SSH session.
func (c *Collector) Collect(sessionID string) (models.ServerMetrics, error) {
	out, err := c.sshMgr.RunCommand(sessionID, probeScript)
	if err != nil && strings.TrimSpace(out) == "" {
		return models.ServerMetrics{}, fmt.Errorf("采集服务器监控指标失败: %w", err)
	}

	sections := parseSections(out)
	m := models.ServerMetrics{
		Timestamp: time.Now().UnixMilli(),
		Hostname:  strings.TrimSpace(sections["HOSTNAME"]),
		OS:        strings.TrimSpace(sections["OS"]),
		Kernel:    strings.TrimSpace(sections["KERNEL"]),
		Arch:      strings.TrimSpace(sections["ARCH"]),
		CPUModel:  strings.TrimSpace(sections["CPUINFO"]),
	}

	if cores, err := strconv.Atoi(strings.TrimSpace(sections["CPUCORES"])); err == nil && cores > 0 {
		m.CPUCores = cores
	} else {
		m.CPUCores = 1
	}

	// Uptime
	if fields := strings.Fields(sections["UPTIME"]); len(fields) >= 1 {
		if secs, err := strconv.ParseFloat(fields[0], 64); err == nil {
			m.UptimeSeconds = uint64(secs)
			m.UptimeHuman = formatUptime(m.UptimeSeconds)
		}
	}

	// Load average
	if fields := strings.Fields(sections["LOADAVG"]); len(fields) >= 3 {
		m.LoadAvg1, _ = strconv.ParseFloat(fields[0], 64)
		m.LoadAvg5, _ = strconv.ParseFloat(fields[1], 64)
		m.LoadAvg15, _ = strconv.ParseFloat(fields[2], 64)
	}

	// CPU %
	m.CPUUsagePercent = computeCPUUsage(sections["CPU1"], sections["CPU2"])

	// Memory & Swap
	parseMemInfo(sections["MEMINFO"], &m)

	// Disks
	m.Disks = parseDisks(sections["DISKS"])

	// Network
	m.Network = parseNetDev(sections["NET"])

	return m, nil
}

func parseSections(raw string) map[string]string {
	res := make(map[string]string)
	var current string
	var buf strings.Builder
	for _, line := range strings.Split(raw, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "===") && strings.HasSuffix(trimmed, "===") && len(trimmed) > 6 {
			if current != "" {
				res[current] = strings.TrimSpace(buf.String())
			}
			current = strings.TrimSuffix(strings.TrimPrefix(trimmed, "==="), "===")
			buf.Reset()
			continue
		}
		if current != "" {
			buf.WriteString(line)
			buf.WriteByte('\n')
		}
	}
	if current != "" {
		res[current] = strings.TrimSpace(buf.String())
	}
	return res
}

func parseCPUStat(line string) (idle uint64, total uint64, ok bool) {
	fields := strings.Fields(line)
	if len(fields) < 5 || !strings.HasPrefix(fields[0], "cpu") {
		return 0, 0, false
	}
	vals := make([]uint64, 0, len(fields)-1)
	for _, f := range fields[1:] {
		v, err := strconv.ParseUint(f, 10, 64)
		if err != nil {
			continue
		}
		vals = append(vals, v)
		total += v
	}
	if len(vals) < 4 {
		return 0, 0, false
	}
	idle = vals[3]
	if len(vals) >= 5 {
		idle += vals[4] // iowait
	}
	return idle, total, true
}

func computeCPUUsage(line1, line2 string) float64 {
	idle1, total1, ok1 := parseCPUStat(line1)
	idle2, total2, ok2 := parseCPUStat(line2)
	if !ok1 || !ok2 || total2 <= total1 {
		return 0
	}
	totalDelta := float64(total2 - total1)
	idleDelta := float64(idle2 - idle1)
	pct := (1.0 - idleDelta/totalDelta) * 100.0
	if pct < 0 {
		pct = 0
	}
	if pct > 100 {
		pct = 100
	}
	return math.Round(pct*10) / 10
}

func parseMemInfo(raw string, m *models.ServerMetrics) {
	kv := make(map[string]uint64)
	for _, line := range strings.Split(raw, "\n") {
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}
		fields := strings.Fields(parts[1])
		if len(fields) == 0 {
			continue
		}
		valKB, err := strconv.ParseUint(fields[0], 10, 64)
		if err != nil {
			continue
		}
		kv[strings.TrimSpace(parts[0])] = valKB * 1024
	}

	m.MemTotalBytes = kv["MemTotal"]
	memFree := kv["MemFree"]
	buffers := kv["Buffers"]
	cached := kv["Cached"] + kv["SReclaimable"]
	m.MemCachedBytes = buffers + cached
	m.MemFreeBytes = memFree

	if avail, ok := kv["MemAvailable"]; ok && m.MemTotalBytes >= avail {
		m.MemUsedBytes = m.MemTotalBytes - avail
	} else if m.MemTotalBytes >= memFree+buffers+cached {
		m.MemUsedBytes = m.MemTotalBytes - memFree - buffers - cached
	}
	if m.MemTotalBytes > 0 {
		m.MemUsagePercent = math.Round(float64(m.MemUsedBytes)/float64(m.MemTotalBytes)*1000) / 10
	}

	m.SwapTotalBytes = kv["SwapTotal"]
	if m.SwapTotalBytes >= kv["SwapFree"] {
		m.SwapUsedBytes = m.SwapTotalBytes - kv["SwapFree"]
	}
}

func parseDisks(raw string) []models.DiskUsage {
	ignoredTypes := map[string]bool{
		"tmpfs": true, "devtmpfs": true, "squashfs": true, "overlay": true,
		"proc": true, "sysfs": true, "cgroup": true, "cgroup2": true, "devpts": true,
		"ramfs": true, "autofs": true, "mqueue": true, "fuse.lxcfs": true,
	}
	var disks []models.DiskUsage
	seenMount := make(map[string]bool)

	for _, line := range strings.Split(raw, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 7 {
			continue
		}
		fs := fields[0]
		fsType := fields[1]
		if ignoredTypes[fsType] || strings.HasPrefix(fs, "tmpfs") {
			continue
		}
		mount := strings.Join(fields[6:], " ")
		if seenMount[mount] {
			continue
		}
		seenMount[mount] = true

		total, _ := strconv.ParseUint(fields[2], 10, 64)
		used, _ := strconv.ParseUint(fields[3], 10, 64)
		avail, _ := strconv.ParseUint(fields[4], 10, 64)
		pctStr := strings.TrimSuffix(fields[5], "%")
		pct, _ := strconv.ParseFloat(pctStr, 64)

		if total == 0 {
			continue
		}
		disks = append(disks, models.DiskUsage{
			Filesystem: fs,
			Type:       fsType,
			TotalBytes: total,
			UsedBytes:  used,
			AvailBytes: avail,
			UsePercent: pct,
			MountPoint: mount,
		})
	}
	return disks
}

func parseNetDev(raw string) []models.NetInterface {
	var list []models.NetInterface
	for _, line := range strings.Split(raw, "\n") {
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}
		name := strings.TrimSpace(parts[0])
		if name == "lo" || name == "" {
			continue
		}
		fields := strings.Fields(parts[1])
		if len(fields) < 10 {
			continue
		}
		rx, _ := strconv.ParseUint(fields[0], 10, 64)
		tx, _ := strconv.ParseUint(fields[8], 10, 64)
		list = append(list, models.NetInterface{
			Name:    name,
			RxBytes: rx,
			TxBytes: tx,
		})
	}
	return list
}

func formatUptime(secs uint64) string {
	days := secs / 86400
	hours := (secs % 86400) / 3600
	mins := (secs % 3600) / 60
	if days > 0 {
		return fmt.Sprintf("%d 天 %d 小时 %d 分钟", days, hours, mins)
	}
	if hours > 0 {
		return fmt.Sprintf("%d 小时 %d 分钟", hours, mins)
	}
	return fmt.Sprintf("%d 分钟", mins)
}
