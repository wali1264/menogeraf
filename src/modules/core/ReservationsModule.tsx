import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Layers,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { FACULTIES } from '../../config/modules.ts';
import { apiFetch } from '../../services/api.ts';
import type { Book, Member, Reservation, SessionUser } from '../../types/library.ts';
import { formatShamsiDate, formatShamsiDateTime, toEnDigits, toFaDigits } from '../../utils/format.ts';
import {
  EmptyState,
  MiniStatCard,
  Modal,
  PersonAvatar,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

export function ReservationsModule({
  currentUser,
  preselectedBook,
  onClearPreselected,
  onIssueLoan,
}: {
  currentUser: SessionUser;
  preselectedBook: Book | null;
  onClearPreselected: () => void;
  onIssueLoan: (reservation: Reservation) => void;
}) {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('همه');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    book_id: '',
    requester_name: '',
    requester_code: '',
    faculty: FACULTIES[0] as string,
    phone: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [resData, booksData, membersData] = await Promise.all([
        apiFetch<{ reservations: Reservation[] }>('/api/reservations'),
        apiFetch<{ books: Book[] }>('/api/books'),
        apiFetch<{ members: Member[] }>('/api/extended/members').catch(() => ({ members: [] as Member[] })),
      ]);
      setReservations(resData.reservations);
      setBooks(booksData.books);
      setMembers(membersData.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری صف رزرو');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (preselectedBook) {
      setForm((prev) => ({
        ...prev,
        book_id: String(preselectedBook.id),
      }));
      setFormError('');
      setModalOpen(true);
      onClearPreselected();
    }
  }, [preselectedBook, onClearPreselected]);

  const counts = useMemo(() => {
    return {
      total: reservations.length,
      ready: reservations.filter((r) => r.status === 'آماده تحویل').length,
      waiting: reservations.filter((r) => r.status === 'در صف انتظار').length,
      done: reservations.filter((r) => r.status === 'تحویل‌داده‌شده').length,
    };
  }, [reservations]);

  const readyCountByBook = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of reservations) {
      if (r.status === 'آماده تحویل') {
        map.set(r.book_id, (map.get(r.book_id) ?? 0) + 1);
      }
    }
    return map;
  }, [reservations]);

  const filteredReservations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reservations.filter((r) => {
      if (statusFilter !== 'همه' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.requester_name.toLowerCase().includes(q) ||
        r.requester_code.toLowerCase().includes(q) ||
        r.book_title.toLowerCase().includes(q) ||
        r.book_barcode.toLowerCase().includes(q)
      );
    });
  }, [reservations, search, statusFilter]);

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter(
        (m) =>
          m.full_name.toLowerCase().includes(q) ||
          m.member_code.toLowerCase().includes(q) ||
          (m.phone || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [members, memberQuery]);

  function openNewModal() {
    setMemberQuery('');
    setForm({
      book_id: '',
      requester_name: '',
      requester_code: '',
      faculty: FACULTIES[0],
      phone: '',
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
      await apiFetch('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          book_id: Number(form.book_id),
        }),
      });
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت رزرو کتاب');
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(id: number, status: Reservation['status']) {
    try {
      await apiFetch(`/api/reservations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت رزرو');
    }
  }

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/reservations/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف رزرو');
    }
  }

  const selectedBookObj = books.find((b) => String(b.id) === form.book_id);

  function statusTone(status: Reservation['status']) {
    switch (status) {
      case 'آماده تحویل':
        return 'success';
      case 'در صف انتظار':
        return 'warning';
      case 'تحویل‌داده‌شده':
        return 'info';
      default:
        return 'neutral';
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        reportTitle="گزارش صف انتظار و رزرواسیون کتب کتابخانه مرکزی"
        subtitle={`تعداد درخواست‌ها: ${toFaDigits(filteredReservations.length)}`}
      />

      {/* Interactive 3D Stat Cards (Click to Filter) */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل درخواست‌ها"
          value={counts.total}
          icon={Layers}
          tone="blue"
          helpId="reservations.stat.total"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
        />
        <MiniStatCard
          label="آماده تحویل"
          value={counts.ready}
          icon={Sparkles}
          tone="emerald"
          helpId="reservations.stat.ready"
          active={statusFilter === 'آماده تحویل'}
          onClick={() => setStatusFilter('آماده تحویل')}
        />
        <MiniStatCard
          label="در صف انتظار"
          value={counts.waiting}
          icon={Clock}
          tone="amber"
          helpId="reservations.stat.waiting"
          active={statusFilter === 'در صف انتظار'}
          onClick={() => setStatusFilter('در صف انتظار')}
        />
        <MiniStatCard
          label="تحویل‌داده‌شده"
          value={counts.done}
          icon={BookmarkCheck}
          tone="indigo"
          helpId="reservations.stat.done"
          active={statusFilter === 'تحویل‌داده‌شده'}
          onClick={() => setStatusFilter('تحویل‌داده‌شده')}
        />
      </div>

      {/* Clean Minimal Toolbar (Instant Search + Actions) */}
      <div className="no-print card-3d p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-help="reservations.search"
            value={search}
            onChange={(e) => setSearch(toEnDigits(e.target.value))}
            placeholder="جست‌وجوی سریع متقاضی، کد محصلی، کتاب یا بارکد..."
            className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {statusFilter !== 'همه' && (
            <button
              type="button"
              data-help="reservations.resetFilter"
              onClick={() => setStatusFilter('همه')}
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              نمایش همه
            </button>
          )}
          <PrintButton label="چاپ لیست" />
          <button
            type="button"
            data-help="reservations.btn.create"
            onClick={openNewModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>ثبت رزرو</span>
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
      ) : filteredReservations.length === 0 ? (
        <EmptyState
          title="درخواستی با این مشخصات یافت نشد"
          description="می‌توانید فیلتر وضعیت را تغییر دهید یا یک رزرو جدید در صف انتظار ثبت کنید."
          actionLabel="ثبت رزرو"
          onAction={openNewModal}
          actionHelpId="reservations.btn.create"
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold w-20">نوبت</th>
                  <th className="py-3.5 px-5 font-bold">کتاب</th>
                  <th className="py-3.5 px-5 font-bold">متقاضی</th>
                  <th className="py-3.5 px-5 font-bold">پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">مهلت</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReservations.map((r) => (
                  <tr key={r.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-blue-50 text-blue-700 text-xs font-extrabold tabular-nums">
                        {toFaDigits(r.priority_number)}
                      </span>
                    </td>
                    <td className="py-4 px-5">
                      <div className="font-bold text-slate-900">{r.book_title}</div>
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                        <span className="font-mono-code">{r.book_barcode}</span>
                        <span>·</span>
                        <span className="tabular-nums">{toFaDigits(r.available_copies)} موجود</span>
                      </div>
                    </td>
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={r.requester_name} tone={r.status === 'آماده تحویل' ? 'emerald' : 'amber'} />
                        <div>
                          <div className="font-semibold text-slate-900">{r.requester_name}</div>
                          <div className="font-mono-code text-xs text-slate-400 mt-0.5">{r.requester_code}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 text-xs">
                      <div className="font-semibold text-slate-700">{r.faculty}</div>
                      {r.phone && <div className="font-mono-code text-slate-400 mt-0.5">{r.phone}</div>}
                    </td>
                    <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-600">
                      {r.expires_at
                        ? r.expires_at.length > 10
                          ? formatShamsiDateTime(r.expires_at)
                          : formatShamsiDate(r.expires_at)
                        : r.status === 'در صف انتظار'
                        ? 'در انتظار نوبت'
                        : '—'}
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator label={r.status} tone={statusTone(r.status)} />
                    </td>
                    <td className="no-print py-4 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        {r.status === 'در صف انتظار' && (
                          <button
                            type="button"
                            data-help="reservations.action.markReady"
                            disabled={r.available_copies <= (readyCountByBook.get(r.book_id) ?? 0)}
                            onClick={() => updateStatus(r.id, 'آماده تحویل')}
                            title={
                              r.available_copies <= (readyCountByBook.get(r.book_id) ?? 0)
                                ? 'نسخه آزادی در قفسه برای آماده‌سازی موجود نیست'
                                : 'تغییر وضعیت به آماده تحویل'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>آماده شد</span>
                          </button>
                        )}
                        {r.status === 'آماده تحویل' && r.available_copies > 0 && (
                          <button
                            type="button"
                            data-help="reservations.action.issueLoan"
                            onClick={() => onIssueLoan(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>تحویل به امانت</span>
                          </button>
                        )}
                        {(r.status === 'در صف انتظار' || r.status === 'آماده تحویل') && (
                          <button
                            type="button"
                            data-help="reservations.action.cancel"
                            onClick={() => updateStatus(r.id, 'لغو شده')}
                            title="لغو رزرو"
                            className="p-2 text-slate-400 hover:text-amber-700 hover:bg-amber-50 rounded-lg cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                        {currentUser.role === 'manager' && (
                          <button
                            type="button"
                            data-help="reservations.action.delete"
                            onClick={() => handleDelete(r.id)}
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

      {/* New Reservation Modal */}
      <Modal
        open={modalOpen}
        title="ثبت درخواست رزرو کتاب"
        onClose={() => setModalOpen(false)}
        helpId="modal.reservationForm"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div data-help="reservations.form.book">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">انتخاب کتاب *</label>
            <select
              required
              value={form.book_id}
              onChange={(e) => setForm({ ...form, book_id: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
            >
              <option value="">یک کتاب را انتخاب کنید...</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} ({b.barcode}) — موجودی: {toFaDigits(b.available_copies)}
                </option>
              ))}
            </select>
            {selectedBookObj && (
              <p className="text-xs text-slate-500 mt-1.5">
                {selectedBookObj.available_copies === 0
                  ? 'کتاب در امانت است؛ درخواست در صف انتظار ثبت می‌شود.'
                  : 'در صورت نبودن نفر منتظر پیشین، رزرو فوراً با وضعیت «آماده تحویل» و بر اساس مهلت نگهداری تنظیمات ثبت می‌شود.'}
              </p>
            )}
          </div>

          {members.length > 0 && (
            <div data-help="reservations.form.memberSearch" data-help-focus-lock="true" className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2">
              <label className="block text-[11px] font-bold text-slate-600">
                انتخاب سریع از اعضای رسمی (اختیاری — برای پرکردن خودکار مشخصات)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(toEnDigits(e.target.value))}
                  placeholder="جست‌وجوی نام یا کد عضویت عضو..."
                  className="w-full pr-8 pl-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              {filteredMembers.length > 0 && (
                <div className="divide-y divide-slate-100 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  {filteredMembers.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({
                          ...prev,
                          requester_name: m.full_name,
                          requester_code: m.member_code,
                          faculty: (FACULTIES as readonly string[]).includes(m.faculty) ? m.faculty : prev.faculty,
                          phone: m.phone || prev.phone,
                        }));
                        setMemberQuery('');
                      }}
                      className="w-full px-3 py-2 text-right flex items-center justify-between gap-2 text-xs hover:bg-blue-50/60 cursor-pointer"
                    >
                      <span className="font-bold text-slate-800">{m.full_name}</span>
                      <span className="font-mono-code text-[11px] text-slate-500">
                        {m.member_code} · {m.faculty}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="reservations.form.requesterName">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نام متقاضی *</label>
              <input
                type="text"
                required
                value={form.requester_name}
                onChange={(e) => setForm({ ...form, requester_name: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="reservations.form.requesterCode">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کد محصلی / آی‌دی *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.requester_code}
                onChange={(e) => setForm({ ...form, requester_code: toEnDigits(e.target.value) })}
                placeholder="شماره آی‌دی / کارت"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="reservations.form.faculty">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">پوهنځی *</label>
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

            <div data-help="reservations.form.phone">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره تماس</label>
              <input
                type="text"
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: toEnDigits(e.target.value) })}
                placeholder="شماره تماس"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-2" data-help="reservations.form.notes">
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
              data-help="reservations.form.cancel"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="reservations.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ثبت...' : 'ثبت در صف رزرو'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
