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
  parseEnum,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const membersRouter = Router();

const MEMBER_TYPES = ['محصل', 'استاد', 'کارمند علمی'] as const;
const MEMBER_STATUSES = ['فعال', 'تعلیق', 'منقضی'] as const;

function getMemberDefaults(memberType: (typeof MEMBER_TYPES)[number]): { validityDays: number; maxLoans: number } {
  const rows = db
    .prepare(
      `SELECT key, value FROM library_settings
       WHERE key IN ('default_member_validity_days', 'default_max_loans_student', 'default_max_loans_professor', 'default_max_loans_staff')`
    )
    .all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const validityRaw = Number(map.get('default_member_validity_days') || 365);
  const validityDays = Number.isFinite(validityRaw) && validityRaw >= 30 ? validityRaw : 365;

  const key =
    memberType === 'استاد'
      ? 'default_max_loans_professor'
      : memberType === 'کارمند علمی'
        ? 'default_max_loans_staff'
        : 'default_max_loans_student';
  const fallbackLoans = memberType === 'استاد' ? 6 : memberType === 'کارمند علمی' ? 4 : 3;
  const maxLoansRaw = Number(map.get(key) || fallbackLoans);
  const maxLoans = Number.isFinite(maxLoansRaw) && maxLoansRaw >= 1 ? maxLoansRaw : fallbackLoans;

  return { validityDays, maxLoans };
}

function syncExpiredMembers(): void {
  const todayStr = getLocalIsoDate();
  db.prepare(
    `UPDATE members
     SET status = 'منقضی'
     WHERE status = 'فعال'
       AND expiry_date != ''
       AND expiry_date < ?`
  ).run(todayStr);
}

const MEMBER_SELECT_SQL = `
  SELECT m.*,
         (SELECT COUNT(*) FROM loans l WHERE l.member_id = m.id AND l.status IN ('امانت', 'تمدید شده', 'تاخیردار')) AS active_loans_count,
         (SELECT COUNT(*) FROM loans l WHERE l.member_id = m.id AND l.status = 'تاخیردار') AS overdue_loans_count,
         COALESCE((SELECT SUM(MAX(0, f.amount_afn - f.paid_amount_afn)) FROM fines f WHERE f.member_id = m.id AND f.status = 'پرداخت‌نشده'), 0) AS unpaid_fines_afn
  FROM members m
`;

membersRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['members', 'loans', 'fines', 'reservations', 'reports'] }),
  (req, res) => {
  syncExpiredMembers();

  const q = cleanString(req.query.q, 100);
  const status = cleanString(req.query.status, 30);
  const faculty = cleanString(req.query.faculty, 80);
  const memberType = cleanString(req.query.member_type, 40);

  let sql = `${MEMBER_SELECT_SQL} WHERE 1=1`;
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (m.full_name LIKE ? OR m.member_code LIKE ? OR m.faculty LIKE ? OR m.phone LIKE ? OR m.email LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (status && status !== 'همه') {
    sql += ' AND m.status = ?';
    params.push(status);
  }
  if (faculty && faculty !== 'همه') {
    sql += ' AND m.faculty = ?';
    params.push(faculty);
  }
  if (memberType && memberType !== 'همه') {
    sql += ' AND m.member_type = ?';
    params.push(memberType);
  }

  sql += ' ORDER BY m.id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ members: rows });
});

membersRouter.get(
  '/:id/profile',
  requireAuth,
  requireAccess({ anyModule: ['members', 'loans', 'fines'] }),
  (req, res) => {
  try {
    syncExpiredMembers();
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);

    const member = db.prepare(`${MEMBER_SELECT_SQL} WHERE m.id = ?`).get(id) as
      | { id: number; member_code: string }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    const loans = db
      .prepare(
        `SELECT l.*, b.title AS book_title, b.barcode AS book_barcode, b.shelf_location,
                e.full_name AS issued_by_name
         FROM loans l
         JOIN books b ON b.id = l.book_id
         LEFT JOIN employees e ON e.id = l.issued_by
         WHERE l.member_id = ?
         ORDER BY l.id DESC`
      )
      .all(id);

    const reservations = db
      .prepare(
        `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.author AS book_author,
                b.available_copies, b.shelf_location
         FROM reservations r
         JOIN books b ON b.id = r.book_id
         WHERE r.member_id = ? OR UPPER(r.requester_code) = ?
         ORDER BY r.id DESC`
      )
      .all(id, member.member_code.toUpperCase());

    const fines = db
      .prepare(
        `SELECT f.*,
                COALESCE(b.title, 'خسارت / جریمه متفرقه کتابخانه') AS book_title,
                COALESCE(b.barcode, '') AS book_barcode,
                MAX(0, f.amount_afn - f.paid_amount_afn) AS remaining_afn,
                m.full_name AS member_name, m.member_code, m.faculty, m.phone AS member_phone
         FROM fines f
         JOIN members m ON m.id = f.member_id
         LEFT JOIN loans l ON l.id = f.loan_id
         LEFT JOIN books b ON b.id = l.book_id
         WHERE f.member_id = ?
         ORDER BY f.id DESC`
      )
      .all(id);

    res.json({ member, loans, reservations, fines });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در دریافت پروفایل و سوابق عضو' });
  }
});

membersRouter.post(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['members'], permission: 'create' }),
  (req: AuthenticatedRequest, res) => {
  try {
    const memberCode = requireNonEmptyString(req.body?.member_code, 'شماره عضویت', 40).toUpperCase();
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام کامل عضو', 120);
    const memberType = parseEnum(req.body?.member_type || 'محصل', MEMBER_TYPES, 'نوع عضویت');
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const semesterOrRank = cleanString(req.body?.semester_or_rank, 80);
    const phone = cleanString(req.body?.phone, 30);
    const email = cleanString(req.body?.email, 120);
    const defaults = getMemberDefaults(memberType);
    const maxLoans = parsePositiveInt(req.body?.max_loans ?? defaults.maxLoans, 'سقف مجاز امانت', 1, 20);
    const rawJoined = cleanString(req.body?.joined_date, 20);
    if (rawJoined && !isValidIsoDate(rawJoined)) {
      throw new ValidationError('فرمت تاریخ ثبت عضویت معتبر نیست.');
    }
    const rawExpiry = cleanString(req.body?.expiry_date, 20);
    if (rawExpiry && !isValidIsoDate(rawExpiry)) {
      throw new ValidationError('فرمت تاریخ انقضای عضویت معتبر نیست.');
    }
    const joinedDate = rawJoined || getLocalIsoDate();
    const expiryDate = rawExpiry || addLocalDaysIso(defaults.validityDays);

    const dup = db.prepare('SELECT id FROM members WHERE UPPER(member_code) = ?').get(memberCode);
    if (dup) {
      throw new ValidationError('این شماره عضویت قبلاً ثبت شده است.');
    }

    const result = db
      .prepare(
        `INSERT INTO members (member_code, full_name, member_type, faculty, semester_or_rank, phone, email, max_loans, status, joined_date, expiry_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'فعال', ?, ?, ?)`
      )
      .run(
        memberCode,
        fullName,
        memberType,
        faculty,
        semesterOrRank,
        phone,
        email,
        maxLoans,
        joinedDate,
        expiryDate,
        getLocalDateTime()
      );

    const created = db.prepare(`${MEMBER_SELECT_SQL} WHERE m.id = ?`).get(result.lastInsertRowid);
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

membersRouter.put(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['members'], permission: 'edit' }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const existing = db.prepare('SELECT * FROM members WHERE id = ?').get(id) as
      | { id: number; member_code: string; status: string; expiry_date: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    const memberCode = requireNonEmptyString(req.body?.member_code, 'شماره عضویت', 40).toUpperCase();
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام کامل عضو', 120);
    const memberType = parseEnum(req.body?.member_type || 'محصل', MEMBER_TYPES, 'نوع عضویت');
    const faculty = requireNonEmptyString(req.body?.faculty, 'پوهنځی', 100);
    const semesterOrRank = cleanString(req.body?.semester_or_rank, 80);
    const phone = cleanString(req.body?.phone, 30);
    const email = cleanString(req.body?.email, 120);
    const maxLoans = parsePositiveInt(req.body?.max_loans ?? 3, 'سقف مجاز امانت', 1, 20);
    const rawExpiry = cleanString(req.body?.expiry_date, 20);
    if (rawExpiry && !isValidIsoDate(rawExpiry)) {
      throw new ValidationError('فرمت تاریخ انقضای عضویت معتبر نیست.');
    }
    const expiryDate = rawExpiry || existing.expiry_date;
    const status = parseEnum(req.body?.status || existing.status, MEMBER_STATUSES, 'وضعیت عضویت');
    if (status === 'فعال' && expiryDate && expiryDate < getLocalIsoDate()) {
      throw new ValidationError('برای وضعیت «فعال»، تاریخ انقضای عضویت نمی‌تواند در گذشته باشد.');
    }

    const dup = db
      .prepare('SELECT id FROM members WHERE UPPER(member_code) = ? AND id != ?')
      .get(memberCode, id);
    if (dup) {
      throw new ValidationError('این شماره عضویت متعلق به عضو دیگری است.');
    }

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE members
         SET member_code = ?, full_name = ?, member_type = ?, faculty = ?,
             semester_or_rank = ?, phone = ?, email = ?, max_loans = ?, status = ?, expiry_date = ?
         WHERE id = ?`
      ).run(memberCode, fullName, memberType, faculty, semesterOrRank, phone, email, maxLoans, status, expiryDate, id);

      if (existing.member_code.toUpperCase() !== memberCode) {
        db.prepare(
          `UPDATE reservations
           SET requester_code = ?, member_id = ?
           WHERE member_id = ? OR UPPER(requester_code) = ?`
        ).run(memberCode, id, id, existing.member_code.toUpperCase());
      }

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const updated = db.prepare(`${MEMBER_SELECT_SQL} WHERE m.id = ?`).get(id);
    recordAudit(req.user, 'ویرایش پرونده عضو', 'member', id, `به‌روزرسانی مشخصات «${fullName}» (${memberCode})`);
    res.json({ member: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ویرایش مشخصات عضو' });
  }
});

membersRouter.post(
  '/:id/renew',
  requireAuth,
  requireAccess({ anyModule: ['members'], anyPermission: ['create', 'edit'] }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const defaultDays = getMemberDefaults('محصل').validityDays;
    const rawDays = req.body?.days;
    const days =
      rawDays === undefined || rawDays === null || String(rawDays).trim() === ''
        ? defaultDays
        : parsePositiveInt(rawDays, 'مدت تمدید (روز)', 30, 1825);
    const existing = db.prepare('SELECT id, full_name, expiry_date, status FROM members WHERE id = ?').get(id) as
      | { id: number; full_name: string; expiry_date: string; status: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    const todayIso = getLocalIsoDate();
    const currentExpiryIso =
      existing.expiry_date && isValidIsoDate(existing.expiry_date.slice(0, 10))
        ? existing.expiry_date.slice(0, 10)
        : todayIso;
    const baseIso = currentExpiryIso > todayIso ? currentExpiryIso : todayIso;
    const nextExpiry = addLocalDaysToIso(baseIso, days);
    const nextStatus = existing.status === 'تعلیق' ? 'تعلیق' : 'فعال';

    db.prepare('UPDATE members SET expiry_date = ?, status = ? WHERE id = ?').run(nextExpiry, nextStatus, id);

    const updated = db.prepare(`${MEMBER_SELECT_SQL} WHERE m.id = ?`).get(id);
    recordAudit(
      req.user,
      'تمدید اعتبار عضویت',
      'member',
      id,
      `تمدید عضویت «${existing.full_name}» به مدت ${days} روز تا ${nextExpiry}`
    );
    res.json({ member: updated, expiry_date: nextExpiry });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در تمدید اعتبار عضویت' });
  }
});

membersRouter.patch(
  '/:id/status',
  requireAuth,
  requireAccess({ anyModule: ['members'], permission: 'edit' }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const status = parseEnum(req.body?.status, MEMBER_STATUSES, 'وضعیت عضویت');
    const existing = db.prepare('SELECT id, full_name, expiry_date FROM members WHERE id = ?').get(id) as
      | { id: number; full_name: string; expiry_date: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    if (status === 'فعال' && existing.expiry_date && existing.expiry_date < getLocalIsoDate()) {
      throw new ValidationError(
        'اعتبار کارت عضویت این فرد منقضی شده است. برای فعال‌سازی مجدد، ابتدا از دکمه «تمدید اعتبار» استفاده کنید.'
      );
    }

    db.prepare('UPDATE members SET status = ? WHERE id = ?').run(status, id);
    const updated = db.prepare(`${MEMBER_SELECT_SQL} WHERE m.id = ?`).get(id);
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

membersRouter.delete(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['members'], permission: 'delete' }),
  (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه عضو', 1);
    const existing = db.prepare('SELECT id, member_code FROM members WHERE id = ?').get(id) as
      | { id: number; member_code: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'عضو مورد نظر یافت نشد.' });
      return;
    }

    const loansCnt = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM loans WHERE member_id = ?').get(id) as { cnt: number }).cnt
    );
    if (loansCnt > 0) {
      res.status(409).json({ error: 'این عضو دارای سوابق امانت کتاب است و قابل حذف نیست.' });
      return;
    }

    const unpaidFinesCnt = Number(
      (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM fines WHERE member_id = ? AND status = 'پرداخت‌نشده'")
          .get(id) as { cnt: number }
      ).cnt
    );
    if (unpaidFinesCnt > 0) {
      res.status(409).json({
        error: 'این عضو دارای جریمه پرداخت‌نشده است؛ ابتدا جریمه را تسویه یا بخشش کنید.',
      });
      return;
    }

    const activeResCnt = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM reservations
             WHERE (member_id = ? OR UPPER(requester_code) = ?)
               AND status IN ('در صف انتظار', 'آماده تحویل')`
          )
          .get(id, existing.member_code.toUpperCase()) as { cnt: number }
      ).cnt
    );
    if (activeResCnt > 0) {
      res.status(409).json({
        error: 'این عضو دارای رزرو فعال کتاب است؛ ابتدا رزروهای فعال او را لغو یا تعیین تکلیف کنید.',
      });
      return;
    }

    try {
      db.prepare('DELETE FROM members WHERE id = ?').run(id);
    } catch {
      res.status(409).json({ error: 'این عضو دارای سوابق وابسته است و قابل حذف نیست.' });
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
