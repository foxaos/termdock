import { Call, Events } from '@wailsio/runtime';
import type {
  AppSettings,
  ConnectionConfig,
  DockerOverview,
  FileEntry,
  ImportResult,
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

export const AppAPI = {
  pickUploadFile: () => invoke<string>('main.AppService.PickUploadFile'),
  pickPrivateKeyFile: () => invoke<string>('main.AppService.PickPrivateKeyFile'),
  pickDownloadPath: (defaultFilename: string) =>
    invoke<string>('main.AppService.PickDownloadPath', defaultFilename),
  pickDirectory: (title = '选择数据缓存目录') =>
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
  setDataDir: (newDir: string, migrate = true) =>
    invoke<AppSettings>('main.ConnectionService.SetDataDir', newDir, migrate),
  resetDataDir: (migrate = true) =>
    invoke<AppSettings>('main.ConnectionService.ResetDataDir', migrate),
};

export const SSHAPI = {
  connect: (connectionId: string, cols: number, rows: number) =>
    invoke<SessionInfo>('main.SSHService.Connect', connectionId, cols, rows),
  disconnect: (sessionId: string) =>
    invoke<void>('main.SSHService.Disconnect', sessionId),
  writeInput: (sessionId: string, data: string) =>
    invoke<void>('main.SSHService.WriteInput', sessionId, data),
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

export function onSSHOutput(
  handler: (payload: { sessionId: string; data: string }) => void
): () => void {
  return Events.On('ssh:output', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as { sessionId: string; data: string });
    }
  });
}

export function onSSHClosed(
  handler: (payload: { sessionId: string; reason: string }) => void
): () => void {
  return Events.On('ssh:closed', (ev: { data: unknown }) => {
    const raw = Array.isArray(ev.data) ? ev.data[0] : ev.data;
    if (raw && typeof raw === 'object') {
      handler(raw as { sessionId: string; reason: string });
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
