import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Barcode,
  BookCheck,
  BookCopy,
  BookOpen,
  BookPlus,
  BookmarkPlus,
  Edit3,
  Search,
  Trash2,
} from 'lucide-react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { Book, SessionUser } from '../../types/library.ts';
import { formatFaNumber, sanitizeNumericInput, toEnDigits, toFaDigits } from '../../utils/format.ts';
import {
  BarcodeGraphic,
  ConfirmDeleteModal,
  EmptyState,
  MiniStatCard,
  Modal,
  PrintButton,
  PrintLetterhead,
  StatusIndicator,
} from '../../components/common/UiPrimitives.tsx';

const emptyBookForm = {
  isbn: '',
  barcode: '',
  title: '',
  author: '',
  publisher: '',
  publish_year: '',
  faculty: '',
  category: 'مرجع درسی',
  language: 'فارسی / دری',
  shelf_location: '',
  total_copies: '',
  available_copies: '',
  description: '',
};

export function BooksModule({
  currentUser,
  onQuickReserve,
  onQuickLoan,
}: {
  currentUser: SessionUser;
  onQuickReserve?: (book: Book) => void;
  onQuickLoan?: (book: Book) => void;
}) {
  const { activeFacultyNames, lists, settings } = useAppConfig();
  const canCreate = currentUser.isAdmin || currentUser.permissions.create;
  const canEdit = currentUser.isAdmin || currentUser.permissions.edit;
  const canDelete = currentUser.isAdmin || currentUser.permissions.delete;

  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('همه');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'unavailable'>('all');
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [form, setForm] = useState(emptyBookForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [barcodeBook, setBarcodeBook] = useState<Book | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filterFaculties = useMemo(() => {
    const set = new Set<string>(activeFacultyNames);
    for (const b of books) {
      if (b.faculty) set.add(b.faculty);
    }
    return Array.from(set);
  }, [activeFacultyNames, books]);

  const formFaculties = useMemo(() => {
    if (!form.faculty || activeFacultyNames.includes(form.faculty)) return activeFacultyNames;
    return [form.faculty, ...activeFacultyNames];
  }, [activeFacultyNames, form.faculty]);

  const formLanguages = useMemo(() => {
    const base = lists.book_languages.length > 0 ? lists.book_languages : ['فارسی / دری'];
    if (!form.language || base.includes(form.language)) return base;
    return [form.language, ...base];
  }, [lists.book_languages, form.language]);

  async function loadBooks() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<{ books: Book[] }>('/api/books');
      setBooks(data.books);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت لیست کتاب‌ها');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBooks();
  }, []);

  const stats = useMemo(() => {
    const totalTitles = books.length;
    const totalCopies = books.reduce((s, b) => s + b.total_copies, 0);
    const availableTitles = books.filter((b) => b.available_copies > 0).length;
    const unavailableTitles = books.filter((b) => b.available_copies === 0).length;
    return { totalTitles, totalCopies, availableTitles, unavailableTitles };
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return books.filter((b) => {
      if (facultyFilter !== 'همه' && b.faculty !== facultyFilter) return false;
      if (availabilityFilter === 'available' && b.available_copies <= 0) return false;
      if (availabilityFilter === 'unavailable' && b.available_copies > 0) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.barcode.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q) ||
        b.shelf_location.toLowerCase().includes(q)
      );
    });
  }, [books, search, facultyFilter, availabilityFilter]);

  function openCreateModal() {
    setEditingBook(null);
    setForm({
      ...emptyBookForm,
      faculty: activeFacultyNames[0] || '',
      language: lists.book_languages[0] || 'فارسی / دری',
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(book: Book) {
    setEditingBook(book);
    setForm({
      isbn: book.isbn,
      barcode: book.barcode,
      title: book.title,
      author: book.author,
      publisher: book.publisher,
      publish_year: book.publish_year > 0 ? String(book.publish_year) : '',
      faculty: book.faculty,
      category: book.category,
      language: book.language,
      shelf_location: book.shelf_location,
      total_copies: String(book.total_copies),
      available_copies: String(book.available_copies),
      description: book.description,
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    const totalCopies = Number(form.total_copies);
    const availableCopies = form.available_copies === '' ? NaN : Number(form.available_copies);

    if (!form.total_copies || !Number.isInteger(totalCopies) || totalCopies < 1) {
      setFormError('تعداد کل نسخه‌ها باید حداقل ۱ باشد.');
      return;
    }
    if (!Number.isInteger(availableCopies) || availableCopies < 0) {
      setFormError('تعداد نسخه‌های موجود در قفسه را وارد کنید.');
      return;
    }
    if (availableCopies > totalCopies) {
      setFormError('تعداد نسخه‌های موجود نمی‌تواند از تعداد کل نسخه‌ها بیشتر باشد.');
      return;
    }

    const payload = {
      ...form,
      publish_year: form.publish_year ? Number(form.publish_year) : 0,
      total_copies: totalCopies,
      available_copies: availableCopies,
    };

    setSaving(true);
    try {
      if (editingBook) {
        await apiFetch(`/api/books/${editingBook.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/books', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadBooks();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات کتاب');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError('');
    try {
      await apiFetch(`/api/books/${pendingDelete.id}`, { method: 'DELETE' });
      setPendingDelete(null);
      await loadBooks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'امکان حذف کتاب وجود ندارد.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className={barcodeBook ? 'no-print' : ''}>
        <PrintLetterhead
          reportTitle="فهرست رسمی مخزن کتب کتابخانه مرکزی"
          subtitle={`پوهنځی: ${facultyFilter} · تعداد عناوین: ${toFaDigits(filteredBooks.length)}`}
        />
      </div>

      {/* Dedicated Print Layout for Single Book Barcode Label */}
      {barcodeBook && (
        <div className="hidden print:flex flex-col items-center justify-center text-center p-8 border-2 border-slate-800 rounded-2xl max-w-md mx-auto mt-10 space-y-4">
          <div className="text-xs font-bold text-slate-600">{settings.library_name || 'کتابخانه مرکزی پوهنتون غرجستان'}</div>
          <div className="text-lg font-extrabold text-slate-900">{barcodeBook.title}</div>
          <div className="text-xs text-slate-600">{barcodeBook.author}</div>
          <BarcodeGraphic code={barcodeBook.barcode} />
          <div className="text-xs font-semibold text-slate-700 pt-2 border-t border-slate-300 w-full">
            قفسه: {barcodeBook.shelf_location || '—'} · پوهنځی: {barcodeBook.faculty}
          </div>
        </div>
      )}

      {/* Clickable 3D Stat Cards */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStatCard
          label="کل عناوین کتاب"
          value={stats.totalTitles}
          icon={BookOpen}
          tone="blue"
          helpId="books.stat.totalTitles"
          active={availabilityFilter === 'all'}
          onClick={() => setAvailabilityFilter('all')}
        />
        <MiniStatCard
          label="مجموع جلدها"
          value={stats.totalCopies}
          icon={BookCopy}
          tone="indigo"
          helpId="books.stat.totalCopies"
        />
        <MiniStatCard
          label="عناوین موجود"
          value={stats.availableTitles}
          icon={BookCheck}
          tone="emerald"
          helpId="books.stat.available"
          active={availabilityFilter === 'available'}
          onClick={() => setAvailabilityFilter('available')}
        />
        <MiniStatCard
          label="امانت کامل (ناموجود)"
          value={stats.unavailableTitles}
          icon={AlertCircle}
          tone="amber"
          helpId="books.stat.unavailable"
          active={availabilityFilter === 'unavailable'}
          onClick={() => setAvailabilityFilter('unavailable')}
        />
      </div>

      {/* Clean Minimal Toolbar */}
      <div className="no-print card-3d p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-help="books.search"
              value={search}
              onChange={(e) => setSearch(toEnDigits(e.target.value))}
              placeholder="جست‌وجوی آنی عنوان، نویسنده، ISBN یا اسکن بارکد..."
              className="w-full pr-10 pl-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
            />
          </div>

          <select
            data-help="books.facultyFilter"
            value={facultyFilter}
            onChange={(e) => setFacultyFilter(e.target.value)}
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
          <PrintButton label="چاپ فهرست" />
          {canCreate && (
            <button
              type="button"
              data-help="books.btn.create"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer whitespace-nowrap"
            >
              <BookPlus className="w-4 h-4" />
              <span>ثبت کتاب</span>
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
      ) : filteredBooks.length === 0 ? (
        <EmptyState
          title="کتابی مطابق جست‌وجوی شما یافت نشد"
          description="می‌توانید فیلترها را تغییر دهید یا اولین منبع علمی پوهنځی را ثبت کنید."
          actionLabel={canCreate ? 'ثبت کتاب جدید' : undefined}
          onAction={canCreate ? openCreateModal : undefined}
          actionHelpId="books.btn.create"
        />
      ) : (
        <div className={`card-3d overflow-hidden print-clean ${barcodeBook ? 'no-print' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-xs text-slate-500 border-b border-slate-200/80">
                  <th className="py-3.5 px-5 font-bold">بارکد</th>
                  <th className="py-3.5 px-5 font-bold">عنوان و نویسنده</th>
                  <th className="py-3.5 px-5 font-bold">پوهنځی</th>
                  <th className="py-3.5 px-5 font-bold">قفسه</th>
                  <th className="py-3.5 px-5 font-bold">موجودی</th>
                  <th className="py-3.5 px-5 font-bold">وضعیت</th>
                  <th className="no-print py-3.5 px-5 font-bold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBooks.map((book) => (
                  <tr key={book.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-4 px-5 align-top">
                      <div className="font-mono-code text-xs font-bold text-slate-800">{book.barcode}</div>
                      <div className="font-mono-code text-[11px] text-slate-400 mt-0.5">{book.isbn}</div>
                    </td>
                    <td className="py-4 px-5 align-top">
                      <div className="font-bold text-slate-900">{book.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{book.author}</div>
                    </td>
                    <td className="py-4 px-5 align-top text-xs">
                      <div className="font-semibold text-slate-700">{book.faculty}</div>
                      <div className="text-slate-400 mt-0.5">{book.category}</div>
                    </td>
                    <td className="py-4 px-5 align-top text-xs font-medium text-slate-700">
                      {book.shelf_location || '—'}
                    </td>
                    <td className="py-4 px-5 align-top text-xs tabular-nums text-slate-500">
                      <span className="font-extrabold text-sm text-slate-900">
                        {formatFaNumber(book.available_copies)}
                      </span>{' '}
                      / {formatFaNumber(book.total_copies)}
                      {(book.ready_reservations_count ?? 0) > 0 && (
                        <div className="text-[11px] font-semibold text-amber-700 mt-0.5">
                          {toFaDigits(book.ready_reservations_count ?? 0)} رزرو آماده
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-5 align-top">
                      <StatusIndicator
                        label={book.available_copies > 0 ? 'موجود' : 'ناموجود'}
                        tone={book.available_copies > 0 ? 'success' : 'warning'}
                      />
                    </td>
                    <td className="no-print py-4 px-5 align-top">
                      <div className="flex items-center justify-end gap-1.5">
                        {onQuickLoan && canCreate && book.available_copies > 0 && (() => {
                          const freeUnreserved = Math.max(0, book.available_copies - (book.ready_reservations_count ?? 0));
                          return (
                            <button
                              type="button"
                              data-help="books.action.loan"
                              onClick={() => onQuickLoan(book)}
                              disabled={freeUnreserved <= 0}
                              title={
                                freeUnreserved <= 0
                                  ? 'تمام نسخه‌های موجود برای رزروهای آماده تحویل کنار گذاشته شده است'
                                  : 'ثبت امانت مستقیم'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>امانت</span>
                            </button>
                          );
                        })()}
                        {onQuickReserve && canCreate && (
                          <button
                            type="button"
                            data-help="books.action.reserve"
                            onClick={() => onQuickReserve(book)}
                            title="ثبت رزرو"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg hover:bg-amber-100 cursor-pointer"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                            <span>رزرو</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-help="books.action.barcode"
                          onClick={() => setBarcodeBook(book)}
                          title="بارکد"
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                        >
                          <Barcode className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            data-help="books.action.edit"
                            onClick={() => openEditModal(book)}
                            title="ویرایش"
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            data-help="books.action.delete"
                            onClick={() => setPendingDelete(book)}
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

      {/* Create / Edit Book Modal */}
      <Modal
        open={modalOpen}
        title={editingBook ? `ویرایش کتاب: ${editingBook.title}` : 'ثبت منبع علمی جدید'}
        onClose={() => setModalOpen(false)}
        helpId="modal.bookForm"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2" data-help="books.form.title">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">عنوان کامل کتاب *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.author">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">نویسنده *</label>
              <input
                type="text"
                required
                value={form.author}
                onChange={(e) => setForm({ ...form, author: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.faculty">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">پوهنځی *</label>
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

            <div data-help="books.form.barcode">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">کد بارکد *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: toEnDigits(e.target.value).toUpperCase() })}
                placeholder="کد بارکد کتاب"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.isbn">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ISBN *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={form.isbn}
                onChange={(e) => setForm({ ...form, isbn: toEnDigits(e.target.value) })}
                placeholder="شماره استاندارد کتاب"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.publisher">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">ناشر</label>
              <input
                type="text"
                value={form.publisher}
                onChange={(e) => setForm({ ...form, publisher: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.shelf">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">محل قفسه</label>
              <input
                type="text"
                value={form.shelf_location}
                onChange={(e) => setForm({ ...form, shelf_location: toEnDigits(e.target.value) })}
                placeholder="شماره ردیف یا قفسه"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.totalCopies">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">تعداد کل *</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                value={form.total_copies}
                onChange={(e) => {
                  const raw = sanitizeNumericInput(e.target.value);
                  setForm({
                    ...form,
                    total_copies: raw,
                    available_copies:
                      raw !== '' && form.available_copies !== '' && Number(form.available_copies) > Number(raw)
                        ? raw
                        : form.available_copies,
                  });
                }}
                placeholder="تعداد کل جلد"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.availableCopies">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">موجود در قفسه *</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                value={form.available_copies}
                onChange={(e) => setForm({ ...form, available_copies: sanitizeNumericInput(e.target.value) })}
                placeholder="تعداد موجود"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div data-help="books.form.language">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">زبان</label>
              <select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              >
                {formLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>

            <div data-help="books.form.publishYear">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">سال نشر</label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={form.publish_year}
                onChange={(e) => setForm({ ...form, publish_year: sanitizeNumericInput(e.target.value) })}
                placeholder="مثلاً 1404"
                className="w-full px-3.5 py-2.5 text-sm font-mono-code tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-2" data-help="books.form.description">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">توضیحات</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: toEnDigits(e.target.value) })}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              data-help="books.form.cancel"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              data-help="books.form.submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'در حال ذخیره...' : editingBook ? 'ذخیره تغییرات' : 'ثبت کتاب'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(barcodeBook)}
        title="برچسب بارکد کتاب"
        onClose={() => setBarcodeBook(null)}
        maxWidth="max-w-md"
        helpId="modal.bookBarcode"
      >
        {barcodeBook && (
          <div className="flex flex-col items-center text-center space-y-4">
            <div className="text-xs font-semibold text-slate-500">{settings.library_name || 'پوهنتون غرجستان'}</div>
            <div className="text-base font-extrabold text-slate-900">{barcodeBook.title}</div>
            <BarcodeGraphic code={barcodeBook.barcode} />
            <div className="text-xs text-slate-600">
              قفسه: {barcodeBook.shelf_location || '—'} · {barcodeBook.faculty}
            </div>
            <button
              type="button"
              data-help="books.barcode.printBtn"
              onClick={() => window.print()}
              className="px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
            >
              چاپ برچسب
            </button>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(pendingDelete)}
        title="حذف کتاب از مخزن"
        message={`آیا از حذف کامل کتاب «${pendingDelete?.title || ''}» (بارکد ${pendingDelete?.barcode || ''}) مطمئن هستید؟ در صورت وجود امانت فعال یا سابقه گردش، سیستم برای حفاظت از سوابق اجازه حذف نخواهد داد.`}
        deleting={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
