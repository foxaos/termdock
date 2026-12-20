import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Monitor,
  Play,
  Plus,
  Search,
  Server,
  Settings,
  Shield,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { ConnectionConfig, Protocol } from '../types';

interface SidebarProps {
  connections: ConnectionConfig[];
  connectingId: string | null;
  onAdd: () => void;
  onEdit: (conn: ConnectionConfig) => void;
  onDelete: (conn: ConnectionConfig) => void;
  onDuplicate: (conn: ConnectionConfig) => void;
  onConnect: (conn: ConnectionConfig) => void;
  onQuickImport: () => void;
  onQuickExport: () => void;
  onOpenSettings: () => void;
}

type FilterTab = 'all' | 'ssh' | 'rdp' | 'vnc' | 'ftp';

export const Sidebar: React.FC<SidebarProps> = ({
  connections,
  connectingId,
  onAdd,
  onEdit,
  onDelete,
  onDuplicate,
  onConnect,
  onQuickImport,
  onQuickExport,
  onOpenSettings,
}) => {
  const { t, trGroup } = useI18n();
  const [keyword, setKeyword] = useState('');
  const [protoFilter, setProtoFilter] = useState<FilterTab>('all');

  const grouped = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const filtered = connections.filter((c) => {
      if (protoFilter === 'ftp') {
        if (c.protocol !== 'ftp' && c.protocol !== 'ftps') return false;
      } else if (protoFilter !== 'all' && c.protocol !== protoFilter) {
        return false;
      }
      if (!q) return true;
      const dispGroup = trGroup(c.group).toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        dispGroup.includes(q)
      );
    });

    const map = new Map<string, ConnectionConfig[]>();
    for (const item of filtered) {
      const g = trGroup(item.group);
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(item);
    }
    return Array.from(map.entries());
  }, [connections, keyword, protoFilter, trGroup]);

  const badgeStyle = (protocol: Protocol) => {
    switch (protocol) {
      case 'ssh':
        return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
      case 'rdp':
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35';
      case 'vnc':
        return 'bg-purple-500/15 text-purple-300 border-purple-500/35';
      case 'ftps':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      default:
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    }
  };

  const renderProtocolIcon = (protocol: Protocol) => {
    switch (protocol) {
      case 'ssh':
        return <Terminal className="h-3 w-3 shrink-0 text-sky-400" />;
      case 'rdp':
        return <Monitor className="h-3 w-3 shrink-0 text-indigo-400" />;
      case 'vnc':
        return <Monitor className="h-3 w-3 shrink-0 text-purple-400" />;
      case 'ftps':
        return <Shield className="h-3 w-3 shrink-0 text-emerald-400" />;
      default:
        return <FolderOpen className="h-3 w-3 shrink-0 text-amber-400" />;
    }
  };

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900/90">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <img
            src="/favicon.svg"
            alt="TermDock"
            className="h-8 w-8 rounded-lg shadow-md shadow-sky-900/40"
          />
          <div>
            <h1 className="text-sm font-semibold tracking-wide text-slate-100">TermDock</h1>
            <p className="text-[11px] text-slate-400">{t.sidebar.subtitle}</p>
          </div>
        </div>
        <button
          onClick={onAdd}
          title={t.sidebar.newBtnTitle}
          className="flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
        >
          <Plus className="h-3.5 w-3.5" />
          {t.sidebar.newBtn}
        </button>
      </div>

      {/* Search & protocol filter */}
      <div className="space-y-2 border-b border-slate-800/80 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t.sidebar.searchPlaceholder}
            className="w-full rounded-md border border-slate-700/80 bg-slate-950/70 py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-sky-500"
          />
        </div>
        <div className="grid grid-cols-5 gap-1 rounded-md bg-slate-950/70 p-1 text-[10.5px]">
          {(['all', 'ssh', 'rdp', 'vnc', 'ftp'] as FilterTab[]).map((p) => (
            <button
              key={p}
              onClick={() => setProtoFilter(p)}
              className={`rounded py-1 font-medium uppercase transition ${
                protoFilter === p
                  ? 'bg-slate-800 text-sky-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {p === 'all' ? t.sidebar.filterAll : p}
            </button>
          ))}
        </div>
      </div>

      {/* Connections list */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2">
        {grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <Server className="mb-2.5 h-9 w-9 text-slate-700" />
            <p className="text-xs font-medium text-slate-400">{t.sidebar.emptyTitle}</p>
            <p className="mt-1 text-[11px] text-slate-500">{t.sidebar.emptyHint}</p>
          </div>
        ) : (
          grouped.map(([groupName, list]) => (
            <div key={groupName} className="mb-3">
              <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <span>{groupName}</span>
                <span>{list.length}</span>
              </div>
              <div className="space-y-1">
                {list.map((conn) => {
                  const isConnecting = connectingId === conn.id;
                  return (
                    <div
                      key={conn.id}
                      onDoubleClick={() => onConnect(conn)}
                      className="group relative rounded-lg border border-transparent bg-slate-800/40 p-2.5 transition hover:border-slate-700 hover:bg-slate-800/80"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: conn.color || '#38bdf8' }}
                            />
                            <span className="truncate text-xs font-medium text-slate-100">
                              {conn.name}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                            {renderProtocolIcon(conn.protocol)}
                            <span className="truncate font-mono">
                              {conn.username ? `${conn.username}@` : ''}
                              {conn.host}:{conn.port}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badgeStyle(
                            conn.protocol
                          )}`}
                        >
                          {conn.protocol}
                        </span>
                      </div>

                      {/* Action bar */}
                      <div className="mt-2 flex items-center justify-between border-t border-slate-700/50 pt-1.5">
                        <button
                          disabled={isConnecting}
                          onClick={() => onConnect(conn)}
                          className="flex items-center gap-1 rounded bg-sky-600/20 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-sky-600 hover:text-white disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" />
                          {isConnecting
                            ? t.sidebar.connecting
                            : conn.protocol === 'rdp' || conn.protocol === 'vnc'
                            ? t.sidebar.openDesktop
                            : t.sidebar.connect}
                        </button>
                        <div className="flex items-center gap-1 opacity-70 transition group-hover:opacity-100">
                          <button
                            onClick={() => onEdit(conn)}
                            title={t.sidebar.editTitle}
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onDuplicate(conn)}
                            title={t.sidebar.duplicateTitle}
                            className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onDelete(conn)}
                            title={t.sidebar.deleteTitle}
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer toolbar: Import, Export, Settings */}
      <div className="border-t border-slate-800 bg-slate-900/95 px-2.5 py-2">
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <button
            onClick={onQuickImport}
            title={t.sidebar.importTitle}
            className="flex items-center justify-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 py-1.5 text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <Upload className="h-3 w-3" />
            {t.sidebar.importBtn}
          </button>
          <button
            onClick={onQuickExport}
            title={t.sidebar.exportTitle}
            className="flex items-center justify-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 py-1.5 text-slate-300 transition hover:border-sky-500/40 hover:text-sky-300"
          >
            <Download className="h-3 w-3" />
            {t.sidebar.exportBtn}
          </button>
          <button
            onClick={onOpenSettings}
            title={t.sidebar.settingsTitle}
            className="flex items-center justify-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 py-1.5 text-slate-300 transition hover:border-indigo-500/40 hover:text-indigo-300"
          >
            <Settings className="h-3 w-3" />
            {t.sidebar.settingsBtn}
          </button>
        </div>
        <div className="mt-1.5 text-center text-[10.5px] text-slate-500">
          {t.sidebar.footerSummary(connections.length)}
        </div>
      </div>
    </aside>
  );
};
