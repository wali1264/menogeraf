import React, { useEffect, useMemo, useState } from 'react';
import { DoorOpen, Edit3, LogOut, Search, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { SessionUser, Visitor } from '../../types/library.ts';
import { formatShamsiDate, getLocalIsoDate, toEnDigits, toFaDigits } from '../../utils/format.ts';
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

export function VisitorsModule({ currentUser }: { currentUser: SessionUser }) {
  const { activeFacultyNames, lists } = useAppConfig();
  const canCreate = currentUser.isAdmin || currentUser.permissions.create;
  const canEdit = currentUser.isAdmin || currentUser.permissions.edit;
  const canDelete = currentUser.isAdmin || currentUser.permissions.delete;

  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [todayIso, setTodayIso] = useState(() => getLocalIsoDate());
  const [loading, setLoading] = useState(true);
  const [closingStale, setClosingStale] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'inside' | 'left'>('all');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVisitor, setEditingVisitor] = useState<Visitor | null>(null);
  const [form, setForm] = useState({
    full_name: '',
    visitor_code: '',
    visitor_type: 'محصل' as Visitor['visitor_type'],
    faculty: '',
    purpose: 'مطالعه سالن',
    visit_date: '',
    check_in_time: '',
    check_out_time: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [pendingDelete, setPendingDelete] = useState<Visitor | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  const formFaculties = useMemo(() => {
    if (!form.faculty || activeFacultyNames.includes(form.faculty)) return activeFacultyNames;
    return [form.faculty, ...activeFacultyNames];
  }, [activeFacultyNames, form.faculty]);

  const formPurposes = useMemo(() => {
    const base = lists.visitor_purposes.length > 0 ? lists.visitor_purposes : ['مطالعه سالن'];
    if (!form.purpose || base.includes(form.purpose)) return base;
    return [form.purpose, ...base];
  }, [lists.visitor_purposes, form.purpose]);

  function openCreateModal() {
    setEditingVisitor(null);
    setForm({
      full_name: '',
      visitor_code: '',
      visitor_type: 'محصل',
      faculty: activeFacultyNames[0] || '',
      purpose: lists.visitor_purposes[0] || 'مطالعه سالن',
      visit_date: '',
      check_in_time: '',
      check_out_time: '',
      notes: '',
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(v: Visitor) {
    setEditingVisitor(v);
    setForm({
      full_name: v.full_name,
      visitor_code: v.visitor_code || '',
      visitor_type: v.visitor_type,
      faculty: v.faculty,
      purpose: v.purpose,
      visit_date: v.visit_date,
      check_in_time: v.check_in_time,
      check_out_time: v.check_out_time || '',
      notes: v.notes || '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editingVisitor) {
        await apiFetch(`/api/visitors/${editingVisitor.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/visitors', {
          method: 'POST',
          body: JSON.stringify({
            full_name: form.full_name,
            visitor_code: form.visitor_code,
            visitor_type: form.visitor_type,
            faculty: form.faculty,
            purpose: form.purpose,
            notes: form.notes,
          }),
        });
      }
      setModalOpen(false);
      await loadVisitors();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : editingVisitor
            ? 'خطا در ویرایش اطلاعات مراجعه‌کننده'
            : 'خطا در ثبت ورود مراجعه‌کننده'
      );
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

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    try {
      await apiFetch(`/api/visitors/${pendingDelete.id}`, { method: 'DELETE' });
      setPendingDelete(null);
      await loadVisitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف رکورد');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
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
          {canCreate && (
            <button
              type="button"
              data-help="visitors.btn.create"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>ثبت ورود</span>
            </button>
          )}
        </div>
      </div>

      {stats.staleOpen > 0 && (canCreate || canEdit) && (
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
          actionLabel={canCreate ? 'ثبت ورود' : undefined}
          onAction={canCreate ? openCreateModal : undefined}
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
                        {!v.check_out_time && (canCreate || canEdit) && (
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
                        {canEdit && (
                          <button
                            type="button"
                            data-help="visitors.action.edit"
                            onClick={() => openEditModal(v)}
                            title="ویرایش"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            data-help="visitors.action.delete"
                            onClick={() => setPendingDelete(v)}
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
        title={editingVisitor ? `ویرایش مراجعه: ${editingVisitor.full_name}` : 'ثبت ورود مراجعه‌کننده'}
        onClose={() => setModalOpen(false)}
        helpId="modal.visitorForm"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
                {formFaculties.map((f) => (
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
                onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                {formPurposes.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {editingVisitor && (
              <>
                <div data-help="visitors.form.visitDate">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">تاریخ مراجعه</label>
                  <input
                    type="date"
                    dir="ltr"
                    required
                    value={form.visit_date}
                    onChange={(e) => setForm({ ...form, visit_date: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                  />
                  {form.visit_date && (
                    <div className="text-[11px] font-medium text-blue-600 mt-1 tabular-nums">
                      معادل شمسی: {formatShamsiDate(form.visit_date, true)}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div data-help="visitors.form.checkInTime">
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت ورود</label>
                    <input
                      type="time"
                      dir="ltr"
                      required
                      value={form.check_in_time}
                      onChange={(e) => setForm({ ...form, check_in_time: toEnDigits(e.target.value) })}
                      className="w-full px-3 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div data-help="visitors.form.checkOutTime">
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">ساعت خروج</label>
                    <input
                      type="time"
                      dir="ltr"
                      value={form.check_out_time}
                      onChange={(e) => setForm({ ...form, check_out_time: toEnDigits(e.target.value) })}
                      className="w-full px-3 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              </>
            )}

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
              {saving ? 'در حال ذخیره...' : editingVisitor ? 'ذخیره تغییرات' : 'ثبت ورود'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="حذف سابقه مراجعه‌کننده"
        message={`آیا از حذف سابقه مراجعه «${pendingDelete?.full_name || ''}» در تاریخ ${pendingDelete?.visit_date ? formatShamsiDate(pendingDelete.visit_date) : ''} مطمئن هستید؟`}
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
