import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAccess, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  isValidIsoDate,
  isValidTimeHHMM,
  parseEnum,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const reservationsRouter = Router();

const RESERVATION_STATUSES = ['در صف انتظار', 'آماده تحویل', 'تحویل‌داده‌شده', 'لغو شده', 'منقضی'] as const;

export function getReservationHoldHours(): number {
  const row = db
    .prepare("SELECT value FROM library_settings WHERE key = 'reservation_hold_hours'")
    .get() as { value?: string } | undefined;
  const parsed = row?.value !== undefined ? Number(row.value) : 48;
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 48;
}

export function computeHoldExpiryDateTime(holdHours: number = getReservationHoldHours()): string {
  return getLocalDateTime(new Date(Date.now() + holdHours * 3600000));
}

export function syncReservations(targetBookId?: number): void {
  const nowDateTime = getLocalDateTime();
  const todayIso = getLocalIsoDate();
  const holdHours = getReservationHoldHours();

  // 1. Expire 'آماده تحویل' reservations past their hold deadline
  const expireSql = targetBookId
    ? `UPDATE reservations
       SET status = 'منقضی'
       WHERE book_id = ?
         AND status = 'آماده تحویل'
         AND expires_at != ''
         AND ((length(expires_at) = 10 AND expires_at < ?) OR (length(expires_at) > 10 AND expires_at < ?))`
    : `UPDATE reservations
       SET status = 'منقضی'
       WHERE status = 'آماده تحویل'
         AND expires_at != ''
         AND ((length(expires_at) = 10 AND expires_at < ?) OR (length(expires_at) > 10 AND expires_at < ?))`;

  if (targetBookId) {
    db.prepare(expireSql).run(targetBookId, todayIso, nowDateTime);
  } else {
    db.prepare(expireSql).run(todayIso, nowDateTime);
  }

  // 2. Determine books with active queue rows to promote/re-index
  const bookIds = targetBookId
    ? [{ book_id: targetBookId }]
    : (db
        .prepare(
          `SELECT DISTINCT book_id FROM reservations
           WHERE status IN ('در صف انتظار', 'آماده تحویل')`
        )
        .all() as Array<{ book_id: number }>);

  for (const { book_id } of bookIds) {
    const book = db
      .prepare('SELECT id, available_copies FROM books WHERE id = ?')
      .get(book_id) as { id: number; available_copies: number } | undefined;
    if (!book) continue;

    const readyRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status = 'آماده تحویل'")
      .get(book_id) as { cnt: number };
    const readyCount = Number(readyRow.cnt || 0);
    const availableCopies = Math.max(0, Number(book.available_copies || 0));

    if (readyCount > availableCopies) {
      const excessCount = readyCount - availableCopies;
      const readyToDemote = db
        .prepare(
          `SELECT id FROM reservations
           WHERE book_id = ? AND status = 'آماده تحویل'
           ORDER BY priority_number DESC, id DESC
           LIMIT ?`
        )
        .all(book_id, excessCount) as Array<{ id: number }>;

      for (const row of readyToDemote) {
        db.prepare("UPDATE reservations SET status = 'در صف انتظار', expires_at = '' WHERE id = ?").run(row.id);
      }
    }

    let freeSlots = Math.max(0, availableCopies - Math.min(readyCount, availableCopies));

    if (freeSlots > 0) {
      const waitingToPromote = db
        .prepare(
          `SELECT id FROM reservations
           WHERE book_id = ? AND status = 'در صف انتظار'
           ORDER BY priority_number ASC, id ASC
           LIMIT ?`
        )
        .all(book_id, freeSlots) as Array<{ id: number }>;

      const expiresAt = computeHoldExpiryDateTime(holdHours);
      for (const row of waitingToPromote) {
        db.prepare("UPDATE reservations SET status = 'آماده تحویل', expires_at = ? WHERE id = ?").run(
          expiresAt,
          row.id
        );
        freeSlots -= 1;
      }
    }

    // Re-index active priority numbers cleanly
    const activeRows = db
      .prepare(
        `SELECT id FROM reservations
         WHERE book_id = ? AND status IN ('آماده تحویل', 'در صف انتظار')
         ORDER BY CASE status WHEN 'آماده تحویل' THEN 1 ELSE 2 END ASC, priority_number ASC, id ASC`
      )
      .all(book_id) as Array<{ id: number }>;

    activeRows.forEach((row, idx) => {
      db.prepare('UPDATE reservations SET priority_number = ? WHERE id = ?').run(idx + 1, row.id);
    });
  }
}

reservationsRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['reservations', 'books', 'loans', 'members', 'dashboard', 'reports'] }),
  (req, res) => {
  syncReservations();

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

reservationsRouter.post(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['reservations', 'books'], permission: 'create' }),
  (req: AuthenticatedRequest, res) => {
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

    syncReservations(bookId);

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

    const readyRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status = 'آماده تحویل'")
      .get(bookId) as { cnt: number };
    const waitingRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status = 'در صف انتظار'")
      .get(bookId) as { cnt: number };

    const canFulfillImmediately = book.available_copies > Number(readyRow.cnt || 0) && Number(waitingRow.cnt || 0) === 0;
    const initialStatus = canFulfillImmediately ? 'آماده تحویل' : 'در صف انتظار';
    const expiresAt = canFulfillImmediately ? computeHoldExpiryDateTime() : '';

    const maxPrioRow = db
      .prepare(
        `SELECT COALESCE(MAX(priority_number), 0) AS max_prio
         FROM reservations WHERE book_id = ? AND status IN ('در صف انتظار', 'آماده تحویل')`
      )
      .get(bookId) as { max_prio: number };
    const priorityNumber = Number(maxPrioRow.max_prio) + 1;

    const matchedMember = db
      .prepare('SELECT id FROM members WHERE UPPER(member_code) = ?')
      .get(requesterCode) as { id: number } | undefined;

    const result = db
      .prepare(
        `INSERT INTO reservations (book_id, member_id, requester_name, requester_code, faculty, phone, priority_number, reserved_at, expires_at, status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        bookId,
        matchedMember?.id ?? null,
        requesterName,
        requesterCode,
        faculty,
        phone,
        priorityNumber,
        getLocalDateTime(),
        expiresAt,
        initialStatus,
        notes,
        req.user?.id ?? null
      );

    syncReservations(bookId);

    const created = db
      .prepare(
        `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
                b.available_copies, b.shelf_location
         FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
      )
      .get(result.lastInsertRowid) as { priority_number: number } | undefined;

    recordAudit(
      req.user,
      'ثبت رزرو کتاب',
      'reservation',
      Number(result.lastInsertRowid),
      `رزرو کتاب «${book.title}» برای ${requesterName} (نوبت ${created?.priority_number ?? priorityNumber})`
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

reservationsRouter.put(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['reservations'], permission: 'edit' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه رزرو', 1);
      const existing = db
        .prepare(
          `SELECT r.*, b.title AS book_title
           FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
        )
        .get(id) as
        | {
            id: number;
            book_id: number;
            requester_name: string;
            requester_code: string;
            status: string;
            expires_at: string;
            book_title: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'درخواست رزرو یافت نشد.' });
        return;
      }

      const requesterName = requireNonEmptyString(req.body?.requester_name, 'نام درخواست‌کننده', 120);
      const requesterCode = requireNonEmptyString(req.body?.requester_code, 'شماره آی‌دی / کارت محصلی', 50).toUpperCase();
      const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
      const phone = cleanString(req.body?.phone, 30);
      const notes = cleanString(req.body?.notes, 400);

      if (['در صف انتظار', 'آماده تحویل'].includes(existing.status)) {
        const dupActive = db
          .prepare(
            `SELECT id FROM reservations
             WHERE book_id = ? AND requester_code = ? AND id != ? AND status IN ('در صف انتظار', 'آماده تحویل')`
          )
          .get(existing.book_id, requesterCode, id);
        if (dupActive) {
          throw new ValidationError('این متقاضی هم‌اکنون یک رزرو فعال دیگر برای همین کتاب دارد.');
        }
      }

      let nextExpiresAt = existing.expires_at;
      if (req.body?.expires_at !== undefined) {
        const rawExp = cleanString(req.body.expires_at, 30);
        if (!rawExp) {
          nextExpiresAt = existing.status === 'آماده تحویل' ? computeHoldExpiryDateTime() : '';
        } else if (isValidIsoDate(rawExp)) {
          if (existing.expires_at && existing.expires_at.slice(0, 10) === rawExp && existing.expires_at.length > 10) {
            nextExpiresAt = existing.expires_at;
          } else {
            nextExpiresAt = `${rawExp} 23:59:59`;
          }
        } else {
          const match = rawExp.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/);
          if (!match || !isValidIsoDate(match[1]) || !isValidTimeHHMM(match[2])) {
            throw new ValidationError('فرمت مهلت نگهداری رزرو معتبر نیست (YYYY-MM-DD یا YYYY-MM-DD HH:MM).');
          }
          nextExpiresAt = `${match[1]} ${match[2]}:${match[3] || '00'}`;
        }
      }

      const matchedMember = db
        .prepare('SELECT id FROM members WHERE UPPER(member_code) = ?')
        .get(requesterCode) as { id: number } | undefined;

      db.prepare(
        `UPDATE reservations
         SET requester_name = ?, requester_code = ?, member_id = ?, faculty = ?, phone = ?, expires_at = ?, notes = ?
         WHERE id = ?`
      ).run(requesterName, requesterCode, matchedMember?.id ?? null, faculty, phone, nextExpiresAt, notes, id);

      syncReservations(existing.book_id);

      const updated = db
        .prepare(
          `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
                  b.available_copies, b.shelf_location
           FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
        )
        .get(id);

      recordAudit(
        req.user,
        'ویرایش رزرو کتاب',
        'reservation',
        id,
        `ویرایش مشخصات رزرو «${existing.book_title}» برای ${requesterName}`
      );
      res.json({ reservation: updated });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ویرایش درخواست رزرو' });
    }
  }
);

reservationsRouter.patch(
  '/:id/status',
  requireAuth,
  requireAccess({ anyModule: ['reservations'], anyPermission: ['create', 'edit'] }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه رزرو', 1);
    const status = parseEnum(req.body?.status, RESERVATION_STATUSES, 'وضعیت رزرو');
    const existing = db
      .prepare(
        `SELECT r.id, r.book_id, r.requester_name, r.expires_at, r.status AS current_status,
                b.title AS book_title, b.available_copies
         FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
      )
      .get(id) as
      | {
          id: number;
          book_id: number;
          requester_name: string;
          expires_at: string;
          current_status: string;
          book_title: string;
          available_copies: number;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'درخواست رزرو یافت نشد.' });
      return;
    }

    syncReservations(existing.book_id);
    const refreshed = db
      .prepare(
        `SELECT r.status AS current_status, r.expires_at, b.available_copies
         FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.id = ?`
      )
      .get(id) as { current_status: string; expires_at: string; available_copies: number };

    if (['تحویل‌داده‌شده', 'لغو شده', 'منقضی'].includes(refreshed.current_status)) {
      throw new ValidationError('درخواست‌های مختومه، لغوشده یا منقضی‌شده قابل تغییر وضعیت نیستند.');
    }

    if (status === 'تحویل‌داده‌شده') {
      throw new ValidationError('برای تحویل نهایی کتاب رزروشده، از دکمه «تحویل به امانت» استفاده کنید تا سابقه امانت و موجودی مخزن ثبت شود.');
    }

    if (status === 'آماده تحویل') {
      if (refreshed.current_status !== 'آماده تحویل') {
        const readyRow = db
          .prepare("SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status = 'آماده تحویل'")
          .get(existing.book_id) as { cnt: number };
        if (refreshed.available_copies <= Number(readyRow.cnt || 0)) {
          throw new ValidationError('نسخه آزادی در قفسه برای آماده‌سازی این رزرو موجود نیست.');
        }
      }
      const nextExpiresAt = refreshed.expires_at || computeHoldExpiryDateTime();
      db.prepare('UPDATE reservations SET status = ?, expires_at = ? WHERE id = ?').run(status, nextExpiresAt, id);
    } else {
      db.prepare('UPDATE reservations SET status = ? WHERE id = ?').run(status, id);
    }

    syncReservations(existing.book_id);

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

reservationsRouter.delete(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['reservations'], permission: 'delete' }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه رزرو', 1);
    const existing = db.prepare('SELECT id, book_id FROM reservations WHERE id = ?').get(id) as
      | { id: number; book_id: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'رزرو مورد نظر یافت نشد.' });
      return;
    }
    db.prepare('DELETE FROM reservations WHERE id = ?').run(id);
    syncReservations(existing.book_id);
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
