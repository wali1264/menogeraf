import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const booksRouter = Router();

booksRouter.get('/', requireAuth, (req, res) => {
  const q = cleanString(req.query.q, 100);
  const faculty = cleanString(req.query.faculty, 80);
  const availability = cleanString(req.query.availability, 30);

  let sql = 'SELECT * FROM books WHERE 1=1';
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (title LIKE ? OR author LIKE ? OR isbn LIKE ? OR barcode LIKE ? OR shelf_location LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (faculty && faculty !== 'همه') {
    sql += ' AND faculty = ?';
    params.push(faculty);
  }
  if (availability === 'available') {
    sql += ' AND available_copies > 0';
  } else if (availability === 'unavailable') {
    sql += ' AND available_copies = 0';
  }

  sql += ' ORDER BY id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ books: rows });
});

booksRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const title = requireNonEmptyString(req.body?.title, 'عنوان کتاب', 200);
    const author = requireNonEmptyString(req.body?.author, 'نام نویسنده', 160);
    const isbn = requireNonEmptyString(req.body?.isbn, 'شماره استاندارد (ISBN)', 40);
    const barcode = requireNonEmptyString(req.body?.barcode, 'کد بارکد کتاب', 40).toUpperCase();
    const publisher = cleanString(req.body?.publisher, 120);
    const publishYear = parsePositiveInt(req.body?.publish_year ?? 2024, 'سال نشر', 1300, 2100);
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی / دسته‌بندی', 100);
    const category = cleanString(req.body?.category, 60) || 'تخصصی';
    const language = cleanString(req.body?.language, 60) || 'فارسی / دری';
    const shelfLocation = cleanString(req.body?.shelf_location, 80);
    const totalCopies = parsePositiveInt(req.body?.total_copies ?? 1, 'تعداد کل نسخه‌ها', 1, 500);
    const availableCopies = parsePositiveInt(
      req.body?.available_copies ?? totalCopies,
      'تعداد نسخه‌های موجود',
      0,
      totalCopies
    );
    const description = cleanString(req.body?.description, 600);

    const existing = db.prepare('SELECT id FROM books WHERE barcode = ?').get(barcode);
    if (existing) {
      throw new ValidationError('این کد بارکد قبلاً برای کتاب دیگری ثبت شده است.');
    }

    const result = db
      .prepare(
        `INSERT INTO books (isbn, barcode, title, author, publisher, publish_year, faculty, category, language, shelf_location, total_copies, available_copies, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        description
      );

    const created = db.prepare('SELECT * FROM books WHERE id = ?').get(result.lastInsertRowid);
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

booksRouter.put('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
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
    const publishYear = parsePositiveInt(req.body?.publish_year ?? 2024, 'سال نشر', 1300, 2100);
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

    db.prepare(
      `UPDATE books
       SET isbn = ?, barcode = ?, title = ?, author = ?, publisher = ?, publish_year = ?, faculty = ?, category = ?, language = ?, shelf_location = ?, total_copies = ?, available_copies = ?, description = ?, updated_at = datetime('now')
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
      id
    );

    const updated = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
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

booksRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه کتاب', 1);
    const book = db.prepare('SELECT id, title FROM books WHERE id = ?').get(id) as
      | { id: number; title: string }
      | undefined;

    if (!book) {
      res.status(404).json({ error: 'کتاب مورد نظر یافت نشد.' });
      return;
    }

    try {
      db.prepare('DELETE FROM books WHERE id = ?').run(id);
    } catch {
      res.status(409).json({
        error: 'این کتاب دارای سوابق فعال امانت یا گردش مالی است و فعلاً قابل حذف نیست.',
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
