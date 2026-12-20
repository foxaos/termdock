import { Call, Events, Window } from '@wailsio/runtime';
import type {
  AppSettings,
  BroadcastResult,
  ConnectionConfig,
  DesktopFrameEvent,
  DesktopLaunchOptions,
  DesktopSessionInfo,
  DesktopSetupResult,
  DockerOverview,
  FileEntry,
  ImportResult,
  Language,
  RemoteDesktopProbe,
  RemoteTransferItem,
  ScreenInstallResult,
  ScreenOverview,
  ScreenSession,
  ServerMetrics,
  SessionInfo,
  TransferProgress,
} from '../types';

const invoke = <T>(method: string, ...args: unknown[]): Promise<T> => {
  return Call.ByName(method, ...args) as Promise<T>;
};

export const WindowAPI = {
  setTitle: (title: string) => {
    try {
      Window.SetTitle(title);
    } catch {
      // Ignore outside Wails desktop webview (e.g. standalone browser dev)
    }
  },
};

export const AppAPI = {
  pickUploadFile: () => invoke<string>('main.AppService.PickUploadFile'),
  pickPrivateKeyFile: () => invoke<string>('main.AppService.PickPrivateKeyFile'),
  pickDownloadPath: (defaultFilename: string) =>
    invoke<string>('main.AppService.PickDownloadPath', defaultFilename),
  pickDirectory: (title = '') =>
    invoke<string>('main.AppService.PickDirectory', title),
  pickImportJSONFile: () => invoke<string>('main.AppService.PickImportJSONFile'),
  pickExportJSONPath: (defaultFilename = 'termdock-connections.json') =>
    invoke<string>('main.AppService.PickExportJSONPath', defaultFilename),
};

export const ConnectionAPI = {
  list: () => invoke<ConnectionConfig[]>('main.ConnectionService.ListConnections'),
  save: (cfg: ConnectionConfig) =>
    invoke<ConnectionConfig>('main.ConnectionService.SaveConnection', cfg),
  delete: (id: string) => invoke<void>('main.ConnectionService.DeleteConnection', id),
  duplicate: (id: string) =>
    invoke<ConnectionConfig>('main.ConnectionService.DuplicateConnection', id),
  get: (id: string) => invoke<ConnectionConfig>('main.ConnectionService.GetConnection', id),
  exportConnections: (filePath: string) =>
    invoke<number>('main.ConnectionService.ExportConnections', filePath),
  importConnections: (filePath: string, mode: 'merge' | 'replace' = 'merge') =>
    invoke<ImportResult>('main.ConnectionService.ImportConnections', filePath, mode),
  getSettings: () => invoke<AppSettings>('main.ConnectionService.GetAppSettings'),
  getLanguage: () => invoke<string>('main.ConnectionService.GetLanguage'),
  setLanguage: (lang: Language) =>
    invoke<AppSettings>('main.ConnectionService.SetLanguage', lang),
  setDataDir: (newDir: string, migrate = true) =>
    invoke<AppSettings>('main.ConnectionService.SetDataDir', newDir, migrate),
  resetDataDir: (migrate = true) =>
    invoke<AppSettings>('main.ConnectionService.ResetDataDir', migrate),
};

export const SSHAPI = {
  connect: (connectionId: string, cols: number, rows: number) =>
    invoke<SessionInfo>('main.SSHService.Connect', connectionId, cols, rows),
  cloneSession: (sessionId: string, fallbackConnectionId: string, cols: number, rows: number) =>
    invoke<SessionInfo>(
      'main.SSHService.CloneSession',
      sessionId,
      fallbackConnectionId,
      cols,
      rows
    ),
  disconnect: (sessionId: string) =>
    invoke<void>('main.SSHService.Disconnect', sessionId),
  writeInput: (sessionId: string, data: string) =>
    invoke<void>('main.SSHService.WriteInput', sessionId, data),
  broadcastInput: (sessionIds: string[], data: string) =>
    invoke<BroadcastResult[]>('main.SSHService.BroadcastInput', sessionIds, data),
  resize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>('main.SSHService.Resize', sessionId, cols, rows),
};

export const FileAPI = {
  // Local PC filesystem
  getLocalHomeDir: () => invoke<string>('main.FileService.GetLocalHomeDir'),
  listLocalDrives: () => invoke<string[]>('main.FileService.ListLocalDrives'),
  getLocalParentDir: (localPath: string) =>
    invoke<string>('main.FileService.GetLocalParentDir', localPath),
  listLocalDir: (localPath: string) =>
    invoke<FileEntry[]>('main.FileService.ListLocalDir', localPath),
  makeLocalDir: (localPath: string) =>
    invoke<void>('main.FileService.MakeLocalDir', localPath),
  renameLocal: (oldPath: string, newPath: string) =>
    invoke<void>('main.FileService.RenameLocal', oldPath, newPath),
  deleteLocal: (localPath: string) =>
    invoke<void>('main.FileService.DeleteLocal', localPath),

  // Remote SFTP / FTP / FTPS
  connectFTP: (connectionId: string) =>
    invoke<SessionInfo>('main.FileService.ConnectFTP', connectionId),
  disconnectFTP: (sessionId: string) =>
    invoke<void>('main.FileService.DisconnectFTP', sessionId),
  getHomeDir: (sessionId: string) =>
    invoke<string>('main.FileService.GetHomeDir', sessionId),
  listDir: (sessionId: string, remotePath: string) =>
    invoke<FileEntry[]>('main.FileService.ListDir', sessionId, remotePath),
  makeDir: (sessionId: string, remotePath: string) =>
    invoke<void>('main.FileService.MakeDir', sessionId, remotePath),
  rename: (sessionId: string, oldPath: string, newPath: string) =>
    invoke<void>('main.FileService.Rename', sessionId, oldPath, newPath),
  delete: (sessionId: string, remotePath: string, isDir: boolean) =>
    invoke<void>('main.FileService.Delete', sessionId, remotePath, isDir),
  uploadFile: (sessionId: string, localPath: string, remoteDir: string) =>
    invoke<TransferProgress>('main.FileService.UploadFile', sessionId, localPath, remoteDir),
  downloadFile: (sessionId: string, remotePath: string, localPath: string) =>
    invoke<TransferProgress>('main.FileService.DownloadFile', sessionId, remotePath, localPath),
  uploadItems: (sessionId: string, localPaths: string[], remoteDir: string) =>
    invoke<void>('main.FileService.UploadItems', sessionId, localPaths, remoteDir),
  downloadItems: (sessionId: string, items: RemoteTransferItem[], localDir: string) =>
    invoke<void>('main.FileService.DownloadItems', sessionId, items, localDir),
};

export const MonitorAPI = {
  getServerMetrics: (sessionId: string) =>
    invoke<ServerMetrics>('main.MonitorService.GetServerMetrics', sessionId),
};

export const DockerAPI = {
  getOverview: (sessionId: string) =>
    invoke<DockerOverview>('main.DockerService.GetDockerOverview', sessionId),
  containerAction: (
    sessionId: string,
    containerId: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'remove'
  ) =>
    invoke<string>('main.DockerService.ContainerAction', sessionId, containerId, action),
  getContainerLogs: (sessionId: string, containerId: string, tail = 200) =>
    invoke<string>('main.DockerService.GetContainerLogs', sessionId, containerId, tail),
};

export const ScreenAPI = {
  getOverview: (sessionId: string) =>
    invoke<ScreenOverview>('main.ScreenService.GetScreenOverview', sessionId),
  install: (sessionId: string) =>
    invoke<ScreenInstallResult>('main.ScreenService.InstallScreen', sessionId),
  createSession: (sessionId: string, name: string, initialCmd = '') =>
    invoke<ScreenSession>('main.ScreenService.CreateScreenSession', sessionId, name, initialCmd),
  deleteSession: (sessionId: string, screenId: string) =>
    invoke<void>('main.ScreenService.DeleteScreenSession', sessionId, screenId),
  detachSession: (sessionId: string, screenId: string) =>
    invoke<void>('main.ScreenService.DetachScreenSession', sessionId, screenId),
  wipeDead: (sessionId: string) =>
    invoke<string>('main.ScreenService.WipeDeadScreenSessions', sessionId),
  sendCommand: (sessionId: string, screenId: string, command: string) =>
    invoke<void>('main.ScreenService.SendScreenCommand', sessionId, screenId, command),
};

export const DesktopAPI = {
  connectSaved: (connectionId: string) =>
    invoke<DesktopSessionInfo>('main.DesktopService.ConnectSaved', connectionId),
  connectCustom: (opts: DesktopLaunchOptions) =>
    invoke<DesktopSessionInfo>('main.DesktopService.ConnectCustom', opts),
  disconnect: (desktopId: string) =>
    invoke<void>('main.DesktopService.Disconnect', desktopId),
  sendPointer: (desktopId: string, buttonMask: number, x: number, y: number) =>
    invoke<void>('main.DesktopService.SendPointer', desktopId, buttonMask, x, y),
  sendKey: (desktopId: string, keysym: number, down: boolean) =>
    invoke<void>('main.DesktopService.SendKey', desktopId, keysym, down),
  sendClipboard: (desktopId: string, text: string) =>
    invoke<void>('main.DesktopService.SendClipboard', desktopId, text),
  refreshFrame: (desktopId: string) =>
    invoke<void>('main.DesktopService.RefreshFrame', desktopId),
  setQuality: (desktopId: string, quality: number) =>
    invoke<void>('main.DesktopService.SetQuality', desktopId, quality),
  probeSSHDesktop: (sshSessionId: string) =>
    invoke<RemoteDesktopProbe>('main.DesktopService.ProbeSSHDesktop', sshSessionId),
  startRemoteVNC: (
    sshSessionId: string,
    displayNum: number,
    geometry: string,
    vncPassword: string
  ) =>
    invoke<DesktopSetupResult>(
      'main.DesktopService.StartRemoteVNC',
      sshSessionId,
      displayNum,
      geometry,
      vncPassword
    ),
  stopRemoteVNC: (sshSessionId: string, display: string) =>
    invoke<void>('main.DesktopService.StopRemoteVNC', sshSessionId, display),
  setupRemoteDesktop: (sshSessionId: string, mode: 'vnc' | 'xrdp', vncPassword: string) =>
    invoke<DesktopSetupResult>(
      'main.DesktopService.SetupRemoteDesktop',
      sshSessionId,
      mode,
      vncPassword
    ),
};

// --- Early SSH Output Buffer ---
// Captures initial SSH MOTD / shell prompt bytes emitted by Go pipeStream in the brief
// window before React finishes mounting <TerminalView> for a newly connected sessionId.
type SSHOutputPayload = { sessionId: string; data: string };
type SSHClosedPayload = { sessionId: string; reason: string };

const sshOutputSubscribers = new Map<string, Set<(payload: SSHOutputPayload) => void>>();
const pendingSSHOutput = new Map<string, { chunks: string[]; timer: number }>();
let globalSSHOutputHooked = false;

function ensureGlobalSSHOutputHook() {
  if (globalSSHOutputHooked || typeof window === 'undefined') return;
  globalSSHOutputHooked = true;
  try {
    Events.On('ssh:output', (ev: { data: unknown }) => {
      const raw = (Array.isArray(ev.data) ? ev.data[0] : ev.data) as SSHOutputPayload | undefined;
      if (!raw || typeof raw !== 'object' || !raw.sessionId || !raw.data) return;
      const subs = sshOutputSubscribers.get(raw.sessionId);
      if (subs && subs.size > 0) {
        subs.forEach((fn) => fn(raw));
        return;
      }
      const existing = pendingSSHOutput.get(raw.sessionId);
      if (existing) {
        if (existing.chunks.length < 128) {
          existing.chunks.push(raw.data);
        }
      } else {
        const timer = window.setTimeout(() => {
          pendingSSHOutput.delete(raw.sessionId);
        }, 15000);
        pendingSSHOutput.set(raw.sessionId, { chunks: [raw.data], timer });
      }
    });
  } catch {
    // Ignore when running outside Wails runtime
  }
}

ensureGlobalSSHOutputHook();

export function subscribeSSHOutput(
  sessionId: string,
  handler: (payload: SSHOutputPayload) => void
): () => void {
  ensureGlobalSSHOutputHook();
  let set = sshOutputSubscribers.get(sessionId);
  if (!set) {
    set = new Set();
    sshOutputSubscribers.set(sessionId, set);
  }
  set.add(handler);

  const pending = pendingSSHOutput.get(sessionId);
  if (pending) {
    window.clearTimeout(pending.timer);
    pendingSSHOutput.delete(sessionId);
    for (const chunk of pending.chunks) {
      handler({ sessionId, data: chunk });
    }
  }

  return () => {
    const cur = sshOutputSubscribers.get(sessionId);
    if (cur) {
      cur.delete(handler);
      if (cur.size === 0) {
        sshOutputSubscribers.delete(sessionId);
      }
    }
  };
}

export function onSSHOutput(handler: (payload: SSHOutputPayload) => void): () => void {
  return Events.On('ssh:output', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as SSHOutputPayload);
    }
  });
}

export function onSSHClosed(handler: (payload: SSHClosedPayload) => void): () => void {
  return Events.On('ssh:closed', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as SSHClosedPayload);
    }
  });
}

export function onTransferProgress(handler: (progress: TransferProgress) => void): () => void {
  return Events.On('transfer:progress', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as TransferProgress);
    }
  });
}

export function onDesktopFrame(handler: (frame: DesktopFrameEvent) => void): () => void {
  return Events.On('desktop:frame', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as DesktopFrameEvent);
    }
  });
}

export function onDesktopClipboard(
  handler: (payload: { desktopId: string; text: string }) => void
): () => void {
  return Events.On('desktop:clipboard', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as { desktopId: string; text: string });
    }
  });
}

export function onDesktopClosed(
  handler: (payload: { desktopId: string; reason: string }) => void
): () => void {
  return Events.On('desktop:closed', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as { desktopId: string; reason: string });
    }
  });
}
