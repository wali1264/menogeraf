import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  KeyRound,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { MODULE_REGISTRY, PERMISSION_DEFINITIONS } from '../../config/modules.ts';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Employee, ModuleId, SessionUser, UserPermissions } from '../../types/library.ts';
import { formatShamsiDate, getLocalIsoDate, toEnDigits, toFaDigits } from '../../utils/format.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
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

const DEFAULT_PERMS: UserPermissions = {
  create: true,
  edit: true,
  delete: false,
  waive_fines: false,
  manage_staff: false,
  manage_settings: false,
};

interface EmpFormState {
  employee_code: string;
  full_name: string;
  position: string;
  department: string;
  phone: string;
  email: string;
  hire_date: string;
  role: string;
  username: string;
  password: string;
  is_active: boolean;
  allowed_modules: ModuleId[];
  permissions: UserPermissions;
}

const emptyEmpForm: EmpFormState = {
  employee_code: '',
  full_name: '',
  position: '',
  department: '',
  phone: '',
  email: '',
  hire_date: '',
  role: 'librarian',
  username: '',
  password: '',
  is_active: true,
  allowed_modules: ['dashboard', 'books', 'reservations', 'visitors', 'shifts', 'loans', 'members', 'fines', 'reports'],
  permissions: { ...DEFAULT_PERMS },
};

export function EmployeesModule({
  currentUser,
  onSessionRefresh,
}: {
  currentUser: SessionUser;
  onSessionRefresh?: (user: SessionUser) => void;
}) {
  const { roles, getRoleLabel } = useAppConfig();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('همه');
  const [statusFilter, setStatusFilter] = useState<'همه' | 'فعال' | 'غیرفعال'>('همه');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState<EmpFormState>(emptyEmpForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [pendingDelete, setPendingDelete] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManageStaff = currentUser.isAdmin || currentUser.permissions.manage_staff;
  const canDelete = currentUser.isAdmin || (canManageStaff && currentUser.permissions.delete);

  const assignableRoles = useMemo(() => {
    if (currentUser.isAdmin) return roles;
    return roles.filter((r) => !r.is_admin);
  }, [roles, currentUser.isAdmin]);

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
    return employees.filter((e) => {
      if (roleFilter !== 'همه' && e.role !== roleFilter) return false;
      if (statusFilter === 'فعال' && e.is_active !== 1) return false;
      if (statusFilter === 'غیرفعال' && e.is_active === 1) return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        (e.username || '').toLowerCase().includes(q) ||
        (e.role_label || getRoleLabel(e.role)).toLowerCase().includes(q)
      );
    });
  }, [employees, search, roleFilter, statusFilter, getRoleLabel]);

  function findRoleMeta(slug: string) {
    return roles.find((r) => r.slug === slug);
  }

  function applyRoleDefaults(slug: string, current: EmpFormState): EmpFormState {
    const meta = findRoleMeta(slug);
    if (!meta) return { ...current, role: slug };
    return {
      ...current,
      role: slug,
      allowed_modules: meta.is_admin
        ? MODULE_REGISTRY.map((m) => m.id)
        : meta.default_modules.length > 0
          ? [...meta.default_modules]
          : ['dashboard'],
      permissions: { ...meta.default_permissions },
    };
  }

  function openCreate() {
    const defaultRole = assignableRoles.find((r) => r.slug === 'librarian') || assignableRoles[0] || roles[0];
    const base: EmpFormState = {
      ...emptyEmpForm,
      hire_date: getLocalIsoDate(),
      role: defaultRole?.slug || 'librarian',
    };
    setEditing(null);
    setForm(defaultRole ? applyRoleDefaults(defaultRole.slug, base) : base);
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
      allowed_modules:
        emp.allowed_modules && emp.allowed_modules.length > 0 ? [...emp.allowed_modules] : ['dashboard'],
      permissions: emp.permissions ? { ...emp.permissions } : { ...DEFAULT_PERMS },
    });
    setFormError('');
    setModalOpen(true);
  }

  function toggleModule(modId: ModuleId) {
    setForm((prev) => {
      const exists = prev.allowed_modules.includes(modId);
      const next = exists
        ? prev.allowed_modules.filter((m) => m !== modId)
        : [...prev.allowed_modules, modId];
      return {
        ...prev,
        allowed_modules: next.length > 0 ? next : ['dashboard'],
      };
    });
  }

  function togglePermission(key: keyof UserPermissions) {
    setForm((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [key]: !prev.permissions[key],
      },
    }));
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
      const payload = {
        ...form,
        allowed_modules: form.allowed_modules,
        permissions: form.permissions,
      };
      if (editing) {
        await apiFetch(`/api/employees/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (editing.id === currentUser.id && onSessionRefresh) {
          try {
            const meRes = await apiFetch<{ user: SessionUser }>('/api/auth/me');
            onSessionRefresh(meRes.user);
          } catch {
            // ignore non-fatal session refresh error
          }
        }
      } else {
        await apiFetch('/api/employees', {
          method: 'POST',
          body: JSON.stringify(payload),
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

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    try {
      await apiFetch(`/api/employees/${pendingDelete.id}`, { method: 'DELETE' });
      setPendingDelete(null);
      await loadEmployees();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف پرونده کارمند');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  const selectedRoleMeta = findRoleMeta(form.role);
  const selectedIsAdmin = Boolean(selectedRoleMeta?.is_admin);

  return (
    <div className="space-y-5">
      <PrintLetterhead reportTitle="فهرست پرسنل و کادر اداری کتابخانه مرکزی" />

      {/* 3D Summary Strip */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MiniStatCard label="کل پرسنل" value={stats.total} icon={Users} tone="blue" helpId="employees.stat.total" />
        <MiniStatCard label="همکاران فعال" value={stats.active} icon={UserCheck} tone="emerald" helpId="employees.stat.active" />
        <MiniStatCard label="دارای حساب کاربری" value={stats.withAccount} icon={KeyRound} tone="indigo" helpId="employees.stat.withAccount" />
      </div>

      {/* Minimal Search + Filter + Action Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-help="employees.search"
              value={search}
              onChange={(e) => setSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجوی سریع نام، کد پرسنلی، وظیفه یا نقش..."
              className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
            />
          </div>

          <select
            data-help="employees.filter.role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3.5 py-2.5 text-xs font-semibold bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
          >
            <option value="همه">همه نقش‌ها</option>
            {roles.map((r) => (
              <option key={r.slug} value={r.slug}>
                {r.label}
              </option>
            ))}
          </select>

          <select
            data-help="employees.filter.status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'همه' | 'فعال' | 'غیرفعال')}
            className="px-3.5 py-2.5 text-xs font-semibold bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
          >
            <option value="همه">همه وضعیت‌ها</option>
            <option value="فعال">فقط فعال</option>
            <option value="غیرفعال">فقط غیرفعال</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {currentUser.isAdmin && <ManagerMasterKeyBadge />}
          <PrintButton label="چاپ لیست" />
          {canManageStaff && (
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
          description="عبارت جست‌وجو یا فیلترها را تغییر دهید یا از دکمه «ثبت کارمند» برای ایجاد پرونده پرسنلی جدید استفاده کنید."
          actionLabel={canManageStaff ? 'ثبت کارمند' : undefined}
          onAction={canManageStaff ? openCreate : undefined}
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
                  <th className="py-3.5 px-5 font-bold">نقش و دسترسی</th>
                  <th className="py-3.5 px-5 font-bold">حساب کاربری</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  {canManageStaff && <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const rowIsAdmin = Boolean(emp.is_admin || emp.role === 'manager');
                  const canEditRow = canManageStaff && (!rowIsAdmin || currentUser.isAdmin);
                  const canDeleteRow =
                    canDelete && emp.id !== currentUser.id && (!rowIsAdmin || currentUser.isAdmin);

                  return (
                    <tr key={emp.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-3">
                          <PersonAvatar
                            name={emp.full_name}
                            tone={rowIsAdmin ? 'blue' : emp.role === 'librarian' ? 'emerald' : 'slate'}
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
                          label={emp.role_label || getRoleLabel(emp.role)}
                          tone={rowIsAdmin ? 'info' : 'neutral'}
                        />
                        <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                          {rowIsAdmin
                            ? 'دسترسی کامل مدیریت'
                            : `${toFaDigits(emp.allowed_modules?.length || 0)} بخش مجاز`}
                        </div>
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
                      {canManageStaff && (
                        <td className="no-print py-4 px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            {canEditRow && (
                              <button
                                type="button"
                                data-help="employees.action.edit"
                                onClick={() => openEdit(emp)}
                                title="ویرایش"
                                className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            {canDeleteRow && (
                              <button
                                type="button"
                                data-help="employees.action.delete"
                                onClick={() => setPendingDelete(emp)}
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
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? `ویرایش پرونده: ${editing.full_name}` : 'ثبت کارمند جدید'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-3xl"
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
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نقش کاربری</label>
              <div className="flex items-center gap-2">
                <select
                  value={form.role}
                  onChange={(e) => {
                    const nextSlug = e.target.value;
                    setForm((prev) => (editing ? { ...prev, role: nextSlug } : applyRoleDefaults(nextSlug, prev)));
                  }}
                  className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                >
                  {assignableRoles.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.label}
                    </option>
                  ))}
                  {!assignableRoles.some((r) => r.slug === form.role) && (
                    <option value={form.role}>{getRoleLabel(form.role)}</option>
                  )}
                </select>
                {editing && !selectedIsAdmin && (
                  <button
                    type="button"
                    data-help="employees.form.resetRoleDefaults"
                    onClick={() => setForm((prev) => applyRoleDefaults(prev.role, prev))}
                    title="اعمال الگوی پیش‌فرض این نقش"
                    className="inline-flex items-center gap-1 px-2.5 py-2.5 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>الگوی نقش</span>
                  </button>
                )}
              </div>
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

          {/* Granular Access Matrix */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <Shield className="w-4 h-4 text-blue-600" />
                <span>تنظیم دقیق دسترسی بخش‌ها و عملیات کارمند</span>
              </div>
              {!selectedIsAdmin && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-help="employees.form.selectAllModules"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, allowed_modules: MODULE_REGISTRY.map((m) => m.id) }))
                    }
                    className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    همه بخش‌ها
                  </button>
                  <button
                    type="button"
                    data-help="employees.form.dashboardOnlyModules"
                    onClick={() => setForm((prev) => ({ ...prev, allowed_modules: ['dashboard'] }))}
                    className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    فقط پیشخوان
                  </button>
                </div>
              )}
            </div>

            {selectedIsAdmin ? (
              <div className="p-3.5 text-xs text-blue-900 bg-blue-50/80 border border-blue-200/80 rounded-xl">
                نقش انتخاب‌شده از نوع <strong>مدیر اصلی کتابخانه</strong> است و به طور خودکار به تمام بخش‌ها و تمام مجوزهای عملیاتی سیستم دسترسی کامل دارد.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Module Visibility Checkboxes */}
                <div
                  data-help="employees.form.allowedModules"
                  className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="text-xs font-bold text-slate-800">بخش‌های قابل مشاهده در منو</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {MODULE_REGISTRY.map((mod) => {
                      const checked = form.allowed_modules.includes(mod.id);
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => toggleModule(mod.id)}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold rounded-lg border text-right transition-colors cursor-pointer ${
                            checked
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <span className="truncate">{mod.shortTitle}</span>
                          {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Operational Permissions Checkboxes */}
                <div
                  data-help="employees.form.permissions"
                  className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="text-xs font-bold text-slate-800">مجوزهای عملیاتی حساس</div>
                  <div className="space-y-2">
                    {PERMISSION_DEFINITIONS.filter((p) => !p.adminOnlyAssign || currentUser.isAdmin).map((perm) => {
                      const checked = Boolean(form.permissions[perm.key]);
                      return (
                        <label
                          key={perm.key}
                          className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-emerald-50/80 border-emerald-200 text-slate-900'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePermission(perm.key)}
                            className="mt-0.5 rounded border-slate-300 text-blue-600"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold">{perm.label}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 leading-4">{perm.description}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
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

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="حذف پرونده کارمند"
        message={`آیا از حذف کامل پرونده «${pendingDelete?.full_name || ''}» با کد پرسنلی ${pendingDelete?.employee_code || ''} مطمئن هستید؟ در صورت وجود سابقه شیفت، سیستم برای حفظ سوابق اجازه حذف نمی‌دهد و باید حساب را غیرفعال کنید.`}
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
