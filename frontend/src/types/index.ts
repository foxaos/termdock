export type Protocol = 'ssh' | 'ftp' | 'ftps';
export type AuthType = 'password' | 'private_key';

export interface ConnectionConfig {
  id: string;
  name: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password: string;
  privateKeyPath: string;
  passphrase: string;
  group: string;
  color: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppSettings {
  dataDir: string;
  defaultDataDir: string;
  cacheDir: string;
  connectionsFile: string;
}

export interface ImportResult {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
}

export interface SessionInfo {
  sessionId: string;
  connectionId: string;
  name: string;
  protocol: Protocol;
  host: string;
  port: number;
  username: string;
  status: string;
  connectedAt: string;
}

export interface FileEntry {
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  mode: string;
  modTime: string;
}

export interface RemoteTransferItem {
  name: string;
  path: string;
  isDir: boolean;
}

export interface TransferProgress {
  taskId: string;
  sessionId: string;
  direction: 'upload' | 'download';
  localPath: string;
  remotePath: string;
  fileName: string;
  totalBytes: number;
  sentBytes: number;
  percent: number;
  speedBytesPerSec: number;
  status: 'running' | 'completed' | 'error';
  error?: string;
}

export interface DiskUsage {
  filesystem: string;
  mountPoint: string;
  type: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
  usePercent: number;
}

export interface NetInterface {
  name: string;
  rxBytes: number;
  txBytes: number;
}

export interface ServerMetrics {
  timestamp: number;
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  uptimeSeconds: number;
  uptimeHuman: string;
  loadAvg1: number;
  loadAvg5: number;
  loadAvg15: number;
  cpuModel: string;
  cpuCores: number;
  cpuUsagePercent: number;
  memTotalBytes: number;
  memUsedBytes: number;
  memFreeBytes: number;
  memCachedBytes: number;
  memUsagePercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  disks: DiskUsage[];
  network: NetInterface[];
}

export interface DockerContainer {
  id: string;
  shortId: string;
  names: string;
  image: string;
  command: string;
  createdAt: string;
  runningFor: string;
  state: string;
  status: string;
  ports: string;
  networks: string;
  size: string;
  cpuPercent: string;
  memUsage: string;
  memPercent: string;
  netIO: string;
  blockIO: string;
}

export interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
}

export interface DockerOverview {
  installed: boolean;
  running: boolean;
  version: string;
  containersTotal: number;
  containersRunning: number;
  containersPaused: number;
  containersStopped: number;
  imagesCount: number;
  containers: DockerContainer[];
  images: DockerImage[];
  error?: string;
}

export interface ScreenWindow {
  index: string;
  title: string;
  active: boolean;
}

export interface ScreenSession {
  fullId: string;
  pid: string;
  name: string;
  createdAt: string;
  rawStatus: string;
  state: 'attached' | 'detached' | 'dead' | 'unknown';
  isActive: boolean;
  isMulti: boolean;
  windows: ScreenWindow[];
}

export interface ScreenOverview {
  installed: boolean;
  version: string;
  total: number;
  attachedCount: number;
  detachedCount: number;
  deadCount: number;
  sessions: ScreenSession[];
  error?: string;
}

export interface ScreenInstallResult {
  installed: boolean;
  alreadyPresent: boolean;
  version: string;
  packageManager: string;
  output: string;
  error?: string;
}

export type SessionViewTab = 'terminal' | 'files' | 'monitor' | 'docker' | 'screen';
