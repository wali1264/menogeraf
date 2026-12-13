import fs from 'node:fs';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { Router } from 'express';
import { BACKUPS_DIR, db } from '../../db/connection.ts';
import { recordAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../../security/auth.ts';
import { cleanString, ValidationError } from '../../utils/validation.ts';

export const adminRouter = Router();

adminRouter.get('/audit', requireAuth, requireRole('manager'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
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
    const allowedKeys = ['library_name', 'daily_fine_afn', 'max_loan_days', 'reservation_hold_hours'];
    const updates = req.body?.settings;
    if (!updates || typeof updates !== 'object') {
      throw new ValidationError('ساختار تنظیمات معتبر نیست.');
    }

    const stmt = db.prepare(
      `INSERT INTO library_settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );

    for (const key of allowedKeys) {
      if (updates[key] !== undefined) {
        stmt.run(key, cleanString(String(updates[key]), 200));
      }
    }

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
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `gharjistan_library_${stamp}.db`;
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
  const rawName = path.basename(cleanString(req.params.filename, 120));
  if (!rawName.endsWith('.db')) {
    res.status(400).json({ error: 'فرمت فایل نامعتبر است.' });
    return;
  }
  const resolved = path.resolve(BACKUPS_DIR, rawName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
    return;
  }
  res.download(resolved, rawName);
});
