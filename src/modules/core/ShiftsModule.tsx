import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CalendarPlus, CheckCircle2, Clock, PlayCircle, Search, Trash2, UserX } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import type { Employee, SessionUser, Shift } from '../../types/library.ts';
import { formatShamsiDate, toFaDigits } from '../../utils/format.ts';
import {
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

export function ShiftsModule({ currentUser }: { currentUser: SessionUser }) {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('همه');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    shift_date: new Date().toISOString().slice(0, 10),
    shift_type: 'صبح' as Shift['shift_type'],
    start_time: '08:00',
    end_time: '13:00',
    hall_name: 'سالن مطالعه عمومی',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const isManager = currentUser.role === 'manager';

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [shiftRes, empRes] = await Promise.all([
        apiFetch<{ shifts: Shift[] }>('/api/shifts'),
        apiFetch<{ employees: Employee[] }>('/api/employees'),
      ]);
      setShifts(shiftRes.shifts);
      setEmployees(empRes.employees.filter((e) => e.is_active === 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری جدول شیفت‌ها');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const stats = useMemo(() => {
    return {
      total: shifts.length,
      running: shifts.filter((s) => s.status === 'در حال اجرا').length,
      planned: shifts.filter((s) => s.status === 'برنامه‌ریزی‌شده').length,
      done: shifts.filter((s) => s.status === 'تکمیل‌شده').length,
    };
  }, [shifts]);

  const filteredShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((s) => {
      if (statusFilter !== 'همه' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.employee_name.toLowerCase().includes(q) ||
        s.hall_name.toLowerCase().includes(q) ||
        s.shift_type.toLowerCase().includes(q)
      );
    });
  }, [shifts, search, statusFilter]);

  function openNewShift() {
    setForm({
      employee_id: employees[0] ? String(employees[0].id) : '',
      shift_date: new Date().toISOString().slice(0, 10),
      shift_type: 'صبح',
      start_time: '08:00',
      end_time: '13:00',
      hall_name: 'سالن مطالعه عمومی',
      notes: '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiFetch('/api/shifts', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          employee_id: Number(form.employee_id),
        }),
      });
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت شیفت کاری');
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(id: number, status: Shift['status']) {
    try {
      await apiFetch(`/api/shifts/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت شیفت');
    }
  }

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/shifts/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف شیفت');
    }
  }

  function shiftTone(status: Shift['status']) {
    switch (status) {
      case 'در حال اجرا':
        return 'info';
      case 'تکمیل‌شده':
        return 'success';
      case 'غایب':
        return 'danger';
      default:
        return 'neutral';
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead reportTitle="برنامه زمان‌بندی شیفت‌های کاری پرسنل کتابخانه" />

      {/* Clickable 3D Stat Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل شیفت‌ها"
          value={stats.total}
          icon={CalendarClock}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
        />
        <MiniStatCard
          label="در حال اجرا"
          value={stats.running}
          icon={PlayCircle}
          tone="indigo"
          active={statusFilter === 'در حال اجرا'}
          onClick={() => setStatusFilter('در حال اجرا')}
        />
        <MiniStatCard
          label="برنامه‌ریزی‌شده"
          value={stats.planned}
          icon={Clock}
          tone="amber"
          active={statusFilter === 'برنامه‌ریزی‌شده'}
          onClick={() => setStatusFilter('برنامه‌ریزی‌شده')}
        />
        <MiniStatCard
          label="تکمیل‌شده"
          value={stats.done}
          icon={CheckCircle2}
          tone="emerald"
          active={statusFilter === 'تکمیل‌شده'}
          onClick={() => setStatusFilter('تکمیل‌شده')}
        />
      </div>

      {/* Minimal Search + Action Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجوی سریع همکار، سالن یا نوبت کاری..."
            className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {statusFilter !== 'همه' && (
            <button
              type="button"
              onClick={() => setStatusFilter('همه')}
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              نمایش همه
            </button>
          )}
          <PrintButton label="چاپ برنامه" />
          {isManager && (
            <button
              type="button"
              onClick={openNewShift}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>تعیین شیفت</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : filteredShifts.length === 0 ? (
        <EmptyState
          title="شیفتی مطابق فیلتر یافت نشد"
          description="برنامه شیفت‌های صبح و بعدازظهر کارمندان را تعریف کنید."
          actionLabel={isManager ? 'تعیین شیفت جدید' : undefined}
          onAction={isManager ? openNewShift : undefined}
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">همکار</th>
                  <th className="py-3.5 px-5 font-bold">تاریخ و نوبت</th>
                  <th className="py-3.5 px-5 font-bold">ساعات</th>
                  <th className="py-3.5 px-5 font-bold">سالن</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredShifts.map((s) => (
                  <tr key={s.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={s.employee_name} tone="blue" />
                        <div>
                          <div className="font-bold text-slate-900">{s.employee_name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{s.employee_position}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 text-xs">
                      <div className="font-semibold tabular-nums text-slate-800">{formatShamsiDate(s.shift_date)}</div>
                      <div className="text-slate-400 mt-0.5">نوبت {s.shift_type}</div>
                    </td>
                    <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-700">
                      {toFaDigits(s.start_time)} تا {toFaDigits(s.end_time)}
                    </td>
                    <td className="py-4 px-5 text-xs font-medium text-slate-700">{s.hall_name}</td>
                    <td className="py-4 px-5">
                      <StatusIndicator label={s.status} tone={shiftTone(s.status)} />
                    </td>
                    <td className="no-print py-4 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        {s.status === 'برنامه‌ریزی‌شده' && (
                          <>
                            <button
                              type="button"
                              onClick={() => updateStatus(s.id, 'در حال اجرا')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                            >
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>شروع</span>
                            </button>
                            {isManager && (
                              <button
                                type="button"
                                onClick={() => updateStatus(s.id, 'غایب')}
                                title="ثبت غیبت"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200/80 rounded-lg hover:bg-rose-100 cursor-pointer"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>غایب</span>
                              </button>
                            )}
                          </>
                        )}
                        {s.status === 'در حال اجرا' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(s.id, 'تکمیل‌شده')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>پایان</span>
                          </button>
                        )}
                        {isManager && (
                          <button
                            type="button"
                            onClick={() => handleDelete(s.id)}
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

      <Modal open={modalOpen} title="برنامه‌ریزی شیفت کاری" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کارمند مسئول *</label>
              <select
                required
                value={form.employee_id}
                onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} — {e.position}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">تاریخ شیفت *</label>
              <input
                type="date"
                required
                dir="ltr"
                value={form.shift_date}
                onChange={(e) => setForm({ ...form, shift_date: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {form.shift_date && (
                <div className="text-[11px] font-medium text-blue-600 mt-1 tabular-nums">
                  معادل شمسی: {formatShamsiDate(form.shift_date, true)}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع نوبت</label>
              <select
                value={form.shift_type}
                onChange={(e) => setForm({ ...form, shift_type: e.target.value as Shift['shift_type'] })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="صبح">صبح</option>
                <option value="بعدازظهر">بعدازظهر</option>
                <option value="عصر/اضافی">عصر/اضافی</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت شروع *</label>
              <input
                type="time"
                required
                dir="ltr"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت پایان *</label>
              <input
                type="time"
                required
                dir="ltr"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">محل استقرار / سالن</label>
              <input
                type="text"
                value={form.hall_name}
                onChange={(e) => setForm({ ...form, hall_name: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">یادداشت</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ثبت...' : 'ثبت شیفت'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
