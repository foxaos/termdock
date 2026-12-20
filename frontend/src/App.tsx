import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Check,
  Copy,
  FolderOpen,
  Languages,
  Layers,
  LayoutGrid,
  Maximize2,
  Monitor,
  Plus,
  Radio,
  RotateCw,
  Terminal,
  X,
} from 'lucide-react';
import {
  AppAPI,
  ConnectionAPI,
  DesktopAPI,
  FileAPI,
  SSHAPI,
  ScreenAPI,
  onSSHClosed,
} from './api/wailsBridge';
import { ConnectionModal } from './components/ConnectionModal';
import { DesktopView } from './components/DesktopView';
import { DockerView } from './components/DockerView';
import { FileManagerView } from './components/FileManagerView';
import { MonitorView } from './components/MonitorView';
import { MultiExecBar } from './components/MultiExecBar';
import { ScreenView } from './components/ScreenView';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TerminalView } from './components/TerminalView';
import { useI18n } from './i18n/I18nContext';
import type {
  ConnectionConfig,
  DesktopSessionInfo,
  ScreenSession,
  SessionInfo,
  SessionViewTab,
  SplitLayoutMode,
} from './types';

interface ActiveTab {
  tabId: string;
  session: SessionInfo;
  view: SessionViewTab;
  visitedViews: SessionViewTab[];
  attachedScreen?: { fullId: string; name: string } | null;
  desktopSession?: DesktopSessionInfo | null;
}

interface TabContextMenuState {
  x: number;
  y: number;
  sessionId: string;
}

export default function App() {
  const { t, toggleLang, trMsg } = useI18n();

  const [connections, setConnections] = useState<ConnectionConfig[]>([]);
  const [tabs, setTabs] = useState<ActiveTab[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [cloningId, setCloningId] = useState<string | null>(null);
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // MobaXterm MultiExec (Multi-Terminal Broadcast & Split Grid) state
  const [multiExecOpen, setMultiExecOpen] = useState(false);
  const [liveSync, setLiveSync] = useState(false);
  const [broadcastIds, setBroadcastIds] = useState<string[]>([]);
  const [splitMode, setSplitMode] = useState<SplitLayoutMode>('single');

  // Right-click context menu on session tabs
  const [ctxMenu, setCtxMenu] = useState<TabContextMenuState | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  // Refs used inside stable callbacks so TerminalView never re-creates xterm instances
  const multiExecStateRef = useRef({
    open: false,
    liveSync: false,
    broadcastIds: [] as string[],
  });

  useEffect(() => {
    multiExecStateRef.current = {
      open: multiExecOpen,
      liveSync,
      broadcastIds,
    };
  }, [multiExecOpen, liveSync, broadcastIds]);

  useEffect(() => {
    if (!ctxMenu) return;
    const closeMenu = () => setCtxMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ctxMenu]);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'err') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  // Track passive SSH session disconnects globally so tab status & MultiExec stay accurate
  useEffect(() => {
    const off = onSSHClosed((payload) => {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.session.sessionId === payload.sessionId
            ? {
                ...tab,
                session: { ...tab.session, status: 'closed' },
                attachedScreen: null,
                desktopSession: tab.desktopSession
                  ? { ...tab.desktopSession, status: 'closed' }
                  : null,
              }
            : tab
        )
      );
      setBroadcastIds((prev) => prev.filter((id) => id !== payload.sessionId));
    });
    return off;
  }, []);

  const refreshConnections = useCallback(async () => {
    try {
      const list = await ConnectionAPI.list();
      setConnections(list || []);
    } catch (e) {
      showToast(
        t.app.toastLoadFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    }
  }, [showToast, t.app, trMsg]);

  useEffect(() => {
    refreshConnections();
  }, [refreshConnections]);

  // Compute human-friendly numbered display labels when multiple tabs share the same connection name
  const tabDisplayLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of tabs) {
      const key = `${tab.session.protocol}:${tab.session.connectionId || tab.session.name}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const seen = new Map<string, number>();
    const labels = new Map<string, string>();
    for (const tab of tabs) {
      const key = `${tab.session.protocol}:${tab.session.connectionId || tab.session.name}`;
      const idx = (seen.get(key) || 0) + 1;
      seen.set(key, idx);
      if ((counts.get(key) || 0) > 1 && idx > 1) {
        labels.set(tab.session.sessionId, `${tab.session.name} #${idx}`);
      } else {
        labels.set(tab.session.sessionId, tab.session.name);
      }
    }
    return labels;
  }, [tabs]);

  const sshTabs = useMemo(
    () =>
      tabs
        .filter((tab) => tab.session.protocol === 'ssh')
        .map((tab) => ({
          session: tab.session,
          displayLabel: tabDisplayLabels.get(tab.session.sessionId) || tab.session.name,
        })),
    [tabs, tabDisplayLabels]
  );

  // Keep broadcastIds pruned of closed tabs, and fall back to single view if fewer than 2 SSH tabs remain
  useEffect(() => {
    const validSSHIds = new Set(
      tabs
        .filter((tab) => tab.session.protocol === 'ssh' && tab.session.status !== 'closed')
        .map((tab) => tab.session.sessionId)
    );
    setBroadcastIds((prev) => {
      const filtered = prev.filter((id) => validSSHIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
    const totalSSHTabs = tabs.filter((tab) => tab.session.protocol === 'ssh').length;
    if (totalSSHTabs < 2 && splitMode !== 'single') {
      setSplitMode('single');
    }
  }, [tabs, splitMode]);

  const handleSaveConnection = async (cfg: ConnectionConfig) => {
    await ConnectionAPI.save(cfg);
    await refreshConnections();
  };

  const handleDeleteConnection = async (conn: ConnectionConfig) => {
    if (!window.confirm(t.app.confirmDeleteConn(conn.name))) return;
    try {
      await ConnectionAPI.delete(conn.id);
      await refreshConnections();
    } catch (e) {
      showToast(t.app.toastDeleteFailed(trMsg(String(e))));
    }
  };

  const handleDuplicateConnection = async (conn: ConnectionConfig) => {
    try {
      await ConnectionAPI.duplicate(conn.id);
      await refreshConnections();
    } catch (e) {
      showToast(t.app.toastDuplicateFailed(trMsg(String(e))));
    }
  };

  const handleQuickExport = async () => {
    try {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const savePath = await AppAPI.pickExportJSONPath(`termdock-connections-${today}.json`);
      if (!savePath) return;
      const count = await ConnectionAPI.exportConnections(savePath);
      showToast(t.app.toastExportOk(count, savePath), 'ok');
    } catch (e) {
      showToast(
        t.app.toastExportFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    }
  };

  const handleQuickImport = async () => {
    try {
      const filePath = await AppAPI.pickImportJSONFile();
      if (!filePath) return;
      const res = await ConnectionAPI.importConnections(filePath, 'merge');
      await refreshConnections();
      showToast(t.app.toastImportOk(res.imported, res.updated, res.total), 'ok');
    } catch (e) {
      showToast(
        t.app.toastImportFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    }
  };

  const handleConnect = async (conn: ConnectionConfig) => {
    setConnectingId(conn.id);
    try {
      if (conn.protocol === 'ssh') {
        const session = await SSHAPI.connect(conn.id, 120, 32);
        setTabs((prev) => [
          ...prev,
          {
            tabId: session.sessionId,
            session,
            view: 'terminal',
            visitedViews: ['terminal'],
            attachedScreen: null,
            desktopSession: null,
          },
        ]);
        setActiveSessionId(session.sessionId);
        if (multiExecOpen) {
          setBroadcastIds((prev) =>
            prev.includes(session.sessionId) ? prev : [...prev, session.sessionId]
          );
        }
      } else if (conn.protocol === 'rdp' || conn.protocol === 'vnc') {
        const desktopInfo = await DesktopAPI.connectSaved(conn.id);
        const session: SessionInfo = {
          sessionId: desktopInfo.desktopId,
          connectionId: conn.id,
          name: conn.name,
          protocol: conn.protocol,
          host: conn.host,
          port: conn.port,
          username: conn.username,
          status: desktopInfo.status,
          connectedAt: desktopInfo.connectedAt,
        };
        setTabs((prev) => [
          ...prev,
          {
            tabId: session.sessionId,
            session,
            view: 'desktop',
            visitedViews: ['desktop'],
            attachedScreen: null,
            desktopSession: desktopInfo,
          },
        ]);
        setActiveSessionId(session.sessionId);
        setSplitMode('single');
      } else {
        const session = await FileAPI.connectFTP(conn.id);
        setTabs((prev) => [
          ...prev,
          {
            tabId: session.sessionId,
            session,
            view: 'files',
            visitedViews: ['files'],
            attachedScreen: null,
            desktopSession: null,
          },
        ]);
        setActiveSessionId(session.sessionId);
        setSplitMode('single');
      }
    } catch (e) {
      showToast(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      setConnectingId(null);
    }
  };

  // In-place reconnect for a disconnected SSH tab (preserves xterm instance & scrollback)
  const handleReconnectTab = async (oldSessionId: string) => {
    const targetTab = tabs.find((tab) => tab.session.sessionId === oldSessionId);
    if (!targetTab || !targetTab.session.connectionId) return;

    setReconnectingId(oldSessionId);
    try {
      await SSHAPI.disconnect(oldSessionId).catch(() => {});
      const fresh = await SSHAPI.connect(targetTab.session.connectionId, 120, 32);
      setTabs((prev) =>
        prev.map((tab) =>
          tab.session.sessionId === oldSessionId
            ? {
                ...tab,
                session: fresh,
                attachedScreen: null,
                desktopSession: null,
              }
            : tab
        )
      );
      if (activeSessionId === oldSessionId) {
        setActiveSessionId(fresh.sessionId);
      }
      if (multiExecOpen) {
        setBroadcastIds((prev) =>
          prev.includes(fresh.sessionId) ? prev : [...prev, fresh.sessionId]
        );
      }
      showToast(t.app.toastReconnected(fresh.name), 'ok');
    } catch (e) {
      showToast(
        t.app.toastReconnectFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    } finally {
      setReconnectingId(null);
    }
  };

  // MobaXterm-style "Duplicate Terminal / Session Tab"
  const handleCloneTab = async (sourceSessionId: string) => {
    const sourceIdx = tabs.findIndex((tab) => tab.session.sessionId === sourceSessionId);
    if (sourceIdx < 0) return;
    const sourceTab = tabs[sourceIdx];
    const { session } = sourceTab;

    setCloningId(sourceSessionId);
    try {
      let newTab: ActiveTab;
      if (session.protocol === 'ssh') {
        const cloned = await SSHAPI.cloneSession(
          session.sessionId,
          session.connectionId,
          120,
          32
        );
        newTab = {
          tabId: cloned.sessionId,
          session: cloned,
          view: 'terminal',
          visitedViews: ['terminal'],
          attachedScreen: null,
          desktopSession: null,
        };
        if (multiExecOpen) {
          setBroadcastIds((prev) =>
            prev.includes(cloned.sessionId) ? prev : [...prev, cloned.sessionId]
          );
        }
      } else if (session.protocol === 'rdp' || session.protocol === 'vnc') {
        const desktopInfo = await DesktopAPI.connectSaved(session.connectionId);
        newTab = {
          tabId: desktopInfo.desktopId,
          session: {
            ...session,
            sessionId: desktopInfo.desktopId,
            status: desktopInfo.status,
            connectedAt: desktopInfo.connectedAt,
          },
          view: 'desktop',
          visitedViews: ['desktop'],
          attachedScreen: null,
          desktopSession: desktopInfo,
        };
      } else {
        const clonedFtp = await FileAPI.connectFTP(session.connectionId);
        newTab = {
          tabId: clonedFtp.sessionId,
          session: clonedFtp,
          view: 'files',
          visitedViews: ['files'],
          attachedScreen: null,
          desktopSession: null,
        };
      }

      setTabs((prev) => {
        const idx = prev.findIndex((tab) => tab.session.sessionId === sourceSessionId);
        if (idx < 0) return [...prev, newTab];
        const copy = [...prev];
        copy.splice(idx + 1, 0, newTab);
        return copy;
      });
      setActiveSessionId(newTab.session.sessionId);
      showToast(t.app.toastClonedTab(session.name), 'ok');
    } catch (e) {
      showToast(
        t.app.toastCloneFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    } finally {
      setCloningId(null);
    }
  };

  const handleCloseTab = async (sessionId: string) => {
    const targetIdx = tabs.findIndex((tab) => tab.session.sessionId === sessionId);
    const target = targetIdx >= 0 ? tabs[targetIdx] : undefined;
    if (target) {
      try {
        if (target.desktopSession) {
          await DesktopAPI.disconnect(target.desktopSession.desktopId).catch(() => {});
        }
        if (target.session.protocol === 'ssh') {
          await SSHAPI.disconnect(sessionId);
        } else if (target.session.protocol === 'ftp' || target.session.protocol === 'ftps') {
          await FileAPI.disconnectFTP(sessionId);
        }
      } catch {
        // Ignore disconnect error on already closed session
      }
    }

    const remaining = tabs.filter((tab) => tab.session.sessionId !== sessionId);
    setTabs(remaining);
    if (activeSessionId === sessionId) {
      const nextIdx = Math.min(Math.max(0, targetIdx), remaining.length - 1);
      setActiveSessionId(remaining.length > 0 ? remaining[nextIdx].session.sessionId : null);
    }
  };

  const handleCloseOtherTabs = async (keepSessionId: string) => {
    const toClose = tabs.filter((tab) => tab.session.sessionId !== keepSessionId);
    for (const item of toClose) {
      try {
        if (item.desktopSession) {
          await DesktopAPI.disconnect(item.desktopSession.desktopId).catch(() => {});
        }
        if (item.session.protocol === 'ssh') {
          await SSHAPI.disconnect(item.session.sessionId);
        } else if (item.session.protocol === 'ftp' || item.session.protocol === 'ftps') {
          await FileAPI.disconnectFTP(item.session.sessionId);
        }
      } catch {
        // Ignore
      }
    }
    setTabs((prev) => prev.filter((tab) => tab.session.sessionId === keepSessionId));
    setActiveSessionId(keepSessionId);
    setSplitMode('single');
  };

  // Toggle MultiExec panel (auto-selects all currently open active SSH sessions when opened)
  const handleToggleMultiExecPanel = useCallback(() => {
    setMultiExecOpen((prevOpen) => {
      const nextOpen = !prevOpen;
      if (nextOpen) {
        setBroadcastIds((cur) => {
          if (cur.length > 0) return cur;
          return sshTabs
            .filter((item) => item.session.status !== 'closed')
            .map((item) => item.session.sessionId);
        });
      } else {
        setLiveSync(false);
      }
      return nextOpen;
    });
  }, [sshTabs]);

  // Real-time terminal input handler supporting MobaXterm Live Keystroke Sync
  const handleTerminalUserInput = useCallback((sourceSessionId: string, data: string) => {
    const { open, liveSync: syncActive, broadcastIds: targets } = multiExecStateRef.current;
    if (open && syncActive && targets.length > 1 && targets.includes(sourceSessionId)) {
      SSHAPI.broadcastInput(targets, data).catch(() => {});
    } else {
      SSHAPI.writeInput(sourceSessionId, data).catch(() => {});
    }
  }, []);

  // Batch command broadcast from MultiExecBar input box
  const handleBroadcastCommand = useCallback(
    async (rawData: string) => {
      if (broadcastIds.length === 0) return;
      try {
        const results = await SSHAPI.broadcastInput(broadcastIds, rawData);
        const failed = (results || []).filter((r) => !r.success);
        if (failed.length > 0) {
          showToast(
            t.app.toastBroadcastPartial(results.length - failed.length, failed.length),
            'err'
          );
        }
      } catch (e) {
        showToast(
          t.app.toastBroadcastFailed(trMsg(e instanceof Error ? e.message : String(e)))
        );
      }
    },
    [broadcastIds, showToast, t.app, trMsg]
  );

  const setTabView = (sessionId: string, view: SessionViewTab) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.session.sessionId === sessionId
          ? {
              ...tab,
              view,
              visitedViews: tab.visitedViews.includes(view)
                ? tab.visitedViews
                : [...tab.visitedViews, view],
            }
          : tab
      )
    );
  };

  const setTabAttachedScreen = (
    sessionId: string,
    attachedScreen: { fullId: string; name: string } | null
  ) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.session.sessionId === sessionId ? { ...tab, attachedScreen } : tab
      )
    );
  };

  const setTabDesktopSession = (
    sessionId: string,
    desktopSession: DesktopSessionInfo | null
  ) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.session.sessionId === sessionId
          ? {
              ...tab,
              desktopSession,
              session:
                tab.session.protocol === 'rdp' || tab.session.protocol === 'vnc'
                  ? {
                      ...tab.session,
                      sessionId: desktopSession?.desktopId || tab.session.sessionId,
                      status: desktopSession?.status || 'closed',
                    }
                  : tab.session,
            }
          : tab
      )
    );
    if (desktopSession) {
      setTabs((prev) => {
        const matched = prev.find(
          (tab) =>
            (tab.session.protocol === 'rdp' || tab.session.protocol === 'vnc') &&
            tab.desktopSession?.desktopId === desktopSession.desktopId
        );
        if (matched && activeSessionId === sessionId && sessionId !== desktopSession.desktopId) {
          setActiveSessionId(desktopSession.desktopId);
        }
        return prev;
      });
    }
  };

  const handleAttachScreen = async (sessionId: string, target: ScreenSession) => {
    const currentTab = tabs.find((tab) => tab.session.sessionId === sessionId);
    const prevAttached = currentTab?.attachedScreen || null;

    if (prevAttached && prevAttached.fullId === target.fullId && target.state === 'attached') {
      setTabView(sessionId, 'terminal');
      return;
    }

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

    const safeId = `'${target.fullId.replace(/'/g, `'\\''`)}'`;
    try {
      await SSHAPI.writeInput(sessionId, `screen -dr ${safeId}\n`);
    } catch (e) {
      showToast(
        t.app.toastAttachScreenFailed(trMsg(e instanceof Error ? e.message : String(e)))
      );
    }
  };

  const activeTab = tabs.find((tab) => tab.session.sessionId === activeSessionId) || null;
  const isGridActive = splitMode !== 'single' && sshTabs.length >= 2;

  const gridVisibleIds = useMemo(() => {
    if (!isGridActive) return [];
    const checkedSSH = sshTabs
      .map((item) => item.session.sessionId)
      .filter((id) => broadcastIds.includes(id));
    if (checkedSSH.length >= 2) {
      return checkedSSH;
    }
    return sshTabs.map((item) => item.session.sessionId);
  }, [isGridActive, sshTabs, broadcastIds]);

  const clampedCtxPos = useMemo(() => {
    if (!ctxMenu) return { left: 0, top: 0 };
    const maxW = typeof window !== 'undefined' ? window.innerWidth - 228 : ctxMenu.x;
    const maxH = typeof window !== 'undefined' ? window.innerHeight - 230 : ctxMenu.y;
    return {
      left: Math.max(8, Math.min(ctxMenu.x, maxW)),
      top: Math.max(8, Math.min(ctxMenu.y, maxH)),
    };
  }, [ctxMenu]);

  const ctxTargetTab = useMemo(
    () => (ctxMenu ? tabs.find((tab) => tab.session.sessionId === ctxMenu.sessionId) : null),
    [ctxMenu, tabs]
  );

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
        {/* Session Tabs Bar + MobaXterm Global Actions + Always-Visible Language Toggle */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 px-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {tabs.length === 0 ? (
              <div className="px-2 text-xs text-slate-500">{t.app.noSessions}</div>
            ) : (
              tabs.map(({ tabId, session }) => {
                const isSelected = session.sessionId === activeSessionId;
                const label = tabDisplayLabels.get(session.sessionId) || session.name;
                const isClosed = session.status === 'closed';
                const isBroadcastChecked =
                  multiExecOpen &&
                  session.protocol === 'ssh' &&
                  broadcastIds.includes(session.sessionId);

                return (
                  <div
                    key={tabId}
                    onClick={() => setActiveSessionId(session.sessionId)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setCtxMenu({
                        x: e.clientX,
                        y: e.clientY,
                        sessionId: session.sessionId,
                      });
                    }}
                    title={`${label} (${session.username ? `${session.username}@` : ''}${session.host}:${session.port}) · ${t.app.tabTooltipSuffix}`}
                    className={`group flex max-w-[240px] cursor-pointer items-center gap-1.5 rounded-t-lg border-x border-t px-2.5 py-1.5 text-xs transition ${
                      isSelected
                        ? 'border-slate-700 bg-slate-950 text-sky-300'
                        : 'border-transparent bg-slate-900/40 text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {isClosed ? (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-rose-500"
                        title={t.app.tabDisconnectedTitle}
                      />
                    ) : isBroadcastChecked ? (
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          liveSync ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
                        }`}
                        title={t.app.tabBroadcastDotTitle}
                      />
                    ) : null}
                    {session.protocol === 'ssh' ? (
                      <Terminal className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    ) : session.protocol === 'rdp' || session.protocol === 'vnc' ? (
                      <Monitor className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <span className={`truncate font-medium ${isClosed ? 'opacity-70' : ''}`}>
                      {label}
                    </span>

                    {/* Quick Duplicate Tab icon */}
                    <button
                      disabled={cloningId === session.sessionId}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloneTab(session.sessionId);
                      }}
                      title={t.app.duplicateTabIconTitle}
                      className="ml-auto hidden rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300 group-hover:inline-flex"
                    >
                      <Copy className="h-3 w-3" />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseTab(session.sessionId);
                      }}
                      title={t.app.closeTabTitle}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Right Action Controls: Duplicate Tab, MultiExec, Split Grid, Language Switcher */}
          <div className="flex shrink-0 items-center gap-1.5 pl-2">
            {tabs.length > 0 && activeTab && (
              <button
                type="button"
                disabled={cloningId === activeTab.session.sessionId}
                onClick={() => handleCloneTab(activeTab.session.sessionId)}
                title={t.app.duplicateBtnTitle}
                className="flex items-center gap-1 rounded-md border border-slate-700/90 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-sky-500/60 hover:text-sky-300 disabled:opacity-50"
              >
                <Copy className="h-3 w-3 text-sky-400" />
                {cloningId === activeTab.session.sessionId
                  ? t.app.duplicatingBtn
                  : t.app.duplicateTerminalBtn}
              </button>
            )}

            {sshTabs.length > 0 && (
              <button
                type="button"
                onClick={handleToggleMultiExecPanel}
                title={t.app.multiExecBtnTitle}
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  multiExecOpen
                    ? liveSync
                      ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700/90 bg-slate-800/80 text-slate-200 hover:border-amber-500/50 hover:text-amber-200'
                }`}
              >
                <Radio
                  className={`h-3 w-3 ${
                    multiExecOpen && liveSync
                      ? 'animate-pulse text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
                {t.app.multiExecBtn}
                {multiExecOpen && (
                  <span className="rounded bg-black/30 px-1 font-mono text-[10px]">
                    {broadcastIds.length}
                  </span>
                )}
              </button>
            )}

            {sshTabs.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  if (splitMode === 'single') {
                    setSplitMode('grid-2');
                    if (!multiExecOpen) {
                      setMultiExecOpen(true);
                      if (broadcastIds.length === 0) {
                        setBroadcastIds(
                          sshTabs
                            .filter((item) => item.session.status !== 'closed')
                            .map((item) => item.session.sessionId)
                        );
                      }
                    }
                  } else {
                    setSplitMode('single');
                  }
                }}
                title={t.app.splitBtnTitle}
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  isGridActive
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-700/90 bg-slate-800/80 text-slate-200 hover:border-sky-500/50 hover:text-sky-300'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                {isGridActive ? t.app.splitExitBtn : t.app.splitEnterBtn}
              </button>
            )}

            {/* Global Chinese / English Toggle Button */}
            <button
              type="button"
              onClick={toggleLang}
              title={t.langSwitchTitle}
              className="flex items-center gap-1 rounded-md border border-slate-700/90 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-sky-500/60 hover:text-sky-300"
            >
              <Languages className="h-3.5 w-3.5 text-sky-400" />
              <span>{t.langSwitchLabel}</span>
            </button>
          </div>
        </header>

        {/* MobaXterm MultiExec Broadcaster & Live Sync Bar */}
        <MultiExecBar
          open={multiExecOpen && sshTabs.length > 0}
          sshTargets={sshTabs}
          selectedIds={broadcastIds}
          liveSync={liveSync}
          splitMode={splitMode}
          activeHost={activeTab?.session.protocol === 'ssh' ? activeTab.session.host : undefined}
          onToggleTarget={(sid) =>
            setBroadcastIds((prev) =>
              prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
            )
          }
          onSelectAll={() =>
            setBroadcastIds(
              sshTabs
                .filter((item) => item.session.status !== 'closed')
                .map((item) => item.session.sessionId)
            )
          }
          onSelectSameHost={() => {
            if (!activeTab) return;
            setBroadcastIds(
              sshTabs
                .filter(
                  (item) =>
                    item.session.host === activeTab.session.host &&
                    item.session.status !== 'closed'
                )
                .map((item) => item.session.sessionId)
            );
          }}
          onClearSelection={() => setBroadcastIds([])}
          onToggleLiveSync={(next) => {
            if (next && broadcastIds.length === 0) {
              setBroadcastIds(
                sshTabs
                  .filter((item) => item.session.status !== 'closed')
                  .map((item) => item.session.sessionId)
              );
            }
            setLiveSync(next);
          }}
          onChangeSplitMode={(mode) => setSplitMode(mode)}
          onBroadcastCommand={handleBroadcastCommand}
          onClose={() => {
            setMultiExecOpen(false);
            setLiveSync(false);
          }}
        />

        {/* Sub-navigation bar for active SSH session (hidden in multi-terminal split grid mode) */}
        {!isGridActive && activeTab && activeTab.session.protocol === 'ssh' && (
          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/50 px-4 py-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'terminal', label: t.app.navTerminal, icon: Terminal },
                  { id: 'screen', label: t.app.navScreen, icon: Layers },
                  { id: 'desktop', label: t.app.navDesktop, icon: Monitor },
                  { id: 'files', label: t.app.navFiles, icon: FolderOpen },
                  { id: 'monitor', label: t.app.navMonitor, icon: Activity },
                  { id: 'docker', label: t.app.navDocker, icon: Box },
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
                      title={t.app.screenAttachedDot(activeTab.attachedScreen.name)}
                    />
                  )}
                  {id === 'desktop' &&
                    activeTab.desktopSession &&
                    activeTab.desktopSession.status !== 'closed' && (
                      <span
                        className="ml-0.5 h-1.5 w-1.5 rounded-full bg-indigo-300"
                        title={t.app.desktopActiveDot}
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

        {/* Session Panels (supports both Single Tab and Multi-Terminal Tiled Grid without remounting xterm) */}
        <div
          className={
            isGridActive
              ? splitMode === 'grid-3'
                ? 'grid min-h-0 flex-1 auto-rows-fr grid-cols-3 gap-1.5 bg-slate-950 p-1.5'
                : 'grid min-h-0 flex-1 auto-rows-fr grid-cols-2 gap-1.5 bg-slate-950 p-1.5'
              : 'relative min-h-0 flex-1'
          }
        >
          {tabs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-900/60 ring-1 ring-sky-500/30">
                <img src="/favicon.svg" alt="TermDock" className="h-16 w-16 rounded-xl" />
              </div>
              <h2 className="text-lg font-semibold text-slate-100">{t.app.welcomeTitle}</h2>
              <p className="mt-2 max-w-lg text-xs leading-relaxed text-slate-400">
                {t.app.welcomeDesc}
              </p>
              <button
                onClick={() => {
                  setEditingConn(null);
                  setModalOpen(true);
                }}
                className="mt-6 flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white shadow-lg shadow-sky-900/30 transition hover:bg-sky-500"
              >
                <Plus className="h-4 w-4" />
                {t.app.welcomeCta}
              </button>
            </div>
          ) : (
            tabs.map(
              ({
                tabId,
                session,
                view,
                visitedViews,
                attachedScreen,
                desktopSession,
              }) => {
                const isCurrentTab = session.sessionId === activeSessionId;
                const label = tabDisplayLabels.get(session.sessionId) || session.name;
                const isChecked = broadcastIds.includes(session.sessionId);
                const isLiveSynced = multiExecOpen && liveSync && isChecked;
                const isVisibleInGrid =
                  isGridActive &&
                  session.protocol === 'ssh' &&
                  gridVisibleIds.includes(session.sessionId);

                const containerCls = isGridActive
                  ? isVisibleInGrid
                    ? `flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border ${
                        isLiveSynced
                          ? 'border-emerald-500/60 ring-1 ring-emerald-500/20'
                          : isCurrentTab
                          ? 'border-sky-500/70'
                          : 'border-slate-800'
                      } bg-[#090e1a]`
                    : 'hidden'
                  : isCurrentTab
                  ? 'flex h-full w-full flex-col'
                  : 'hidden';

                const showTerminalPane = isGridActive ? isVisibleInGrid : view === 'terminal';

                return (
                  <div
                    key={tabId}
                    onClick={() => {
                      if (isGridActive && activeSessionId !== session.sessionId) {
                        setActiveSessionId(session.sessionId);
                      }
                    }}
                    className={containerCls}
                  >
                    {session.protocol === 'ssh' ? (
                      <>
                        {/* Compact pane header shown only when in Multi-Terminal Split Grid view */}
                        {isGridActive && (
                          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px]">
                            <div className="flex min-w-0 items-center gap-2">
                              <button
                                type="button"
                                disabled={session.status === 'closed'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setBroadcastIds((prev) =>
                                    prev.includes(session.sessionId)
                                      ? prev.filter((id) => id !== session.sessionId)
                                      : [...prev, session.sessionId]
                                  );
                                }}
                                title={t.app.gridSyncToggleTitle}
                                className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  isChecked
                                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                                    : 'border-slate-700 bg-slate-800 text-slate-400'
                                } disabled:opacity-40`}
                              >
                                {isChecked && <Check className="h-2.5 w-2.5" />}
                                {isChecked ? t.app.gridSynced : t.app.gridUnsynced}
                              </button>
                              <span className="truncate font-semibold text-slate-200">
                                {label}
                              </span>
                              <span className="truncate font-mono text-[10px] text-slate-400">
                                {session.username}@{session.host}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCloneTab(session.sessionId);
                                }}
                                title={t.app.gridDuplicateTitle}
                                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveSessionId(session.sessionId);
                                  setSplitMode('single');
                                }}
                                title={t.app.gridMaximizeTitle}
                                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                              >
                                <Maximize2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )}

                        <div className={`min-h-0 flex-1 ${showTerminalPane ? 'block' : 'hidden'}`}>
                          <TerminalView
                            sessionId={session.sessionId}
                            status={session.status}
                            reconnecting={reconnectingId === session.sessionId}
                            visible={
                              isGridActive
                                ? isVisibleInGrid
                                : isCurrentTab && view === 'terminal'
                            }
                            activeScreenName={attachedScreen?.name || null}
                            isBroadcastSynced={isLiveSynced}
                            onUserInput={handleTerminalUserInput}
                            onReconnect={
                              session.connectionId
                                ? () => handleReconnectTab(session.sessionId)
                                : undefined
                            }
                            onDuplicateTerminal={() => handleCloneTab(session.sessionId)}
                            onToggleMultiExec={handleToggleMultiExecPanel}
                            onOpenScreenManager={() => {
                              setSplitMode('single');
                              setTabView(session.sessionId, 'screen');
                            }}
                            onOpenDesktopManager={() => {
                              setSplitMode('single');
                              setTabView(session.sessionId, 'desktop');
                            }}
                            onDetachActiveScreen={() =>
                              setTabAttachedScreen(session.sessionId, null)
                            }
                          />
                        </div>

                        {!isGridActive && view === 'screen' && (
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

                        {/* Keep DesktopView mounted once opened so VNC canvas framebuffer is preserved across subtab switches */}
                        {(visitedViews.includes('desktop') || Boolean(desktopSession)) && (
                          <div
                            className={
                              !isGridActive && view === 'desktop'
                                ? 'flex min-h-0 flex-1 flex-col'
                                : 'hidden'
                            }
                          >
                            <DesktopView
                              mode="ssh-subtab"
                              active={!isGridActive && isCurrentTab && view === 'desktop'}
                              sshSession={session}
                              initialSession={desktopSession}
                              onSessionUpdated={(next) =>
                                setTabDesktopSession(session.sessionId, next)
                              }
                              onNotify={showToast}
                            />
                          </div>
                        )}

                        {/* Keep FileManagerView mounted once visited so browse paths & transfer queue persist */}
                        {visitedViews.includes('files') && (
                          <div
                            className={
                              !isGridActive && view === 'files'
                                ? 'flex min-h-0 flex-1 flex-col'
                                : 'hidden'
                            }
                          >
                            <FileManagerView sessionId={session.sessionId} protocol="ssh" />
                          </div>
                        )}

                        {!isGridActive && view === 'monitor' && (
                          <MonitorView
                            sessionId={session.sessionId}
                            active={isCurrentTab && view === 'monitor'}
                          />
                        )}

                        {!isGridActive && view === 'docker' && (
                          <DockerView
                            sessionId={session.sessionId}
                            active={isCurrentTab && view === 'docker'}
                          />
                        )}
                      </>
                    ) : session.protocol === 'rdp' || session.protocol === 'vnc' ? (
                      <DesktopView
                        mode="standalone"
                        active={!isGridActive && isCurrentTab}
                        connectionId={session.connectionId}
                        initialSession={desktopSession}
                        onSessionUpdated={(next) =>
                          setTabDesktopSession(session.sessionId, next)
                        }
                        onNotify={showToast}
                      />
                    ) : (
                      <FileManagerView
                        sessionId={session.sessionId}
                        protocol={session.protocol}
                      />
                    )}
                  </div>
                );
              }
            )
          )}
        </div>
      </main>

      {/* Right-Click Context Menu on Session Tabs */}
      {ctxMenu && (
        <div
          style={{ left: clampedCtxPos.left, top: clampedCtxPos.top }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-xs shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              const sid = ctxMenu.sessionId;
              setCtxMenu(null);
              handleCloneTab(sid);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-sky-600/25 hover:text-sky-300"
          >
            <Copy className="h-3.5 w-3.5 text-sky-400" />
            {t.app.ctxDuplicate}
          </button>

          {ctxTargetTab &&
            ctxTargetTab.session.protocol === 'ssh' &&
            ctxTargetTab.session.status === 'closed' &&
            ctxTargetTab.session.connectionId && (
              <button
                type="button"
                onClick={() => {
                  const sid = ctxMenu.sessionId;
                  setCtxMenu(null);
                  handleReconnectTab(sid);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-emerald-300 hover:bg-emerald-500/20"
              >
                <RotateCw className="h-3.5 w-3.5 text-emerald-400" />
                {t.app.ctxReconnect}
              </button>
            )}

          {sshTabs.some((item) => item.session.sessionId === ctxMenu.sessionId) && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = tabs.find(
                    (tab) => tab.session.sessionId === ctxMenu.sessionId
                  );
                  setCtxMenu(null);
                  if (!target) return;
                  const sameHostIds = sshTabs
                    .filter(
                      (item) =>
                        item.session.host === target.session.host &&
                        item.session.status !== 'closed'
                    )
                    .map((item) => item.session.sessionId);
                  setBroadcastIds(sameHostIds);
                  setMultiExecOpen(true);
                  setLiveSync(true);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-amber-500/20 hover:text-amber-200"
              >
                <Radio className="h-3.5 w-3.5 text-amber-400" />
                {t.app.ctxSyncSameHost}
              </button>

              {sshTabs.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setCtxMenu(null);
                    setSplitMode(splitMode === 'single' ? 'grid-2' : 'single');
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-200 hover:bg-slate-800"
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-sky-400" />
                  {splitMode === 'single' ? t.app.ctxEnterSplit : t.app.ctxExitSplit}
                </button>
              )}
            </>
          )}

          <div className="my-1 border-t border-slate-800" />

          {tabs.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const sid = ctxMenu.sessionId;
                setCtxMenu(null);
                handleCloseOtherTabs(sid);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-300 hover:bg-slate-800"
            >
              {t.app.ctxCloseOthers}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const sid = ctxMenu.sessionId;
              setCtxMenu(null);
              handleCloseTab(sid);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-300 hover:bg-rose-500/20"
          >
            <X className="h-3.5 w-3.5" />
            {t.app.ctxCloseThis}
          </button>
        </div>
      )}

      {/* Connection Modal */}
      <ConnectionModal
        open={modalOpen}
        initial={editingConn}
        existingConnections={connections}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveConnection}
      />

      {/* Settings Modal (Language + Cache Directory + Import/Export) */}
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
