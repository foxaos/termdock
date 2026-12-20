import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { ScreenAPI } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import type { ScreenInstallResult, ScreenOverview, ScreenSession } from '../types';

interface ScreenViewProps {
  sessionId: string;
  active: boolean;
  attachedScreenId: string | null;
  onAttachScreen: (screen: ScreenSession) => void;
  onDetachedScreen?: (screenId: string) => void;
}

export const ScreenView: React.FC<ScreenViewProps> = ({
  sessionId,
  active,
  attachedScreenId,
  onAttachScreen,
  onDetachedScreen,
}) => {
  const { t, trMsg } = useI18n();
  const [overview, setOverview] = useState<ScreenOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installResult, setInstallResult] = useState<ScreenInstallResult | null>(null);
  const [showInstallLog, setShowInstallLog] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [opError, setOpError] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'attached' | 'detached' | 'dead'>('all');
  const [keyword, setKeyword] = useState('');

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCmd, setNewCmd] = useState('');
  const [attachAfterCreate, setAttachAfterCreate] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Send command modal state
  const [sendModal, setSendModal] = useState<{
    open: boolean;
    target: ScreenSession | null;
    command: string;
    sending: boolean;
    error: string;
  }>({ open: false, target: null, command: '', sending: false, error: '' });

  const autoInstallAttemptedRef = useRef(false);

  const runInstall = useCallback(async () => {
    setInstalling(true);
    try {
      const res = await ScreenAPI.install(sessionId);
      setInstallResult(res);
      if (res.installed) {
        const refreshed = await ScreenAPI.getOverview(sessionId);
        setOverview(refreshed);
      }
    } catch (e) {
      setInstallResult({
        installed: false,
        alreadyPresent: false,
        version: '',
        packageManager: '',
        output: '',
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setInstalling(false);
    }
  }, [sessionId]);

  const loadOverview = useCallback(
    async (allowAutoInstall = false) => {
      setLoading(true);
      try {
        const data = await ScreenAPI.getOverview(sessionId);
        setOverview(data);
        if (
          !data.installed &&
          !data.error &&
          allowAutoInstall &&
          !autoInstallAttemptedRef.current
        ) {
          autoInstallAttemptedRef.current = true;
          setLoading(false);
          await runInstall();
          return;
        }
      } catch (e) {
        setOverview({
          installed: false,
          version: '',
          total: 0,
          attachedCount: 0,
          detachedCount: 0,
          deadCount: 0,
          sessions: [],
          error: e instanceof Error ? e.message : String(e),
        });
      } finally {
        setLoading(false);
      }
    },
    [sessionId, runInstall]
  );

  useEffect(() => {
    autoInstallAttemptedRef.current = false;
    setInstallResult(null);
    setOpError('');
  }, [sessionId]);

  useEffect(() => {
    if (active) {
      loadOverview(true);
    }
  }, [active, loadOverview]);

  useEffect(() => {
    if (!createOpen && !sendModal.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createOpen && !creating) setCreateOpen(false);
        if (sendModal.open && !sendModal.sending) {
          setSendModal({ open: false, target: null, command: '', sending: false, error: '' });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, creating, sendModal.open, sendModal.sending]);

  const filteredSessions = useMemo(() => {
    const list = overview?.sessions || [];
    const q = keyword.trim().toLowerCase();
    return list.filter((s) => {
      if (stateFilter !== 'all' && s.state !== stateFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.pid.toLowerCase().includes(q) ||
        s.fullId.toLowerCase().includes(q)
      );
    });
  }, [overview, stateFilter, keyword]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const created = await ScreenAPI.createSession(sessionId, newName.trim(), newCmd.trim());
      setCreateOpen(false);
      setNewName('');
      setNewCmd('');
      if (attachAfterCreate && created.fullId) {
        onAttachScreen(created);
      } else {
        await loadOverview(false);
      }
    } catch (err) {
      setCreateError(trMsg(err instanceof Error ? err.message : String(err)));
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (s: ScreenSession) => {
    const confirmText =
      s.state === 'dead'
        ? t.screen.confirmWipeOne(s.name, s.fullId)
        : t.screen.confirmKillOne(s.name, s.fullId);
    if (!window.confirm(confirmText)) return;
    setBusyId(s.fullId);
    setOpError('');
    try {
      await ScreenAPI.deleteSession(sessionId, s.fullId);
      if (attachedScreenId === s.fullId) {
        onDetachedScreen?.(s.fullId);
      }
      await loadOverview(false);
    } catch (err) {
      setOpError(t.screen.errDeleteFailed(trMsg(err instanceof Error ? err.message : String(err))));
    } finally {
      setBusyId(null);
    }
  };

  const handleDetach = async (s: ScreenSession) => {
    setBusyId(s.fullId);
    setOpError('');
    try {
      await ScreenAPI.detachSession(sessionId, s.fullId);
      if (attachedScreenId === s.fullId) {
        onDetachedScreen?.(s.fullId);
      }
      await loadOverview(false);
    } catch (err) {
      setOpError(t.screen.errDetachFailed(trMsg(err instanceof Error ? err.message : String(err))));
    } finally {
      setBusyId(null);
    }
  };

  const handleWipeDead = async () => {
    setLoading(true);
    setOpError('');
    try {
      await ScreenAPI.wipeDead(sessionId);
      await loadOverview(false);
    } catch (err) {
      setOpError(t.screen.errWipeFailed(trMsg(err instanceof Error ? err.message : String(err))));
    } finally {
      setLoading(false);
    }
  };

  const handleSendCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendModal.target || !sendModal.command.trim()) return;
    setSendModal((prev) => ({ ...prev, sending: true, error: '' }));
    try {
      await ScreenAPI.sendCommand(sessionId, sendModal.target.fullId, sendModal.command.trim());
      setSendModal({ open: false, target: null, command: '', sending: false, error: '' });
    } catch (err) {
      setSendModal((prev) => ({
        ...prev,
        sending: false,
        error: trMsg(err instanceof Error ? err.message : String(err)),
      }));
    }
  };

  const stateBadge = (s: ScreenSession) => {
    if (s.state === 'attached') {
      return {
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        label: s.isMulti ? t.screen.badgeAttachedMulti : t.screen.badgeAttached,
      };
    }
    if (s.state === 'detached') {
      return {
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        label: t.screen.badgeDetached,
      };
    }
    if (s.state === 'dead') {
      return {
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        label: t.screen.badgeDead,
      };
    }
    return {
      cls: 'bg-slate-700/50 text-slate-300 border-slate-600/50',
      label: s.rawStatus || t.common.unknown,
    };
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-950 p-5 text-xs">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Layers className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">{t.screen.title}</h2>
          {overview?.installed && overview.version && (
            <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] text-sky-300">
              {overview.version}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {overview?.installed && (overview.deadCount || 0) > 0 && (
            <button
              onClick={handleWipeDead}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.screen.wipeDeadBtn(overview.deadCount)}
            </button>
          )}
          {overview?.installed && (
            <button
              onClick={() => {
                setCreateError('');
                setCreateOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500"
            >
              <Plus className="h-3.5 w-3.5" />
              {t.screen.newWindowBtn}
            </button>
          )}
          <button
            onClick={() => loadOverview(false)}
            disabled={loading || installing}
            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.screen.refreshBtn}
          </button>
        </div>
      </div>

      {opError && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-rose-200">
          <span>{opError}</span>
          <button onClick={() => setOpError('')} className="text-rose-400 hover:text-rose-200">
            {t.common.close}
          </button>
        </div>
      )}

      {/* Auto-install progress banner */}
      {installing && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sky-200">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
          <div>
            <div className="font-medium">{t.screen.autoInstallingTitle}</div>
            <div className="mt-0.5 text-[11px] text-sky-300/80">{t.screen.autoInstallingDesc}</div>
          </div>
        </div>
      )}

      {/* Install result banner */}
      {!installing &&
        installResult &&
        installResult.installed &&
        !installResult.alreadyPresent && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-emerald-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                {t.screen.installedBanner(
                  installResult.packageManager,
                  installResult.version
                )}
              </span>
            </div>
            <button
              onClick={() => setInstallResult(null)}
              className="rounded p-1 text-emerald-300/70 hover:bg-emerald-500/20 hover:text-emerald-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

      {/* Install failure or not installed banner */}
      {!installing && overview && !overview.installed && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-200">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold text-amber-100">{t.screen.notInstalledTitle}</div>
                <div className="mt-1 text-[11px] text-amber-200/90">
                  {trMsg(installResult?.error) ||
                    trMsg(overview.error) ||
                    t.screen.notInstalledDesc}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {installResult?.output && (
                <button
                  onClick={() => setShowInstallLog((v) => !v)}
                  className="rounded-md border border-amber-500/40 bg-slate-900/60 px-2.5 py-1.5 text-[11px] text-amber-200 hover:bg-slate-800"
                >
                  {showInstallLog ? t.screen.hideInstallLog : t.screen.showInstallLog}
                </button>
              )}
              <button
                onClick={runInstall}
                className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 font-medium text-slate-950 hover:bg-amber-400"
              >
                <Download className="h-3.5 w-3.5" />
                {installResult ? t.screen.retryInstallBtn : t.screen.autoInstallBtn}
              </button>
            </div>
          </div>
          {showInstallLog && installResult?.output && (
            <pre className="mt-3 max-h-48 overflow-auto rounded-lg border border-slate-800 bg-[#090e1a] p-3 font-mono text-[11px] text-slate-300">
              {installResult.output}
            </pre>
          )}
        </div>
      )}

      {/* General error banner */}
      {overview?.installed && overview.error && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">
          {trMsg(overview.error)}
        </div>
      )}

      {/* KPI cards */}
      {overview?.installed && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">{t.screen.kpiTotal}</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-100">{overview.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <div className="flex items-center gap-1.5 text-emerald-300/90">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {t.screen.kpiAttached}
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-400">
              {overview.attachedCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">{t.screen.kpiDetached}</div>
            <div className="mt-1 font-mono text-xl font-bold text-sky-400">
              {overview.detachedCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">{t.screen.kpiDead}</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-300">
              {overview.deadCount}
            </div>
          </div>
        </div>
      )}

      {/* Filters & Search */}
      {overview?.installed && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1 text-[11px]">
            {(
              [
                { id: 'all', label: t.screen.filterAll(overview.total) },
                { id: 'attached', label: t.screen.filterAttached(overview.attachedCount) },
                { id: 'detached', label: t.screen.filterDetached(overview.detachedCount) },
                { id: 'dead', label: t.screen.filterDead(overview.deadCount) },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                onClick={() => setStateFilter(s.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  stateFilter === s.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t.screen.searchPlaceholder}
              className="w-full rounded-md border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-2.5 text-slate-200 outline-none focus:border-sky-500"
            />
          </div>
        </div>
      )}

      {/* Main Screen Sessions Table */}
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-900/50">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-slate-900 text-[11px] text-slate-400">
            <tr className="border-b border-slate-800">
              <th className="px-4 py-2.5 font-medium">{t.screen.colNameId}</th>
              <th className="px-3 py-2.5 font-medium">{t.screen.colState}</th>
              <th className="px-3 py-2.5 font-medium">{t.screen.colWindows}</th>
              <th className="px-3 py-2.5 font-medium">{t.screen.colCreated}</th>
              <th className="px-4 py-2.5 text-right font-medium">{t.screen.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filteredSessions.map((s) => {
              const isBusy = busyId === s.fullId;
              const isCurrentTerminal = attachedScreenId === s.fullId;
              const badge = stateBadge(s);
              return (
                <tr
                  key={s.fullId}
                  className={`transition ${
                    s.isActive
                      ? 'bg-emerald-500/[0.06] hover:bg-emerald-500/[0.11]'
                      : 'hover:bg-slate-800/40'
                  }`}
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      {s.isActive ? (
                        <span
                          className="relative flex h-2.5 w-2.5 shrink-0"
                          title={t.screen.activeDotTitle}
                        >
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
                        </span>
                      ) : (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-slate-600" />
                      )}
                      <span className="font-medium text-slate-100">{s.name}</span>
                      {isCurrentTerminal && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40">
                          {t.screen.currentTerminalBadge}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 pl-4 font-mono text-[11px] text-slate-500">
                      {s.pid ? `PID: ${s.pid} · ` : ''}
                      {s.fullId}
                    </div>
                  </td>

                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </td>

                  <td className="px-3 py-2.5">
                    {s.windows && s.windows.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {s.windows.map((w) => (
                          <span
                            key={`${s.fullId}-w-${w.index}`}
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                              w.active
                                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                            title={w.active ? t.screen.subWinActive : t.screen.subWinBg}
                          >
                            {w.index}:{w.title}
                            {w.active ? ' *' : ''}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                  </td>

                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-400">
                    {s.createdAt || '-'}
                  </td>

                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {s.state !== 'dead' && (
                        <button
                          disabled={isBusy}
                          onClick={() => onAttachScreen(s)}
                          title={
                            isCurrentTerminal
                              ? t.screen.viewTerminalTitle
                              : t.screen.attachWindowTitle
                          }
                          className="flex items-center gap-1 rounded bg-sky-600/20 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-600/35 disabled:opacity-40"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {isCurrentTerminal
                            ? t.screen.viewTerminalBtn
                            : t.screen.attachWindowBtn}
                        </button>
                      )}
                      {s.state === 'attached' && (
                        <button
                          disabled={isBusy}
                          onClick={() => handleDetach(s)}
                          title={t.screen.detachTitle}
                          className="rounded p-1.5 text-amber-400 hover:bg-amber-500/20 disabled:opacity-40"
                        >
                          <Unlink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {s.state !== 'dead' && (
                        <button
                          disabled={isBusy}
                          onClick={() =>
                            setSendModal({
                              open: true,
                              target: s,
                              command: '',
                              sending: false,
                              error: '',
                            })
                          }
                          title={t.screen.sendCmdTitle}
                          className="rounded p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        disabled={isBusy}
                        onClick={() => handleDelete(s)}
                        title={
                          s.state === 'dead'
                            ? t.screen.wipeDeadTitle
                            : t.screen.deleteWindowTitle
                        }
                        className="rounded p-1.5 text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {!loading && !installing && overview?.installed && filteredSessions.length === 0 && (
              <tr>
                <td colSpan={5} className="py-16 text-center text-slate-500">
                  <div>{t.screen.emptySessions}</div>
                  {overview.total === 0 && (
                    <button
                      onClick={() => {
                        setCreateError('');
                        setCreateOpen(true);
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-sky-600/20 px-3 py-1.5 text-sky-300 hover:bg-sky-600/30"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t.screen.createFirstBtn}
                    </button>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create Screen Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-sky-400" />
                <span className="text-sm font-semibold text-slate-100">
                  {t.screen.createModalTitle}
                </span>
              </div>
              <button
                onClick={() => setCreateOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5 p-4">
              <div>
                <label className="mb-1 block text-[11px] text-slate-300">
                  {t.screen.createNameLabel}{' '}
                  <span className="text-slate-500">{t.screen.createNameHint}</span>
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.screen.createNamePlaceholder}
                  autoFocus
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-300">
                  {t.screen.createCmdLabel}{' '}
                  <span className="text-slate-500">{t.screen.createCmdHint}</span>
                </label>
                <input
                  type="text"
                  value={newCmd}
                  onChange={(e) => setNewCmd(e.target.value)}
                  placeholder={t.screen.createCmdPlaceholder}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={attachAfterCreate}
                  onChange={(e) => setAttachAfterCreate(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 accent-sky-500"
                />
                <span>{t.screen.attachAfterCreate}</span>
              </label>

              {createError && (
                <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-300 hover:bg-slate-700"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t.screen.createSubmitBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Command Modal */}
      {sendModal.open && sendModal.target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-sky-400" />
                <span className="text-sm font-semibold text-slate-100">
                  {t.screen.sendModalTitle(sendModal.target.name)}
                </span>
              </div>
              <button
                onClick={() =>
                  setSendModal({
                    open: false,
                    target: null,
                    command: '',
                    sending: false,
                    error: '',
                  })
                }
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSendCommand} className="space-y-3 p-4">
              <div>
                <label className="mb-1 block text-[11px] text-slate-300">
                  {t.screen.sendCmdLabel}
                </label>
                <input
                  type="text"
                  value={sendModal.command}
                  onChange={(e) =>
                    setSendModal((prev) => ({ ...prev, command: e.target.value }))
                  }
                  placeholder={t.screen.sendCmdPlaceholder}
                  autoFocus
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
              {sendModal.error && (
                <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                  {sendModal.error}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setSendModal({
                      open: false,
                      target: null,
                      command: '',
                      sending: false,
                      error: '',
                    })
                  }
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-300 hover:bg-slate-700"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={sendModal.sending || !sendModal.command.trim()}
                  className="flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {sendModal.sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t.screen.sendSubmitBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
