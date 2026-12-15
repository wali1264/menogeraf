import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BellRing,
  CheckCircle2,
  Edit3,
  FileWarning,
  PlusCircle,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Fine, Loan, Member, SessionUser } from '../../types/library.ts';
import { formatFaNumber, formatShamsiDate, formatShamsiDateTime, sanitizeNumericInput, toEnDigits, toFaDigits } from '../../utils/format.ts';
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

type FineStatusFilter = 'همه' | 'پرداخت‌نشده' | 'تسویه‌شده' | 'بخشوده‌شده';

function getRemainingAfn(fine: Fine): number {
  if (typeof fine.remaining_afn === 'number') {
    return Math.max(0, fine.remaining_afn);
  }
  return Math.max(0, fine.amount_afn - fine.paid_amount_afn);
}

export function FinesModule({ currentUser }: { currentUser: SessionUser }) {
  const { activeFacultyNames, lists, settings } = useAppConfig();
  const canCreate = currentUser.isAdmin || currentUser.permissions.create;
  const canEdit = currentUser.isAdmin || currentUser.permissions.edit;
  const canDelete = currentUser.isAdmin || currentUser.permissions.delete;
  const canWaive = currentUser.isAdmin || currentUser.permissions.waive_fines;
  const canRecordPayment = canCreate || canEdit;

  const [fines, setFines] = useState<Fine[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FineStatusFilter>('همه');
  const [facultyFilter, setFacultyFilter] = useState('همه');

  // Settle (partial/full payment) modal
  const [settleTarget, setSettleTarget] = useState<Fine | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settleError, setSettleError] = useState('');
  const [settling, setSettling] = useState(false);

  // Manager waive modal
  const [waiveTarget, setWaiveTarget] = useState<Fine | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiveError, setWaiveError] = useState('');
  const [waiving, setWaiving] = useState(false);

  // Manual fine modal
  const [createOpen, setCreateOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [createForm, setCreateForm] = useState({
    member_id: '',
    loan_id: '',
    fine_reason: '',
    amount_afn: '',
    days_overdue: '',
    notes: '',
  });
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit fine modal
  const [editingFine, setEditingFine] = useState<Fine | null>(null);
  const [editForm, setEditForm] = useState({
    amount_afn: '',
    days_overdue: '',
    notes: '',
  });
  const [editError, setEditError] = useState('');
  const [editingSaving, setEditingSaving] = useState(false);

  // Delete confirmation
  const [pendingDelete, setPendingDelete] = useState<Fine | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Printable official receipt
  const [receiptFine, setReceiptFine] = useState<Fine | null>(null);
  const [lastUpdatedFine, setLastUpdatedFine] = useState<Fine | null>(null);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [finesRes, membersRes, loansRes] = await Promise.all([
        apiFetch<{ fines: Fine[] }>('/api/extended/fines'),
        apiFetch<{ members: Member[] }>('/api/extended/members'),
        apiFetch<{ loans: Loan[] }>('/api/extended/loans'),
      ]);
      setFines(finesRes.fines);
      setMembers(membersRes.members);
      setLoans(loansRes.loans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعات جرایم مالی');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const counts = useMemo(() => {
    const unpaid = fines.filter((f) => f.status === 'پرداخت‌نشده');
    const settled = fines.filter((f) => f.status === 'تسویه‌شده');
    const waived = fines.filter((f) => f.status === 'بخشوده‌شده');
    const totalRemainingAfn = unpaid.reduce((acc, f) => acc + getRemainingAfn(f), 0);
    const totalCollectedAfn = fines.reduce((acc, f) => acc + f.paid_amount_afn, 0);
    const totalIssuedAfn = fines.reduce((acc, f) => acc + f.amount_afn, 0);

    return {
      total: fines.length,
      unpaidCount: unpaid.length,
      settledCount: settled.length,
      waivedCount: waived.length,
      totalRemainingAfn,
      totalCollectedAfn,
      totalIssuedAfn,
    };
  }, [fines]);

  const filteredFines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fines.filter((f) => {
      if (statusFilter !== 'همه' && f.status !== statusFilter) return false;
      if (facultyFilter !== 'همه' && f.faculty !== facultyFilter) return false;
      if (!q) return true;
      return (
        f.member_name.toLowerCase().includes(q) ||
        f.member_code.toLowerCase().includes(q) ||
        f.book_title.toLowerCase().includes(q) ||
        (f.book_barcode || '').toLowerCase().includes(q) ||
        (f.notes || '').toLowerCase().includes(q)
      );
    });
  }, [fines, search, statusFilter, facultyFilter]);

  const matchingMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members.slice(0, 8);
    return members
      .filter(
        (m) =>
          m.full_name.toLowerCase().includes(q) ||
          m.member_code.toLowerCase().includes(q) ||
          m.faculty.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [members, memberSearch]);

  const memberLoans = useMemo(() => {
    if (!createForm.member_id) return [];
    const targetId = Number(createForm.member_id);
    return loans.filter((l) => l.member_id === targetId);
  }, [loans, createForm.member_id]);

  function openSettleModal(fine: Fine) {
    setSettleTarget(fine);
    setPaymentAmount('');
    setReceiptNumber('');
    setSettleNotes('');
    setSettleError('');
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!settleTarget) return;
    setSettleError('');
    const amountNum = Number(paymentAmount);
    const remaining = getRemainingAfn(settleTarget);
    if (!paymentAmount || !Number.isInteger(amountNum) || amountNum < 1) {
      setSettleError('مبلغ پرداختی باید حداقل ۱ افغانی باشد.');
      return;
    }
    if (amountNum > remaining) {
      setSettleError(`مبلغ پرداختی نمی‌تواند بیشتر از مانده جریمه (${formatFaNumber(remaining)} افغانی) باشد.`);
      return;
    }
    if (receiptNumber.trim().length > 60) {
      setSettleError('شماره قبض صندوق نباید بیشتر از ۶۰ کاراکتر باشد.');
      return;
    }
    setSettling(true);
    try {
      const res = await apiFetch<{ fine: Fine }>(`/api/extended/fines/${settleTarget.id}/settle`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'تسویه‌شده',
          payment_amount_afn: Number(paymentAmount),
          receipt_number: receiptNumber,
          notes: settleNotes,
        }),
      });
      setSettleTarget(null);
      setLastUpdatedFine(res.fine);
      setNotice(
        res.fine.status === 'تسویه‌شده'
          ? `جریمه «${res.fine.member_name}» به‌صورت کامل تسویه شد.`
          : `پرداخت قسطی به مبلغ ${formatFaNumber(Number(paymentAmount))} افغانی برای «${res.fine.member_name}» ثبت شد؛ باقی‌مانده: ${formatFaNumber(getRemainingAfn(res.fine))} افغانی.`
      );
      await loadData();
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'خطا در ثبت پرداخت جریمه');
    } finally {
      setSettling(false);
    }
  }

  function openWaiveModal(fine: Fine) {
    setWaiveTarget(fine);
    setWaiveReason('');
    setWaiveError('');
  }

  async function handleConfirmWaive(e: React.FormEvent) {
    e.preventDefault();
    if (!waiveTarget) return;
    setWaiveError('');
    setWaiving(true);
    try {
      const res = await apiFetch<{ fine: Fine }>(`/api/extended/fines/${waiveTarget.id}/settle`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'بخشوده‌شده',
          notes: waiveReason,
        }),
      });
      setWaiveTarget(null);
      setLastUpdatedFine(res.fine);
      setNotice(`جریمه «${res.fine.member_name}» با مجوز مدیر کتابخانه بخشوده شد.`);
      await loadData();
    } catch (err) {
      setWaiveError(err instanceof Error ? err.message : 'خطا در ثبت بخشودگی جریمه');
    } finally {
      setWaiving(false);
    }
  }

  const filterFaculties = useMemo(() => {
    const set = new Set(activeFacultyNames);
    fines.forEach((f) => {
      if (f.faculty) set.add(f.faculty);
    });
    return Array.from(set);
  }, [activeFacultyNames, fines]);

  function openCreateModal() {
    setMemberSearch('');
    setCreateForm({
      member_id: '',
      loan_id: '',
      fine_reason: lists.fine_reasons[0] || '',
      amount_afn: '',
      days_overdue: '',
      notes: '',
    });
    setCreateError('');
    setCreateOpen(true);
  }

  function openEditFineModal(fine: Fine) {
    setEditingFine(fine);
    setEditForm({
      amount_afn: String(fine.amount_afn),
      days_overdue: String(fine.days_overdue ?? 0),
      notes: fine.notes || '',
    });
    setEditError('');
  }

  async function handleUpdateFine(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFine) return;
    setEditError('');
    const amountNum = Number(editForm.amount_afn);
    if (!editForm.amount_afn || !Number.isInteger(amountNum) || amountNum < 1) {
      setEditError('مبلغ کل جریمه باید حداقل ۱ افغانی باشد.');
      return;
    }
    if (amountNum < editingFine.paid_amount_afn) {
      setEditError(
        `مبلغ کل جریمه نمی‌تواند کمتر از مبلغ قبلاً پرداخت‌شده (${formatFaNumber(editingFine.paid_amount_afn)} افغانی) باشد.`
      );
      return;
    }
    setEditingSaving(true);
    try {
      const res = await apiFetch<{ fine: Fine }>(`/api/extended/fines/${editingFine.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          amount_afn: amountNum,
          days_overdue: editForm.days_overdue === '' ? 0 : Number(editForm.days_overdue),
          notes: editForm.notes,
        }),
      });
      setEditingFine(null);
      setLastUpdatedFine(res.fine);
      setNotice(`جریمه «${res.fine.member_name}» با موفقیت ویرایش شد.`);
      await loadData();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'خطا در ویرایش جریمه');
    } finally {
      setEditingSaving(false);
    }
  }

  async function confirmDeleteFine() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/extended/fines/${pendingDelete.id}`, { method: 'DELETE' });
      if (lastUpdatedFine?.id === pendingDelete.id) setLastUpdatedFine(null);
      setNotice(`رکورد جریمه «${pendingDelete.member_name}» حذف شد.`);
      setPendingDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف جریمه');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateFine(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    if (!createForm.member_id) {
      setCreateError('لطفاً عضو کتابخانه را از فهرست انتخاب کنید.');
      return;
    }
    if (!createForm.fine_reason) {
      setCreateError('لطفاً علت جریمه را انتخاب کنید.');
      return;
    }
    const amountNum = Number(createForm.amount_afn);
    if (!createForm.amount_afn || !Number.isInteger(amountNum) || amountNum < 1) {
      setCreateError('مبلغ جریمه باید حداقل ۱ افغانی باشد.');
      return;
    }
    setCreating(true);
    try {
      const res = await apiFetch<{ fine: Fine }>('/api/extended/fines', {
        method: 'POST',
        body: JSON.stringify({
          member_id: Number(createForm.member_id),
          loan_id: createForm.loan_id ? Number(createForm.loan_id) : null,
          fine_reason: createForm.fine_reason,
          amount_afn: amountNum,
          days_overdue: createForm.days_overdue ? Number(createForm.days_overdue) : 0,
          notes: createForm.notes,
        }),
      });
      setCreateOpen(false);
      setLastUpdatedFine(res.fine);
      setNotice(
        `جریمه به مبلغ ${formatFaNumber(res.fine.amount_afn)} افغانی برای «${res.fine.member_name}» ثبت شد.`
      );
      await loadData();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'خطا در ثبت جریمه جدید');
    } finally {
      setCreating(false);
    }
  }

  const settleRemaining = settleTarget ? getRemainingAfn(settleTarget) : 0;

  return (
    <div className="space-y-6">
      <div className={receiptFine ? 'no-print' : ''}>
        <PrintLetterhead
          reportTitle="صورت‌حساب مالی جرایم و خسارات کتابخانه مرکزی"
          subtitle={`وضعیت: ${statusFilter} · پوهنځی: ${facultyFilter} · تعداد پرونده‌ها: ${toFaDigits(filteredFines.length)}`}
        />
      </div>

      {/* Dedicated A4 Print Official Fine Receipt */}
      {receiptFine && (
        <div className="hidden print:block p-8 bg-white text-slate-900 border-2 border-slate-800 rounded-2xl">
          <div className="flex items-start justify-between pb-4 border-b-2 border-slate-800">
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                {settings.library_name || 'پوهنتون غرجستان — کتابخانه مرکزی'}
              </h1>
              <p className="text-sm font-bold text-slate-700 mt-1">قبض رسمی تسویه و پیگیری مالی جریمه کتابخانه</p>
            </div>
            <div className="text-left text-xs text-slate-600 tabular-nums space-y-1">
              <div className="font-mono-code font-bold text-slate-900">GH-FINE-{receiptFine.id}</div>
              <div>تاریخ صدور قبض: {formatShamsiDate(new Date(), true)}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 my-6 text-sm">
            <div className="p-3.5 border border-slate-300 rounded-xl space-y-1.5">
              <div className="text-xs font-bold text-slate-500">مشخصات عضو کتابخانه</div>
              <div className="font-extrabold text-base">{receiptFine.member_name}</div>
              <div className="text-xs text-slate-700">
                شماره عضویت: <span className="font-mono-code font-bold">{receiptFine.member_code}</span>
              </div>
              <div className="text-xs text-slate-700">پوهنځی: {receiptFine.faculty}</div>
              {receiptFine.member_phone && (
                <div className="text-xs text-slate-700 tabular-nums">تماس: {receiptFine.member_phone}</div>
              )}
            </div>

            <div className="p-3.5 border border-slate-300 rounded-xl space-y-1.5">
              <div className="text-xs font-bold text-slate-500">موضوع پرونده</div>
              <div className="font-bold text-slate-900">{receiptFine.book_title}</div>
              {receiptFine.book_barcode && (
                <div className="text-xs text-slate-700">
                  بارکد کتاب: <span className="font-mono-code font-bold">{receiptFine.book_barcode}</span>
                </div>
              )}
              <div className="text-xs text-slate-700 tabular-nums">
                تاخیر ثبت‌شده: {receiptFine.days_overdue > 0 ? `${toFaDigits(receiptFine.days_overdue)} روز` : 'خسارت / جریمه متفرقه'}
              </div>
              <div className="text-xs text-slate-700 tabular-nums">
                تاریخ ثبت: {formatShamsiDate(receiptFine.recorded_at, true)}
              </div>
            </div>
          </div>

          <div className="border border-slate-300 rounded-xl p-4 bg-slate-50 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">مبلغ کل جریمه تعیین‌شده</span>
              <span className="font-bold tabular-nums">{formatFaNumber(receiptFine.amount_afn)} افغانی</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">جمع مبالغ پرداخت‌شده تاکنون</span>
              <span className="font-bold text-emerald-700 tabular-nums">
                {formatFaNumber(receiptFine.paid_amount_afn)} افغانی
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-300">
              <span className="font-bold text-slate-900">باقی‌مانده قابل پرداخت</span>
              <span className="font-extrabold text-base tabular-nums">
                {receiptFine.status === 'بخشوده‌شده'
                  ? '۰ افغانی (بخشوده‌شده)'
                  : `${formatFaNumber(getRemainingAfn(receiptFine))} افغانی`}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
              <span>وضعیت پرونده: {receiptFine.status}</span>
              <span className="tabular-nums">
                تاریخ آخرین اقدام: {receiptFine.paid_at ? formatShamsiDate(receiptFine.paid_at, true) : 'در انتظار پرداخت'}
              </span>
            </div>
            {receiptFine.notes && (
              <div className="text-xs text-slate-700 pt-2 border-t border-slate-200">
                توضیحات مالی: {receiptFine.notes}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-8 mt-10 pt-4 text-xs text-slate-600 text-center">
            <div className="border-t border-dashed border-slate-400 pt-2">مهر و امضای کتابدار / بخش مالی</div>
            <div className="border-t border-dashed border-slate-400 pt-2">امضای عضو کتابخانه</div>
          </div>
        </div>
      )}

      {/* Interactive Status KPI Filter Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل پرونده‌های جریمه"
          value={counts.total}
          icon={FileWarning}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
          helpId="fines.stat.total"
        />
        <MiniStatCard
          label="پرداخت‌نشده"
          value={counts.unpaidCount}
          icon={Banknote}
          tone="rose"
          active={statusFilter === 'پرداخت‌نشده'}
          onClick={() => setStatusFilter(statusFilter === 'پرداخت‌نشده' ? 'همه' : 'پرداخت‌نشده')}
          helpId="fines.stat.unpaid"
        />
        <MiniStatCard
          label="تسویه‌شده"
          value={counts.settledCount}
          icon={CheckCircle2}
          tone="emerald"
          active={statusFilter === 'تسویه‌شده'}
          onClick={() => setStatusFilter(statusFilter === 'تسویه‌شده' ? 'همه' : 'تسویه‌شده')}
          helpId="fines.stat.settled"
        />
        <MiniStatCard
          label="بخشوده‌شده"
          value={counts.waivedCount}
          icon={ShieldAlert}
          tone="indigo"
          active={statusFilter === 'بخشوده‌شده'}
          onClick={() => setStatusFilter(statusFilter === 'بخشوده‌شده' ? 'همه' : 'بخشوده‌شده')}
          helpId="fines.stat.waived"
        />
      </div>

      {/* Financial Summary Strip */}
      <div className="no-print grid grid-cols-1 md:grid-cols-3 gap-5">
        <div data-help="fines.summary.remaining" className="card-3d p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-slate-500">جرایم معوقه باقی‌مانده</div>
            <div className="text-2xl font-extrabold text-rose-600 tabular-nums mt-1.5">
              {formatFaNumber(counts.totalRemainingAfn)}{' '}
              <span className="text-xs font-bold text-slate-500">افغانی</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <div data-help="fines.summary.collected" className="card-3d p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-slate-500">مجموع مبالغ وصول‌شده</div>
            <div className="text-2xl font-extrabold text-emerald-600 tabular-nums mt-1.5">
              {formatFaNumber(counts.totalCollectedAfn)}{' '}
              <span className="text-xs font-bold text-slate-500">افغانی</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div data-help="fines.summary.issued" className="card-3d p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-slate-500">جمع کل جرایم ثبت‌شده</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1.5">
              {formatFaNumber(counts.totalIssuedAfn)}{' '}
              <span className="text-xs font-bold text-slate-500">افغانی</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter & Actions Toolbar */}
      <div className="no-print card-3d p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[230px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجوی نام عضو، کد عضویت، کتاب، بارکد یا توضیحات..."
              data-help="fines.search"
              className="w-full pr-10 pl-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <select
            value={facultyFilter}
            onChange={(e) => setFacultyFilter(e.target.value)}
            data-help="fines.facultyFilter"
            className="px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
          >
            <option value="همه">همه پوهنځی‌ها</option>
            {filterFaculties.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {(statusFilter !== 'همه' || facultyFilter !== 'همه' || search.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('همه');
                setFacultyFilter('همه');
                setSearch('');
              }}
              data-help="fines.resetFilter"
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              پاک‌کردن فیلترها
            </button>
          )}
          <PrintButton label="چاپ صورت‌حساب" />
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              data-help="fines.btn.create"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>ثبت جریمه / خسارت</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="no-print card-3d flex flex-wrap items-center justify-between gap-3 p-4 text-sm font-medium text-blue-900 bg-blue-50/85 border-blue-200">
          <div className="flex items-start gap-3">
            <BellRing className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
          {lastUpdatedFine && (
            <button
              type="button"
              onClick={() => setReceiptFine(lastUpdatedFine)}
              data-help="fines.notice.receiptBtn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-100/60 cursor-pointer shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>مشاهده و چاپ قبض</span>
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="no-print p-3.5 text-sm font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white/80 border border-slate-200/70 rounded-2xl animate-pulse" />
      ) : filteredFines.length === 0 ? (
        <EmptyState
          title="پرونده مالی با این مشخصات یافت نشد"
          description="جرایم تاخیر هنگام بازگشت کتاب به‌صورت خودکار ثبت می‌شوند و برای موارد خسارت یا مفقودی می‌توانید از دکمه «ثبت جریمه / خسارت» استفاده کنید."
          actionLabel={canCreate ? 'ثبت جریمه / خسارت' : undefined}
          onAction={canCreate ? openCreateModal : undefined}
          actionHelpId="fines.btn.create"
        />
      ) : (
        <div className={`card-3d overflow-hidden print-clean ${receiptFine ? 'no-print' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">عضو / پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">کتاب / موضوع جریمه</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت مالی (افغانی)</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت و تاریخ</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات مالی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFines.map((f) => {
                  const remaining = getRemainingAfn(f);
                  return (
                    <tr key={f.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-3">
                          <PersonAvatar
                            name={f.member_name}
                            tone={
                              f.status === 'پرداخت‌نشده'
                                ? 'amber'
                                : f.status === 'تسویه‌شده'
                                ? 'emerald'
                                : 'blue'
                            }
                          />
                          <div>
                            <div className="font-bold text-slate-900">{f.member_name}</div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              <span className="font-mono-code">{f.member_code}</span> · {f.faculty}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-5">
                        <div className="font-semibold text-slate-900">{f.book_title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          {f.book_barcode && <span className="font-mono-code">{f.book_barcode}</span>}
                          {f.days_overdue > 0 ? (
                            <span className="text-rose-600 font-semibold tabular-nums">
                              {toFaDigits(f.days_overdue)} روز تاخیر
                            </span>
                          ) : (
                            <span className="text-slate-500">جریمه دستی / خسارت</span>
                          )}
                        </div>
                        {f.notes && (
                          <div
                            className="text-[11px] text-slate-500 mt-1 max-w-xs truncate print:max-w-none print:whitespace-normal print:overflow-visible"
                            title={f.notes}
                          >
                            {f.notes}
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-5 tabular-nums">
                        <div className="font-extrabold text-slate-900">
                          {formatFaNumber(f.amount_afn)} <span className="text-xs font-semibold text-slate-500">افغانی</span>
                        </div>
                        <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-2">
                          {f.paid_amount_afn > 0 && (
                            <span className="text-emerald-700 font-semibold">
                              پرداختی: {formatFaNumber(f.paid_amount_afn)}
                            </span>
                          )}
                          {f.status === 'پرداخت‌نشده' && remaining > 0 && (
                            <span className="text-rose-600 font-bold">
                              باقی‌مانده: {formatFaNumber(remaining)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-5">
                        <div className="space-y-1">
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
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {f.paid_at
                              ? `اقدام: ${formatShamsiDate(f.paid_at)}`
                              : `ثبت: ${formatShamsiDate(f.recorded_at)}`}
                          </div>
                        </div>
                      </td>

                      <td className="no-print py-4 px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          {f.status === 'پرداخت‌نشده' && (
                            <>
                              {canRecordPayment && (
                                <button
                                  type="button"
                                  onClick={() => openSettleModal(f)}
                                  data-help="fines.action.settle"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>ثبت پرداخت</span>
                                </button>
                              )}
                              {canWaive && (
                                <button
                                  type="button"
                                  onClick={() => openWaiveModal(f)}
                                  data-help="fines.action.waive"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>بخشودگی</span>
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openEditFineModal(f)}
                                  data-help="fines.action.edit"
                                  title="ویرایش مبلغ و جزئیات جریمه"
                                  className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setReceiptFine(f)}
                            data-help="fines.action.receipt"
                            title="چاپ قبض رسمی مالی"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={f.status === 'تسویه‌شده' || f.paid_amount_afn > 0}
                              onClick={() => setPendingDelete(f)}
                              data-help="fines.action.delete"
                              title={
                                f.status === 'تسویه‌شده' || f.paid_amount_afn > 0
                                  ? 'به دلیل ثبت پرداخت مالی، قابل حذف نیست'
                                  : 'حذف رکورد جریمه'
                              }
                              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payment Settlement Modal (Full or Partial) */}
      <Modal
        open={Boolean(settleTarget)}
        title="ثبت پرداخت جریمه (کامل یا قسطی)"
        helpId="modal.fineSettle"
        onClose={() => setSettleTarget(null)}
        maxWidth="max-w-lg"
      >
        {settleTarget && (
          <form onSubmit={handleConfirmPayment} className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1.5">
              <div className="font-extrabold text-sm text-slate-900">{settleTarget.member_name}</div>
              <div className="text-slate-600">
                موضوع: <span className="font-semibold text-slate-800">{settleTarget.book_title}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 tabular-nums">
                <div>
                  <div className="text-slate-400">کل جریمه</div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatFaNumber(settleTarget.amount_afn)} افغانی</div>
                </div>
                <div>
                  <div className="text-slate-400">پرداخت‌شده</div>
                  <div className="font-bold text-emerald-700 mt-0.5">
                    {formatFaNumber(settleTarget.paid_amount_afn)} افغانی
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">باقی‌مانده فعلی</div>
                  <div className="font-extrabold text-rose-600 mt-0.5">{formatFaNumber(settleRemaining)} افغانی</div>
                </div>
              </div>
            </div>

            {settleError && (
              <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
                {settleError}
              </div>
            )}

            <div data-help="fines.settle.amount">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700">مبلغ پرداختی فعلی (افغانی) *</label>
                <div className="flex items-center gap-1.5">
                  {settleRemaining >= 2 && (
                    <button
                      type="button"
                      onClick={() => setPaymentAmount(String(Math.ceil(settleRemaining / 2)))}
                      data-help="fines.settle.halfBtn"
                      className="px-2 py-0.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      نصف مبلغ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(String(settleRemaining))}
                    data-help="fines.settle.fullBtn"
                    className="px-2 py-0.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                  >
                    تسویه کامل ({formatFaNumber(settleRemaining)})
                  </button>
                </div>
              </div>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(sanitizeNumericInput(e.target.value))}
                placeholder={`مبلغ به افغانی (حداکثر ${settleRemaining})`}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code font-bold tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {Number(paymentAmount) > 0 && Number(paymentAmount) < settleRemaining && (
                <div className="text-[11px] font-semibold text-amber-700 mt-1 tabular-nums">
                  پس از این پرداخت قسطی، مبلغ {formatFaNumber(settleRemaining - Number(paymentAmount))} افغانی همچنان باقی می‌ماند.
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div data-help="fines.settle.receiptNumber">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">شماره قبض / رسید صندوق</label>
                <input
                  type="text"
                  dir="ltr"
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(toEnDigits(e.target.value))}
                  placeholder="شماره قبض صندوق"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div data-help="fines.settle.notes">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">توضیحات پرداخت</label>
                <input
                  type="text"
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(toEnDigits(e.target.value))}
                  placeholder="تحویل نقدی به صندوق کتابخانه..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                data-help="fines.settle.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={settling}
                data-help="fines.settle.submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{settling ? 'در حال ثبت...' : 'تایید و ثبت پرداخت'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manager Waiver Modal */}
      <Modal
        open={Boolean(waiveTarget)}
        title="بخشودگی جریمه (اختصاصی مدیر کتابخانه)"
        helpId="modal.fineWaive"
        onClose={() => setWaiveTarget(null)}
        maxWidth="max-w-md"
      >
        {waiveTarget && (
          <form onSubmit={handleConfirmWaive} className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 space-y-1">
              <div className="font-bold">
                بخشودگی جریمه برای «{waiveTarget.member_name}» ({waiveTarget.member_code})
              </div>
              <div className="tabular-nums">
                مبلغ باقی‌مانده قابل بخشش: <span className="font-extrabold">{formatFaNumber(getRemainingAfn(waiveTarget))} افغانی</span>
              </div>
            </div>

            {waiveError && (
              <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
                {waiveError}
              </div>
            )}

            <div data-help="fines.waive.reason">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">علت یا مستند بخشودگی</label>
              <textarea
                rows={3}
                value={waiveReason}
                onChange={(e) => setWaiveReason(toEnDigits(e.target.value))}
                placeholder="مثلاً تایید ریاست پوهنځی، تعطیلی غیرمترقبه یا شرایط خاص محصل..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setWaiveTarget(null)}
                data-help="fines.waive.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={waiving}
                data-help="fines.waive.submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>{waiving ? 'در حال ثبت...' : 'تایید بخشودگی مدیر'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manual Fine Creation Modal (Damage / Lost Book / Penalty) */}
      <Modal
        open={createOpen}
        title="ثبت جریمه خسارت، مفقودی کتاب یا جریمه دستی"
        helpId="modal.fineCreate"
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateFine} className="space-y-4">
          {createError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {createError}
            </div>
          )}

          <div className="space-y-2">
            <div data-help="fines.create.memberSearch" className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">جست‌وجو و انتخاب عضو کتابخانه *</label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(toEnDigits(e.target.value))}
                  placeholder="نام، کد عضویت یا پوهنځی..."
                  className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div data-help="fines.create.memberPicker" data-help-focus-lock="true" className="max-h-36 overflow-y-auto border border-slate-200/90 rounded-xl divide-y divide-slate-100 bg-white">
              {matchingMembers.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center">عضوی با این مشخصات یافت نشد.</div>
              ) : (
                matchingMembers.map((m) => {
                  const selected = String(m.id) === createForm.member_id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCreateForm({ ...createForm, member_id: String(m.id), loan_id: '' })}
                      className={`w-full px-3.5 py-2.5 text-right flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer ${
                        selected ? 'bg-blue-50/90 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{m.full_name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono-code">{m.member_code}</span> · {m.faculty}
                        </div>
                      </div>
                      {(m.unpaid_fines_afn ?? 0) > 0 && (
                        <span className="text-[11px] font-bold text-rose-600 tabular-nums shrink-0">
                          بدهی فعلی: {formatFaNumber(m.unpaid_fines_afn ?? 0)} افغانی
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="fines.create.reason">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">علت جریمه *</label>
              <select
                required
                value={createForm.fine_reason}
                onChange={(e) => setCreateForm({ ...createForm, fine_reason: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="">انتخاب علت جریمه...</option>
                {lists.fine_reasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div data-help="fines.create.loanSelect">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">اتصال به سابقه امانت (اختیاری)</label>
              <select
                value={createForm.loan_id}
                onChange={(e) => setCreateForm({ ...createForm, loan_id: e.target.value })}
                disabled={!createForm.member_id}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600 disabled:bg-slate-100"
              >
                <option value="">بدون اتصال به امانت خاص (جریمه متفرقه)</option>
                {memberLoans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.book_title} ({l.book_barcode}) — {l.status}
                  </option>
                ))}
              </select>
            </div>

            <div data-help="fines.create.amount">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">مبلغ جریمه (افغانی) *</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                value={createForm.amount_afn}
                onChange={(e) => setCreateForm({ ...createForm, amount_afn: sanitizeNumericInput(e.target.value) })}
                placeholder="مبلغ به افغانی"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code font-bold tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="fines.create.daysOverdue">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">تعداد روز تاخیر (در صورت تاخیر)</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={createForm.days_overdue}
                onChange={(e) => setCreateForm({ ...createForm, days_overdue: sanitizeNumericInput(e.target.value) })}
                placeholder="در صورت تاخیر وارد کنید"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div data-help="fines.create.notes">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">شرح جزئیات خسارت یا توضیحات</label>
            <input
              type="text"
              value={createForm.notes}
              onChange={(e) => setCreateForm({ ...createForm, notes: toEnDigits(e.target.value) })}
              placeholder="شرح خسارت یا توضیحات..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              data-help="fines.create.cancel"
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={creating}
              data-help="fines.create.submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{creating ? 'در حال ثبت...' : 'ثبت پرونده جریمه'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Official Fine Receipt Modal */}
      <Modal
        open={Boolean(receiptFine)}
        title="قبض رسمی مالی جریمه کتابخانه"
        helpId="modal.fineReceipt"
        onClose={() => setReceiptFine(null)}
        maxWidth="max-w-lg"
      >
        {receiptFine && (
          <div className="space-y-4">
            <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                <div className="font-extrabold text-sm text-blue-700">
                  {settings.library_name || 'پوهنتون غرجستان — کتابخانه مرکزی'}
                </div>
                <span className="font-mono-code font-bold text-slate-600">GH-FINE-{receiptFine.id}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-slate-400">عضو کتابخانه</div>
                  <div className="font-bold text-slate-900 mt-0.5">{receiptFine.member_name}</div>
                  <div className="font-mono-code text-slate-500">{receiptFine.member_code}</div>
                </div>
                <div>
                  <div className="text-slate-400">موضوع / کتاب</div>
                  <div className="font-bold text-slate-900 mt-0.5">{receiptFine.book_title}</div>
                  {receiptFine.book_barcode && (
                    <div className="font-mono-code text-slate-500">{receiptFine.book_barcode}</div>
                  )}
                </div>
                <div>
                  <div className="text-slate-400">مبلغ کل جریمه</div>
                  <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                    {formatFaNumber(receiptFine.amount_afn)} افغانی
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">پرداخت‌شده تاکنون</div>
                  <div className="font-bold text-emerald-700 mt-0.5 tabular-nums">
                    {formatFaNumber(receiptFine.paid_amount_afn)} افغانی
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">باقی‌مانده</div>
                  <div className="font-extrabold text-rose-600 mt-0.5 tabular-nums">
                    {receiptFine.status === 'بخشوده‌شده'
                      ? '۰ افغانی (بخشوده‌شده)'
                      : `${formatFaNumber(getRemainingAfn(receiptFine))} افغانی`}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">وضعیت و تاریخ اقدام</div>
                  <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                    {receiptFine.status} · {receiptFine.paid_at ? formatShamsiDate(receiptFine.paid_at) : formatShamsiDateTime(receiptFine.recorded_at)}
                  </div>
                </div>
              </div>

              {receiptFine.notes && (
                <div className="pt-2 border-t border-slate-200 text-slate-600 leading-5">
                  <span className="font-bold text-slate-700">توضیحات: </span>
                  {receiptFine.notes}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReceiptFine(null)}
                data-help="fines.receipt.close"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                بستن
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                data-help="fines.receipt.print"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ قبض رسمی</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Fine Modal */}
      <Modal
        open={Boolean(editingFine)}
        title={editingFine ? `ویرایش جریمه: ${editingFine.member_name}` : 'ویرایش جریمه'}
        helpId="modal.fineEdit"
        onClose={() => setEditingFine(null)}
        maxWidth="max-w-md"
      >
        {editingFine && (
          <form onSubmit={handleUpdateFine} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                {editingFine.member_name} ({editingFine.member_code})
              </div>
              <div className="text-slate-600">
                موضوع: {editingFine.book_title} · پرداخت‌شده تاکنون: {formatFaNumber(editingFine.paid_amount_afn)} افغانی
              </div>
            </div>

            {editError && (
              <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div data-help="fines.edit.amount">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">مبلغ کل جریمه (افغانی) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  required
                  value={editForm.amount_afn}
                  onChange={(e) => setEditForm({ ...editForm, amount_afn: sanitizeNumericInput(e.target.value) })}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-code font-bold tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>

              <div data-help="fines.edit.daysOverdue">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تعداد روز تاخیر</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={editForm.days_overdue}
                  onChange={(e) => setEditForm({ ...editForm, days_overdue: sanitizeNumericInput(e.target.value) })}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div data-help="fines.edit.notes">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">توضیحات پرونده مالی</label>
              <textarea
                rows={3}
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingFine(null)}
                data-help="fines.edit.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={editingSaving}
                data-help="fines.edit.submit"
                className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                {editingSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="تایید حذف رکورد جریمه"
        message={
          pendingDelete
            ? `آیا از حذف رکورد جریمه به مبلغ ${formatFaNumber(pendingDelete.amount_afn)} افغانی برای «${pendingDelete.member_name}» اطمینان دارید؟ جریمه‌هایی که پرداخت مالی روی آن‌ها ثبت شده قابل حذف نیستند.`
            : ''
        }
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteFine}
      />
    </div>
  );
}
