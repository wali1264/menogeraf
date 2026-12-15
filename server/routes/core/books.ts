import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAccess, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  getLocalDateTime,
  parsePositiveInt,
  requireNonEmptyString,
  toEnDigits,
  ValidationError,
} from '../../utils/validation.ts';
import { syncReservations } from './reservations.ts';

export const booksRouter = Router();

booksRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['books', 'reservations', 'loans', 'dashboard', 'reports'] }),
  (req, res) => {
  syncReservations();
  const q = cleanString(req.query.q, 100);
  const faculty = cleanString(req.query.faculty, 80);
  const availability = cleanString(req.query.availability, 30);

  let sql = `
    SELECT b.*,
           (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'آماده تحویل') AS ready_reservations_count,
           (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'در صف انتظار') AS waiting_reservations_count
    FROM books b
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ? OR b.barcode LIKE ? OR b.shelf_location LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (faculty && faculty !== 'همه') {
    sql += ' AND b.faculty = ?';
    params.push(faculty);
  }
  if (availability === 'available') {
    sql += ' AND b.available_copies > 0';
  } else if (availability === 'unavailable') {
    sql += ' AND b.available_copies = 0';
  }

  sql += ' ORDER BY b.id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ books: rows });
});

booksRouter.post('/', requireAuth, requireAccess({ anyModule: ['books'], permission: 'create' }), (req: AuthenticatedRequest, res) => {
  try {
    const title = requireNonEmptyString(req.body?.title, 'عنوان کتاب', 200);
    const author = requireNonEmptyString(req.body?.author, 'نام نویسنده', 160);
    const isbn = requireNonEmptyString(req.body?.isbn, 'شماره استاندارد (ISBN)', 40);
    const barcode = requireNonEmptyString(req.body?.barcode, 'کد بارکد کتاب', 40).toUpperCase();
    const publisher = cleanString(req.body?.publisher, 120);
    const rawYear = req.body?.publish_year;
    const normalizedYear = rawYear === undefined || rawYear === null ? '' : toEnDigits(String(rawYear)).trim();
    const publishYear =
      normalizedYear === '' || normalizedYear === '0'
        ? 0
        : parsePositiveInt(rawYear, 'سال نشر', 1300, 2100);
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی / دسته‌بندی', 100);
    const category = cleanString(req.body?.category, 60) || 'تخصصی';
    const language = cleanString(req.body?.language, 60) || 'فارسی / دری';
    const shelfLocation = cleanString(req.body?.shelf_location, 80);
    const totalCopies = parsePositiveInt(req.body?.total_copies, 'تعداد کل نسخه‌ها', 1, 500);
    const availableCopies = parsePositiveInt(
      req.body?.available_copies,
      'تعداد نسخه‌های موجود',
      0,
      totalCopies
    );
    const description = cleanString(req.body?.description, 600);

    const existing = db.prepare('SELECT id FROM books WHERE barcode = ?').get(barcode);
    if (existing) {
      throw new ValidationError('این کد بارکد قبلاً برای کتاب دیگری ثبت شده است.');
    }

    const now = getLocalDateTime();
    const result = db
      .prepare(
        `INSERT INTO books (isbn, barcode, title, author, publisher, publish_year, faculty, category, language, shelf_location, total_copies, available_copies, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        isbn,
        barcode,
        title,
        author,
        publisher,
        publishYear,
        faculty,
        category,
        language,
        shelfLocation,
        totalCopies,
        availableCopies,
        description,
        now,
        now
      );

    const created = db
      .prepare(
        `SELECT b.*, 0 AS ready_reservations_count, 0 AS waiting_reservations_count
         FROM books b WHERE b.id = ?`
      )
      .get(result.lastInsertRowid);
    recordAudit(req.user, 'ثبت کتاب جدید', 'book', Number(result.lastInsertRowid), `ثبت کتاب «${title}» (${barcode})`);
    res.status(201).json({ book: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت کتاب' });
  }
});

booksRouter.put('/:id', requireAuth, requireAccess({ anyModule: ['books'], permission: 'edit' }), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه کتاب', 1);
    const existing = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'کتاب مورد نظر یافت نشد.' });
      return;
    }

    const title = requireNonEmptyString(req.body?.title, 'عنوان کتاب', 200);
    const author = requireNonEmptyString(req.body?.author, 'نام نویسنده', 160);
    const isbn = requireNonEmptyString(req.body?.isbn, 'شماره استاندارد (ISBN)', 40);
    const barcode = requireNonEmptyString(req.body?.barcode, 'کد بارکد کتاب', 40).toUpperCase();
    const publisher = cleanString(req.body?.publisher, 120);
    const rawYear = req.body?.publish_year;
    const normalizedYear = rawYear === undefined || rawYear === null ? '' : toEnDigits(String(rawYear)).trim();
    const publishYear =
      normalizedYear === '' || normalizedYear === '0'
        ? 0
        : parsePositiveInt(rawYear, 'سال نشر', 1300, 2100);
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی / دسته‌بندی', 100);
    const category = cleanString(req.body?.category, 60) || 'تخصصی';
    const language = cleanString(req.body?.language, 60) || 'فارسی / دری';
    const shelfLocation = cleanString(req.body?.shelf_location, 80);
    const totalCopies = parsePositiveInt(req.body?.total_copies, 'تعداد کل نسخه‌ها', 1, 500);
    const availableCopies = parsePositiveInt(
      req.body?.available_copies,
      'تعداد نسخه‌های موجود',
      0,
      totalCopies
    );
    const description = cleanString(req.body?.description, 600);

    const dup = db.prepare('SELECT id FROM books WHERE barcode = ? AND id != ?').get(barcode, id);
    if (dup) {
      throw new ValidationError('این کد بارکد متعلق به کتاب دیگری است.');
    }

    const activeLoansRow = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM loans WHERE book_id = ? AND status IN ('امانت', 'تمدید شده', 'تاخیردار')"
      )
      .get(id) as { cnt: number };
    const activeLoansCount = Number(activeLoansRow?.cnt ?? 0);
    if (totalCopies < activeLoansCount) {
      throw new ValidationError(
        `تعداد کل نسخه‌ها نمی‌تواند کمتر از تعداد نسخه‌های در حال امانت (${activeLoansCount} جلد) باشد.`
      );
    }
    const maxAvailableAllowed = totalCopies - activeLoansCount;
    if (availableCopies > maxAvailableAllowed) {
      throw new ValidationError(
        `با توجه به ${activeLoansCount} نسخه در حال امانت، حداکثر تعداد موجود در قفسه می‌تواند ${maxAvailableAllowed} جلد باشد.`
      );
    }

    db.prepare(
      `UPDATE books
       SET isbn = ?, barcode = ?, title = ?, author = ?, publisher = ?, publish_year = ?, faculty = ?, category = ?, language = ?, shelf_location = ?, total_copies = ?, available_copies = ?, description = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      isbn,
      barcode,
      title,
      author,
      publisher,
      publishYear,
      faculty,
      category,
      language,
      shelfLocation,
      totalCopies,
      availableCopies,
      description,
      getLocalDateTime(),
      id
    );

    syncReservations(id);

    const updated = db
      .prepare(
        `SELECT b.*,
                (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'آماده تحویل') AS ready_reservations_count,
                (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'در صف انتظار') AS waiting_reservations_count
         FROM books b WHERE b.id = ?`
      )
      .get(id);
    recordAudit(req.user, 'ویرایش کتاب', 'book', id, `به‌روزرسانی مشخصات «${title}»`);
    res.json({ book: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ویرایش کتاب' });
  }
});

booksRouter.delete('/:id', requireAuth, requireAccess({ anyModule: ['books'], permission: 'delete' }), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه کتاب', 1);
    const book = db.prepare('SELECT id, title FROM books WHERE id = ?').get(id) as
      | { id: number; title: string }
      | undefined;

    if (!book) {
      res.status(404).json({ error: 'کتاب مورد نظر یافت نشد.' });
      return;
    }

    const activeLoansCnt = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM loans WHERE book_id = ?').get(id) as { cnt: number }).cnt
    );
    if (activeLoansCnt > 0) {
      res.status(409).json({
        error: 'این کتاب دارای سوابق امانت است و برای حفظ تاریخچه گردش کتابخانه قابل حذف نیست.',
      });
      return;
    }

    const activeReservationsCnt = Number(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status IN ('در صف انتظار', 'آماده تحویل')"
          )
          .get(id) as { cnt: number }
      ).cnt
    );
    if (activeReservationsCnt > 0) {
      res.status(409).json({
        error: 'این کتاب دارای درخواست رزرو فعال است؛ ابتدا وضعیت رزروها را لغو یا تعیین تکلیف کنید.',
      });
      return;
    }

    try {
      db.prepare('DELETE FROM books WHERE id = ?').run(id);
    } catch {
      res.status(409).json({
        error: 'این کتاب دارای سوابق وابسته است و فعلاً قابل حذف نیست.',
      });
      return;
    }

    recordAudit(req.user, 'حذف کتاب', 'book', id, `حذف کتاب «${book.title}»`);
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف کتاب' });
  }
});
