import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Award,
  Banknote,
  BookOpen,
  CalendarRange,
  Download,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { ReportsData } from '../../types/library.ts';
import {
  addLocalDaysIso,
  formatFaNumber,
  formatShamsiDate,
  getLocalIsoDate,
  gregorianToJalali,
  toFaDigits,
} from '../../utils/format.ts';
import {
  EmptyState,
  MiniStatCard,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

type ReportTab = 'overview' | 'circulation' | 'overdue_fines';

const SHAMSI_MONTH_NAMES = [
  'حمل',
  'ثور',
  'جوزا',
  'سرطان',
  'اسد',
  'سنبله',
  'میزان',
  'عقرب',
  'قوس',
  'جدی',
  'دلو',
  'حوت',
];

function formatShamsiYearMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return toFaDigits(ym);
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!year || !month || month < 1 || month > 12) return toFaDigits(ym);
  if (year < 1700) {
    return `${SHAMSI_MONTH_NAMES[month - 1] ?? ''} ${toFaDigits(year)}`;
  }
  const [jy, jm] = gregorianToJalali(year, month, 15);
  return `${SHAMSI_MONTH_NAMES[jm - 1] ?? ''} ${toFaDigits(jy)}`;
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function isoDaysAgo(days: number): string {
  return addLocalDaysIso(-days);
}

export function ReportsModule() {
  const { activeFacultyNames } = useAppConfig();
  const [data, setData] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState<ReportTab>('overview');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('همه');

  const facultyOptions = useMemo(() => {
    const set = new Set(activeFacultyNames);
    data?.booksByFaculty.forEach((b) => {
      if (b.faculty) set.add(b.faculty);
    });
    return Array.from(set);
  }, [activeFacultyNames, data]);

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);

  const activePreset = useMemo(() => {
    if (!fromDate && !toDate) return 'all';
    const today = getLocalIsoDate();
    if (toDate === today && fromDate === isoDaysAgo(30)) return '30d';
    if (toDate === today && fromDate === isoDaysAgo(90)) return '90d';
    if (toDate === today && fromDate === isoDaysAgo(365)) return '365d';
    return 'custom';
  }, [fromDate, toDate]);

  const loadReports = useCallback(async () => {
    if (dateRangeInvalid) {
      setError('تاریخ شروع گزارش نمی‌تواند بزرگ‌تر از تاریخ پایان باشد.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (facultyFilter && facultyFilter !== 'همه') params.set('faculty', facultyFilter);
      const query = params.toString();
      const res = await apiFetch<ReportsData>(`/api/extended/reports${query ? `?${query}` : ''}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه گزارش‌های تحلیلی');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, facultyFilter, dateRangeInvalid]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  function applyPreset(preset: 'all' | '30d' | '90d' | '365d') {
    const today = getLocalIsoDate();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === '30d') {
      setFromDate(isoDaysAgo(30));
      setToDate(today);
      return;
    }
    if (preset === '90d') {
      setFromDate(isoDaysAgo(90));
      setToDate(today);
      return;
    }
    setFromDate(isoDaysAgo(365));
    setToDate(today);
  }

  function handleExportCsv() {
    if (!data) return;
    const todayTag = getLocalIsoDate();

    if (activeTab === 'overview') {
      downloadCsv(
        `gharjistan-inventory-report-${todayTag}.csv`,
        ['پوهنځی', 'تعداد عنوان', 'کل نسخه‌ها', 'نسخه‌های آزاد', 'نسخه‌های در گردش', 'امانت‌های فعال'],
        data.booksByFaculty.map((row) => [
          row.faculty,
          row.titles,
          row.total_copies,
          row.available_copies,
          row.loaned_copies,
          row.active_loans_count,
        ])
      );
      return;
    }

    if (activeTab === 'circulation') {
      downloadCsv(
        `gharjistan-top-books-members-${todayTag}.csv`,
        ['نوع رکورد', 'نام / عنوان', 'کد / بارکد', 'پوهنځی', 'تعداد امانت', 'جزئیات تکمیلی'],
        [
          ...data.topBorrowedBooks.map((b) => [
            'کتاب پرمخاطب',
            b.title,
            b.barcode,
            b.faculty,
            b.loans_count,
            `رزرو: ${b.reservations_count} | موجود: ${b.available_copies} از ${b.total_copies}`,
          ]),
          ...data.topActiveMembers.map((m) => [
            'عضو فعال',
            m.full_name,
            m.member_code,
            m.faculty,
            m.loans_count,
            `${m.member_type} | امانت جاری: ${m.active_loans_count} | جریمه معوقه: ${m.unpaid_fines_afn} افغانی`,
          ]),
        ]
      );
      return;
    }

    downloadCsv(
      `gharjistan-overdue-fines-${todayTag}.csv`,
      ['نوع پیگیری', 'نام عضو', 'کد عضویت', 'تلفن', 'پوهنځی', 'عنوان کتاب / موضوع', 'مبلغ / برآورد (افغانی)', 'توضیح / تاخیر'],
      [
        ...data.overdueLoansList.map((l) => [
          'امانت تاخیردار',
          l.member_name,
          l.member_code,
          l.member_phone || '—',
          l.member_faculty,
          `${l.book_title} (${l.book_barcode})`,
          l.estimated_fine_afn,
          `${l.days_overdue} روز تاخیر از موعد ${l.due_date}`,
        ]),
        ...data.unpaidFinesList.map((f) => [
          'جریمه معوقه',
          f.member_name,
          f.member_code,
          f.member_phone || '—',
          f.faculty,
          f.book_title,
          f.remaining_afn,
          `کل: ${f.amount_afn} | پرداختی: ${f.paid_amount_afn}`,
        ]),
      ]
    );
  }

  const periodSubtitle = useMemo(() => {
    const parts: string[] = [];
    parts.push(facultyFilter === 'همه' ? 'همه پوهنځی‌ها' : `پوهنځی: ${facultyFilter}`);
    if (fromDate || toDate) {
      parts.push(
        `بازه زمانی: ${fromDate ? formatShamsiDate(fromDate) : 'ابتدا'} تا ${toDate ? formatShamsiDate(toDate) : 'امروز'}`
      );
    } else {
      parts.push('بازه زمانی: کل سوابق ثبت‌شده');
    }
    return parts.join(' · ');
  }, [facultyFilter, fromDate, toDate]);

  const activeTabTitle =
    activeTab === 'overview'
      ? 'گزارش جامع موجودی مخزن و شاخص‌های اجرایی'
      : activeTab === 'circulation'
      ? 'گزارش تحلیلی کتاب‌های پرمخاطب و اعضای فعال'
      : 'گزارش پیگیری امانت‌های تاخیردار و جرایم معوقه';

  if (loading && !data) {
    return <div className="h-80 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />;
  }

  if (!data) {
    return (
      <div className="card-3d p-5 text-sm text-rose-700 bg-rose-50/70 border-rose-200 flex items-center justify-between gap-3">
        <span>{error || 'خطا در بارگذاری گزارش‌ها'}</span>
        <button
          type="button"
          onClick={loadReports}
          data-help="reports.retry"
          className="px-3.5 py-2 text-xs font-bold bg-white border border-rose-200 rounded-xl hover:bg-rose-100 cursor-pointer"
        >
          تلاش مجدد
        </button>
      </div>
    );
  }

  const maxTrendActivity = Math.max(
    1,
    ...data.monthlyTrend.flatMap((m) => [m.loans_count, m.visitors_count])
  );
  const maxVisitorCount = Math.max(1, ...data.visitorsByPurpose.map((v) => Number(v.count)));

  return (
    <div className="space-y-6">
      <PrintLetterhead
        reportTitle={`${data.policy.library_name} — ${activeTabTitle}`}
        subtitle={periodSubtitle}
      />

      {/* Filter & Export Bar */}
      <div className="no-print card-3d p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 ml-1">
              <CalendarRange className="w-4 h-4 text-blue-600" />
              <span>بازه گزارش:</span>
            </span>
            <button
              type="button"
              onClick={() => applyPreset('all')}
              data-help="reports.preset.all"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activePreset === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              همه زمان‌ها
            </button>
            <button
              type="button"
              onClick={() => applyPreset('30d')}
              data-help="reports.preset.30d"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activePreset === '30d'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ۳۰ روز اخیر
            </button>
            <button
              type="button"
              onClick={() => applyPreset('90d')}
              data-help="reports.preset.90d"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activePreset === '90d'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ۹۰ روز اخیر
            </button>
            <button
              type="button"
              onClick={() => applyPreset('365d')}
              data-help="reports.preset.365d"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activePreset === '365d'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              یک‌سال اخیر
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={loadReports}
              disabled={loading}
              data-help="reports.refresh"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>به‌روزرسانی</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              data-help="reports.exportCsv"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-xl hover:bg-emerald-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>خروجی Excel (CSV)</span>
            </button>
            <PrintButton label="چاپ گزارش رسمی A4" helpId="reports.print" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
          <div data-help="reports.fromDate">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">از تاریخ</label>
            <input
              type="date"
              dir="ltr"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            />
            {fromDate && (
              <div className="text-[11px] text-blue-600 font-semibold mt-1 tabular-nums">
                معادل هجری شمسی: {formatShamsiDate(fromDate, true)}
              </div>
            )}
          </div>

          <div data-help="reports.toDate">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">تا تاریخ</label>
            <input
              type="date"
              dir="ltr"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            />
            {toDate && (
              <div className="text-[11px] text-blue-600 font-semibold mt-1 tabular-nums">
                معادل هجری شمسی: {formatShamsiDate(toDate, true)}
              </div>
            )}
          </div>

          <div data-help="reports.facultyFilter">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">فیلتر پوهنځی</label>
            <select
              value={facultyFilter}
              onChange={(e) => setFacultyFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            >
              <option value="همه">همه پوهنځی‌های پوهنتون</option>
              {facultyOptions.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="p-3 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
            {error}
          </div>
        )}
      </div>

      {/* Report Tabs */}
      <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          data-help="reports.tab.overview"
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-blue-600 text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.45)]'
              : 'bg-white text-slate-600 border border-slate-200/80 hover:text-slate-900'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>خلاصه اجرایی و مخزن</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('circulation')}
          data-help="reports.tab.circulation"
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'circulation'
              ? 'bg-blue-600 text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.45)]'
              : 'bg-white text-slate-600 border border-slate-200/80 hover:text-slate-900'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>کتاب‌ها و اعضای برتر</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('overdue_fines')}
          data-help="reports.tab.overdueFines"
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'overdue_fines'
              ? 'bg-blue-600 text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.45)]'
              : 'bg-white text-slate-600 border border-slate-200/80 hover:text-slate-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>تاخیرها و بدهکاران مالی</span>
          {(data.summary.overdueLoans > 0 || data.summary.unpaidFinesAfn > 0) && (
            <span
              className={`px-1.5 py-0.5 text-[10px] rounded-md tabular-nums ${
                activeTab === 'overdue_fines' ? 'bg-white/20 text-white' : 'bg-rose-50 text-rose-700'
              }`}
            >
              {toFaDigits(data.overdueLoansList.length + data.unpaidFinesList.length)}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: EXECUTIVE OVERVIEW & INVENTORY */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MiniStatCard
              label="کل نسخه‌های مخزن"
              value={`${formatFaNumber(data.summary.totalCopies)} جلد`}
              icon={BookOpen}
              tone="blue"
              helpId="reports.stat.totalCopies"
            />
            <MiniStatCard
              label="اعضای رسمی فعال"
              value={`${formatFaNumber(data.summary.activeMembers)} از ${formatFaNumber(data.summary.totalMembers)}`}
              icon={Users}
              tone="emerald"
              helpId="reports.stat.activeMembers"
            />
            <MiniStatCard
              label="کل گردش امانت (دوره)"
              value={`${formatFaNumber(data.summary.totalLoans)} فقره`}
              icon={ArrowRightLeft}
              tone="indigo"
              helpId="reports.stat.totalLoans"
            />
            <MiniStatCard
              label="معوقات مالی جرایم"
              value={`${formatFaNumber(data.summary.unpaidFinesAfn)} افغانی`}
              icon={Banknote}
              tone="rose"
              helpId="reports.stat.unpaidFines"
            />
          </div>

          {/* Faculty Inventory Table */}
          <div data-help="reports.panel.facultyInventory" className="card-3d overflow-hidden print-clean">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">توزیع موجودی و بهره‌برداری مخزن بر اساس پوهنځی</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  مقایسه تعداد عناوین، کل نسخه‌ها، موجودی آزاد و امانت‌های فعال هر پوهنځی
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-600 tabular-nums">
                مجموع مراجعین ثبت‌شده در بازه: {formatFaNumber(data.summary.totalVisitors)} نفر
              </div>
            </div>

            {data.booksByFaculty.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 text-center">داده‌ای برای پوهنځی انتخاب‌شده یافت نشد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                      <th className="py-3.5 px-5 font-bold">پوهنځی</th>
                      <th className="py-3.5 px-5 font-bold">عناوین کتاب</th>
                      <th className="py-3.5 px-5 font-bold">کل نسخه‌ها</th>
                      <th className="py-3.5 px-5 font-bold">نسخه‌های آزاد</th>
                      <th className="py-3.5 px-5 font-bold">در گردش / امانت</th>
                      <th className="py-3.5 px-5 font-bold">نرخ بهره‌برداری</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.booksByFaculty.map((row) => {
                      const total = Math.max(1, Number(row.total_copies));
                      const utilization = Math.round((Number(row.loaned_copies) / total) * 100);
                      return (
                        <tr key={row.faculty} className="hover:bg-blue-50/30 transition-colors">
                          <td className="py-3.5 px-5 font-bold text-slate-900">{row.faculty}</td>
                          <td className="py-3.5 px-5 tabular-nums text-slate-700">{formatFaNumber(row.titles)}</td>
                          <td className="py-3.5 px-5 tabular-nums font-bold text-slate-900">
                            {formatFaNumber(row.total_copies)}
                          </td>
                          <td className="py-3.5 px-5 tabular-nums text-emerald-700 font-semibold">
                            {formatFaNumber(row.available_copies)}
                          </td>
                          <td className="py-3.5 px-5 tabular-nums text-blue-700 font-semibold">
                            {formatFaNumber(row.loaned_copies)}
                          </td>
                          <td className="py-3.5 px-5 w-48">
                            <div className="flex items-center gap-2.5">
                              <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-l from-blue-600 to-sky-500 rounded-full"
                                  style={{ width: `${Math.min(100, utilization)}%` }}
                                />
                              </div>
                              <span className="text-xs font-bold tabular-nums text-slate-700 w-9 text-left">
                                {toFaDigits(utilization)}٪
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50/90 border-t border-slate-200 font-extrabold text-slate-900 tabular-nums">
                      <td className="py-3.5 px-5">جمع کل</td>
                      <td className="py-3.5 px-5">{formatFaNumber(data.summary.totalTitles)}</td>
                      <td className="py-3.5 px-5">{formatFaNumber(data.summary.totalCopies)}</td>
                      <td className="py-3.5 px-5 text-emerald-700">{formatFaNumber(data.summary.availableCopies)}</td>
                      <td className="py-3.5 px-5 text-blue-700">{formatFaNumber(data.summary.loanedCopies)}</td>
                      <td className="py-3.5 px-5 text-xs text-slate-500">
                        رزرو در انتظار: {formatFaNumber(data.summary.waitingReservations)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Monthly Trend & Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div data-help="reports.panel.monthlyTrend" className="card-3d p-6">
              <h3 className="text-base font-extrabold text-slate-900">روند ماهانه گردش امانت و مراجعین</h3>
              <p className="text-xs text-slate-500 mt-1 mb-5">مقایسه ماهانه تعداد امانت‌ها (آبی) و مراجعین سالن مطالعه (سبز)</p>

              {data.monthlyTrend.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">در این بازه زمانی داده‌ای ثبت نشده است.</div>
              ) : (
                <div className="space-y-4">
                  {data.monthlyTrend.map((m) => {
                    const loanW = Math.round((m.loans_count / maxTrendActivity) * 100);
                    const visitW = Math.round((m.visitors_count / maxTrendActivity) * 100);
                    return (
                      <div key={m.month} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800">{formatShamsiYearMonth(m.month)}</span>
                          <span className="text-slate-600 tabular-nums">
                            {formatFaNumber(m.loans_count)} امانت · {formatFaNumber(m.visitors_count)} مراجعه
                            {m.fines_afn > 0 ? ` · ${formatFaNumber(m.fines_afn)} افغانی جریمه` : ''}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${Math.max(m.loans_count > 0 ? 4 : 0, loanW)}%` }}
                            />
                          </div>
                          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 rounded-full"
                              style={{ width: `${Math.max(m.visitors_count > 0 ? 4 : 0, visitW)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div data-help="reports.panel.visitorsAndBreakdown" className="card-3d p-6 space-y-6">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">تحلیل اهداف مراجعه‌کنندگان</h3>
                <p className="text-xs text-slate-500 mt-1 mb-4">سهم هر هدف مراجعه در بازه انتخاب‌شده</p>
                {data.visitorsByPurpose.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">مراجعه‌ای در این بازه ثبت نشده است.</div>
                ) : (
                  <div className="space-y-3">
                    {data.visitorsByPurpose.map((v) => {
                      const w = Math.round((Number(v.count) / maxVisitorCount) * 100);
                      return (
                        <div key={v.purpose}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="font-bold text-slate-800">{v.purpose}</span>
                            <span className="text-slate-600 tabular-nums font-semibold">
                              {formatFaNumber(v.count)} مراجعه
                            </span>
                          </div>
                          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-l from-indigo-600 to-blue-500 rounded-full"
                              style={{ width: `${w}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 grid grid-cols-2 gap-4">
                <div>
                  <h4 className="text-xs font-bold text-slate-700 mb-2.5">ترکیب اعضای کتابخانه</h4>
                  <div className="space-y-2">
                    {data.membersByType.map((mt) => (
                      <div
                        key={mt.member_type}
                        className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-xl text-xs"
                      >
                        <span className="font-semibold text-slate-700">{mt.member_type}</span>
                        <span className="font-extrabold text-slate-900 tabular-nums">{formatFaNumber(mt.count)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-700 mb-2.5">وضعیت صف رزرواسیون</h4>
                  <div className="space-y-2">
                    {data.reservationsSummary.length === 0 ? (
                      <div className="text-xs text-slate-400">موردی نیست</div>
                    ) : (
                      data.reservationsSummary.map((r) => (
                        <div
                          key={r.status}
                          className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-xl text-xs"
                        >
                          <span className="font-semibold text-slate-700">{r.status}</span>
                          <span className="font-extrabold text-slate-900 tabular-nums">{formatFaNumber(r.count)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TOP BORROWED BOOKS & ACTIVE MEMBERS */}
      {activeTab === 'circulation' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div data-help="reports.panel.topBooks" className="card-3d overflow-hidden print-clean">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">۱۰ کتاب پرمخاطب و پرتقاضا</h3>
              <p className="text-xs text-slate-500 mt-0.5">بر اساس بیشترین تعداد امانت و تقاضای رزرو در کتابخانه</p>
            </div>

            {data.topBorrowedBooks.length === 0 ? (
              <div className="p-6">
                <EmptyState title="داده‌ای موجود نیست" description="کتابی در این بازه و پوهنځی به امانت نرفته است." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                      <th className="py-3 px-4 font-bold">رتبه</th>
                      <th className="py-3 px-4 font-bold">کتاب</th>
                      <th className="py-3 px-4 font-bold">دفعات امانت</th>
                      <th className="py-3 px-4 font-bold">موجودی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.topBorrowedBooks.map((b, idx) => (
                      <tr key={b.id} className="hover:bg-blue-50/30">
                        <td className="py-3.5 px-4 font-extrabold tabular-nums text-blue-600">
                          #{toFaDigits(idx + 1)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{b.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono-code">{b.barcode}</span> · {b.faculty}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <span className="font-extrabold text-slate-900">{formatFaNumber(b.loans_count)}</span>{' '}
                          <span className="text-xs text-slate-500">بار</span>
                          {b.reservations_count > 0 && (
                            <div className="text-[11px] text-amber-700 font-semibold">
                              {toFaDigits(b.reservations_count)} رزرو
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold tabular-nums text-slate-700">
                          {toFaDigits(b.available_copies)} از {toFaDigits(b.total_copies)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div data-help="reports.panel.topMembers" className="card-3d overflow-hidden print-clean">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">۱۰ عضو فعال و کتاب‌خوان برتر</h3>
              <p className="text-xs text-slate-500 mt-0.5">اعضای دارای بیشترین تعداد امانت ثبت‌شده</p>
            </div>

            {data.topActiveMembers.length === 0 ? (
              <div className="p-6">
                <EmptyState title="داده‌ای موجود نیست" description="عضوی در این فیلتر یافت نشد." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                      <th className="py-3 px-4 font-bold">رتبه</th>
                      <th className="py-3 px-4 font-bold">عضو کتابخانه</th>
                      <th className="py-3 px-4 font-bold">کل امانت‌ها</th>
                      <th className="py-3 px-4 font-bold">وضعیت فعلی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.topActiveMembers.map((m, idx) => (
                      <tr key={m.id} className="hover:bg-blue-50/30">
                        <td className="py-3.5 px-4 font-extrabold tabular-nums text-emerald-600">
                          #{toFaDigits(idx + 1)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <PersonAvatar name={m.full_name} tone="blue" />
                            <div>
                              <div className="font-bold text-slate-900">{m.full_name}</div>
                              <div className="text-xs text-slate-500 mt-0.5">
                                <span className="font-mono-code">{m.member_code}</span> · {m.faculty}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <span className="font-extrabold text-slate-900">{formatFaNumber(m.loans_count)}</span>{' '}
                          <span className="text-xs text-slate-500">جلد</span>
                        </td>
                        <td className="py-3.5 px-4 text-xs tabular-nums">
                          <div className="font-semibold text-blue-700">{toFaDigits(m.active_loans_count)} امانت جاری</div>
                          {m.unpaid_fines_afn > 0 ? (
                            <div className="text-[11px] font-bold text-rose-600">
                              بدهی: {formatFaNumber(m.unpaid_fines_afn)} افغانی
                            </div>
                          ) : (
                            <div className="text-[11px] text-emerald-600 font-semibold">حساب مالی صاف</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: OVERDUE LOANS & UNPAID FINES FOLLOW-UP */}
      {activeTab === 'overdue_fines' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div data-help="reports.finesStat.total" className="card-3d p-5">
              <div className="text-xs font-bold text-slate-500">کل جرایم ثبت‌شده</div>
              <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1.5">
                {formatFaNumber(data.summary.totalFinesAfn)} <span className="text-xs text-slate-500">افغانی</span>
              </div>
            </div>
            <div data-help="reports.finesStat.collected" className="card-3d p-5">
              <div className="text-xs font-bold text-slate-500">مجموع وصول‌شده</div>
              <div className="text-2xl font-extrabold text-emerald-600 tabular-nums mt-1.5">
                {formatFaNumber(data.summary.collectedFinesAfn)} <span className="text-xs text-slate-500">افغانی</span>
              </div>
            </div>
            <div data-help="reports.finesStat.unpaid" className="card-3d p-5">
              <div className="text-xs font-bold text-slate-500">معوقه پرداخت‌نشده</div>
              <div className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1.5">
                {formatFaNumber(data.summary.unpaidFinesAfn)} <span className="text-xs text-slate-500">افغانی</span>
              </div>
            </div>
            <div data-help="reports.finesStat.waived" className="card-3d p-5">
              <div className="text-xs font-bold text-slate-500">بخشوده‌شده با مجوز مدیر</div>
              <div className="text-2xl font-extrabold text-blue-600 tabular-nums mt-1.5">
                {formatFaNumber(data.summary.waivedFinesAfn)} <span className="text-xs text-slate-500">افغانی</span>
              </div>
            </div>
          </div>

          <div data-help="reports.panel.overdueLoans" className="card-3d overflow-hidden print-clean">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">فهرست امانت‌های تاخیردار نیازمند پیگیری</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                نرخ جریمه محاسباتی بر اساس تنظیمات فعلی: {formatFaNumber(data.policy.daily_fine_afn)} افغانی به‌ازای هر روز
              </p>
            </div>
            {data.overdueLoansList.length === 0 ? (
              <div className="p-6 text-sm text-emerald-700 font-semibold text-center">
                هیچ امانت تاخیردار فعالی در این فیلتر وجود ندارد.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                      <th className="py-3 px-5 font-bold">امانت‌گیرنده و تماس</th>
                      <th className="py-3 px-5 font-bold">کتاب</th>
                      <th className="py-3 px-5 font-bold">موعد بازگشت</th>
                      <th className="py-3 px-5 font-bold">مدت تاخیر</th>
                      <th className="py-3 px-5 font-bold">برآورد جریمه</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.overdueLoansList.map((l) => (
                      <tr key={l.id} className="hover:bg-rose-50/30">
                        <td className="py-3.5 px-5">
                          <div className="font-bold text-slate-900">{l.member_name}</div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            <span className="font-mono-code">{l.member_code}</span> · {l.member_faculty}
                            {l.member_phone ? ` · ${l.member_phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="font-semibold text-slate-800">{l.book_title}</div>
                          <div className="text-xs font-mono-code text-slate-400">{l.book_barcode}</div>
                        </td>
                        <td className="py-3.5 px-5 text-xs tabular-nums text-slate-600">
                          {formatShamsiDate(l.due_date)}
                        </td>
                        <td className="py-3.5 px-5">
                          <StatusIndicator label={`${toFaDigits(l.days_overdue)} روز تاخیر`} tone="danger" />
                        </td>
                        <td className="py-3.5 px-5 font-extrabold text-rose-600 tabular-nums">
                          {formatFaNumber(l.estimated_fine_afn)} افغانی
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div data-help="reports.panel.unpaidFines" className="card-3d overflow-hidden print-clean">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">پرونده‌های جرایم معوقه (پرداخت‌نشده)</h3>
              <p className="text-xs text-slate-500 mt-0.5">بدهی‌های ثبت‌شده مالی که هنوز به‌طور کامل تسویه نشده‌اند</p>
            </div>
            {data.unpaidFinesList.length === 0 ? (
              <div className="p-6 text-sm text-emerald-700 font-semibold text-center">
                تمام جرایم ثبت‌شده در این فیلتر تسویه یا بخشوده شده‌اند.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead>
                    <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                      <th className="py-3 px-5 font-bold">عضو کتابخانه</th>
                      <th className="py-3 px-5 font-bold">کتاب / موضوع</th>
                      <th className="py-3 px-5 font-bold">مبلغ کل</th>
                      <th className="py-3 px-5 font-bold">پرداخت‌شده</th>
                      <th className="py-3 px-5 font-bold">باقی‌مانده</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.unpaidFinesList.map((f) => (
                      <tr key={f.id} className="hover:bg-amber-50/30">
                        <td className="py-3.5 px-5">
                          <div className="font-bold text-slate-900">{f.member_name}</div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            <span className="font-mono-code">{f.member_code}</span> · {f.faculty}
                            {f.member_phone ? ` · ${f.member_phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="font-semibold text-slate-800">{f.book_title}</div>
                          {f.notes && <div className="text-[11px] text-slate-500 mt-0.5">{f.notes}</div>}
                        </td>
                        <td className="py-3.5 px-5 tabular-nums text-slate-700 font-semibold">
                          {formatFaNumber(f.amount_afn)} افغانی
                        </td>
                        <td className="py-3.5 px-5 tabular-nums text-emerald-700 font-semibold">
                          {formatFaNumber(f.paid_amount_afn)} افغانی
                        </td>
                        <td className="py-3.5 px-5 tabular-nums font-extrabold text-rose-600">
                          {formatFaNumber(f.remaining_afn)} افغانی
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Official Print Signature Block */}
      <div className="hidden print:grid grid-cols-2 gap-12 mt-12 pt-6 text-xs text-slate-700 text-center">
        <div className="border-t border-dashed border-slate-400 pt-2">تهیه و تنظیم: مدیریت کتابخانه مرکزی</div>
        <div className="border-t border-dashed border-slate-400 pt-2">ملاحظه و تایید: معاونت علمی / ریاست پوهنتون غرجستان</div>
      </div>
    </div>
  );
}
