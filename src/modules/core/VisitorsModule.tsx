import React, { useEffect, useMemo, useState } from 'react';
import { DoorOpen, LogOut, Search, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { FACULTIES } from '../../config/modules.ts';
import { apiFetch } from '../../services/api.ts';
import type { SessionUser, Visitor } from '../../types/library.ts';
import { formatShamsiDate, getLocalIsoDate, toEnDigits, toFaDigits } from '../../utils/format.ts';
import {
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

export function VisitorsModule({ currentUser }: { currentUser: SessionUser }) {
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [todayIso, setTodayIso] = useState(() => getLocalIsoDate());
  const [loading, setLoading] = useState(true);
  const [closingStale, setClosingStale] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'inside' | 'left'>('all');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: '',
    visitor_code: '',
    visitor_type: 'محصل' as Visitor['visitor_type'],
    faculty: FACULTIES[0] as string,
    purpose: 'مطالعه سالن' as Visitor['purpose'],
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  async function loadVisitors() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ visitors: Visitor[]; today?: string }>('/api/visitors');
      setVisitors(data.visitors);
      if (data.today) setTodayIso(data.today);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری لیست مراجعه‌کنندگان');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadVisitors();
  }, []);

  const stats = useMemo(() => {
    const insideToday = visitors.filter((v) => !v.check_out_time && v.visit_date === todayIso).length;
    const staleOpen = visitors.filter((v) => !v.check_out_time && v.visit_date < todayIso).length;
    const left = visitors.filter((v) => Boolean(v.check_out_time)).length;
    return { total: visitors.length, insideToday, staleOpen, left };
  }, [visitors, todayIso]);

  const filteredVisitors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visitors.filter((v) => {
      if (filterMode === 'inside' && (v.check_out_time || v.visit_date !== todayIso)) return false;
      if (filterMode === 'left' && !v.check_out_time) return false;
      if (!q) return true;
      return (
        v.full_name.toLowerCase().includes(q) ||
        v.visitor_code.toLowerCase().includes(q) ||
        v.faculty.toLowerCase().includes(q) ||
        v.purpose.toLowerCase().includes(q)
      );
    });
  }, [visitors, search, filterMode, todayIso]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiFetch('/api/visitors', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setModalOpen(false);
      setForm({
        full_name: '',
        visitor_code: '',
        visitor_type: 'محصل',
        faculty: FACULTIES[0],
        purpose: 'مطالعه سالن',
        notes: '',
      });
      await loadVisitors();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت ورود مراجعه‌کننده');
    } finally {
      setSaving(false);
    }
  }

  async function handleCheckout(id: number) {
    try {
      await apiFetch(`/api/visitors/${id}/checkout`, { method: 'PATCH', body: JSON.stringify({}) });
      await loadVisitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت خروج');
    }
  }

  async function handleCloseStale() {
    setClosingStale(true);
    setError('');
    try {
      await apiFetch('/api/visitors/close-stale', { method: 'PATCH', body: JSON.stringify({}) });
      await loadVisitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بستن مراجعات باز قبلی');
    } finally {
      setClosingStale(false);
    }
  }

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/visitors/${id}`, { method: 'DELETE' });
      await loadVisitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف رکورد');
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        reportTitle="دفتر ثبت مراجعه‌کنندگان سالن مطالعه"
        subtitle={`نمایش: ${filterMode === 'inside' ? 'حاضرین امروز در سالن' : filterMode === 'left' ? 'خارج‌شدگان' : 'همه مراجعین'} · تعداد رکوردها: ${toFaDigits(filteredVisitors.length)}`}
      />

      {/* Clickable 3D Stat Cards */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MiniStatCard
          label="کل مراجعه‌کنندگان"
          value={stats.total}
          icon={Users}
          tone="blue"
          helpId="visitors.stat.total"
          active={filterMode === 'all'}
          onClick={() => setFilterMode('all')}
        />
        <MiniStatCard
          label="حاضر در سالن (امروز)"
          value={stats.insideToday}
          icon={UserCheck}
          tone="emerald"
          helpId="visitors.stat.inside"
          active={filterMode === 'inside'}
          onClick={() => setFilterMode('inside')}
        />
        <MiniStatCard
          label="خارج‌شده"
          value={stats.left}
          icon={DoorOpen}
          tone="slate"
          helpId="visitors.stat.left"
          active={filterMode === 'left'}
          onClick={() => setFilterMode('left')}
        />
      </div>

      {/* Minimal Instant Search Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-help="visitors.search"
            value={search}
            onChange={(e) => setSearch(toEnDigits(e.target.value))}
            placeholder="جست‌وجوی آنی نام مراجعه‌کننده، آی‌دی یا پوهنځی..."
            className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <PrintButton label="چاپ لیست" />
          <button
            type="button"
            data-help="visitors.btn.create"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>ثبت ورود</span>
          </button>
        </div>
      </div>

      {stats.staleOpen > 0 && (
        <div className="no-print card-3d p-3.5 flex flex-wrap items-center justify-between gap-3 bg-amber-50/85 border-amber-200 text-xs text-amber-950">
          <span className="font-semibold">
            {toFaDigits(stats.staleOpen)} رکورد مراجعه‌کننده از روزهای گذشته بدون ساعت خروج باقی مانده است.
          </span>
          <button
            type="button"
            data-help="visitors.btn.closeStale"
            disabled={closingStale}
            onClick={handleCloseStale}
            className="px-3 py-1.5 font-bold bg-white border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 cursor-pointer shrink-0"
          >
            {closingStale ? 'در حال بستن...' : 'بستن خودکار مراجعات روزهای قبل'}
          </button>
        </div>
      )}

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : filteredVisitors.length === 0 ? (
        <EmptyState
          title="مراجعه‌کننده‌ای یافت نشد"
          description="ورود محصلین و اساتید به سالن مطالعه را ثبت کنید."
          actionLabel="ثبت ورود"
          onAction={() => setModalOpen(true)}
          actionHelpId="visitors.btn.create"
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">مراجعه‌کننده</th>
                  <th className="py-3.5 px-5 font-bold">پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">هدف مراجعه</th>
                  <th className="py-3.5 px-5 font-bold">زمان حضور</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVisitors.map((v) => (
                  <tr key={v.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={v.full_name} tone={v.check_out_time ? 'slate' : 'blue'} />
                        <div>
                          <div className="font-bold text-slate-900">{v.full_name}</div>
                          {v.visitor_code && (
                            <div className="font-mono-code text-xs text-slate-400 mt-0.5">{v.visitor_code}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 text-xs">
                      <div className="font-semibold text-slate-700">{v.faculty}</div>
                      <div className="text-slate-400 mt-0.5">{v.visitor_type}</div>
                    </td>
                    <td className="py-4 px-5 text-xs font-medium text-slate-700">{v.purpose}</td>
                    <td className="py-4 px-5 text-xs">
                      <div className="font-semibold tabular-nums text-slate-700">
                        {toFaDigits(v.check_in_time)}
                        {v.check_out_time ? ` ← ${toFaDigits(v.check_out_time)}` : ''}
                      </div>
                      <div className="text-slate-400 tabular-nums mt-0.5">{formatShamsiDate(v.visit_date)}</div>
                    </td>
                    <td className="py-4 px-5">
                      {(() => {
                        const isStaleOpen = !v.check_out_time && v.visit_date < todayIso;
                        return (
                          <StatusIndicator
                            label={
                              v.check_out_time
                                ? 'خارج شده'
                                : isStaleOpen
                                ? 'خروج ثبت‌نشده (روز قبل)'
                                : 'حاضر در سالن'
                            }
                            tone={v.check_out_time ? 'neutral' : isStaleOpen ? 'warning' : 'info'}
                          />
                        );
                      })()}
                    </td>
                    <td className="no-print py-4 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        {!v.check_out_time && (
                          <button
                            type="button"
                            data-help="visitors.action.checkout"
                            onClick={() => handleCheckout(v.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>ثبت خروج</span>
                          </button>
                        )}
                        {currentUser.role === 'manager' && (
                          <button
                            type="button"
                            data-help="visitors.action.delete"
                            onClick={() => handleDelete(v.id)}
                            title="حذف"
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={modalOpen} title="ثبت ورود مراجعه‌کننده" onClose={() => setModalOpen(false)} helpId="modal.visitorForm">
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="visitors.form.fullName">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام و تخلص *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="visitors.form.visitorCode">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره آی‌دی</label>
              <input
                type="text"
                dir="ltr"
                value={form.visitor_code}
                onChange={(e) => setForm({ ...form, visitor_code: toEnDigits(e.target.value) })}
                placeholder="شماره آی‌دی یا کارت"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="visitors.form.visitorType">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع مراجعه‌کننده</label>
              <select
                value={form.visitor_type}
                onChange={(e) => setForm({ ...form, visitor_type: e.target.value as Visitor['visitor_type'] })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="محصل">محصل</option>
                <option value="استاد">استاد</option>
                <option value="مهمان">مهمان</option>
              </select>
            </div>

            <div data-help="visitors.form.faculty">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">پوهنځی</label>
              <select
                value={form.faculty}
                onChange={(e) => setForm({ ...form, faculty: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                {FACULTIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2" data-help="visitors.form.purpose">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">هدف مراجعه</label>
              <select
                value={form.purpose}
                onChange={(e) => setForm({ ...form, purpose: e.target.value as Visitor['purpose'] })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="مطالعه سالن">مطالعه سالن</option>
                <option value="تحقیق و مونوگراف">تحقیق و مونوگراف</option>
                <option value="امانت و بازگشت">امانت و بازگشت</option>
                <option value="منابع دیجیتال">منابع دیجیتال</option>
                <option value="رزرو کتاب">رزرو کتاب</option>
              </select>
            </div>

            <div className="md:col-span-2" data-help="visitors.form.notes">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">توضیحات</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              data-help="visitors.form.cancel"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="visitors.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ثبت...' : 'ثبت ورود'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
