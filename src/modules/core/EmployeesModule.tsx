import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, KeyRound, Search, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { ROLE_LABELS } from '../../config/modules.ts';
import { apiFetch } from '../../services/api.ts';
import type { Employee, SessionUser, UserRole } from '../../types/library.ts';
import { formatShamsiDate, getLocalIsoDate, toEnDigits } from '../../utils/format.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
import {
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

const emptyEmpForm = {
  employee_code: '',
  full_name: '',
  position: '',
  department: '',
  phone: '',
  email: '',
  hire_date: '',
  role: 'librarian' as UserRole,
  username: '',
  password: '',
  is_active: true,
};

export function EmployeesModule({ currentUser }: { currentUser: SessionUser }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState(emptyEmpForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const isManager = currentUser.role === 'manager';

  async function loadEmployees() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ employees: Employee[] }>('/api/employees');
      setEmployees(data.employees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری لیست کارمندان');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEmployees();
  }, []);

  const stats = useMemo(() => {
    return {
      total: employees.length,
      active: employees.filter((e) => e.is_active === 1).length,
      withAccount: employees.filter((e) => Boolean(e.username)).length,
    };
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        (e.username || '').toLowerCase().includes(q)
    );
  }, [employees, search]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyEmpForm });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(emp: Employee) {
    setEditing(emp);
    setForm({
      employee_code: emp.employee_code,
      full_name: emp.full_name,
      position: emp.position,
      department: emp.department,
      phone: emp.phone,
      email: emp.email || '',
      hire_date: emp.hire_date || getLocalIsoDate(),
      role: emp.role,
      username: emp.username || '',
      password: '',
      is_active: emp.is_active === 1,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    if (!form.username.trim() && form.password.trim()) {
      setFormError('برای تنظیم رمز عبور، وارد کردن نام کاربری الزامی است.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/employees/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiFetch('/api/employees', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await loadEmployees();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات کارمند');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/employees/${id}`, { method: 'DELETE' });
      await loadEmployees();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف پرونده کارمند');
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead reportTitle="فهرست پرسنل و کادر اداری کتابخانه مرکزی" />

      {/* 3D Summary Strip */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MiniStatCard label="کل پرسنل" value={stats.total} icon={Users} tone="blue" helpId="employees.stat.total" />
        <MiniStatCard label="همکاران فعال" value={stats.active} icon={UserCheck} tone="emerald" helpId="employees.stat.active" />
        <MiniStatCard label="دارای حساب کاربری" value={stats.withAccount} icon={KeyRound} tone="indigo" helpId="employees.stat.withAccount" />
      </div>

      {/* Minimal Search + Action Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-help="employees.search"
            value={search}
            onChange={(e) => setSearch(toEnDigits(e.target.value))}
            placeholder="جست‌وجوی سریع نام، کد پرسنلی یا وظیفه..."
            className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isManager && <ManagerMasterKeyBadge />}
          <PrintButton label="چاپ لیست" />
          {isManager && (
            <button
              type="button"
              data-help="employees.btn.create"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>ثبت کارمند</span>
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
      ) : filteredEmployees.length === 0 ? (
        <EmptyState
          title="کارمندی با این مشخصات یافت نشد"
          description="عبارت جست‌وجو را تغییر دهید یا از دکمه «ثبت کارمند» برای ایجاد پرونده پرسنلی جدید استفاده کنید."
          actionLabel={isManager ? 'ثبت کارمند' : undefined}
          onAction={isManager ? openCreate : undefined}
          actionHelpId="employees.btn.create"
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">همکار</th>
                  <th className="py-3.5 px-5 font-bold">کد</th>
                  <th className="py-3.5 px-5 font-bold">بخش و تماس</th>
                  <th className="py-3.5 px-5 font-bold">نقش</th>
                  <th className="py-3.5 px-5 font-bold">حساب کاربری</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  {isManager && <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar
                          name={emp.full_name}
                          tone={emp.role === 'manager' ? 'blue' : emp.role === 'librarian' ? 'emerald' : 'slate'}
                        />
                        <div>
                          <div className="font-bold text-slate-900">{emp.full_name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{emp.position}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 font-mono-code text-xs font-bold text-slate-700">
                      {emp.employee_code}
                    </td>
                    <td className="py-4 px-5 text-xs text-slate-600">
                      <div className="font-semibold text-slate-800">{emp.department}</div>
                      <div className="font-mono-code text-slate-400 mt-0.5">{emp.phone || emp.email || '—'}</div>
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator
                        label={ROLE_LABELS[emp.role]}
                        tone={emp.role === 'manager' ? 'info' : 'neutral'}
                      />
                    </td>
                    <td className="py-4 px-5 text-xs">
                      {emp.username ? (
                        <div>
                          <span className="font-mono-code font-bold text-slate-800">{emp.username}</span>
                          <div className="text-[11px] mt-0.5">
                            {emp.has_password === 1 ? (
                              <span className="text-emerald-600 font-semibold">آماده ورود</span>
                            ) : (
                              <span className="text-amber-600 font-semibold">نیاز به تعیین رمز</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">بدون حساب</span>
                      )}
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator
                        label={emp.is_active === 1 ? 'فعال' : 'غیرفعال'}
                        tone={emp.is_active === 1 ? 'success' : 'danger'}
                      />
                    </td>
                    {isManager && (
                      <td className="no-print py-4 px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            data-help="employees.action.edit"
                            onClick={() => openEdit(emp)}
                            title="ویرایش"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {emp.id !== currentUser.id && (
                            <button
                              type="button"
                              data-help="employees.action.delete"
                              onClick={() => handleDelete(emp.id)}
                              title="حذف"
                              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? `ویرایش پرونده: ${editing.full_name}` : 'ثبت کارمند جدید'}
        onClose={() => setModalOpen(false)}
        helpId="modal.employeeForm"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="employees.form.code">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کد پرسنلی *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.employee_code}
                onChange={(e) => setForm({ ...form, employee_code: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.fullName">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام و تخلص *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.position">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">عنوان وظیفه *</label>
              <input
                type="text"
                required
                value={form.position}
                onChange={(e) => setForm({ ...form, position: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.department">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">بخش مربوطه</label>
              <input
                type="text"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: toEnDigits(e.target.value) })}
                placeholder="مثلاً بخش امانت یا سالن مطالعه"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.phone">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره تماس</label>
              <input
                type="text"
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.email">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ایمیل (اختیاری)</label>
              <input
                type="email"
                dir="ltr"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: toEnDigits(e.target.value) })}
                placeholder="name@gharjistan.edu.af"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="employees.form.hireDate">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                تاریخ شروع به کار {editing ? '*' : '(اختیاری)'}
              </label>
              <input
                type="date"
                required={Boolean(editing)}
                dir="ltr"
                value={form.hire_date}
                onChange={(e) => setForm({ ...form, hire_date: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {form.hire_date ? (
                <div className="text-[11px] font-semibold text-blue-600 mt-1 tabular-nums">
                  معادل هجری شمسی: {formatShamsiDate(form.hire_date, true)}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 mt-1">
                  در صورت خالی گذاشتن، تاریخ امروز ثبت می‌شود.
                </div>
              )}
            </div>

            <div data-help="employees.form.role">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سطح دسترسی</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="librarian">کتابدار مسئول</option>
                <option value="assistant">همکار اجرایی</option>
                <option value="manager">مدیر کتابخانه</option>
              </select>
            </div>

            <div data-help="employees.form.username">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام کاربری ورود (اختیاری)</label>
              <input
                type="text"
                dir="ltr"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: toEnDigits(e.target.value) })}
                placeholder="username"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {editing?.username && !form.username.trim() && (
                <p className="text-[11px] font-semibold text-amber-700 mt-1">
                  توجه: خالی گذاشتن نام کاربری، دسترسی ورود این همکار را حذف می‌کند.
                </p>
              )}
            </div>

            <div data-help="employees.form.password">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {editing ? 'رمز عبور جدید (در صورت عدم تغییر خالی بگذارید)' : 'رمز عبور حساب (حداقل ۶ کاراکتر)'}
              </label>
              <input
                type="password"
                dir="ltr"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: toEnDigits(e.target.value) })}
                placeholder={editing?.has_password === 1 ? 'بدون تغییر باقی می‌ماند' : '••••••'}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            {editing && (
              <div data-help="employees.form.isActive" className="md:col-span-2 flex items-center gap-2 pt-1">
                <input
                  id="emp-active"
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600"
                />
                <label htmlFor="emp-active" className="text-xs font-semibold text-slate-700">
                  پرونده و حساب ورود فعال است
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              data-help="employees.form.cancel"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="employees.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره اطلاعات'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
