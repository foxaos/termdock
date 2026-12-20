import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  Edit2,
  File,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  Loader2,
  Monitor,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { AppAPI, FileAPI, onTransferProgress } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import type { FileEntry, Protocol, RemoteTransferItem, TransferProgress } from '../types';
import { formatBytes, formatSpeed } from '../utils/format';

interface FileManagerViewProps {
  sessionId: string;
  protocol: Protocol;
}

type DragPayload =
  | { source: 'local'; paths: string[] }
  | { source: 'remote'; items: RemoteTransferItem[] };

const DRAG_MIME = 'application/x-termdock-transfer';

function normalizeDisplayLocalPath(p: string): string {
  const trimmed = p.trim();
  if (/^[a-zA-Z]:$/.test(trimmed)) {
    return `${trimmed}\\`;
  }
  return trimmed;
}

export const FileManagerView: React.FC<FileManagerViewProps> = ({ sessionId, protocol }) => {
  const { t, trMsg } = useI18n();

  // --- Local PC Pane State ---
  const [drives, setDrives] = useState<string[]>([]);
  const [localPath, setLocalPath] = useState('');
  const [localPathInput, setLocalPathInput] = useState('');
  const [localEntries, setLocalEntries] = useState<FileEntry[]>([]);
  const [localLoading, setLocalLoading] = useState(false);
  const [localFilter, setLocalFilter] = useState('');
  const [localSelected, setLocalSelected] = useState<Set<string>>(new Set());
  const localLastIdxRef = useRef<number | null>(null);

  // --- Remote Server Pane State ---
  const [remotePath, setRemotePath] = useState('/');
  const [remotePathInput, setRemotePathInput] = useState('/');
  const [remoteEntries, setRemoteEntries] = useState<FileEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteFilter, setRemoteFilter] = useState('');
  const [remoteSelected, setRemoteSelected] = useState<Set<string>>(new Set());
  const remoteLastIdxRef = useRef<number | null>(null);

  // --- Drag & Transfer State ---
  const [dragState, setDragState] = useState<{
    source: 'local' | 'remote' | null;
    count: number;
    overTarget: 'local' | 'remote' | null;
  }>({ source: null, count: 0, overTarget: null });
  const [transferring, setTransferring] = useState(false);
  const [transfers, setTransfers] = useState<TransferProgress[]>([]);
  const [error, setError] = useState('');

  // --- Load Local Directory ---
  const loadLocalDir = useCallback(
    async (target: string) => {
      const normalized = normalizeDisplayLocalPath(target);
      setLocalLoading(true);
      setError('');
      try {
        const list = await FileAPI.listLocalDir(normalized);
        setLocalEntries(list || []);
        setLocalPath(normalized);
        setLocalPathInput(normalized);
        setLocalSelected(new Set());
        localLastIdxRef.current = null;
      } catch (e) {
        setError(trMsg(e instanceof Error ? e.message : String(e)));
      } finally {
        setLocalLoading(false);
      }
    },
    [trMsg]
  );

  // --- Load Remote Directory ---
  const loadRemoteDir = useCallback(
    async (target: string) => {
      setRemoteLoading(true);
      setError('');
      try {
        const list = await FileAPI.listDir(sessionId, target);
        setRemoteEntries(list || []);
        setRemotePath(target);
        setRemotePathInput(target);
        setRemoteSelected(new Set());
        remoteLastIdxRef.current = null;
      } catch (e) {
        setError(trMsg(e instanceof Error ? e.message : String(e)));
      } finally {
        setRemoteLoading(false);
      }
    },
    [sessionId, trMsg]
  );

  useEffect(() => {
    let mounted = true;
    FileAPI.listLocalDrives()
      .then((d) => {
        if (mounted) setDrives(d || []);
      })
      .catch(() => {});

    FileAPI.getLocalHomeDir()
      .then((home) => {
        if (mounted) loadLocalDir(home);
      })
      .catch(() => {});

    FileAPI.getHomeDir(sessionId)
      .then((dir) => {
        if (mounted) loadRemoteDir(dir || '/');
      })
      .catch(() => {
        if (mounted) loadRemoteDir('/');
      });

    const off = onTransferProgress((prog) => {
      if (prog.sessionId !== sessionId) return;
      setTransfers((prev) => {
        const idx = prev.findIndex((item) => item.taskId === prog.taskId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = prog;
          return next;
        }
        return [prog, ...prev].slice(0, 30);
      });
    });

    return () => {
      mounted = false;
      off();
    };
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredLocal = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    if (!q) return localEntries;
    return localEntries.filter((e) => e.name.toLowerCase().includes(q));
  }, [localEntries, localFilter]);

  const filteredRemote = useMemo(() => {
    const q = remoteFilter.trim().toLowerCase();
    if (!q) return remoteEntries;
    return remoteEntries.filter((e) => e.name.toLowerCase().includes(q));
  }, [remoteEntries, remoteFilter]);

  const allLocalFilteredSelected = useMemo(
    () =>
      filteredLocal.length > 0 &&
      filteredLocal.every((item) => localSelected.has(item.path)),
    [filteredLocal, localSelected]
  );

  const allRemoteFilteredSelected = useMemo(
    () =>
      filteredRemote.length > 0 &&
      filteredRemote.every((item) => remoteSelected.has(item.path)),
    [filteredRemote, remoteSelected]
  );

  // --- Selection helpers (checkbox / Ctrl / Shift) ---
  const handleRowSelect = (
    side: 'local' | 'remote',
    entry: FileEntry,
    index: number,
    e: React.MouseEvent
  ) => {
    const list = side === 'local' ? filteredLocal : filteredRemote;
    const selected = side === 'local' ? localSelected : remoteSelected;
    const setSelected = side === 'local' ? setLocalSelected : setRemoteSelected;
    const lastIdxRef = side === 'local' ? localLastIdxRef : remoteLastIdxRef;

    const next = new Set(selected);
    if (e.shiftKey && lastIdxRef.current !== null) {
      const start = Math.min(lastIdxRef.current, index);
      const end = Math.max(lastIdxRef.current, index);
      for (let i = start; i <= end; i++) {
        if (list[i]) next.add(list[i].path);
      }
    } else if (e.ctrlKey || e.metaKey) {
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      lastIdxRef.current = index;
    } else {
      next.clear();
      next.add(entry.path);
      lastIdxRef.current = index;
    }
    setSelected(next);
  };

  const toggleCheckbox = (side: 'local' | 'remote', entryPath: string, index: number) => {
    const selected = side === 'local' ? localSelected : remoteSelected;
    const setSelected = side === 'local' ? setLocalSelected : setRemoteSelected;
    const lastIdxRef = side === 'local' ? localLastIdxRef : remoteLastIdxRef;
    const next = new Set(selected);
    if (next.has(entryPath)) next.delete(entryPath);
    else next.add(entryPath);
    lastIdxRef.current = index;
    setSelected(next);
  };

  const toggleSelectAll = (side: 'local' | 'remote') => {
    const list = side === 'local' ? filteredLocal : filteredRemote;
    const selected = side === 'local' ? localSelected : remoteSelected;
    const setSelected = side === 'local' ? setLocalSelected : setRemoteSelected;
    const allChecked = list.length > 0 && list.every((item) => selected.has(item.path));

    const next = new Set(selected);
    if (allChecked) {
      for (const item of list) {
        next.delete(item.path);
      }
    } else {
      for (const item of list) {
        next.add(item.path);
      }
    }
    setSelected(next);
  };

  // --- Batch & Single Upload / Download Actions ---
  const executeUpload = async (paths: string[]) => {
    if (paths.length === 0) return;
    setTransferring(true);
    setError('');
    try {
      await FileAPI.uploadItems(sessionId, paths, remotePath);
      await loadRemoteDir(remotePath);
      setLocalSelected(new Set());
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      setTransferring(false);
    }
  };

  const executeDownload = async (items: RemoteTransferItem[]) => {
    if (items.length === 0 || !localPath) return;
    setTransferring(true);
    setError('');
    try {
      await FileAPI.downloadItems(sessionId, items, localPath);
      await loadLocalDir(localPath);
      setRemoteSelected(new Set());
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      setTransferring(false);
    }
  };

  const handleNativePickUpload = async () => {
    try {
      const picked = await AppAPI.pickUploadFile();
      if (!picked) return;
      setTransferring(true);
      setError('');
      await FileAPI.uploadFile(sessionId, picked, remotePath);
      await loadRemoteDir(remotePath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      setTransferring(false);
    }
  };

  const handleNativeSaveAs = async (entry: FileEntry) => {
    if (entry.isDir) return;
    try {
      const savePath = await AppAPI.pickDownloadPath(entry.name);
      if (!savePath) return;
      setTransferring(true);
      setError('');
      await FileAPI.downloadFile(sessionId, entry.path, savePath);
      if (localPath) {
        await loadLocalDir(localPath);
      }
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      setTransferring(false);
    }
  };

  // --- Drag & Drop Handlers ---
  const onLocalDragStart = (e: React.DragEvent, entry: FileEntry) => {
    const paths = localSelected.has(entry.path) ? Array.from(localSelected) : [entry.path];
    if (!localSelected.has(entry.path)) {
      setLocalSelected(new Set([entry.path]));
    }
    const payload: DragPayload = { source: 'local', paths };
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
    setDragState({ source: 'local', count: paths.length, overTarget: null });
  };

  const onRemoteDragStart = (e: React.DragEvent, entry: FileEntry) => {
    const selectedEntries = remoteSelected.has(entry.path)
      ? remoteEntries.filter((it) => remoteSelected.has(it.path))
      : [entry];
    if (!remoteSelected.has(entry.path)) {
      setRemoteSelected(new Set([entry.path]));
    }
    const items: RemoteTransferItem[] = selectedEntries.map((it) => ({
      name: it.name,
      path: it.path,
      isDir: it.isDir,
    }));
    const payload: DragPayload = { source: 'remote', items };
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
    setDragState({ source: 'remote', count: items.length, overTarget: null });
  };

  const onDragEnd = () => {
    setDragState({ source: null, count: 0, overTarget: null });
  };

  const onRemoteDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_MIME);
    setDragState({ source: null, count: 0, overTarget: null });
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as DragPayload;
      if (payload.source === 'local') {
        await executeUpload(payload.paths);
      }
    } catch {
      // ignore invalid drag data
    }
  };

  const onLocalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_MIME);
    setDragState({ source: null, count: 0, overTarget: null });
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as DragPayload;
      if (payload.source === 'remote') {
        await executeDownload(payload.items);
      }
    } catch {
      // ignore invalid drag data
    }
  };

  // --- Directory Navigation & CRUD ---
  const goLocalParent = async () => {
    if (!localPath) return;
    const parent = await FileAPI.getLocalParentDir(localPath);
    if (parent && parent !== localPath) {
      loadLocalDir(parent);
    }
  };

  const goRemoteParent = () => {
    if (remotePath === '/' || remotePath === '') return;
    const parts = remotePath.split('/').filter(Boolean);
    parts.pop();
    loadRemoteDir('/' + parts.join('/'));
  };

  const handleLocalMkdir = async () => {
    const name = window.prompt(t.files.promptLocalMkdir);
    if (!name || !name.trim()) return;
    const sep = localPath.includes('\\') ? '\\' : '/';
    const target = localPath.endsWith(sep)
      ? `${localPath}${name.trim()}`
      : `${localPath}${sep}${name.trim()}`;
    try {
      await FileAPI.makeLocalDir(target);
      await loadLocalDir(localPath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleRemoteMkdir = async () => {
    const name = window.prompt(t.files.promptRemoteMkdir);
    if (!name || !name.trim()) return;
    const target = remotePath.endsWith('/')
      ? `${remotePath}${name.trim()}`
      : `${remotePath}/${name.trim()}`;
    try {
      await FileAPI.makeDir(sessionId, target);
      await loadRemoteDir(remotePath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleLocalRename = async (entry: FileEntry) => {
    const nextName = window.prompt(t.files.promptRename, entry.name);
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
    const sep = localPath.includes('\\') ? '\\' : '/';
    const base = localPath.endsWith(sep) ? localPath : `${localPath}${sep}`;
    try {
      await FileAPI.renameLocal(entry.path, `${base}${nextName.trim()}`);
      await loadLocalDir(localPath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleRemoteRename = async (entry: FileEntry) => {
    const nextName = window.prompt(t.files.promptRename, entry.name);
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
    const parent = remotePath.endsWith('/') ? remotePath : `${remotePath}/`;
    try {
      await FileAPI.rename(sessionId, entry.path, `${parent}${nextName.trim()}`);
      await loadRemoteDir(remotePath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleLocalDelete = async (entry: FileEntry) => {
    if (!window.confirm(t.files.confirmLocalDelete(entry.isDir, entry.name))) return;
    try {
      await FileAPI.deleteLocal(entry.path);
      await loadLocalDir(localPath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleBatchLocalDelete = async () => {
    const items = localEntries.filter((e) => localSelected.has(e.path));
    if (items.length === 0) return;
    if (!window.confirm(t.files.confirmBatchLocalDelete(items.length))) return;
    try {
      for (const item of items) {
        await FileAPI.deleteLocal(item.path);
      }
      await loadLocalDir(localPath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleRemoteDelete = async (entry: FileEntry) => {
    if (!window.confirm(t.files.confirmRemoteDelete(entry.isDir, entry.name))) return;
    try {
      await FileAPI.delete(sessionId, entry.path, entry.isDir);
      await loadRemoteDir(remotePath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const handleBatchRemoteDelete = async () => {
    const items = remoteEntries.filter((e) => remoteSelected.has(e.path));
    if (items.length === 0) return;
    if (!window.confirm(t.files.confirmBatchRemoteDelete(items.length))) return;
    try {
      for (const item of items) {
        await FileAPI.delete(sessionId, item.path, item.isDir);
      }
      await loadRemoteDir(remotePath);
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    }
  };

  const currentDrive =
    drives.find((d) => localPath.toUpperCase().startsWith(d.toUpperCase())) || drives[0] || '';

  return (
    <div className="flex h-full flex-col bg-slate-950 text-xs select-none">
      {/* Global tip & error bar */}
      {error && (
        <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-rose-300">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-rose-400 hover:text-rose-200">
            {t.common.close}
          </button>
        </div>
      )}

      {/* Dual-Pane File Browser */}
      <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-slate-800">
        {/* ================= LEFT PANE: LOCAL PC ================= */}
        <section
          onDragOver={(e) => {
            if (dragState.source === 'remote') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (dragState.overTarget !== 'local') {
                setDragState((s) => ({ ...s, overTarget: 'local' }));
              }
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragState((s) => (s.overTarget === 'local' ? { ...s, overTarget: null } : s));
            }
          }}
          onDrop={onLocalDrop}
          className="relative flex min-h-0 flex-col bg-slate-950"
        >
          {/* Drop overlay for remote -> local download */}
          {dragState.source === 'remote' && dragState.overTarget === 'local' && (
            <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-emerald-400 bg-emerald-950/75 backdrop-blur-[2px]">
              <ArrowLeft className="mb-2 h-8 w-8 text-emerald-400" />
              <p className="text-sm font-semibold text-emerald-200">
                {t.files.dropDownloadTitle(dragState.count)}
              </p>
              <p className="mt-1 max-w-[80%] truncate font-mono text-[11px] text-emerald-300/80">
                {localPath}
              </p>
            </div>
          )}

          {/* Local Header */}
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 py-2">
            <div className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-200">
              <Monitor className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="shrink-0">{t.files.localTitle}</span>
              <span className="ml-1 truncate text-[11px] font-normal text-slate-500">
                {t.files.localHint}
              </span>
            </div>
            <button
              onClick={handleLocalMkdir}
              title={t.files.newLocalFolderTitle}
              className="flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              <FolderPlus className="h-3 w-3" />
              {t.files.newFolderBtn}
            </button>
          </div>

          {/* Local Path Toolbar */}
          <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-slate-900/50 px-2.5 py-2">
            {drives.length > 1 && (
              <div className="relative flex items-center">
                <HardDrive className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                <select
                  value={currentDrive}
                  onChange={(e) => loadLocalDir(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-950 py-1 pl-6 pr-2 font-mono text-[11px] text-slate-200 outline-none focus:border-sky-500"
                >
                  {drives.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              onClick={goLocalParent}
              title={t.files.parentDirTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => FileAPI.getLocalHomeDir().then(loadLocalDir)}
              title={t.files.homeDirTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <Home className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => loadLocalDir(localPath)}
              title={t.files.refreshTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${localLoading ? 'animate-spin' : ''}`} />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (localPathInput.trim()) loadLocalDir(localPathInput.trim());
              }}
              className="min-w-0 flex-1"
            >
              <input
                type="text"
                value={localPathInput}
                onChange={(e) => setLocalPathInput(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 outline-none focus:border-sky-500"
              />
            </form>
            <div className="relative w-28">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-slate-500" />
              <input
                type="text"
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder={t.files.filterPlaceholder}
                className="w-full rounded border border-slate-700 bg-slate-950 py-1 pl-6 pr-1.5 text-[11px] text-slate-200 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Local Table */}
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-900/95 text-[11px] text-slate-400">
                <tr className="border-b border-slate-800">
                  <th className="w-8 px-2.5 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={allLocalFilteredSelected}
                      onChange={() => toggleSelectAll('local')}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                  </th>
                  <th className="px-2 py-2 font-medium">{t.files.colName}</th>
                  <th className="w-20 px-2 py-2 font-medium">{t.files.colSize}</th>
                  <th className="w-32 px-2 py-2 font-medium">{t.files.colModTime}</th>
                  <th className="w-16 px-2 py-2 text-right font-medium">{t.files.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {filteredLocal.map((entry, idx) => {
                  const isSel = localSelected.has(entry.path);
                  return (
                    <tr
                      key={entry.path}
                      draggable
                      onDragStart={(e) => onLocalDragStart(e, entry)}
                      onDragEnd={onDragEnd}
                      onClick={(e) => handleRowSelect('local', entry, idx, e)}
                      onDoubleClick={() => entry.isDir && loadLocalDir(entry.path)}
                      className={`cursor-grab transition active:cursor-grabbing ${
                        isSel ? 'bg-sky-500/15' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td
                        className="px-2.5 py-1.5 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckbox('local', entry.path, idx);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => {}}
                          className="h-3.5 w-3.5 accent-sky-500"
                        />
                      </td>
                      <td className="max-w-[200px] px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          {entry.isDir ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span
                            className={`truncate ${
                              entry.isDir ? 'font-medium text-sky-300' : 'text-slate-200'
                            }`}
                            title={entry.name}
                          >
                            {entry.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-slate-400">
                        {entry.isDir ? '-' : formatBytes(entry.size)}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-slate-500">
                        {entry.modTime}
                      </td>
                      <td
                        className="px-2 py-1.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            onClick={() => handleLocalRename(entry)}
                            title={t.files.renameTitle}
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            <Edit2 className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => handleLocalDelete(entry)}
                            title={t.files.deleteTitle}
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!localLoading && filteredLocal.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-slate-500">
                      {t.files.emptyLocal}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Local Batch Footer */}
          <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px]">
            <span className="text-slate-400">
              {t.files.totalItems(filteredLocal.length)}
              {localSelected.size > 0 && (
                <span className="ml-2 font-medium text-sky-300">
                  {t.files.selectedItems(localSelected.size)}
                </span>
              )}
            </span>
            {localSelected.size > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  disabled={transferring}
                  onClick={() => executeUpload(Array.from(localSelected))}
                  className="flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {t.files.uploadSelected(localSelected.size)}
                  <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  disabled={transferring}
                  onClick={handleBatchLocalDelete}
                  className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  {t.common.delete}
                </button>
                <button
                  onClick={() => setLocalSelected(new Set())}
                  className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-slate-200"
                >
                  {t.common.cancel}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* ================= RIGHT PANE: REMOTE SERVER ================= */}
        <section
          onDragOver={(e) => {
            if (dragState.source === 'local') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (dragState.overTarget !== 'remote') {
                setDragState((s) => ({ ...s, overTarget: 'remote' }));
              }
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragState((s) => (s.overTarget === 'remote' ? { ...s, overTarget: null } : s));
            }
          }}
          onDrop={onRemoteDrop}
          className="relative flex min-h-0 flex-col bg-slate-950"
        >
          {/* Drop overlay for local -> remote upload */}
          {dragState.source === 'local' && dragState.overTarget === 'remote' && (
            <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-sky-400 bg-sky-950/75 backdrop-blur-[2px]">
              <ArrowRight className="mb-2 h-8 w-8 text-sky-400" />
              <p className="text-sm font-semibold text-sky-200">
                {t.files.dropUploadTitle(dragState.count)}
              </p>
              <p className="mt-1 max-w-[80%] truncate font-mono text-[11px] text-sky-300/80">
                {remotePath}
              </p>
            </div>
          )}

          {/* Remote Header */}
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 py-2">
            <div className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-200">
              <Server className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="shrink-0">{t.files.remoteTitle}</span>
              <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                {protocol === 'ssh' ? 'SFTP' : protocol}
              </span>
              <span className="ml-1 truncate text-[11px] font-normal text-slate-500">
                {t.files.remoteHint}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                disabled={transferring}
                onClick={handleNativePickUpload}
                title={t.files.uploadPickerTitle}
                className="flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                {t.files.uploadPickerBtn}
              </button>
              <button
                onClick={handleRemoteMkdir}
                title={t.files.newRemoteFolderTitle}
                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                <FolderPlus className="h-3 w-3" />
                {t.files.newFolderBtn}
              </button>
            </div>
          </div>

          {/* Remote Path Toolbar */}
          <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-slate-900/50 px-2.5 py-2">
            <button
              onClick={goRemoteParent}
              title={t.files.parentDirTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => FileAPI.getHomeDir(sessionId).then((d) => loadRemoteDir(d || '/'))}
              title={t.files.homeDirTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <Home className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => loadRemoteDir(remotePath)}
              title={t.files.refreshTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${remoteLoading ? 'animate-spin' : ''}`} />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadRemoteDir(remotePathInput.trim() || '/');
              }}
              className="min-w-0 flex-1"
            >
              <input
                type="text"
                value={remotePathInput}
                onChange={(e) => setRemotePathInput(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 outline-none focus:border-sky-500"
              />
            </form>
            <div className="relative w-28">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-slate-500" />
              <input
                type="text"
                value={remoteFilter}
                onChange={(e) => setRemoteFilter(e.target.value)}
                placeholder={t.files.filterPlaceholder}
                className="w-full rounded border border-slate-700 bg-slate-950 py-1 pl-6 pr-1.5 text-[11px] text-slate-200 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Remote Table */}
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-900/95 text-[11px] text-slate-400">
                <tr className="border-b border-slate-800">
                  <th className="w-8 px-2.5 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={allRemoteFilteredSelected}
                      onChange={() => toggleSelectAll('remote')}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                  </th>
                  <th className="px-2 py-2 font-medium">{t.files.colName}</th>
                  <th className="w-20 px-2 py-2 font-medium">{t.files.colSize}</th>
                  <th className="w-24 px-2 py-2 font-medium">{t.files.colMode}</th>
                  <th className="w-20 px-2 py-2 text-right font-medium">{t.files.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {filteredRemote.map((entry, idx) => {
                  const isSel = remoteSelected.has(entry.path);
                  return (
                    <tr
                      key={entry.path}
                      draggable
                      onDragStart={(e) => onRemoteDragStart(e, entry)}
                      onDragEnd={onDragEnd}
                      onClick={(e) => handleRowSelect('remote', entry, idx, e)}
                      onDoubleClick={() => entry.isDir && loadRemoteDir(entry.path)}
                      className={`cursor-grab transition active:cursor-grabbing ${
                        isSel ? 'bg-emerald-500/15' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td
                        className="px-2.5 py-1.5 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckbox('remote', entry.path, idx);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => {}}
                          className="h-3.5 w-3.5 accent-emerald-500"
                        />
                      </td>
                      <td className="max-w-[200px] px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          {entry.isDir ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span
                            className={`truncate ${
                              entry.isDir ? 'font-medium text-sky-300' : 'text-slate-200'
                            }`}
                            title={entry.name}
                          >
                            {entry.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-slate-400">
                        {entry.isDir ? '-' : formatBytes(entry.size)}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-slate-500">
                        {entry.mode}
                      </td>
                      <td
                        className="px-2 py-1.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-0.5">
                          {!entry.isDir && (
                            <button
                              disabled={transferring}
                              onClick={() => handleNativeSaveAs(entry)}
                              title={t.files.saveAsTitle}
                              className="rounded p-1 text-slate-400 hover:bg-emerald-500/20 hover:text-emerald-300 disabled:opacity-40"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            onClick={() => handleRemoteRename(entry)}
                            title={t.files.renameTitle}
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            <Edit2 className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => handleRemoteDelete(entry)}
                            title={t.files.deleteTitle}
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!remoteLoading && filteredRemote.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-slate-500">
                      {t.files.emptyRemote}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Remote Batch Footer */}
          <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px]">
            <span className="text-slate-400">
              {t.files.totalItems(filteredRemote.length)}
              {remoteSelected.size > 0 && (
                <span className="ml-2 font-medium text-emerald-300">
                  {t.files.selectedItems(remoteSelected.size)}
                </span>
              )}
            </span>
            {remoteSelected.size > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  disabled={transferring}
                  onClick={() => {
                    const items: RemoteTransferItem[] = remoteEntries
                      .filter((it) => remoteSelected.has(it.path))
                      .map((it) => ({ name: it.name, path: it.path, isDir: it.isDir }));
                    executeDownload(items);
                  }}
                  className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3 w-3" />
                  {t.files.downloadSelected(remoteSelected.size)}
                </button>
                <button
                  disabled={transferring}
                  onClick={handleBatchRemoteDelete}
                  className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  {t.common.delete}
                </button>
                <button
                  onClick={() => setRemoteSelected(new Set())}
                  className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:text-slate-200"
                >
                  {t.common.cancel}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Live Transfer Queue */}
      {transfers.length > 0 && (
        <div className="max-h-36 overflow-y-auto border-t border-slate-800 bg-slate-900/95 px-4 py-2">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{t.files.queueTitle(transfers.length)}</span>
            <button
              onClick={() => setTransfers([])}
              className="text-slate-500 hover:text-slate-300"
            >
              {t.files.clearQueue}
            </button>
          </div>
          <div className="space-y-1">
            {transfers.map((item) => (
              <div
                key={item.taskId}
                className="flex items-center gap-3 rounded border border-slate-800 bg-slate-950/70 px-3 py-1"
              >
                {item.status === 'completed' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : item.status === 'error' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                )}
                <span className="w-12 shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-center text-[10px] font-semibold text-slate-300">
                  {item.direction === 'upload' ? t.files.dirUpload : t.files.dirDownload}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200">
                  {item.fileName}
                </span>
                <div className="w-32">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${
                        item.status === 'error'
                          ? 'bg-rose-500'
                          : item.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-sky-500'
                      }`}
                      style={{ width: `${Math.min(100, item.percent || 0)}%` }}
                    />
                  </div>
                </div>
                <span className="w-24 text-right font-mono text-[11px] text-slate-400">
                  {item.status === 'running'
                    ? formatSpeed(item.speedBytesPerSec)
                    : item.status === 'completed'
                    ? formatBytes(item.totalBytes || item.sentBytes)
                    : t.files.statusFailed}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
