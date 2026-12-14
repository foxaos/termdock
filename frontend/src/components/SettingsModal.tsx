import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderCog,
  FolderSearch,
  RotateCcw,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { AppAPI, ConnectionAPI } from '../api/wailsBridge';
import type { AppSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onConnectionsChanged: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  onConnectionsChanged,
}) => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dirInput, setDirInput] = useState('');
  const [migrate, setMigrate] = useState(true);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    ConnectionAPI.getSettings()
      .then((s) => {
        setSettings(s);
        setDirInput(s.dataDir);
      })
      .catch((e) => setNotice({ type: 'err', text: String(e) }));
  }, [open]);

  if (!open) return null;

  const handlePickDir = async () => {
    try {
      const picked = await AppAPI.pickDirectory('选择数据与缓存保存目录');
      if (picked) {
        setDirInput(picked);
      }
    } catch (e) {
      setNotice({ type: 'err', text: String(e) });
    }
  };

  const handleSaveDir = async () => {
    if (!dirInput.trim()) {
      setNotice({ type: 'err', text: '目录路径不能为空' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const updated = await ConnectionAPI.setDataDir(dirInput.trim(), migrate);
      setSettings(updated);
      setDirInput(updated.dataDir);
      await onConnectionsChanged();
      setNotice({
        type: 'ok',
        text: `数据与缓存目录已切换至：${updated.dataDir}`,
      });
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const handleResetDir = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const updated = await ConnectionAPI.resetDataDir(migrate);
      setSettings(updated);
      setDirInput(updated.dataDir);
      await onConnectionsChanged();
      setNotice({
        type: 'ok',
        text: `已恢复默认数据目录：${updated.dataDir}`,
      });
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const savePath = await AppAPI.pickExportJSONPath(`termdock-connections-${today}.json`);
      if (!savePath) return;
      const count = await ConnectionAPI.exportConnections(savePath);
      setNotice({
        type: 'ok',
        text: `已成功导出 ${count} 条连接配置到：${savePath}`,
      });
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const filePath = await AppAPI.pickImportJSONFile();
      if (!filePath) return;
      if (
        importMode === 'replace' &&
        !window.confirm('覆盖导入会清空当前所有连接配置，确定继续吗？')
      ) {
        return;
      }
      const res = await ConnectionAPI.importConnections(filePath, importMode);
      await onConnectionsChanged();
      setNotice({
        type: 'ok',
        text: `导入完成：新增 ${res.imported} 条、更新 ${res.updated} 条、跳过 ${res.skipped} 条（当前共 ${res.total} 条）`,
      });
    } catch (e) {
      setNotice({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">数据缓存目录与连接导入/导出</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-xs">
          {notice && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 ${
                notice.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {notice.type === 'ok' && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
              <span className="break-all">{notice.text}</span>
            </div>
          )}

          {/* Section 1: Data & Cache Directory */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="mb-2.5 flex items-center gap-2 font-semibold text-slate-200">
              <FolderCog className="h-4 w-4 text-sky-400" />
              数据与缓存保存目录
            </div>
            <p className="mb-3 text-[11px] leading-relaxed text-slate-400">
              所有连接配置（<code className="text-slate-300">connections.json</code>）与运行缓存（
              <code className="text-slate-300">cache\</code>）均保存在下方目录中。可指定到 D 盘或网盘同步目录。
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                placeholder="例如：D:\TermDockData"
                className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-100 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handlePickDir}
                className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-3 text-slate-200 hover:bg-slate-700"
              >
                <FolderSearch className="h-3.5 w-3.5" />
                选择目录
              </button>
            </div>

            {settings && (
              <div className="mt-2 space-y-0.5 font-mono text-[10.5px] text-slate-500">
                <div className="truncate" title={settings.connectionsFile}>
                  当前配置：{settings.connectionsFile}
                </div>
                <div className="truncate" title={settings.cacheDir}>
                  缓存路径：{settings.cacheDir}
                </div>
              </div>
            )}

            <label className="mt-3 flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={migrate}
                onChange={(e) => setMigrate(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-500"
              />
              切换目录时自动将当前连接配置迁移到新目录（取消勾选则直接读取新目录已有配置）
            </label>

            <div className="mt-3.5 flex items-center justify-between">
              <button
                type="button"
                disabled={busy}
                onClick={handleResetDir}
                className="flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认目录
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveDir}
                className="rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
              >
                应用目录设置
              </button>
            </div>
          </div>

          {/* Section 2: Import & Export Connections */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="mb-2.5 font-semibold text-slate-200">连接列表导入与导出 (JSON)</div>
            <p className="mb-3 text-[11px] text-slate-400">
              导出文件为标准跨设备 JSON 格式（含连接参数，便于迁移到其他电脑，请妥善保管）。
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">导入模式：</span>
                <div className="flex rounded-md border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`rounded px-2.5 py-1 transition ${
                      importMode === 'merge'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    合并导入
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`rounded px-2.5 py-1 transition ${
                      importMode === 'replace'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    覆盖导入
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleImport}
                  className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  导入 JSON
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExport}
                  className="flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 JSON
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
