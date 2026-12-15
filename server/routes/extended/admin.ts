import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import express, { Router } from 'express';
import { BACKUPS_DIR, db } from '../../db/connection.ts';
import { initializeSchema } from '../../db/schema.ts';
import { DEFAULT_LIBRARY_SETTINGS, seedInitialData } from '../../db/seed.ts';
import {
  recordAudit,
  requireAccess,
  requireAuth,
  type AuthenticatedRequest,
  type SessionUser,
} from '../../security/auth.ts';
import {
  ALL_MODULES,
  FULL_PERMISSIONS,
  sanitizeModuleList,
  sanitizePermissions,
} from '../../security/permissions.ts';
import {
  cleanString,
  getLocalDateTime,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const adminRouter = Router();

const RESTORE_TABLES = [
  'roles',
  'faculties',
  'employees',
  'books',
  'shifts',
  'visitors',
  'reservations',
  'auth_recovery',
  'members',
  'loans',
  'fines',
  'audit_logs',
  'library_settings',
] as const;

const REQUIRED_CORE_TABLES = ['employees', 'books', 'shifts', 'visitors', 'reservations'] as const;

function parseJsonStringArray(raw: string | undefined, fallback: string[]): string[] {
  if (!raw) return [...fallback];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...fallback];
    const items = parsed
      .map((item) => (typeof item === 'string' ? cleanString(item, 80) : ''))
      .filter(Boolean);
    return items.length > 0 ? items : [...fallback];
  } catch {
    return [...fallback];
  }
}

function sanitizeCustomStringList(raw: unknown, label: string, minItems = 1): string[] {
  if (!Array.isArray(raw)) {
    throw new ValidationError(`لیست «${label}» معتبر نیست.`);
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    const val = cleanString(entry, 80);
    if (!val) continue;
    if (!seen.has(val)) {
      seen.add(val);
      cleaned.push(val);
    }
  }
  if (cleaned.length < minItems) {
    throw new ValidationError(`لیست «${label}» باید حداقل شامل ${minItems} مورد معتبر باشد.`);
  }
  return cleaned;
}

function getBootstrapPayload() {
  const faculties = db
    .prepare('SELECT id, name, is_active, sort_order FROM faculties ORDER BY sort_order ASC, id ASC')
    .all() as Array<{ id: number; name: string; is_active: number; sort_order: number }>;

  const rawRoles = db
    .prepare('SELECT slug, label, is_admin, is_system, default_modules, default_permissions, sort_order FROM roles ORDER BY sort_order ASC, rowid ASC')
    .all() as Array<{
    slug: string;
    label: string;
    is_admin: number;
    is_system: number;
    default_modules: string;
    default_permissions: string;
    sort_order: number;
  }>;

  const roles = rawRoles.map((r) => ({
    slug: r.slug,
    label: r.label,
    is_admin: r.is_admin === 1,
    is_system: r.is_system === 1,
    sort_order: r.sort_order,
    default_modules: r.is_admin === 1 ? [...ALL_MODULES] : sanitizeModuleList(r.default_modules, ['dashboard']),
    default_permissions:
      r.is_admin === 1 ? { ...FULL_PERMISSIONS } : sanitizePermissions(r.default_permissions),
  }));

  const settingRows = db.prepare('SELECT key, value FROM library_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settingsMap = new Map(settingRows.map((r) => [r.key, r.value]));

  const settings: Record<string, string> = {
    library_name: settingsMap.get('library_name') || DEFAULT_LIBRARY_SETTINGS.library_name,
    daily_fine_afn: settingsMap.get('daily_fine_afn') ?? DEFAULT_LIBRARY_SETTINGS.daily_fine_afn,
    max_loan_days: settingsMap.get('max_loan_days') ?? DEFAULT_LIBRARY_SETTINGS.max_loan_days,
    reservation_hold_hours:
      settingsMap.get('reservation_hold_hours') ?? DEFAULT_LIBRARY_SETTINGS.reservation_hold_hours,
    default_renew_days: settingsMap.get('default_renew_days') ?? DEFAULT_LIBRARY_SETTINGS.default_renew_days,
    default_member_validity_days:
      settingsMap.get('default_member_validity_days') ?? DEFAULT_LIBRARY_SETTINGS.default_member_validity_days,
    default_max_loans_student:
      settingsMap.get('default_max_loans_student') ?? DEFAULT_LIBRARY_SETTINGS.default_max_loans_student,
    default_max_loans_professor:
      settingsMap.get('default_max_loans_professor') ?? DEFAULT_LIBRARY_SETTINGS.default_max_loans_professor,
    default_max_loans_staff:
      settingsMap.get('default_max_loans_staff') ?? DEFAULT_LIBRARY_SETTINGS.default_max_loans_staff,
    library_phone: settingsMap.get('library_phone') ?? '',
    library_address: settingsMap.get('library_address') ?? '',
    print_footer_note: settingsMap.get('print_footer_note') ?? DEFAULT_LIBRARY_SETTINGS.print_footer_note,
  };

  const lists = {
    book_languages: parseJsonStringArray(
      settingsMap.get('book_languages_json'),
      JSON.parse(DEFAULT_LIBRARY_SETTINGS.book_languages_json)
    ),
    shift_halls: parseJsonStringArray(
      settingsMap.get('shift_halls_json'),
      JSON.parse(DEFAULT_LIBRARY_SETTINGS.shift_halls_json)
    ),
    fine_reasons: parseJsonStringArray(
      settingsMap.get('fine_reasons_json'),
      JSON.parse(DEFAULT_LIBRARY_SETTINGS.fine_reasons_json)
    ),
    visitor_purposes: parseJsonStringArray(
      settingsMap.get('visitor_purposes_json'),
      JSON.parse(DEFAULT_LIBRARY_SETTINGS.visitor_purposes_json)
    ),
  };

  return { faculties, roles, settings, lists };
}

function ensureBackupsDir(): void {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

function resolveSafeBackupPath(rawFilename: unknown): { filename: string; fullPath: string } {
  const filename = path.basename(cleanString(rawFilename, 140));
  if (!filename || !filename.endsWith('.db') || filename.includes('..')) {
    throw new ValidationError('نام یا فرمت فایل پشتیبان معتبر نیست.');
  }
  const fullPath = path.resolve(BACKUPS_DIR, filename);
  if (!fullPath.startsWith(BACKUPS_DIR + path.sep)) {
    throw new ValidationError('مسیر فایل پشتیبان نامعتبر است.');
  }
  return { filename, fullPath };
}

function validateSqliteBackupFile(candidatePath: string): void {
  const fd = fs.openSync(candidatePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    if (bytesRead < 16 || header.subarray(0, 15).toString('utf8') !== 'SQLite format 3') {
      throw new ValidationError('فایل انتخاب‌شده یک دیتابیس معتبر SQLite (.db) نیست.');
    }
  } finally {
    fs.closeSync(fd);
  }

  let probe: DatabaseSync | null = null;
  try {
    probe = new DatabaseSync(candidatePath, { readOnly: true });
    const integrity = probe.prepare('PRAGMA integrity_check;').get() as { integrity_check?: string } | undefined;
    if (integrity?.integrity_check !== 'ok') {
      throw new ValidationError('بررسی سلامت فایل پشتیبان ناموفق بود؛ ممکن است فایل آسیب دیده باشد.');
    }

    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as unknown as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));

    for (const required of REQUIRED_CORE_TABLES) {
      if (!tableSet.has(required)) {
        throw new ValidationError('این فایل پشتیبان متعلق به سامانه کتابخانه غرجستان نیست (جداول اصلی ناقص است).');
      }
    }

    const activeManagers = tableSet.has('roles')
      ? (probe
          .prepare(
            `SELECT COUNT(*) AS cnt FROM employees e
             LEFT JOIN roles r ON r.slug = e.role
             WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
               AND e.is_active = 1`
          )
          .get() as { cnt: number })
      : (probe
          .prepare("SELECT COUNT(*) AS cnt FROM employees WHERE role = 'manager' AND is_active = 1")
          .get() as { cnt: number });

    if (Number(activeManagers?.cnt ?? 0) < 1) {
      throw new ValidationError('فایل پشتیبان فاقد حساب مدیر فعال است و برای جلوگیری از قفل شدن سیستم بازیابی نمی‌شود.');
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('امکان خواندن فایل پشتیبان SQLite وجود ندارد.');
  } finally {
    if (probe) {
      try {
        probe.close();
      } catch {
        // Ignore close error
      }
    }
  }
}

async function restoreDatabaseFromFile(
  sourcePath: string,
  sourceLabel: string,
  actor: SessionUser | undefined
): Promise<{ safetyBackup: string; restoredCounts: { books: number; members: number; loans: number } }> {
  validateSqliteBackupFile(sourcePath);

  ensureBackupsDir();
  const stamp = getLocalDateTime().replace(/[: ]/g, '-');
  let safetyFilename = `pre_restore_${stamp}.db`;
  if (fs.existsSync(path.resolve(BACKUPS_DIR, safetyFilename))) {
    safetyFilename = `pre_restore_${stamp}-${Date.now() % 1000}.db`;
  }
  const safetyPath = path.resolve(BACKUPS_DIR, safetyFilename);
  await backup(db, safetyPath);

  let attached = false;
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.prepare('ATTACH DATABASE ? AS restore_src').run(sourcePath);
    attached = true;

    const srcTables = db
      .prepare("SELECT name FROM restore_src.sqlite_master WHERE type = 'table'")
      .all() as unknown as Array<{ name: string }>;
    const srcTableSet = new Set(srcTables.map((t) => t.name));

    db.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      for (const table of RESTORE_TABLES) {
        db.exec(`DELETE FROM main."${table}";`);
        if (!srcTableSet.has(table)) continue;

        const mainCols = (
          db.prepare(`PRAGMA main.table_info("${table}")`).all() as unknown as Array<{ name: string }>
        ).map((c) => c.name);
        const srcColSet = new Set(
          (
            db.prepare(`PRAGMA restore_src.table_info("${table}")`).all() as unknown as Array<{ name: string }>
          ).map((c) => c.name)
        );
        const sharedCols = mainCols.filter((c) => srcColSet.has(c));
        if (sharedCols.length === 0) continue;

        const colList = sharedCols.map((c) => `"${c}"`).join(', ');
        db.exec(`INSERT INTO main."${table}" (${colList}) SELECT ${colList} FROM restore_src."${table}";`);
      }

      if (srcTableSet.has('sqlite_sequence')) {
        db.exec('DELETE FROM main.sqlite_sequence;');
        db.exec('INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM restore_src.sqlite_sequence;');
      }

      db.exec('COMMIT;');
    } catch (txErr) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback failure
      }
      throw txErr;
    }
  } finally {
    if (attached) {
      try {
        db.exec('DETACH DATABASE restore_src;');
      } catch {
        // Ignore detach failure
      }
    }
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Ensure restored older backups receive latest schema migrations & seeded defaults
  initializeSchema();
  seedInitialData();

  const booksCnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM books').get() as { cnt: number }).cnt);
  const membersCnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM members').get() as { cnt: number }).cnt);
  const loansCnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM loans').get() as { cnt: number }).cnt);

  recordAudit(
    actor,
    'بازیابی نسخه پشتیبان',
    'backup',
    sourceLabel,
    `بازیابی کامل دیتابیس از «${sourceLabel}» (بکاپ ایمنی قبلی: ${safetyFilename})`
  );

  return {
    safetyBackup: safetyFilename,
    restoredCounts: { books: booksCnt, members: membersCnt, loans: loansCnt },
  };
}

const requireSettingsManage = requireAccess({
  anyModule: ['settings'],
  permission: 'manage_settings',
  errorMessage: 'تغییر تنظیمات، نقش‌ها و مدیریت بکاپ نیازمند مجوز تنظیمات سیستم است.',
});

adminRouter.get('/bootstrap-config', requireAuth, (_req, res) => {
  res.json(getBootstrapPayload());
});

adminRouter.get('/audit', requireAuth, requireSettingsManage, (req, res) => {
  const q = cleanString(req.query.q, 100);
  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params: unknown[] = [];

  if (q) {
    sql += ' AND (actor_name LIKE ? OR action LIKE ? OR details LIKE ? OR entity_type LIKE ?)';
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }

  sql += ' ORDER BY id DESC LIMIT 150';
  const logs = db.prepare(sql).all(...params);
  res.json({ logs });
});

adminRouter.get('/settings', requireAuth, (_req, res) => {
  const { settings, lists } = getBootstrapPayload();
  res.json({ settings, lists });
});

adminRouter.put('/settings', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const updates = req.body?.settings;
    const listUpdates = req.body?.lists;
    if (!updates || typeof updates !== 'object') {
      throw new ValidationError('ساختار تنظیمات معتبر نیست.');
    }

    const toStore: Array<[string, string]> = [];

    if (updates.library_name !== undefined) {
      toStore.push(['library_name', requireNonEmptyString(updates.library_name, 'نام رسمی کتابخانه', 180)]);
    }
    if (updates.daily_fine_afn !== undefined) {
      toStore.push([
        'daily_fine_afn',
        String(parsePositiveInt(updates.daily_fine_afn, 'جریمه تاخیر روزانه (افغانی)', 0, 50000)),
      ]);
    }
    if (updates.max_loan_days !== undefined) {
      toStore.push([
        'max_loan_days',
        String(parsePositiveInt(updates.max_loan_days, 'سقف استاندارد مدت امانت (روز)', 1, 180)),
      ]);
    }
    if (updates.reservation_hold_hours !== undefined) {
      toStore.push([
        'reservation_hold_hours',
        String(parsePositiveInt(updates.reservation_hold_hours, 'مهلت نگهداری کتاب رزروشده (ساعت)', 1, 720)),
      ]);
    }
    if (updates.default_renew_days !== undefined) {
      toStore.push([
        'default_renew_days',
        String(parsePositiveInt(updates.default_renew_days, 'تعداد روز تمدید پیش‌فرض امانت', 1, 60)),
      ]);
    }
    if (updates.default_member_validity_days !== undefined) {
      toStore.push([
        'default_member_validity_days',
        String(parsePositiveInt(updates.default_member_validity_days, 'مدت اعتبار پیش‌فرض عضویت (روز)', 30, 1825)),
      ]);
    }
    if (updates.default_max_loans_student !== undefined) {
      toStore.push([
        'default_max_loans_student',
        String(parsePositiveInt(updates.default_max_loans_student, 'سقف امانت پیش‌فرض محصلین', 1, 20)),
      ]);
    }
    if (updates.default_max_loans_professor !== undefined) {
      toStore.push([
        'default_max_loans_professor',
        String(parsePositiveInt(updates.default_max_loans_professor, 'سقف امانت پیش‌فرض اساتید', 1, 20)),
      ]);
    }
    if (updates.default_max_loans_staff !== undefined) {
      toStore.push([
        'default_max_loans_staff',
        String(parsePositiveInt(updates.default_max_loans_staff, 'سقف امانت پیش‌فرض کارمندان علمی', 1, 20)),
      ]);
    }
    if (updates.library_phone !== undefined) {
      toStore.push(['library_phone', cleanString(updates.library_phone, 60)]);
    }
    if (updates.library_address !== undefined) {
      toStore.push(['library_address', cleanString(updates.library_address, 220)]);
    }
    if (updates.print_footer_note !== undefined) {
      toStore.push(['print_footer_note', cleanString(updates.print_footer_note, 200)]);
    }

    if (listUpdates && typeof listUpdates === 'object') {
      if (listUpdates.book_languages !== undefined) {
        toStore.push([
          'book_languages_json',
          JSON.stringify(sanitizeCustomStringList(listUpdates.book_languages, 'زبان‌های کتاب', 1)),
        ]);
      }
      if (listUpdates.shift_halls !== undefined) {
        toStore.push([
          'shift_halls_json',
          JSON.stringify(sanitizeCustomStringList(listUpdates.shift_halls, 'نام سالن‌ها و میزهای کاری', 1)),
        ]);
      }
      if (listUpdates.fine_reasons !== undefined) {
        toStore.push([
          'fine_reasons_json',
          JSON.stringify(sanitizeCustomStringList(listUpdates.fine_reasons, 'علت‌های جریمه', 1)),
        ]);
      }
      if (listUpdates.visitor_purposes !== undefined) {
        toStore.push([
          'visitor_purposes_json',
          JSON.stringify(sanitizeCustomStringList(listUpdates.visitor_purposes, 'اهداف مراجعه به سالن', 1)),
        ]);
      }
    }

    const nowDateTime = getLocalDateTime();
    const stmt = db.prepare(
      `INSERT INTO library_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );

    db.exec('BEGIN');
    try {
      for (const [k, v] of toStore) {
        stmt.run(k, v, nowDateTime);
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    recordAudit(req.user, 'تغییر تنظیمات', 'settings', 'system', 'به‌روزرسانی قوانین، اطلاعات چاپ و لیست‌های پایه کتابخانه');
    res.json({ success: true, ...getBootstrapPayload() });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ذخیره تنظیمات' });
  }
});

// =============================================================================
// FACULTIES MANAGEMENT (پوهنځی‌ها)
// =============================================================================

adminRouter.post('/faculties', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const name = requireNonEmptyString(req.body?.name, 'نام پوهنځی', 100);
    const dup = db.prepare('SELECT id FROM faculties WHERE LOWER(name) = LOWER(?)').get(name);
    if (dup) {
      throw new ValidationError('پوهنځی با این نام قبلاً ثبت شده است.');
    }

    const maxOrder = Number(
      (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM faculties').get() as { m: number }).m
    );
    const result = db
      .prepare('INSERT INTO faculties (name, is_active, sort_order, created_at) VALUES (?, 1, ?, ?)')
      .run(name, maxOrder + 1, getLocalDateTime());

    recordAudit(req.user, 'ثبت پوهنځی جدید', 'faculty', Number(result.lastInsertRowid), `افزودن پوهنځی «${name}»`);
    res.status(201).json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت پوهنځی جدید' });
  }
});

adminRouter.put('/faculties/:id', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه پوهنځی', 1);
    const existing = db.prepare('SELECT id, name, is_active FROM faculties WHERE id = ?').get(id) as
      | { id: number; name: string; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'پوهنځی مورد نظر یافت نشد.' });
      return;
    }

    const nextName =
      req.body?.name !== undefined ? requireNonEmptyString(req.body.name, 'نام پوهنځی', 100) : existing.name;
    const nextActive =
      req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

    if (nextName !== existing.name) {
      const dup = db
        .prepare('SELECT id FROM faculties WHERE LOWER(name) = LOWER(?) AND id != ?')
        .get(nextName, id);
      if (dup) {
        throw new ValidationError('نام جدید انتخاب‌شده با پوهنځی دیگری تکراری است.');
      }
    }

    if (nextActive === 0) {
      const otherActive = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM faculties WHERE is_active = 1 AND id != ?').get(id) as { cnt: number })
          .cnt
      );
      if (otherActive < 1) {
        throw new ValidationError('حداقل یک پوهنځی فعال باید در سیستم باقی بماند.');
      }
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE faculties SET name = ?, is_active = ? WHERE id = ?').run(nextName, nextActive, id);

      if (nextName !== existing.name) {
        db.prepare('UPDATE books SET faculty = ? WHERE faculty = ?').run(nextName, existing.name);
        db.prepare('UPDATE members SET faculty = ? WHERE faculty = ?').run(nextName, existing.name);
        db.prepare('UPDATE visitors SET faculty = ? WHERE faculty = ?').run(nextName, existing.name);
        db.prepare('UPDATE reservations SET faculty = ? WHERE faculty = ?').run(nextName, existing.name);
      }

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const details =
      nextName !== existing.name
        ? `تغییر نام پوهنځی از «${existing.name}» به «${nextName}» و همگام‌سازی سوابق قبلی`
        : `${nextActive === 1 ? 'فعال‌سازی' : 'غیرفعال‌سازی'} پوهنځی «${existing.name}»`;
    recordAudit(req.user, 'ویرایش پوهنځی', 'faculty', id, details);
    res.json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ویرایش پوهنځی' });
  }
});

adminRouter.delete('/faculties/:id', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه پوهنځی', 1);
    const existing = db.prepare('SELECT id, name FROM faculties WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'پوهنځی مورد نظر یافت نشد.' });
      return;
    }

    const totalCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM faculties').get() as { cnt: number }).cnt);
    if (totalCount <= 1) {
      throw new ValidationError('حداقل یک پوهنځی باید در سیستم وجود داشته باشد.');
    }

    const usageCnt =
      Number((db.prepare('SELECT COUNT(*) AS cnt FROM books WHERE faculty = ?').get(existing.name) as { cnt: number }).cnt) +
      Number((db.prepare('SELECT COUNT(*) AS cnt FROM members WHERE faculty = ?').get(existing.name) as { cnt: number }).cnt) +
      Number((db.prepare('SELECT COUNT(*) AS cnt FROM visitors WHERE faculty = ?').get(existing.name) as { cnt: number }).cnt) +
      Number((db.prepare('SELECT COUNT(*) AS cnt FROM reservations WHERE faculty = ?').get(existing.name) as { cnt: number }).cnt);

    if (usageCnt > 0) {
      res.status(409).json({
        error: `این پوهنځی در ${usageCnt} رکورد کتاب، عضو، مراجعه‌کننده یا رزرو استفاده شده است؛ به‌جای حذف می‌توانید آن را غیرفعال کنید یا نامش را تغییر دهید.`,
      });
      return;
    }

    db.prepare('DELETE FROM faculties WHERE id = ?').run(id);
    recordAudit(req.user, 'حذف پوهنځی', 'faculty', id, `حذف پوهنځی بدون سابقه «${existing.name}»`);
    res.json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف پوهنځی' });
  }
});

// =============================================================================
// ROLES MANAGEMENT (نقش‌های کاربری)
// =============================================================================

adminRouter.post('/roles', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const label = requireNonEmptyString(req.body?.label, 'عنوان فارسی نقش', 60);
    const dupLabel = db.prepare('SELECT slug FROM roles WHERE LOWER(label) = LOWER(?)').get(label);
    if (dupLabel) {
      throw new ValidationError('نقشی با این عنوان قبلاً ثبت شده است.');
    }

    const slug = `role_${crypto.randomBytes(4).toString('hex')}`;
    const defaultModules = sanitizeModuleList(req.body?.default_modules, ['dashboard', 'books', 'visitors']);
    const defaultPermissions = sanitizePermissions(req.body?.default_permissions);

    if (!req.user?.isAdmin && defaultPermissions.manage_settings) {
      throw new ValidationError('ایجاد نقش با دسترسی «تنظیمات و بکاپ» فقط توسط مدیر اصلی مجاز است.');
    }

    const maxOrder = Number(
      (db.prepare('SELECT COALESCE(MAX(sort_order), 10) AS m FROM roles').get() as { m: number }).m
    );

    db.prepare(
      `INSERT INTO roles (slug, label, is_admin, is_system, default_modules, default_permissions, sort_order, created_at)
       VALUES (?, ?, 0, 0, ?, ?, ?, ?)`
    ).run(slug, label, JSON.stringify(defaultModules), JSON.stringify(defaultPermissions), maxOrder + 1, getLocalDateTime());

    recordAudit(req.user, 'ثبت نقش جدید', 'role', slug, `ایجاد نقش کاربری «${label}»`);
    res.status(201).json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در تعریف نقش جدید' });
  }
});

adminRouter.put('/roles/:slug', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const slug = cleanString(req.params.slug, 60);
    const existing = db.prepare('SELECT * FROM roles WHERE slug = ?').get(slug) as
      | {
          slug: string;
          label: string;
          is_admin: number;
          is_system: number;
          default_modules: string;
          default_permissions: string;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'نقش مورد نظر یافت نشد.' });
      return;
    }

    if (existing.is_admin === 1 && !req.user?.isAdmin) {
      throw new ValidationError('ویرایش نقش مدیر اصلی فقط توسط خود مدیر اصلی سیستم مجاز است.');
    }

    const nextLabel =
      req.body?.label !== undefined ? requireNonEmptyString(req.body.label, 'عنوان فارسی نقش', 60) : existing.label;

    const dupLabel = db
      .prepare('SELECT slug FROM roles WHERE LOWER(label) = LOWER(?) AND slug != ?')
      .get(nextLabel, slug);
    if (dupLabel) {
      throw new ValidationError('عنوان واردشده برای نقش تکراری است.');
    }

    const nextModules =
      existing.is_admin === 1
        ? [...ALL_MODULES]
        : sanitizeModuleList(
            req.body?.default_modules,
            sanitizeModuleList(existing.default_modules, ['dashboard'])
          );

    const nextPermissions =
      existing.is_admin === 1
        ? { ...FULL_PERMISSIONS }
        : sanitizePermissions(req.body?.default_permissions, sanitizePermissions(existing.default_permissions));

    if (!req.user?.isAdmin && nextPermissions.manage_settings) {
      throw new ValidationError('اعطای دسترسی «تنظیمات و بکاپ» به نقش فقط توسط مدیر اصلی مجاز است.');
    }

    db.prepare('UPDATE roles SET label = ?, default_modules = ?, default_permissions = ? WHERE slug = ?').run(
      nextLabel,
      JSON.stringify(nextModules),
      JSON.stringify(nextPermissions),
      slug
    );

    recordAudit(req.user, 'ویرایش نقش کاربری', 'role', slug, `به‌روزرسانی نقش «${nextLabel}» و الگوی دسترسی آن`);
    res.json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ویرایش نقش کاربری' });
  }
});

adminRouter.delete('/roles/:slug', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const slug = cleanString(req.params.slug, 60);
    const existing = db
      .prepare('SELECT slug, label, is_system, is_admin FROM roles WHERE slug = ?')
      .get(slug) as { slug: string; label: string; is_system: number; is_admin: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'نقش مورد نظر یافت نشد.' });
      return;
    }
    if (existing.is_system === 1 || existing.is_admin === 1) {
      throw new ValidationError('نقش‌های پایه سیستم قابل حذف نیستند؛ می‌توانید عنوان و دسترسی آن‌ها را ویرایش کنید.');
    }

    const assignedCnt = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM employees WHERE role = ?').get(slug) as { cnt: number }).cnt
    );
    if (assignedCnt > 0) {
      res.status(409).json({
        error: `این نقش هم‌اکنون به ${assignedCnt} کارمند اختصاص دارد؛ ابتدا نقش این کارمندان را تغییر دهید.`,
      });
      return;
    }

    db.prepare('DELETE FROM roles WHERE slug = ?').run(slug);
    recordAudit(req.user, 'حذف نقش کاربری', 'role', slug, `حذف نقش «${existing.label}»`);
    res.json(getBootstrapPayload());
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف نقش کاربری' });
  }
});

// =============================================================================
// BACKUP & RECOVERY
// =============================================================================

adminRouter.get('/backups', requireAuth, requireSettingsManage, (_req, res) => {
  ensureBackupsDir();
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const stat = fs.statSync(path.join(BACKUPS_DIR, f));
      return {
        filename: f,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  res.json({ backups: files });
});

adminRouter.post('/backups', requireAuth, requireSettingsManage, async (req: AuthenticatedRequest, res) => {
  try {
    ensureBackupsDir();
    const stamp = getLocalDateTime().replace(/[: ]/g, '-');
    let filename = `gharjistan_library_${stamp}.db`;
    if (fs.existsSync(path.resolve(BACKUPS_DIR, filename))) {
      filename = `gharjistan_library_${stamp}-${Date.now() % 1000}.db`;
    }
    const targetPath = path.resolve(BACKUPS_DIR, filename);

    if (!targetPath.startsWith(BACKUPS_DIR + path.sep)) {
      res.status(400).json({ error: 'مسیر پشتیبان‌گیری نامعتبر است.' });
      return;
    }

    await backup(db, targetPath);
    const stat = fs.statSync(targetPath);

    recordAudit(req.user, 'ایجاد نسخه پشتیبان', 'backup', filename, `ایجاد فایل بکاپ SQLite (${filename})`);
    res.status(201).json({
      backup: {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      },
    });
  } catch {
    res.status(500).json({ error: 'خطا در تهیه نسخه پشتیبان دیتابیس' });
  }
});

adminRouter.get('/backups/:filename/download', requireAuth, requireSettingsManage, (req, res) => {
  try {
    const { filename, fullPath } = resolveSafeBackupPath(req.params.filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    res.download(fullPath, filename);
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در دانلود فایل پشتیبان' });
  }
});

adminRouter.post('/backups/:filename/restore', requireAuth, requireSettingsManage, async (req: AuthenticatedRequest, res) => {
  try {
    const { filename, fullPath } = resolveSafeBackupPath(req.params.filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'فایل پشتیبان مورد نظر یافت نشد.' });
      return;
    }
    const result = await restoreDatabaseFromFile(fullPath, filename, req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در بازیابی فایل پشتیبان دیتابیس' });
  }
});

adminRouter.post(
  '/backups/restore-upload',
  requireAuth,
  requireSettingsManage,
  express.raw({ type: 'application/octet-stream', limit: '100mb' }),
  async (req: AuthenticatedRequest, res) => {
    let tempPath = '';
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new ValidationError('لطفاً یک فایل پشتیبان معتبر (.db) انتخاب و ارسال کنید.');
      }

      ensureBackupsDir();
      const rawHeaderName = cleanString(req.headers['x-backup-filename'], 120) || 'uploaded-backup.db';
      const safeLabel = path.basename(rawHeaderName);
      tempPath = path.resolve(BACKUPS_DIR, `.upload_restore_${Date.now()}.tmp`);
      fs.writeFileSync(tempPath, req.body);

      const result = await restoreDatabaseFromFile(tempPath, safeLabel, req.user);
      res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در بازیابی فایل آپلودشده' });
    } finally {
      if (tempPath && fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // Ignore cleanup error
        }
      }
    }
  }
);

adminRouter.delete('/backups/:filename', requireAuth, requireSettingsManage, (req: AuthenticatedRequest, res) => {
  try {
    const { filename, fullPath } = resolveSafeBackupPath(req.params.filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    fs.unlinkSync(fullPath);
    recordAudit(req.user, 'حذف نسخه پشتیبان', 'backup', filename, `حذف فایل پشتیبان ${filename}`);
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف فایل پشتیبان' });
  }
});
