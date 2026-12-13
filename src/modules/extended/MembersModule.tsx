import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CreditCard, Search, Trash2, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { FACULTIES } from '../../config/modules.ts';
import { apiFetch } from '../../services/api.ts';
import type { Member, SessionUser } from '../../types/library.ts';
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

type MemberFilter = 'همه' | 'فعال' | 'تعلیق' | 'دارای امانت';

export function MembersModule({ currentUser }: { currentUser: SessionUser }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MemberFilter>('همه');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [cardMember, setCardMember] = useState<Member | null>(null);
  const [form, setForm] = useState({
    member_code: '',
    full_name: '',
    member_type: 'محصل' as Member['member_type'],
    faculty: FACULTIES[0] as string,
    semester_or_rank: 'سمستر اول',
    phone: '',
    email: '',
    max_loans: 3,
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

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
      suspended: members.filter((m) => m.status !== 'فعال').length,
      withLoans: members.filter((m) => (m.active_loans_count ?? 0) > 0).length,
    };
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'فعال' && m.status !== 'فعال') return false;
      if (statusFilter === 'تعلیق' && m.status === 'فعال') return false;
      if (statusFilter === 'دارای امانت' && (m.active_loans_count ?? 0) === 0) return false;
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
  }, [members, search, statusFilter]);

  function openNewModal() {
    setForm({
      member_code: `GH-1403-${300 + members.length}`,
      full_name: '',
      member_type: 'محصل',
      faculty: FACULTIES[0],
      semester_or_rank: 'سمستر اول',
      phone: '',
      email: '',
      max_loans: 3,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiFetch('/api/extended/members', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setModalOpen(false);
      await loadMembers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت عضو');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(m: Member) {
    const next = m.status === 'فعال' ? 'تعلیق' : 'فعال';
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

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/extended/members/${id}`, { method: 'DELETE' });
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف عضو');
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        reportTitle="فهرست اعضای رسمی کتابخانه مرکزی پوهنتون غرجستان"
        subtitle={`تعداد اعضای نمایش‌داده‌شده: ${toFaDigits(filteredMembers.length)}`}
      />

      {/* Interactive 3D Stat Cards (Click to Filter) */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل اعضا"
          value={counts.total}
          icon={Users}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
        />
        <MiniStatCard
          label="اعضای فعال"
          value={counts.active}
          icon={UserCheck}
          tone="emerald"
          active={statusFilter === 'فعال'}
          onClick={() => setStatusFilter('فعال')}
        />
        <MiniStatCard
          label="تعلیق / غیرفعال"
          value={counts.suspended}
          icon={UserMinus}
          tone="amber"
          active={statusFilter === 'تعلیق'}
          onClick={() => setStatusFilter('تعلیق')}
        />
        <MiniStatCard
          label="دارای امانت فعال"
          value={counts.withLoans}
          icon={BookOpen}
          tone="indigo"
          active={statusFilter === 'دارای امانت'}
          onClick={() => setStatusFilter('دارای امانت')}
        />
      </div>

      {/* Clean Minimal Toolbar (Instant Search + Actions) */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجوی سریع نام عضو، شماره آی‌دی یا پوهنځی..."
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
          <PrintButton label="چاپ لیست اعضا" />
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>ثبت عضو جدید</span>
          </button>
        </div>
      </div>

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
          actionLabel="ثبت عضو جدید"
          onAction={openNewModal}
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">عضو</th>
                  <th className="py-3.5 px-5 font-bold">آی‌دی</th>
                  <th className="py-3.5 px-5 font-bold">نوع / پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">سهمیه امانت</th>
                  <th className="py-3.5 px-5 font-bold">انقضا</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((m) => (
                  <tr key={m.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={m.full_name} tone={m.member_type === 'استاد' ? 'violet' : 'blue'} />
                        <div>
                          <div className="font-bold text-slate-900">{m.full_name}</div>
                          <div className="font-mono-code text-xs text-slate-400 mt-0.5">{m.phone || m.email || '—'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 font-mono-code text-xs font-bold text-slate-700">{m.member_code}</td>
                    <td className="py-4 px-5 text-xs text-slate-700">
                      <div className="font-semibold">
                        {m.member_type} · {m.faculty}
                      </div>
                      <div className="text-slate-400 mt-0.5">{m.semester_or_rank}</div>
                    </td>
                    <td className="py-4 px-5 text-xs tabular-nums font-medium text-slate-700">
                      {toFaDigits(m.active_loans_count ?? 0)} فعال / سقف {toFaDigits(m.max_loans)}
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
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCardMember(m)}
                          title="کارت عضویت قابل چاپ"
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatus(m)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                        >
                          {m.status === 'فعال' ? 'تعلیق' : 'فعال‌سازی'}
                        </button>
                        {currentUser.role === 'manager' && (
                          <button
                            type="button"
                            onClick={() => handleDelete(m.id)}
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

      <Modal open={modalOpen} title="ثبت عضویت جدید کتابخانه" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره عضویت / آی‌دی *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.member_code}
                onChange={(e) => setForm({ ...form, member_code: e.target.value })}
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
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع عضویت</label>
              <select
                value={form.member_type}
                onChange={(e) => setForm({ ...form, member_type: e.target.value as Member['member_type'] })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="محصل">محصل</option>
                <option value="استاد">استاد</option>
                <option value="کارمند علمی">کارمند علمی</option>
              </select>
            </div>
            <div>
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
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سمستر / رتبه علمی</label>
              <input
                type="text"
                value={form.semester_or_rank}
                onChange={(e) => setForm({ ...form, semester_or_rank: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سقف مجاز امانت هم‌زمان</label>
              <input
                type="number"
                min={1}
                max={20}
                value={form.max_loans}
                onChange={(e) => setForm({ ...form, max_loans: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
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
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ایمیل دانشگاهی</label>
              <input
                type="email"
                dir="ltr"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
            >
              {saving ? 'در حال ثبت...' : 'ثبت عضو'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(cardMember)} title="کارت رسمی عضویت کتابخانه مرکزی" onClose={() => setCardMember(null)} maxWidth="max-w-md">
        {cardMember && (
          <div className="space-y-4">
            <div className="border-2 border-blue-600 rounded-2xl p-5 bg-gradient-to-br from-slate-50 to-blue-50/40 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-extrabold text-blue-700">پوهنتون غرجستان</div>
                  <div className="text-xs text-slate-600">کارت عضویت کتابخانه مرکزی</div>
                </div>
                <div className="font-mono-code text-xs font-bold text-blue-700">{cardMember.member_code}</div>
              </div>
              <div className="mt-4 space-y-1.5 text-sm">
                <div className="font-extrabold text-slate-900 text-base">{cardMember.full_name}</div>
                <div className="text-xs text-slate-700">
                  {cardMember.member_type} · پوهنځی {cardMember.faculty} ({cardMember.semester_or_rank})
                </div>
                <div className="text-xs text-slate-500 pt-2 flex justify-between">
                  <span>سقف امانت: {toFaDigits(cardMember.max_loans)} جلد</span>
                  <span className="tabular-nums font-semibold">اعتبار تا: {formatShamsiDate(cardMember.expiry_date)}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
            >
              چاپ کارت عضویت
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
