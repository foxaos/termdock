import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, FolderSearch, KeyRound, Lock, Monitor, Shield, X } from 'lucide-react';
import { AppAPI } from '../api/wailsBridge';
import { useI18n } from '../i18n/I18nContext';
import type { AuthType, ConnectionConfig, Protocol } from '../types';

interface ConnectionModalProps {
  open: boolean;
  initial: ConnectionConfig | null;
  existingConnections: ConnectionConfig[];
  onClose: () => void;
  onSave: (cfg: ConnectionConfig) => Promise<void>;
}

const COLOR_SWATCHES = ['#38bdf8', '#22c55e', '#f59e0b', '#a855f7', '#f43f5e', '#14b8a6'];

const DEFAULT_PORT: Record<Protocol, number> = {
  ssh: 22,
  rdp: 3389,
  vnc: 5900,
  ftp: 21,
  ftps: 21,
};

const emptyConfig = (defaultGroup: string): ConnectionConfig => ({
  id: '',
  name: '',
  protocol: 'ssh',
  host: '',
  port: 22,
  username: 'root',
  authType: 'password',
  password: '',
  privateKeyPath: '',
  passphrase: '',
  group: defaultGroup,
  color: '#38bdf8',
  notes: '',
  desktopOs: 'windows',
  domain: '',
  desktopWidth: 1600,
  desktopHeight: 900,
  desktopFullscreen: false,
  rdpAudio: true,
  rdpDrives: false,
  rdpAdmin: false,
  useSshTunnel: false,
  sshTunnelConnId: '',
  sshTunnelHost: '',
  sshTunnelPort: 22,
  sshTunnelUser: 'root',
  sshTunnelAuthType: 'password',
  sshTunnelPass: '',
  sshTunnelKeyPath: '',
  sshTunnelPassphrase: '',
});

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  open,
  initial,
  existingConnections,
  onClose,
  onSave,
}) => {
  const { t, trMsg } = useI18n();
  const [form, setForm] = useState<ConnectionConfig>(() =>
    emptyConfig(t.connModal.defaultGroupValue)
  );
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const savedSSHList = useMemo(
    () => existingConnections.filter((c) => c.protocol === 'ssh' && c.id !== initial?.id),
    [existingConnections, initial?.id]
  );

  useEffect(() => {
    if (open) {
      const base = emptyConfig(t.connModal.defaultGroupValue);
      setForm(initial ? { ...base, ...initial } : base);
      setShowPassword(false);
      setError('');
    }
  }, [open, initial, t.connModal.defaultGroupValue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const isDesktopProto = form.protocol === 'rdp' || form.protocol === 'vnc';

  const handleProtocolChange = (protocol: Protocol) => {
    setForm((prev) => {
      const prevDefault = DEFAULT_PORT[prev.protocol];
      const nextPort =
        prev.port === prevDefault || prev.port <= 0 ? DEFAULT_PORT[protocol] : prev.port;
      const nextUser =
        protocol === 'rdp' && prev.username === 'root'
          ? prev.desktopOs === 'ubuntu'
            ? 'ubuntu'
            : 'Administrator'
          : prev.username;
      const nextOs =
        protocol === 'vnc' && (!prev.desktopOs || prev.desktopOs === 'windows')
          ? 'ubuntu'
          : prev.desktopOs || 'windows';
      return {
        ...prev,
        protocol,
        port: nextPort,
        username: nextUser,
        desktopOs: nextOs,
        authType: protocol === 'ssh' ? prev.authType : 'password',
      };
    });
  };

  const handleDesktopOSChange = (os: 'windows' | 'ubuntu') => {
    setForm((prev) => {
      let nextPort = prev.port;
      if (prev.protocol === 'vnc' && os === 'ubuntu' && prev.port === 5900) {
        nextPort = 5901;
      } else if (prev.protocol === 'vnc' && os === 'windows' && prev.port === 5901) {
        nextPort = 5900;
      }
      const nextUser =
        os === 'windows' && (prev.username === 'root' || prev.username === 'ubuntu')
          ? 'Administrator'
          : os === 'ubuntu' && prev.username === 'Administrator'
          ? 'ubuntu'
          : prev.username;
      return {
        ...prev,
        desktopOs: os,
        port: nextPort,
        username: nextUser,
      };
    });
  };

  const handlePickKey = async (forTunnel = false) => {
    try {
      const selected = await AppAPI.pickPrivateKeyFile();
      if (selected) {
        if (forTunnel) {
          setForm((prev) => ({
            ...prev,
            sshTunnelAuthType: 'private_key',
            sshTunnelKeyPath: selected,
          }));
        } else {
          setForm((prev) => ({ ...prev, privateKeyPath: selected }));
        }
      }
    } catch (e) {
      setError(trMsg(String(e)));
    }
  };

  const handleResolutionSelect = (val: string) => {
    const [w, h] = val.split('x').map(Number);
    setForm((prev) => ({
      ...prev,
      desktopWidth: w || 1600,
      desktopHeight: h || 900,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedHost = form.host.trim();
    if (!trimmedHost) {
      setError(t.connModal.errEmptyHost);
      return;
    }
    if (!Number.isInteger(form.port) || form.port < 1 || form.port > 65535) {
      setError(t.connModal.errInvalidPort);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        ...form,
        host: trimmedHost,
        name: form.name.trim(),
        username: form.username.trim(),
        group: form.group.trim(),
      });
      onClose();
    } catch (err) {
      setError(trMsg(err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">
            {initial ? t.connModal.editTitle : t.connModal.newTitle}
          </h2>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </div>
          )}

          {/* Protocol Tabs */}
          <div>
            <label className="mb-1.5 block text-slate-400">{t.connModal.protocolLabel}</label>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  {
                    id: 'ssh',
                    title: t.connModal.protoSSHTitle,
                    sub: t.connModal.protoSSHSub,
                  },
                  {
                    id: 'rdp',
                    title: t.connModal.protoRDPTitle,
                    sub: t.connModal.protoRDPSub,
                  },
                  {
                    id: 'vnc',
                    title: t.connModal.protoVNCTitle,
                    sub: t.connModal.protoVNCSub,
                  },
                  {
                    id: 'ftp',
                    title: t.connModal.protoFTPTitle,
                    sub: t.connModal.protoFTPSub,
                  },
                  {
                    id: 'ftps',
                    title: t.connModal.protoFTPSTitle,
                    sub: t.connModal.protoFTPSSub,
                  },
                ] as { id: Protocol; title: string; sub: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleProtocolChange(item.id)}
                  className={`rounded-lg border px-2 py-2 text-center transition ${
                    form.protocol === item.id
                      ? item.id === 'rdp' || item.id === 'vnc'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-sky-500 bg-sky-500/15 text-sky-300'
                      : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <div className="text-xs font-semibold">{item.title}</div>
                  <div className="mt-0.5 text-[10px] opacity-75">{item.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Desktop OS Preset for RDP & VNC */}
          {isDesktopProto && (
            <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/[0.06] p-3">
              <div className="mb-2 flex items-center gap-1.5 font-medium text-indigo-200">
                <Monitor className="h-3.5 w-3.5 text-indigo-400" />
                {t.connModal.desktopOsTitle}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleDesktopOSChange('windows')}
                  className={`rounded-md border px-3 py-1.5 text-left transition ${
                    form.desktopOs !== 'ubuntu'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-100'
                      : 'border-slate-700 bg-slate-950/70 text-slate-400'
                  }`}
                >
                  <div className="font-semibold">{t.connModal.osWinTitle}</div>
                  <div className="text-[10px] opacity-80">
                    {t.connModal.osWinSub(form.protocol === 'rdp' ? '3389' : '5900')}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDesktopOSChange('ubuntu')}
                  className={`rounded-md border px-3 py-1.5 text-left transition ${
                    form.desktopOs === 'ubuntu'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-100'
                      : 'border-slate-700 bg-slate-950/70 text-slate-400'
                  }`}
                >
                  <div className="font-semibold">{t.connModal.osUbuntuTitle}</div>
                  <div className="text-[10px] opacity-80">
                    {form.protocol === 'rdp'
                      ? t.connModal.osUbuntuSubRDP
                      : t.connModal.osUbuntuSubVNC}
                  </div>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">{t.connModal.nameLabel}</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={
                  isDesktopProto
                    ? t.connModal.namePlaceholderDesktop
                    : t.connModal.namePlaceholderServer
                }
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">{t.connModal.groupLabel}</label>
              <input
                type="text"
                value={form.group}
                onChange={(e) => setForm({ ...form, group: e.target.value })}
                placeholder={t.connModal.groupPlaceholder}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-3">
              <label className="mb-1 block text-slate-400">{t.connModal.hostLabel}</label>
              <input
                type="text"
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                placeholder={t.connModal.hostPlaceholder}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">{t.connModal.portLabel}</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) =>
                  setForm({
                    ...form,
                    port: Number(e.target.value) || DEFAULT_PORT[form.protocol],
                  })
                }
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">
                {form.protocol === 'vnc' ? t.connModal.userLabelVNC : t.connModal.userLabel}
              </label>
              <input
                type="text"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder={form.protocol === 'rdp' ? 'Administrator / ubuntu' : 'root'}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>

            {form.protocol === 'ssh' ? (
              <div>
                <label className="mb-1 block text-slate-400">{t.connModal.authTypeLabel}</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'password', label: t.connModal.authPassword, icon: Lock },
                      { id: 'private_key', label: t.connModal.authPrivateKey, icon: KeyRound },
                    ] as { id: AuthType; label: string; icon: typeof Lock }[]
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setForm({ ...form, authType: id })}
                      className={`flex items-center justify-center gap-1 rounded-md border py-2 transition ${
                        form.authType === id
                          ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : form.protocol === 'rdp' ? (
              <div>
                <label className="mb-1 block text-slate-400">{t.connModal.domainLabel}</label>
                <input
                  type="text"
                  value={form.domain || ''}
                  onChange={(e) => setForm({ ...form, domain: e.target.value })}
                  placeholder={t.connModal.domainPlaceholder}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
            ) : null}
          </div>

          {form.protocol === 'ssh' && form.authType === 'private_key' ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-slate-400">{t.connModal.keyPathLabel}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.privateKeyPath}
                    onChange={(e) => setForm({ ...form, privateKeyPath: e.target.value })}
                    placeholder="C:\Users\Administrator\.ssh\id_rsa"
                    className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => handlePickKey(false)}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-3 text-slate-200 hover:bg-slate-700"
                  >
                    <FolderSearch className="h-3.5 w-3.5" />
                    {t.connModal.browseBtn}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">{t.connModal.passphraseLabel}</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.passphrase}
                  onChange={(e) => setForm({ ...form, passphrase: e.target.value })}
                  placeholder={t.connModal.passphrasePlaceholder}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-slate-400">
                {form.protocol === 'vnc'
                  ? t.connModal.vncPasswordLabel
                  : t.connModal.passwordLabel}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={t.connModal.passwordPlaceholder}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 py-2 pl-3 pr-9 text-slate-100 outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  title={
                    showPassword ? t.connModal.hidePasswordTitle : t.connModal.showPasswordTitle
                  }
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* RDP Display & Redirection Options */}
          {form.protocol === 'rdp' && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    {t.connModal.rdpResLabel}
                  </label>
                  <select
                    value={`${form.desktopWidth || 1600}x${form.desktopHeight || 900}`}
                    onChange={(e) => handleResolutionSelect(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none"
                  >
                    <option value="1920x1080">1920 × 1080 (Full HD)</option>
                    <option value="1600x900">{t.connModal.res1600}</option>
                    <option value="1366x768">1366 × 768</option>
                    <option value="2560x1440">2560 × 1440 (2K)</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-[11px] text-slate-300">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(form.desktopFullscreen)}
                      onChange={(e) =>
                        setForm({ ...form, desktopFullscreen: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    {t.connModal.rdpFullscreen}
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(form.rdpAudio)}
                      onChange={(e) => setForm({ ...form, rdpAudio: e.target.checked })}
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    {t.connModal.rdpAudio}
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(form.rdpDrives)}
                      onChange={(e) => setForm({ ...form, rdpDrives: e.target.checked })}
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    {t.connModal.rdpDrives}
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(form.rdpAdmin)}
                      onChange={(e) => setForm({ ...form, rdpAdmin: e.target.checked })}
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    {t.connModal.rdpAdmin}
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Optional SSH Tunnel for RDP & VNC */}
          {isDesktopProto && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-slate-200">
                  <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  {t.connModal.sshTunnelToggle}
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(form.useSshTunnel)}
                  onChange={(e) => setForm({ ...form, useSshTunnel: e.target.checked })}
                  className="h-4 w-4 shrink-0 accent-emerald-500"
                />
              </label>

              {form.useSshTunnel && (
                <div className="mt-3 space-y-2.5 border-t border-slate-800 pt-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      {t.connModal.sshTunnelSavedLabel}
                    </label>
                    <select
                      value={form.sshTunnelConnId || ''}
                      onChange={(e) => setForm({ ...form, sshTunnelConnId: e.target.value })}
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none"
                    >
                      <option value="">{t.connModal.sshTunnelManualOption}</option>
                      {savedSSHList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.username}@{s.host}:{s.port})
                        </option>
                      ))}
                    </select>
                  </div>

                  {!form.sshTunnelConnId && (
                    <div className="grid grid-cols-4 gap-2">
                      <div className="col-span-2">
                        <label className="mb-1 block text-[10.5px] text-slate-400">
                          {t.connModal.sshTunnelHostLabel}
                        </label>
                        <input
                          type="text"
                          value={form.sshTunnelHost || ''}
                          onChange={(e) => setForm({ ...form, sshTunnelHost: e.target.value })}
                          placeholder={form.host.trim() || t.connModal.sshTunnelHostPlaceholder}
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100 outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] text-slate-400">
                          {t.connModal.sshTunnelPortLabel}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={form.sshTunnelPort || 22}
                          onChange={(e) =>
                            setForm({ ...form, sshTunnelPort: Number(e.target.value) || 22 })
                          }
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-100 outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] text-slate-400">
                          {t.connModal.sshTunnelUserLabel}
                        </label>
                        <input
                          type="text"
                          value={form.sshTunnelUser ?? 'root'}
                          onChange={(e) => setForm({ ...form, sshTunnelUser: e.target.value })}
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-100 outline-none"
                        />
                      </div>

                      {/* Tunnel Auth Type Switch + Credential Inputs */}
                      <div className="col-span-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10.5px] text-slate-400">
                            {t.connModal.sshTunnelAuthLabel}
                          </span>
                          <div className="flex rounded border border-slate-700 bg-slate-900 p-0.5 text-[10.5px]">
                            <button
                              type="button"
                              onClick={() =>
                                setForm({ ...form, sshTunnelAuthType: 'password' })
                              }
                              className={`rounded px-2 py-0.5 ${
                                (form.sshTunnelAuthType || 'password') === 'password'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {t.connModal.authPassword}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setForm({ ...form, sshTunnelAuthType: 'private_key' })
                              }
                              className={`rounded px-2 py-0.5 ${
                                form.sshTunnelAuthType === 'private_key'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {t.connModal.authPrivateKey}
                            </button>
                          </div>
                        </div>

                        {form.sshTunnelAuthType === 'private_key' ? (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                value={form.sshTunnelKeyPath || ''}
                                onChange={(e) =>
                                  setForm({ ...form, sshTunnelKeyPath: e.target.value })
                                }
                                placeholder={t.connModal.sshTunnelKeyPlaceholder}
                                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handlePickKey(true)}
                                className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2.5 text-[11px] text-slate-300 hover:bg-slate-700"
                              >
                                {t.connModal.selectKeyBtn}
                              </button>
                            </div>
                            <input
                              type={showPassword ? 'text' : 'password'}
                              value={form.sshTunnelPassphrase || ''}
                              onChange={(e) =>
                                setForm({ ...form, sshTunnelPassphrase: e.target.value })
                              }
                              placeholder={t.connModal.sshTunnelKeyPassPlaceholder}
                              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none"
                            />
                          </div>
                        ) : (
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={form.sshTunnelPass || ''}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                sshTunnelAuthType: 'password',
                                sshTunnelPass: e.target.value,
                              })
                            }
                            placeholder={t.connModal.sshTunnelPassPlaceholder}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Color & Notes */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="mb-1.5 block text-slate-400">{t.connModal.colorLabel}</label>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, color: c })}
                    className={`h-5 w-5 rounded-full transition ${
                      form.color === c
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="flex-1">
              <label className="mb-1 block text-slate-400">{t.connModal.notesLabel}</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder={t.connModal.notesPlaceholder}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 px-4 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {saving ? t.connModal.savingBtn : t.connModal.saveBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
