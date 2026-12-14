import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import express, { Router } from 'express';
import { BACKUPS_DIR, db } from '../../db/connection.ts';
import { initializeSchema } from '../../db/schema.ts';
import { recordAudit, requireAuth, requireRole, type AuthenticatedRequest, type SessionUser } from '../../security/auth.ts';
import { cleanString, getLocalDateTime, parsePositiveInt, requireNonEmptyString, ValidationError } from '../../utils/validation.ts';

export const adminRouter = Router();

const RESTORE_TABLES = [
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

    const activeManagers = probe
      .prepare("SELECT COUNT(*) AS cnt FROM employees WHERE role = 'manager' AND is_active = 1")
      .get() as { cnt: number };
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

  // Ensure restored older backups receive any latest schema migrations/indexes
  initializeSchema();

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

adminRouter.get('/audit', requireAuth, requireRole('manager'), (req, res) => {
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
  const rows = db.prepare('SELECT key, value, updated_at FROM library_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const r of rows) {
    settings[r.key] = r.value;
  }
  res.json({ settings });
});

adminRouter.put('/settings', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const updates = req.body?.settings;
    if (!updates || typeof updates !== 'object') {
      throw new ValidationError('ساختار تنظیمات معتبر نیست.');
    }

    const libraryName =
      updates.library_name !== undefined
        ? requireNonEmptyString(updates.library_name, 'نام رسمی کتابخانه', 180)
        : undefined;
    const dailyFine =
      updates.daily_fine_afn !== undefined
        ? String(parsePositiveInt(updates.daily_fine_afn, 'جریمه تاخیر روزانه (افغانی)', 0, 50000))
        : undefined;
    const maxLoanDays =
      updates.max_loan_days !== undefined
        ? String(parsePositiveInt(updates.max_loan_days, 'سقف استاندارد مدت امانت (روز)', 1, 180))
        : undefined;
    const holdHours =
      updates.reservation_hold_hours !== undefined
        ? String(parsePositiveInt(updates.reservation_hold_hours, 'مهلت نگهداری کتاب رزروشده (ساعت)', 1, 720))
        : undefined;

    const nowDateTime = getLocalDateTime();
    const stmt = db.prepare(
      `INSERT INTO library_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );

    if (libraryName !== undefined) stmt.run('library_name', libraryName, nowDateTime);
    if (dailyFine !== undefined) stmt.run('daily_fine_afn', dailyFine, nowDateTime);
    if (maxLoanDays !== undefined) stmt.run('max_loan_days', maxLoanDays, nowDateTime);
    if (holdHours !== undefined) stmt.run('reservation_hold_hours', holdHours, nowDateTime);

    recordAudit(req.user, 'تغییر تنظیمات', 'settings', 'system', 'به‌روزرسانی تنظیمات کلیدی کتابخانه');
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ذخیره تنظیمات' });
  }
});

adminRouter.get('/backups', requireAuth, requireRole('manager'), (_req, res) => {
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

adminRouter.post('/backups', requireAuth, requireRole('manager'), async (req: AuthenticatedRequest, res) => {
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

adminRouter.get('/backups/:filename/download', requireAuth, requireRole('manager'), (req, res) => {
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

adminRouter.post('/backups/:filename/restore', requireAuth, requireRole('manager'), async (req: AuthenticatedRequest, res) => {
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
  requireRole('manager'),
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

adminRouter.delete('/backups/:filename', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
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
