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

export const shiftsRouter = Router();

const SHIFT_TYPES = ['صبح', 'بعدازظهر', 'عصر/اضافی'] as const;
const SHIFT_STATUSES = ['برنامه‌ریزی‌شده', 'در حال اجرا', 'تکمیل‌شده', 'غایب'] as const;

shiftsRouter.get('/', requireAuth, (req, res) => {
  const date = cleanString(req.query.date, 20);
  const status = cleanString(req.query.status, 30);

  let sql = `
    SELECT s.*, e.full_name AS employee_name, e.employee_code, e.position AS employee_position
    FROM shifts s
    JOIN employees e ON e.id = s.employee_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (date) {
    sql += ' AND s.shift_date = ?';
    params.push(date);
  }
  if (status && status !== 'همه') {
    sql += ' AND s.status = ?';
    params.push(status);
  }

  sql += ' ORDER BY s.shift_date DESC, s.start_time ASC';
  const rows = db.prepare(sql).all(...params);
  res.json({ shifts: rows });
});

shiftsRouter.post('/', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = parsePositiveInt(req.body?.employee_id, 'کارمند', 1);
    const employee = db.prepare('SELECT id, full_name FROM employees WHERE id = ? AND is_active = 1').get(employeeId) as
      | { id: number; full_name: string }
      | undefined;
    if (!employee) {
      throw new ValidationError('کارمند انتخاب‌شده یافت نشد یا غیرفعال است.');
    }

    const shiftDate = requireNonEmptyString(req.body?.shift_date, 'تاریخ شیفت', 20);
    const shiftType = parseEnum(req.body?.shift_type, SHIFT_TYPES, 'نوع شیفت');
    const startTime = requireNonEmptyString(req.body?.start_time, 'ساعت شروع', 10);
    const endTime = requireNonEmptyString(req.body?.end_time, 'ساعت پایان', 10);
    const hallName = cleanString(req.body?.hall_name, 100) || 'سالن مطالعه عمومی';
    const status = parseEnum(req.body?.status || 'برنامه‌ریزی‌شده', SHIFT_STATUSES, 'وضعیت شیفت');
    const notes = cleanString(req.body?.notes, 400);

    const result = db
      .prepare(
        `INSERT INTO shifts (employee_id, shift_date, shift_type, start_time, end_time, hall_name, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(employeeId, shiftDate, shiftType, startTime, endTime, hallName, status, notes);

    const created = db
      .prepare(
        `SELECT s.*, e.full_name AS employee_name, e.employee_code, e.position AS employee_position
         FROM shifts s JOIN employees e ON e.id = s.employee_id WHERE s.id = ?`
      )
      .get(result.lastInsertRowid);

    recordAudit(req.user, 'ثبت شیفت کاری', 'shift', Number(result.lastInsertRowid), `ثبت شیفت ${shiftType} برای ${employee.full_name}`);
    res.status(201).json({ shift: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت شیفت کاری' });
  }
});

shiftsRouter.patch('/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه شیفت', 1);
    const status = parseEnum(req.body?.status, SHIFT_STATUSES, 'وضعیت شیفت');
    const notes = req.body?.notes !== undefined ? cleanString(req.body.notes, 400) : undefined;

    const existing = db.prepare('SELECT id FROM shifts WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'شیفت مورد نظر یافت نشد.' });
      return;
    }

    if (notes !== undefined) {
      db.prepare('UPDATE shifts SET status = ?, notes = ? WHERE id = ?').run(status, notes, id);
    } else {
      db.prepare('UPDATE shifts SET status = ? WHERE id = ?').run(status, id);
    }

    const updated = db
      .prepare(
        `SELECT s.*, e.full_name AS employee_name, e.employee_code, e.position AS employee_position
         FROM shifts s JOIN employees e ON e.id = s.employee_id WHERE s.id = ?`
      )
      .get(id);

    recordAudit(req.user, 'تغییر وضعیت شیفت', 'shift', id, `تغییر وضعیت شیفت به «${status}»`);
    res.json({ shift: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در به‌روزرسانی وضعیت شیفت' });
  }
});

shiftsRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه شیفت', 1);
    const existing = db.prepare('SELECT id FROM shifts WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'شیفت مورد نظر یافت نشد.' });
      return;
    }
    db.prepare('DELETE FROM shifts WHERE id = ?').run(id);
    recordAudit(req.user, 'حذف شیفت', 'shift', id, 'حذف شیفت برنامه‌ریزی‌شده');
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف شیفت' });
  }
});
