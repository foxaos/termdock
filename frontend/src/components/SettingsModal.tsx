import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderCog,
  FolderSearch,
  Languages,
  RotateCcw,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { AppAPI, ConnectionAPI } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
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
  const { lang, setLang, t, trMsg } = useI18n();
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
      .catch((e) => setNotice({ type: 'err', text: trMsg(String(e)) }));
  }, [open, trMsg]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const handlePickDir = async () => {
    try {
      const picked = await AppAPI.pickDirectory(t.settingsModal.pickDirDialogTitle);
      if (picked) {
        setDirInput(picked);
      }
    } catch (e) {
      setNotice({ type: 'err', text: trMsg(String(e)) });
    }
  };

  const handleSaveDir = async () => {
    if (!dirInput.trim()) {
      setNotice({ type: 'err', text: t.settingsModal.errEmptyDir });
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
        text: t.settingsModal.noticeDirSaved(updated.dataDir),
      });
    } catch (e) {
      setNotice({
        type: 'err',
        text: trMsg(e instanceof Error ? e.message : String(e)),
      });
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
        text: t.settingsModal.noticeDirReset(updated.dataDir),
      });
    } catch (e) {
      setNotice({
        type: 'err',
        text: trMsg(e instanceof Error ? e.message : String(e)),
      });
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
        text: t.settingsModal.noticeExportOk(count, savePath),
      });
    } catch (e) {
      setNotice({
        type: 'err',
        text: trMsg(e instanceof Error ? e.message : String(e)),
      });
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
        !window.confirm(t.settingsModal.confirmReplace)
      ) {
        return;
      }
      const res = await ConnectionAPI.importConnections(filePath, importMode);
      await onConnectionsChanged();
      setNotice({
        type: 'ok',
        text: t.settingsModal.noticeImportOk(
          res.imported,
          res.updated,
          res.skipped,
          res.total
        ),
      });
    } catch (e) {
      setNotice({
        type: 'err',
        text: trMsg(e instanceof Error ? e.message : String(e)),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">{t.settingsModal.title}</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5 text-xs">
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

          {/* Section 0: Interface Language Switcher */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-semibold text-slate-200">
                  <Languages className="h-4 w-4 text-sky-400" />
                  {t.settingsModal.langSectionTitle}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {t.settingsModal.langSectionDesc}
                </p>
              </div>
              <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    lang === 'zh'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.langNameZh}
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    lang === 'en'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.langNameEn}
                </button>
              </div>
            </div>
          </div>

          {/* Section 1: Data & Cache Directory */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="mb-2.5 flex items-center gap-2 font-semibold text-slate-200">
              <FolderCog className="h-4 w-4 text-sky-400" />
              {t.settingsModal.dirSectionTitle}
            </div>
            <p className="mb-3 text-[11px] leading-relaxed text-slate-400">
              {t.settingsModal.dirSectionDesc1}
              <code className="text-slate-300">connections.json</code>
              {t.settingsModal.dirSectionDesc2}
              <code className="text-slate-300">cache\</code>
              {t.settingsModal.dirSectionDesc3}
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                placeholder={t.settingsModal.dirPlaceholder}
                className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-100 outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handlePickDir}
                className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-3 text-slate-200 hover:bg-slate-700"
              >
                <FolderSearch className="h-3.5 w-3.5" />
                {t.settingsModal.pickDirBtn}
              </button>
            </div>

            {settings && (
              <div className="mt-2 space-y-0.5 font-mono text-[10.5px] text-slate-500">
                <div className="truncate" title={settings.connectionsFile}>
                  {t.settingsModal.currentConfigPath}
                  {settings.connectionsFile}
                </div>
                <div className="truncate" title={settings.cacheDir}>
                  {t.settingsModal.currentCachePath}
                  {settings.cacheDir}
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
              {t.settingsModal.migrateCheckbox}
            </label>

            <div className="mt-3.5 flex items-center justify-between">
              <button
                type="button"
                disabled={busy}
                onClick={handleResetDir}
                className="flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t.settingsModal.resetDirBtn}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveDir}
                className="rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
              >
                {t.settingsModal.applyDirBtn}
              </button>
            </div>
          </div>

          {/* Section 2: Import & Export Connections */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="mb-2.5 font-semibold text-slate-200">
              {t.settingsModal.ioSectionTitle}
            </div>
            <p className="mb-3 text-[11px] text-slate-400">{t.settingsModal.ioSectionDesc}</p>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">{t.settingsModal.importModeLabel}</span>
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
                    {t.settingsModal.modeMerge}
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
                    {t.settingsModal.modeReplace}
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
                  {t.settingsModal.importBtn}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExport}
                  className="flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.settingsModal.exportBtn}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
