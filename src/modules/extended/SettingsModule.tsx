import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  DatabaseBackup,
  Download,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { ROLE_LABELS } from '../../config/modules.ts';
import { apiFetch, downloadAuthorizedFile, uploadBinaryAuthorized } from '../../services/api.ts';
import type { AuditLog, SessionUser } from '../../types/library.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
import { Modal, PrintButton, PrintLetterhead, StatusIndicator } from '../../components/common/UiPrimitives.tsx';
import { formatFaNumber, formatShamsiDateTime, sanitizeNumericInput, toEnDigits, toFaDigits } from '../../utils/format.ts';

interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

interface RestoreResult {
  success: boolean;
  safetyBackup: string;
  restoredCounts: {
    books: number;
    members: number;
    loans: number;
  };
}

type PendingRestore =
  | { kind: 'server'; filename: string }
  | { kind: 'upload'; file: File };

export function SettingsModule({
  currentUser,
  onSessionRefresh,
}: {
  currentUser: SessionUser;
  onSessionRefresh?: (user: SessionUser) => void;
}) {
  const [settings, setSettings] = useState<Record<string, string>>({
    library_name: '',
    daily_fine_afn: '',
    max_loan_days: '',
    reservation_hold_hours: '',
  });
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);

  // Restore & Delete confirmation state
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [pendingDeleteBackup, setPendingDeleteBackup] = useState<string | null>(null);
  const [deletingBackup, setDeletingBackup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isManager = currentUser.role === 'manager';

  async function loadAll(managerOverride?: boolean) {
    const canManage = managerOverride ?? isManager;
    setLoading(true);
    setError('');
    try {
      const settingsRes = await apiFetch<{ settings: Record<string, string> }>('/api/extended/settings');
      setSettings((prev) => ({ ...prev, ...settingsRes.settings }));

      if (canManage) {
        const [backupsRes, auditRes] = await Promise.all([
          apiFetch<{ backups: BackupFile[] }>('/api/extended/backups'),
          apiFetch<{ logs: AuditLog[] }>('/api/extended/audit'),
        ]);
        setBackups(backupsRes.backups);
        setLogs(auditRes.logs);
      } else {
        setBackups([]);
        setLogs([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری تنظیمات');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.actor_name.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q)
    );
  }, [logs, auditSearch]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');

    if (!settings.library_name.trim()) {
      setError('لطفاً نام رسمی کتابخانه را وارد کنید.');
      return;
    }
    const dailyFine = Number(settings.daily_fine_afn);
    const maxLoanDays = Number(settings.max_loan_days);
    const holdHours = Number(settings.reservation_hold_hours);

    if (settings.daily_fine_afn === '' || !Number.isInteger(dailyFine) || dailyFine < 0 || dailyFine > 50000) {
      setError('جریمه تاخیر روزانه باید عددی صحیح بین ۰ تا ۵۰,۰۰۰ افغانی باشد.');
      return;
    }
    if (settings.max_loan_days === '' || !Number.isInteger(maxLoanDays) || maxLoanDays < 1 || maxLoanDays > 180) {
      setError('سقف استاندارد مدت امانت باید بین ۱ تا ۱۸۰ روز باشد.');
      return;
    }
    if (settings.reservation_hold_hours === '' || !Number.isInteger(holdHours) || holdHours < 1 || holdHours > 720) {
      setError('مهلت نگهداری کتاب رزروشده باید بین ۱ تا ۷۲۰ ساعت باشد.');
      return;
    }

    setSavingSettings(true);
    try {
      await apiFetch('/api/extended/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setMessage('تنظیمات قوانین کتابخانه با موفقیت ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateBackup() {
    setCreatingBackup(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<{ backup: BackupFile }>('/api/extended/backups', { method: 'POST' });
      setMessage(`نسخه پشتیبان واقعی دیتابیس SQLite با نام ${res.backup.filename} ایجاد شد.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه بکاپ');
    } finally {
      setCreatingBackup(false);
    }
  }

  function handleSelectUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.db')) {
      setError('فقط فایل‌های دیتابیس SQLite با پسوند .db قابل بازیابی هستند.');
      return;
    }
    setError('');
    setPendingRestore({ kind: 'upload', file });
  }

  async function confirmRestore() {
    if (!pendingRestore) return;
    setRestoring(true);
    setError('');
    setMessage('');
    try {
      let res: RestoreResult;
      if (pendingRestore.kind === 'server') {
        res = await apiFetch<RestoreResult>(
          `/api/extended/backups/${encodeURIComponent(pendingRestore.filename)}/restore`,
          { method: 'POST' }
        );
      } else {
        const buf = await pendingRestore.file.arrayBuffer();
        res = await uploadBinaryAuthorized<RestoreResult>(
          '/api/extended/backups/restore-upload',
          buf,
          { 'X-Backup-Filename': pendingRestore.file.name },
          'خطا در بازیابی فایل پشتیبان'
        );
      }

      setPendingRestore(null);
      setMessage(
        `بازیابی کامل دیتابیس با موفقیت انجام شد (${formatFaNumber(res.restoredCounts.books)} عنوان کتاب، ${formatFaNumber(res.restoredCounts.members)} عضو و ${formatFaNumber(res.restoredCounts.loans)} امانت بازیابی گردید). بکاپ ایمنی قبلی با نام ${res.safetyBackup} ذخیره شد.`
      );
      let refreshedIsManager = isManager;
      try {
        const me = await apiFetch<{ user: SessionUser }>('/api/auth/me');
        refreshedIsManager = me.user.role === 'manager';
        onSessionRefresh?.(me.user);
      } catch {
        // Session invalidation (if restored DB deactivated/removed user) is handled by apiFetch 401 listener
        return;
      }
      await loadAll(refreshedIsManager);
    } catch (err) {
      setPendingRestore(null);
      setError(err instanceof Error ? err.message : 'خطا در بازیابی نسخه پشتیبان');
    } finally {
      setRestoring(false);
    }
  }

  async function confirmDeleteBackup() {
    if (!pendingDeleteBackup) return;
    setDeletingBackup(true);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/extended/backups/${encodeURIComponent(pendingDeleteBackup)}`, {
        method: 'DELETE',
      });
      const removedName = pendingDeleteBackup;
      setPendingDeleteBackup(null);
      setMessage(`فایل پشتیبان ${removedName} حذف شد.`);
      await loadAll();
    } catch (err) {
      setPendingDeleteBackup(null);
      setError(err instanceof Error ? err.message : 'خطا در حذف فایل پشتیبان');
    } finally {
      setDeletingBackup(false);
    }
  }

  function formatActorRole(role: string): string {
    if (role === 'manager' || role === 'librarian' || role === 'assistant') {
      return ROLE_LABELS[role];
    }
    return 'سیستم';
  }

  if (loading) {
    return <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <PrintLetterhead
        reportTitle="گزارش ممیزی و سوابق فعالیت کاربران سامانه"
        subtitle={
          isManager
            ? `تعداد رکوردهای ممیزی: ${toFaDigits(filteredLogs.length)}${auditSearch.trim() ? ` · فیلتر: ${auditSearch.trim()}` : ''}`
            : 'دسترسی ویژه مدیر کتابخانه'
        }
      />

      {message && (
        <div className="no-print card-3d p-4 text-sm font-medium text-emerald-800 bg-emerald-50/90 border-emerald-200 leading-6">
          {message}
        </div>
      )}
      {error && (
        <div className="no-print card-3d p-4 text-sm font-medium text-rose-800 bg-rose-50/90 border-rose-200">{error}</div>
      )}

      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Library Policy Settings */}
        <div data-help="settings.policy.panel" className="lg:col-span-5 card-3d p-6">
          <h2 className="text-base font-extrabold text-slate-900">تنظیمات و قوانین امانت</h2>
          <p className="text-xs text-slate-500 mt-1 mb-5">مقادیر پایه برای محاسبه جریمه، مهلت امانت و نگهداری رزرو</p>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div data-help="settings.policy.libraryName">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام رسمی کتابخانه</label>
              <input
                type="text"
                required
                disabled={!isManager}
                value={settings.library_name}
                onChange={(e) => setSettings({ ...settings, library_name: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="settings.policy.dailyFine">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">جریمه تاخیر روزانه (افغانی)</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                disabled={!isManager}
                value={settings.daily_fine_afn}
                onChange={(e) => setSettings({ ...settings, daily_fine_afn: sanitizeNumericInput(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="settings.policy.maxLoanDays">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف استاندارد مدت امانت (روز)</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                disabled={!isManager}
                value={settings.max_loan_days}
                onChange={(e) => setSettings({ ...settings, max_loan_days: sanitizeNumericInput(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="settings.policy.holdHours">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">مهلت نگهداری کتاب رزروشده (ساعت)</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                disabled={!isManager}
                value={settings.reservation_hold_hours}
                onChange={(e) =>
                  setSettings({ ...settings, reservation_hold_hours: sanitizeNumericInput(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            {isManager ? (
              <button
                type="submit"
                disabled={savingSettings}
                data-help="settings.policy.save"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'در حال ذخیره...' : 'ذخیره تنظیمات'}</span>
              </button>
            ) : (
              <div className="text-xs text-slate-500 pt-1">
                تغییر قوانین پایه سیستم فقط با دسترسی مدیر کتابخانه امکان‌پذیر است.
              </div>
            )}
          </form>
        </div>

        {/* SQLite Backup & Recovery */}
        <div data-help="settings.backup.panel" className="lg:col-span-7 card-3d p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">پشتیبان‌گیری و بازیابی دیتابیس (SQLite)</h2>
              <p className="text-xs text-slate-500 mt-1">
                تهیه کپی کامل، دانلود و بازیابی امن فایل <span className="font-mono-code">library.db</span>
              </p>
            </div>
            {isManager && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".db"
                  onChange={handleSelectUploadFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-help="settings.backup.uploadBtn"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-4 h-4 text-blue-600" />
                  <span>بازیابی از فایل (.db)</span>
                </button>
                <button
                  type="button"
                  onClick={handleCreateBackup}
                  disabled={creatingBackup}
                  data-help="settings.backup.createBtn"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <DatabaseBackup className="w-4 h-4" />
                  <span>{creatingBackup ? 'در حال بکاپ‌گیری...' : 'تهیه بکاپ فوری'}</span>
                </button>
              </div>
            )}
          </div>

          {!isManager ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              مدیریت نسخه‌های پشتیبان، بازیابی دیتابیس و مشاهده گزارش‌های امنیتی فقط برای مدیر کتابخانه مجاز است.
            </p>
          ) : backups.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              هنوز نسخه پشتیبانی ساخته نشده است. با دکمه بالا اولین فایل پشتیبان SQLite را ایجاد کنید.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 mt-2 max-h-80 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.filename} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono-code text-xs font-bold text-slate-800 truncate">{b.filename}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      حجم: {formatFaNumber(Math.max(1, Math.round(b.sizeBytes / 1024)))} کیلوبایت ·{' '}
                      {formatShamsiDateTime(b.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthorizedFile(
                          `/api/extended/backups/${encodeURIComponent(b.filename)}/download`,
                          b.filename
                        )
                      }
                      data-help="settings.backup.download"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>دانلود</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingRestore({ kind: 'server', filename: b.filename })}
                      data-help="settings.backup.restore"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg hover:bg-amber-100 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>بازیابی</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteBackup(b.filename)}
                      data-help="settings.backup.delete"
                      title="حذف فایل پشتیبان"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Audit Logs (Manager Only) */}
      {!isManager && (
        <div className="hidden print:block p-6 border border-slate-300 rounded-xl text-center text-sm text-slate-700">
          مشاهده و چاپ گزارش ممیزی و سوابق فعالیت کاربران فقط با دسترسی مدیر کتابخانه امکان‌پذیر است.
        </div>
      )}
      {isManager && (
        <div data-help="settings.audit.panel" className="card-3d p-6 print-clean">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">گزارش سوابق فعالیت کاربران (Audit Log)</h2>
                <p className="text-xs text-slate-500">ثبت خودکار عملیات‌های مهم کتابداران، امانت، جریمه‌ها و مدیر در سیستم</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PrintButton label="چاپ گزارش فعالیت" helpId="settings.audit.print" />
              <ManagerMasterKeyBadge />
            </div>
          </div>

          <div className="no-print relative mt-4 mb-3 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجو در نام کاربر، عملیات یا جزئیات..."
              data-help="settings.audit.search"
              className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200/80">
                  <th className="py-3 px-3 font-bold">کاربر و نقش</th>
                  <th className="py-3 px-3 font-bold">عملیات</th>
                  <th className="py-3 px-3 font-bold">جزئیات</th>
                  <th className="py-3 px-3 font-bold">زمان ثبت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">
                      موردی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{log.actor_name}</div>
                        <div className="mt-1">
                          <StatusIndicator
                            label={formatActorRole(log.actor_role)}
                            tone={log.actor_role === 'manager' ? 'info' : 'neutral'}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-blue-600 font-semibold">{log.action}</td>
                      <td className="py-3 px-3 text-slate-600 leading-5">{log.details}</td>
                      <td className="py-3 px-3 font-semibold tabular-nums text-slate-500 whitespace-nowrap">
                        {formatShamsiDateTime(log.created_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirm Restore Modal */}
      <Modal
        open={Boolean(pendingRestore)}
        title="تایید بازیابی کامل دیتابیس کتابخانه"
        helpId="modal.restoreConfirm"
        onClose={() => !restoring && setPendingRestore(null)}
        maxWidth="max-w-md"
      >
        {pendingRestore && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2 leading-5">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>هشدار جایگزینی اطلاعات فعلی</span>
              </div>
              <p>
                در حال بازیابی نسخه پشتیبان{' '}
                <span className="font-mono-code font-bold">
                  {pendingRestore.kind === 'server' ? pendingRestore.filename : pendingRestore.file.name}
                </span>{' '}
                هستید. تمام اطلاعات فعلی با داده‌های این فایل جایگزین خواهد شد.
              </p>
              <p className="text-emerald-800 font-semibold">
                اطمینان ایمنی: پیش از بازیابی، سیستم به‌صورت خودکار یک نسخه پشتیبان اضطراری از وضعیت فعلی ذخیره می‌کند.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setPendingRestore(null)}
                data-help="settings.restoreConfirm.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={confirmRestore}
                data-help="settings.restoreConfirm.confirm"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{restoring ? 'در حال بررسی و بازیابی...' : 'تایید و بازیابی کامل'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Delete Backup Modal */}
      <Modal
        open={Boolean(pendingDeleteBackup)}
        title="حذف فایل پشتیبان"
        helpId="modal.backupDeleteConfirm"
        onClose={() => !deletingBackup && setPendingDeleteBackup(null)}
        maxWidth="max-w-sm"
      >
        {pendingDeleteBackup && (
          <div className="space-y-4">
            <p className="text-xs text-slate-700 leading-6">
              آیا از حذف فایل پشتیبان <span className="font-mono-code font-bold">{pendingDeleteBackup}</span> مطمئن هستید؟
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingBackup}
                onClick={() => setPendingDeleteBackup(null)}
                data-help="settings.backupDelete.cancel"
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deletingBackup}
                onClick={confirmDeleteBackup}
                data-help="settings.backupDelete.confirm"
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer"
              >
                {deletingBackup ? 'در حال حذف...' : 'حذف فایل'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
