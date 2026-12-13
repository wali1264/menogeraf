import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import { cleanString, parsePositiveInt, ValidationError } from '../../utils/validation.ts';

export const loansRouter = Router();

loansRouter.get('/', requireAuth, (req, res) => {
  const q = cleanString(req.query.q, 100);
  const status = cleanString(req.query.status, 30);

  let sql = `
    SELECT l.*, b.title AS book_title, b.barcode AS book_barcode,
           m.full_name AS member_name, m.member_code, m.faculty AS member_faculty,
           e.full_name AS issued_by_name
    FROM loans l
    JOIN books b ON b.id = l.book_id
    JOIN members m ON m.id = l.member_id
    LEFT JOIN employees e ON e.id = l.issued_by
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (b.title LIKE ? OR b.barcode LIKE ? OR m.full_name LIKE ? OR m.member_code LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (status && status !== 'همه') {
    sql += ' AND l.status = ?';
    params.push(status);
  }

  sql += ' ORDER BY l.id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ loans: rows });
});

loansRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const bookId = req.body?.book_id ? parsePositiveInt(req.body.book_id, 'کتاب', 1) : null;
    const barcode = cleanString(req.body?.barcode, 40).toUpperCase();
    const memberId = parsePositiveInt(req.body?.member_id, 'عضو', 1);

    const book = (
      bookId
        ? db.prepare('SELECT * FROM books WHERE id = ?').get(bookId)
        : db.prepare('SELECT * FROM books WHERE barcode = ?').get(barcode)
    ) as { id: number; title: string; available_copies: number } | undefined;

    if (!book) {
      throw new ValidationError('کتاب با مشخصات واردشده یافت نشد.');
    }
    if (book.available_copies <= 0) {
      throw new ValidationError('هیچ نسخه آزادی از این کتاب موجود نیست. می‌توانید آن را در بخش «مدیریت رزرو» ثبت کنید.');
    }

    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId) as
      | { id: number; full_name: string; member_code: string; status: string; max_loans: number }
      | undefined;

    if (!member) {
      throw new ValidationError('عضو انتخاب‌شده یافت نشد.');
    }
    if (member.status !== 'فعال') {
      throw new ValidationError('حساب عضویت این فرد فعال نیست.');
    }

    const activeCount = Number(
      (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM loans WHERE member_id = ? AND status IN ('امانت', 'تمدید شده', 'تاخیردار')")
          .get(memberId) as { cnt: number }
      ).cnt
    );

    if (activeCount >= member.max_loans) {
      throw new ValidationError(`این عضو به سقف مجاز امانت (${member.max_loans} جلد) رسیده است.`);
    }

    const settingRow = db.prepare("SELECT value FROM library_settings WHERE key = 'max_loan_days'").get() as
      | { value: string }
      | undefined;
    const defaultDays = Number(settingRow?.value || 14);
    const loanDays = parsePositiveInt(req.body?.loan_days ?? defaultDays, 'مدت امانت (روز)', 1, 60);
    const loanDate = new Date().toISOString().slice(0, 10);
    const dueDate = new Date(Date.now() + loanDays * 86400000).toISOString().slice(0, 10);
    const notes = cleanString(req.body?.notes, 300);

    let newLoanId = 0;
    db.exec('BEGIN');
    try {
      const insertRes = db
        .prepare(
          `INSERT INTO loans (book_id, member_id, issued_by, loan_date, due_date, status, notes)
           VALUES (?, ?, ?, ?, ?, 'امانت', ?)`
        )
        .run(book.id, member.id, req.user?.id ?? null, loanDate, dueDate, notes);
      newLoanId = Number(insertRes.lastInsertRowid);

      db.prepare('UPDATE books SET available_copies = available_copies - 1, updated_at = datetime(\'now\') WHERE id = ?').run(
        book.id
      );

      // Fulfill matching reservation if this requester had one ready
      db.prepare(
        `UPDATE reservations
         SET status = 'تحویل‌داده‌شده'
         WHERE book_id = ? AND requester_code = ? AND status = 'آماده تحویل'`
      ).run(book.id, member.member_code);

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const created = db
      .prepare(
        `SELECT l.*, b.title AS book_title, b.barcode AS book_barcode,
                m.full_name AS member_name, m.member_code, m.faculty AS member_faculty,
                e.full_name AS issued_by_name
         FROM loans l
         JOIN books b ON b.id = l.book_id
         JOIN members m ON m.id = l.member_id
         LEFT JOIN employees e ON e.id = l.issued_by
         WHERE l.id = ?`
      )
      .get(newLoanId);

    recordAudit(req.user, 'ثبت امانت کتاب', 'loan', newLoanId, `امانت «${book.title}» به ${member.full_name}`);
    res.status(201).json({ loan: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت امانت کتاب' });
  }
});

loansRouter.post('/:id/return', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
    const loan = db
      .prepare(
        `SELECT l.*, b.title AS book_title, m.full_name AS member_name
         FROM loans l
         JOIN books b ON b.id = l.book_id
         JOIN members m ON m.id = l.member_id
         WHERE l.id = ?`
      )
      .get(id) as
      | {
          id: number;
          book_id: number;
          member_id: number;
          due_date: string;
          status: string;
          book_title: string;
          member_name: string;
        }
      | undefined;

    if (!loan) {
      res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
      return;
    }
    if (loan.status === 'برگشت‌داده‌شده') {
      throw new ValidationError('این کتاب قبلاً بازگشت داده شده است.');
    }

    const returnDate = new Date().toISOString().slice(0, 10);
    const dueMs = new Date(loan.due_date).getTime();
    const retMs = new Date(returnDate).getTime();
    const daysOverdue = Math.max(0, Math.floor((retMs - dueMs) / 86400000));

    const fineSetting = db.prepare("SELECT value FROM library_settings WHERE key = 'daily_fine_afn'").get() as
      | { value: string }
      | undefined;
    const dailyFine = Number(fineSetting?.value || 20);
    const fineAmount = daysOverdue * dailyFine;

    let promotedReservation: Record<string, unknown> | undefined;

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE loans SET status = 'برگشت‌داده‌شده', return_date = ? WHERE id = ?").run(returnDate, id);
      db.prepare(
        'UPDATE books SET available_copies = MIN(total_copies, available_copies + 1), updated_at = datetime(\'now\') WHERE id = ?'
      ).run(loan.book_id);

      if (daysOverdue > 0 && fineAmount > 0) {
        const existingFine = db.prepare('SELECT id FROM fines WHERE loan_id = ?').get(id);
        if (!existingFine) {
          db.prepare(
            `INSERT INTO fines (loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, notes)
             VALUES (?, ?, ?, ?, 0, 'پرداخت‌نشده', ?)`
          ).run(id, loan.member_id, daysOverdue, fineAmount, `${daysOverdue} روز تاخیر در بازگشت کتاب`);
        }
      }

      // Check waiting queue in reservations: automatically promote #1 waiting person to 'آماده تحویل'!
      const nextRes = db
        .prepare(
          `SELECT * FROM reservations
           WHERE book_id = ? AND status = 'در صف انتظار'
           ORDER BY priority_number ASC, id ASC LIMIT 1`
        )
        .get(loan.book_id) as Record<string, unknown> | undefined;

      if (nextRes) {
        db.prepare("UPDATE reservations SET status = 'آماده تحویل' WHERE id = ?").run(nextRes.id);
        promotedReservation = { ...nextRes, status: 'آماده تحویل', book_title: loan.book_title };
      }

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    recordAudit(
      req.user,
      'بازگشت کتاب',
      'loan',
      id,
      `بازگشت «${loan.book_title}» از ${loan.member_name}${daysOverdue > 0 ? ` (${daysOverdue} روز تاخیر)` : ''}`
    );

    res.json({
      success: true,
      daysOverdue,
      fineAmount,
      promotedReservation: promotedReservation || null,
    });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت بازگشت کتاب' });
  }
});

loansRouter.post('/:id/renew', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(id) as
      | { id: number; book_id: number; due_date: string; status: string }
      | undefined;

    if (!loan) {
      res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
      return;
    }
    if (loan.status === 'برگشت‌داده‌شده') {
      throw new ValidationError('کتاب بازگشت‌داده‌شده قابل تمدید نیست.');
    }

    // Cannot renew if someone else is waiting in reservation queue
    const waitingRes = db
      .prepare("SELECT id, requester_name FROM reservations WHERE book_id = ? AND status = 'در صف انتظار' LIMIT 1")
      .get(loan.book_id) as { id: number; requester_name: string } | undefined;

    if (waitingRes) {
      throw new ValidationError(
        `امکان تمدید وجود ندارد؛ «${waitingRes.requester_name}» برای این کتاب در صف رزرو منتظر است.`
      );
    }

    const newDueDate = new Date(new Date(loan.due_date).getTime() + 7 * 86400000).toISOString().slice(0, 10);
    db.prepare("UPDATE loans SET due_date = ?, status = 'تمدید شده' WHERE id = ?").run(newDueDate, id);
    recordAudit(req.user, 'تمدید امانت', 'loan', id, `تمدید مهلت بازگشت تا ${newDueDate}`);
    res.json({ success: true, newDueDate });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در تمدید امانت' });
  }
});
