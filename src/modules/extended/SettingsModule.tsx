import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  DatabaseBackup,
  Download,
  Edit3,
  ListChecks,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MODULE_REGISTRY, PERMISSION_DEFINITIONS } from '../../config/modules.ts';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch, downloadAuthorizedFile, uploadBinaryAuthorized } from '../../services/api.ts';
import type {
  AppBootstrapConfig,
  AuditLog,
  FacultyItem,
  ModuleId,
  RoleItem,
  SessionUser,
  UserPermissions,
} from '../../types/library.ts';
import { ManagerMasterKeyBadge } from '../../components/auth/SecurityModal.tsx';
import {
  ConfirmDeleteModal,
  Modal,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';
import { formatFaNumber, formatShamsiDateTime, sanitizeNumericInput, toEnDigits, toFaDigits } from '../../utils/format.ts';

interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

interface RestoreResult {
  success: boolean;
  safetyBackup: string;
  restoredCounts: {
    books: number;
    members: number;
    loans: number;
  };
}

type PendingRestore =
  | { kind: 'server'; filename: string }
  | { kind: 'upload'; file: File };

type SettingsTab = 'policies' | 'faculties' | 'roles' | 'backup';

const EMPTY_PERMS: UserPermissions = {
  create: true,
  edit: false,
  delete: false,
  waive_fines: false,
  manage_staff: false,
  manage_settings: false,
};

function ListManagerCard({
  title,
  description,
  items,
  placeholder,
  disabled,
  helpPrefix,
  onChange,
}: {
  title: string;
  description: string;
  items: string[];
  placeholder: string;
  disabled: boolean;
  helpPrefix: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  function handleAdd() {
    const clean = toEnDigits(draft).trim();
    if (!clean) return;
    if (items.includes(clean)) {
      setDraft('');
      return;
    }
    onChange([...items, clean]);
    setDraft('');
  }

  return (
    <div data-help={`${helpPrefix}.card`} className="p-4 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-3">
      <div>
        <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{description}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200/90 text-slate-700 rounded-xl shadow-2xs"
          >
            <span>{item}</span>
            {!disabled && items.length > 1 && (
              <button
                type="button"
                data-help={`${helpPrefix}.remove`}
                onClick={() => onChange(items.filter((x) => x !== item))}
                title="حذف مورد"
                className="text-slate-400 hover:text-rose-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </span>
        ))}
      </div>

      {!disabled && (
        <div className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={draft}
            data-help={`${helpPrefix}.input`}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder={placeholder}
            className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
          />
          <button
            type="button"
            data-help={`${helpPrefix}.add`}
            onClick={handleAdd}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>افزودن</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function SettingsModule({
  currentUser,
  onSessionRefresh,
}: {
  currentUser: SessionUser;
  onSessionRefresh?: (user: SessionUser) => void;
}) {
  const { config, faculties, roles, getRoleLabel, applyBootstrapConfig, refreshConfig } = useAppConfig();

  const [activeTab, setActiveTab] = useState<SettingsTab>('policies');
  const [settings, setSettings] = useState(config.settings);
  const [lists, setLists] = useState(config.lists);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);

  // Faculties management state
  const [newFacultyName, setNewFacultyName] = useState('');
  const [editingFacultyId, setEditingFacultyId] = useState<number | null>(null);
  const [editingFacultyName, setEditingFacultyName] = useState('');
  const [facultySaving, setFacultySaving] = useState(false);
  const [pendingDeleteFaculty, setPendingDeleteFaculty] = useState<FacultyItem | null>(null);

  // Roles management state
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [roleLabelInput, setRoleLabelInput] = useState('');
  const [roleModulesInput, setRoleModulesInput] = useState<ModuleId[]>(['dashboard', 'books', 'visitors']);
  const [rolePermsInput, setRolePermsInput] = useState<UserPermissions>({ ...EMPTY_PERMS });
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleFormError, setRoleFormError] = useState('');
  const [pendingDeleteRole, setPendingDeleteRole] = useState<RoleItem | null>(null);

  // Restore & Delete confirmation state
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [pendingDeleteBackup, setPendingDeleteBackup] = useState<string | null>(null);
  const [deletingBackup, setDeletingBackup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isAdmin = currentUser.isAdmin;
  const canManageSettings = isAdmin || currentUser.permissions.manage_settings;

  useEffect(() => {
    setSettings(config.settings);
    setLists(config.lists);
  }, [config]);

  async function loadAll(canManageOverride?: boolean) {
    const allowed = canManageOverride ?? canManageSettings;
    setLoading(true);
    setError('');
    try {
      await refreshConfig();
      if (allowed) {
        const [backupsRes, auditRes] = await Promise.all([
          apiFetch<{ backups: BackupFile[] }>('/api/extended/backups'),
          apiFetch<{ logs: AuditLog[] }>('/api/extended/audit'),
        ]);
        setBackups(backupsRes.backups);
        setLogs(auditRes.logs);
      } else {
        setBackups([]);
        setLogs([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری تنظیمات');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.actor_name.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q)
    );
  }, [logs, auditSearch]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');

    if (!settings.library_name.trim()) {
      setError('لطفاً نام رسمی کتابخانه را وارد کنید.');
      return;
    }

    const numericChecks: Array<{ val: string; label: string; min: number; max: number }> = [
      { val: settings.daily_fine_afn, label: 'جریمه تاخیر روزانه (افغانی)', min: 0, max: 50000 },
      { val: settings.max_loan_days, label: 'سقف استاندارد مدت امانت (روز)', min: 1, max: 180 },
      { val: settings.reservation_hold_hours, label: 'مهلت نگهداری کتاب رزروشده (ساعت)', min: 1, max: 720 },
      { val: settings.default_renew_days, label: 'مدت تمدید استاندارد امانت (روز)', min: 1, max: 60 },
      { val: settings.default_member_validity_days, label: 'اعتبار پیش‌فرض کارت عضویت (روز)', min: 30, max: 1825 },
      { val: settings.default_max_loans_student, label: 'سقف امانت محصل', min: 1, max: 20 },
      { val: settings.default_max_loans_professor, label: 'سقف امانت استاد', min: 1, max: 20 },
      { val: settings.default_max_loans_staff, label: 'سقف امانت کارمند علمی', min: 1, max: 20 },
    ];

    for (const check of numericChecks) {
      const n = Number(check.val);
      if (check.val === '' || !Number.isInteger(n) || n < check.min || n > check.max) {
        setError(`مقدار «${check.label}» باید عددی صحیح بین ${toFaDigits(check.min)} تا ${toFaDigits(check.max)} باشد.`);
        return;
      }
    }

    setSavingSettings(true);
    try {
      const res = await apiFetch<{ success: boolean } & AppBootstrapConfig>('/api/extended/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings, lists }),
      });
      applyBootstrapConfig({
        faculties: res.faculties,
        roles: res.roles,
        settings: res.settings,
        lists: res.lists,
      });
      setMessage('تمام قوانین امانت، اطلاعات چاپ و لیست‌های پایه با موفقیت ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSavingSettings(false);
    }
  }

  // ===========================================================================
  // FACULTIES HANDLERS
  // ===========================================================================

  async function handleAddFaculty(e: React.FormEvent) {
    e.preventDefault();
    const name = toEnDigits(newFacultyName).trim();
    if (!name) return;
    setFacultySaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<AppBootstrapConfig>('/api/extended/faculties', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      applyBootstrapConfig(res);
      setNewFacultyName('');
      setMessage(`پوهنځی «${name}» با موفقیت اضافه شد.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت پوهنځی');
    } finally {
      setFacultySaving(false);
    }
  }

  async function handleSaveFacultyRename(faculty: FacultyItem) {
    const nextName = toEnDigits(editingFacultyName).trim();
    if (!nextName) return;
    setFacultySaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<AppBootstrapConfig>(`/api/extended/faculties/${faculty.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: nextName }),
      });
      applyBootstrapConfig(res);
      setEditingFacultyId(null);
      setMessage(`نام پوهنځی به «${nextName}» تغییر یافت و سوابق قبلی همگام‌سازی شدند.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر نام پوهنځی');
    } finally {
      setFacultySaving(false);
    }
  }

  async function handleToggleFaculty(faculty: FacultyItem) {
    setFacultySaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<AppBootstrapConfig>(`/api/extended/faculties/${faculty.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: faculty.is_active !== 1 }),
      });
      applyBootstrapConfig(res);
      setMessage(`پوهنځی «${faculty.name}» ${faculty.is_active === 1 ? 'غیرفعال' : 'فعال'} شد.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت پوهنځی');
    } finally {
      setFacultySaving(false);
    }
  }

  async function confirmDeleteFaculty() {
    if (!pendingDeleteFaculty) return;
    setFacultySaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<AppBootstrapConfig>(`/api/extended/faculties/${pendingDeleteFaculty.id}`, {
        method: 'DELETE',
      });
      applyBootstrapConfig(res);
      setMessage(`پوهنځی «${pendingDeleteFaculty.name}» حذف شد.`);
      setPendingDeleteFaculty(null);
    } catch (err) {
      setPendingDeleteFaculty(null);
      setError(err instanceof Error ? err.message : 'امکان حذف این پوهنځی وجود ندارد.');
    } finally {
      setFacultySaving(false);
    }
  }

  // ===========================================================================
  // ROLES HANDLERS
  // ===========================================================================

  function openCreateRoleModal() {
    setEditingRole(null);
    setRoleLabelInput('');
    setRoleModulesInput(['dashboard', 'books', 'visitors', 'loans']);
    setRolePermsInput({ ...EMPTY_PERMS });
    setRoleFormError('');
    setRoleModalOpen(true);
  }

  function openEditRoleModal(role: RoleItem) {
    setEditingRole(role);
    setRoleLabelInput(role.label);
    setRoleModulesInput([...role.default_modules]);
    setRolePermsInput({ ...role.default_permissions });
    setRoleFormError('');
    setRoleModalOpen(true);
  }

  function toggleRoleModule(modId: ModuleId) {
    setRoleModulesInput((prev) =>
      prev.includes(modId) ? (prev.length > 1 ? prev.filter((m) => m !== modId) : prev) : [...prev, modId]
    );
  }

  async function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    setRoleFormError('');
    const label = toEnDigits(roleLabelInput).trim();
    if (!label) {
      setRoleFormError('عنوان فارسی نقش الزامی است.');
      return;
    }

    setRoleSaving(true);
    try {
      let res: AppBootstrapConfig;
      if (editingRole) {
        res = await apiFetch<AppBootstrapConfig>(`/api/extended/roles/${encodeURIComponent(editingRole.slug)}`, {
          method: 'PUT',
          body: JSON.stringify({
            label,
            default_modules: roleModulesInput,
            default_permissions: rolePermsInput,
          }),
        });
      } else {
        res = await apiFetch<AppBootstrapConfig>('/api/extended/roles', {
          method: 'POST',
          body: JSON.stringify({
            label,
            default_modules: roleModulesInput,
            default_permissions: rolePermsInput,
          }),
        });
      }
      applyBootstrapConfig(res);
      if (editingRole && onSessionRefresh) {
        try {
          const meRes = await apiFetch<{ user: SessionUser }>('/api/auth/me');
          onSessionRefresh(meRes.user);
        } catch {
          // ignore non-fatal session refresh error
        }
      }
      setRoleModalOpen(false);
      setMessage(editingRole ? `نقش «${label}» به‌روزرسانی شد.` : `نقش جدید «${label}» تعریف شد.`);
    } catch (err) {
      setRoleFormError(err instanceof Error ? err.message : 'خطا در ذخیره نقش کاربری');
    } finally {
      setRoleSaving(false);
    }
  }

  async function confirmDeleteRole() {
    if (!pendingDeleteRole) return;
    setRoleSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<AppBootstrapConfig>(
        `/api/extended/roles/${encodeURIComponent(pendingDeleteRole.slug)}`,
        { method: 'DELETE' }
      );
      applyBootstrapConfig(res);
      setMessage(`نقش «${pendingDeleteRole.label}» حذف شد.`);
      setPendingDeleteRole(null);
    } catch (err) {
      setPendingDeleteRole(null);
      setError(err instanceof Error ? err.message : 'امکان حذف این نقش وجود ندارد.');
    } finally {
      setRoleSaving(false);
    }
  }

  // ===========================================================================
  // BACKUP & RESTORE HANDLERS
  // ===========================================================================

  async function handleCreateBackup() {
    setCreatingBackup(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<{ backup: BackupFile }>('/api/extended/backups', { method: 'POST' });
      setMessage(`نسخه پشتیبان واقعی دیتابیس SQLite با نام ${res.backup.filename} ایجاد شد.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تهیه بکاپ');
    } finally {
      setCreatingBackup(false);
    }
  }

  function handleSelectUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.db')) {
      setError('فقط فایل‌های دیتابیس SQLite با پسوند .db قابل بازیابی هستند.');
      return;
    }
    setError('');
    setPendingRestore({ kind: 'upload', file });
  }

  async function confirmRestore() {
    if (!pendingRestore) return;
    setRestoring(true);
    setError('');
    setMessage('');
    try {
      let res: RestoreResult;
      if (pendingRestore.kind === 'server') {
        res = await apiFetch<RestoreResult>(
          `/api/extended/backups/${encodeURIComponent(pendingRestore.filename)}/restore`,
          { method: 'POST' }
        );
      } else {
        const buf = await pendingRestore.file.arrayBuffer();
        res = await uploadBinaryAuthorized<RestoreResult>(
          '/api/extended/backups/restore-upload',
          buf,
          { 'X-Backup-Filename': pendingRestore.file.name },
          'خطا در بازیابی فایل پشتیبان'
        );
      }

      setPendingRestore(null);
      setMessage(
        `بازیابی کامل دیتابیس با موفقیت انجام شد (${formatFaNumber(res.restoredCounts.books)} عنوان کتاب، ${formatFaNumber(res.restoredCounts.members)} عضو و ${formatFaNumber(res.restoredCounts.loans)} امانت بازیابی گردید). بکاپ ایمنی قبلی با نام ${res.safetyBackup} ذخیره شد.`
      );
      let refreshedCanManage = canManageSettings;
      try {
        const me = await apiFetch<{ user: SessionUser }>('/api/auth/me');
        refreshedCanManage = me.user.isAdmin || me.user.permissions.manage_settings;
        onSessionRefresh?.(me.user);
      } catch {
        return;
      }
      await loadAll(refreshedCanManage);
    } catch (err) {
      setPendingRestore(null);
      setError(err instanceof Error ? err.message : 'خطا در بازیابی نسخه پشتیبان');
    } finally {
      setRestoring(false);
    }
  }

  async function confirmDeleteBackup() {
    if (!pendingDeleteBackup) return;
    setDeletingBackup(true);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/extended/backups/${encodeURIComponent(pendingDeleteBackup)}`, {
        method: 'DELETE',
      });
      const removedName = pendingDeleteBackup;
      setPendingDeleteBackup(null);
      setMessage(`فایل پشتیبان ${removedName} حذف شد.`);
      await loadAll();
    } catch (err) {
      setPendingDeleteBackup(null);
      setError(err instanceof Error ? err.message : 'خطا در حذف فایل پشتیبان');
    } finally {
      setDeletingBackup(false);
    }
  }

  if (loading) {
    return <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {activeTab === 'policies' && (
        <>
          <PrintLetterhead
            reportTitle="خلاصه قوانین و سیاست‌های پایه کتابخانه"
            subtitle={settings.library_name}
          />
          <div className="hidden print:block border border-slate-300 rounded-xl p-5 space-y-4 text-xs">
            <h3 className="font-extrabold text-sm text-slate-900">مقادیر و قوانین فعال کتابخانه</h3>
            <table className="w-full text-right">
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="py-2 font-bold">جریمه روزانه تاخیر</td>
                  <td className="py-2">{toFaDigits(settings.daily_fine_afn)} افغانی</td>
                  <td className="py-2 font-bold">سقف مدت امانت</td>
                  <td className="py-2">{toFaDigits(settings.max_loan_days)} روز</td>
                </tr>
                <tr>
                  <td className="py-2 font-bold">تمدید استاندارد امانت</td>
                  <td className="py-2">{toFaDigits(settings.default_renew_days)} روز</td>
                  <td className="py-2 font-bold">مهلت نگهداری رزرو</td>
                  <td className="py-2">{toFaDigits(settings.reservation_hold_hours)} ساعت</td>
                </tr>
                <tr>
                  <td className="py-2 font-bold">اعتبار پیش‌فرض عضویت</td>
                  <td className="py-2">{toFaDigits(settings.default_member_validity_days)} روز</td>
                  <td className="py-2 font-bold">سقف امانت (محصل / استاد / کارمند)</td>
                  <td className="py-2">
                    {toFaDigits(settings.default_max_loans_student)} / {toFaDigits(settings.default_max_loans_professor)} /{' '}
                    {toFaDigits(settings.default_max_loans_staff)} جلد
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {activeTab === 'faculties' && (
        <>
          <PrintLetterhead
            reportTitle="فهرست رسمی پوهنځی‌های ثبت‌شده در کتابخانه"
            subtitle={`تعداد کل پوهنځی‌ها: ${toFaDigits(faculties.length)}`}
          />
          <div className="hidden print:block border border-slate-300 rounded-xl p-5 text-xs">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-2 font-bold">ردیف</th>
                  <th className="py-2 font-bold">نام پوهنځی</th>
                  <th className="py-2 font-bold">وضعیت در فرم‌ها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {faculties.map((f, idx) => (
                  <tr key={f.id}>
                    <td className="py-2">{toFaDigits(idx + 1)}</td>
                    <td className="py-2 font-bold">{f.name}</td>
                    <td className="py-2">{f.is_active === 1 ? 'فعال' : 'غیرفعال'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {activeTab === 'roles' && (
        <>
          <PrintLetterhead
            reportTitle="فهرست نقش‌های کاربری و دسترسی‌های پیش‌فرض"
            subtitle={`تعداد کل نقش‌ها: ${toFaDigits(roles.length)}`}
          />
          <div className="hidden print:block border border-slate-300 rounded-xl p-5 text-xs">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-2 font-bold">عنوان نقش</th>
                  <th className="py-2 font-bold">نوع</th>
                  <th className="py-2 font-bold">تعداد بخش‌های پیش‌فرض</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {roles.map((r) => (
                  <tr key={r.slug}>
                    <td className="py-2 font-bold">{r.label}</td>
                    <td className="py-2">{r.is_admin ? 'مدیر اصلی' : r.is_system ? 'نقش پایه' : 'سفارشی'}</td>
                    <td className="py-2">
                      {r.is_admin ? 'تمام بخش‌ها' : `${toFaDigits(r.default_modules.length)} بخش`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {activeTab === 'backup' && (
        <PrintLetterhead
          reportTitle="گزارش ممیزی و سوابق فعالیت کاربران سامانه"
          subtitle={
            canManageSettings
              ? `تعداد رکوردهای ممیزی: ${toFaDigits(filteredLogs.length)}${auditSearch.trim() ? ` · فیلتر: ${auditSearch.trim()}` : ''}`
              : 'دسترسی ویژه مدیریت کتابخانه'
          }
        />
      )}

      {/* Section Navigation Tabs */}
      <div className="no-print card-3d p-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-help="settings.tab.policies"
          onClick={() => setActiveTab('policies')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'policies'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100/80'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>قوانین، چاپ و لیست‌های پایه</span>
        </button>

        <button
          type="button"
          data-help="settings.tab.faculties"
          onClick={() => setActiveTab('faculties')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'faculties'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100/80'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>مدیریت پوهنځی‌ها ({toFaDigits(faculties.length)})</span>
        </button>

        <button
          type="button"
          data-help="settings.tab.roles"
          onClick={() => setActiveTab('roles')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'roles'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100/80'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>نقش‌ها و دسترسی‌های پیش‌فرض ({toFaDigits(roles.length)})</span>
        </button>

        <button
          type="button"
          data-help="settings.tab.backup"
          onClick={() => setActiveTab('backup')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            activeTab === 'backup'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100/80'
          }`}
        >
          <DatabaseBackup className="w-4 h-4" />
          <span>پشتیبان‌گیری و گزارش فعالیت</span>
        </button>
      </div>

      {message && (
        <div className="no-print card-3d p-4 text-sm font-medium text-emerald-800 bg-emerald-50/90 border-emerald-200 leading-6">
          {message}
        </div>
      )}
      {error && (
        <div className="no-print card-3d p-4 text-sm font-medium text-rose-800 bg-rose-50/90 border-rose-200">{error}</div>
      )}

      {/* TAB 1: Policies, Print Info & Customizable Lists */}
      {activeTab === 'policies' && (
        <form onSubmit={handleSaveSettings} className="no-print space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Circulation & Member Policies */}
            <div data-help="settings.policy.panel" className="lg:col-span-6 card-3d p-6 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">قوانین امانت، عضویت و جریمه</h2>
                <p className="text-xs text-slate-500 mt-1">
                  مقادیر پایه برای محاسبه جریمه، مهلت امانت، تمدید و سقف عضویت‌های جدید
                </p>
              </div>

              <div data-help="settings.policy.libraryName">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نام رسمی کتابخانه</label>
                <input
                  type="text"
                  required
                  disabled={!canManageSettings}
                  value={settings.library_name}
                  onChange={(e) => setSettings({ ...settings, library_name: toEnDigits(e.target.value) })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div data-help="settings.policy.dailyFine">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">جریمه روزانه تاخیر (افغانی)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.daily_fine_afn}
                    onChange={(e) => setSettings({ ...settings, daily_fine_afn: sanitizeNumericInput(e.target.value) })}
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.maxLoanDays">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف مدت امانت (روز)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.max_loan_days}
                    onChange={(e) => setSettings({ ...settings, max_loan_days: sanitizeNumericInput(e.target.value) })}
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.renewDays">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">مدت تمدید استاندارد امانت (روز)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.default_renew_days}
                    onChange={(e) => setSettings({ ...settings, default_renew_days: sanitizeNumericInput(e.target.value) })}
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.holdHours">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">مهلت نگهداری رزرو (ساعت)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.reservation_hold_hours}
                    onChange={(e) =>
                      setSettings({ ...settings, reservation_hold_hours: sanitizeNumericInput(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.memberValidityDays">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">اعتبار پیش‌فرض عضویت (روز)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.default_member_validity_days}
                    onChange={(e) =>
                      setSettings({ ...settings, default_member_validity_days: sanitizeNumericInput(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.maxLoansStudent">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف امانت پیش‌فرض محصل</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.default_max_loans_student}
                    onChange={(e) =>
                      setSettings({ ...settings, default_max_loans_student: sanitizeNumericInput(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.maxLoansProfessor">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف امانت پیش‌فرض استاد</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.default_max_loans_professor}
                    onChange={(e) =>
                      setSettings({ ...settings, default_max_loans_professor: sanitizeNumericInput(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div data-help="settings.policy.maxLoansStaff">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف امانت پیش‌فرض کارمند علمی</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    disabled={!canManageSettings}
                    value={settings.default_max_loans_staff}
                    onChange={(e) =>
                      setSettings({ ...settings, default_max_loans_staff: sanitizeNumericInput(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </div>

            {/* Print Letterhead & Contact Info */}
            <div data-help="settings.print.panel" className="lg:col-span-6 card-3d p-6 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">اطلاعات تماس و سربرگ چاپی</h2>
                <p className="text-xs text-slate-500 mt-1">
                  این مشخصات در بالای برگه‌های چاپی A4، فهرست‌ها و کارت عضویت نمایش داده می‌شوند
                </p>
              </div>

              <div data-help="settings.print.phone">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره تماس کتابخانه</label>
                <input
                  type="text"
                  dir="ltr"
                  disabled={!canManageSettings}
                  value={settings.library_phone}
                  onChange={(e) => setSettings({ ...settings, library_phone: toEnDigits(e.target.value) })}
                  placeholder="مثلاً 0202500000"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div data-help="settings.print.address">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نشانی / موقعیت کتابخانه</label>
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={settings.library_address}
                  onChange={(e) => setSettings({ ...settings, library_address: toEnDigits(e.target.value) })}
                  placeholder="مثلاً کابل، سرک دارالامان، پوهنتون غرجستان"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div data-help="settings.print.footerNote">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">یادداشت / شعار رسمی چاپ</label>
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={settings.print_footer_note}
                  onChange={(e) => setSettings({ ...settings, print_footer_note: toEnDigits(e.target.value) })}
                  placeholder="سیستم مدیریت کتابخانه مرکزی"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-50 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Customizable Dropdown Lists */}
          <div data-help="settings.lists.panel" className="card-3d p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <ListChecks className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">لیست‌های انتخابی و مقادیر پایه فرم‌ها</h2>
                  <p className="text-xs text-slate-500">
                    گزینه‌های کشویی فرم ثبت کتاب، شیفت، مراجعین سالن و جریمه‌ها را متناسب با نیاز کتابخانه تنظیم کنید
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ListManagerCard
                title="زبان‌های کتاب"
                description="در فرم ثبت و ویرایش کتاب نمایش داده می‌شوند"
                items={lists.book_languages}
                placeholder="زبان جدید (مثلاً ترکی یا اردو)..."
                disabled={!canManageSettings}
                helpPrefix="settings.lists.languages"
                onChange={(next) => setLists({ ...lists, book_languages: next })}
              />

              <ListManagerCard
                title="سالن‌ها و میزهای کاری (شیفت)"
                description="برای انتخاب سریع محل استقرار همکاران در فرم شیفت‌ها"
                items={lists.shift_halls}
                placeholder="نام سالن یا میز جدید..."
                disabled={!canManageSettings}
                helpPrefix="settings.lists.halls"
                onChange={(next) => setLists({ ...lists, shift_halls: next })}
              />

              <ListManagerCard
                title="علت‌های استاندارد جریمه"
                description="در فرم ثبت جریمه دستی برای انتخاب سریع نشان داده می‌شوند"
                items={lists.fine_reasons}
                placeholder="علت جدید جریمه..."
                disabled={!canManageSettings}
                helpPrefix="settings.lists.fineReasons"
                onChange={(next) => setLists({ ...lists, fine_reasons: next })}
              />

              <ListManagerCard
                title="اهداف مراجعه به سالن مطالعه"
                description="در فرم ثبت ورود مراجعین سالن مطالعه استفاده می‌شوند"
                items={lists.visitor_purposes}
                placeholder="هدف مراجعه جدید (مثلاً مطالعه گروهی)..."
                disabled={!canManageSettings}
                helpPrefix="settings.lists.visitorPurposes"
                onChange={(next) => setLists({ ...lists, visitor_purposes: next })}
              />
            </div>

            {canManageSettings ? (
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  data-help="settings.policy.save"
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingSettings ? 'در حال ذخیره...' : 'ذخیره تمام تنظیمات و لیست‌ها'}</span>
                </button>
              </div>
            ) : (
              <div className="text-xs text-slate-500 pt-1">
                تغییر قوانین و مقادیر پایه سیستم فقط با مجوز «تنظیمات کلان و بکاپ» امکان‌پذیر است.
              </div>
            )}
          </div>
        </form>
      )}

      {/* TAB 2: Faculties Management */}
      {activeTab === 'faculties' && (
        <div data-help="settings.faculties.panel" className="no-print card-3d p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">مدیریت پوهنځی‌ها و بخش‌های علمی</h2>
              <p className="text-xs text-slate-500 mt-1">
                با تغییر نام هر پوهنځی، تمام کتاب‌ها، اعضا، مراجعین و رزروهای قبلی نیز به‌صورت خودکار به‌روزرسانی می‌شوند.
              </p>
            </div>
          </div>

          {canManageSettings && (
            <form onSubmit={handleAddFaculty} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                data-help="settings.faculties.newName"
                value={newFacultyName}
                onChange={(e) => setNewFacultyName(e.target.value)}
                placeholder="نام پوهنځی جدید را بنویسید (مثلاً شرعیات یا ادبیات)..."
                className="flex-1 px-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={facultySaving || !newFacultyName.trim()}
                data-help="settings.faculties.addBtn"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن پوهنځی</span>
              </button>
            </form>
          )}

          <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
            {faculties.map((f) => {
              const isEditingRow = editingFacultyId === f.id;
              return (
                <div
                  key={f.id}
                  className="p-4 bg-white hover:bg-slate-50/60 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {isEditingRow ? (
                      <div className="flex items-center gap-2 flex-1 max-w-md">
                        <input
                          type="text"
                          value={editingFacultyName}
                          onChange={(e) => setEditingFacultyName(e.target.value)}
                          data-help="settings.faculties.editInput"
                          className="flex-1 px-3 py-2 text-sm border border-blue-400 rounded-xl focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          disabled={facultySaving}
                          onClick={() => handleSaveFacultyRename(f)}
                          data-help="settings.faculties.saveRename"
                          className="p-2 text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl cursor-pointer"
                          title="ذخیره نام جدید"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFacultyId(null)}
                          data-help="settings.faculties.cancelRename"
                          className="p-2 text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                          title="انصراف"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="text-sm font-bold text-slate-900">{f.name}</span>
                        <StatusIndicator
                          label={f.is_active === 1 ? 'فعال در فرم‌ها' : 'غیرفعال'}
                          tone={f.is_active === 1 ? 'success' : 'neutral'}
                        />
                      </>
                    )}
                  </div>

                  {canManageSettings && !isEditingRow && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-help="settings.faculties.rename"
                        onClick={() => {
                          setEditingFacultyId(f.id);
                          setEditingFacultyName(f.name);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تغییر نام</span>
                      </button>

                      <button
                        type="button"
                        disabled={facultySaving}
                        data-help="settings.faculties.toggleActive"
                        onClick={() => handleToggleFaculty(f)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        {f.is_active === 1 ? 'غیرفعال کردن' : 'فعال‌سازی'}
                      </button>

                      <button
                        type="button"
                        data-help="settings.faculties.delete"
                        onClick={() => setPendingDeleteFaculty(f)}
                        title="حذف پوهنځی"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: Roles & Default Permission Templates */}
      {activeTab === 'roles' && (
        <div data-help="settings.roles.panel" className="no-print card-3d p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">مدیریت نقش‌های کاربری و الگوی دسترسی</h2>
              <p className="text-xs text-slate-500 mt-1">
                نام نقش‌ها را شخصی‌سازی کنید یا نقش جدید بسازید؛ هنگام ثبت کارمند، این بخش‌ها و مجوزها به‌صورت پیش‌فرض پر می‌شوند.
              </p>
            </div>
            {canManageSettings && (
              <button
                type="button"
                data-help="settings.roles.createBtn"
                onClick={openCreateRoleModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>تعریف نقش جدید</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {roles.map((r) => (
              <div
                key={r.slug}
                className="p-4 rounded-2xl border border-slate-200/90 bg-white shadow-2xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">{r.label}</div>
                      <div className="text-[11px] text-slate-400 font-mono-code mt-0.5">{r.slug}</div>
                    </div>
                    <StatusIndicator
                      label={r.is_admin ? 'مدیر اصلی سیستم' : r.is_system ? 'نقش پایه' : 'نقش سفارشی'}
                      tone={r.is_admin ? 'info' : 'neutral'}
                    />
                  </div>

                  <div className="text-xs text-slate-600 leading-5">
                    {r.is_admin ? (
                      <span>دسترسی کامل و حفاظت‌شده به تمام بخش‌ها و عملیات‌های سیستم.</span>
                    ) : (
                      <span>
                        بخش‌های پیش‌فرض: <strong className="text-slate-900">{toFaDigits(r.default_modules.length)}</strong> از{' '}
                        {toFaDigits(MODULE_REGISTRY.length)} بخش
                      </span>
                    )}
                  </div>

                  {!r.is_admin && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {PERMISSION_DEFINITIONS.filter((p) => r.default_permissions[p.key]).map((p) => (
                        <span
                          key={p.key}
                          className="px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/70 rounded-md"
                        >
                          {p.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {canManageSettings && (!r.is_admin || isAdmin) && (
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      data-help="settings.roles.editBtn"
                      onClick={() => openEditRoleModal(r)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>ویرایش نقش و دسترسی‌ها</span>
                    </button>
                    {!r.is_system && !r.is_admin && (
                      <button
                        type="button"
                        data-help="settings.roles.deleteBtn"
                        onClick={() => setPendingDeleteRole(r)}
                        title="حذف نقش"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: Backup, Restore & Audit Logs */}
      {activeTab === 'backup' && (
        <div className="space-y-6">
          {/* SQLite Backup & Recovery */}
          <div data-help="settings.backup.panel" className="no-print card-3d p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">پشتیبان‌گیری و بازیابی دیتابیس (SQLite)</h2>
                <p className="text-xs text-slate-500 mt-1">
                  تهیه کپی کامل، دانلود و بازیابی امن فایل <span className="font-mono-code">library.db</span>
                </p>
              </div>
              {canManageSettings && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".db"
                    onChange={handleSelectUploadFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    data-help="settings.backup.uploadBtn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4 text-blue-600" />
                    <span>بازیابی از فایل (.db)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateBackup}
                    disabled={creatingBackup}
                    data-help="settings.backup.createBtn"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <DatabaseBackup className="w-4 h-4" />
                    <span>{creatingBackup ? 'در حال بکاپ‌گیری...' : 'تهیه بکاپ فوری'}</span>
                  </button>
                </div>
              )}
            </div>

            {!canManageSettings ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                مدیریت نسخه‌های پشتیبان، بازیابی دیتابیس و مشاهده گزارش‌های امنیتی فقط با مجوز تنظیمات و بکاپ مجاز است.
              </p>
            ) : backups.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                هنوز نسخه پشتیبانی ساخته نشده است. با دکمه بالا اولین فایل پشتیبان SQLite را ایجاد کنید.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 mt-2 max-h-80 overflow-y-auto">
                {backups.map((b) => (
                  <div key={b.filename} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono-code text-xs font-bold text-slate-800 truncate">{b.filename}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        حجم: {formatFaNumber(Math.max(1, Math.round(b.sizeBytes / 1024)))} کیلوبایت ·{' '}
                        {formatShamsiDateTime(b.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthorizedFile(
                            `/api/extended/backups/${encodeURIComponent(b.filename)}/download`,
                            b.filename
                          )
                        }
                        data-help="settings.backup.download"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>دانلود</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingRestore({ kind: 'server', filename: b.filename })}
                        data-help="settings.backup.restore"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg hover:bg-amber-100 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>بازیابی</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteBackup(b.filename)}
                        data-help="settings.backup.delete"
                        title="حذف فایل پشتیبان"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Audit Logs */}
          {!canManageSettings && (
            <div className="hidden print:block p-6 border border-slate-300 rounded-xl text-center text-sm text-slate-700">
              مشاهده و چاپ گزارش ممیزی و سوابق فعالیت کاربران فقط با دسترسی مدیر امکان‌پذیر است.
            </div>
          )}
          {canManageSettings && (
            <div data-help="settings.audit.panel" className="card-3d p-6 print-clean">
              <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">گزارش سوابق فعالیت کاربران (Audit Log)</h2>
                    <p className="text-xs text-slate-500">ثبت خودکار عملیات‌های مهم کتابداران، امانت، جریمه‌ها و مدیر در سیستم</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <PrintButton label="چاپ گزارش فعالیت" helpId="settings.audit.print" />
                  {isAdmin && <ManagerMasterKeyBadge />}
                </div>
              </div>

              <div className="no-print relative mt-4 mb-3 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(toEnDigits(e.target.value))}
                  placeholder="جست‌وجو در نام کاربر، عملیات یا جزئیات..."
                  data-help="settings.audit.search"
                  className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200/80">
                      <th className="py-3 px-3 font-bold">کاربر و نقش</th>
                      <th className="py-3 px-3 font-bold">عملیات</th>
                      <th className="py-3 px-3 font-bold">جزئیات</th>
                      <th className="py-3 px-3 font-bold">زمان ثبت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          موردی یافت نشد.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-blue-50/30 transition-colors">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{log.actor_name}</div>
                            <div className="mt-1">
                              <StatusIndicator
                                label={getRoleLabel(log.actor_role)}
                                tone={log.actor_role === 'manager' ? 'info' : 'neutral'}
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 text-blue-600 font-semibold">{log.action}</td>
                          <td className="py-3 px-3 text-slate-600 leading-5">{log.details}</td>
                          <td className="py-3 px-3 font-semibold tabular-nums text-slate-500 whitespace-nowrap">
                            {formatShamsiDateTime(log.created_at)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Role Create / Edit Modal */}
      <Modal
        open={roleModalOpen}
        title={editingRole ? `ویرایش نقش: ${editingRole.label}` : 'تعریف نقش کاربری جدید'}
        onClose={() => !roleSaving && setRoleModalOpen(false)}
        helpId="modal.roleForm"
      >
        <form onSubmit={handleSaveRole} className="space-y-4">
          {roleFormError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {roleFormError}
            </div>
          )}

          <div data-help="settings.roles.form.label">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">عنوان فارسی نقش *</label>
            <input
              type="text"
              required
              value={roleLabelInput}
              onChange={(e) => setRoleLabelInput(toEnDigits(e.target.value))}
              placeholder="مثلاً مسئول سالن مطالعه یا کتابدار نوبت عصر"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
            />
          </div>

          {editingRole?.is_admin ? (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-6">
              نقش مدیر اصلی سیستم همیشه دسترسی کامل به تمام بخش‌ها و مجوزهای حساس دارد و فقط عنوان نمایشی آن قابل تغییر است.
            </div>
          ) : (
            <>
              <div data-help="settings.roles.form.modules" className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">بخش‌های پیش‌فرض در منو</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  {MODULE_REGISTRY.map((mod) => {
                    const checked = roleModulesInput.includes(mod.id);
                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center gap-2.5 p-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                          checked
                            ? 'bg-white border-blue-300 text-slate-900'
                            : 'bg-transparent border-transparent text-slate-600 hover:bg-white/70'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRoleModule(mod.id)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>{mod.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div data-help="settings.roles.form.permissions" className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">مجوزهای عملیات پیش‌فرض</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  {PERMISSION_DEFINITIONS.filter((p) => !p.adminOnlyAssign || isAdmin).map((perm) => {
                    const checked = rolePermsInput[perm.key];
                    return (
                      <label
                        key={perm.key}
                        className={`flex items-start gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-white border-blue-300 text-slate-900'
                            : 'bg-transparent border-transparent text-slate-600 hover:bg-white/70'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setRolePermsInput({ ...rolePermsInput, [perm.key]: e.target.checked })
                          }
                          className="mt-0.5 rounded border-slate-300 text-blue-600"
                        />
                        <div>
                          <div className="text-xs font-bold">{perm.label}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 leading-4">{perm.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={roleSaving}
              onClick={() => setRoleModalOpen(false)}
              data-help="settings.roles.form.cancel"
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={roleSaving}
              data-help="settings.roles.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {roleSaving ? 'در حال ذخیره...' : 'ذخیره نقش'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Faculty */}
      <ConfirmDeleteModal
        open={Boolean(pendingDeleteFaculty)}
        title="حذف پوهنځی"
        message={
          pendingDeleteFaculty
            ? `آیا از حذف پوهنځی «${pendingDeleteFaculty.name}» مطمئن هستید؟ در صورتی که کتاب، عضو یا مراجعه‌کننده‌ای به این پوهنځی ثبت شده باشد، فقط امکان غیرفعال‌سازی آن وجود دارد.`
            : ''
        }
        deleting={facultySaving}
        onCancel={() => setPendingDeleteFaculty(null)}
        onConfirm={confirmDeleteFaculty}
      />

      {/* Confirm Delete Role */}
      <ConfirmDeleteModal
        open={Boolean(pendingDeleteRole)}
        title="حذف نقش کاربری"
        message={
          pendingDeleteRole
            ? `آیا از حذف نقش سفارشی «${pendingDeleteRole.label}» مطمئن هستید؟`
            : ''
        }
        deleting={roleSaving}
        onCancel={() => setPendingDeleteRole(null)}
        onConfirm={confirmDeleteRole}
      />

      {/* Confirm Restore Modal */}
      <Modal
        open={Boolean(pendingRestore)}
        title="تایید بازیابی کامل دیتابیس کتابخانه"
        helpId="modal.restoreConfirm"
        onClose={() => !restoring && setPendingRestore(null)}
        maxWidth="max-w-md"
      >
        {pendingRestore && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2 leading-5">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>هشدار جایگزینی اطلاعات فعلی</span>
              </div>
              <p>
                در حال بازیابی نسخه پشتیبان{' '}
                <span className="font-mono-code font-bold">
                  {pendingRestore.kind === 'server' ? pendingRestore.filename : pendingRestore.file.name}
                </span>{' '}
                هستید. تمام اطلاعات فعلی با داده‌های این فایل جایگزین خواهد شد.
              </p>
              <p className="text-emerald-800 font-semibold">
                اطمینان ایمنی: پیش از بازیابی، سیستم به‌صورت خودکار یک نسخه پشتیبان اضطراری از وضعیت فعلی ذخیره می‌کند.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setPendingRestore(null)}
                data-help="settings.restoreConfirm.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={confirmRestore}
                data-help="settings.restoreConfirm.confirm"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{restoring ? 'در حال بررسی و بازیابی...' : 'تایید و بازیابی کامل'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Delete Backup Modal */}
      <Modal
        open={Boolean(pendingDeleteBackup)}
        title="حذف فایل پشتیبان"
        helpId="modal.backupDeleteConfirm"
        onClose={() => !deletingBackup && setPendingDeleteBackup(null)}
        maxWidth="max-w-sm"
      >
        {pendingDeleteBackup && (
          <div className="space-y-4">
            <p className="text-xs text-slate-700 leading-6">
              آیا از حذف فایل پشتیبان <span className="font-mono-code font-bold">{pendingDeleteBackup}</span> مطمئن هستید؟
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingBackup}
                onClick={() => setPendingDeleteBackup(null)}
                data-help="settings.backupDelete.cancel"
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deletingBackup}
                onClick={confirmDeleteBackup}
                data-help="settings.backupDelete.confirm"
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer"
              >
                {deletingBackup ? 'در حال حذف...' : 'حذف فایل'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
