import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Power,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import {
  DesktopAPI,
  onDesktopClipboard,
  onDesktopClosed,
  onDesktopFrame,
} from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import type {
  DesktopFrameEvent,
  DesktopSessionInfo,
  DesktopSetupResult,
  RemoteDesktopProbe,
  SessionInfo,
} from '../types';
import { KEYSYM, isModifierKeyEvent, keyboardEventToKeysym } from '../utils/keysym';

interface DesktopViewProps {
  mode: 'standalone' | 'ssh-subtab';
  active: boolean;
  initialSession?: DesktopSessionInfo | null;
  connectionId?: string;
  sshSession?: SessionInfo;
  onSessionUpdated?: (next: DesktopSessionInfo | null) => void;
  onNotify?: (text: string, type?: 'ok' | 'err') => void;
}

function browserButtonsToRFBMask(buttons: number): number {
  let mask = 0;
  if (buttons & 1) mask |= 1; // Left button -> RFB bit 0
  if (buttons & 4) mask |= 2; // Middle button -> RFB bit 1
  if (buttons & 2) mask |= 4; // Right button -> RFB bit 2
  return mask;
}

export const DesktopView: React.FC<DesktopViewProps> = ({
  mode,
  active,
  initialSession,
  connectionId,
  sshSession,
  onSessionUpdated,
  onNotify,
}) => {
  const { t, trMsg } = useI18n();
  const [desktopSession, setDesktopSession] = useState<DesktopSessionInfo | null>(
    initialSession || null
  );
  const [closedReason, setClosedReason] = useState<string>('');
  const [connecting, setConnecting] = useState(false);

  // Embedded VNC Viewer controls
  const [scaleFit, setScaleFit] = useState(true);
  const [viewOnly, setViewOnly] = useState(false);
  const [quality, setQuality] = useState<number>(75);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [fbResolution, setFbResolution] = useState<{ w: number; h: number }>({
    w: initialSession?.width || 0,
    h: initialSession?.height || 0,
  });

  // SSH Sub-tab Remote Desktop Probe & Setup state
  const [probe, setProbe] = useState<RemoteDesktopProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [customPort, setCustomPort] = useState<number>(5901);
  const [customPass, setCustomPass] = useState<string>('');
  const [showCustomPass, setShowCustomPass] = useState<boolean>(false);
  const [customProto, setCustomProto] = useState<'vnc' | 'rdp'>('vnc');
  const [rdpResolution, setRdpResolution] = useState<string>('1600x900');
  const [rdpFullscreen, setRdpFullscreen] = useState<boolean>(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupResult, setSetupResult] = useState<DesktopSetupResult | null>(null);
  const [showSetupLog, setShowSetupLog] = useState(false);
  const [startGeometry, setStartGeometry] = useState('1600x900');

  const viewerWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameQueueRef = useRef<DesktopFrameEvent[]>([]);
  const drainingRef = useRef(false);
  const lastMoveSentRef = useRef<number>(0);
  const pressedKeysRef = useRef<Map<string, number>>(new Map());
  const onSessionUpdatedRef = useRef(onSessionUpdated);

  useEffect(() => {
    onSessionUpdatedRef.current = onSessionUpdated;
  }, [onSessionUpdated]);

  useEffect(() => {
    if (initialSession !== undefined) {
      setDesktopSession(initialSession || null);
      if (initialSession && initialSession.width > 0 && initialSession.height > 0) {
        setFbResolution({ w: initialSession.width, h: initialSession.height });
      }
    }
  }, [initialSession]);

  const drainFrameQueue = useCallback(() => {
    if (drainingRef.current) return;
    drainingRef.current = true;

    const step = () => {
      const next = frameQueueRef.current.shift();
      if (!next) {
        drainingRef.current = false;
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) {
        drainingRef.current = false;
        frameQueueRef.current = [];
        return;
      }

      if (
        next.fullWidth > 0 &&
        next.fullHeight > 0 &&
        (canvas.width !== next.fullWidth || canvas.height !== next.fullHeight)
      ) {
        canvas.width = next.fullWidth;
        canvas.height = next.fullHeight;
        setFbResolution({ w: next.fullWidth, h: next.fullHeight });
      }

      const img = new Image();
      img.onload = () => {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, next.x, next.y, next.width, next.height);
        }
        step();
      };
      img.onerror = () => {
        step();
      };
      img.src = `data:image/${next.format || 'jpeg'};base64,${next.data}`;
    };

    step();
  }, []);

  // Subscribe to VNC frames, remote clipboard, and session close events
  useEffect(() => {
    const activeId = desktopSession?.desktopId;
    if (!activeId) return;

    frameQueueRef.current = [];

    const offFrame = onDesktopFrame((frame) => {
      if (frame.desktopId !== activeId) return;
      if (frameQueueRef.current.length > 24) {
        frameQueueRef.current = frameQueueRef.current.slice(-12);
      }
      frameQueueRef.current.push(frame);
      drainFrameQueue();
    });

    const offClip = onDesktopClipboard((payload) => {
      if (payload.desktopId !== activeId) return;
      setClipboardText(payload.text);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(payload.text).catch(() => {});
      }
    });

    const offClosed = onDesktopClosed((payload) => {
      if (payload.desktopId !== activeId) return;
      setClosedReason(trMsg(payload.reason) || t.desktop.sessionEndedDefault);
      setDesktopSession((prev) => {
        if (!prev || prev.desktopId !== activeId) return prev;
        const updated: DesktopSessionInfo = { ...prev, status: 'closed' };
        onSessionUpdatedRef.current?.(updated);
        return updated;
      });
    });

    if (desktopSession?.protocol === 'vnc' && desktopSession.status === 'connected') {
      DesktopAPI.refreshFrame(activeId).catch(() => {});
    }

    return () => {
      offFrame();
      offClip();
      offClosed();
    };
  }, [
    desktopSession?.desktopId,
    desktopSession?.protocol,
    desktopSession?.status,
    drainFrameQueue,
    t.desktop.sessionEndedDefault,
    trMsg,
  ]);

  // Refresh frame when returning to a visible VNC tab
  useEffect(() => {
    if (
      active &&
      desktopSession &&
      desktopSession.protocol === 'vnc' &&
      desktopSession.status === 'connected'
    ) {
      DesktopAPI.refreshFrame(desktopSession.desktopId).catch(() => {});
    }
  }, [active, desktopSession]);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Release any held remote keys on blur
  const releaseAllPressedKeys = useCallback(() => {
    const activeId = desktopSession?.desktopId;
    if (!activeId || pressedKeysRef.current.size === 0) return;
    for (const ks of pressedKeysRef.current.values()) {
      DesktopAPI.sendKey(activeId, ks, false).catch(() => {});
    }
    pressedKeysRef.current.clear();
  }, [desktopSession?.desktopId]);

  // Probe SSH host for remote desktop capabilities when in ssh-subtab mode
  const loadSSHProbe = useCallback(async () => {
    if (mode !== 'ssh-subtab' || !sshSession) return;
    setProbing(true);
    try {
      const data = await DesktopAPI.probeSSHDesktop(sshSession.sessionId);
      setProbe(data);
      if (data.vncDisplays && data.vncDisplays.length > 0) {
        setCustomProto('vnc');
        setCustomPort(data.vncDisplays[0].port);
      } else if (data.xrdpRunning || data.osFamily === 'windows') {
        setCustomProto('rdp');
        setCustomPort(data.rdpPort || 3389);
      }
    } catch (e) {
      setProbe({
        osFamily: 'unknown',
        osPrettyName: '',
        desktopEnv: '',
        xrdpInstalled: false,
        xrdpRunning: false,
        rdpPort: 3389,
        vncInstalled: false,
        vncServerBin: '',
        vncDisplays: [],
        recommendedMode: 'setup',
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setProbing(false);
    }
  }, [mode, sshSession]);

  useEffect(() => {
    if (active && mode === 'ssh-subtab' && !desktopSession) {
      loadSSHProbe();
    }
  }, [active, mode, desktopSession, loadSSHProbe]);

  // Reconnect standalone saved RDP/VNC connection
  const handleReconnectSaved = async () => {
    const cid = connectionId || desktopSession?.connectionId;
    if (!cid) return;
    setConnecting(true);
    setClosedReason('');
    try {
      if (desktopSession && desktopSession.status !== 'closed') {
        await DesktopAPI.disconnect(desktopSession.desktopId).catch(() => {});
      }
      const next = await DesktopAPI.connectSaved(cid);
      setDesktopSession(next);
      onSessionUpdated?.(next);
    } catch (e) {
      const msg = trMsg(e instanceof Error ? e.message : String(e));
      onNotify?.(msg, 'err');
    } finally {
      setConnecting(false);
    }
  };

  // Connect over SSH tunnel (from SSH sub-tab)
  const handleConnectOverSSH = async (proto: 'vnc' | 'rdp', port: number) => {
    if (!sshSession) return;
    setConnecting(true);
    setClosedReason('');
    try {
      const [wStr, hStr] = rdpResolution.split('x');
      const next = await DesktopAPI.connectCustom({
        sshSessionId: sshSession.sessionId,
        connectionId: sshSession.connectionId,
        protocol: proto,
        desktopOs: probe?.osFamily === 'windows' ? 'windows' : 'ubuntu',
        host: '127.0.0.1',
        port,
        username: sshSession.username,
        password: customPass.trim(),
        width: Number(wStr) || 1600,
        height: Number(hStr) || 900,
        fullscreen: rdpFullscreen,
        quality,
        viewOnly: false,
        redirectAudio: true,
        redirectDrives: false,
        adminSession: false,
        title: `${sshSession.name} (${proto.toUpperCase()}:${port})`,
      });
      setDesktopSession(next);
      onSessionUpdated?.(next);
    } catch (e) {
      onNotify?.(trMsg(e instanceof Error ? e.message : String(e)), 'err');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectDesktop = async () => {
    if (!desktopSession) return;
    releaseAllPressedKeys();
    try {
      await DesktopAPI.disconnect(desktopSession.desktopId);
    } catch {
      // Ignore already disconnected
    }
    setClosedReason(t.desktop.manualDisconnected);
    if (mode === 'ssh-subtab') {
      setDesktopSession(null);
      onSessionUpdated?.(null);
      loadSSHProbe();
    } else {
      const closedInfo: DesktopSessionInfo = { ...desktopSession, status: 'closed' };
      setDesktopSession(closedInfo);
      onSessionUpdated?.(closedInfo);
    }
  };

  const handleStartRemoteVNC = async () => {
    if (!sshSession) return;
    setSetupBusy(true);
    setSetupResult(null);
    try {
      const res = await DesktopAPI.startRemoteVNC(
        sshSession.sessionId,
        1,
        startGeometry,
        customPass.trim()
      );
      setSetupResult(res);
      if (res.success) {
        onNotify?.(t.desktop.toastStartedVnc(res.display, res.port), 'ok');
        await loadSSHProbe();
      } else if (res.error) {
        onNotify?.(trMsg(res.error), 'err');
      }
    } catch (e) {
      onNotify?.(trMsg(e instanceof Error ? e.message : String(e)), 'err');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleStopRemoteVNC = async (display: string) => {
    if (!sshSession) return;
    setSetupBusy(true);
    try {
      await DesktopAPI.stopRemoteVNC(sshSession.sessionId, display);
      onNotify?.(t.desktop.toastStoppedVnc(display), 'ok');
      await loadSSHProbe();
    } catch (e) {
      onNotify?.(trMsg(e instanceof Error ? e.message : String(e)), 'err');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleAutoSetupUbuntuDesktop = async (targetMode: 'vnc' | 'xrdp') => {
    if (!sshSession) return;
    setSetupBusy(true);
    setSetupResult(null);
    try {
      const res = await DesktopAPI.setupRemoteDesktop(
        sshSession.sessionId,
        targetMode,
        customPass.trim()
      );
      setSetupResult(res);
      if (res.success) {
        onNotify?.(
          targetMode === 'vnc'
            ? t.desktop.toastDeployedVnc(res.port)
            : t.desktop.toastDeployedXrdp,
          'ok'
        );
        await loadSSHProbe();
      } else if (res.error) {
        onNotify?.(trMsg(res.error), 'err');
      }
    } catch (e) {
      onNotify?.(trMsg(e instanceof Error ? e.message : String(e)), 'err');
    } finally {
      setSetupBusy(false);
    }
  };

  const toRemoteCoords = (
    e: React.MouseEvent<HTMLCanvasElement>
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = Math.max(
      0,
      Math.min(canvas.width - 1, Math.floor((e.clientX - rect.left) * scaleX))
    );
    const y = Math.max(
      0,
      Math.min(canvas.height - 1, Math.floor((e.clientY - rect.top) * scaleY))
    );
    return { x, y };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    const now = performance.now();
    if (now - lastMoveSentRef.current < 25) return;
    const pt = toRemoteCoords(e);
    if (!pt) return;
    lastMoveSentRef.current = now;
    DesktopAPI.sendPointer(
      desktopSession.desktopId,
      browserButtonsToRFBMask(e.buttons),
      pt.x,
      pt.y
    ).catch(() => {});
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    viewerWrapRef.current?.focus();
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    e.preventDefault();
    const pt = toRemoteCoords(e);
    if (!pt) return;
    DesktopAPI.sendPointer(
      desktopSession.desktopId,
      browserButtonsToRFBMask(e.buttons),
      pt.x,
      pt.y
    ).catch(() => {});
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    e.preventDefault();
    const pt = toRemoteCoords(e);
    if (!pt) return;
    DesktopAPI.sendPointer(
      desktopSession.desktopId,
      browserButtonsToRFBMask(e.buttons),
      pt.x,
      pt.y
    ).catch(() => {});
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    const pt = toRemoteCoords(e);
    if (!pt) return;
    const wheelBit = e.deltaY < 0 ? 8 : 16;
    const baseMask = browserButtonsToRFBMask(e.buttons);
    const id = desktopSession.desktopId;
    DesktopAPI.sendPointer(id, baseMask | wheelBit, pt.x, pt.y).catch(() => {});
    DesktopAPI.sendPointer(id, baseMask, pt.x, pt.y).catch(() => {});
  };

  const handleViewerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && isModifierKeyEvent(e)) return;
    const ks = keyboardEventToKeysym(e);
    if (ks === null) return;
    pressedKeysRef.current.set(e.code || e.key, ks);
    DesktopAPI.sendKey(desktopSession.desktopId, ks, true).catch(() => {});
  };

  const handleViewerKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    e.preventDefault();
    e.stopPropagation();
    const keyId = e.code || e.key;
    const ks = pressedKeysRef.current.get(keyId) ?? keyboardEventToKeysym(e);
    pressedKeysRef.current.delete(keyId);
    if (ks === null) return;
    DesktopAPI.sendKey(desktopSession.desktopId, ks, false).catch(() => {});
  };

  const sendKeyCombo = async (keysyms: number[]) => {
    if (viewOnly || !desktopSession || desktopSession.status !== 'connected') return;
    const id = desktopSession.desktopId;
    for (const ks of keysyms) {
      await DesktopAPI.sendKey(id, ks, true).catch(() => {});
    }
    for (let i = keysyms.length - 1; i >= 0; i--) {
      await DesktopAPI.sendKey(id, keysyms[i], false).catch(() => {});
    }
    viewerWrapRef.current?.focus();
  };

  const handleQualityChange = (nextQ: number) => {
    setQuality(nextQ);
    if (
      desktopSession &&
      desktopSession.protocol === 'vnc' &&
      desktopSession.status === 'connected'
    ) {
      DesktopAPI.setQuality(desktopSession.desktopId, nextQ).catch(() => {});
      DesktopAPI.refreshFrame(desktopSession.desktopId).catch(() => {});
    }
  };

  const handleSendClipboard = async () => {
    if (!desktopSession || !clipboardText) return;
    try {
      await DesktopAPI.sendClipboard(desktopSession.desktopId, clipboardText);
      onNotify?.(t.desktop.clipboardSyncedToast, 'ok');
      setClipboardOpen(false);
    } catch (e) {
      onNotify?.(trMsg(e instanceof Error ? e.message : String(e)), 'err');
    }
  };

  const toggleFullscreen = () => {
    const el = viewerWrapRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  // ==================== RENDER 1: ACTIVE EMBEDDED VNC CANVAS VIEW ====================
  if (desktopSession && desktopSession.protocol === 'vnc') {
    const isConnected = desktopSession.status === 'connected';
    return (
      <div
        ref={viewerWrapRef}
        tabIndex={0}
        onKeyDown={handleViewerKeyDown}
        onKeyUp={handleViewerKeyUp}
        onBlur={releaseAllPressedKeys}
        className="flex h-full flex-col bg-[#070b14] outline-none"
      >
        {/* Embedded VNC Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
              <Monitor className="h-3.5 w-3.5 text-indigo-400" />
              {desktopSession.desktopName || desktopSession.name}
            </span>
            {fbResolution.w > 0 && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-300">
                {fbResolution.w}×{fbResolution.h}
              </span>
            )}
            {desktopSession.tunneled && (
              <span className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] text-emerald-300">
                <Shield className="h-3 w-3" />
                {t.desktop.sshTunnelEncrypted}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Shortcut Combo Keys */}
            <div className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-950/70 px-1.5 py-0.5 text-[11px]">
              <Keyboard className="h-3 w-3 text-slate-400" />
              <button
                type="button"
                disabled={!isConnected || viewOnly}
                onClick={() => sendKeyCombo([KEYSYM.Control_L, KEYSYM.Alt_L, KEYSYM.Delete])}
                className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-40"
              >
                Ctrl+Alt+Del
              </button>
              <button
                type="button"
                disabled={!isConnected || viewOnly}
                onClick={() => sendKeyCombo([KEYSYM.Super_L])}
                className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-40"
              >
                Win/Super
              </button>
              <button
                type="button"
                disabled={!isConnected || viewOnly}
                onClick={() => sendKeyCombo([KEYSYM.Alt_L, KEYSYM.Tab])}
                className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-40"
              >
                Alt+Tab
              </button>
            </div>

            {/* Quality selector */}
            <select
              value={quality}
              onChange={(e) => handleQualityChange(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 outline-none"
            >
              <option value={50}>{t.desktop.qualityFast}</option>
              <option value={75}>{t.desktop.qualityBalanced}</option>
              <option value={90}>{t.desktop.qualityHigh}</option>
            </select>

            <button
              type="button"
              onClick={() => setScaleFit((v) => !v)}
              className={`rounded border px-2 py-1 text-[11px] transition ${
                scaleFit
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              {scaleFit ? t.desktop.scaleFit : t.desktop.scaleOriginal}
            </button>

            <button
              type="button"
              onClick={() => setViewOnly((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition ${
                viewOnly
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              <Lock className="h-3 w-3" />
              {viewOnly ? t.desktop.viewOnlyOn : t.desktop.viewOnlyOff}
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onClick={() => setClipboardOpen((v) => !v)}
              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            >
              <Clipboard className="h-3 w-3" />
              {t.desktop.clipboardBtn}
            </button>

            <button
              type="button"
              disabled={!isConnected}
              onClick={() => DesktopAPI.refreshFrame(desktopSession.desktopId).catch(() => {})}
              title={t.desktop.refreshFrameTitle}
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={
                isFullscreen ? t.desktop.exitFullscreenTitle : t.desktop.enterFullscreenTitle
              }
              className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>

            {isConnected ? (
              <button
                type="button"
                onClick={handleDisconnectDesktop}
                className="flex items-center gap-1 rounded bg-rose-600/90 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-500"
              >
                <Power className="h-3 w-3" />
                {t.desktop.disconnectBtn}
              </button>
            ) : (
              <button
                type="button"
                disabled={connecting}
                onClick={
                  mode === 'standalone'
                    ? handleReconnectSaved
                    : () => {
                        setDesktopSession(null);
                        onSessionUpdated?.(null);
                      }
                }
                className="flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-sky-500"
              >
                <RefreshCw className={`h-3 w-3 ${connecting ? 'animate-spin' : ''}`} />
                {mode === 'standalone' ? t.desktop.reconnectBtn : t.desktop.backToConsoleBtn}
              </button>
            )}
          </div>
        </div>

        {/* Clipboard popover bar */}
        {clipboardOpen && (
          <div className="flex items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 text-xs">
            <span className="text-[11px] text-slate-400">{t.desktop.clipboardLabel}</span>
            <input
              type="text"
              value={clipboardText}
              onChange={(e) => setClipboardText(e.target.value)}
              placeholder={t.desktop.clipboardPlaceholder}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-100 outline-none focus:border-sky-500"
            />
            <button
              type="button"
              onClick={handleSendClipboard}
              className="flex items-center gap-1 rounded bg-sky-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-sky-500"
            >
              <Send className="h-3 w-3" />
              {t.desktop.sendToRemoteBtn}
            </button>
            <button
              type="button"
              onClick={() => setClipboardOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Interactive Remote Desktop Canvas */}
        <div
          onClick={() => viewerWrapRef.current?.focus()}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#050810] p-2"
        >
          <canvas
            ref={canvasRef}
            onContextMenu={(e) => e.preventDefault()}
            onMouseMove={handleCanvasMouseMove}
            onMouseDown={handleCanvasMouseDown}
            onMouseUp={handleCanvasMouseUp}
            onWheel={handleCanvasWheel}
            style={
              scaleFit
                ? { maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto' }
                : undefined
            }
            className={`rounded border border-slate-800/80 bg-black shadow-2xl ${
              viewOnly ? 'cursor-default' : 'cursor-crosshair'
            }`}
          />

          {!isConnected && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-sm">
              <Monitor className="mb-3 h-10 w-10 text-slate-500" />
              <div className="text-sm font-semibold text-slate-200">
                {closedReason || t.desktop.disconnectedDefault}
              </div>
              <div className="mt-4 flex items-center gap-2">
                {mode === 'standalone' ? (
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleReconnectSaved}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${connecting ? 'animate-spin' : ''}`} />
                    {t.desktop.reconnectDesktopBtn}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopSession(null);
                      onSessionUpdated?.(null);
                    }}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
                  >
                    {t.desktop.backToManagerBtn}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== RENDER 2: ACTIVE NATIVE RDP SESSION CONSOLE ====================
  if (desktopSession && desktopSession.protocol === 'rdp') {
    const isRunning =
      desktopSession.status === 'launched' || desktopSession.status === 'connected';
    return (
      <div className="flex h-full flex-col items-center justify-center bg-slate-950 p-6 text-xs">
        <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/15 ring-1 ring-indigo-500/40">
                <Monitor className="h-6 w-6 text-indigo-400" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{desktopSession.name}</h3>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {desktopSession.username ? `${desktopSession.username}@` : ''}
                  {desktopSession.host}:{desktopSession.port} (RDP)
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                isRunning
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              {isRunning ? t.desktop.rdpRunningBadge : t.desktop.rdpEndedBadge}
            </span>
          </div>

          <div className="mt-5 space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-[11px] text-slate-300">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t.desktop.rdpEngineLabel}</span>
              <span className="font-medium text-slate-200">{t.desktop.rdpEngineVal}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t.desktop.rdpOsLabel}</span>
              <span className="uppercase text-sky-300">
                {desktopSession.desktopOs === 'ubuntu'
                  ? 'Ubuntu / Linux (xrdp / GNOME RDP)'
                  : 'Windows Remote Desktop'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t.desktop.rdpTransportLabel}</span>
              {desktopSession.tunneled ? (
                <span className="flex items-center gap-1 font-mono text-emerald-300">
                  <Shield className="h-3 w-3" />
                  {t.desktop.rdpTunnelDesc(
                    desktopSession.localAddr || '127.0.0.1',
                    desktopSession.port
                  )}
                </span>
              ) : (
                <span className="font-mono text-slate-300">
                  {t.desktop.rdpDirectDesc(desktopSession.host, desktopSession.port)}
                </span>
              )}
            </div>
            {!isRunning && closedReason && (
              <div className="pt-1 text-amber-300">{closedReason}</div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-end gap-2.5">
            {mode === 'ssh-subtab' && (
              <button
                type="button"
                onClick={handleDisconnectDesktop}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-slate-200 hover:bg-slate-700"
              >
                {t.desktop.backToProbeBtn}
              </button>
            )}
            {isRunning ? (
              <button
                type="button"
                onClick={handleDisconnectDesktop}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-500"
              >
                <Power className="h-3.5 w-3.5" />
                {t.desktop.closeRdpBtn}
              </button>
            ) : (
              mode === 'standalone' && (
                <button
                  type="button"
                  disabled={connecting}
                  onClick={handleReconnectSaved}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {connecting ? t.desktop.launchingBtn : t.desktop.relaunchRdpBtn}
                </button>
              )
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== RENDER 3: SSH SUB-TAB REMOTE DESKTOP PROBE & LAUNCHER ====================
  return (
    <div className="flex h-full flex-col overflow-auto bg-slate-950 p-5 text-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Monitor className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">{t.desktop.probeHeader}</h2>
          {probe?.osPrettyName && (
            <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[11px] text-indigo-300">
              {probe.osPrettyName}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={loadSSHProbe}
          disabled={probing || setupBusy}
          className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
          {t.desktop.reprobeBtn}
        </button>
      </div>

      {probe?.error && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">
          {trMsg(probe.error)}
        </div>
      )}

      {/* Status Overview Cards */}
      {probe && (
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-slate-400">{t.desktop.cardOsTitle}</div>
            <div className="mt-1.5 text-sm font-semibold text-slate-100">
              {probe.osPrettyName || t.desktop.unknownOs}
            </div>
            <div className="mt-1 text-[11px] text-sky-400">
              {probe.desktopEnv
                ? t.desktop.installedDe(probe.desktopEnv)
                : t.desktop.noDeDetected}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-slate-400">{t.desktop.cardVncTitle}</div>
            <div className="mt-1.5 text-sm font-semibold text-slate-100">
              {probe.vncDisplays.length > 0 ? (
                <span className="text-emerald-400">
                  {t.desktop.vncRunningInstances(probe.vncDisplays.length)}
                </span>
              ) : probe.vncInstalled ? (
                <span className="text-amber-300">
                  {t.desktop.vncInstalledNotRunning(probe.vncServerBin)}
                </span>
              ) : (
                <span className="text-slate-400">{t.desktop.vncNotInstalled}</span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">{t.desktop.cardVncHint}</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <div className="text-slate-400">{t.desktop.cardRdpTitle}</div>
            <div className="mt-1.5 text-sm font-semibold text-slate-100">
              {probe.xrdpRunning ? (
                <span className="text-emerald-400">{t.desktop.rdpListening}</span>
              ) : probe.xrdpInstalled ? (
                <span className="text-amber-300">{t.desktop.rdpInstalledNotListening}</span>
              ) : (
                <span className="text-slate-400">{t.desktop.rdpNotInstalled}</span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">{t.desktop.cardRdpHint}</div>
          </div>
        </div>
      )}

      {/* Active VNC Displays Table (One-Click Connect inside TermDock) */}
      {probe && probe.vncDisplays.length > 0 && (
        <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              {t.desktop.runningVncTitle}
            </div>
          </div>
          <div className="space-y-2">
            {probe.vncDisplays.map((item) => (
              <div
                key={`${item.display}-${item.port}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/90 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-3">
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-xs font-bold text-indigo-300">
                    {t.desktop.displayPortBadge(item.display, item.port)}
                  </span>
                  <span className="text-slate-300">{item.process}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {t.desktop.listenLabel(item.listen, item.pid)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <input
                      type={showCustomPass ? 'text' : 'password'}
                      value={customPass}
                      onChange={(e) => setCustomPass(e.target.value)}
                      placeholder={t.desktop.vncPassPlaceholder}
                      className="w-52 rounded border border-slate-700 bg-slate-950 py-1 pl-2.5 pr-7 text-[11px] text-slate-100 outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCustomPass((v) => !v)}
                      className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-200"
                    >
                      {showCustomPass ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => handleConnectOverSSH('vnc', item.port)}
                    className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t.desktop.enterEmbeddedBtn}
                  </button>
                  {probe.osFamily === 'linux' && (
                    <button
                      type="button"
                      disabled={setupBusy}
                      onClick={() => handleStopRemoteVNC(item.display)}
                      title={t.desktop.stopVncTitle}
                      className="rounded p-1.5 text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Tunnel Connect Form (VNC or RDP over active SSH session) */}
      <div className="mb-5 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="mb-3 font-semibold text-slate-200">{t.desktop.quickTunnelTitle}</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              {t.desktop.protoLabel}
            </label>
            <select
              value={customProto}
              onChange={(e) => {
                const nextP = e.target.value as 'vnc' | 'rdp';
                setCustomProto(nextP);
                setCustomPort(nextP === 'rdp' ? 3389 : 5901);
              }}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none focus:border-sky-500"
            >
              <option value="vnc">{t.desktop.protoOptVnc}</option>
              <option value="rdp">{t.desktop.protoOptRdp}</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              {t.desktop.portLabel}
            </label>
            <input
              type="number"
              min={1}
              max={65535}
              value={customPort}
              onChange={(e) => setCustomPort(Number(e.target.value) || 5901)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              {t.desktop.passLabel} <span className="text-slate-500">{t.desktop.passHint}</span>
            </label>
            <div className="relative">
              <input
                type={showCustomPass ? 'text' : 'password'}
                value={customPass}
                onChange={(e) => setCustomPass(e.target.value)}
                placeholder={t.desktop.passOptPlaceholder}
                className="w-full rounded-md border border-slate-700 bg-slate-950 py-1.5 pl-2.5 pr-7 text-slate-100 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setShowCustomPass((v) => !v)}
                className="absolute right-2 top-2 text-slate-400 hover:text-slate-200"
              >
                {showCustomPass ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              {t.desktop.rdpWindowResLabel}
            </label>
            <select
              value={rdpResolution}
              onChange={(e) => setRdpResolution(e.target.value)}
              disabled={customProto !== 'rdp'}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none disabled:opacity-40"
            >
              <option value="1920x1080">1920 × 1080 (FHD)</option>
              <option value="1600x900">{t.desktop.resRecommended}</option>
              <option value="1366x768">1366 × 768</option>
              <option value="2560x1440">2560 × 1440 (2K)</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            {customProto === 'rdp' && (
              <label className="flex cursor-pointer items-center gap-1.5 pb-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={rdpFullscreen}
                  onChange={(e) => setRdpFullscreen(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                {t.desktop.fullscreenShort}
              </label>
            )}
            <button
              type="button"
              disabled={connecting}
              onClick={() => handleConnectOverSSH(customProto, customPort)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {connecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {customProto === 'vnc' ? t.desktop.connectVncBtn : t.desktop.launchRdpBtn}
            </button>
          </div>
        </div>
      </div>

      {/* Ubuntu / Linux One-Click VNC Starter & Desktop Environment Auto-Installer */}
      {probe?.osFamily === 'linux' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="font-semibold text-slate-200">{t.desktop.ubuntuManageTitle}</div>
          </div>
          <p className="mb-3.5 text-[11px] leading-relaxed text-slate-400">
            {t.desktop.ubuntuManageDesc1}
            <code className="text-slate-300">XFCE4 + TigerVNC</code>
            {t.desktop.ubuntuManageDesc2}
            <code className="text-slate-300">XFCE4 + XRDP</code>
            {t.desktop.ubuntuManageDesc3}
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={startGeometry}
              onChange={(e) => setStartGeometry(e.target.value)}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200 outline-none"
            >
              <option value="1600x900">{t.desktop.desktopResOption('1600×900')}</option>
              <option value="1920x1080">{t.desktop.desktopResOption('1920×1080')}</option>
              <option value="1366x768">{t.desktop.desktopResOption('1366×768')}</option>
            </select>

            {probe.vncInstalled && (
              <button
                type="button"
                disabled={setupBusy}
                onClick={handleStartRemoteVNC}
                className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {setupBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {t.desktop.startVncBtn}
              </button>
            )}

            <button
              type="button"
              disabled={setupBusy}
              onClick={() => handleAutoSetupUbuntuDesktop('vnc')}
              className="flex items-center gap-1.5 rounded-md border border-indigo-500/50 bg-indigo-500/15 px-3.5 py-1.5 font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
            >
              {setupBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {t.desktop.deployVncBtn}
            </button>

            <button
              type="button"
              disabled={setupBusy}
              onClick={() => handleAutoSetupUbuntuDesktop('xrdp')}
              className="flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-3.5 py-1.5 font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
            >
              {setupBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {t.desktop.deployXrdpBtn}
            </button>

            {setupResult?.output && (
              <button
                type="button"
                onClick={() => setShowSetupLog((v) => !v)}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                {showSetupLog ? t.desktop.hideDeployLog : t.desktop.showDeployLog}
              </button>
            )}
          </div>

          {setupBusy && (
            <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-sky-200">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
              <span>{t.desktop.deployingBanner}</span>
            </div>
          )}

          {setupResult?.error && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{trMsg(setupResult.error)}</span>
            </div>
          )}

          {showSetupLog && setupResult?.output && (
            <pre className="mt-3 max-h-48 overflow-auto rounded-lg border border-slate-800 bg-[#090e1a] p-3 font-mono text-[11px] text-slate-300">
              {setupResult.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
