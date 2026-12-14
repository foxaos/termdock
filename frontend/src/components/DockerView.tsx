import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  FileText,
  Layers,
  Play,
  RefreshCw,
  RotateCw,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { DockerAPI } from '../api/wailsBridge';
import type { DockerContainer, DockerOverview } from '../types';

interface DockerViewProps {
  sessionId: string;
  active: boolean;
}

export const DockerView: React.FC<DockerViewProps> = ({ sessionId, active }) => {
  const [overview, setOverview] = useState<DockerOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'containers' | 'images'>('containers');
  const [stateFilter, setStateFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [keyword, setKeyword] = useState('');
  const [logModal, setLogModal] = useState<{
    open: boolean;
    container: DockerContainer | null;
    content: string;
    loading: boolean;
  }>({ open: false, container: null, content: '', loading: false });

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await DockerAPI.getOverview(sessionId);
      setOverview(data);
    } catch (e) {
      setOverview({
        installed: false,
        running: false,
        version: '',
        containersTotal: 0,
        containersRunning: 0,
        containersPaused: 0,
        containersStopped: 0,
        imagesCount: 0,
        containers: [],
        images: [],
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (active) {
      loadOverview();
    }
  }, [active, loadOverview]);

  const filteredContainers = useMemo(() => {
    const list = overview?.containers || [];
    const q = keyword.trim().toLowerCase();
    return list.filter((c) => {
      if (stateFilter === 'running' && c.state !== 'running') return false;
      if (stateFilter === 'stopped' && c.state === 'running') return false;
      if (!q) return true;
      return (
        c.names.toLowerCase().includes(q) ||
        c.image.toLowerCase().includes(q) ||
        c.shortId.toLowerCase().includes(q)
      );
    });
  }, [overview, stateFilter, keyword]);

  const filteredImages = useMemo(() => {
    const list = overview?.images || [];
    const q = keyword.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (img) =>
        img.repository.toLowerCase().includes(q) ||
        img.tag.toLowerCase().includes(q) ||
        img.id.toLowerCase().includes(q)
    );
  }, [overview, keyword]);

  const handleAction = async (
    c: DockerContainer,
    action: 'start' | 'stop' | 'restart' | 'remove'
  ) => {
    if (action === 'remove') {
      const ok = window.confirm(`确定要强制删除容器 "${c.names}" 吗？`);
      if (!ok) return;
    }
    setBusyId(c.id);
    try {
      await DockerAPI.containerAction(sessionId, c.shortId, action);
      await loadOverview();
    } catch (e) {
      window.alert(`操作失败: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  };

  const openLogs = async (c: DockerContainer) => {
    setLogModal({ open: true, container: c, content: '', loading: true });
    try {
      const logs = await DockerAPI.getContainerLogs(sessionId, c.shortId, 300);
      setLogModal({
        open: true,
        container: c,
        content: logs || '(暂无日志输出)',
        loading: false,
      });
    } catch (e) {
      setLogModal({
        open: true,
        container: c,
        content: `获取日志失败: ${e instanceof Error ? e.message : String(e)}`,
        loading: false,
      });
    }
  };

  const stateBadge = (state: string) => {
    if (state === 'running') {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }
    if (state === 'paused') {
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    }
    return 'bg-slate-700/50 text-slate-400 border-slate-600/50';
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-950 p-5 text-xs">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Box className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">Docker 容器与镜像管理</h2>
          {overview?.running && (
            <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] text-sky-300">
              Engine v{overview.version}
            </span>
          )}
        </div>
        <button
          onClick={loadOverview}
          className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新列表
        </button>
      </div>

      {overview?.error && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-amber-200">
          {overview.error}
        </div>
      )}

      {/* KPI cards */}
      {overview && overview.running && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">容器总数</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-100">
              {overview.containersTotal}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">运行中</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-400">
              {overview.containersRunning}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">已停止 / 暂停</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-300">
              {overview.containersStopped + overview.containersPaused}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-slate-400">本地镜像</div>
            <div className="mt-1 font-mono text-xl font-bold text-sky-400">
              {overview.imagesCount}
            </div>
          </div>
        </div>
      )}

      {/* Subtabs & filters */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
          <button
            onClick={() => setSubTab('containers')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
              subTab === 'containers'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            容器列表 ({overview?.containersTotal || 0})
          </button>
          <button
            onClick={() => setSubTab('images')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
              subTab === 'images'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            镜像列表 ({overview?.imagesCount || 0})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'containers' && (
            <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'running', label: '运行中' },
                  { id: 'stopped', label: '已停止' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setStateFilter(s.id)}
                  className={`rounded px-2 py-1 ${
                    stateFilter === s.id
                      ? 'bg-slate-700 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <div className="relative w-52">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索名称 / 镜像 / ID..."
              className="w-full rounded-md border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-2.5 text-slate-200 outline-none focus:border-sky-500"
            />
          </div>
        </div>
      </div>

      {/* Main table */}
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-900/50">
        {subTab === 'containers' ? (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-slate-900 text-[11px] text-slate-400">
              <tr className="border-b border-slate-800">
                <th className="px-4 py-2.5 font-medium">容器名称 / ID</th>
                <th className="px-3 py-2.5 font-medium">镜像</th>
                <th className="px-3 py-2.5 font-medium">状态</th>
                <th className="px-3 py-2.5 font-medium">CPU / 内存</th>
                <th className="px-3 py-2.5 font-medium">端口映射</th>
                <th className="px-4 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredContainers.map((c) => {
                const isBusy = busyId === c.id;
                return (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100">{c.names}</div>
                      <div className="font-mono text-[11px] text-slate-500">{c.shortId}</div>
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2.5 font-mono text-slate-300" title={c.image}>
                      {c.image}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${stateBadge(
                          c.state
                        )}`}
                      >
                        {c.state}
                      </span>
                      <div className="mt-0.5 text-[11px] text-slate-500">{c.status}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      <div className="text-sky-300">CPU: {c.cpuPercent}</div>
                      <div className="text-emerald-300">MEM: {c.memUsage}</div>
                    </td>
                    <td
                      className="max-w-[180px] truncate px-3 py-2.5 font-mono text-[11px] text-slate-400"
                      title={c.ports}
                    >
                      {c.ports || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {c.state !== 'running' ? (
                          <button
                            disabled={isBusy}
                            onClick={() => handleAction(c, 'start')}
                            title="启动容器"
                            className="rounded p-1.5 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            disabled={isBusy}
                            onClick={() => handleAction(c, 'stop')}
                            title="停止容器"
                            className="rounded p-1.5 text-amber-400 hover:bg-amber-500/20 disabled:opacity-40"
                          >
                            <Square className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          disabled={isBusy}
                          onClick={() => handleAction(c, 'restart')}
                          title="重启容器"
                          className="rounded p-1.5 text-sky-400 hover:bg-sky-500/20 disabled:opacity-40"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => openLogs(c)}
                          title="查看日志"
                          className="rounded p-1.5 text-slate-300 hover:bg-slate-700"
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                        <button
                          disabled={isBusy}
                          onClick={() => handleAction(c, 'remove')}
                          title="删除容器"
                          className="rounded p-1.5 text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && filteredContainers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-500">
                    未找到符合条件的 Docker 容器
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-slate-900 text-[11px] text-slate-400">
              <tr className="border-b border-slate-800">
                <th className="px-4 py-2.5 font-medium">仓库名称</th>
                <th className="px-3 py-2.5 font-medium">标签 (Tag)</th>
                <th className="px-3 py-2.5 font-medium">镜像 ID</th>
                <th className="px-3 py-2.5 font-medium">大小</th>
                <th className="px-4 py-2.5 font-medium">创建时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredImages.map((img) => (
                <tr key={`${img.id}-${img.repository}-${img.tag}`} className="hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono text-slate-200">{img.repository}</td>
                  <td className="px-3 py-2.5">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                      {img.tag}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-400">{img.id}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-300">{img.size}</td>
                  <td className="px-4 py-2.5 text-slate-400">{img.createdSince}</td>
                </tr>
              ))}
              {!loading && filteredImages.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-16 text-center text-slate-500">
                    暂无本地 Docker 镜像
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Container Logs Modal */}
      {logModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm">
          <div className="flex h-[80vh] w-full max-w-4xl flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-sky-400" />
                <span className="font-semibold text-slate-100">
                  容器日志：{logModal.container?.names}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  (最近 300 行)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {logModal.container && (
                  <button
                    onClick={() => openLogs(logModal.container!)}
                    className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${logModal.loading ? 'animate-spin' : ''}`}
                    />
                    刷新
                  </button>
                )}
                <button
                  onClick={() =>
                    setLogModal({ open: false, container: null, content: '', loading: false })
                  }
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto bg-[#090e1a] p-4 font-mono text-[11.5px] leading-relaxed text-slate-200">
              {logModal.loading ? '正在拉取容器日志...' : logModal.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
