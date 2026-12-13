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

export const visitorsRouter = Router();

const VISITOR_TYPES = ['محصل', 'استاد', 'مهمان'] as const;
const PURPOSES = ['مطالعه سالن', 'تحقیق و مونوگراف', 'امانت و بازگشت', 'منابع دیجیتال', 'رزرو کتاب'] as const;

visitorsRouter.get('/', requireAuth, (req, res) => {
  const q = cleanString(req.query.q, 100);
  const date = cleanString(req.query.date, 20);
  const inside = cleanString(req.query.inside, 10);

  let sql = 'SELECT * FROM visitors WHERE 1=1';
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (full_name LIKE ? OR visitor_code LIKE ? OR faculty LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern);
  }
  if (date) {
    sql += ' AND visit_date = ?';
    params.push(date);
  }
  if (inside === 'true') {
    sql += " AND (check_out_time IS NULL OR check_out_time = '')";
  }

  sql += ' ORDER BY visit_date DESC, check_in_time DESC, id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ visitors: rows });
});

visitorsRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام مراجعه‌کننده', 120);
    const visitorCode = cleanString(req.body?.visitor_code, 40).toUpperCase();
    const visitorType = parseEnum(req.body?.visitor_type || 'محصل', VISITOR_TYPES, 'نوع مراجعه‌کننده');
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const purpose = parseEnum(req.body?.purpose || 'مطالعه سالن', PURPOSES, 'هدف مراجعه');
    const now = new Date();
    const visitDate = cleanString(req.body?.visit_date, 20) || now.toISOString().slice(0, 10);
    const checkInTime =
      cleanString(req.body?.check_in_time, 10) ||
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const checkOutTime = cleanString(req.body?.check_out_time, 10);
    const notes = cleanString(req.body?.notes, 400);

    const result = db
      .prepare(
        `INSERT INTO visitors (full_name, visitor_code, visitor_type, faculty, purpose, visit_date, check_in_time, check_out_time, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(fullName, visitorCode, visitorType, faculty, purpose, visitDate, checkInTime, checkOutTime, notes);

    const created = db.prepare('SELECT * FROM visitors WHERE id = ?').get(result.lastInsertRowid);
    recordAudit(req.user, 'ثبت مراجعه‌کننده', 'visitor', Number(result.lastInsertRowid), `ثبت ورود «${fullName}» (${purpose})`);
    res.status(201).json({ visitor: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت مراجعه‌کننده' });
  }
});

visitorsRouter.patch('/:id/checkout', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه مراجعه‌کننده', 1);
    const existing = db.prepare('SELECT id, full_name FROM visitors WHERE id = ?').get(id) as
      | { id: number; full_name: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'رکورد مراجعه‌کننده یافت نشد.' });
      return;
    }

    const now = new Date();
    const checkOutTime =
      cleanString(req.body?.check_out_time, 10) ||
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    db.prepare('UPDATE visitors SET check_out_time = ? WHERE id = ?').run(checkOutTime, id);
    const updated = db.prepare('SELECT * FROM visitors WHERE id = ?').get(id);
    recordAudit(req.user, 'ثبت خروج مراجعه‌کننده', 'visitor', id, `ثبت خروج «${existing.full_name}» در ساعت ${checkOutTime}`);
    res.json({ visitor: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت خروج' });
  }
});

visitorsRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه مراجعه‌کننده', 1);
    const existing = db.prepare('SELECT id FROM visitors WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'رکورد مراجعه‌کننده یافت نشد.' });
      return;
    }
    db.prepare('DELETE FROM visitors WHERE id = ?').run(id);
    recordAudit(req.user, 'حذف سابقه مراجعه', 'visitor', id, 'حذف سابقه مراجعه‌کننده');
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف مراجعه‌کننده' });
  }
});
