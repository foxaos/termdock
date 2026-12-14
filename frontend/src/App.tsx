import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Box,
  FolderOpen,
  Layers,
  Plus,
  Terminal,
  X,
} from 'lucide-react';
import { AppAPI, ConnectionAPI, FileAPI, SSHAPI, ScreenAPI } from './api/wailsBridge';
import { ConnectionModal } from './components/ConnectionModal';
import { DockerView } from './components/DockerView';
import { FileManagerView } from './components/FileManagerView';
import { MonitorView } from './components/MonitorView';
import { ScreenView } from './components/ScreenView';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TerminalView } from './components/TerminalView';
import type { ConnectionConfig, ScreenSession, SessionInfo, SessionViewTab } from './types';

interface ActiveTab {
  session: SessionInfo;
  view: SessionViewTab;
  attachedScreen?: { fullId: string; name: string } | null;
}

export default function App() {
  const [connections, setConnections] = useState<ConnectionConfig[]>([]);
  const [tabs, setTabs] = useState<ActiveTab[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'err') => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  }, []);

  const refreshConnections = useCallback(async () => {
    try {
      const list = await ConnectionAPI.list();
      setConnections(list || []);
    } catch (e) {
      showToast(`加载连接列表失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [showToast]);

  useEffect(() => {
    refreshConnections();
  }, [refreshConnections]);

  const handleSaveConnection = async (cfg: ConnectionConfig) => {
    await ConnectionAPI.save(cfg);
    await refreshConnections();
  };

  const handleDeleteConnection = async (conn: ConnectionConfig) => {
    if (!window.confirm(`确定删除连接配置 "${conn.name}" 吗？`)) return;
    try {
      await ConnectionAPI.delete(conn.id);
      await refreshConnections();
    } catch (e) {
      showToast(`删除失败: ${String(e)}`);
    }
  };

  const handleDuplicateConnection = async (conn: ConnectionConfig) => {
    try {
      await ConnectionAPI.duplicate(conn.id);
      await refreshConnections();
    } catch (e) {
      showToast(`复制失败: ${String(e)}`);
    }
  };

  const handleQuickExport = async () => {
    try {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const savePath = await AppAPI.pickExportJSONPath(`termdock-connections-${today}.json`);
      if (!savePath) return;
      const count = await ConnectionAPI.exportConnections(savePath);
      showToast(`已导出 ${count} 条连接配置到 ${savePath}`, 'ok');
    } catch (e) {
      showToast(`导出失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleQuickImport = async () => {
    try {
      const filePath = await AppAPI.pickImportJSONFile();
      if (!filePath) return;
      const res = await ConnectionAPI.importConnections(filePath, 'merge');
      await refreshConnections();
      showToast(
        `导入完成：新增 ${res.imported} 条、更新 ${res.updated} 条（共 ${res.total} 条）`,
        'ok'
      );
    } catch (e) {
      showToast(`导入失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleConnect = async (conn: ConnectionConfig) => {
    setConnectingId(conn.id);
    try {
      let session: SessionInfo;
      let defaultView: SessionViewTab;
      if (conn.protocol === 'ssh') {
        session = await SSHAPI.connect(conn.id, 120, 32);
        defaultView = 'terminal';
      } else {
        session = await FileAPI.connectFTP(conn.id);
        defaultView = 'files';
      }
      setTabs((prev) => [...prev, { session, view: defaultView, attachedScreen: null }]);
      setActiveSessionId(session.sessionId);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setConnectingId(null);
    }
  };

  const handleCloseTab = async (sessionId: string) => {
    const target = tabs.find((t) => t.session.sessionId === sessionId);
    if (target) {
      try {
        if (target.session.protocol === 'ssh') {
          await SSHAPI.disconnect(sessionId);
        } else {
          await FileAPI.disconnectFTP(sessionId);
        }
      } catch {
        // Ignore disconnect error on already closed session
      }
    }
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.session.sessionId !== sessionId);
      if (activeSessionId === sessionId) {
        setActiveSessionId(
          remaining.length > 0 ? remaining[remaining.length - 1].session.sessionId : null
        );
      }
      return remaining;
    });
  };

  const setTabView = (sessionId: string, view: SessionViewTab) => {
    setTabs((prev) =>
      prev.map((t) => (t.session.sessionId === sessionId ? { ...t, view } : t))
    );
  };

  const setTabAttachedScreen = (
    sessionId: string,
    attachedScreen: { fullId: string; name: string } | null
  ) => {
    setTabs((prev) =>
      prev.map((t) => (t.session.sessionId === sessionId ? { ...t, attachedScreen } : t))
    );
  };

  const handleAttachScreen = async (sessionId: string, target: ScreenSession) => {
    const currentTab = tabs.find((t) => t.session.sessionId === sessionId);
    const prevAttached = currentTab?.attachedScreen || null;

    // If already attached to this exact screen in this terminal, just switch to terminal view
    if (prevAttached && prevAttached.fullId === target.fullId && target.state === 'attached') {
      setTabView(sessionId, 'terminal');
      return;
    }

    // If this terminal was attached to another screen, detach it first to avoid nested screen
    if (prevAttached && prevAttached.fullId !== target.fullId) {
      try {
        await ScreenAPI.detachSession(sessionId, prevAttached.fullId);
        await new Promise((resolve) => window.setTimeout(resolve, 220));
      } catch {
        // Ignore if already detached
      }
    }

    setTabAttachedScreen(sessionId, { fullId: target.fullId, name: target.name });
    setTabView(sessionId, 'terminal');

    try {
      await SSHAPI.writeInput(sessionId, `screen -dr ${target.fullId}\n`);
    } catch (e) {
      showToast(`连接 Screen 窗口失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const activeTab = tabs.find((t) => t.session.sessionId === activeSessionId) || null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        connections={connections}
        connectingId={connectingId}
        onAdd={() => {
          setEditingConn(null);
          setModalOpen(true);
        }}
        onEdit={(conn) => {
          setEditingConn(conn);
          setModalOpen(true);
        }}
        onDelete={handleDeleteConnection}
        onDuplicate={handleDuplicateConnection}
        onConnect={handleConnect}
        onQuickImport={handleQuickImport}
        onQuickExport={handleQuickExport}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Workspace */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Session Tabs Bar */}
        <header className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-800 bg-slate-900/80 px-2">
          {tabs.length === 0 ? (
            <div className="px-2 text-xs text-slate-500">未打开任何会话</div>
          ) : (
            tabs.map(({ session }) => {
              const isSelected = session.sessionId === activeSessionId;
              return (
                <div
                  key={session.sessionId}
                  onClick={() => setActiveSessionId(session.sessionId)}
                  className={`group flex max-w-[220px] cursor-pointer items-center gap-2 rounded-t-lg border-x border-t px-3 py-1.5 text-xs transition ${
                    isSelected
                      ? 'border-slate-700 bg-slate-950 text-sky-300'
                      : 'border-transparent bg-slate-900/40 text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                  }`}
                >
                  {session.protocol === 'ssh' ? (
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  )}
                  <span className="truncate font-medium">{session.name}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(session.sessionId);
                    }}
                    className="ml-auto rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })
          )}
        </header>

        {/* Sub-navigation bar for active SSH session */}
        {activeTab && activeTab.session.protocol === 'ssh' && (
          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/50 px-4 py-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'terminal', label: 'SSH 终端', icon: Terminal },
                  { id: 'screen', label: 'Screen 窗口', icon: Layers },
                  { id: 'files', label: 'SFTP 文件传输', icon: FolderOpen },
                  { id: 'monitor', label: '服务器监控 (CPU/内存/磁盘)', icon: Activity },
                  { id: 'docker', label: 'Docker 容器', icon: Box },
                ] as { id: SessionViewTab; label: string; icon: typeof Terminal }[]
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setTabView(activeTab.session.sessionId, id)}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    activeTab.view === id
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                  {id === 'screen' && activeTab.attachedScreen && (
                    <span
                      className={`ml-0.5 h-1.5 w-1.5 rounded-full ${
                        activeTab.view === 'screen' ? 'bg-emerald-300' : 'bg-emerald-400'
                      }`}
                      title={`当前已连接: ${activeTab.attachedScreen.name}`}
                    />
                  )}
                </button>
              ))}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              {activeTab.session.username}@{activeTab.session.host}:{activeTab.session.port}
            </div>
          </div>
        )}

        {/* Session Panels */}
        <div className="relative min-h-0 flex-1">
          {tabs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-900/60 ring-1 ring-sky-500/30">
                <img src="/favicon.svg" alt="TermDock" className="h-16 w-16 rounded-xl" />
              </div>
              <h2 className="text-lg font-semibold text-slate-100">欢迎使用 TermDock</h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
                基于 Wails 3 构建的 Windows 桌面运维工具。支持 SSH 终端交互、Screen 窗口管理、双栏拖拽
                SFTP / FTP 文件互传、Linux 服务器 CPU/内存/磁盘实时监控，以及远程 Docker 容器管理。
              </p>
              <button
                onClick={() => {
                  setEditingConn(null);
                  setModalOpen(true);
                }}
                className="mt-6 flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white shadow-lg shadow-sky-900/30 transition hover:bg-sky-500"
              >
                <Plus className="h-4 w-4" />
                新建第一个服务器连接
              </button>
            </div>
          ) : (
            tabs.map(({ session, view, attachedScreen }) => {
              const isCurrentTab = session.sessionId === activeSessionId;
              return (
                <div
                  key={session.sessionId}
                  className={`absolute inset-0 ${isCurrentTab ? 'block' : 'hidden'}`}
                >
                  {session.protocol === 'ssh' ? (
                    <>
                      <div className={`h-full ${view === 'terminal' ? 'block' : 'hidden'}`}>
                        <TerminalView
                          sessionId={session.sessionId}
                          visible={isCurrentTab && view === 'terminal'}
                          activeScreenName={attachedScreen?.name || null}
                          onOpenScreenManager={() => setTabView(session.sessionId, 'screen')}
                          onDetachActiveScreen={() =>
                            setTabAttachedScreen(session.sessionId, null)
                          }
                        />
                      </div>
                      {view === 'screen' && (
                        <ScreenView
                          sessionId={session.sessionId}
                          active={isCurrentTab && view === 'screen'}
                          attachedScreenId={attachedScreen?.fullId || null}
                          onAttachScreen={(screen) =>
                            handleAttachScreen(session.sessionId, screen)
                          }
                          onDetachedScreen={(screenId) => {
                            if (attachedScreen?.fullId === screenId) {
                              setTabAttachedScreen(session.sessionId, null);
                            }
                          }}
                        />
                      )}
                      {view === 'files' && (
                        <FileManagerView sessionId={session.sessionId} protocol="ssh" />
                      )}
                      {view === 'monitor' && (
                        <MonitorView
                          sessionId={session.sessionId}
                          active={isCurrentTab && view === 'monitor'}
                        />
                      )}
                      {view === 'docker' && (
                        <DockerView
                          sessionId={session.sessionId}
                          active={isCurrentTab && view === 'docker'}
                        />
                      )}
                    </>
                  ) : (
                    <FileManagerView
                      sessionId={session.sessionId}
                      protocol={session.protocol}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* Connection Modal */}
      <ConnectionModal
        open={modalOpen}
        initial={editingConn}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveConnection}
      />

      {/* Settings Modal (Cache Directory + Import/Export) */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onConnectionsChanged={refreshConnections}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-lg border bg-slate-900/95 px-4 py-3 text-xs shadow-2xl ${
            toast.type === 'ok'
              ? 'border-emerald-500/40 text-emerald-300'
              : 'border-rose-500/40 text-rose-300'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
