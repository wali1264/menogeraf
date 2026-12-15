import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Barcode,
  BellRing,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Edit3,
  Layers,
  PlusCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Book, Loan, LoanPolicy, LoanPrefill, Member, ReturnPreview, SessionUser } from '../../types/library.ts';
import {
  addLocalDaysIso,
  formatFaNumber,
  formatShamsiDate,
  getLocalIsoDate,
  sanitizeNumericInput,
  toEnDigits,
  toFaDigits,
} from '../../utils/format.ts';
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

type LoanFilter = 'همه' | 'فعال' | 'تاخیردار' | 'برگشت‌داده‌شده';

interface ScanResult {
  book: Book;
  activeLoans: Loan[];
}

export function LoansModule({
  currentUser,
  prefill,
  onClearPrefill,
}: {
  currentUser: SessionUser;
  prefill?: LoanPrefill | null;
  onClearPrefill?: () => void;
}) {
  const { activeFacultyNames, settings } = useAppConfig();
  const canCreate = currentUser.isAdmin || currentUser.permissions.create;
  const canEdit = currentUser.isAdmin || currentUser.permissions.edit;
  const canDelete = currentUser.isAdmin || currentUser.permissions.delete;

  const [loans, setLoans] = useState<Loan[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [policy, setPolicy] = useState<LoanPolicy>({
    library_name: settings.library_name || 'کتابخانه مرکزی پوهنتون غرجستان',
    max_loan_days: Number(settings.max_loan_days) || 14,
    daily_fine_afn: Number(settings.daily_fine_afn) || 20,
    default_renew_days: Number(settings.default_renew_days) || 7,
  });

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<LoanFilter>('همه');
  const [facultyFilter, setFacultyFilter] = useState('همه');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastReceiptCandidate, setLastReceiptCandidate] = useState<Loan | null>(null);

  // Quick Barcode Circulation Desk
  const [scanCode, setScanCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  // New Loan Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [reservationContext, setReservationContext] = useState<Extract<LoanPrefill, { kind: 'reservation' }>['reservation'] | null>(null);
  const [quickRegisteringMember, setQuickRegisteringMember] = useState(false);
  const [form, setForm] = useState({
    book_id: '',
    barcode: '',
    member_id: '',
    loan_days: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Edit Loan Modal
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [editForm, setEditForm] = useState({ due_date: '', notes: '' });
  const [editError, setEditError] = useState('');
  const [editingSaving, setEditingSaving] = useState(false);

  // Delete confirmation
  const [pendingDelete, setPendingDelete] = useState<Loan | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Return Preview Modal
  const [returnPreview, setReturnPreview] = useState<ReturnPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirmingReturn, setConfirmingReturn] = useState(false);

  // Printable Receipt Modal
  const [receiptLoan, setReceiptLoan] = useState<Loan | null>(null);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [loansRes, booksRes, membersRes] = await Promise.all([
        apiFetch<{ loans: Loan[]; policy?: LoanPolicy }>('/api/extended/loans'),
        apiFetch<{ books: Book[] }>('/api/books'),
        apiFetch<{ members: Member[] }>('/api/extended/members'),
      ]);
      setLoans(loansRes.loans);
      if (loansRes.policy) setPolicy(loansRes.policy);
      setBooks(booksRes.books);
      setMembers(membersRes.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری امانت‌ها');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  // Handle prefill from BooksModule ("امانت") or ReservationsModule ("تحویل به امانت")
  useEffect(() => {
    if (!prefill || loading) return;

    if (prefill.kind === 'book') {
      const book = prefill.book;
      setReservationContext(null);
      setMemberSearch('');
      setForm({
        book_id: String(book.id),
        barcode: book.barcode,
        member_id: '',
        loan_days: '',
        notes: '',
      });
      setFormError('');
      setModalOpen(true);
      onClearPrefill?.();
    } else if (prefill.kind === 'reservation') {
      const resv = prefill.reservation;
      const matchedBook = books.find((b) => b.id === resv.book_id);
      const matchedMember = members.find(
        (m) => m.member_code.toUpperCase() === resv.requester_code.toUpperCase()
      );
      setReservationContext(resv);
      setMemberSearch(matchedMember ? matchedMember.member_code : resv.requester_name);
      setForm({
        book_id: String(resv.book_id),
        barcode: matchedBook?.barcode || resv.book_barcode,
        member_id: matchedMember ? String(matchedMember.id) : '',
        loan_days: '',
        notes: `تحویل از صف رزرو (نوبت ${resv.priority_number})`,
      });
      setFormError('');
      setModalOpen(true);
      onClearPrefill?.();
    } else if (prefill.kind === 'member') {
      const m = prefill.member;
      setReservationContext(null);
      setMemberSearch(m.member_code);
      setForm({
        book_id: '',
        barcode: '',
        member_id: String(m.id),
        loan_days: '',
        notes: '',
      });
      setFormError('');
      setModalOpen(true);
      onClearPrefill?.();
    }
  }, [prefill, loading, books, members, policy.max_loan_days, onClearPrefill]);

  const activeMembers = useMemo(() => members.filter((m) => m.status === 'فعال'), [members]);

  const matchingMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return activeMembers;
    return activeMembers.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q) ||
        m.faculty.toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q)
    );
  }, [activeMembers, memberSearch]);

  const selectedMember = useMemo(
    () => members.find((m) => String(m.id) === form.member_id) || null,
    [members, form.member_id]
  );

  const selectedBook = useMemo(
    () => books.find((b) => String(b.id) === form.book_id) || null,
    [books, form.book_id]
  );

  const trimmedTypedBarcode = form.barcode.trim().toUpperCase();
  const barcodeExactMatch = useMemo(
    () => (trimmedTypedBarcode ? books.find((b) => b.barcode.toUpperCase() === trimmedTypedBarcode) || null : null),
    [books, trimmedTypedBarcode]
  );

  const computedDueDate = useMemo(() => {
    const parsed = Number(form.loan_days);
    const days = form.loan_days && Number.isFinite(parsed) && parsed > 0 ? parsed : policy.max_loan_days;
    return addLocalDaysIso(days);
  }, [form.loan_days, policy.max_loan_days]);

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
      if (facultyFilter !== 'همه' && l.member_faculty !== facultyFilter && l.book_faculty !== facultyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        l.book_title.toLowerCase().includes(q) ||
        l.book_barcode.toLowerCase().includes(q) ||
        l.member_name.toLowerCase().includes(q) ||
        l.member_code.toLowerCase().includes(q) ||
        l.member_faculty.toLowerCase().includes(q)
      );
    });
  }, [loans, search, statusFilter, facultyFilter]);

  const defaultRenewDays = policy.default_renew_days ?? (Number(settings.default_renew_days) || 7);

  const filterFaculties = useMemo(() => {
    const set = new Set(activeFacultyNames);
    loans.forEach((l) => {
      if (l.member_faculty) set.add(l.member_faculty);
      if (l.book_faculty) set.add(l.book_faculty);
    });
    return Array.from(set);
  }, [activeFacultyNames, loans]);

  function openNewLoan(bookOverride?: Book) {
    if (!canCreate) return;
    setReservationContext(null);
    setMemberSearch('');
    setForm({
      book_id: bookOverride ? String(bookOverride.id) : '',
      barcode: bookOverride ? bookOverride.barcode : '',
      member_id: '',
      loan_days: '',
      notes: '',
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleQuickScan(e: React.FormEvent) {
    e.preventDefault();
    const code = scanCode.trim().toUpperCase();
    if (!code) return;

    setScanning(true);
    setError('');
    setScanResult(null);

    try {
      const res = await apiFetch<ScanResult>(`/api/extended/loans/scan/${encodeURIComponent(code)}`);
      setScanCode('');

      const freeUnreservedCopies = Math.max(
        0,
        res.book.available_copies - (res.book.ready_reservations_count ?? 0)
      );

      if (res.activeLoans.length === 1 && res.book.available_copies === 0 && (canCreate || canEdit)) {
        await openReturnPreview(res.activeLoans[0]);
      } else if (res.activeLoans.length === 0 && freeUnreservedCopies > 0 && canCreate) {
        openNewLoan(res.book);
      } else {
        setScanResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بررسی بارکد');
    } finally {
      setScanning(false);
    }
  }

  async function handleQuickRegisterReservationMember() {
    if (!reservationContext) return;
    setQuickRegisteringMember(true);
    setFormError('');
    try {
      const created = await apiFetch<{ member: Member }>('/api/extended/members', {
        method: 'POST',
        body: JSON.stringify({
          member_code: reservationContext.requester_code,
          full_name: reservationContext.requester_name,
          member_type: 'محصل',
          faculty: reservationContext.faculty,
          semester_or_rank: 'ثبت از صف رزرو',
          phone: reservationContext.phone,
          max_loans: Number(settings.default_max_loans_student) || 3,
        }),
      });
      await loadData();
      setForm((prev) => ({ ...prev, member_id: String(created.member.id) }));
      setMemberSearch(created.member.member_code);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت خودکار عضویت متقاضی');
    } finally {
      setQuickRegisteringMember(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.member_id) {
      setFormError('لطفاً ابتدا عضو امانت‌گیرنده را از فهرست انتخاب کنید.');
      return;
    }
    if (form.loan_days !== '') {
      const parsedDays = Number(form.loan_days);
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 180) {
        setFormError('مدت امانت باید عددی بین ۱ تا ۱۸۰ روز باشد.');
        return;
      }
    }
    if (duplicateActiveLoan) {
      setFormError('یک نسخه از همین کتاب هم‌اکنون در امانت این عضو قرار دارد.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      const res = await apiFetch<{ loan: Loan }>('/api/extended/loans', {
        method: 'POST',
        body: JSON.stringify({
          book_id: form.book_id ? Number(form.book_id) : undefined,
          barcode: form.barcode,
          member_id: Number(form.member_id),
          loan_days: form.loan_days ? Number(form.loan_days) : undefined,
          notes: form.notes,
          reservation_id: reservationContext?.id,
        }),
      });
      setModalOpen(false);
      setScanResult(null);
      setReservationContext(null);
      setLastReceiptCandidate(res.loan);
      setNotice(`امانت کتاب «${res.loan.book_title}» به نام ${res.loan.member_name} ثبت شد و موجودی مخزن به‌روزرسانی گردید.`);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت امانت');
    } finally {
      setSaving(false);
    }
  }

  async function openReturnPreview(loan: Loan) {
    setLoadingPreview(true);
    setError('');
    try {
      const preview = await apiFetch<ReturnPreview>(`/api/extended/loans/${loan.id}/return-preview`);
      setReturnPreview(preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در محاسبه وضعیت بازگشت');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function confirmReturn() {
    if (!returnPreview) return;
    setConfirmingReturn(true);
    setError('');
    setNotice('');
    try {
      const targetLoan = returnPreview.loan;
      const res = await apiFetch<{
        loan: Loan;
        daysOverdue: number;
        fineAmount: number;
        promotedReservation: { requester_name: string; requester_code: string; book_title: string } | null;
      }>(`/api/extended/loans/${targetLoan.id}/return`, { method: 'POST' });

      setReturnPreview(null);
      setScanResult(null);
      setLastReceiptCandidate(res.loan);

      const parts = [`کتاب «${targetLoan.book_title}» با موفقیت بازگشت داده شد.`];
      if (res.daysOverdue > 0) {
        parts.push(`جریمه ${toFaDigits(res.daysOverdue)} روز تاخیر به مبلغ ${formatFaNumber(res.fineAmount)} افغانی ثبت گردید.`);
      }
      if (res.promotedReservation) {
        parts.push(
          `توجه صف رزرو: این کتاب در صف انتظار «${res.promotedReservation.requester_name}» (${res.promotedReservation.requester_code}) بود و به وضعیت «آماده تحویل» تغییر یافت!`
        );
      }
      setNotice(parts.join(' '));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت بازگشت کتاب');
    } finally {
      setConfirmingReturn(false);
    }
  }

  async function handleRenew(loan: Loan) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ newDueDate: string }>(`/api/extended/loans/${loan.id}/renew`, {
        method: 'POST',
        body: JSON.stringify({ days: defaultRenewDays }),
      });
      setLastReceiptCandidate(null);
      setNotice(
        `مهلت امانت «${loan.book_title}» به مدت ${toFaDigits(defaultRenewDays)} روز تا تاریخ ${formatShamsiDate(res.newDueDate)} تمدید شد.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'امکان تمدید وجود ندارد.');
    }
  }

  function openEditLoanModal(loan: Loan) {
    setEditingLoan(loan);
    setEditForm({
      due_date: loan.due_date || '',
      notes: loan.notes || '',
    });
    setEditError('');
  }

  async function handleUpdateLoan(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLoan) return;
    if (!editForm.due_date) {
      setEditError('لطفاً تاریخ سررسید جدید را انتخاب کنید.');
      return;
    }
    setEditingSaving(true);
    setEditError('');
    try {
      const res = await apiFetch<{ loan: Loan }>(`/api/extended/loans/${editingLoan.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          due_date: editForm.due_date,
          notes: editForm.notes,
        }),
      });
      setEditingLoan(null);
      setLastReceiptCandidate(res.loan);
      setNotice(`اطلاعات امانت «${res.loan.book_title}» برای ${res.loan.member_name} با موفقیت اصلاح شد.`);
      await loadData();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'خطا در ویرایش امانت');
    } finally {
      setEditingSaving(false);
    }
  }

  async function confirmDeleteLoan() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/extended/loans/${pendingDelete.id}`, { method: 'DELETE' });
      if (lastReceiptCandidate?.id === pendingDelete.id) setLastReceiptCandidate(null);
      setNotice(
        `سابقه امانت «${pendingDelete.book_title}» حذف شد${pendingDelete.status !== 'برگشت‌داده‌شده' ? ' و نسخه کتاب به مخزن بازگشت' : ''}.`
      );
      setPendingDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف سابقه امانت');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  function renderCountdownBadge(loan: Loan) {
    if (loan.status === 'برگشت‌داده‌شده') {
      return (
        <div className="text-[11px] font-medium text-emerald-700 mt-0.5">
          بازگشت: {formatShamsiDate(loan.return_date)}
        </div>
      );
    }

    const overdueDays = loan.days_overdue ?? 0;
    const remaining = loan.days_remaining ?? 0;

    if (overdueDays > 0 || loan.status === 'تاخیردار') {
      return (
        <div className="text-[11px] font-bold text-rose-600 mt-0.5 tabular-nums">
          {toFaDigits(overdueDays)} روز تاخیر · {formatFaNumber(loan.estimated_fine_afn ?? overdueDays * policy.daily_fine_afn)} افغانی
        </div>
      );
    }

    if (remaining === 0) {
      return <div className="text-[11px] font-bold text-amber-600 mt-0.5">سررسید امروز</div>;
    }

    return (
      <div className={`text-[11px] font-medium mt-0.5 tabular-nums ${remaining <= 2 ? 'text-amber-600' : 'text-slate-400'}`}>
        {toFaDigits(remaining)} روز باقیمانده
      </div>
    );
  }

  const todayIso = getLocalIsoDate();
  const memberExpired = Boolean(
    selectedMember &&
      (selectedMember.status === 'منقضی' ||
        (selectedMember.expiry_date && selectedMember.expiry_date < todayIso))
  );
  const memberSuspended = Boolean(selectedMember && selectedMember.status === 'تعلیق');
  const memberQuotaFull = Boolean(
    selectedMember && (selectedMember.active_loans_count ?? 0) >= selectedMember.max_loans
  );
  const duplicateActiveLoan = Boolean(
    selectedBook &&
      selectedMember &&
      loans.some(
        (l) =>
          l.book_id === selectedBook.id &&
          l.member_id === selectedMember.id &&
          l.status !== 'برگشت‌داده‌شده'
      )
  );

  return (
    <div className="space-y-5">
      {/* Main table print letterhead (suppressed while printing single loan receipt) */}
      <div className={receiptLoan ? 'no-print' : ''}>
        <PrintLetterhead
          reportTitle="دفتر گردش امانت و بازگشت کتب کتابخانه مرکزی"
          subtitle={`فیلتر: ${statusFilter} · پوهنځی: ${facultyFilter} · تعداد سوابق: ${toFaDigits(filteredLoans.length)}`}
        />
      </div>

      {/* Dedicated A4 Print Receipt (active only when printing a single loan/return receipt) */}
      {receiptLoan && (
        <div className="hidden print:block p-6 border-2 border-slate-800 rounded-xl space-y-6">
          <div className="flex items-start justify-between border-b-2 border-slate-800 pb-4">
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">{policy.library_name}</h1>
              <p className="text-sm font-bold text-slate-700 mt-1">
                {receiptLoan.status === 'برگشت‌داده‌شده' ? 'رسید رسمی تحویل و بازگشت کتاب' : 'برگه رسمی امانت کتاب'}
              </p>
            </div>
            <div className="text-left text-xs text-slate-700 tabular-nums space-y-1">
              <div>شماره سند: GH-LOAN-{toFaDigits(receiptLoan.id)}</div>
              <div>تاریخ چاپ: {formatShamsiDate(new Date(), true)}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="p-3 border border-slate-300 rounded-lg space-y-1.5">
              <div className="text-xs font-bold text-slate-500">مشخصات کتاب</div>
              <div className="font-bold text-slate-900">{receiptLoan.book_title}</div>
              <div className="text-xs text-slate-700">بارکد: {receiptLoan.book_barcode}</div>
              <div className="text-xs text-slate-700">قفسه: {receiptLoan.shelf_location || '—'}</div>
            </div>
            <div className="p-3 border border-slate-300 rounded-lg space-y-1.5">
              <div className="text-xs font-bold text-slate-500">مشخصات امانت‌گیرنده</div>
              <div className="font-bold text-slate-900">{receiptLoan.member_name}</div>
              <div className="text-xs text-slate-700">آی‌دی عضویت: {receiptLoan.member_code}</div>
              <div className="text-xs text-slate-700">پوهنځی: {receiptLoan.member_faculty}</div>
            </div>
          </div>

          <table className="w-full text-right text-sm border-collapse">
            <thead>
              <tr>
                <th>تاریخ امانت</th>
                <th>موعد بازگشت</th>
                <th>تاریخ بازگشت واقعی</th>
                <th>وضعیت</th>
                <th>تاخیر / جریمه</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{formatShamsiDate(receiptLoan.loan_date, true)}</td>
                <td>{formatShamsiDate(receiptLoan.due_date, true)}</td>
                <td>{receiptLoan.return_date ? formatShamsiDate(receiptLoan.return_date, true) : '—'}</td>
                <td>{receiptLoan.status}</td>
                <td>
                  {receiptLoan.status === 'برگشت‌داده‌شده'
                    ? (receiptLoan.recorded_fine_afn ?? 0) > 0
                      ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (${formatFaNumber(receiptLoan.recorded_fine_afn ?? 0)} افغانی · ${receiptLoan.recorded_fine_status || 'ثبت‌شده'})`
                      : (receiptLoan.days_overdue ?? 0) > 0
                      ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (بدون جریمه مالی)`
                      : 'بدون جریمه'
                    : (receiptLoan.days_overdue ?? 0) > 0
                    ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (${formatFaNumber(receiptLoan.estimated_fine_afn ?? (receiptLoan.days_overdue ?? 0) * policy.daily_fine_afn)} افغانی)`
                    : 'بدون جریمه'}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="pt-8 grid grid-cols-2 gap-8 text-xs text-slate-700">
            <div className="border-t border-slate-400 pt-2">
              امضای امانت‌گیرنده ({receiptLoan.member_name})
            </div>
            <div className="border-t border-slate-400 pt-2 text-left">
              مهر و امضای کتابدار مسئول ({receiptLoan.issued_by_name || 'میز امانت'})
            </div>
          </div>
        </div>
      )}

      {/* Interactive 3D Stat Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل سوابق امانت"
          value={counts.total}
          icon={Layers}
          tone="blue"
          active={statusFilter === 'همه'}
          onClick={() => setStatusFilter('همه')}
          helpId="loans.stat.total"
        />
        <MiniStatCard
          label="در دست امانت"
          value={counts.active}
          icon={ArrowRightLeft}
          tone="indigo"
          active={statusFilter === 'فعال'}
          onClick={() => setStatusFilter('فعال')}
          helpId="loans.stat.active"
        />
        <MiniStatCard
          label="دارای تاخیر"
          value={counts.overdue}
          icon={AlertTriangle}
          tone="rose"
          active={statusFilter === 'تاخیردار'}
          onClick={() => setStatusFilter('تاخیردار')}
          helpId="loans.stat.overdue"
        />
        <MiniStatCard
          label="برگشت‌داده‌شده"
          value={counts.returned}
          icon={CheckCircle2}
          tone="emerald"
          active={statusFilter === 'برگشت‌داده‌شده'}
          onClick={() => setStatusFilter('برگشت‌داده‌شده')}
          helpId="loans.stat.returned"
        />
      </div>

      {/* Quick Barcode Circulation Desk */}
      <div className="no-print card-3d p-4 bg-gradient-to-l from-blue-50/50 to-white">
        <form onSubmit={handleQuickScan} className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Barcode className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-extrabold text-slate-900">اسکن سریع میز امانت</div>
              <div className="text-[11px] text-slate-500">اسکن بارکد برای تحویل یا بازگشت فوری</div>
            </div>
          </div>

          <div className="flex flex-1 items-center gap-2">
            <input
              type="text"
              dir="ltr"
              value={scanCode}
              onChange={(e) => setScanCode(toEnDigits(e.target.value))}
              placeholder="بارکد کتاب را اسکن یا وارد کنید و Enter بزنید..."
              data-help="loans.scan.input"
              className="flex-1 px-3.5 py-2.5 text-sm font-mono-code bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={scanning || !scanCode.trim()}
              data-help="loans.scan.submit"
              className="px-4 py-2.5 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/90 rounded-xl hover:bg-blue-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {scanning ? 'در حال بررسی...' : 'بررسی بارکد'}
            </button>
          </div>
        </form>

        {scanResult && (() => {
          const readyHoldsCount = scanResult.book.ready_reservations_count ?? 0;
          const freeUnreserved = Math.max(0, scanResult.book.available_copies - readyHoldsCount);
          return (
            <div className="mt-3 pt-3 border-t border-slate-200/70 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  کتاب: <span className="text-blue-700">{scanResult.book.title}</span>{' '}
                  <span className="font-mono-code text-slate-500">({scanResult.book.barcode})</span> · موجود در قفسه:{' '}
                  <span className="tabular-nums">{toFaDigits(scanResult.book.available_copies)}</span> از{' '}
                  <span className="tabular-nums">{toFaDigits(scanResult.book.total_copies)}</span>
                  {readyHoldsCount > 0 && (
                    <span className="text-amber-700 mr-2 tabular-nums">
                      ({toFaDigits(readyHoldsCount)} جلد رزرو آماده تحویل)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {freeUnreserved > 0 && canCreate && (
                    <button
                      type="button"
                      onClick={() => openNewLoan(scanResult.book)}
                      data-help="loans.scan.issueFree"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg btn-3d-primary cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>ثبت امانت نسخه آزاد</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setScanResult(null)}
                    data-help="loans.scan.close"
                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    بستن
                  </button>
                </div>
              </div>

              {freeUnreserved === 0 && scanResult.book.available_copies > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                  تمام نسخه‌های موجود در قفسه برای متقاضیان دارای نوبت «آماده تحویل» رزرو شده است. برای تحویل به دارنده نوبت، از بخش «مدیریت رزرو کتاب‌ها» اقدام کنید.
                </div>
              )}

              {scanResult.activeLoans.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {scanResult.activeLoans.map((al) => (
                    <div
                      key={al.id}
                      className="flex items-center justify-between gap-3 p-2.5 bg-white border border-slate-200/80 rounded-xl text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{al.member_name}</div>
                        <div className="text-slate-500 mt-0.5 tabular-nums">
                          <span className="font-mono-code">{al.member_code}</span> · سررسید {formatShamsiDate(al.due_date)}
                        </div>
                      </div>
                      {(canCreate || canEdit) && (
                        <button
                          type="button"
                          onClick={() => openReturnPreview(al)}
                          data-help="loans.scan.returnBtn"
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>بازگشت</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : freeUnreserved === 0 && scanResult.book.available_copies === 0 ? (
                <div className="text-xs text-amber-700">
                  هم‌اکنون امانت فعالی برای این بارکد ثبت نشده و نسخه آزادی نیز در قفسه موجود نیست.
                </div>
              ) : null}
            </div>
          );
        })()}
      </div>

      {/* Main Search & Filter Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[230px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجوی سریع بارکد کتاب، عنوان، نام عضو یا کد محصلی..."
              data-help="loans.search"
              className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
            />
          </div>

          <select
            value={facultyFilter}
            onChange={(e) => setFacultyFilter(e.target.value)}
            data-help="loans.facultyFilter"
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
              data-help="loans.resetFilter"
              className="px-3 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              پاک‌کردن فیلترها
            </button>
          )}
          <PrintButton label="چاپ گردش امانت" />
          {canCreate && (
            <button
              type="button"
              onClick={() => openNewLoan()}
              data-help="loans.btn.create"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>ثبت امانت جدید</span>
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
          {lastReceiptCandidate && (
            <button
              type="button"
              onClick={() => setReceiptLoan(lastReceiptCandidate)}
              data-help="loans.notice.receiptBtn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-100/60 cursor-pointer shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>مشاهده و چاپ رسید</span>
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
      ) : filteredLoans.length === 0 ? (
        <EmptyState
          title="سابقه امانتی با این مشخصات یافت نشد"
          description="از دکمه «ثبت امانت جدید» یا کادر «اسکن سریع» کتاب را به اعضای فعال تحویل دهید."
          actionLabel={canCreate ? 'ثبت امانت جدید' : undefined}
          onAction={canCreate ? () => openNewLoan() : undefined}
          actionHelpId="loans.btn.create"
        />
      ) : (
        <div className={`card-3d overflow-hidden print-clean ${receiptLoan ? 'no-print' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">کتاب</th>
                  <th className="py-3.5 px-5 font-bold">امانت‌گیرنده</th>
                  <th className="py-3.5 px-5 font-bold">تاریخ امانت</th>
                  <th className="py-3.5 px-5 font-bold">موعد و مهلت</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLoans.map((l) => {
                  const hasQueue = (l.waiting_reservations_count ?? 0) > 0;
                  const isOverdue = l.status === 'تاخیردار' || (l.days_overdue ?? 0) > 0;
                  return (
                    <tr key={l.id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="py-4 px-5">
                        <div className="font-bold text-slate-900">{l.book_title}</div>
                        <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                          <span className="font-mono-code">{l.book_barcode}</span>
                          {l.shelf_location && (
                            <>
                              <span>·</span>
                              <span>{l.shelf_location}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-3">
                          <PersonAvatar
                            name={l.member_name}
                            tone={l.status === 'تاخیردار' ? 'amber' : l.status === 'برگشت‌داده‌شده' ? 'slate' : 'blue'}
                          />
                          <div>
                            <div className="font-semibold text-slate-900">{l.member_name}</div>
                            <div className="text-xs text-slate-400 mt-0.5">
                              <span className="font-mono-code">{l.member_code}</span> · {l.member_faculty}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-5 text-xs font-medium tabular-nums text-slate-600">
                        <div>{formatShamsiDate(l.loan_date)}</div>
                        {l.issued_by_name && <div className="text-[11px] text-slate-400 mt-0.5">{l.issued_by_name}</div>}
                      </td>
                      <td className="py-4 px-5 text-xs font-semibold tabular-nums text-slate-700">
                        <div>{formatShamsiDate(l.due_date)}</div>
                        {renderCountdownBadge(l)}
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
                        <div className="flex items-center justify-end gap-1.5">
                          {l.status !== 'برگشت‌داده‌شده' && (canCreate || canEdit) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openReturnPreview(l)}
                                disabled={loadingPreview}
                                data-help="loans.action.return"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg hover:bg-emerald-100 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>بازگشت</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRenew(l)}
                                disabled={hasQueue || isOverdue}
                                data-help="loans.action.renew"
                                title={
                                  isOverdue
                                    ? 'امانت تاخیردار قابل تمدید نیست؛ ابتدا کتاب را برگشت داده و جریمه را تسویه کنید'
                                    : hasQueue
                                    ? 'امکان تمدید نیست؛ متقاضی دیگری در صف رزرو منتظر این کتاب است'
                                    : `تمدید مهلت به مدت ${toFaDigits(defaultRenewDays)} روز`
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>تمدید {toFaDigits(defaultRenewDays)} روز</span>
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditLoanModal(l)}
                              data-help="loans.action.edit"
                              title="ویرایش تاریخ سررسید و یادداشت"
                              className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReceiptLoan(l)}
                            data-help="loans.action.receipt"
                            title="چاپ رسید امانت / بازگشت"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={l.recorded_fine_status === 'تسویه‌شده'}
                              onClick={() => setPendingDelete(l)}
                              data-help="loans.action.delete"
                              title={
                                l.recorded_fine_status === 'تسویه‌شده'
                                  ? 'به دلیل وجود جریمه پرداخت‌شده، این سابقه قابل حذف نیست'
                                  : 'حذف سابقه امانت'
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

      {/* New Loan Modal with Live Member Search & Eligibility Checks */}
      <Modal
        open={modalOpen}
        title="ثبت امانت کتاب (پشتیبانی از بارکدخوان)"
        helpId="modal.loanForm"
        onClose={() => {
          setModalOpen(false);
          setReservationContext(null);
        }}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {reservationContext && (
            <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200 text-xs text-blue-900 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <BookmarkCheck className="w-4 h-4 text-blue-600" />
                <span>
                  تحویل رزرو نوبت {toFaDigits(reservationContext.priority_number)} برای «{reservationContext.requester_name}»
                  (<span className="font-mono-code">{reservationContext.requester_code}</span>)
                </span>
              </div>
              {!form.member_id && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-blue-800">
                    این متقاضی هنوز در فهرست اعضای رسمی ثبت نشده است:
                  </span>
                  <button
                    type="button"
                    onClick={handleQuickRegisterReservationMember}
                    disabled={quickRegisteringMember}
                    data-help="loans.form.quickRegisterMember"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{quickRegisteringMember ? 'در حال ثبت...' : 'ثبت خودکار عضویت و انتخاب'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          {/* Book Barcode + Select */}
          <div data-help="loans.form.bookSelect">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">اسکن بارکد کتاب یا انتخاب از لیست *</label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                type="text"
                dir="ltr"
                value={form.barcode}
                onChange={(e) => {
                  const code = toEnDigits(e.target.value).toUpperCase();
                  const matched = books.find((b) => b.barcode.toUpperCase() === code);
                  setForm({ ...form, barcode: code, book_id: matched ? String(matched.id) : '' });
                }}
                placeholder="بارکد کتاب"
                data-help="loans.form.barcode"
                className="px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <select
                required
                value={form.book_id}
                onChange={(e) => {
                  const matched = books.find((b) => String(b.id) === e.target.value);
                  setForm({ ...form, book_id: e.target.value, barcode: matched ? matched.barcode : form.barcode });
                }}
                data-help="loans.form.bookSelect"
                className="md:col-span-2 px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                <option value="">انتخاب کتاب...</option>
                {books.map((b) => {
                  const readyCount = b.ready_reservations_count ?? 0;
                  return (
                    <option key={b.id} value={b.id} disabled={b.available_copies === 0}>
                      {b.title} ({b.barcode}) — موجود: {toFaDigits(b.available_copies)}
                      {readyCount > 0 ? ` (رزرو آماده: ${toFaDigits(readyCount)})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
            {barcodeExactMatch && barcodeExactMatch.available_copies === 0 && (
              <div className="mt-2 p-2.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl">
                تمام نسخه‌های کتاب «{barcodeExactMatch.title}» هم‌اکنون در دست امانت است و نسخه آزادی در قفسه موجود نیست.
              </div>
            )}
            {!barcodeExactMatch && trimmedTypedBarcode.length >= 3 && !form.book_id && (
              <div className="mt-2 p-2.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl">
                کتابی با بارکد «{trimmedTypedBarcode}» در فهرست مخزن یافت نشد.
              </div>
            )}
            {selectedBook &&
              !reservationContext &&
              (selectedBook.ready_reservations_count ?? 0) > 0 &&
              selectedBook.available_copies - (selectedBook.ready_reservations_count ?? 0) <= 0 && (
                <div className="mt-2 p-2.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl">
                  توجه: نسخه‌های آزاد این کتاب ({toFaDigits(selectedBook.ready_reservations_count ?? 0)} جلد) در صف رزرو «آماده تحویل» نگهداری می‌شوند؛ تحویل فقط برای متقاضی دارای رزرو آماده مجاز است.
                </div>
              )}
          </div>

          {/* Live Searchable Member Picker */}
          <div className="space-y-2">
            <div data-help="loans.form.memberSearch" className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">جست‌وجو و انتخاب عضو امانت‌گیرنده *</label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(toEnDigits(e.target.value))}
                  placeholder="نام، کد محصلی یا شماره تماس عضو..."
                  className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div data-help="loans.form.memberPicker" data-help-focus-lock="true" className="max-h-36 overflow-y-auto border border-slate-200/90 rounded-xl divide-y divide-slate-100 bg-white">
              {matchingMembers.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center">
                  عضو فعالی با این مشخصات یافت نشد.
                </div>
              ) : (
                matchingMembers.map((m) => {
                  const selected = String(m.id) === form.member_id;
                  const used = m.active_loans_count ?? 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm({ ...form, member_id: String(m.id) })}
                      className={`w-full px-3.5 py-2.5 text-right flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer ${
                        selected ? 'bg-blue-50/90 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{m.full_name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono-code">{m.member_code}</span> · {m.member_type} · {m.faculty}
                        </div>
                      </div>
                      <div className="text-left shrink-0 tabular-nums">
                        <div className={`font-bold ${used >= m.max_loans ? 'text-rose-600' : 'text-slate-700'}`}>
                          {toFaDigits(used)} / {toFaDigits(m.max_loans)} جلد
                        </div>
                        {(m.overdue_loans_count ?? 0) > 0 && (
                          <div className="text-[11px] font-semibold text-rose-600 mt-0.5">
                            {toFaDigits(m.overdue_loans_count ?? 0)} تاخیردار
                          </div>
                        )}
                        {(m.unpaid_fines_afn ?? 0) > 0 && (
                          <div className="text-[11px] font-semibold text-amber-700 mt-0.5">
                            بدهی: {formatFaNumber(m.unpaid_fines_afn ?? 0)} افغانی
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {selectedMember && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    عضو انتخاب‌شده: {selectedMember.full_name} ({selectedMember.member_code})
                  </span>
                  <span className="tabular-nums text-slate-600">
                    اعتبار عضویت تا: {formatShamsiDate(selectedMember.expiry_date)}
                  </span>
                </div>
                {memberSuspended && (
                  <div className="text-rose-700 font-semibold">
                    هشدار: عضویت این فرد در وضعیت «تعلیق» است و امکان ثبت امانت وجود ندارد.
                  </div>
                )}
                {memberExpired && (
                  <div className="text-rose-700 font-semibold">
                    هشدار: اعتبار کارت عضویت این فرد منقضی شده و امکان ثبت امانت وجود ندارد.
                  </div>
                )}
                {memberQuotaFull && (
                  <div className="text-rose-700 font-semibold">
                    هشدار: این عضو به سقف مجاز امانت ({toFaDigits(selectedMember.max_loans)} جلد) رسیده است.
                  </div>
                )}
                {duplicateActiveLoan && (
                  <div className="text-rose-700 font-semibold">
                    هشدار: یک نسخه از همین کتاب هم‌اکنون در امانت این عضو قرار دارد.
                  </div>
                )}
                {(selectedMember.overdue_loans_count ?? 0) > 0 && (
                  <div className="text-rose-700 font-semibold">
                    هشدار تاخیر: این عضو هم‌اکنون {toFaDigits(selectedMember.overdue_loans_count ?? 0)} امانت تاخیردار برگشت‌نشده دارد.
                  </div>
                )}
                {(selectedMember.unpaid_fines_afn ?? 0) > 0 && (
                  <div className="text-amber-700 font-semibold">
                    یادآوری مالی: این عضو دارای {formatFaNumber(selectedMember.unpaid_fines_afn ?? 0)} افغانی جریمه پرداخت‌نشده است.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-help="loans.form.loanDays">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                مدت امانت (روز · پیش‌فرض سامانه: {toFaDigits(policy.max_loan_days)})
              </label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={form.loan_days}
                onChange={(e) => setForm({ ...form, loan_days: sanitizeNumericInput(e.target.value) })}
                placeholder={`پیش‌فرض: ${policy.max_loan_days} روز`}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <div className="text-[11px] font-semibold text-blue-600 mt-1 tabular-nums">
                موعد بازگشت: {formatShamsiDate(computedDueDate, true)}
              </div>
            </div>

            <div data-help="loans.form.notes">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">یادداشت</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: toEnDigits(e.target.value) })}
                placeholder="توضیحات اختیاری تحویل..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setReservationContext(null);
              }}
              data-help="loans.form.cancel"
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving || memberExpired || memberSuspended || memberQuotaFull || duplicateActiveLoan}
              data-help="loans.form.submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-50 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>{saving ? 'در حال ثبت...' : 'تایید و تحویل کتاب'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Return Preview & Confirmation Modal */}
      <Modal
        open={Boolean(returnPreview)}
        title="بررسی و تایید بازگشت کتاب"
        helpId="modal.loanReturnPreview"
        onClose={() => setReturnPreview(null)}
        maxWidth="max-w-lg"
      >
        {returnPreview && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
              <div className="font-extrabold text-sm text-slate-900">{returnPreview.loan.book_title}</div>
              <div className="text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                <span>بارکد: <span className="font-mono-code font-bold">{returnPreview.loan.book_barcode}</span></span>
                <span>امانت‌گیرنده: <span className="font-bold text-slate-800">{returnPreview.loan.member_name}</span></span>
              </div>
              <div className="text-slate-500 flex flex-wrap gap-x-4 pt-1 border-t border-slate-200/70 tabular-nums">
                <span>امانت: {formatShamsiDate(returnPreview.loan.loan_date)}</span>
                <span>موعد بازگشت: {formatShamsiDate(returnPreview.loan.due_date)}</span>
              </div>
            </div>

            {returnPreview.days_overdue > 0 ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <Clock className="w-4 h-4 text-rose-600" />
                  <span>تاخیر در بازگشت: {toFaDigits(returnPreview.days_overdue)} روز</span>
                </div>
                <div className="text-sm font-extrabold tabular-nums">
                  جریمه محاسبه‌شده: {formatFaNumber(returnPreview.fine_amount_afn)} افغانی
                </div>
                <div className="text-[11px] text-rose-700 tabular-nums">
                  (بر اساس نرخ روزانه {formatFaNumber(returnPreview.daily_fine_afn)} افغانی · پس از تایید، در بخش جریمه‌ها ثبت می‌شود)
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>تحویل به‌موقع و در مهلت مقرر — بدون جریمه تاخیر</span>
              </div>
            )}

            {returnPreview.next_reservation && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-extrabold">
                  <BellRing className="w-4 h-4 text-amber-600" />
                  <span>هشدار صف رزرو (نفر اول انتظار):</span>
                </div>
                <div>
                  این کتاب در صف رزرو <span className="font-bold">{returnPreview.next_reservation.requester_name}</span>{' '}
                  (<span className="font-mono-code">{returnPreview.next_reservation.requester_code}</span>
                  {returnPreview.next_reservation.phone ? ` · ${returnPreview.next_reservation.phone}` : ''}) است. پس از تایید، کتاب را در میز رزرو کنار بگذارید.
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReturnPreview(null)}
                data-help="loans.returnPreview.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={confirmReturn}
                disabled={confirmingReturn}
                data-help="loans.returnPreview.confirm"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{confirmingReturn ? 'در حال ثبت...' : 'تایید و ثبت بازگشت کتاب'}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Official Loan / Return Receipt Modal */}
      <Modal
        open={Boolean(receiptLoan)}
        title="رسید رسمی امانت / بازگشت کتاب"
        helpId="modal.loanReceipt"
        onClose={() => setReceiptLoan(null)}
        maxWidth="max-w-lg"
      >
        {receiptLoan && (
          <div className="space-y-4">
            <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                <div className="font-extrabold text-sm text-blue-700">{policy.library_name}</div>
                <span className="font-mono-code font-bold text-slate-600">GH-LOAN-{receiptLoan.id}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-slate-400">عنوان کتاب</div>
                  <div className="font-bold text-slate-900 mt-0.5">{receiptLoan.book_title}</div>
                  <div className="font-mono-code text-slate-500">{receiptLoan.book_barcode}</div>
                </div>
                <div>
                  <div className="text-slate-400">امانت‌گیرنده</div>
                  <div className="font-bold text-slate-900 mt-0.5">{receiptLoan.member_name}</div>
                  <div className="font-mono-code text-slate-500">{receiptLoan.member_code}</div>
                </div>
                <div>
                  <div className="text-slate-400">تاریخ امانت</div>
                  <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                    {formatShamsiDate(receiptLoan.loan_date, true)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">موعد بازگشت</div>
                  <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                    {formatShamsiDate(receiptLoan.due_date, true)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">وضعیت فعلی</div>
                  <div className="font-bold text-slate-900 mt-0.5">{receiptLoan.status}</div>
                </div>
                <div>
                  <div className="text-slate-400">تاریخ بازگشت واقعی</div>
                  <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                    {receiptLoan.return_date ? formatShamsiDate(receiptLoan.return_date, true) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">تاخیر / جریمه</div>
                  <div className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                    {receiptLoan.status === 'برگشت‌داده‌شده'
                      ? (receiptLoan.recorded_fine_afn ?? 0) > 0
                        ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (${formatFaNumber(receiptLoan.recorded_fine_afn ?? 0)} افغانی · ${receiptLoan.recorded_fine_status || 'ثبت‌شده'})`
                        : (receiptLoan.days_overdue ?? 0) > 0
                        ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (بدون جریمه مالی)`
                        : 'بدون جریمه'
                      : (receiptLoan.days_overdue ?? 0) > 0
                      ? `${toFaDigits(receiptLoan.days_overdue ?? 0)} روز (${formatFaNumber(receiptLoan.estimated_fine_afn ?? (receiptLoan.days_overdue ?? 0) * policy.daily_fine_afn)} افغانی)`
                      : 'بدون جریمه'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">کتابدار مسئول / یادداشت</div>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {receiptLoan.issued_by_name || 'میز امانت'}
                    {receiptLoan.notes ? ` · ${receiptLoan.notes}` : ''}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReceiptLoan(null)}
                data-help="loans.receipt.close"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                بستن
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                data-help="loans.receipt.print"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ رسید رسمی</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Loan Modal */}
      <Modal
        open={Boolean(editingLoan)}
        title={editingLoan ? `ویرایش امانت: ${editingLoan.book_title}` : 'ویرایش امانت'}
        helpId="modal.loanEdit"
        onClose={() => setEditingLoan(null)}
        maxWidth="max-w-lg"
      >
        {editingLoan && (
          <form onSubmit={handleUpdateLoan} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                {editingLoan.member_name} ({editingLoan.member_code})
              </div>
              <div className="text-slate-600 tabular-nums">
                تاریخ ثبت امانت: {formatShamsiDate(editingLoan.loan_date, true)} · وضعیت فعلی: {editingLoan.status}
              </div>
            </div>

            {editError && (
              <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
                {editError}
              </div>
            )}

            <div data-help="loans.edit.dueDate">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">تاریخ سررسید بازگشت *</label>
              <input
                type="date"
                required
                dir="ltr"
                value={editForm.due_date}
                onChange={(e) => setEditForm({ ...editForm, due_date: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              {editForm.due_date && (
                <div className="text-[11px] font-semibold text-blue-600 mt-1 tabular-nums">
                  معادل شمسی: {formatShamsiDate(editForm.due_date, true)}
                </div>
              )}
            </div>

            <div data-help="loans.edit.notes">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">یادداشت و توضیحات</label>
              <textarea
                rows={3}
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: toEnDigits(e.target.value) })}
                placeholder="توضیحات تکمیلی درباره این امانت..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingLoan(null)}
                data-help="loans.edit.cancel"
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={editingSaving}
                data-help="loans.edit.submit"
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
        title="تایید حذف سابقه امانت"
        message={
          pendingDelete
            ? `آیا از حذف سابقه امانت کتاب «${pendingDelete.book_title}» برای «${pendingDelete.member_name}» اطمینان دارید؟ ${
                pendingDelete.status !== 'برگشت‌داده‌شده'
                  ? 'با حذف این امانت فعال، موجودی کتاب به‌طور خودکار به مخزن بازگردانده می‌شود.'
                  : 'این عملیات غیرقابل بازگشت است.'
              }`
            : ''
        }
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteLoan}
      />
    </div>
  );
}
