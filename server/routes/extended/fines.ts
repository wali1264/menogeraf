import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAccess, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  parseEnum,
  parsePositiveInt,
  ValidationError,
} from '../../utils/validation.ts';

export const finesRouter = Router();

const SETTLE_STATUSES = ['تسویه‌شده', 'بخشوده‌شده'] as const;

const FINE_SELECT_SQL = `
  SELECT f.*,
         m.full_name AS member_name,
         m.member_code,
         m.faculty,
         m.phone AS member_phone,
         COALESCE(b.title, 'خسارت / جریمه متفرقه کتابخانه') AS book_title,
         COALESCE(b.barcode, '') AS book_barcode,
         MAX(0, f.amount_afn - f.paid_amount_afn) AS remaining_afn
  FROM fines f
  JOIN members m ON m.id = f.member_id
  LEFT JOIN loans l ON l.id = f.loan_id
  LEFT JOIN books b ON b.id = l.book_id
`;

interface RawFineRow {
  id: number;
  loan_id: number | null;
  member_id: number;
  days_overdue: number;
  amount_afn: number;
  paid_amount_afn: number;
  status: string;
  recorded_at: string;
  paid_at: string;
  notes: string;
  member_name: string;
  member_code: string;
  faculty: string;
  member_phone: string;
  book_title: string;
  book_barcode: string;
  remaining_afn: number;
}

finesRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['fines', 'members', 'loans'] }),
  (req, res) => {
    const q = cleanString(req.query.q, 100);
    const status = cleanString(req.query.status, 30);
    const faculty = cleanString(req.query.faculty, 80);

    let sql = `${FINE_SELECT_SQL} WHERE 1=1`;
    const params: unknown[] = [];

    if (q) {
      sql +=
        ' AND (m.full_name LIKE ? OR m.member_code LIKE ? OR COALESCE(b.title, \'\') LIKE ? OR COALESCE(b.barcode, \'\') LIKE ? OR f.notes LIKE ?)';
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }
    if (status && status !== 'همه') {
      sql += ' AND f.status = ?';
      params.push(status);
    }
    if (faculty && faculty !== 'همه') {
      sql += ' AND m.faculty = ?';
      params.push(faculty);
    }

    sql += " ORDER BY CASE f.status WHEN 'پرداخت‌نشده' THEN 1 ELSE 2 END ASC, f.id DESC";
    const rows = db.prepare(sql).all(...params) as unknown as RawFineRow[];
    res.json({ fines: rows });
  }
);

finesRouter.post(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['fines'], permission: 'create' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const memberId = parsePositiveInt(req.body?.member_id, 'عضو کتابخانه', 1);
      const rawLoanId = req.body?.loan_id;
      const loanId =
        rawLoanId !== undefined && rawLoanId !== null && rawLoanId !== ''
          ? parsePositiveInt(rawLoanId, 'پرونده امانت', 1)
          : null;
      const amountAfn = parsePositiveInt(req.body?.amount_afn, 'مبلغ جریمه (افغانی)', 1, 1000000);
      const rawDaysOverdue = req.body?.days_overdue;
      const daysOverdue =
        rawDaysOverdue === undefined || rawDaysOverdue === null || String(rawDaysOverdue).trim() === ''
          ? 0
          : parsePositiveInt(rawDaysOverdue, 'تعداد روز تاخیر', 0, 3650);
      const fineReason = cleanString(req.body?.fine_reason, 80);
      const notesInput = cleanString(req.body?.notes, 250);

      const member = db.prepare('SELECT id, full_name, member_code FROM members WHERE id = ?').get(memberId) as
        | { id: number; full_name: string; member_code: string }
        | undefined;

      if (!member) {
        res.status(404).json({ error: 'عضو انتخاب‌شده یافت نشد.' });
        return;
      }

      if (loanId !== null) {
        const loan = db
          .prepare('SELECT id, member_id FROM loans WHERE id = ?')
          .get(loanId) as { id: number; member_id: number } | undefined;
        if (!loan) {
          res.status(404).json({ error: 'سابقه امانت انتخاب‌شده یافت نشد.' });
          return;
        }
        if (loan.member_id !== memberId) {
          throw new ValidationError('سابقه امانت انتخاب‌شده متعلق به این عضو نیست.');
        }
      }

      const composedNotes =
        fineReason && notesInput
          ? `${fineReason} — ${notesInput}`
          : fineReason || notesInput || 'جریمه دستی ثبت‌شده توسط بخش امانت';

      const result = db
        .prepare(
          `INSERT INTO fines (loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, recorded_at, notes)
           VALUES (?, ?, ?, ?, 0, 'پرداخت‌نشده', ?, ?)`
        )
        .run(loanId, memberId, daysOverdue, amountAfn, getLocalDateTime(), composedNotes);

      const fineId = Number(result.lastInsertRowid);
      const created = db.prepare(`${FINE_SELECT_SQL} WHERE f.id = ?`).get(fineId) as unknown as RawFineRow;

      recordAudit(
        req.user,
        'ثبت جریمه دستی',
        'fine',
        fineId,
        `ثبت جریمه ${amountAfn} افغانی برای «${member.full_name}» (${member.member_code}) — ${composedNotes}`
      );

      res.status(201).json({ fine: created });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ثبت جریمه جدید' });
    }
  }
);

finesRouter.put(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['fines'], permission: 'edit' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه جریمه', 1);
      const fine = db.prepare('SELECT * FROM fines WHERE id = ?').get(id) as
        | {
            id: number;
            amount_afn: number;
            paid_amount_afn: number;
            days_overdue: number;
            status: string;
            notes: string;
          }
        | undefined;

      if (!fine) {
        res.status(404).json({ error: 'رکورد جریمه یافت نشد.' });
        return;
      }
      if (fine.status !== 'پرداخت‌نشده') {
        throw new ValidationError('جریمه‌های تسویه‌شده یا بخشوده‌شده قابل ویرایش نیستند.');
      }

      const amountAfn = parsePositiveInt(req.body?.amount_afn, 'مبلغ کل جریمه (افغانی)', 1, 1000000);
      if (amountAfn < fine.paid_amount_afn) {
        throw new ValidationError(
          `مبلغ کل جریمه نمی‌تواند کمتر از مبلغ قبلاً پرداخت‌شده (${fine.paid_amount_afn} افغانی) باشد.`
        );
      }

      const rawDaysOverdue = req.body?.days_overdue;
      const daysOverdue =
        rawDaysOverdue === undefined || rawDaysOverdue === null || String(rawDaysOverdue).trim() === ''
          ? fine.days_overdue
          : parsePositiveInt(rawDaysOverdue, 'تعداد روز تاخیر', 0, 3650);
      const notes = req.body?.notes !== undefined ? cleanString(req.body.notes, 500) : fine.notes;
      const nextStatus = fine.paid_amount_afn >= amountAfn ? 'تسویه‌شده' : 'پرداخت‌نشده';

      db.prepare('UPDATE fines SET amount_afn = ?, days_overdue = ?, notes = ?, status = ? WHERE id = ?').run(
        amountAfn,
        daysOverdue,
        notes,
        nextStatus,
        id
      );

      const updated = db.prepare(`${FINE_SELECT_SQL} WHERE f.id = ?`).get(id) as unknown as RawFineRow;
      recordAudit(
        req.user,
        'ویرایش جریمه',
        'fine',
        id,
        `اصلاح جریمه «${updated.member_name}» به مبلغ ${amountAfn} افغانی`
      );
      res.json({ fine: updated });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ویرایش جریمه' });
    }
  }
);

finesRouter.patch(
  '/:id/settle',
  requireAuth,
  requireAccess({ anyModule: ['fines', 'members'], anyPermission: ['create', 'edit', 'waive_fines'] }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه جریمه', 1);
      const status = parseEnum(req.body?.status, SETTLE_STATUSES, 'وضعیت تسویه');
      const receiptNumber = cleanString(req.body?.receipt_number, 60);
      const noteInput = cleanString(req.body?.notes, 200);

      if (status === 'بخشوده‌شده' && !req.user?.isAdmin && !req.user?.permissions.waive_fines) {
        res.status(403).json({ error: 'بخشش جریمه نیازمند مجوز «بخشودگی جریمه مالی» است.' });
        return;
      }

      const fine = db.prepare('SELECT * FROM fines WHERE id = ?').get(id) as
        | {
            id: number;
            amount_afn: number;
            paid_amount_afn: number;
            status: string;
            notes: string;
          }
        | undefined;

      if (!fine) {
        res.status(404).json({ error: 'رکورد جریمه یافت نشد.' });
        return;
      }

      if (fine.status !== 'پرداخت‌نشده') {
        throw new ValidationError('این پرونده مالی قبلاً بسته شده است.');
      }

      const todayStr = getLocalIsoDate();
      const remaining = Math.max(0, fine.amount_afn - fine.paid_amount_afn);

      if (status === 'بخشوده‌شده') {
        const waiverDetails = noteInput ? `بخشودگی: ${noteInput}` : 'بخشودگی با تایید مسئول مجاز';
        const nextNotes = fine.notes ? `${fine.notes} | ${waiverDetails}` : waiverDetails;

        db.prepare("UPDATE fines SET status = 'بخشوده‌شده', paid_at = ?, notes = ? WHERE id = ?").run(
          todayStr,
          nextNotes.slice(0, 500),
          id
        );

        const updated = db.prepare(`${FINE_SELECT_SQL} WHERE f.id = ?`).get(id) as unknown as RawFineRow;
        recordAudit(
          req.user,
          'بخشودگی جریمه',
          'fine',
          id,
          `بخشش باقیمانده جریمه ${remaining} افغانی از کل ${fine.amount_afn} افغانی (${waiverDetails})`
        );
        res.json({ fine: updated });
        return;
      }

      // Payment (full or partial)
      const paymentAmount =
        req.body?.payment_amount_afn !== undefined && req.body?.payment_amount_afn !== null && req.body?.payment_amount_afn !== ''
          ? parsePositiveInt(req.body.payment_amount_afn, 'مبلغ پرداختی (افغانی)', 1, Math.max(1, remaining))
          : remaining;

      if (paymentAmount <= 0 || paymentAmount > remaining) {
        throw new ValidationError(`مبلغ پرداختی باید بین ۱ تا ${remaining} افغانی باشد.`);
      }

      const newPaidAmount = fine.paid_amount_afn + paymentAmount;
      const isFullySettled = newPaidAmount >= fine.amount_afn;
      const nextStatus = isFullySettled ? 'تسویه‌شده' : 'پرداخت‌نشده';

      const paymentParts: string[] = [`پرداخت ${paymentAmount} افغانی`];
      if (receiptNumber) paymentParts.push(`شماره رسید: ${receiptNumber}`);
      if (noteInput) paymentParts.push(noteInput);
      const paymentLog = paymentParts.join(' · ');
      const nextNotes = fine.notes ? `${fine.notes} | ${paymentLog}` : paymentLog;

      db.prepare('UPDATE fines SET paid_amount_afn = ?, status = ?, paid_at = ?, notes = ? WHERE id = ?').run(
        newPaidAmount,
        nextStatus,
        todayStr,
        nextNotes.slice(0, 500),
        id
      );

      const updated = db.prepare(`${FINE_SELECT_SQL} WHERE f.id = ?`).get(id) as unknown as RawFineRow;
      recordAudit(
        req.user,
        isFullySettled ? 'تسویه کامل جریمه' : 'پرداخت قسطی جریمه',
        'fine',
        id,
        `${paymentLog} (وضعیت جدید: ${nextStatus})`
      );
      res.json({ fine: updated });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ثبت تسویه جریمه' });
    }
  }
);

finesRouter.delete(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['fines'], permission: 'delete' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه جریمه', 1);
      const fine = db.prepare(`${FINE_SELECT_SQL} WHERE f.id = ?`).get(id) as RawFineRow | undefined;
      if (!fine) {
        res.status(404).json({ error: 'رکورد جریمه یافت نشد.' });
        return;
      }
      if (fine.status === 'تسویه‌شده' || fine.paid_amount_afn > 0) {
        res.status(409).json({
          error: 'این جریمه دارای سابقه پرداخت مالی است و برای حفظ حسابداری کتابخانه قابل حذف نیست.',
        });
        return;
      }

      db.prepare('DELETE FROM fines WHERE id = ?').run(id);
      recordAudit(
        req.user,
        'حذف جریمه',
        'fine',
        id,
        `حذف رکورد جریمه ${fine.amount_afn} افغانی برای «${fine.member_name}»`
      );
      res.json({ success: true });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در حذف جریمه' });
    }
  }
);
