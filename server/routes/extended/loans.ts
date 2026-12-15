import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAccess, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  addLocalDaysIso,
  addLocalDaysToIso,
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  isValidIsoDate,
  parsePositiveInt,
  ValidationError,
} from '../../utils/validation.ts';
import { syncReservations } from '../core/reservations.ts';

export const loansRouter = Router();

function getLoanPolicy(): {
  library_name: string;
  max_loan_days: number;
  daily_fine_afn: number;
  default_renew_days: number;
} {
  const rows = db
    .prepare(
      "SELECT key, value FROM library_settings WHERE key IN ('library_name', 'max_loan_days', 'daily_fine_afn', 'default_renew_days')"
    )
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawMaxDays = map.get('max_loan_days');
  const parsedMaxDays = rawMaxDays !== undefined ? Number(rawMaxDays) : 14;
  const rawFine = map.get('daily_fine_afn');
  const parsedFine = rawFine !== undefined ? Number(rawFine) : 20;
  const rawRenew = map.get('default_renew_days');
  const parsedRenew = rawRenew !== undefined ? Number(rawRenew) : 7;
  return {
    library_name: map.get('library_name') || 'کتابخانه مرکزی پوهنتون غرجستان',
    max_loan_days: Number.isFinite(parsedMaxDays) && parsedMaxDays > 0 ? parsedMaxDays : 14,
    daily_fine_afn: Number.isFinite(parsedFine) && parsedFine >= 0 ? parsedFine : 20,
    default_renew_days: Number.isFinite(parsedRenew) && parsedRenew > 0 ? parsedRenew : 7,
  };
}

function syncOverdueLoans(): void {
  const todayStr = getLocalIsoDate();
  db.prepare(
    `UPDATE loans
     SET status = 'تاخیردار'
     WHERE status IN ('امانت', 'تمدید شده')
       AND due_date < ?`
  ).run(todayStr);
}

function diffDaysIso(laterIso: string, earlierIso: string): number {
  const laterMs = Date.parse(`${laterIso.slice(0, 10)}T00:00:00Z`);
  const earlierMs = Date.parse(`${earlierIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(laterMs) || Number.isNaN(earlierMs)) return 0;
  return Math.floor((laterMs - earlierMs) / 86400000);
}

interface RawLoanRow {
  id: number;
  book_id: number;
  book_title: string;
  book_barcode: string;
  book_author: string;
  book_faculty: string;
  shelf_location: string;
  member_id: number;
  member_name: string;
  member_code: string;
  member_faculty: string;
  member_type: string;
  member_phone: string;
  max_loans: number;
  issued_by: number | null;
  issued_by_name: string | null;
  loan_date: string;
  due_date: string;
  return_date: string;
  status: 'امانت' | 'تمدید شده' | 'برگشت‌داده‌شده' | 'تاخیردار';
  notes: string;
  waiting_reservations_count: number;
  recorded_fine_afn: number | null;
  recorded_fine_status: string | null;
}

function enrichLoan(row: RawLoanRow, dailyFineAfn: number) {
  const todayStr = getLocalIsoDate();
  const refDate = row.status === 'برگشت‌داده‌شده' && row.return_date ? row.return_date : todayStr;
  const daysRemaining = row.status === 'برگشت‌داده‌شده' ? 0 : diffDaysIso(row.due_date, todayStr);
  const daysOverdue = Math.max(0, diffDaysIso(refDate, row.due_date));
  const estimatedFineAfn = row.status === 'برگشت‌داده‌شده' ? 0 : daysOverdue * dailyFineAfn;

  return {
    ...row,
    days_remaining: daysRemaining,
    days_overdue: daysOverdue,
    estimated_fine_afn: estimatedFineAfn,
  };
}

const LOAN_SELECT_SQL = `
  SELECT l.*,
         b.title AS book_title,
         b.barcode AS book_barcode,
         b.author AS book_author,
         b.faculty AS book_faculty,
         b.shelf_location,
         m.full_name AS member_name,
         m.member_code,
         m.faculty AS member_faculty,
         m.member_type,
         m.phone AS member_phone,
         m.max_loans,
         e.full_name AS issued_by_name,
         (SELECT COUNT(*) FROM reservations r WHERE r.book_id = l.book_id AND r.status = 'در صف انتظار') AS waiting_reservations_count,
         (SELECT CASE WHEN COUNT(*) > 0 THEN SUM(f.amount_afn) ELSE NULL END FROM fines f WHERE f.loan_id = l.id) AS recorded_fine_afn,
         (SELECT CASE
                   WHEN COUNT(*) = 0 THEN NULL
                   WHEN SUM(CASE WHEN f.status = 'پرداخت‌نشده' THEN 1 ELSE 0 END) > 0 THEN 'پرداخت‌نشده'
                   WHEN SUM(CASE WHEN f.status = 'تسویه‌شده' THEN 1 ELSE 0 END) > 0 THEN 'تسویه‌شده'
                   ELSE 'بخشوده‌شده'
                 END
          FROM fines f WHERE f.loan_id = l.id) AS recorded_fine_status
  FROM loans l
  JOIN books b ON b.id = l.book_id
  JOIN members m ON m.id = l.member_id
  LEFT JOIN employees e ON e.id = l.issued_by
`;

loansRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['loans', 'fines', 'members'] }),
  (req, res) => {
  syncOverdueLoans();
  const policy = getLoanPolicy();

  const q = cleanString(req.query.q, 100);
  const status = cleanString(req.query.status, 30);
  const faculty = cleanString(req.query.faculty, 80);

  let sql = `${LOAN_SELECT_SQL} WHERE 1=1`;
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
  if (faculty && faculty !== 'همه') {
    sql += ' AND (m.faculty = ? OR b.faculty = ?)';
    params.push(faculty, faculty);
  }

  sql += `
    ORDER BY
      CASE l.status
        WHEN 'تاخیردار' THEN 1
        WHEN 'امانت' THEN 2
        WHEN 'تمدید شده' THEN 3
        ELSE 4
      END ASC,
      l.id DESC
  `;

  const rows = db.prepare(sql).all(...params) as unknown as RawLoanRow[];
  const loans = rows.map((r) => enrichLoan(r, policy.daily_fine_afn));

  res.json({ loans, policy });
});

loansRouter.get(
  '/scan/:barcode',
  requireAuth,
  requireAccess({ anyModule: ['loans'] }),
  (req, res) => {
  syncOverdueLoans();
  syncReservations();
  const policy = getLoanPolicy();
  const barcode = cleanString(req.params.barcode, 40).toUpperCase();

  if (!barcode) {
    res.status(400).json({ error: 'لطفاً بارکد کتاب را وارد یا اسکن کنید.' });
    return;
  }

  const book = db
    .prepare(
      `SELECT b.*,
              (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'آماده تحویل') AS ready_reservations_count,
              (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status = 'در صف انتظار') AS waiting_reservations_count
       FROM books b WHERE UPPER(b.barcode) = ?`
    )
    .get(barcode) as
    | {
        id: number;
        title: string;
        barcode: string;
        available_copies: number;
        total_copies: number;
        faculty: string;
        shelf_location: string;
        ready_reservations_count: number;
        waiting_reservations_count: number;
      }
    | undefined;

  if (!book) {
    res.status(404).json({ error: `کتابی با بارکد «${barcode}» در مخزن یافت نشد.` });
    return;
  }

  const activeRows = db
    .prepare(`${LOAN_SELECT_SQL} WHERE l.book_id = ? AND l.status IN ('امانت', 'تمدید شده', 'تاخیردار') ORDER BY l.due_date ASC, l.id ASC`)
    .all(book.id) as unknown as RawLoanRow[];

  const activeLoans = activeRows.map((r) => enrichLoan(r, policy.daily_fine_afn));

  res.json({
    book,
    activeLoans,
    policy,
  });
});

loansRouter.get(
  '/:id/return-preview',
  requireAuth,
  requireAccess({ anyModule: ['loans'] }),
  (req, res) => {
  try {
    syncOverdueLoans();
    const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
    const policy = getLoanPolicy();

    const row = db.prepare(`${LOAN_SELECT_SQL} WHERE l.id = ?`).get(id) as unknown as RawLoanRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
      return;
    }
    if (row.status === 'برگشت‌داده‌شده') {
      throw new ValidationError('این امانت قبلاً برگشت داده شده است.');
    }

    const enriched = enrichLoan(row, policy.daily_fine_afn);
    const nextReservation = db
      .prepare(
        `SELECT id, requester_name, requester_code, phone, faculty
         FROM reservations
         WHERE book_id = ? AND status = 'در صف انتظار'
         ORDER BY priority_number ASC, id ASC
         LIMIT 1`
      )
      .get(row.book_id) as
      | { id: number; requester_name: string; requester_code: string; phone: string; faculty: string }
      | undefined;

    res.json({
      loan: enriched,
      days_overdue: enriched.days_overdue,
      daily_fine_afn: policy.daily_fine_afn,
      fine_amount_afn: enriched.estimated_fine_afn,
      next_reservation: nextReservation || null,
    });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در محاسبه پیش‌نمایش بازگشت کتاب' });
  }
});

loansRouter.post(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['loans', 'books', 'reservations', 'members'], permission: 'create' }),
  (req: AuthenticatedRequest, res) => {
  try {
    syncOverdueLoans();
    const bookId = req.body?.book_id ? parsePositiveInt(req.body.book_id, 'کتاب', 1) : null;
    const barcode = cleanString(req.body?.barcode, 40).toUpperCase();
    const memberId = parsePositiveInt(req.body?.member_id, 'عضو', 1);
    const reservationId = req.body?.reservation_id ? parsePositiveInt(req.body.reservation_id, 'شناسه رزرو', 1) : null;

    const book = (
      bookId
        ? db.prepare('SELECT * FROM books WHERE id = ?').get(bookId)
        : db.prepare('SELECT * FROM books WHERE UPPER(barcode) = ?').get(barcode)
    ) as { id: number; title: string; available_copies: number } | undefined;

    if (!book) {
      throw new ValidationError('کتاب با مشخصات واردشده یافت نشد.');
    }

    syncReservations(book.id);

    if (book.available_copies <= 0) {
      throw new ValidationError('هیچ نسخه آزادی از این کتاب موجود نیست. می‌توانید آن را در بخش «مدیریت رزرو» ثبت کنید.');
    }

    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId) as
      | { id: number; full_name: string; member_code: string; status: string; max_loans: number; expiry_date: string }
      | undefined;

    if (!member) {
      throw new ValidationError('عضو انتخاب‌شده یافت نشد.');
    }
    if (member.status !== 'فعال') {
      throw new ValidationError('حساب عضویت این فرد فعال نیست.');
    }

    const todayStr = getLocalIsoDate();
    if (member.expiry_date && member.expiry_date < todayStr) {
      throw new ValidationError('اعتبار کارت عضویت این فرد به پایان رسیده است. لطفاً ابتدا اعتبار عضویت را تمدید کنید.');
    }

    const readyHolds = db
      .prepare(
        `SELECT id, requester_name, requester_code, member_id, status
         FROM reservations
         WHERE book_id = ? AND status = 'آماده تحویل'
         ORDER BY priority_number ASC, id ASC`
      )
      .all(book.id) as Array<{
      id: number;
      requester_name: string;
      requester_code: string;
      member_id: number | null;
      status: string;
    }>;

    if (reservationId) {
      const targetRes = db
        .prepare('SELECT id, status FROM reservations WHERE id = ? AND book_id = ?')
        .get(reservationId, book.id) as { id: number; status: string } | undefined;

      if (!targetRes || !['آماده تحویل', 'در صف انتظار'].includes(targetRes.status)) {
        throw new ValidationError('درخواست رزرو انتخاب‌شده معتبر نیست یا قبلاً تعیین تکلیف شده است.');
      }
      if (targetRes.status !== 'آماده تحویل' && book.available_copies - readyHolds.length <= 0) {
        throw new ValidationError(
          'نسخه(های) موجود فعلی برای متقاضیان دارای نوبت «آماده تحویل» رزرو شده است.'
        );
      }
    } else {
      const memberHasReadyHold = readyHolds.some(
        (r) => r.member_id === member.id || r.requester_code.toUpperCase() === member.member_code.toUpperCase()
      );
      if (!memberHasReadyHold && book.available_copies - readyHolds.length <= 0) {
        throw new ValidationError(
          'نسخه(های) موجود این کتاب برای متقاضیان «آماده تحویل» در صف رزرو نگهداری شده است. لطفاً از بخش «مدیریت رزرو» به دارنده نوبت تحویل دهید.'
        );
      }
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

    const duplicateActiveLoan = db
      .prepare(
        `SELECT id FROM loans
         WHERE book_id = ? AND member_id = ? AND status IN ('امانت', 'تمدید شده', 'تاخیردار')`
      )
      .get(book.id, member.id);

    if (duplicateActiveLoan) {
      throw new ValidationError('یک نسخه از همین کتاب هم‌اکنون در امانت این عضو قرار دارد.');
    }

    const policy = getLoanPolicy();
    const rawLoanDays = req.body?.loan_days;
    const loanDays =
      rawLoanDays === undefined || rawLoanDays === null || String(rawLoanDays).trim() === ''
        ? policy.max_loan_days
        : parsePositiveInt(rawLoanDays, 'مدت امانت (روز)', 1, 180);
    const loanDate = todayStr;
    const dueDate = addLocalDaysIso(loanDays);
    const notes = cleanString(req.body?.notes, 300);
    const nowDateTime = getLocalDateTime();

    let newLoanId = 0;
    db.exec('BEGIN');
    try {
      const insertRes = db
        .prepare(
          `INSERT INTO loans (book_id, member_id, issued_by, loan_date, due_date, status, notes, created_at)
           VALUES (?, ?, ?, ?, ?, 'امانت', ?, ?)`
        )
        .run(book.id, member.id, req.user?.id ?? null, loanDate, dueDate, notes, nowDateTime);
      newLoanId = Number(insertRes.lastInsertRowid);

      db.prepare('UPDATE books SET available_copies = available_copies - 1, updated_at = ? WHERE id = ?').run(
        nowDateTime,
        book.id
      );

      if (reservationId) {
        db.prepare(
          `UPDATE reservations
           SET status = 'تحویل‌داده‌شده', member_id = ?
           WHERE id = ? AND book_id = ? AND status IN ('آماده تحویل', 'در صف انتظار')`
        ).run(member.id, reservationId, book.id);
      } else {
        db.prepare(
          `UPDATE reservations
           SET status = 'تحویل‌داده‌شده', member_id = ?
           WHERE book_id = ? AND (member_id = ? OR UPPER(requester_code) = ?) AND status = 'آماده تحویل'`
        ).run(member.id, book.id, member.id, member.member_code.toUpperCase());
      }

      syncReservations(book.id);

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const createdRaw = db.prepare(`${LOAN_SELECT_SQL} WHERE l.id = ?`).get(newLoanId) as unknown as RawLoanRow;
    const created = enrichLoan(createdRaw, policy.daily_fine_afn);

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

loansRouter.post(
  '/:id/return',
  requireAuth,
  requireAccess({ anyModule: ['loans'], anyPermission: ['create', 'edit'] }),
  (req: AuthenticatedRequest, res) => {
  try {
    syncOverdueLoans();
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

    const returnDate = getLocalIsoDate();
    const daysOverdue = Math.max(0, diffDaysIso(returnDate, loan.due_date));
    const policy = getLoanPolicy();
    const fineAmount = daysOverdue * policy.daily_fine_afn;
    const nowDateTime = getLocalDateTime();

    let promotedReservation: Record<string, unknown> | undefined;

    db.exec('BEGIN');
    try {
      db.prepare("UPDATE loans SET status = 'برگشت‌داده‌شده', return_date = ? WHERE id = ?").run(returnDate, id);
      db.prepare(
        'UPDATE books SET available_copies = MIN(total_copies, available_copies + 1), updated_at = ? WHERE id = ?'
      ).run(nowDateTime, loan.book_id);

      if (daysOverdue > 0 && fineAmount > 0) {
        const existingOverdueFine = db
          .prepare("SELECT id, status FROM fines WHERE loan_id = ? AND notes LIKE '%تاخیر در بازگشت کتاب%' ORDER BY id ASC LIMIT 1")
          .get(id) as { id: number; status: string } | undefined;

        if (!existingOverdueFine) {
          db.prepare(
            `INSERT INTO fines (loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, recorded_at, notes)
             VALUES (?, ?, ?, ?, 0, 'پرداخت‌نشده', ?, ?)`
          ).run(id, loan.member_id, daysOverdue, fineAmount, nowDateTime, `${daysOverdue} روز تاخیر در بازگشت کتاب`);
        } else if (existingOverdueFine.status === 'پرداخت‌نشده') {
          db.prepare(
            `UPDATE fines
             SET days_overdue = ?, amount_afn = ?, notes = ?
             WHERE id = ?`
          ).run(daysOverdue, fineAmount, `${daysOverdue} روز تاخیر در بازگشت کتاب`, existingOverdueFine.id);
        }
      }

      const firstWaiting = db
        .prepare(
          `SELECT id FROM reservations
           WHERE book_id = ? AND status = 'در صف انتظار'
           ORDER BY priority_number ASC, id ASC LIMIT 1`
        )
        .get(loan.book_id) as { id: number } | undefined;

      syncReservations(loan.book_id);

      if (firstWaiting) {
        const promoted = db
          .prepare('SELECT * FROM reservations WHERE id = ?')
          .get(firstWaiting.id) as Record<string, unknown> | undefined;
        if (promoted && promoted.status === 'آماده تحویل') {
          promotedReservation = {
            ...promoted,
            book_title: loan.book_title,
          };
        }
      }

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const updatedRaw = db.prepare(`${LOAN_SELECT_SQL} WHERE l.id = ?`).get(id) as unknown as RawLoanRow;
    const updatedLoan = enrichLoan(updatedRaw, policy.daily_fine_afn);

    recordAudit(
      req.user,
      'بازگشت کتاب',
      'loan',
      id,
      `بازگشت «${loan.book_title}» از ${loan.member_name}${daysOverdue > 0 ? ` (${daysOverdue} روز تاخیر)` : ''}`
    );

    res.json({
      success: true,
      loan: updatedLoan,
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

loansRouter.post(
  '/:id/renew',
  requireAuth,
  requireAccess({ anyModule: ['loans'], anyPermission: ['create', 'edit'] }),
  (req: AuthenticatedRequest, res) => {
  try {
    syncOverdueLoans();
    const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(id) as
      | { id: number; book_id: number; member_id: number; due_date: string; status: string }
      | undefined;

    if (!loan) {
      res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
      return;
    }
    if (loan.status === 'برگشت‌داده‌شده') {
      throw new ValidationError('کتاب بازگشت‌داده‌شده قابل تمدید نیست.');
    }

    const todayIso = getLocalIsoDate();
    if (loan.status === 'تاخیردار' || (loan.due_date && loan.due_date < todayIso)) {
      throw new ValidationError(
        'امانت‌های تاخیردار قابل تمدید نیستند؛ لطفاً ابتدا کتاب را برگشت داده و جریمه دیرکرد آن را ثبت و تسویه کنید.'
      );
    }

    const member = db
      .prepare('SELECT id, status, expiry_date FROM members WHERE id = ?')
      .get(loan.member_id) as { id: number; status: string; expiry_date: string } | undefined;

    if (!member || member.status === 'تعلیق') {
      throw new ValidationError('حساب عضویت امانت‌گیرنده در حالت تعلیق است و امکان تمدید امانت وجود ندارد.');
    }
    if (member.status === 'منقضی' || (member.expiry_date && member.expiry_date < todayIso)) {
      throw new ValidationError('اعتبار کارت عضویت این فرد به پایان رسیده است؛ لطفاً ابتدا اعتبار عضویت را تمدید کنید.');
    }

    syncReservations(loan.book_id);
    const waitingRes = db
      .prepare("SELECT id, requester_name FROM reservations WHERE book_id = ? AND status = 'در صف انتظار' LIMIT 1")
      .get(loan.book_id) as { id: number; requester_name: string } | undefined;

    if (waitingRes) {
      throw new ValidationError(
        `امکان تمدید وجود ندارد؛ «${waitingRes.requester_name}» برای این کتاب در صف رزرو منتظر است.`
      );
    }

    const bookInfo = db
      .prepare('SELECT available_copies FROM books WHERE id = ?')
      .get(loan.book_id) as { available_copies: number } | undefined;
    const readyCntRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM reservations WHERE book_id = ? AND status = 'آماده تحویل'")
      .get(loan.book_id) as { cnt: number };
    if (Number(readyCntRow.cnt || 0) > Number(bookInfo?.available_copies ?? 0)) {
      throw new ValidationError('به دلیل تعهد رزرو آماده تحویل، امکان تمدید این امانت وجود ندارد.');
    }

    const policy = getLoanPolicy();
    const rawDays = req.body?.days;
    const renewDays = parsePositiveInt(
      rawDays !== undefined && rawDays !== null && String(rawDays).trim() !== ''
        ? rawDays
        : policy.default_renew_days,
      'تعداد روز تمدید',
      1,
      60
    );
    const baseIso = loan.due_date > todayIso ? loan.due_date : todayIso;
    const newDueDate = addLocalDaysToIso(baseIso, renewDays);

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

loansRouter.put(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['loans'], permission: 'edit' }),
  (req: AuthenticatedRequest, res) => {
    try {
      syncOverdueLoans();
      const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
      const existing = db.prepare('SELECT * FROM loans WHERE id = ?').get(id) as
        | { id: number; loan_date: string; due_date: string; status: string; notes: string }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
        return;
      }

      const dueDate = cleanString(req.body?.due_date, 20) || existing.due_date;
      if (!isValidIsoDate(dueDate)) {
        throw new ValidationError('فرمت تاریخ سررسید معتبر نیست.');
      }
      if (dueDate < existing.loan_date) {
        throw new ValidationError('تاریخ سررسید نمی‌تواند زودتر از تاریخ ثبت امانت باشد.');
      }

      const notes = req.body?.notes !== undefined ? cleanString(req.body.notes, 300) : existing.notes;
      const todayIso = getLocalIsoDate();
      let nextStatus = existing.status;
      if (existing.status !== 'برگشت‌داده‌شده') {
        if (dueDate < todayIso) {
          nextStatus = 'تاخیردار';
        } else if (existing.status === 'تاخیردار') {
          nextStatus = 'امانت';
        }
      }

      db.prepare('UPDATE loans SET due_date = ?, status = ?, notes = ? WHERE id = ?').run(
        dueDate,
        nextStatus,
        notes,
        id
      );

      const policy = getLoanPolicy();
      const updatedRaw = db.prepare(`${LOAN_SELECT_SQL} WHERE l.id = ?`).get(id) as unknown as RawLoanRow;
      const updated = enrichLoan(updatedRaw, policy.daily_fine_afn);
      recordAudit(
        req.user,
        'ویرایش امانت',
        'loan',
        id,
        `اصلاح سررسید امانت «${updated.book_title}» (${updated.member_name}) به ${dueDate}`
      );
      res.json({ loan: updated });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ویرایش امانت' });
    }
  }
);

loansRouter.delete(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['loans'], permission: 'delete' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه امانت', 1);
      const loan = db
        .prepare(
          `SELECT l.id, l.book_id, l.status, b.title AS book_title, m.full_name AS member_name
           FROM loans l
           JOIN books b ON b.id = l.book_id
           JOIN members m ON m.id = l.member_id
           WHERE l.id = ?`
        )
        .get(id) as
        | { id: number; book_id: number; status: string; book_title: string; member_name: string }
        | undefined;

      if (!loan) {
        res.status(404).json({ error: 'سابقه امانت یافت نشد.' });
        return;
      }

      const paidFine = db
        .prepare("SELECT id FROM fines WHERE loan_id = ? AND (paid_amount_afn > 0 OR status = 'تسویه‌شده') LIMIT 1")
        .get(id);
      if (paidFine) {
        res.status(409).json({
          error: 'برای این امانت جریمه پرداخت‌شده ثبت شده است و برای حفظ سوابق مالی قابل حذف نیست.',
        });
        return;
      }

      const nowDateTime = getLocalDateTime();
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM fines WHERE loan_id = ?').run(id);
        db.prepare('DELETE FROM loans WHERE id = ?').run(id);

        if (loan.status !== 'برگشت‌داده‌شده') {
          db.prepare(
            'UPDATE books SET available_copies = MIN(total_copies, available_copies + 1), updated_at = ? WHERE id = ?'
          ).run(nowDateTime, loan.book_id);
          syncReservations(loan.book_id);
        }

        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      recordAudit(
        req.user,
        'حذف امانت',
        'loan',
        id,
        `حذف سابقه امانت «${loan.book_title}» برای ${loan.member_name}${loan.status !== 'برگشت‌داده‌شده' ? ' و بازگرداندن نسخه به مخزن' : ''}`
      );
      res.json({ success: true });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در حذف سابقه امانت' });
    }
  }
);
