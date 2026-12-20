import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  LayoutGrid,
  Radio,
  Send,
  Terminal,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { SessionInfo, SplitLayoutMode } from '../types';

export interface BroadcastTargetItem {
  session: SessionInfo;
  displayLabel: string;
}

interface MultiExecBarProps {
  open: boolean;
  sshTargets: BroadcastTargetItem[];
  selectedIds: string[];
  liveSync: boolean;
  splitMode: SplitLayoutMode;
  activeHost?: string;
  onToggleTarget: (sessionId: string) => void;
  onSelectAll: () => void;
  onSelectSameHost: () => void;
  onClearSelection: () => void;
  onToggleLiveSync: (next: boolean) => void;
  onChangeSplitMode: (mode: SplitLayoutMode) => void;
  onBroadcastCommand: (rawData: string) => Promise<void>;
  onClose: () => void;
}

export const MultiExecBar: React.FC<MultiExecBarProps> = ({
  open,
  sshTargets,
  selectedIds,
  liveSync,
  splitMode,
  activeHost,
  onToggleTarget,
  onSelectAll,
  onSelectSameHost,
  onClearSelection,
  onToggleLiveSync,
  onChangeSplitMode,
  onBroadcastCommand,
  onClose,
}) => {
  const { t } = useI18n();
  const [cmdText, setCmdText] = useState('');
  const [multiline, setMultiline] = useState(false);
  const [appendEnter, setAppendEnter] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const activeTargets = sshTargets.filter((item) => item.session.status !== 'closed');
  const selectedCount = selectedIds.filter((id) =>
    activeTargets.some((item) => item.session.sessionId === id)
  ).length;

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!cmdText || selectedCount === 0) return;

    const trimmedHistoryItem = cmdText.trim();
    if (trimmedHistoryItem) {
      setHistory((prev) => {
        const dedup = prev.filter((item) => item !== trimmedHistoryItem);
        return [trimmedHistoryItem, ...dedup].slice(0, 30);
      });
    }
    setHistoryIdx(-1);

    const normalized = cmdText.replace(/\r\n/g, '\n');
    const payload = appendEnter
      ? normalized.endsWith('\n')
        ? normalized
        : `${normalized}\n`
      : normalized;

    setSending(true);
    try {
      await onBroadcastCommand(payload);
      setCmdText('');
    } finally {
      setSending(false);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setCmdText(history[nextIdx]);
    } else if (e.key === 'ArrowDown' && history.length > 0) {
      e.preventDefault();
      const nextIdx = historyIdx - 1;
      if (nextIdx < 0) {
        setHistoryIdx(-1);
        setCmdText('');
      } else {
        setHistoryIdx(nextIdx);
        setCmdText(history[nextIdx]);
      }
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="shrink-0 border-b border-amber-500/30 bg-gradient-to-r from-slate-900 via-slate-900/95 to-amber-950/20 px-4 py-2.5 text-xs">
      {/* Row 1: Mode toggles, Target terminal checkboxes & Split layout switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-amber-300">
            <Radio
              className={`h-3.5 w-3.5 ${
                liveSync ? 'animate-pulse text-emerald-400' : 'text-amber-400'
              }`}
            />
            <span>{t.multiExec.title}</span>
          </div>

          {/* Live Keystroke Sync Toggle */}
          <button
            type="button"
            onClick={() => onToggleLiveSync(!liveSync)}
            title={t.multiExec.liveSyncTitle}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              liveSync
                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 shadow-sm shadow-emerald-950/50'
                : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-amber-500/50 hover:text-amber-200'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                liveSync ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            {liveSync ? t.multiExec.liveSyncOn : t.multiExec.liveSyncOff}
          </button>

          {/* Quick target selection helpers */}
          <div className="flex items-center gap-1 text-[11px]">
            <button
              type="button"
              onClick={onSelectAll}
              className="rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-slate-300 hover:border-sky-500/50 hover:text-sky-300"
            >
              {t.multiExec.selectAll(activeTargets.length)}
            </button>
            {activeHost && (
              <button
                type="button"
                onClick={onSelectSameHost}
                className="rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-slate-300 hover:border-sky-500/50 hover:text-sky-300"
              >
                {t.multiExec.selectSameHost(activeHost)}
              </button>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              className="rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-slate-400 hover:text-slate-200"
            >
              {t.multiExec.clearSelection}
            </button>
          </div>
        </div>

        {/* Right side: Multi-terminal tiled grid switcher + Close */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-950/70 p-0.5 text-[11px]">
            <span className="flex items-center gap-1 px-1.5 text-slate-400">
              <LayoutGrid className="h-3 w-3 text-sky-400" />
              {t.multiExec.viewLabel}
            </span>
            {(
              [
                { id: 'single', label: t.multiExec.viewSingle },
                { id: 'grid-2', label: t.multiExec.viewGrid2 },
                { id: 'grid-3', label: t.multiExec.viewGrid3 },
              ] as { id: SplitLayoutMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeSplitMode(m.id)}
                className={`rounded px-2 py-0.5 font-medium transition ${
                  splitMode === m.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            title={t.multiExec.collapseTitle}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Target SSH session pills */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-slate-400">
          {t.multiExec.targetsLabel(selectedCount, activeTargets.length)}
        </span>
        {sshTargets.length === 0 ? (
          <span className="text-[11px] text-slate-500">{t.multiExec.noTargets}</span>
        ) : (
          sshTargets.map(({ session, displayLabel }) => {
            const isClosed = session.status === 'closed';
            const checked = !isClosed && selectedIds.includes(session.sessionId);
            return (
              <button
                key={session.sessionId}
                type="button"
                disabled={isClosed}
                onClick={() => onToggleTarget(session.sessionId)}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition ${
                  checked
                    ? 'border-amber-500/60 bg-amber-500/15 font-medium text-amber-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                    checked
                      ? 'border-amber-400 bg-amber-500 text-slate-950'
                      : 'border-slate-600 bg-transparent'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <Terminal className="h-3 w-3 text-sky-400" />
                <span>{displayLabel}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  ({session.username}@{session.host})
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Row 3: Command Broadcast Input Composer */}
      <form onSubmit={handleSend} className="mt-2 flex items-start gap-2">
        <div className="relative flex-1">
          {multiline ? (
            <textarea
              rows={3}
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={t.multiExec.multilinePlaceholder(selectedCount)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-500"
            />
          ) : (
            <input
              type="text"
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={t.multiExec.singlelinePlaceholder(selectedCount)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-500"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => setMultiline((v) => !v)}
          title={
            multiline
              ? t.multiExec.modeSwitchToSingleTitle
              : t.multiExec.modeSwitchToMultiTitle
          }
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700"
        >
          {multiline ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          {multiline ? t.multiExec.modeSingle : t.multiExec.modeMulti}
        </button>

        <label
          title={t.multiExec.autoEnterTitle}
          className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-300"
        >
          <input
            type="checkbox"
            checked={appendEnter}
            onChange={(e) => setAppendEnter(e.target.checked)}
            className="h-3.5 w-3.5 accent-amber-500"
          />
          {t.multiExec.autoEnter}
        </label>

        <button
          type="submit"
          disabled={sending || selectedCount === 0 || !cmdText}
          className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-1.5 font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          {t.multiExec.sendBtn(selectedCount)}
        </button>

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={() => onBroadcastCommand('\x03')}
          title={t.multiExec.ctrlCTitle}
          className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
        >
          Ctrl+C
        </button>

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={() => onBroadcastCommand('clear\n')}
          title={t.multiExec.clearTitle}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
        >
          <Eraser className="h-3 w-3" />
          {t.multiExec.clearBtn}
        </button>
      </form>
    </div>
  );
};
