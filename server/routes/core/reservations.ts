import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  parseEnum,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const reservationsRouter = Router();

const RESERVATION_STATUSES = ['در صف انتظار', 'آماده تحویل', 'تحویل‌داده‌شده', 'لغو شده', 'منقضی'] as const;

reservationsRouter.get('/', requireAuth, (req, res) => {
  const q = cleanString(req.query.q, 100);
  const status = cleanString(req.query.status, 40);

  let sql = `
    SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
           b.available_copies, b.shelf_location
    FROM reservations r
    JOIN books b ON b.id = r.book_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (r.requester_name LIKE ? OR r.requester_code LIKE ? OR b.title LIKE ? OR b.barcode LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (status && status !== 'همه') {
    sql += ' AND r.status = ?';
    params.push(status);
  }

  sql += `
    ORDER BY
      CASE r.status
        WHEN 'آماده تحویل' THEN 1
        WHEN 'در صف انتظار' THEN 2
        WHEN 'تحویل‌داده‌شده' THEN 3
        ELSE 4
      END ASC,
      r.priority_number ASC,
      r.id DESC
  `;
  const rows = db.prepare(sql).all(...params);
  res.json({ reservations: rows });
});

reservationsRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const bookId = parsePositiveInt(req.body?.book_id, 'کتاب', 1);
    const book = db
      .prepare('SELECT id, title, available_copies FROM books WHERE id = ?')
      .get(bookId) as { id: number; title: string; available_copies: number } | undefined;

    if (!book) {
      throw new ValidationError('کتاب انتخاب‌شده در سیستم یافت نشد.');
    }

    const requesterName = requireNonEmptyString(req.body?.requester_name, 'نام درخواست‌کننده', 120);
    const requesterCode = requireNonEmptyString(req.body?.requester_code, 'شماره آی‌دی / کارت محصلی', 50).toUpperCase();
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const phone = cleanString(req.body?.phone, 30);
    const notes = cleanString(req.body?.notes, 400);

    // Prevent duplicate active reservation for the same book & student code
    const dupActive = db
      .prepare(
        `SELECT id FROM reservations
         WHERE book_id = ? AND requester_code = ? AND status IN ('در صف انتظار', 'آماده تحویل')`
      )
      .get(bookId, requesterCode);

    if (dupActive) {
      throw new ValidationError('این متقاضی هم‌اکنون یک رزرو فعال برای همین کتاب دارد.');
    }

    // Compute next priority in queue
    const maxPrioRow = db
      .prepare(
        `SELECT COALESCE(MAX(priority_number), 0) AS max_prio
         FROM reservations WHERE book_id = ? AND status IN ('در صف انتظار', 'آماده تحویل')`
      )
      .get(bookId) as { max_prio: number };
    const priorityNumber = Number(maxPrioRow.max_prio) + 1;

    // If book currently has available copies and no one else is ahead, mark ready for pickup; otherwise wait queue
    const initialStatus = book.available_copies > 0 && priorityNumber === 1 ? 'آماده تحویل' : 'در صف انتظار';
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

    const result = db
      .prepare(
        `INSERT INTO reservations (book_id, requester_name, requester_code, faculty, phone, priority_number, expires_at, status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bookId,
        requesterName,
        requesterCode,
        faculty,
        phone,
        priorityNumber,
        expiresAt,
        initialStatus,
        notes,
        req.user?.id ?? null
      );

    const created = db
      .prepare(
        `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
                b.available_copies, b.shelf_location
         FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
      )
      .get(result.lastInsertRowid);

    recordAudit(
      req.user,
      'ثبت رزرو کتاب',
      'reservation',
      Number(result.lastInsertRowid),
      `رزرو کتاب «${book.title}» برای ${requesterName} (نوبت ${priorityNumber})`
    );
    res.status(201).json({ reservation: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت رزرو کتاب' });
  }
});

reservationsRouter.patch('/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه رزرو', 1);
    const status = parseEnum(req.body?.status, RESERVATION_STATUSES, 'وضعیت رزرو');
    const existing = db
      .prepare('SELECT r.id, r.book_id, r.requester_name, b.title AS book_title FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?')
      .get(id) as { id: number; book_id: number; requester_name: string; book_title: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'درخواست رزرو یافت نشد.' });
      return;
    }

    db.prepare('UPDATE reservations SET status = ? WHERE id = ?').run(status, id);

    // Reorder queue priorities when an item leaves the active queue
    if (status === 'تحویل‌داده‌شده' || status === 'لغو شده' || status === 'منقضی') {
      const activeRows = db
        .prepare(
          `SELECT id FROM reservations
           WHERE book_id = ? AND status IN ('در صف انتظار', 'آماده تحویل')
           ORDER BY priority_number ASC, id ASC`
        )
        .all(existing.book_id) as Array<{ id: number }>;

      activeRows.forEach((row, idx) => {
        db.prepare('UPDATE reservations SET priority_number = ? WHERE id = ?').run(idx + 1, row.id);
      });
    }

    const updated = db
      .prepare(
        `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
                b.available_copies, b.shelf_location
         FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
      )
      .get(id);

    recordAudit(
      req.user,
      'تغییر وضعیت رزرو',
      'reservation',
      id,
      `تغییر وضعیت رزرو «${existing.book_title}» (${existing.requester_name}) به «${status}»`
    );
    res.json({ reservation: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در به‌روزرسانی وضعیت رزرو' });
  }
});

reservationsRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه رزرو', 1);
    const existing = db.prepare('SELECT id FROM reservations WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'رزرو مورد نظر یافت نشد.' });
      return;
    }
    db.prepare('DELETE FROM reservations WHERE id = ?').run(id);
    recordAudit(req.user, 'حذف رزرو', 'reservation', id, 'حذف رکورد رزرو کتاب');
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف رزرو' });
  }
});
