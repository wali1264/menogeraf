import { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import type { Fine, SessionUser } from '../../types/library.ts';
import { formatFaNumber, formatShamsiDateTime, toFaDigits } from '../../utils/format.ts';
import {
  EmptyState,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

export function FinesModule({ currentUser }: { currentUser: SessionUser }) {
  const [fines, setFines] = useState<Fine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadFines() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ fines: Fine[] }>('/api/extended/fines');
      setFines(data.fines);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری جریمه‌ها');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFines();
  }, []);

  async function settleFine(id: number, status: 'تسویه‌شده' | 'بخشوده‌شده') {
    setError('');
    try {
      await apiFetch(`/api/extended/fines/${id}/settle`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadFines();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت وضعیت جریمه');
    }
  }

  const totalUnpaid = fines
    .filter((f) => f.status === 'پرداخت‌نشده')
    .reduce((acc, f) => acc + f.amount_afn, 0);
  const totalCollected = fines.reduce((acc, f) => acc + f.paid_amount_afn, 0);

  return (
    <div className="space-y-5">
      <PrintLetterhead reportTitle="صورت‌حساب مالی جرایم تاخیر بازگشت کتب" />

      <div className="no-print grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">جرایم معوقه (پرداخت‌نشده)</div>
          <div className="text-3xl font-extrabold text-rose-600 tabular-nums mt-2">
            {formatFaNumber(totalUnpaid)} <span className="text-sm font-bold text-slate-500">افغانی</span>
          </div>
        </div>
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">مجموع مبالغ وصول‌شده</div>
          <div className="text-3xl font-extrabold text-emerald-600 tabular-nums mt-2">
            {formatFaNumber(totalCollected)} <span className="text-sm font-bold text-slate-500">افغانی</span>
          </div>
        </div>
        <div className="card-3d p-6 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-slate-500">گزارش چاپی حسابداری</div>
            <div className="text-sm font-bold text-slate-900 mt-1.5">
              تعداد پرونده‌ها: {formatFaNumber(fines.length)}
            </div>
          </div>
          <PrintButton label="چاپ صورت‌حساب" />
        </div>
      </div>

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : fines.length === 0 ? (
        <EmptyState
          title="هیچ جریمه تاخیری ثبت نشده است"
          description="جرایم تاخیر هنگام بازگشت دیرهنگام کتاب در بخش «امانت و بازگشت» به‌صورت خودکار محاسبه و در اینجا ثبت می‌شوند."
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">عضو / آی‌دی</th>
                  <th className="py-3.5 px-5 font-bold">کتاب</th>
                  <th className="py-3.5 px-5 font-bold">تاخیر</th>
                  <th className="py-3.5 px-5 font-bold">مبلغ جریمه</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات مالی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fines.map((f) => (
                  <tr key={f.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={f.member_name} tone={f.status === 'پرداخت‌نشده' ? 'amber' : 'emerald'} />
                        <div>
                          <div className="font-bold text-slate-900">{f.member_name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono-code">{f.member_code}</span> · {f.faculty}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 font-medium text-slate-800">{f.book_title}</td>
                    <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-700">
                      {toFaDigits(f.days_overdue)} روز
                    </td>
                    <td className="py-4 px-5 font-extrabold tabular-nums text-slate-900">
                      {formatFaNumber(f.amount_afn)} افغانی
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator
                        label={f.status}
                        tone={
                          f.status === 'تسویه‌شده'
                            ? 'success'
                            : f.status === 'بخشوده‌شده'
                            ? 'info'
                            : 'danger'
                        }
                      />
                    </td>
                    <td className="no-print py-4 px-5">
                      {f.status === 'پرداخت‌نشده' && (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => settleFine(f.id, 'تسویه‌شده')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>ثبت پرداخت</span>
                          </button>
                          {currentUser.role === 'manager' && (
                            <button
                              type="button"
                              onClick={() => settleFine(f.id, 'بخشوده‌شده')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>بخشودگی مدیر</span>
                            </button>
                          )}
                        </div>
                      )}
                      {f.status !== 'پرداخت‌نشده' && (
                        <span className="text-xs text-slate-400 flex items-center justify-end gap-1 tabular-nums">
                          <Banknote className="w-3.5 h-3.5" />
                          <span>{f.paid_at ? formatShamsiDateTime(f.paid_at) : 'بسته‌شده'}</span>
                        </span>
                      )}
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
