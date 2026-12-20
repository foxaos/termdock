import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import {
  ClipboardCopy,
  Copy,
  Eraser,
  Layers,
  Monitor,
  Radio,
  RotateCw,
  Unlink,
  Zap,
} from 'lucide-react';
import { SSHAPI, onSSHClosed, subscribeSSHOutput } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import { decodeBase64ToUint8Array } from '../utils/format';

interface TerminalViewProps {
  sessionId: string;
  status?: string;
  reconnecting?: boolean;
  visible: boolean;
  activeScreenName?: string | null;
  isBroadcastSynced?: boolean;
  onUserInput?: (sessionId: string, data: string) => void;
  onReconnect?: () => void;
  onDuplicateTerminal?: () => void;
  onToggleMultiExec?: () => void;
  onOpenScreenManager?: () => void;
  onOpenDesktopManager?: () => void;
  onDetachActiveScreen?: () => void;
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  sessionId,
  status = 'connected',
  reconnecting = false,
  visible,
  activeScreenName,
  isBroadcastSynced = false,
  onUserInput,
  onReconnect,
  onDuplicateTerminal,
  onToggleMultiExec,
  onOpenScreenManager,
  onOpenDesktopManager,
  onDetachActiveScreen,
}) => {
  const { t, trMsg } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionIdRef = useRef<string>(sessionId);
  const prevSessionIdRef = useRef<string>(sessionId);
  const onUserInputRef = useRef<TerminalViewProps['onUserInput']>(onUserInput);
  const i18nRef = useRef({ t, trMsg });

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    onUserInputRef.current = onUserInput;
  }, [onUserInput]);

  useEffect(() => {
    i18nRef.current = { t, trMsg };
  }, [t, trMsg]);

  // Mount xterm.js once per tab so in-place reconnects preserve full scrollback history
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
      fontSize: 13.5,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: {
        background: '#090e1a',
        foreground: '#e2e8f0',
        cursor: '#38bdf8',
        selectionBackground: '#0284c755',
        black: '#1e293b',
        red: '#f43f5e',
        green: '#22c55e',
        yellow: '#eab308',
        blue: '#3b82f6',
        magenta: '#a855f7',
        cyan: '#06b6d4',
        white: '#f1f5f9',
      },
    });

    // Support Ctrl+Shift+C (Copy) and Ctrl+Shift+V (Paste) without intercepting normal Ctrl+C
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type === 'keydown' && ev.ctrlKey && ev.shiftKey) {
        if (ev.code === 'KeyC') {
          const sel = term.getSelection();
          if (sel && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(sel).catch(() => {});
          }
          return false;
        }
        if (ev.code === 'KeyV') {
          if (navigator.clipboard?.readText) {
            navigator.clipboard
              .readText()
              .then((txt) => {
                if (!txt) return;
                const sid = sessionIdRef.current;
                if (onUserInputRef.current) {
                  onUserInputRef.current(sid, txt);
                } else {
                  SSHAPI.writeInput(sid, txt).catch(() => {});
                }
              })
              .catch(() => {});
          }
          return false;
        }
      }
      return true;
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;

    const syncSize = () => {
      try {
        fitAddon.fit();
        if (term.cols > 0 && term.rows > 0) {
          SSHAPI.resize(sessionIdRef.current, term.cols, term.rows).catch(() => {});
        }
      } catch {
        // Ignore resize error when container is hidden
      }
    };
    syncSize();

    const dataDisposable = term.onData((data) => {
      const sid = sessionIdRef.current;
      if (onUserInputRef.current) {
        onUserInputRef.current(sid, data);
        return;
      }
      SSHAPI.writeInput(sid, data).catch((err) => {
        const cur = i18nRef.current;
        term.writeln(`\r\n\x1b[31m${cur.t.terminal.writeFailed(cur.trMsg(String(err)))}\x1b[0m`);
      });
    });

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, []);

  // Subscribe to SSH output (with early pre-mount buffer flush) & close events per sessionId
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;

    if (prevSessionIdRef.current !== sessionId) {
      prevSessionIdRef.current = sessionId;
      term.writeln(`\r\n\x1b[32m${i18nRef.current.t.terminal.sessionReconnected}\x1b[0m\r\n`);
      if (term.cols > 0 && term.rows > 0) {
        SSHAPI.resize(sessionId, term.cols, term.rows).catch(() => {});
      }
    }

    const offOutput = subscribeSSHOutput(sessionId, (payload) => {
      if (payload.sessionId !== sessionId) return;
      term.write(decodeBase64ToUint8Array(payload.data));
    });

    const offClosed = onSSHClosed((payload) => {
      if (payload.sessionId !== sessionId) return;
      const cur = i18nRef.current;
      term.writeln(
        `\r\n\x1b[33m${cur.t.terminal.sessionClosed(cur.trMsg(payload.reason))}\x1b[0m`
      );
    });

    return () => {
      offOutput();
      offClosed();
    };
  }, [sessionId]);

  useEffect(() => {
    if (visible && fitRef.current && termRef.current) {
      const timer = window.setTimeout(() => {
        fitRef.current?.fit();
        if (termRef.current && termRef.current.cols > 0 && termRef.current.rows > 0) {
          SSHAPI.resize(sessionId, termRef.current.cols, termRef.current.rows).catch(() => {});
        }
      }, 30);
      return () => window.clearTimeout(timer);
    }
  }, [visible, sessionId]);

  const quickCommands = [
    { id: 'load', label: t.terminal.quickLoad, cmd: 'uptime && free -h\n' },
    { id: 'disk', label: t.terminal.quickDisk, cmd: 'df -h\n' },
    { id: 'docker', label: t.terminal.quickDocker, cmd: 'docker ps -a\n' },
    { id: 'ports', label: t.terminal.quickPorts, cmd: 'ss -tulpn || netstat -tulpn\n' },
    { id: 'clear', label: t.terminal.quickClear, cmd: 'clear\n' },
  ];

  const sendQuickCmd = (cmd: string) => {
    if (onUserInputRef.current) {
      onUserInputRef.current(sessionId, cmd);
    } else {
      SSHAPI.writeInput(sessionId, cmd).catch(() => {});
    }
    termRef.current?.focus();
  };

  const handleCopySelection = () => {
    const sel = termRef.current?.getSelection();
    if (sel && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(sel).catch(() => {});
    }
    termRef.current?.focus();
  };

  const handleDetachKey = () => {
    SSHAPI.writeInput(sessionId, '\x01d').catch(() => {});
    onDetachActiveScreen?.();
    termRef.current?.focus();
  };

  return (
    <div className="flex h-full flex-col bg-[#090e1a]">
      {/* Quick commands & MobaXterm actions toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/70 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <Zap className="h-3.5 w-3.5 text-amber-400" />
            {t.terminal.quickLabel}
          </span>
          {quickCommands.map((item) => (
            <button
              key={item.id}
              disabled={status === 'closed'}
              onClick={() => sendQuickCmd(item.cmd)}
              className="rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-300 disabled:opacity-40"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isBroadcastSynced && (
            <button
              onClick={onToggleMultiExec}
              title={t.terminal.syncingTitle}
              className="flex items-center gap-1.5 rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
            >
              <Radio className="h-3 w-3 animate-pulse text-emerald-400" />
              {t.terminal.syncingBadge}
            </button>
          )}

          <button
            onClick={handleCopySelection}
            title={t.terminal.copySelectionTitle}
            className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-300"
          >
            <ClipboardCopy className="h-3 w-3" />
            {t.terminal.copySelection}
          </button>

          {onDuplicateTerminal && (
            <button
              onClick={onDuplicateTerminal}
              title={t.terminal.duplicateTitle}
              className="flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/20"
            >
              <Copy className="h-3 w-3" />
              {t.terminal.duplicateBtn}
            </button>
          )}

          {onToggleMultiExec && !isBroadcastSynced && (
            <button
              onClick={onToggleMultiExec}
              title={t.terminal.multiExecTitle}
              className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300 transition hover:bg-amber-500/20"
            >
              <Radio className="h-3 w-3" />
              {t.terminal.multiExecBtn}
            </button>
          )}

          {onOpenDesktopManager && (
            <button
              onClick={onOpenDesktopManager}
              title={t.terminal.desktopTitle}
              className="flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-300 transition hover:bg-indigo-500/20"
            >
              <Monitor className="h-3 w-3" />
              {t.terminal.desktopBtn}
            </button>
          )}

          {activeScreenName && (
            <>
              <button
                onClick={onOpenScreenManager}
                title={t.terminal.screenTitle}
                className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Screen: {activeScreenName}
              </button>
              <button
                onClick={handleDetachKey}
                title={t.terminal.detachTitle}
                className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/20"
              >
                <Unlink className="h-3 w-3" />
                {t.terminal.detachBtn}
              </button>
            </>
          )}
          {!activeScreenName && onOpenScreenManager && (
            <button
              onClick={onOpenScreenManager}
              title={t.terminal.screenTitle}
              className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-300"
            >
              <Layers className="h-3 w-3 text-sky-400" />
              Screen
            </button>
          )}
          <button
            onClick={() => termRef.current?.clear()}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <Eraser className="h-3.5 w-3.5" />
            {t.terminal.clearBtn}
          </button>
        </div>
      </div>

      {/* Disconnected quick-reconnect banner */}
      {status === 'closed' && onReconnect && (
        <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          <span>{t.terminal.disconnectedBanner}</span>
          <button
            type="button"
            disabled={reconnecting}
            onClick={onReconnect}
            className="flex items-center gap-1.5 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            <RotateCw className={`h-3 w-3 ${reconnecting ? 'animate-spin' : ''}`} />
            {reconnecting ? t.terminal.reconnectingBtn : t.terminal.reconnectBtn}
          </button>
        </div>
      )}

      {/* Xterm mount */}
      <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden" />
    </div>
  );
};
