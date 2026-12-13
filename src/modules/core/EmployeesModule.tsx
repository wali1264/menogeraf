import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, KeyRound, Search, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { ROLE_LABELS } from '../../config/modules.ts';
import { apiFetch } from '../../services/api.ts';
import type { Employee, SessionUser, UserRole } from '../../types/library.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
import {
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
  department: 'کتابخانه مرکزی',
  phone: '',
  email: '',
  hire_date: new Date().toISOString().slice(0, 10),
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
    setForm({
      ...emptyEmpForm,
      employee_code: `GH-EMP-${105 + employees.length}`,
    });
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
      email: emp.email,
      hire_date: emp.hire_date,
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
        <MiniStatCard label="کل پرسنل" value={stats.total} icon={Users} tone="blue" />
        <MiniStatCard label="همکاران فعال" value={stats.active} icon={UserCheck} tone="emerald" />
        <MiniStatCard label="دارای حساب کاربری" value={stats.withAccount} icon={KeyRound} tone="indigo" />
      </div>

      {/* Minimal Search + Action Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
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
                        <span className="font-mono-code font-bold text-slate-800">{emp.username}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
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
                            onClick={() => openEdit(emp)}
                            title="ویرایش"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {emp.id !== currentUser.id && (
                            <button
                              type="button"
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
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کد پرسنلی *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.employee_code}
                onChange={(e) => setForm({ ...form, employee_code: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام و تخلص *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">عنوان وظیفه *</label>
              <input
                type="text"
                required
                value={form.position}
                onChange={(e) => setForm({ ...form, position: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">بخش مربوطه</label>
              <input
                type="text"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره تماس</label>
              <input
                type="text"
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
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

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام کاربری ورود (اختیاری)</label>
              <input
                type="text"
                dir="ltr"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="مثلاً: ahmad"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {editing ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور حساب (حداقل ۶ کاراکتر)'}
              </label>
              <input
                type="password"
                dir="ltr"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="••••••"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            {editing && (
              <div className="md:col-span-2 flex items-center gap-2 pt-1">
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
              {saving ? 'در حال ذخیره...' : 'ذخیره اطلاعات'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
