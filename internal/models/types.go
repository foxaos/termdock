package models

// Protocol defines supported connection protocols.
type Protocol string

const (
	ProtocolSSH  Protocol = "ssh"
	ProtocolFTP  Protocol = "ftp"
	ProtocolFTPS Protocol = "ftps"
)

// AuthType defines SSH authentication methods.
type AuthType string

const (
	AuthPassword   AuthType = "password"
	AuthPrivateKey AuthType = "private_key"
)

// ConnectionConfig stores a saved SSH or FTP/FTPS server connection.
type ConnectionConfig struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Protocol       Protocol `json:"protocol"`
	Host           string   `json:"host"`
	Port           int      `json:"port"`
	Username       string   `json:"username"`
	AuthType       AuthType `json:"authType"`
	Password       string   `json:"password"`
	PrivateKeyPath string   `json:"privateKeyPath"`
	Passphrase     string   `json:"passphrase"`
	Group          string   `json:"group"`
	Color          string   `json:"color"`
	Notes          string   `json:"notes"`
	CreatedAt      string   `json:"createdAt"`
	UpdatedAt      string   `json:"updatedAt"`
}

// AppSettings describes the active data and cache storage locations.
type AppSettings struct {
	DataDir         string `json:"dataDir"`
	DefaultDataDir  string `json:"defaultDataDir"`
	CacheDir        string `json:"cacheDir"`
	ConnectionsFile string `json:"connectionsFile"`
}

// ImportResult summarizes a connection list JSON import operation.
type ImportResult struct {
	Imported int `json:"imported"`
	Updated  int `json:"updated"`
	Skipped  int `json:"skipped"`
	Total    int `json:"total"`
}

// SessionInfo describes an active SSH or FTP session.
type SessionInfo struct {
	SessionID    string   `json:"sessionId"`
	ConnectionID string   `json:"connectionId"`
	Name         string   `json:"name"`
	Protocol     Protocol `json:"protocol"`
	Host         string   `json:"host"`
	Port         int      `json:"port"`
	Username     string   `json:"username"`
	Status       string   `json:"status"`
	ConnectedAt  string   `json:"connectedAt"`
}

// FileEntry represents a local or remote file or directory.
type FileEntry struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Size    int64  `json:"size"`
	IsDir   bool   `json:"isDir"`
	Mode    string `json:"mode"`
	ModTime string `json:"modTime"`
}

// RemoteTransferItem describes a remote file or folder selected for batch download.
type RemoteTransferItem struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	IsDir bool   `json:"isDir"`
}

// TransferProgress is emitted to the frontend during upload/download.
type TransferProgress struct {
	TaskID           string  `json:"taskId"`
	SessionID        string  `json:"sessionId"`
	Direction        string  `json:"direction"` // "upload" | "download"
	LocalPath        string  `json:"localPath"`
	RemotePath       string  `json:"remotePath"`
	FileName         string  `json:"fileName"`
	TotalBytes       int64   `json:"totalBytes"`
	SentBytes        int64   `json:"sentBytes"`
	Percent          float64 `json:"percent"`
	SpeedBytesPerSec float64 `json:"speedBytesPerSec"`
	Status           string  `json:"status"` // "running" | "completed" | "error"
	Error            string  `json:"error,omitempty"`
}

// DiskUsage represents a mounted filesystem partition.
type DiskUsage struct {
	Filesystem string  `json:"filesystem"`
	MountPoint string  `json:"mountPoint"`
	Type       string  `json:"type"`
	TotalBytes uint64  `json:"totalBytes"`
	UsedBytes  uint64  `json:"usedBytes"`
	AvailBytes uint64  `json:"availBytes"`
	UsePercent float64 `json:"usePercent"`
}

// NetInterface represents cumulative network traffic counters.
type NetInterface struct {
	Name    string `json:"name"`
	RxBytes uint64 `json:"rxBytes"`
	TxBytes uint64 `json:"txBytes"`
}

// ServerMetrics represents a snapshot of remote Linux server telemetry.
type ServerMetrics struct {
	Timestamp       int64          `json:"timestamp"`
	Hostname        string         `json:"hostname"`
	OS              string         `json:"os"`
	Kernel          string         `json:"kernel"`
	Arch            string         `json:"arch"`
	UptimeSeconds   uint64         `json:"uptimeSeconds"`
	UptimeHuman     string         `json:"uptimeHuman"`
	LoadAvg1        float64        `json:"loadAvg1"`
	LoadAvg5        float64        `json:"loadAvg5"`
	LoadAvg15       float64        `json:"loadAvg15"`
	CPUModel        string         `json:"cpuModel"`
	CPUCores        int            `json:"cpuCores"`
	CPUUsagePercent float64        `json:"cpuUsagePercent"`
	MemTotalBytes   uint64         `json:"memTotalBytes"`
	MemUsedBytes    uint64         `json:"memUsedBytes"`
	MemFreeBytes    uint64         `json:"memFreeBytes"`
	MemCachedBytes  uint64         `json:"memCachedBytes"`
	MemUsagePercent float64        `json:"memUsagePercent"`
	SwapTotalBytes  uint64         `json:"swapTotalBytes"`
	SwapUsedBytes   uint64         `json:"swapUsedBytes"`
	Disks           []DiskUsage    `json:"disks"`
	Network         []NetInterface `json:"network"`
}

// DockerContainer represents a Docker container with optional live stats.
type DockerContainer struct {
	ID         string `json:"id"`
	ShortID    string `json:"shortId"`
	Names      string `json:"names"`
	Image      string `json:"image"`
	Command    string `json:"command"`
	CreatedAt  string `json:"createdAt"`
	RunningFor string `json:"runningFor"`
	State      string `json:"state"`
	Status     string `json:"status"`
	Ports      string `json:"ports"`
	Networks   string `json:"networks"`
	Size       string `json:"size"`
	CPUPercent string `json:"cpuPercent"`
	MemUsage   string `json:"memUsage"`
	MemPercent string `json:"memPercent"`
	NetIO      string `json:"netIO"`
	BlockIO    string `json:"blockIO"`
}

// DockerImage represents a local Docker image on the remote host.
type DockerImage struct {
	ID           string `json:"id"`
	Repository   string `json:"repository"`
	Tag          string `json:"tag"`
	Size         string `json:"size"`
	CreatedSince string `json:"createdSince"`
}

// DockerOverview aggregates Docker daemon info, containers, and images.
type DockerOverview struct {
	Installed         bool              `json:"installed"`
	Running           bool              `json:"running"`
	Version           string            `json:"version"`
	ContainersTotal   int               `json:"containersTotal"`
	ContainersRunning int               `json:"containersRunning"`
	ContainersPaused  int               `json:"containersPaused"`
	ContainersStopped int               `json:"containersStopped"`
	ImagesCount       int               `json:"imagesCount"`
	Containers        []DockerContainer `json:"containers"`
	Images            []DockerImage     `json:"images"`
	Error             string            `json:"error,omitempty"`
}

// ScreenWindow represents an inner window inside a GNU screen session.
type ScreenWindow struct {
	Index  string `json:"index"`
	Title  string `json:"title"`
	Active bool   `json:"active"`
}

// ScreenSession represents a GNU screen session listed by `screen -ls`.
type ScreenSession struct {
	FullID    string         `json:"fullId"`
	PID       string         `json:"pid"`
	Name      string         `json:"name"`
	CreatedAt string         `json:"createdAt"`
	RawStatus string         `json:"rawStatus"`
	State     string         `json:"state"` // "attached" | "detached" | "dead" | "unknown"
	IsActive  bool           `json:"isActive"`
	IsMulti   bool           `json:"isMulti"`
	Windows   []ScreenWindow `json:"windows"`
}

// ScreenOverview aggregates GNU screen installation status and all sessions.
type ScreenOverview struct {
	Installed     bool            `json:"installed"`
	Version       string          `json:"version"`
	Total         int             `json:"total"`
	AttachedCount int             `json:"attachedCount"`
	DetachedCount int             `json:"detachedCount"`
	DeadCount     int             `json:"deadCount"`
	Sessions      []ScreenSession `json:"sessions"`
	Error         string          `json:"error,omitempty"`
}

// ScreenInstallResult describes the outcome of automatic screen installation.
type ScreenInstallResult struct {
	Installed      bool   `json:"installed"`
	AlreadyPresent bool   `json:"alreadyPresent"`
	Version        string `json:"version"`
	PackageManager string `json:"packageManager"`
	Output         string `json:"output"`
	Error          string `json:"error,omitempty"`
}
