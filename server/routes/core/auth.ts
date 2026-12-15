import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../../db/connection.ts';
import {
  createSessionToken,
  hashPassword,
  recordAudit,
  requireAdminOnly,
  requireAuth,
  resolveEmployeeAccess,
  verifyPassword,
  type AuthenticatedRequest,
  type SessionUser,
} from '../../security/auth.ts';
import { getTrialStatus } from '../../security/trial.ts';
import {
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  parseEnum,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const authRouter = Router();

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function generateMasterKey(): string {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GHU-${part1}-${part2}`;
}

function ensureMasterKey(): string {
  const row = db.prepare('SELECT master_key FROM auth_recovery WHERE id = 1').get() as
    | { master_key: string }
    | undefined;
  if (row?.master_key) {
    return row.master_key;
  }
  const created = generateMasterKey();
  db.prepare('INSERT OR REPLACE INTO auth_recovery (id, master_key, updated_at) VALUES (1, ?, ?)').run(
    created,
    getLocalDateTime()
  );
  return created;
}

function hasClaimedManagerPassword(): boolean {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM employees e
       LEFT JOIN roles r ON r.slug = e.role
       WHERE (COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1)
         AND e.password_hash IS NOT NULL
         AND e.password_hash != ''`
    )
    .get() as { cnt: number };
  return Number(row.cnt) > 0;
}

authRouter.get('/status', (_req, res) => {
  const envConfigured = getEnvPasscode().length > 0;
  const claimed = hasClaimedManagerPassword();
  res.json({
    needsSetup: !envConfigured && !claimed,
    hasEnvPasscode: envConfigured,
  });
});

authRouter.post('/setup', (req, res) => {
  try {
    if (getEnvPasscode().length > 0 || hasClaimedManagerPassword()) {
      res.status(409).json({ error: 'حساب مدیر قبلاً راه‌اندازی شده است. لطفاً وارد شوید.' });
      return;
    }

    const username = requireNonEmptyString(req.body?.username, 'نام کاربری', 50).toLowerCase();
    const password = requireNonEmptyString(req.body?.password, 'رمز عبور', 128);
    if (password.length < 6) {
      throw new ValidationError('رمز عبور مدیر باید حداقل ۶ کاراکتر باشد.');
    }

    const passwordHash = hashPassword(password);
    const existingAdmin = db
      .prepare(
        `SELECT e.id, e.full_name, e.role, e.position, e.allowed_modules, e.permissions_json
         FROM employees e
         LEFT JOIN roles r ON r.slug = e.role
         WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
         ORDER BY e.id ASC LIMIT 1`
      )
      .get() as
      | {
          id: number;
          full_name: string;
          role: string;
          position: string;
          allowed_modules: string | null;
          permissions_json: string | null;
        }
      | undefined;

    let managerId: number;
    let user: SessionUser;

    if (existingAdmin) {
      db.prepare('UPDATE employees SET username = ?, password_hash = ?, is_active = 1 WHERE id = ?').run(
        username,
        passwordHash,
        existingAdmin.id
      );
      managerId = existingAdmin.id;
      user = resolveEmployeeAccess({
        id: managerId,
        username,
        full_name: existingAdmin.full_name,
        role: existingAdmin.role,
        position: existingAdmin.position,
        allowed_modules: existingAdmin.allowed_modules,
        permissions_json: existingAdmin.permissions_json,
      });
    } else {
      const fullName = requireNonEmptyString(req.body?.fullName, 'نام و تخلص مدیر', 120);
      const position = 'مدیر مسئول کتابخانه مرکزی';
      let mgrCode = 'MGR-001';
      let seq = 1;
      while (db.prepare('SELECT id FROM employees WHERE UPPER(employee_code) = ?').get(mgrCode)) {
        seq += 1;
        mgrCode = `MGR-${String(seq).padStart(3, '0')}`;
      }
      const adminRoleRow = db
        .prepare('SELECT slug FROM roles WHERE is_admin = 1 ORDER BY sort_order ASC LIMIT 1')
        .get() as { slug: string } | undefined;
      const adminRoleSlug = adminRoleRow?.slug || 'manager';

      const result = db
        .prepare(
          `INSERT INTO employees (employee_code, full_name, position, department, hire_date, role, username, password_hash, is_active)
           VALUES (?, ?, ?, 'مدیریت کتابخانه مرکزی', ?, ?, ?, ?, 1)`
        )
        .run(mgrCode, fullName, position, getLocalIsoDate(), adminRoleSlug, username, passwordHash);
      managerId = Number(result.lastInsertRowid);
      user = resolveEmployeeAccess({
        id: managerId,
        username,
        full_name: fullName,
        role: adminRoleSlug,
        position,
      });
    }

    const masterKey = ensureMasterKey();
    const token = createSessionToken(user);
    recordAudit(user, 'راه‌اندازی اولیه', 'employee', managerId, 'تنظیم رمز عبور اولیه مدیر سیستم');
    res.status(201).json({ token, user, masterKey });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در راه‌اندازی حساب مدیر' });
  }
});

authRouter.post('/login', (req, res) => {
  try {
    const username = requireNonEmptyString(req.body?.username, 'نام کاربری', 50).toLowerCase();
    const password = requireNonEmptyString(req.body?.password, 'رمز عبور', 128);

    const row = db
      .prepare(
        'SELECT id, username, full_name, role, position, allowed_modules, permissions_json, password_hash, is_active FROM employees WHERE lower(username) = ?'
      )
      .get(username) as
      | {
          id: number;
          username: string;
          full_name: string;
          role: string;
          position: string;
          allowed_modules: string | null;
          permissions_json: string | null;
          password_hash: string | null;
          is_active: number;
        }
      | undefined;

    if (!row || row.is_active !== 1) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
      return;
    }

    const resolvedUser = resolveEmployeeAccess(row);
    const envPasscode = getEnvPasscode();
    let authenticated = false;

    if (envPasscode && resolvedUser.isAdmin) {
      const providedBuf = Buffer.from(password, 'utf8');
      const expectedBuf = Buffer.from(envPasscode, 'utf8');
      if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        authenticated = true;
      }
    }

    if (!authenticated && row.password_hash) {
      authenticated = verifyPassword(password, row.password_hash);
    }

    if (!authenticated) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
      return;
    }

    const rawLoginType = cleanString(req.body?.loginType, 20);
    if (rawLoginType) {
      const loginType = parseEnum(rawLoginType, ['manager', 'staff'] as const, 'نوع ورود');
      if (loginType === 'manager' && !resolvedUser.isAdmin) {
        res.status(403).json({
          error: 'این حساب کاربری متعلق به همکاران کتابخانه است؛ لطفاً از تب «کارمندان» وارد شوید.',
        });
        return;
      }
      if (loginType === 'staff' && resolvedUser.isAdmin) {
        res.status(403).json({
          error: 'حساب مدیر کتابخانه باید از تب «مدیریت» وارد سامانه شود.',
        });
        return;
      }
    }

    const token = createSessionToken(resolvedUser);
    recordAudit(resolvedUser, 'ورود به سیستم', 'auth', row.id, `ورود کاربر ${row.username}`);
    res.json({ token, user: resolvedUser });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ورود به سیستم' });
  }
});

authRouter.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user!.id;
    const currentPassword = requireNonEmptyString(req.body?.currentPassword, 'رمز عبور فعلی', 128);
    const newPassword = requireNonEmptyString(req.body?.newPassword, 'رمز عبور جدید', 128);

    if (newPassword.length < 6) {
      throw new ValidationError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
    }

    const row = db
      .prepare('SELECT id, role, password_hash FROM employees WHERE id = ? AND is_active = 1')
      .get(userId) as { id: number; role: string; password_hash: string | null } | undefined;

    if (!row) {
      res.status(404).json({ error: 'حساب کاربری یافت نشد.' });
      return;
    }

    const envPasscode = getEnvPasscode();
    let verified = false;
    if (envPasscode && req.user?.isAdmin) {
      const providedBuf = Buffer.from(currentPassword, 'utf8');
      const expectedBuf = Buffer.from(envPasscode, 'utf8');
      if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        verified = true;
      }
    }
    if (!verified && row.password_hash) {
      verified = verifyPassword(currentPassword, row.password_hash);
    }

    if (!verified) {
      res.status(401).json({ error: 'رمز عبور فعلی اشتباه است.' });
      return;
    }

    const nextHash = hashPassword(newPassword);
    db.prepare('UPDATE employees SET password_hash = ? WHERE id = ?').run(nextHash, userId);
    recordAudit(req.user, 'تغییر رمز عبور', 'auth', userId, 'تغییر رمز عبور حساب شخصی');
    res.json({ success: true, message: 'رمز عبور با موفقیت تغییر یافت.' });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در تغییر رمز عبور' });
  }
});

authRouter.get('/master-key', requireAuth, requireAdminOnly, (_req, res) => {
  const masterKey = ensureMasterKey();
  res.json({ masterKey });
});

authRouter.post('/master-key/regenerate', requireAuth, requireAdminOnly, (req: AuthenticatedRequest, res) => {
  const masterKey = generateMasterKey();
  db.prepare('INSERT OR REPLACE INTO auth_recovery (id, master_key, updated_at) VALUES (1, ?, ?)').run(
    masterKey,
    getLocalDateTime()
  );
  recordAudit(req.user, 'تغییر شاه‌کلید', 'auth', req.user!.id, 'تولید شاه‌کلید جدید بازیابی مدیر');
  res.json({ masterKey });
});

authRouter.post('/emergency-hint', (_req, res) => {
  try {
    const trial = getTrialStatus();
    const managerRow = db
      .prepare(
        `SELECT e.id, e.username, e.full_name
         FROM employees e
         LEFT JOIN roles r ON r.slug = e.role
         WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
           AND e.is_active = 1
         ORDER BY e.id ASC
         LIMIT 1`
      )
      .get() as { id: number; username: string | null; full_name: string } | undefined;

    if (!managerRow || !managerRow.username) {
      res.json({
        needsSetup: true,
        trial: {
          active: trial.active,
          expired: trial.expired,
          remainingMs: trial.remainingMs,
          remainingHours: trial.remainingHours,
          remainingMinutes: trial.remainingMinutes,
          expiresAt: trial.expiresAt,
        },
      });
      return;
    }

    const masterKey = ensureMasterKey();
    recordAudit(
      undefined,
      'بازیابی اضطراری مخفی',
      'auth',
      managerRow.id,
      `درخواست نمایش اطلاعات بازیابی مدیر (${managerRow.username}) از صفحه ورود`
    );

    res.json({
      needsSetup: false,
      username: managerRow.username,
      fullName: managerRow.full_name,
      masterKey,
      trial: {
        active: trial.active,
        expired: trial.expired,
        remainingMs: trial.remainingMs,
        remainingHours: trial.remainingHours,
        remainingMinutes: trial.remainingMinutes,
        expiresAt: trial.expiresAt,
      },
    });
  } catch {
    res.status(500).json({ error: 'خطا در دریافت اطلاعات بازیابی مدیر' });
  }
});

authRouter.post('/recover-manager', (req, res) => {
  try {
    const providedKey = requireNonEmptyString(req.body?.masterKey, 'شاه‌کلید بازیابی', 64).toUpperCase();
    const newPassword = requireNonEmptyString(req.body?.newPassword, 'رمز عبور جدید', 128);

    if (newPassword.length < 6) {
      throw new ValidationError('رمز عبور جدید مدیر باید حداقل ۶ کاراکتر باشد.');
    }

    const storedKey = ensureMasterKey();
    const providedBuf = Buffer.from(providedKey, 'utf8');
    const storedBuf = Buffer.from(storedKey, 'utf8');
    if (providedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(providedBuf, storedBuf)) {
      res.status(401).json({ error: 'شاه‌کلید واردشده نامعتبر است.' });
      return;
    }

    const managerRow = (
      db
        .prepare(
          `SELECT e.id, e.username, e.full_name, e.role, e.position, e.allowed_modules, e.permissions_json
           FROM employees e
           LEFT JOIN roles r ON r.slug = e.role
           WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
             AND e.is_active = 1
           ORDER BY e.id ASC LIMIT 1`
        )
        .get() ||
      db
        .prepare(
          `SELECT e.id, e.username, e.full_name, e.role, e.position, e.allowed_modules, e.permissions_json
           FROM employees e
           LEFT JOIN roles r ON r.slug = e.role
           WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
           ORDER BY e.id ASC LIMIT 1`
        )
        .get()
    ) as
      | {
          id: number;
          username: string | null;
          full_name: string;
          role: string;
          position: string;
          allowed_modules: string | null;
          permissions_json: string | null;
        }
      | undefined;

    if (!managerRow) {
      res.status(404).json({ error: 'حساب مدیر در سیستم یافت نشد.' });
      return;
    }

    const username = managerRow.username || 'admin';
    const nextHash = hashPassword(newPassword);
    db.prepare('UPDATE employees SET username = ?, password_hash = ?, is_active = 1 WHERE id = ?').run(
      username,
      nextHash,
      managerRow.id
    );

    const user = resolveEmployeeAccess({
      id: managerRow.id,
      username,
      full_name: managerRow.full_name,
      role: managerRow.role,
      position: managerRow.position,
      allowed_modules: managerRow.allowed_modules,
      permissions_json: managerRow.permissions_json,
    });

    const token = createSessionToken(user);
    recordAudit(user, 'بازیابی رمز با شاه‌کلید', 'auth', managerRow.id, 'بازنشانی رمز عبور مدیر با شاه‌کلید');
    res.json({ token, user });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در بازیابی رمز عبور مدیر' });
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});
