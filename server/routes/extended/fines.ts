import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAuth, type AuthenticatedRequest } from '../../security/auth.ts';
import { parseEnum, parsePositiveInt, ValidationError } from '../../utils/validation.ts';

export const finesRouter = Router();

const SETTLE_STATUSES = ['تسویه‌شده', 'بخشوده‌شده'] as const;

finesRouter.get('/', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT f.*, m.full_name AS member_name, m.member_code, m.faculty, b.title AS book_title
       FROM fines f
       JOIN members m ON m.id = f.member_id
       JOIN loans l ON l.id = f.loan_id
       JOIN books b ON b.id = l.book_id
       ORDER BY CASE f.status WHEN 'پرداخت‌نشده' THEN 1 ELSE 2 END ASC, f.id DESC`
    )
    .all();
  res.json({ fines: rows });
});

finesRouter.patch('/:id/settle', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه جریمه', 1);
    const status = parseEnum(req.body?.status, SETTLE_STATUSES, 'وضعیت تسویه');

    if (status === 'بخشوده‌شده' && req.user?.role !== 'manager') {
      res.status(403).json({ error: 'بخشش جریمه فقط با مجوز مدیر کتابخانه امکان‌پذیر است.' });
      return;
    }

    const fine = db.prepare('SELECT * FROM fines WHERE id = ?').get(id) as
      | { id: number; amount_afn: number; status: string }
      | undefined;

    if (!fine) {
      res.status(404).json({ error: 'رکورد جریمه یافت نشد.' });
      return;
    }

    const paidAmount = status === 'تسویه‌شده' ? fine.amount_afn : 0;
    const paidAt = new Date().toISOString().slice(0, 10);

    db.prepare('UPDATE fines SET status = ?, paid_amount_afn = ?, paid_at = ? WHERE id = ?').run(
      status,
      paidAmount,
      paidAt,
      id
    );

    recordAudit(req.user, 'تسویه جریمه', 'fine', id, `ثبت وضعیت «${status}» برای جریمه ${fine.amount_afn} افغانی`);
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت تسویه جریمه' });
  }
});
