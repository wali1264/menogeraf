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

export const membersRouter = Router();

const MEMBER_TYPES = ['محصل', 'استاد', 'کارمند علمی'] as const;
const MEMBER_STATUSES = ['فعال', 'تعلیق', 'منقضی'] as const;

membersRouter.get('/', requireAuth, (req, res) => {
  const q = cleanString(req.query.q, 100);
  const status = cleanString(req.query.status, 30);

  let sql = `
    SELECT m.*,
           (SELECT COUNT(*) FROM loans l WHERE l.member_id = m.id AND l.status IN ('امانت', 'تمدید شده', 'تاخیردار')) AS active_loans_count
    FROM members m
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (m.full_name LIKE ? OR m.member_code LIKE ? OR m.faculty LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern);
  }
  if (status && status !== 'همه') {
    sql += ' AND m.status = ?';
    params.push(status);
  }

  sql += ' ORDER BY m.id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ members: rows });
});

membersRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const memberCode = requireNonEmptyString(req.body?.member_code, 'شماره عضویت', 40).toUpperCase();
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام کامل عضو', 120);
    const memberType = parseEnum(req.body?.member_type || 'محصل', MEMBER_TYPES, 'نوع عضویت');
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const semesterOrRank = cleanString(req.body?.semester_or_rank, 80);
    const phone = cleanString(req.body?.phone, 30);
    const email = cleanString(req.body?.email, 120);
    const maxLoans = parsePositiveInt(req.body?.max_loans ?? 3, 'سقف مجاز امانت', 1, 20);
    const joinedDate = cleanString(req.body?.joined_date, 20) || new Date().toISOString().slice(0, 10);
    const expiryDate =
      cleanString(req.body?.expiry_date, 20) ||
      new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);

    const dup = db.prepare('SELECT id FROM members WHERE member_code = ?').get(memberCode);
    if (dup) {
      throw new ValidationError('این شماره عضویت قبلاً ثبت شده است.');
    }

    const result = db
      .prepare(
        `INSERT INTO members (member_code, full_name, member_type, faculty, semester_or_rank, phone, email, max_loans, status, joined_date, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'فعال', ?, ?)`
      )
      .run(memberCode, fullName, memberType, faculty, semesterOrRank, phone, email, maxLoans, joinedDate, expiryDate);

    const created = db.prepare('SELECT *, 0 AS active_loans_count FROM members WHERE id = ?').get(result.lastInsertRowid);
    recordAudit(req.user, 'ثبت عضو جدید', 'member', Number(result.lastInsertRowid), `ثبت عضویت «${fullName}» (${memberCode})`);
    res.status(201).json({ member: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت عضو جدید' });
  }
});

membersRouter.patch('/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const status = parseEnum(req.body?.status, MEMBER_STATUSES, 'وضعیت عضویت');
    const existing = db.prepare('SELECT id, full_name FROM members WHERE id = ?').get(id) as
      | { id: number; full_name: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    db.prepare('UPDATE members SET status = ? WHERE id = ?').run(status, id);
    const updated = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
    recordAudit(req.user, 'تغییر وضعیت عضو', 'member', id, `تغییر وضعیت عضویت «${existing.full_name}» به «${status}»`);
    res.json({ member: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در تغییر وضعیت عضو' });
  }
});

membersRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const existing = db.prepare('SELECT id FROM members WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }
    try {
      db.prepare('DELETE FROM members WHERE id = ?').run(id);
    } catch {
      res.status(409).json({ error: 'این عضو دارای سوابق امانت کتاب است و قابل حذف نیست.' });
      return;
    }
    recordAudit(req.user, 'حذف عضو', 'member', id, 'حذف پرونده عضویت');
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف عضو' });
  }
});
