import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  CalendarPlus,
  CreditCard,
  Edit3,
  Eye,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Member, MemberProfile, SessionUser } from '../../types/library.ts';
import { addLocalDaysIso, formatFaNumber, formatShamsiDate, sanitizeNumericInput, toEnDigits, toFaDigits } from '../../utils/format.ts';
import {
  BarcodeGraphic,
  ConfirmDeleteModal,
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

type MemberFilter = 'همه' | 'فعال' | 'تعلیق' | 'دارای امانت';
type ProfileTab = 'loans' | 'reservations' | 'fines';

export function MembersModule({
  currentUser,
  onQuickLoan,
}: {
  currentUser: SessionUser;
  onQuickLoan?: (member: Member) => void;
}) {
  const { activeFacultyNames, settings } = useAppConfig();
  const canCreate = currentUser.isAdmin || currentUser.permissions.create;
  const canEdit = currentUser.isAdmin || currentUser.permissions.edit;
  const canDelete = currentUser.isAdmin || currentUser.permissions.delete;

  function getDefaultMaxLoans(memberType: Member['member_type']): string {
    if (memberType === 'استاد') return String(Number(settings.default_max_loans_professor) || 6);
    if (memberType === 'کارمند علمی') return String(Number(settings.default_max_loans_staff) || 4);
    return String(Number(settings.default_max_loans_student) || 3);
  }

  function getDefaultExpiryDate(): string {
    const days = Number(settings.default_member_validity_days);
    return addLocalDaysIso(Number.isFinite(days) && days >= 30 ? days : 365);
  }

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MemberFilter>('همه');
  const [facultyFilter, setFacultyFilter] = useState('همه');
  const [typeFilter, setTypeFilter] = useState('همه');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [form, setForm] = useState({
    member_code: '',
    full_name: '',
    member_type: 'محصل' as Member['member_type'],
    faculty: activeFacultyNames[0] || '',
    semester_or_rank: '',
    phone: '',
    email: '',
    max_loans: '',
    expiry_date: '',
    status: 'فعال' as Member['status'],
  });
  const [maxLoansEdited, setMaxLoansEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation
  const [pendingDelete, setPendingDelete] = useState<Member | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Printable Membership Card Modal
  const [cardMember, setCardMember] = useState<Member | null>(null);

  // Member Profile & History Modal
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>('loans');
  const [renewingId, setRenewingId] = useState<number | null>(null);

  async function loadMembers() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ members: Member[] }>('/api/extended/members');
      setMembers(data.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری اعضا');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMembers();
  }, []);

  const counts = useMemo(() => {
    return {
      total: members.length,
      active: members.filter((m) => m.status === 'فعال').length,
      inactive: members.filter((m) => m.status !== 'فعال').length,
      withLoans: members.filter((m) => (m.active_loans_count ?? 0) > 0).length,
    };
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'فعال' && m.status !== 'فعال') return false;
      if (statusFilter === 'تعلیق' && m.status === 'فعال') return false;
      if (statusFilter === 'دارای امانت' && (m.active_loans_count ?? 0) === 0) return false;
      if (facultyFilter !== 'همه' && m.faculty !== facultyFilter) return false;
      if (typeFilter !== 'همه' && m.member_type !== typeFilter) return false;
      if (!q) return true;
      return (
        m.full_name.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q) ||
        m.faculty.toLowerCase().includes(q) ||
        m.member_type.toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q)
      );
    });
  }, [members, search, statusFilter, facultyFilter, typeFilter]);

  const filterFaculties = useMemo(() => {
    const set = new Set(activeFacultyNames);
    members.forEach((m) => {
      if (m.faculty) set.add(m.faculty);
    });
    return Array.from(set);
  }, [activeFacultyNames, members]);

  const formFaculties = useMemo(() => {
    const set = new Set(activeFacultyNames);
    if (form.faculty) set.add(form.faculty);
    return Array.from(set);
  }, [activeFacultyNames, form.faculty]);

  function openNewModal() {
    setEditingMember(null);
    setMaxLoansEdited(false);
    setForm({
      member_code: '',
      full_name: '',
      member_type: 'محصل',
      faculty: activeFacultyNames[0] || '',
      semester_or_rank: '',
      phone: '',
      email: '',
      max_loans: getDefaultMaxLoans('محصل'),
      expiry_date: getDefaultExpiryDate(),
      status: 'فعال',
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(member: Member) {
    setEditingMember(member);
    setMaxLoansEdited(true);
    setForm({
      member_code: member.member_code,
      full_name: member.full_name,
      member_type: member.member_type,
      faculty: member.faculty,
      semester_or_rank: member.semester_or_rank,
      phone: member.phone,
      email: member.email,
      max_loans: String(member.max_loans),
      expiry_date: member.expiry_date || '',
      status: member.status,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function openProfileModal(member: Member) {
    setProfileLoading(true);
    setProfileTab('loans');
    setError('');
    try {
      const res = await apiFetch<MemberProfile>(`/api/extended/members/${member.id}/profile`);
      setProfile(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت پرونده عضو');
    } finally {
      setProfileLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    const maxLoansNum = Number(form.max_loans);
    if (!form.max_loans || !Number.isInteger(maxLoansNum) || maxLoansNum < 1 || maxLoansNum > 20) {
      setFormError('سقف مجاز امانت باید عددی بین ۱ تا ۲۰ جلد باشد.');
      return;
    }
    if (editingMember && !form.expiry_date.trim()) {
      setFormError('در حالت ویرایش، انتخاب تاریخ انقضای عضویت الزامی است.');
      return;
    }

    const payload = {
      ...form,
      max_loans: maxLoansNum,
    };

    setSaving(true);
    try {
      if (editingMember) {
        await apiFetch(`/api/extended/members/${editingMember.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice(`مشخصات عضو «${form.full_name}» با موفقیت به‌روزرسانی شد.`);
      } else {
        await apiFetch('/api/extended/members', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(`عضویت «${form.full_name}» (${form.member_code.toUpperCase()}) با موفقیت ثبت شد.`);
      }
      setModalOpen(false);
      await loadMembers();
      if (profile && editingMember && profile.member.id === editingMember.id) {
        const refreshed = await apiFetch<MemberProfile>(`/api/extended/members/${editingMember.id}/profile`);
        setProfile(refreshed);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات عضو');
    } finally {
      setSaving(false);
    }
  }

  async function handleRenewMembership(member: Member, days: number) {
    setRenewingId(member.id);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ member: Member; expiry_date: string }>(
        `/api/extended/members/${member.id}/renew`,
        {
          method: 'POST',
          body: JSON.stringify({ days }),
        }
      );
      setNotice(
        res.member.status === 'تعلیق'
          ? `تاریخ انقضای کارت «${member.full_name}» تا ${formatShamsiDate(res.expiry_date, true)} تمدید شد (وضعیت تعلیق همچنان پابرجاست).`
          : `اعتبار عضویت «${member.full_name}» تا تاریخ ${formatShamsiDate(res.expiry_date, true)} تمدید شد.`
      );
      await loadMembers();
      if (profile && profile.member.id === member.id) {
        setProfile({ ...profile, member: res.member });
      }
      if (cardMember && cardMember.id === member.id) {
        setCardMember(res.member);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تمدید اعتبار عضویت');
    } finally {
      setRenewingId(null);
    }
  }

  async function toggleStatus(m: Member) {
    if (m.status === 'منقضی') {
      const defaultDays = Number(settings.default_member_validity_days);
      await handleRenewMembership(m, Number.isFinite(defaultDays) && defaultDays >= 30 ? defaultDays : 365);
      return;
    }
    const next = m.status === 'فعال' ? 'تعلیق' : 'فعال';
    setError('');
    try {
      await apiFetch(`/api/extended/members/${m.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت عضو');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    try {
      await apiFetch(`/api/extended/members/${pendingDelete.id}`, { method: 'DELETE' });
      if (profile?.member.id === pendingDelete.id) setProfile(null);
      setNotice(`پرونده عضو «${pendingDelete.full_name}» با موفقیت حذف شد.`);
      setPendingDelete(null);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف عضو');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  const hasFilters =
    statusFilter !== 'همه' || facultyFilter !== 'همه' || typeFilter !== 'همه' || search.trim() !== '';

  return (
    <div className="space-y-5">
      {/* Main table print letterhead (suppressed while printing a single membership card) */}
      <div className={cardMember ? 'no-print' : ''}>
        <PrintLetterhead
          reportTitle={`فهرست اعضای رسمی ${settings.library_name || 'کتابخانه مرکزی پوهنتون غرجستان'}`}
          subtitle={`پوهنځی: ${facultyFilter} · نوع عضویت: ${typeFilter} · تعداد: ${toFaDigits(filteredMembers.length)}`}
        />
      </div>

      {/* Dedicated A4 Print Layout for Membership Card */}
      {cardMember && (
        <div className="hidden print:flex justify-center pt-10">
          <div className="w-[420px] border-2 border-blue-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between border-b-2 border-slate-200 pb-3">
              <div>
                <div className="text-base font-extrabold text-blue-700">{settings.library_name || 'پوهنتون غرجستان'}</div>
                <div className="text-xs font-bold text-slate-600 mt-0.5">کارت رسمی عضویت کتابخانه مرکزی</div>
              </div>
              <div className="text-left font-mono-code text-xs font-extrabold text-blue-700">
                {cardMember.member_code}
              </div>
            </div>

            <div className="space-y-1.5 text-sm">
              <div className="text-lg font-extrabold text-slate-900">{cardMember.full_name}</div>
              <div className="text-xs font-semibold text-slate-700">
                {cardMember.member_type} · پوهنځی {cardMember.faculty}
                {cardMember.semester_or_rank ? ` (${cardMember.semester_or_rank})` : ''}
              </div>
              {cardMember.phone && (
                <div className="text-xs text-slate-500 font-mono-code">{cardMember.phone}</div>
              )}
            </div>

            <div className="flex justify-center pt-1">
              <BarcodeGraphic code={cardMember.member_code} />
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <span>سهمیه امانت: {toFaDigits(cardMember.max_loans)} جلد</span>
              <span>تاریخ ثبت: {formatShamsiDate(cardMember.joined_date)}</span>
              <span className="font-bold text-slate-900">اعتبار تا: {formatShamsiDate(cardMember.expiry_date)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Interactive 3D Stat Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل اعضا"
          value={counts.total}
          icon={Users}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
          helpId="members.stat.total"
        />
        <MiniStatCard
          label="اعضای فعال"
          value={counts.active}
          icon={UserCheck}
          tone="emerald"
          active={statusFilter === 'فعال'}
          onClick={() => setStatusFilter('فعال')}
          helpId="members.stat.active"
        />
        <MiniStatCard
          label="تعلیق / منقضی"
          value={counts.inactive}
          icon={UserMinus}
          tone="amber"
          active={statusFilter === 'تعلیق'}
          onClick={() => setStatusFilter('تعلیق')}
          helpId="members.stat.inactive"
        />
        <MiniStatCard
          label="دارای امانت فعال"
          value={counts.withLoans}
          icon={BookOpen}
          tone="indigo"
          active={statusFilter === 'دارای امانت'}
          onClick={() => setStatusFilter('دارای امانت')}
          helpId="members.stat.withLoans"
        />
      </div>

      {/* Search + Faculty/Type Filters + Actions */}
      <div className="no-print card-3d p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجوی سریع نام، آی‌دی، تماس یا پوهنځی..."
              data-help="members.search"
              className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
            />
          </div>

          <select
            value={facultyFilter}
            onChange={(e) => setFacultyFilter(e.target.value)}
            data-help="members.facultyFilter"
            className="px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
          >
            <option value="همه">همه پوهنځی‌ها</option>
            {filterFaculties.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            data-help="members.typeFilter"
            className="px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
          >
            <option value="همه">همه نقش‌ها</option>
            <option value="محصل">محصل</option>
            <option value="استاد">استاد</option>
            <option value="کارمند علمی">کارمند علمی</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('همه');
                setFacultyFilter('همه');
                setTypeFilter('همه');
                setSearch('');
              }}
              data-help="members.resetFilter"
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              پاک‌کردن فیلترها
            </button>
          )}
          <PrintButton label="چاپ لیست اعضا" helpId="members.print" />
          {canCreate && (
            <button
              type="button"
              onClick={openNewModal}
              data-help="members.btn.create"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>ثبت عضو جدید</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="no-print card-3d p-3.5 text-sm font-medium text-emerald-900 bg-emerald-50/90 border-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : filteredMembers.length === 0 ? (
        <EmptyState
          title="عضوی با این مشخصات یافت نشد"
          description="محصلین و استادان پوهنتون غرجستان را عضو کتابخانه کنید تا امکان امانت کتاب داشته باشند."
          actionLabel={canCreate ? 'ثبت عضو جدید' : undefined}
          onAction={canCreate ? openNewModal : undefined}
          actionHelpId="members.btn.create"
        />
      ) : (
        <div className={`card-3d overflow-hidden print-clean ${cardMember ? 'no-print' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">عضو</th>
                  <th className="py-3.5 px-5 font-bold">آی‌دی</th>
                  <th className="py-3.5 px-5 font-bold">نوع / پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">سهمیه و بدهی</th>
                  <th className="py-3.5 px-5 font-bold">انقضای عضویت</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((m) => (
                  <tr key={m.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <button
                        type="button"
                        onClick={() => openProfileModal(m)}
                        data-help="members.action.profile"
                        className="flex items-center gap-3 text-right group cursor-pointer"
                      >
                        <PersonAvatar name={m.full_name} tone={m.member_type === 'استاد' ? 'violet' : 'blue'} />
                        <div>
                          <div className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                            {m.full_name}
                          </div>
                          <div className="font-mono-code text-xs text-slate-400 mt-0.5">
                            {m.phone || m.email || '—'}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="py-4 px-5 font-mono-code text-xs font-bold text-slate-700">{m.member_code}</td>
                    <td className="py-4 px-5 text-xs text-slate-700">
                      <div className="font-semibold">
                        {m.member_type} · {m.faculty}
                      </div>
                      <div className="text-slate-400 mt-0.5">{m.semester_or_rank || '—'}</div>
                    </td>
                    <td className="py-4 px-5 text-xs tabular-nums font-medium text-slate-700">
                      <div>
                        {toFaDigits(m.active_loans_count ?? 0)} فعال / سقف {toFaDigits(m.max_loans)}
                      </div>
                      {(m.overdue_loans_count ?? 0) > 0 && (
                        <div className="text-[11px] font-bold text-rose-600 mt-0.5">
                          {toFaDigits(m.overdue_loans_count ?? 0)} امانت تاخیردار
                        </div>
                      )}
                      {(m.unpaid_fines_afn ?? 0) > 0 && (
                        <div className="text-[11px] font-bold text-amber-700 mt-0.5">
                          بدهی: {formatFaNumber(m.unpaid_fines_afn ?? 0)} افغانی
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-600">
                      {formatShamsiDate(m.expiry_date)}
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator
                        label={m.status}
                        tone={m.status === 'فعال' ? 'success' : m.status === 'تعلیق' ? 'warning' : 'danger'}
                      />
                    </td>
                    <td className="no-print py-4 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openProfileModal(m)}
                          disabled={profileLoading}
                          data-help="members.action.profile"
                          title="مشاهده پروفایل و سوابق کامل"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {onQuickLoan && m.status === 'فعال' && (
                          <button
                            type="button"
                            onClick={() => onQuickLoan(m)}
                            data-help="members.action.quickLoan"
                            title="ثبت امانت کتاب برای این عضو"
                            className="p-2 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg cursor-pointer"
                          >
                            <ArrowRightLeft className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCardMember(m)}
                          data-help="members.action.card"
                          title="کارت عضویت قابل چاپ"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            data-help="members.action.edit"
                            title="ویرایش مشخصات عضو"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {(m.status === 'منقضی' ? canCreate || canEdit : canEdit) && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(m)}
                            disabled={renewingId === m.id}
                            data-help="members.action.toggleStatus"
                            className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                          >
                            {m.status === 'منقضی'
                              ? 'تمدید اعتبار'
                              : m.status === 'فعال'
                              ? 'تعلیق'
                              : 'فعال‌سازی'}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPendingDelete(m)}
                            data-help="members.action.delete"
                            title="حذف عضو"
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

      {/* Create / Edit Member Modal */}
      <Modal
        open={modalOpen}
        title={editingMember ? `ویرایش پرونده عضو: ${editingMember.full_name}` : 'ثبت عضویت جدید کتابخانه'}
        helpId="modal.memberForm"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="members.form.code">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره عضویت / آی‌دی *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.member_code}
                onChange={(e) => setForm({ ...form, member_code: toEnDigits(e.target.value) })}
                placeholder="شماره عضویت یا آی‌دی"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.fullName">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام و تخلص *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.type">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع عضویت</label>
              <select
                value={form.member_type}
                onChange={(e) => {
                  const nextType = e.target.value as Member['member_type'];
                  setForm({
                    ...form,
                    member_type: nextType,
                    max_loans: !editingMember && !maxLoansEdited ? getDefaultMaxLoans(nextType) : form.max_loans,
                  });
                }}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="محصل">محصل</option>
                <option value="استاد">استاد</option>
                <option value="کارمند علمی">کارمند علمی</option>
              </select>
            </div>
            <div data-help="members.form.faculty">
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
            <div data-help="members.form.semesterOrRank">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سمستر / رتبه علمی</label>
              <input
                type="text"
                value={form.semester_or_rank}
                onChange={(e) => setForm({ ...form, semester_or_rank: toEnDigits(e.target.value) })}
                placeholder="مثلاً سمستر چهارم یا پوهنمل"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.maxLoans">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف مجاز امانت هم‌زمان *</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                value={form.max_loans}
                onChange={(e) => {
                  setMaxLoansEdited(true);
                  setForm({ ...form, max_loans: sanitizeNumericInput(e.target.value) });
                }}
                placeholder="مثلاً 3 جلد"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.phone">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره تماس</label>
              <input
                type="text"
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.email">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ایمیل دانشگاهی</label>
              <input
                type="email"
                dir="ltr"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div data-help="members.form.expiryDate">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                تاریخ انقضای عضویت {editingMember ? '*' : '(اختیاری)'}
              </label>
              <input
                type="date"
                dir="ltr"
                required={Boolean(editingMember)}
                value={form.expiry_date}
                onChange={(e) => setForm({ ...form, expiry_date: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {form.expiry_date && (
                <div className="text-[11px] font-medium text-blue-600 mt-1 tabular-nums">
                  معادل شمسی: {formatShamsiDate(form.expiry_date, true)}
                </div>
              )}
            </div>
            {editingMember && (
              <div data-help="members.form.status">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">وضعیت حساب</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as Member['status'] })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                >
                  <option value="فعال">فعال</option>
                  <option value="تعلیق">تعلیق</option>
                  <option value="منقضی">منقضی</option>
                </select>
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              data-help="members.form.cancel"
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="members.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
            >
              {saving ? 'در حال ذخیره...' : editingMember ? 'ذخیره تغییرات' : 'ثبت عضو'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Member Profile & Full History Modal */}
      <Modal
        open={Boolean(profile)}
        title={profile ? `پرونده کامل عضو: ${profile.member.full_name}` : 'پرونده عضو'}
        helpId="modal.memberProfile"
        onClose={() => setProfile(null)}
        maxWidth="max-w-3xl"
      >
        {profile && (
          <div className="space-y-5">
            {/* Profile Header Summary */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <PersonAvatar
                  name={profile.member.full_name}
                  tone={profile.member.member_type === 'استاد' ? 'violet' : 'blue'}
                />
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900">{profile.member.full_name}</span>
                    <StatusIndicator
                      label={profile.member.status}
                      tone={
                        profile.member.status === 'فعال'
                          ? 'success'
                          : profile.member.status === 'تعلیق'
                          ? 'warning'
                          : 'danger'
                      }
                    />
                  </div>
                  <div className="text-xs text-slate-600">
                    <span className="font-mono-code font-bold">{profile.member.member_code}</span> ·{' '}
                    {profile.member.member_type} · پوهنځی {profile.member.faculty}
                    {profile.member.semester_or_rank ? ` (${profile.member.semester_or_rank})` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    ثبت‌نام: {formatShamsiDate(profile.member.joined_date)} · اعتبار تا:{' '}
                    {formatShamsiDate(profile.member.expiry_date, true)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onQuickLoan && profile.member.status === 'فعال' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = profile.member;
                      setProfile(null);
                      onQuickLoan(target);
                    }}
                    data-help="members.profile.quickLoan"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>ثبت امانت جدید</span>
                  </button>
                )}
                {profile.member.status === 'تعلیق' ? (
                  <span className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl">
                    عضو تعلیق است — برای استفاده مجدد ابتدا رفع تعلیق کنید
                  </span>
                ) : (canCreate || canEdit) ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleRenewMembership(profile.member, 180)}
                      disabled={renewingId === profile.member.id}
                      data-help="members.profile.renew6m"
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تمدید ۶ ماه</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRenewMembership(profile.member, 365)}
                      disabled={renewingId === profile.member.id}
                      data-help="members.profile.renew1y"
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 cursor-pointer"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      <span>تمدید ۱ سال</span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {/* Quick Metric Strip */}
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div data-help="members.profile.statLoans" className="p-3 rounded-xl bg-white border border-slate-200/80">
                <div className="text-slate-500">امانت‌های فعال / سقف</div>
                <div className="text-base font-extrabold text-slate-900 tabular-nums mt-1">
                  {toFaDigits(profile.member.active_loans_count ?? 0)} از {toFaDigits(profile.member.max_loans)} جلد
                </div>
              </div>
              <div data-help="members.profile.statOverdue" className="p-3 rounded-xl bg-white border border-slate-200/80">
                <div className="text-slate-500">امانت‌های تاخیردار</div>
                <div className="text-base font-extrabold text-rose-600 tabular-nums mt-1">
                  {toFaDigits(profile.member.overdue_loans_count ?? 0)} مورد
                </div>
              </div>
              <div data-help="members.profile.statFines" className="p-3 rounded-xl bg-white border border-slate-200/80">
                <div className="text-slate-500">جریمه پرداخت‌نشده</div>
                <div className="text-base font-extrabold text-amber-700 tabular-nums mt-1">
                  {formatFaNumber(profile.member.unpaid_fines_afn ?? 0)} افغانی
                </div>
              </div>
            </div>

            {/* History Sub-Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <button
                type="button"
                onClick={() => setProfileTab('loans')}
                data-help="members.profile.tabLoans"
                className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
                  profileTab === 'loans' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                سوابق امانت ({toFaDigits(profile.loans.length)})
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('reservations')}
                data-help="members.profile.tabReservations"
                className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
                  profileTab === 'reservations' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                رزروها ({toFaDigits(profile.reservations.length)})
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('fines')}
                data-help="members.profile.tabFines"
                className={`px-3.5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
                  profileTab === 'fines' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                جریمه‌های تاخیر ({toFaDigits(profile.fines.length)})
              </button>
            </div>

            {/* Tab Content */}
            <div className="max-h-64 overflow-y-auto">
              {profileTab === 'loans' &&
                (profile.loans.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">تاکنون امانتی برای این عضو ثبت نشده است.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {profile.loans.map((l) => (
                      <div key={l.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-900">{l.book_title}</div>
                          <div className="text-slate-500 mt-0.5 tabular-nums">
                            <span className="font-mono-code">{l.book_barcode}</span> · امانت:{' '}
                            {formatShamsiDate(l.loan_date)} · سررسید: {formatShamsiDate(l.due_date)}
                            {l.return_date ? ` · بازگشت: ${formatShamsiDate(l.return_date)}` : ''}
                          </div>
                        </div>
                        <StatusIndicator
                          label={l.status}
                          tone={
                            l.status === 'برگشت‌داده‌شده'
                              ? 'success'
                              : l.status === 'تاخیردار'
                              ? 'danger'
                              : 'info'
                          }
                        />
                      </div>
                    ))}
                  </div>
                ))}

              {profileTab === 'reservations' &&
                (profile.reservations.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">درخواست رزروی برای این عضو ثبت نشده است.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {profile.reservations.map((r) => (
                      <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-900">{r.book_title}</div>
                          <div className="text-slate-500 mt-0.5 tabular-nums">
                            نوبت {toFaDigits(r.priority_number)} · مهلت:{' '}
                            {r.expires_at ? formatShamsiDate(r.expires_at) : '—'}
                          </div>
                        </div>
                        <StatusIndicator
                          label={r.status}
                          tone={
                            r.status === 'آماده تحویل'
                              ? 'success'
                              : r.status === 'در صف انتظار'
                              ? 'warning'
                              : 'neutral'
                          }
                        />
                      </div>
                    ))}
                  </div>
                ))}

              {profileTab === 'fines' &&
                (profile.fines.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">هیچ جریمه تاخیری برای این عضو ثبت نشده است.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {profile.fines.map((f) => (
                      <div key={f.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-900">{f.book_title}</div>
                          <div className="text-slate-500 mt-0.5 tabular-nums">
                            {toFaDigits(f.days_overdue)} روز تاخیر · مبلغ: {formatFaNumber(f.amount_afn)} افغانی
                          </div>
                        </div>
                        <StatusIndicator
                          label={f.status}
                          tone={
                            f.status === 'تسویه‌شده'
                              ? 'success'
                              : f.status === 'بخشوده‌شده'
                              ? 'info'
                              : 'danger'
                          }
                        />
                      </div>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Membership Card Modal */}
      <Modal
        open={Boolean(cardMember)}
        title="کارت رسمی عضویت کتابخانه مرکزی"
        helpId="modal.memberCard"
        onClose={() => setCardMember(null)}
        maxWidth="max-w-md"
      >
        {cardMember && (
          <div className="space-y-4">
            <div className="border-2 border-blue-600 rounded-2xl p-5 bg-gradient-to-br from-slate-50 to-blue-50/40 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-extrabold text-blue-700">{settings.library_name || 'پوهنتون غرجستان'}</div>
                  <div className="text-xs text-slate-600">کارت عضویت کتابخانه مرکزی</div>
                </div>
                <div className="font-mono-code text-xs font-bold text-blue-700">{cardMember.member_code}</div>
              </div>

              <div className="space-y-1 text-sm">
                <div className="font-extrabold text-slate-900 text-base">{cardMember.full_name}</div>
                <div className="text-xs text-slate-700">
                  {cardMember.member_type} · پوهنځی {cardMember.faculty}
                  {cardMember.semester_or_rank ? ` (${cardMember.semester_or_rank})` : ''}
                </div>
              </div>

              <div className="flex justify-center">
                <BarcodeGraphic code={cardMember.member_code} />
              </div>

              <div className="text-xs text-slate-500 pt-2 border-t border-slate-200/80 flex justify-between tabular-nums">
                <span>سقف امانت: {toFaDigits(cardMember.max_loans)} جلد</span>
                <span className="font-semibold text-slate-700">
                  اعتبار تا: {formatShamsiDate(cardMember.expiry_date)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCardMember(null)}
                data-help="members.card.close"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                بستن
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                data-help="members.card.print"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ کارت عضویت</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="تایید حذف پرونده عضو"
        message={
          pendingDelete
            ? `آیا از حذف دائمی پرونده عضو «${pendingDelete.full_name}» (${pendingDelete.member_code}) اطمینان دارید؟ اعضایی که دارای سابقه امانت، جریمه پرداخت‌نشده یا رزرو فعال باشند قابل حذف نیستند.`
            : ''
        }
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
