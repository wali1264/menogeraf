import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Banknote,
  BookCheck,
  BookMarked,
  BookOpen,
  CalendarClock,
  Clock,
  Eye,
  UserCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import type { CoreDashboardData, ModuleId, SessionUser } from '../../types/library.ts';
import { formatFaNumber, formatShamsiDate, toFaDigits } from '../../utils/format.ts';
import { MiniStatCard, PersonAvatar, PrintLetterhead, StatusIndicator } from '../../components/common/UiPrimitives.tsx';

export function DashboardModule({
  currentUser,
  onNavigate,
}: {
  currentUser: SessionUser;
  onNavigate: (module: ModuleId) => void;
}) {
  const allowedSet = new Set<ModuleId>(currentUser.allowedModules || ['dashboard']);
  const canNav = (mod: ModuleId) => allowedSet.has(mod);
  const [data, setData] = useState<CoreDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<CoreDashboardData>('/api/dashboard/core')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'خطا در بارگذاری داشبورد');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-36 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-80 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
          <div className="lg:col-span-5 h-80 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="card-3d p-6 text-sm text-rose-700 bg-rose-50/70 border-rose-200">
        {error || 'امکان دریافت اطلاعات پیشخوان وجود ندارد.'}
      </div>
    );
  }

  const { stats, todayShifts, priorityReservations, facultyBreakdown, recentVisitors, overdueLoansPreview = [] } = data;
  const maxFacultyCopies = Math.max(1, ...facultyBreakdown.map((f) => Number(f.copies_count || 0)));

  const kpiCards: Array<{
    title: string;
    value: string;
    subtext: string;
    target: ModuleId;
    helpId: string;
    icon: typeof BookOpen;
    iconBg: string;
    dotColor: string;
  }> = [
    {
      title: 'مجموع کتاب‌های مخزن',
      value: formatFaNumber(stats.totalCopies),
      subtext: `${formatFaNumber(stats.totalTitles)} عنوان ثبت‌شده`,
      target: 'books',
      helpId: 'dashboard.kpi.totalBooks',
      icon: BookOpen,
      iconBg: 'bg-emerald-50 text-emerald-600',
      dotColor: 'text-emerald-600',
    },
    {
      title: 'نسخه‌های آزاد قابل تحویل',
      value: formatFaNumber(stats.availableCopies),
      subtext: `از مجموع ${formatFaNumber(stats.totalCopies)} جلد`,
      target: 'books',
      helpId: 'dashboard.kpi.availableBooks',
      icon: BookCheck,
      iconBg: 'bg-blue-50 text-blue-600',
      dotColor: 'text-blue-600',
    },
    {
      title: 'صف رزرو کتاب‌ها',
      value: formatFaNumber(stats.waitingReservations + stats.readyReservations),
      subtext: `${toFaDigits(stats.readyReservations)} آماده تحویل · ${toFaDigits(stats.waitingReservations)} در صف`,
      target: 'reservations',
      helpId: 'dashboard.kpi.reservations',
      icon: BookMarked,
      iconBg: 'bg-amber-50 text-amber-600',
      dotColor: 'text-amber-600',
    },
    {
      title: 'مراجعه‌کنندگان امروز',
      value: formatFaNumber(stats.todayVisitors),
      subtext: `${toFaDigits(stats.currentlyInside)} نفر هم‌اکنون در سالن`,
      target: 'visitors',
      helpId: 'dashboard.kpi.visitors',
      icon: UserCheck,
      iconBg: 'bg-rose-50 text-rose-600',
      dotColor: 'text-rose-600',
    },
    {
      title: 'شیفت‌های فعال امروز',
      value: formatFaNumber(stats.todayShiftsCount),
      subtext: 'نوبت‌کاری صبح و بعدازظهر',
      target: 'shifts',
      helpId: 'dashboard.kpi.shifts',
      icon: CalendarClock,
      iconBg: 'bg-teal-50 text-teal-600',
      dotColor: 'text-teal-600',
    },
    {
      title: 'کادر و کارمندان فعال',
      value: formatFaNumber(stats.activeEmployees),
      subtext: `از مجموع ${toFaDigits(stats.totalEmployees)} پرونده پرسنلی`,
      target: 'employees',
      helpId: 'dashboard.kpi.employees',
      icon: Users,
      iconBg: 'bg-indigo-50 text-indigo-600',
      dotColor: 'text-indigo-600',
    },
  ];

  const visibleKpiCards = kpiCards.filter((card) => canNav(card.target));
  const showMembersMini = canNav('members');
  const showLoansMini = canNav('loans');
  const showFinesMini = canNav('fines');
  const hasAnyMini = showMembersMini || showLoansMini || showFinesMini;
  const hasAnyPanel =
    (showLoansMini && overdueLoansPreview.length > 0) ||
    canNav('reservations') ||
    canNav('shifts') ||
    canNav('books') ||
    canNav('visitors');

  return (
    <div className="space-y-6">
      <PrintLetterhead reportTitle="خلاصه وضعیت عملیاتی و پیشخوان مدیریتی کتابخانه مرکزی" />

      {visibleKpiCards.length === 0 && !hasAnyMini && !hasAnyPanel && (
        <div className="card-3d p-8 text-center space-y-2">
          <h2 className="text-base font-extrabold text-slate-900">خوش آمدید، {currentUser.fullName}</h2>
          <p className="text-sm text-slate-600 leading-6">
            حساب کاربری شما با دسترسی محدود تنظیم شده است. برای مشاهده آمار بخش‌های تخصصی، از مدیریت کتابخانه درخواست فعال‌سازی بخش‌های مورد نیاز را بنمایید.
          </p>
        </div>
      )}

      {/* Core 3D KPI Grid (3x2 Spacious Cards) */}
      {visibleKpiCards.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleKpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                data-help={card.helpId}
                onClick={() => onNavigate(card.target)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onNavigate(card.target);
                }}
                className="card-3d card-3d-interactive cursor-pointer p-6 flex flex-col justify-between min-h-[148px]"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="text-sm font-bold text-slate-700">{card.title}</span>
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${card.iconBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                </div>

                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <div className={`text-3xl font-extrabold tabular-nums tracking-tight ${card.dotColor}`}>
                      {card.value}
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-1 tabular-nums">{card.subtext}</div>
                  </div>
                  <span
                    className="no-print w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center text-slate-400 hover:text-blue-600 hover:border-blue-200 transition-colors"
                    aria-hidden="true"
                  >
                    <Eye className="w-4 h-4" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Integrated Circulation, Members & Fines Strip */}
      {hasAnyMini && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {showMembersMini && (
            <MiniStatCard
              label="اعضای رسمی فعال"
              value={stats.activeMembers ?? 0}
              icon={UserCog}
              tone="blue"
              helpId="dashboard.mini.members"
              onClick={() => onNavigate('members')}
            />
          )}
          {showLoansMini && (
            <>
              <MiniStatCard
                label="امانت‌های جاری"
                value={stats.activeLoans ?? 0}
                icon={ArrowRightLeft}
                tone="indigo"
                helpId="dashboard.mini.activeLoans"
                onClick={() => onNavigate('loans')}
              />
              <MiniStatCard
                label="امانت‌های تاخیردار"
                value={stats.overdueLoans ?? 0}
                icon={AlertTriangle}
                tone="amber"
                helpId="dashboard.mini.overdueLoans"
                onClick={() => onNavigate('loans')}
              />
            </>
          )}
          {showFinesMini && (
            <MiniStatCard
              label="جرایم معوقه (افغانی)"
              value={stats.unpaidFinesAfn ?? 0}
              icon={Banknote}
              tone="rose"
              helpId="dashboard.mini.unpaidFines"
              onClick={() => onNavigate('fines')}
            />
          )}
        </div>
      )}

      {/* Main Operational 3D Workspace */}
      {((showLoansMini && overdueLoansPreview.length > 0) ||
        canNav('reservations') ||
        canNav('shifts') ||
        canNav('books')) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Priority Reservation Queue + Overdue Alerts */}
          {((showLoansMini && overdueLoansPreview.length > 0) || canNav('reservations')) && (
            <div className="lg:col-span-7 space-y-6">
              {showLoansMini && overdueLoansPreview.length > 0 && (
                <div data-help="dashboard.overduePanel" className="card-3d p-6 border-rose-200/80 bg-rose-50/30">
                  <div className="flex items-center justify-between pb-3 border-b border-rose-200/60">
                    <div>
                      <h2 className="text-base font-extrabold text-rose-900">هشدارهای فوری تاخیر بازگشت کتاب</h2>
                      <p className="text-xs text-rose-700 mt-0.5">کتب نیازمند پیگیری تماس و بازگردانی به مخزن</p>
                    </div>
                    <button
                      type="button"
                      data-help="dashboard.btn.goLoans"
                      onClick={() => onNavigate('loans')}
                      className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                    >
                      <span>پیگیری امانت‌ها</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="divide-y divide-rose-100 mt-2">
                    {overdueLoansPreview.map((loan) => (
                      <div key={loan.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">{loan.book_title}</div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {loan.member_name} (<span className="font-mono-code">{loan.member_code}</span>) ·{' '}
                            <span className="font-mono-code">{loan.book_barcode}</span>
                          </div>
                        </div>
                        <StatusIndicator label={`موعد: ${formatShamsiDate(loan.due_date)}`} tone="danger" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {canNav('reservations') && (
                <div data-help="dashboard.reservationsPanel" className="card-3d p-6">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">اولویت صف رزرو کتاب‌ها</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        متقاضیان آماده تحویل و نوبت‌های در صف انتظار بازگشت کتاب
                      </p>
                    </div>
                    <button
                      type="button"
                      data-help="dashboard.btn.goReservations"
                      onClick={() => onNavigate('reservations')}
                      className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-colors cursor-pointer"
                    >
                      <span>مدیریت صف</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {priorityReservations.length === 0 ? (
                    <p className="text-sm text-slate-500 py-12 text-center">
                      هم‌اکنون درخواست رزرو فعالی در صف انتظار ثبت نشده است.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 mt-2">
                      {priorityReservations.map((res) => (
                        <div key={res.id} className="py-3.5 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <PersonAvatar name={res.requester_name} tone={res.status === 'آماده تحویل' ? 'emerald' : 'amber'} />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 truncate">{res.book_title}</div>
                              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                <span className="font-medium text-slate-700">{res.requester_name}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-code">{res.requester_code}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums font-semibold">نوبت {toFaDigits(res.priority_number)}</span>
                              </div>
                            </div>
                          </div>
                          <StatusIndicator
                            label={res.status}
                            tone={res.status === 'آماده تحویل' ? 'success' : 'warning'}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Today's Shifts + Faculty Breakdown */}
          {(canNav('shifts') || canNav('books')) && (
            <div className="lg:col-span-5 space-y-6">
              {canNav('shifts') && (
                <div data-help="dashboard.shiftsPanel" className="card-3d p-6">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">شیفت‌های فعال امروز</h2>
                      <p className="text-xs text-slate-500 mt-1">کادر حاضر در سالن مطالعه و میز امانت</p>
                    </div>
                    <button
                      type="button"
                      data-help="dashboard.btn.goShifts"
                      onClick={() => onNavigate('shifts')}
                      className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-colors cursor-pointer"
                    >
                      <span>جدول شیفت‌ها</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {todayShifts.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">برای امروز شیفتی ثبت نشده است.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 mt-2">
                      {todayShifts.map((shift) => (
                        <div key={shift.id} className="py-3.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <PersonAvatar name={shift.employee_name} tone="blue" />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 truncate">{shift.employee_name}</div>
                              <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span className="tabular-nums">
                                  {toFaDigits(shift.start_time)} تا {toFaDigits(shift.end_time)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{shift.hall_name}</span>
                              </div>
                            </div>
                          </div>
                          <StatusIndicator
                            label={shift.status}
                            tone={
                              shift.status === 'در حال اجرا'
                                ? 'info'
                                : shift.status === 'تکمیل‌شده'
                                ? 'success'
                                : 'neutral'
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {canNav('books') && (
                <div data-help="dashboard.facultyPanel" className="card-3d p-6">
                  <h2 className="text-base font-extrabold text-slate-900">توزیع منابع بر اساس پوهنځی</h2>
                  <p className="text-xs text-slate-500 mt-1 mb-5">تعداد جلدهای ثبت‌شده در مخزن</p>
                  {facultyBreakdown.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">هنوز کتابی در مخزن ثبت نشده است.</p>
                  ) : (
                    <div className="space-y-3.5">
                      {facultyBreakdown.map((item) => {
                        const pct = Math.round((Number(item.copies_count) / maxFacultyCopies) * 100);
                        return (
                          <div key={item.faculty}>
                            <div className="flex items-center justify-between text-xs mb-1.5">
                              <span className="font-semibold text-slate-700">{item.faculty}</span>
                              <span className="text-slate-500 tabular-nums font-medium">
                                {formatFaNumber(Number(item.copies_count))} جلد ({formatFaNumber(Number(item.titles_count))} عنوان)
                              </span>
                            </div>
                            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-l from-blue-600 to-sky-500 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Recent Visitors Table */}
      {canNav('visitors') && (
        <div data-help="dashboard.visitorsPanel" className="card-3d p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">آخرین مراجعه‌کنندگان ثبت‌شده</h2>
              <p className="text-xs text-slate-500 mt-1">گزارش لحظه‌ای ورود و خروج محصلین و اساتید</p>
            </div>
            <button
              type="button"
              data-help="dashboard.btn.goVisitors"
              onClick={() => onNavigate('visitors')}
              className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-colors cursor-pointer"
            >
              <span>{currentUser.permissions.create ? 'ثبت ورود جدید' : 'مشاهده مراجعین'}</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentVisitors.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">تاکنون مراجعه‌کننده‌ای در سالن مطالعه ثبت نشده است.</p>
          ) : (
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 border-b border-slate-200/80">
                    <th className="py-3 font-bold">مراجعه‌کننده</th>
                    <th className="py-3 font-bold">نقش / پوهنځی</th>
                    <th className="py-3 font-bold">هدف مراجعه</th>
                    <th className="py-3 font-bold">ساعت ورود</th>
                    <th className="py-3 font-bold">وضعیت حضور</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentVisitors.map((v) => (
                    <tr key={v.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-3.5">
                        <div className="flex items-center gap-3">
                          <PersonAvatar name={v.full_name} tone={v.check_out_time ? 'slate' : 'blue'} />
                          <span className="font-semibold text-slate-900">{v.full_name}</span>
                        </div>
                      </td>
                      <td className="py-3.5 text-xs text-slate-600 font-medium">
                        {v.visitor_type} · {v.faculty}
                      </td>
                      <td className="py-3.5 text-xs text-slate-700 font-medium">{v.purpose}</td>
                      <td className="py-3.5 text-xs font-semibold text-slate-700 tabular-nums">
                        {toFaDigits(v.check_in_time)}
                      </td>
                      <td className="py-3.5">
                        <StatusIndicator
                          label={v.check_out_time ? `خروج ${toFaDigits(v.check_out_time)}` : 'حاضر در سالن'}
                          tone={v.check_out_time ? 'neutral' : 'info'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
