import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CalendarPlus, CheckCircle2, Clock, Edit3, PlayCircle, Search, Trash2, UserX } from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Employee, SessionUser, Shift } from '../../types/library.ts';
import { formatShamsiDate, toEnDigits, toFaDigits } from '../../utils/format.ts';
import {
  ConfirmDeleteModal,
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

export function ShiftsModule({ currentUser }: { currentUser: SessionUser }) {
  const { lists } = useAppConfig();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('همه');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [form, setForm] = useState({
    employee_id: '',
    shift_date: '',
    shift_type: 'صبح' as Shift['shift_type'],
    start_time: '',
    end_time: '',
    hall_name: '',
    status: 'برنامه‌ریزی‌شده' as Shift['status'],
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [pendingDelete, setPendingDelete] = useState<Shift | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManageStaff = currentUser.isAdmin || currentUser.permissions.manage_staff;
  const canUpdateStatus = canManageStaff || currentUser.permissions.edit || currentUser.permissions.create;
  const canDelete = currentUser.isAdmin || (canManageStaff && currentUser.permissions.delete);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [shiftRes, empRes] = await Promise.all([
        apiFetch<{ shifts: Shift[] }>('/api/shifts'),
        apiFetch<{ employees: Employee[] }>('/api/employees'),
      ]);
      setShifts(shiftRes.shifts);
      setEmployees(empRes.employees);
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
    setEditingShift(null);
    setForm({
      employee_id: '',
      shift_date: '',
      shift_type: 'صبح',
      start_time: '',
      end_time: '',
      hall_name: '',
      status: 'برنامه‌ریزی‌شده',
      notes: '',
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEditShift(shift: Shift) {
    setEditingShift(shift);
    setForm({
      employee_id: String(shift.employee_id),
      shift_date: shift.shift_date,
      shift_type: shift.shift_type,
      start_time: shift.start_time,
      end_time: shift.end_time,
      hall_name: shift.hall_name,
      status: shift.status,
      notes: shift.notes || '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSaveShift(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (form.start_time && form.end_time && form.start_time >= form.end_time) {
      setFormError('ساعت پایان شیفت باید بعد از ساعت شروع آن باشد.');
      return;
    }
    setSaving(true);
    try {
      if (editingShift) {
        await apiFetch(`/api/shifts/${editingShift.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            ...form,
            employee_id: Number(form.employee_id),
          }),
        });
      } else {
        await apiFetch('/api/shifts', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            employee_id: Number(form.employee_id),
          }),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ذخیره شیفت کاری');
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

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    try {
      await apiFetch(`/api/shifts/${pendingDelete.id}`, { method: 'DELETE' });
      setPendingDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف شیفت');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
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
      <PrintLetterhead
        reportTitle="برنامه زمان‌بندی شیفت‌های کاری پرسنل کتابخانه"
        subtitle={`وضعیت: ${statusFilter} · تعداد شیفت‌ها: ${toFaDigits(filteredShifts.length)}`}
      />

      {/* Clickable 3D Stat Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل شیفت‌ها"
          value={stats.total}
          icon={CalendarClock}
          tone="blue"
          helpId="shifts.stat.total"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
        />
        <MiniStatCard
          label="در حال اجرا"
          value={stats.running}
          icon={PlayCircle}
          tone="indigo"
          helpId="shifts.stat.running"
          active={statusFilter === 'در حال اجرا'}
          onClick={() => setStatusFilter('در حال اجرا')}
        />
        <MiniStatCard
          label="برنامه‌ریزی‌شده"
          value={stats.planned}
          icon={Clock}
          tone="amber"
          helpId="shifts.stat.planned"
          active={statusFilter === 'برنامه‌ریزی‌شده'}
          onClick={() => setStatusFilter('برنامه‌ریزی‌شده')}
        />
        <MiniStatCard
          label="تکمیل‌شده"
          value={stats.done}
          icon={CheckCircle2}
          tone="emerald"
          helpId="shifts.stat.done"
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
            data-help="shifts.search"
            value={search}
            onChange={(e) => setSearch(toEnDigits(e.target.value))}
            placeholder="جست‌وجوی سریع همکار، سالن یا نوبت کاری..."
            className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {statusFilter !== 'همه' && (
            <button
              type="button"
              data-help="shifts.resetFilter"
              onClick={() => setStatusFilter('همه')}
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              نمایش همه
            </button>
          )}
          <PrintButton label="چاپ برنامه" />
          {canManageStaff && (
            <button
              type="button"
              data-help="shifts.btn.create"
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
          actionLabel={canManageStaff ? 'تعیین شیفت جدید' : undefined}
          onAction={canManageStaff ? openNewShift : undefined}
          actionHelpId="shifts.btn.create"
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
                            {canUpdateStatus && (
                              <button
                                type="button"
                                data-help="shifts.action.start"
                                onClick={() => updateStatus(s.id, 'در حال اجرا')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                                <span>شروع</span>
                              </button>
                            )}
                            {canManageStaff && (
                              <button
                                type="button"
                                data-help="shifts.action.absent"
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
                        {s.status === 'در حال اجرا' && canUpdateStatus && (
                          <button
                            type="button"
                            data-help="shifts.action.finish"
                            onClick={() => updateStatus(s.id, 'تکمیل‌شده')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>پایان</span>
                          </button>
                        )}
                        {canManageStaff && (
                          <button
                            type="button"
                            data-help="shifts.action.edit"
                            onClick={() => openEditShift(s)}
                            title="ویرایش شیفت"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            data-help="shifts.action.delete"
                            onClick={() => setPendingDelete(s)}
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

      <Modal
        open={modalOpen}
        title={editingShift ? `ویرایش شیفت کاری: ${editingShift.employee_name}` : 'برنامه‌ریزی شیفت کاری'}
        onClose={() => setModalOpen(false)}
        helpId="modal.shiftForm"
      >
        <form onSubmit={handleSaveShift} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2" data-help="shifts.form.employee">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کارمند مسئول *</label>
              <select
                required
                value={form.employee_id}
                onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="">کارمند مسئول را انتخاب کنید...</option>
                {employees
                  .filter((e) => e.is_active === 1 || (editingShift !== null && e.id === editingShift.employee_id))
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} — {e.position}
                      {e.is_active !== 1 ? ' (غیرفعال)' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div data-help="shifts.form.date">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">تاریخ شیفت *</label>
              <input
                type="date"
                required
                dir="ltr"
                value={form.shift_date}
                onChange={(e) => setForm({ ...form, shift_date: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {form.shift_date && (
                <div className="text-[11px] font-medium text-blue-600 mt-1 tabular-nums">
                  معادل شمسی: {formatShamsiDate(form.shift_date, true)}
                </div>
              )}
            </div>

            <div data-help="shifts.form.type">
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

            <div data-help="shifts.form.startTime">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت شروع *</label>
              <input
                type="time"
                required
                dir="ltr"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="shifts.form.endTime">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت پایان *</label>
              <input
                type="time"
                required
                dir="ltr"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-2" data-help="shifts.form.hall">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">محل استقرار / سالن</label>
              <input
                type="text"
                list="shift-halls-options"
                value={form.hall_name}
                onChange={(e) => setForm({ ...form, hall_name: toEnDigits(e.target.value) })}
                placeholder="مثلاً سالن مطالعه عمومی"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <datalist id="shift-halls-options">
                {lists.shift_halls.map((h) => (
                  <option key={h} value={h} />
                ))}
              </datalist>
              {lists.shift_halls.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {lists.shift_halls.map((hall) => (
                    <button
                      key={hall}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, hall_name: hall }))}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer transition-colors ${
                        form.hall_name === hall
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {hall}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {editingShift && (
              <div className="md:col-span-2" data-help="shifts.form.status">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">وضعیت شیفت</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as Shift['status'] })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                >
                  <option value="برنامه‌ریزی‌شده">برنامه‌ریزی‌شده</option>
                  <option value="در حال اجرا">در حال اجرا</option>
                  <option value="تکمیل‌شده">تکمیل‌شده</option>
                  <option value="غایب">غایب</option>
                </select>
              </div>
            )}

            <div className="md:col-span-2" data-help="shifts.form.notes">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">یادداشت</label>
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
              data-help="shifts.form.cancel"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="shifts.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ذخیره...' : editingShift ? 'ذخیره تغییرات' : 'ثبت شیفت'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="حذف شیفت کاری"
        message={`آیا از حذف شیفت کاری «${pendingDelete?.employee_name || ''}» در تاریخ ${pendingDelete?.shift_date ? formatShamsiDate(pendingDelete.shift_date) : ''} (${pendingDelete?.hall_name || ''}) مطمئن هستید؟`}
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
