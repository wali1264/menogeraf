import { useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { formatFaNumber } from '../../utils/format.ts';
import { PrintButton, PrintLetterhead } from '../../components/common/UiPrimitives.tsx';

interface ReportsPayload {
  booksByFaculty: Array<{ faculty: string; titles: number; total_copies: number; available_copies: number }>;
  visitorsByPurpose: Array<{ purpose: string; count: number }>;
  reservationsSummary: Array<{ status: string; count: number }>;
  loanStats: { total_loans: number; active_loans: number; overdue_loans: number; returned_loans: number };
  fineStats: { total_fines_afn: number; collected_afn: number; unpaid_afn: number };
  memberCount: { total_members: number };
}

export function ReportsModule() {
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<ReportsPayload>('/api/extended/reports')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در تهیه گزارش‌ها'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-80 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />;
  }
  if (error || !data) {
    return <div className="card-3d p-5 text-sm text-rose-700 bg-rose-50/70 border-rose-200">{error}</div>;
  }

  const maxFacultyTotal = Math.max(1, ...data.booksByFaculty.map((f) => Number(f.total_copies)));
  const maxVisitorCount = Math.max(1, ...data.visitorsByPurpose.map((v) => Number(v.count)));

  return (
    <div className="space-y-6">
      <PrintLetterhead
        reportTitle="گزارش جامع تحلیلی و آماری کتابخانه مرکزی پوهنتون غرجستان"
        subtitle="شامل موجودی مخزن، گردش امانت، رزرواسیون، مراجعین و وضعیت مالی"
      />

      <div className="no-print card-3d flex items-center justify-between p-4">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">گزارش‌های تحلیلی و خروجی رسمی A4</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            آمار زنده استخراج‌شده از دیتابیس SQLite آماده چاپ جهت ارائه به ریاست پوهنتون
          </p>
        </div>
        <PrintButton label="چاپ گزارش تحلیلی (PDF)" />
      </div>

      {/* Top Executive Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">اعضای رسمی ثبت‌شده</div>
          <div className="text-3xl font-extrabold text-slate-900 tabular-nums mt-2">
            {formatFaNumber(data.memberCount.total_members)} <span className="text-sm font-semibold text-slate-500">نفر</span>
          </div>
        </div>
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">امانت‌های فعال / تاخیردار</div>
          <div className="text-3xl font-extrabold text-blue-600 tabular-nums mt-2">
            {formatFaNumber(Number(data.loanStats.active_loans || 0) + Number(data.loanStats.overdue_loans || 0))}{' '}
            <span className="text-sm font-semibold text-slate-500">جلد</span>
          </div>
          <div className="text-xs font-semibold text-rose-600 mt-1 tabular-nums">
            {formatFaNumber(Number(data.loanStats.overdue_loans || 0))} مورد دارای تاخیر
          </div>
        </div>
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">کل جرایم ثبت‌شده</div>
          <div className="text-3xl font-extrabold text-slate-900 tabular-nums mt-2">
            {formatFaNumber(data.fineStats.total_fines_afn)}{' '}
            <span className="text-sm font-semibold text-slate-500">افغانی</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            وصول‌شده: {formatFaNumber(data.fineStats.collected_afn)} افغانی
          </div>
        </div>
        <div className="card-3d p-6">
          <div className="text-xs font-bold text-slate-500">جرایم معوقه</div>
          <div className="text-3xl font-extrabold text-rose-600 tabular-nums mt-2">
            {formatFaNumber(data.fineStats.unpaid_afn)}{' '}
            <span className="text-sm font-semibold text-slate-500">افغانی</span>
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-3d p-6">
          <h3 className="text-base font-extrabold text-slate-900">موجودی و امانت مخزن بر اساس پوهنځی</h3>
          <p className="text-xs text-slate-500 mt-1 mb-5">مقایسه کل جلدها (خاکستری) با نسخه‌های آزاد موجود (آبی)</p>
          <div className="space-y-4">
            {data.booksByFaculty.map((row) => {
              const totalW = Math.round((Number(row.total_copies) / maxFacultyTotal) * 100);
              const availW = Math.round((Number(row.available_copies) / maxFacultyTotal) * 100);
              return (
                <div key={row.faculty}>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-bold text-slate-800">{row.faculty}</span>
                    <span className="text-slate-600 tabular-nums font-medium">
                      {formatFaNumber(row.available_copies)} آزاد از {formatFaNumber(row.total_copies)} جلد ({formatFaNumber(row.titles)} عنوان)
                    </span>
                  </div>
                  <div className="relative h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div className="absolute inset-y-0 right-0 bg-slate-300 rounded-full" style={{ width: `${totalW}%` }} />
                    <div
                      className="absolute inset-y-0 right-0 bg-gradient-to-l from-blue-600 to-sky-500 rounded-full"
                      style={{ width: `${availW}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card-3d p-6">
          <h3 className="text-base font-extrabold text-slate-900">تحلیل اهداف مراجعه‌کنندگان</h3>
          <p className="text-xs text-slate-500 mt-1 mb-5">فراوانی هدف مراجعه محصلین و اساتید به کتابخانه</p>
          <div className="space-y-4">
            {data.visitorsByPurpose.map((v) => {
              const w = Math.round((Number(v.count) / maxVisitorCount) * 100);
              return (
                <div key={v.purpose}>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-bold text-slate-800">{v.purpose}</span>
                    <span className="text-slate-600 tabular-nums font-medium">{formatFaNumber(v.count)} مراجعه</span>
                  </div>
                  <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-indigo-600 to-blue-500 rounded-full"
                      style={{ width: `${w}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-700 mb-3">وضعیت درخواست‌های رزرو کتاب</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {data.reservationsSummary.map((r) => (
                <div key={r.status} className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl">
                  <div className="text-xs font-medium text-slate-500">{r.status}</div>
                  <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-1">
                    {formatFaNumber(r.count)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
