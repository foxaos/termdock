import React, { useCallback, useEffect, useState } from 'react';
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
import type { ServerMetrics } from '../types';
import { formatBytes } from '../utils/format';

interface MonitorViewProps {
  sessionId: string;
  active: boolean;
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
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [intervalSec, setIntervalSec] = useState(3);

  const fetchMetrics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await MonitorAPI.getServerMetrics(sessionId);
      setMetrics(data);
      setCpuHistory((prev) => [...prev.slice(-29), data.cpuUsagePercent]);
      setMemHistory((prev) => [...prev.slice(-29), data.memUsagePercent]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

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
          <h2 className="text-sm font-semibold text-slate-100">服务器实时资源监控</h2>
          {metrics && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
              {metrics.hostname || 'Linux Host'} · 运行时间 {metrics.uptimeHuman || '-'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={intervalSec}
            onChange={(e) => setIntervalSec(Number(e.target.value))}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 outline-none"
          >
            <option value={2}>每 2 秒刷新</option>
            <option value={3}>每 3 秒刷新</option>
            <option value={5}>每 5 秒刷新</option>
            <option value={10}>每 10 秒刷新</option>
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
            {autoRefresh ? '自动刷新中' : '已暂停'}
          </button>
          <button
            onClick={fetchMetrics}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            立即刷新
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
          {loading ? '正在采集远程服务器硬件与系统指标...' : '点击“立即刷新”获取服务器信息'}
        </div>
      ) : (
        <div className="space-y-4">
          {/* System info summary strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <Server className="h-3.5 w-3.5 text-sky-400" />
                操作系统
              </div>
              <div className="mt-1.5 truncate font-medium text-slate-100" title={metrics.os}>
                {metrics.os || 'Linux'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                Kernel {metrics.kernel} ({metrics.arch})
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="text-slate-400">平均负载 (1m / 5m / 15m)</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-slate-100">
                {metrics.loadAvg1.toFixed(2)}{' '}
                <span className="text-slate-500">/</span> {metrics.loadAvg5.toFixed(2)}{' '}
                <span className="text-slate-500">/</span> {metrics.loadAvg15.toFixed(2)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                逻辑核心数：{metrics.cpuCores} 核
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="text-slate-400">Swap 交换分区</div>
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
              <div className="text-slate-400">物理内存缓存</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-slate-100">
                {formatBytes(metrics.memCachedBytes)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                空闲内存：{formatBytes(metrics.memFreeBytes)}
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
                    <span className="font-semibold">CPU 使用率</span>
                  </div>
                  <p className="mt-1 max-w-xs truncate text-[11px] text-slate-500" title={metrics.cpuModel}>
                    {metrics.cpuModel || 'Unknown CPU'} ({metrics.cpuCores} Cores)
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
                    <span className="font-semibold">内存使用率</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-400">
                    已用 {formatBytes(metrics.memUsedBytes)} / 总计 {formatBytes(metrics.memTotalBytes)}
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
              磁盘分区与容量使用 ({metrics.disks?.length || 0})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 pr-3 font-medium">挂载点</th>
                    <th className="py-2 pr-3 font-medium">文件系统</th>
                    <th className="py-2 pr-3 font-medium">类型</th>
                    <th className="py-2 pr-3 font-medium">已用 / 总容量</th>
                    <th className="py-2 pr-3 font-medium">可用空间</th>
                    <th className="w-44 py-2 font-medium">使用率</th>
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
                网卡累计流量统计
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {metrics.network.map((nic) => (
                  <div
                    key={nic.name}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                  >
                    <span className="font-mono font-medium text-slate-200">{nic.name}</span>
                    <div className="text-right font-mono text-[11px]">
                      <div className="text-emerald-400">↓ RX {formatBytes(nic.rxBytes)}</div>
                      <div className="text-sky-400">↑ TX {formatBytes(nic.txBytes)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
