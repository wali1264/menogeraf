import React, { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import type { SessionUser } from '../../types/library.ts';
import { toEnDigits } from '../../utils/format.ts';
import { Modal } from '../common/UiPrimitives.tsx';

const MASTER_KEY_EVENT = 'ghu-master-key-updated';

function broadcastMasterKey(key: string) {
  window.dispatchEvent(new CustomEvent<string>(MASTER_KEY_EVENT, { detail: key }));
}

export function ManagerMasterKeyBadge() {
  const [masterKey, setMasterKey] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ masterKey: string }>('/api/auth/master-key')
      .then((res) => setMasterKey(res.masterKey))
      .catch(() => {});

    const handleSync = (evt: Event) => {
      const nextKey = (evt as CustomEvent<string>).detail;
      if (nextKey) setMasterKey(nextKey);
    };
    window.addEventListener(MASTER_KEY_EVENT, handleSync);
    return () => window.removeEventListener(MASTER_KEY_EVENT, handleSync);
  }, []);

  async function handleCopy() {
    if (!masterKey) return;
    try {
      await navigator.clipboard.writeText(masterKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setRevealed(true);
    }
  }

  async function handleRegenerate() {
    setLoading(true);
    try {
      const res = await apiFetch<{ masterKey: string }>('/api/auth/master-key/regenerate', { method: 'POST' });
      setMasterKey(res.masterKey);
      setRevealed(true);
      broadcastMasterKey(res.masterKey);
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  }

  if (!masterKey) return null;

  return (
    <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs">
      <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" />
      <span className="font-semibold text-amber-900 whitespace-nowrap">شاه‌کلید:</span>
      <span className="font-mono-code font-bold text-slate-900 tracking-wider select-all" dir="ltr">
        {revealed ? masterKey : 'GHU-••••-••••'}
      </span>
      <button
        type="button"
        data-help="employees.masterKey.view"
        onClick={() => setRevealed((v) => !v)}
        title={revealed ? 'مخفی کردن' : 'نمایش شاه‌کلید'}
        className="p-1 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
      >
        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
      <button
        type="button"
        data-help="employees.masterKey.copy"
        onClick={handleCopy}
        title="کپی شاه‌کلید"
        className="p-1 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
      <button
        type="button"
        data-help="employees.masterKey.regen"
        onClick={handleRegenerate}
        disabled={loading}
        title="تولید شاه‌کلید جدید"
        className="p-1 text-amber-700 hover:bg-amber-100 rounded-lg cursor-pointer disabled:opacity-50"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}

export function SecurityModal({
  open,
  onClose,
  currentUser,
}: {
  open: boolean;
  onClose: () => void;
  currentUser: SessionUser;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [masterKey, setMasterKey] = useState('');
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const isManager = currentUser.role === 'manager';

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccess('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    if (isManager) {
      apiFetch<{ masterKey: string }>('/api/auth/master-key')
        .then((res) => setMasterKey(res.masterKey))
        .catch(() => {});
    }
  }, [open, isManager]);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword.length < 6) {
      setError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('تکرار رمز عبور جدید مطابقت ندارد.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyMasterKey() {
    if (!masterKey) return;
    try {
      await navigator.clipboard.writeText(masterKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: selectable text
    }
  }

  async function handleRegenerate() {
    setRegenerating(true);
    try {
      const res = await apiFetch<{ masterKey: string }>('/api/auth/master-key/regenerate', { method: 'POST' });
      setMasterKey(res.masterKey);
      broadcastMasterKey(res.masterKey);
    } catch {
      // Ignore transient error
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <Modal
      open={open}
      title="تنظیمات امنیتی و تغییر رمز عبور"
      onClose={onClose}
      maxWidth="max-w-md"
      helpId="modal.security"
    >
      <div className="space-y-5">
        <form onSubmit={handleChangePassword} className="space-y-3.5">
          {error && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {error}
            </div>
          )}
          {success && (
            <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
              {success}
            </div>
          )}

          <div data-help="security.currentPassword">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور فعلی</label>
            <div className="relative">
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                dir="ltr"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(toEnDigits(e.target.value))}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                data-help="security.toggleShow"
                onClick={() => setShowPasswords((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label={showPasswords ? 'مخفی کردن رمزها' : 'نمایش رمزها'}
              >
                {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div data-help="security.newPassword">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور جدید (حداقل ۶ کاراکتر)</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(toEnDigits(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
            />
          </div>

          <div data-help="security.confirmPassword">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">تکرار رمز عبور جدید</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(toEnDigits(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            data-help="security.save"
            className="w-full py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'در حال ذخیره...' : 'ذخیره رمز عبور جدید'}
          </button>
        </form>

        {isManager && masterKey && (
          <div className="pt-4 border-t border-slate-100">
            <div
              data-help="security.masterKeyBox"
              className="p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-2xl space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <span>شاه‌کلید بازیابی مدیر</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-help="security.copyMasterKey"
                    onClick={handleCopyMasterKey}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-white border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'کپی شد' : 'کپی'}</span>
                  </button>
                  <button
                    type="button"
                    data-help="security.regenMasterKey"
                    onClick={handleRegenerate}
                    disabled={regenerating}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-white border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
                    <span>جدید</span>
                  </button>
                </div>
              </div>
              <div
                className="font-mono-code text-sm font-extrabold text-center tracking-widest text-slate-900 bg-white border border-amber-200/80 rounded-xl py-2 select-all"
                dir="ltr"
              >
                {masterKey}
              </div>
              <p className="text-[11px] text-amber-800/90 leading-5">
                این کلید را یادداشت کنید؛ در صورت فراموشی رمز مدیر می‌توانید در صفحه ورود با آن رمز جدید تنظیم کنید.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
