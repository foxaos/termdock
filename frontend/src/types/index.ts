export type Language = 'zh' | 'en';
export type Protocol = 'ssh' | 'ftp' | 'ftps' | 'rdp' | 'vnc';
export type AuthType = 'password' | 'private_key';
export type DesktopOS = 'windows' | 'ubuntu' | 'linux';
export type SplitLayoutMode = 'single' | 'grid-2' | 'grid-3';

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

  // Remote Desktop (RDP / VNC) extended options
  desktopOs?: DesktopOS | string;
  domain?: string;
  desktopWidth?: number;
  desktopHeight?: number;
  desktopFullscreen?: boolean;
  rdpAudio?: boolean;
  rdpDrives?: boolean;
  rdpAdmin?: boolean;

  // Optional SSH Jump/Tunnel configuration for RDP & VNC
  useSshTunnel?: boolean;
  sshTunnelConnId?: string;
  sshTunnelHost?: string;
  sshTunnelPort?: number;
  sshTunnelUser?: string;
  sshTunnelAuthType?: AuthType;
  sshTunnelPass?: string;
  sshTunnelKeyPath?: string;
  sshTunnelPassphrase?: string;

  createdAt?: string;
  updatedAt?: string;
}

export interface AppSettings {
  dataDir: string;
  defaultDataDir: string;
  cacheDir: string;
  connectionsFile: string;
  language?: Language | string;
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

export interface BroadcastResult {
  sessionId: string;
  success: boolean;
  error?: string;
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

export interface DesktopLaunchOptions {
  connectionId?: string;
  sshSessionId?: string;
  protocol: 'rdp' | 'vnc';
  desktopOs?: string;
  host: string;
  port: number;
  username: string;
  password: string;
  domain?: string;
  width: number;
  height: number;
  fullscreen: boolean;
  quality: number;
  viewOnly: boolean;
  redirectAudio: boolean;
  redirectDrives: boolean;
  adminSession: boolean;
  title?: string;
}

export interface DesktopSessionInfo {
  desktopId: string;
  connectionId?: string;
  sshSessionId?: string;
  protocol: 'rdp' | 'vnc';
  desktopOs?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  localAddr?: string;
  tunneled: boolean;
  desktopName?: string;
  width: number;
  height: number;
  status: 'connected' | 'launched' | 'closed' | 'error';
  connectedAt: string;
  message?: string;
}

export interface DesktopFrameEvent {
  desktopId: string;
  fullWidth: number;
  fullHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  format: string;
  data: string;
}

export interface VNCDisplayItem {
  display: string;
  port: number;
  pid: string;
  process: string;
  listen: string;
}

export interface RemoteDesktopProbe {
  osFamily: 'linux' | 'windows' | 'unknown';
  osPrettyName: string;
  desktopEnv: string;
  xrdpInstalled: boolean;
  xrdpRunning: boolean;
  rdpPort: number;
  vncInstalled: boolean;
  vncServerBin: string;
  vncDisplays: VNCDisplayItem[];
  recommendedMode: 'vnc' | 'rdp' | 'setup';
  error?: string;
}

export interface DesktopSetupResult {
  success: boolean;
  mode: 'vnc' | 'xrdp';
  port: number;
  display: string;
  packageManager: string;
  output: string;
  error?: string;
}

export type SessionViewTab = 'terminal' | 'screen' | 'desktop' | 'files' | 'monitor' | 'docker';
