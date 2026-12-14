import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { recordAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  getLocalTimeHHMM,
  isValidIsoDate,
  isValidTimeHHMM,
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
    sql += ' AND (full_name LIKE ? OR visitor_code LIKE ? OR faculty LIKE ? OR purpose LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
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
  res.json({ visitors: rows, today: getLocalIsoDate() });
});

visitorsRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام مراجعه‌کننده', 120);
    const visitorCode = cleanString(req.body?.visitor_code, 40).toUpperCase();
    const visitorType = parseEnum(req.body?.visitor_type || 'محصل', VISITOR_TYPES, 'نوع مراجعه‌کننده');
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const purpose = parseEnum(req.body?.purpose || 'مطالعه سالن', PURPOSES, 'هدف مراجعه');
    const now = new Date();
    const rawVisitDate = cleanString(req.body?.visit_date, 20);
    if (rawVisitDate && !isValidIsoDate(rawVisitDate)) {
      throw new ValidationError('فرمت تاریخ مراجعه معتبر نیست.');
    }
    const visitDate = rawVisitDate || getLocalIsoDate(now);
    const rawCheckIn = cleanString(req.body?.check_in_time, 10);
    if (rawCheckIn && !isValidTimeHHMM(rawCheckIn)) {
      throw new ValidationError('فرمت ساعت ورود معتبر نیست.');
    }
    const checkInTime = rawCheckIn || getLocalTimeHHMM(now);
    const checkOutTime = cleanString(req.body?.check_out_time, 10);
    if (checkOutTime && !isValidTimeHHMM(checkOutTime)) {
      throw new ValidationError('فرمت ساعت خروج معتبر نیست.');
    }
    if (checkOutTime && checkOutTime < checkInTime) {
      throw new ValidationError('ساعت خروج نمی‌تواند زودتر از ساعت ورود باشد.');
    }
    const notes = cleanString(req.body?.notes, 400);

    const result = db
      .prepare(
        `INSERT INTO visitors (full_name, visitor_code, visitor_type, faculty, purpose, visit_date, check_in_time, check_out_time, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        fullName,
        visitorCode,
        visitorType,
        faculty,
        purpose,
        visitDate,
        checkInTime,
        checkOutTime,
        notes,
        getLocalDateTime(now)
      );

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

visitorsRouter.patch('/close-stale', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const today = getLocalIsoDate();
    const closeTime = cleanString(req.body?.check_out_time, 10) || '17:00';
    if (!isValidTimeHHMM(closeTime)) {
      throw new ValidationError('فرمت ساعت بستن حضور روزهای گذشته معتبر نیست.');
    }
    const info = db
      .prepare(
        `UPDATE visitors
         SET check_out_time = ?
         WHERE visit_date < ? AND (check_out_time IS NULL OR check_out_time = '')`
      )
      .run(closeTime, today);

    const closedCount = Number(info.changes ?? 0);
    if (closedCount > 0) {
      recordAudit(
        req.user,
        'بستن حضورهای باز قبلی',
        'visitor',
        'stale',
        `بستن خودکار ${closedCount} رکورد مراجعه‌کننده باز مانده از روزهای قبل`
      );
    }
    res.json({ closedCount });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در بستن مراجعات روزهای قبل' });
  }
});

visitorsRouter.patch('/:id/checkout', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه مراجعه‌کننده', 1);
    const existing = db
      .prepare('SELECT id, full_name, visit_date, check_in_time, check_out_time FROM visitors WHERE id = ?')
      .get(id) as
      | { id: number; full_name: string; visit_date: string; check_in_time: string; check_out_time: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'رکورد مراجعه‌کننده یافت نشد.' });
      return;
    }
    if (existing.check_out_time) {
      throw new ValidationError('خروج این مراجعه‌کننده قبلاً ثبت شده است.');
    }

    const rawCheckOut = cleanString(req.body?.check_out_time, 10);
    if (rawCheckOut && !isValidTimeHHMM(rawCheckOut)) {
      throw new ValidationError('فرمت ساعت خروج معتبر نیست.');
    }
    const checkOutTime = rawCheckOut || getLocalTimeHHMM();
    const todayIso = getLocalIsoDate();
    if (existing.visit_date === todayIso && checkOutTime < existing.check_in_time) {
      throw new ValidationError('ساعت خروج نمی‌تواند زودتر از ساعت ورود ثبت‌شده باشد.');
    }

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
