import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Layers,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import type { Book, Loan, Member } from '../../types/library.ts';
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

type LoanFilter = 'همه' | 'فعال' | 'تاخیردار' | 'برگشت‌داده‌شده';

export function LoansModule() {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<LoanFilter>('همه');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    book_id: '',
    barcode: '',
    member_id: '',
    loan_days: 14,
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [loansRes, booksRes, membersRes] = await Promise.all([
        apiFetch<{ loans: Loan[] }>('/api/extended/loans'),
        apiFetch<{ books: Book[] }>('/api/books'),
        apiFetch<{ members: Member[] }>('/api/extended/members'),
      ]);
      setLoans(loansRes.loans);
      setBooks(booksRes.books);
      setMembers(membersRes.members.filter((m) => m.status === 'فعال'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری امانت‌ها');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const counts = useMemo(() => {
    return {
      total: loans.length,
      active: loans.filter((l) => l.status === 'امانت' || l.status === 'تمدید شده').length,
      overdue: loans.filter((l) => l.status === 'تاخیردار').length,
      returned: loans.filter((l) => l.status === 'برگشت‌داده‌شده').length,
    };
  }, [loans]);

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loans.filter((l) => {
      if (statusFilter === 'فعال' && l.status !== 'امانت' && l.status !== 'تمدید شده') return false;
      if (statusFilter === 'تاخیردار' && l.status !== 'تاخیردار') return false;
      if (statusFilter === 'برگشت‌داده‌شده' && l.status !== 'برگشت‌داده‌شده') return false;
      if (!q) return true;
      return (
        l.book_title.toLowerCase().includes(q) ||
        l.book_barcode.toLowerCase().includes(q) ||
        l.member_name.toLowerCase().includes(q) ||
        l.member_code.toLowerCase().includes(q) ||
        l.member_faculty.toLowerCase().includes(q)
      );
    });
  }, [loans, search, statusFilter]);

  function openNewLoan() {
    const availBook = books.find((b) => b.available_copies > 0);
    setForm({
      book_id: availBook ? String(availBook.id) : '',
      barcode: availBook ? availBook.barcode : '',
      member_id: members[0] ? String(members[0].id) : '',
      loan_days: 14,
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
      await apiFetch('/api/extended/loans', {
        method: 'POST',
        body: JSON.stringify({
          book_id: form.book_id ? Number(form.book_id) : undefined,
          barcode: form.barcode,
          member_id: Number(form.member_id),
          loan_days: Number(form.loan_days),
          notes: form.notes,
        }),
      });
      setModalOpen(false);
      setNotice('امانت کتاب با موفقیت ثبت شد و موجودی مخزن به‌روزرسانی گردید.');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت امانت');
    } finally {
      setSaving(false);
    }
  }

  async function handleReturn(loan: Loan) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        daysOverdue: number;
        fineAmount: number;
        promotedReservation: { requester_name: string; requester_code: string; book_title: string } | null;
      }>(`/api/extended/loans/${loan.id}/return`, { method: 'POST' });

      const parts = [`کتاب «${loan.book_title}» با موفقیت بازگشت داده شد.`];
      if (res.daysOverdue > 0) {
        parts.push(`جریمه ${toFaDigits(res.daysOverdue)} روز تاخیر به مبلغ ${toFaDigits(res.fineAmount)} افغانی ثبت گردید.`);
      }
      if (res.promotedReservation) {
        parts.push(
          `توجه صف رزرو: این کتاب در صف انتظار «${res.promotedReservation.requester_name}» (${res.promotedReservation.requester_code}) بود و به وضعیت «آماده تحویل» تغییر یافت!`
        );
      }
      setNotice(parts.join(' '));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازگشت کتاب');
    }
  }

  async function handleRenew(loan: Loan) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ newDueDate: string }>(`/api/extended/loans/${loan.id}/renew`, { method: 'POST' });
      setNotice(`مهلت امانت «${loan.book_title}» تا تاریخ ${formatShamsiDate(res.newDueDate)} تمدید شد.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'امکان تمدید وجود ندارد.');
    }
  }

  return (
    <div className="space-y-5">
      <PrintLetterhead
        reportTitle="دفتر گردش امانت و بازگشت کتب کتابخانه مرکزی"
        subtitle={`تعداد سوابق نمایش‌داده‌شده: ${toFaDigits(filteredLoans.length)}`}
      />

      {/* Interactive 3D Stat Cards (Click to Filter) */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل سوابق امانت"
          value={counts.total}
          icon={Layers}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
        />
        <MiniStatCard
          label="در دست امانت"
          value={counts.active}
          icon={ArrowRightLeft}
          tone="indigo"
          active={statusFilter === 'فعال'}
          onClick={() => setStatusFilter('فعال')}
        />
        <MiniStatCard
          label="دارای تاخیر"
          value={counts.overdue}
          icon={AlertTriangle}
          tone="rose"
          active={statusFilter === 'تاخیردار'}
          onClick={() => setStatusFilter('تاخیردار')}
        />
        <MiniStatCard
          label="برگشت‌داده‌شده"
          value={counts.returned}
          icon={CheckCircle2}
          tone="emerald"
          active={statusFilter === 'برگشت‌داده‌شده'}
          onClick={() => setStatusFilter('برگشت‌داده‌شده')}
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
            placeholder="جست‌وجوی سریع بارکد کتاب، عنوان، نام عضو یا پوهنځی..."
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
          <PrintButton label="چاپ گردش امانت" />
          <button
            type="button"
            onClick={openNewLoan}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            <span>ثبت امانت جدید</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="no-print card-3d flex items-start gap-3 p-4 text-sm font-medium text-blue-900 bg-blue-50/80 border-blue-200">
          <BellRing className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : filteredLoans.length === 0 ? (
        <EmptyState
          title="سابقه امانتی با این مشخصات یافت نشد"
          description="از دکمه «ثبت امانت جدید» کتاب را با اسکن بارکد به اعضای فعال تحویل دهید."
          actionLabel="ثبت امانت جدید"
          onAction={openNewLoan}
        />
      ) : (
        <div className="card-3d overflow-hidden print-clean">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">کتاب</th>
                  <th className="py-3.5 px-5 font-bold">امانت‌گیرنده</th>
                  <th className="py-3.5 px-5 font-bold">تاریخ امانت</th>
                  <th className="py-3.5 px-5 font-bold">موعد بازگشت</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLoans.map((l) => (
                  <tr key={l.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5">
                      <div className="font-bold text-slate-900">{l.book_title}</div>
                      <div className="font-mono-code text-xs text-slate-400 mt-0.5">{l.book_barcode}</div>
                    </td>
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={l.member_name} tone="blue" />
                        <div>
                          <div className="font-semibold text-slate-900">{l.member_name}</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            <span className="font-mono-code">{l.member_code}</span> · {l.member_faculty}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-5 text-xs font-medium tabular-nums text-slate-600">
                      {formatShamsiDate(l.loan_date)}
                    </td>
                    <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-700">
                      {formatShamsiDate(l.due_date)}
                      {l.return_date && (
                        <div className="text-emerald-700 mt-0.5">بازگشت: {formatShamsiDate(l.return_date)}</div>
                      )}
                    </td>
                    <td className="py-4 px-5">
                      <StatusIndicator
                        label={l.status}
                        tone={
                          l.status === 'برگشت‌داده‌شده'
                            ? 'success'
                            : l.status === 'تاخیردار'
                            ? 'danger'
                            : l.status === 'تمدید شده'
                            ? 'warning'
                            : 'info'
                        }
                      />
                    </td>
                    <td className="no-print py-4 px-5">
                      {l.status !== 'برگشت‌داده‌شده' && (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleReturn(l)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>بازگشت کتاب</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRenew(l)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>تمدید ۷ روز</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={modalOpen} title="ثبت امانت کتاب (پشتیبانی از بارکدخوان)" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">اسکن بارکد کتاب یا انتخاب از لیست *</label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                type="text"
                dir="ltr"
                value={form.barcode}
                onChange={(e) => {
                  const code = e.target.value.toUpperCase();
                  const matched = books.find((b) => b.barcode === code);
                  setForm({ ...form, barcode: code, book_id: matched ? String(matched.id) : '' });
                }}
                placeholder="GHU-10001"
                className="px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <select
                value={form.book_id}
                onChange={(e) => {
                  const matched = books.find((b) => String(b.id) === e.target.value);
                  setForm({ ...form, book_id: e.target.value, barcode: matched ? matched.barcode : form.barcode });
                }}
                className="md:col-span-2 px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="">انتخاب کتاب...</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id} disabled={b.available_copies === 0}>
                    {b.title} ({b.barcode}) — موجود: {toFaDigits(b.available_copies)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">عضو امانت‌گیرنده *</label>
              <select
                required
                value={form.member_id}
                onChange={(e) => setForm({ ...form, member_id: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.member_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">مدت امانت (روز)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={form.loan_days}
                onChange={(e) => setForm({ ...form, loan_days: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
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
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>{saving ? 'در حال ثبت...' : 'تایید و تحویل کتاب'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
