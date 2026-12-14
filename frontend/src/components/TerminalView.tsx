import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Eraser, Layers, Unlink, Zap } from 'lucide-react';
import { SSHAPI, onSSHClosed, onSSHOutput } from '../api/wailsBridge';
import { decodeBase64ToUint8Array } from '../utils/format';

interface TerminalViewProps {
  sessionId: string;
  visible: boolean;
  activeScreenName?: string | null;
  onOpenScreenManager?: () => void;
  onDetachActiveScreen?: () => void;
}

const QUICK_COMMANDS = [
  { label: '系统负载', cmd: 'uptime && free -h\n' },
  { label: '磁盘空间', cmd: 'df -h\n' },
  { label: 'Docker 状态', cmd: 'docker ps -a\n' },
  { label: '监听端口', cmd: 'ss -tulpn || netstat -tulpn\n' },
  { label: '清屏', cmd: 'clear\n' },
];

export const TerminalView: React.FC<TerminalViewProps> = ({
  sessionId,
  visible,
  activeScreenName,
  onOpenScreenManager,
  onDetachActiveScreen,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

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
          SSHAPI.resize(sessionId, term.cols, term.rows).catch(() => {});
        }
      } catch {
        // Ignore resize error when container is hidden
      }
    };
    syncSize();

    const dataDisposable = term.onData((data) => {
      SSHAPI.writeInput(sessionId, data).catch((err) => {
        term.writeln(`\r\n\x1b[31m[写入失败: ${String(err)}]\x1b[0m`);
      });
    });

    const offOutput = onSSHOutput((payload) => {
      if (payload.sessionId !== sessionId) return;
      term.write(decodeBase64ToUint8Array(payload.data));
    });

    const offClosed = onSSHClosed((payload) => {
      if (payload.sessionId !== sessionId) return;
      term.writeln(`\r\n\x1b[33m[SSH 会话已结束: ${payload.reason}]\x1b[0m`);
    });

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      offOutput();
      offClosed();
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId]);

  useEffect(() => {
    if (visible && fitRef.current && termRef.current) {
      setTimeout(() => {
        fitRef.current?.fit();
        termRef.current?.focus();
        if (termRef.current) {
          SSHAPI.resize(sessionId, termRef.current.cols, termRef.current.rows).catch(() => {});
        }
      }, 30);
    }
  }, [visible, sessionId]);

  const sendQuickCmd = (cmd: string) => {
    SSHAPI.writeInput(sessionId, cmd).catch(() => {});
    termRef.current?.focus();
  };

  const handleDetachKey = () => {
    // Send Ctrl+A followed by 'd' to detach from current GNU screen session
    SSHAPI.writeInput(sessionId, '\x01d').catch(() => {});
    onDetachActiveScreen?.();
    termRef.current?.focus();
  };

  return (
    <div className="flex h-full flex-col bg-[#090e1a]">
      {/* Quick commands toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/70 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <Zap className="h-3.5 w-3.5 text-amber-400" />
            快捷命令:
          </span>
          {QUICK_COMMANDS.map((item) => (
            <button
              key={item.label}
              onClick={() => sendQuickCmd(item.cmd)}
              className="rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-300"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {activeScreenName && (
            <>
              <button
                onClick={onOpenScreenManager}
                title="点击打开 Screen 窗口管理"
                className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Screen: {activeScreenName}
              </button>
              <button
                onClick={handleDetachKey}
                title="发送 Ctrl+A D 分离当前 Screen 会话（保持后台运行）"
                className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/20"
              >
                <Unlink className="h-3 w-3" />
                分离
              </button>
            </>
          )}
          {!activeScreenName && onOpenScreenManager && (
            <button
              onClick={onOpenScreenManager}
              className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:text-sky-300"
            >
              <Layers className="h-3 w-3 text-sky-400" />
              Screen 管理
            </button>
          )}
          <button
            onClick={() => termRef.current?.clear()}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <Eraser className="h-3.5 w-3.5" />
            清空屏幕
          </button>
        </div>
      </div>

      {/* Xterm mount */}
      <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden" />
    </div>
  );
};
