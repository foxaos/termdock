import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Pause,
  Play,
  RefreshCw,
  Server,
} from 'lucide-react';
import { MonitorAPI } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import type { NetInterface, ServerMetrics } from '../types';
import { formatBytes, formatSpeed, formatUptime } from '../utils/format';

interface MonitorViewProps {
  sessionId: string;
  active: boolean;
}

interface NetRateMap {
  [nicName: string]: { rxPerSec: number; txPerSec: number };
}

const Sparkline: React.FC<{ values: number[]; stroke: string; fill: string }> = ({
  values,
  stroke,
  fill,
}) => {
  const width = 280;
  const height = 64;
  const pts = values.length > 1 ? values : [0, ...values];
  const step = width / Math.max(pts.length - 1, 1);

  const coords = pts.map((v, i) => {
    const clamped = Math.max(0, Math.min(100, v));
    const x = i * step;
    const y = height - (clamped / 100) * (height - 8) - 4;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-16 w-full overflow-visible">
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
};

export const MonitorView: React.FC<MonitorViewProps> = ({ sessionId, active }) => {
  const { lang, t, trMsg } = useI18n();
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [netRates, setNetRates] = useState<NetRateMap>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [intervalSec, setIntervalSec] = useState(3);

  const inFlightRef = useRef(false);
  const prevNetSnapshotRef = useRef<{ ts: number; map: Map<string, NetInterface> } | null>(null);

  useEffect(() => {
    setMetrics(null);
    setCpuHistory([]);
    setMemHistory([]);
    setNetRates({});
    prevNetSnapshotRef.current = null;
  }, [sessionId]);

  const fetchMetrics = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError('');
    try {
      const data = await MonitorAPI.getServerMetrics(sessionId);
      setMetrics(data);
      setCpuHistory((prev) => [...prev.slice(-29), data.cpuUsagePercent]);
      setMemHistory((prev) => [...prev.slice(-29), data.memUsagePercent]);

      // Compute real-time RX/TX throughput per network interface
      const nextMap = new Map<string, NetInterface>();
      for (const nic of data.network || []) {
        nextMap.set(nic.name, nic);
      }
      const prevSnap = prevNetSnapshotRef.current;
      if (prevSnap && data.timestamp > prevSnap.ts) {
        const dtSec = (data.timestamp - prevSnap.ts) / 1000;
        if (dtSec > 0.2) {
          const computed: NetRateMap = {};
          for (const nic of data.network || []) {
            const old = prevSnap.map.get(nic.name);
            if (old && nic.rxBytes >= old.rxBytes && nic.txBytes >= old.txBytes) {
              computed[nic.name] = {
                rxPerSec: (nic.rxBytes - old.rxBytes) / dtSec,
                txPerSec: (nic.txBytes - old.txBytes) / dtSec,
              };
            }
          }
          setNetRates(computed);
        }
      }
      prevNetSnapshotRef.current = { ts: data.timestamp, map: nextMap };
    } catch (e) {
      setError(trMsg(e instanceof Error ? e.message : String(e)));
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [sessionId, trMsg]);

  useEffect(() => {
    if (!active) return;
    fetchMetrics();
  }, [active, fetchMetrics]);

  useEffect(() => {
    if (!active || !autoRefresh) return;
    const timer = window.setInterval(() => {
      fetchMetrics();
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [active, autoRefresh, intervalSec, fetchMetrics]);

  const usageBarColor = (pct: number) => {
    if (pct >= 85) return 'bg-rose-500';
    if (pct >= 65) return 'bg-amber-500';
    return 'bg-sky-500';
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-slate-950 p-5 text-xs">
      {/* Header controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">{t.monitor.title}</h2>
          {metrics && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
              {t.monitor.uptimeBadge(
                metrics.hostname || 'Linux Host',
                formatUptime(metrics.uptimeSeconds, lang)
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={intervalSec}
            onChange={(e) => setIntervalSec(Number(e.target.value))}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 outline-none"
          >
            {[2, 3, 5, 10].map((sec) => (
              <option key={sec} value={sec}>
                {t.monitor.everyNSeconds(sec)}
              </option>
            ))}
          </select>
          <button
            onClick={() => setAutoRefresh((v) => !v)}
            className={`flex items-center gap-1 rounded-md border px-2.5 py-1 transition ${
              autoRefresh
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {autoRefresh ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {autoRefresh ? t.monitor.autoRefreshing : t.monitor.paused}
          </button>
          <button
            onClick={fetchMetrics}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.monitor.refreshNow}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-rose-300">
          {error}
        </div>
      )}

      {!metrics ? (
        <div className="flex flex-1 items-center justify-center text-slate-500">
          {loading ? t.monitor.collecting : t.monitor.clickToFetch}
        </div>
      ) : (
        <div className="space-y-4">
          {/* System info summary strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <Server className="h-3.5 w-3.5 text-sky-400" />
                {t.monitor.osTitle}
              </div>
              <div className="mt-1.5 truncate font-medium text-slate-100" title={metrics.os}>
                {metrics.os || 'Linux'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                Kernel {metrics.kernel} ({metrics.arch})
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="text-slate-400">{t.monitor.loadAvgTitle}</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-slate-100">
                {metrics.loadAvg1.toFixed(2)}{' '}
                <span className="text-slate-500">/</span> {metrics.loadAvg5.toFixed(2)}{' '}
                <span className="text-slate-500">/</span> {metrics.loadAvg15.toFixed(2)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {t.monitor.logicalCores(metrics.cpuCores)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="text-slate-400">{t.monitor.swapTitle}</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-slate-100">
                {formatBytes(metrics.swapUsedBytes)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  / {formatBytes(metrics.swapTotalBytes)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-violet-500"
                  style={{
                    width: `${
                      metrics.swapTotalBytes > 0
                        ? Math.min(100, (metrics.swapUsedBytes / metrics.swapTotalBytes) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="text-slate-400">{t.monitor.memCacheTitle}</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-slate-100">
                {formatBytes(metrics.memCachedBytes)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {t.monitor.freeMem(formatBytes(metrics.memFreeBytes))}
              </div>
            </div>
          </div>

          {/* CPU & Memory Cards with live sparklines */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* CPU Card */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Cpu className="h-4 w-4 text-sky-400" />
                    <span className="font-semibold">{t.monitor.cpuUsageTitle}</span>
                  </div>
                  <p
                    className="mt-1 max-w-xs truncate text-[11px] text-slate-500"
                    title={metrics.cpuModel}
                  >
                    {metrics.cpuModel || 'Unknown CPU'} ({t.monitor.coresUnit(metrics.cpuCores)})
                  </p>
                </div>
                <div className="font-mono text-2xl font-bold text-sky-400">
                  {metrics.cpuUsagePercent.toFixed(1)}%
                </div>
              </div>
              <div className="mt-3">
                <Sparkline
                  values={cpuHistory}
                  stroke="#38bdf8"
                  fill="rgba(56, 189, 248, 0.14)"
                />
              </div>
            </div>

            {/* Memory Card */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <MemoryStick className="h-4 w-4 text-emerald-400" />
                    <span className="font-semibold">{t.monitor.memUsageTitle}</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-400">
                    {t.monitor.memUsedSummary(
                      formatBytes(metrics.memUsedBytes),
                      formatBytes(metrics.memTotalBytes)
                    )}
                  </p>
                </div>
                <div className="font-mono text-2xl font-bold text-emerald-400">
                  {metrics.memUsagePercent.toFixed(1)}%
                </div>
              </div>
              <div className="mt-3">
                <Sparkline
                  values={memHistory}
                  stroke="#34d399"
                  fill="rgba(52, 211, 153, 0.14)"
                />
              </div>
            </div>
          </div>

          {/* Disk Partitions */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center gap-2 font-semibold text-slate-200">
              <HardDrive className="h-4 w-4 text-amber-400" />
              {t.monitor.diskSectionTitle(metrics.disks?.length || 0)}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 pr-3 font-medium">{t.monitor.colMount}</th>
                    <th className="py-2 pr-3 font-medium">{t.monitor.colFs}</th>
                    <th className="py-2 pr-3 font-medium">{t.monitor.colType}</th>
                    <th className="py-2 pr-3 font-medium">{t.monitor.colUsedTotal}</th>
                    <th className="py-2 pr-3 font-medium">{t.monitor.colAvail}</th>
                    <th className="w-44 py-2 font-medium">{t.monitor.colUsage}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(metrics.disks || []).map((d) => (
                    <tr key={d.mountPoint}>
                      <td className="py-2.5 pr-3 font-mono font-medium text-slate-200">
                        {d.mountPoint}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-400">{d.filesystem}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-500">{d.type}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-300">
                        {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-emerald-400">
                        {formatBytes(d.availBytes)}
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full ${usageBarColor(d.usePercent)}`}
                              style={{ width: `${Math.min(100, d.usePercent)}%` }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono text-slate-300">
                            {d.usePercent.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Network Interfaces */}
          {metrics.network && metrics.network.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex items-center gap-2 font-semibold text-slate-200">
                <Network className="h-4 w-4 text-indigo-400" />
                {t.monitor.netSectionTitle}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {metrics.network.map((nic) => {
                  const rate = netRates[nic.name];
                  return (
                    <div
                      key={nic.name}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-medium text-slate-200">{nic.name}</span>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {t.monitor.totalTraffic}: ↓{formatBytes(nic.rxBytes)} · ↑
                          {formatBytes(nic.txBytes)}
                        </div>
                      </div>
                      <div className="text-right font-mono text-[11px]">
                        <div className="text-emerald-400">
                          ↓ {rate ? formatSpeed(rate.rxPerSec) : formatBytes(nic.rxBytes)}
                        </div>
                        <div className="text-sky-400">
                          ↑ {rate ? formatSpeed(rate.txPerSec) : formatBytes(nic.txBytes)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
