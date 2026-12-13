import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Download, Save, ShieldCheck } from 'lucide-react';
import { apiFetch, downloadAuthorizedFile } from '../../services/api.ts';
import type { AuditLog, SessionUser } from '../../types/library.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
import { formatFaNumber, formatShamsiDateTime } from '../../utils/format.ts';

interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export function SettingsModule({ currentUser }: { currentUser: SessionUser }) {
  const [settings, setSettings] = useState<Record<string, string>>({
    library_name: 'کتابخانه مرکزی پوهنتون غرجستان',
    daily_fine_afn: '20',
    max_loan_days: '14',
    reservation_hold_hours: '48',
  });
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);

  const isManager = currentUser.role === 'manager';

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const settingsRes = await apiFetch<{ settings: Record<string, string> }>('/api/extended/settings');
      setSettings((prev) => ({ ...prev, ...settingsRes.settings }));

      if (isManager) {
        const [backupsRes, auditRes] = await Promise.all([
          apiFetch<{ backups: BackupFile[] }>('/api/extended/backups'),
          apiFetch<{ logs: AuditLog[] }>('/api/extended/audit'),
        ]);
        setBackups(backupsRes.backups);
        setLogs(auditRes.logs);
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

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      await apiFetch('/api/extended/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setMessage('تنظیمات قوانین کتابخانه با موفقیت ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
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

  if (loading) {
    return <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {message && (
        <div className="card-3d p-4 text-sm font-medium text-emerald-800 bg-emerald-50/90 border-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="card-3d p-4 text-sm font-medium text-rose-800 bg-rose-50/90 border-rose-200">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Library Policy Settings */}
        <div className="lg:col-span-5 card-3d p-6">
          <h2 className="text-base font-extrabold text-slate-900">تنظیمات و قوانین امانت</h2>
          <p className="text-xs text-slate-500 mt-1 mb-5">مقادیر پایه برای محاسبه جریمه، مهلت امانت و نگهداری رزرو</p>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام رسمی کتابخانه</label>
              <input
                type="text"
                disabled={!isManager}
                value={settings.library_name}
                onChange={(e) => setSettings({ ...settings, library_name: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">جریمه تاخیر روزانه (افغانی)</label>
              <input
                type="number"
                disabled={!isManager}
                value={settings.daily_fine_afn}
                onChange={(e) => setSettings({ ...settings, daily_fine_afn: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف استاندارد مدت امانت (روز)</label>
              <input
                type="number"
                disabled={!isManager}
                value={settings.max_loan_days}
                onChange={(e) => setSettings({ ...settings, max_loan_days: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">مهلت نگهداری کتاب رزروشده (ساعت)</label>
              <input
                type="number"
                disabled={!isManager}
                value={settings.reservation_hold_hours}
                onChange={(e) => setSettings({ ...settings, reservation_hold_hours: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
              />
            </div>

            {isManager && (
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>ذخیره تنظیمات</span>
              </button>
            )}
          </form>
        </div>

        {/* SQLite Backup & Recovery */}
        <div className="lg:col-span-7 card-3d p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">پشتیبان‌گیری فایل دیتابیس (SQLite)</h2>
              <p className="text-xs text-slate-500 mt-1">
                تهیه کپی دقیق از فایل <span className="font-mono-code">library.db</span> در پوشه محلی بکاپ
              </p>
            </div>
            {isManager && (
              <button
                type="button"
                onClick={handleCreateBackup}
                disabled={creatingBackup}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <DatabaseBackup className="w-4 h-4" />
                <span>{creatingBackup ? 'در حال بکاپ‌گیری...' : 'تهیه بکاپ فوری (.db)'}</span>
              </button>
            )}
          </div>

          {!isManager ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              مدیریت نسخه‌های پشتیبان و مشاهده گزارش‌های امنیتی فقط برای مدیر کتابخانه مجاز است.
            </p>
          ) : backups.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              هنوز نسخه پشتیبانی ساخته نشده است. با دکمه بالا اولین فایل پشتیبان SQLite را ایجاد کنید.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 mt-2">
              {backups.map((b) => (
                <div key={b.filename} className="py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono-code text-xs font-bold text-slate-800">{b.filename}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      حجم: {formatFaNumber(Math.max(1, Math.round(b.sizeBytes / 1024)))} کیلوبایت ·{' '}
                      {formatShamsiDateTime(b.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadAuthorizedFile(`/api/extended/backups/${encodeURIComponent(b.filename)}/download`, b.filename)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود فایل</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Audit Logs (Manager Only) */}
      {isManager && (
        <div className="card-3d p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">گزارش سوابق فعالیت کاربران (Audit Log)</h2>
                <p className="text-xs text-slate-500">ثبت خودکار عملیات‌های مهم کتابداران و مدیر در سیستم</p>
              </div>
            </div>
            <ManagerMasterKeyBadge />
          </div>

          <div className="overflow-x-auto mt-3">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200/80">
                  <th className="py-3 px-3 font-bold">کاربر</th>
                  <th className="py-3 px-3 font-bold">عملیات</th>
                  <th className="py-3 px-3 font-bold">جزئیات</th>
                  <th className="py-3 px-3 font-bold">زمان ثبت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-3 px-3 font-bold text-slate-900">{log.actor_name}</td>
                    <td className="py-3 px-3 text-blue-600 font-semibold">{log.action}</td>
                    <td className="py-3 px-3 text-slate-600">{log.details}</td>
                    <td className="py-3 px-3 font-semibold tabular-nums text-slate-500">
                      {formatShamsiDateTime(log.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
