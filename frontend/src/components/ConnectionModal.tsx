import React, { useEffect, useState } from 'react';
import { FolderSearch, KeyRound, Lock, X } from 'lucide-react';
import { AppAPI } from '../api/wailsBridge';
import type { AuthType, ConnectionConfig, Protocol } from '../types';

interface ConnectionModalProps {
  open: boolean;
  initial: ConnectionConfig | null;
  onClose: () => void;
  onSave: (cfg: ConnectionConfig) => Promise<void>;
}

const COLOR_SWATCHES = ['#38bdf8', '#22c55e', '#f59e0b', '#a855f7', '#f43f5e', '#14b8a6'];

const emptyConfig = (): ConnectionConfig => ({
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
  group: '生产环境',
  color: '#38bdf8',
  notes: '',
});

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  open,
  initial,
  onClose,
  onSave,
}) => {
  const [form, setForm] = useState<ConnectionConfig>(emptyConfig());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm(initial ? { ...initial } : emptyConfig());
      setError('');
    }
  }, [open, initial]);

  if (!open) return null;

  const handleProtocolChange = (protocol: Protocol) => {
    setForm((prev) => {
      const nextPort =
        protocol === 'ssh' && prev.port === 21
          ? 22
          : protocol !== 'ssh' && prev.port === 22
          ? 21
          : prev.port;
      return {
        ...prev,
        protocol,
        port: nextPort,
        authType: protocol === 'ssh' ? prev.authType : 'password',
      };
    });
  };

  const handlePickKey = async () => {
    try {
      const selected = await AppAPI.pickPrivateKeyFile();
      if (selected) {
        setForm((prev) => ({ ...prev, privateKeyPath: selected }));
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.host.trim()) {
      setError('请输入主机 IP 或域名');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(form);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">
            {initial ? '编辑服务器连接' : '新建服务器连接'}
          </h2>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </div>
          )}

          {/* Protocol Tabs */}
          <div>
            <label className="mb-1.5 block text-slate-400">连接协议</label>
            <div className="grid grid-cols-3 gap-2">
              {(['ssh', 'ftp', 'ftps'] as Protocol[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProtocolChange(p)}
                  className={`rounded-lg border py-2 text-xs font-semibold uppercase transition ${
                    form.protocol === p
                      ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                      : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  {p === 'ssh' ? 'SSH (含 SFTP/监控/Docker)' : p === 'ftps' ? 'FTPS (加密)' : 'FTP'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">连接名称</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="例如：阿里云生产机"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">分组</label>
              <input
                type="text"
                value={form.group}
                onChange={(e) => setForm({ ...form, group: e.target.value })}
                placeholder="例如：生产环境 / 测试机"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-3">
              <label className="mb-1 block text-slate-400">主机地址 *</label>
              <input
                type="text"
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                placeholder="192.168.1.100 或 example.com"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">端口</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 22 })}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">用户名</label>
              <input
                type="text"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="root"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
            {form.protocol === 'ssh' && (
              <div>
                <label className="mb-1 block text-slate-400">认证方式</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'password', label: '密码', icon: Lock },
                      { id: 'private_key', label: '私钥', icon: KeyRound },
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
            )}
          </div>

          {form.protocol === 'ssh' && form.authType === 'private_key' ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-slate-400">私钥文件路径</label>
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
                    onClick={handlePickKey}
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-3 text-slate-200 hover:bg-slate-700"
                  >
                    <FolderSearch className="h-3.5 w-3.5" />
                    浏览
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">私钥口令（如无密码保护请留空）</label>
                <input
                  type="password"
                  value={form.passphrase}
                  onChange={(e) => setForm({ ...form, passphrase: e.target.value })}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-slate-400">密码（本地 AES-256 加密保存）</label>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="输入登录密码"
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          )}

          {/* Color & Notes */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="mb-1.5 block text-slate-400">标签颜色</label>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, color: c })}
                    className={`h-5 w-5 rounded-full transition ${
                      form.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="flex-1">
              <label className="mb-1 block text-slate-400">备注</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="可选备注信息"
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
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {saving ? '保存中...' : '保存连接'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
