import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { hashPassword, recordAudit, requireAuth, requireRole, type AuthenticatedRequest } from '../../security/auth.ts';
import {
  cleanString,
  getLocalDateTime,
  getLocalIsoDate,
  isValidIsoDate,
  parseEnum,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const employeesRouter = Router();

const ROLES = ['manager', 'librarian', 'assistant'] as const;

employeesRouter.get('/', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT id, employee_code, full_name, position, department, phone, email, hire_date, role, username, is_active, created_at,
              CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END AS has_password
       FROM employees
       ORDER BY id ASC`
    )
    .all();
  res.json({ employees: rows });
});

employeesRouter.post('/', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const employeeCode = requireNonEmptyString(req.body?.employee_code, 'کد پرسنلی', 40).toUpperCase();
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام و تخلص کارمند', 120);
    const position = requireNonEmptyString(req.body?.position, 'عنوان وظیفه', 100);
    const department = cleanString(req.body?.department, 100) || 'کتابخانه مرکزی';
    const phone = cleanString(req.body?.phone, 30);
    const email = cleanString(req.body?.email, 120);
    const hireDate = requireNonEmptyString(req.body?.hire_date || getLocalIsoDate(), 'تاریخ شروع به کار', 20);
    if (!isValidIsoDate(hireDate)) {
      throw new ValidationError('فرمت تاریخ شروع به کار معتبر نیست.');
    }
    const role = parseEnum(req.body?.role || 'librarian', ROLES, 'سطح دسترسی');
    const rawUsername = cleanString(req.body?.username, 50).toLowerCase();
    const rawPassword = cleanString(req.body?.password, 128);

    const existingCode = db.prepare('SELECT id FROM employees WHERE employee_code = ?').get(employeeCode);
    if (existingCode) {
      throw new ValidationError('این کد پرسنلی قبلاً ثبت شده است.');
    }

    let username: string | null = null;
    let passwordHash: string | null = null;

    if (!rawUsername && rawPassword) {
      throw new ValidationError('برای تنظیم رمز عبور کارمند، وارد کردن نام کاربری الزامی است.');
    }

    if (rawUsername) {
      const existingUser = db.prepare('SELECT id FROM employees WHERE lower(username) = ?').get(rawUsername);
      if (existingUser) {
        throw new ValidationError('این نام کاربری قبلاً برای کارمند دیگری استفاده شده است.');
      }
      if (!rawPassword || rawPassword.length < 6) {
        throw new ValidationError('برای ایجاد حساب کاربری، رمز عبور حداقل ۶ کاراکتری الزامی است.');
      }
      username = rawUsername;
      passwordHash = hashPassword(rawPassword);
    }

    const result = db
      .prepare(
        `INSERT INTO employees (employee_code, full_name, position, department, phone, email, hire_date, role, username, password_hash, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        employeeCode,
        fullName,
        position,
        department,
        phone,
        email,
        hireDate,
        role,
        username,
        passwordHash,
        getLocalDateTime()
      );

    const created = db
      .prepare(
        `SELECT id, employee_code, full_name, position, department, phone, email, hire_date, role, username, is_active, created_at,
                CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END AS has_password
         FROM employees WHERE id = ?`
      )
      .get(result.lastInsertRowid);

    recordAudit(req.user, 'ثبت کارمند', 'employee', Number(result.lastInsertRowid), `ثبت کارمند «${fullName}» با نقش ${role}`);
    res.status(201).json({ employee: created });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ثبت اطلاعات کارمند' });
  }
});

employeesRouter.put('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه کارمند', 1);
    const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as
      | { id: number; role: string; is_active: number; username: string | null; password_hash: string | null }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'کارمند مورد نظر یافت نشد.' });
      return;
    }

    const employeeCode = requireNonEmptyString(req.body?.employee_code, 'کد پرسنلی', 40).toUpperCase();
    const fullName = requireNonEmptyString(req.body?.full_name, 'نام و تخلص کارمند', 120);
    const position = requireNonEmptyString(req.body?.position, 'عنوان وظیفه', 100);
    const department = cleanString(req.body?.department, 100) || 'کتابخانه مرکزی';
    const phone = cleanString(req.body?.phone, 30);
    const email = cleanString(req.body?.email, 120);
    const hireDate = requireNonEmptyString(req.body?.hire_date, 'تاریخ شروع به کار', 20);
    if (!isValidIsoDate(hireDate)) {
      throw new ValidationError('فرمت تاریخ شروع به کار معتبر نیست.');
    }
    const role = parseEnum(req.body?.role, ROLES, 'سطح دسترسی');
    const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

    if (req.user?.id === id && isActive === 0) {
      throw new ValidationError('شما نمی‌توانید حساب فعال خودتان را غیرفعال کنید.');
    }
    if (req.user?.id === id && role !== 'manager') {
      throw new ValidationError('شما نمی‌توانید سطح دسترسی مدیریت خودتان را کاهش دهید.');
    }

    if (existing.role === 'manager' && (role !== 'manager' || isActive === 0)) {
      const otherManagers = db
        .prepare("SELECT COUNT(*) AS cnt FROM employees WHERE role = 'manager' AND is_active = 1 AND id != ?")
        .get(id) as { cnt: number };
      if (Number(otherManagers.cnt) === 0) {
        throw new ValidationError('حداقل یک مدیر فعال باید در سیستم باقی بماند.');
      }
    }

    const dupCode = db.prepare('SELECT id FROM employees WHERE employee_code = ? AND id != ?').get(employeeCode, id);
    if (dupCode) {
      throw new ValidationError('کد پرسنلی واردشده تکراری است.');
    }

    const rawUsername = cleanString(req.body?.username, 50).toLowerCase();
    const rawPassword = cleanString(req.body?.password, 128);
    if (!rawUsername && rawPassword) {
      throw new ValidationError('برای تنظیم رمز عبور کارمند، وارد کردن نام کاربری الزامی است.');
    }
    let username: string | null = rawUsername || null;
    let passwordHash = existing.password_hash;

    if (username) {
      const dupUser = db.prepare('SELECT id FROM employees WHERE lower(username) = ? AND id != ?').get(username, id);
      if (dupUser) {
        throw new ValidationError('این نام کاربری متعلق به کارمند دیگری است.');
      }
      if (rawPassword) {
        if (rawPassword.length < 6) {
          throw new ValidationError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
        }
        passwordHash = hashPassword(rawPassword);
      } else if (!passwordHash) {
        throw new ValidationError('برای فعال‌سازی حساب کاربری، وارد کردن رمز عبور الزامی است.');
      }
    } else {
      passwordHash = null;
    }

    db.prepare(
      `UPDATE employees
       SET employee_code = ?, full_name = ?, position = ?, department = ?, phone = ?, email = ?, hire_date = ?, role = ?, username = ?, password_hash = ?, is_active = ?
       WHERE id = ?`
    ).run(employeeCode, fullName, position, department, phone, email, hireDate, role, username, passwordHash, isActive, id);

    const updated = db
      .prepare(
        `SELECT id, employee_code, full_name, position, department, phone, email, hire_date, role, username, is_active, created_at,
                CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END AS has_password
         FROM employees WHERE id = ?`
      )
      .get(id);

    recordAudit(req.user, 'ویرایش کارمند', 'employee', id, `به‌روزرسانی اطلاعات «${fullName}»`);
    res.json({ employee: updated });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در ویرایش کارمند' });
  }
});

employeesRouter.delete('/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'شناسه کارمند', 1);
    if (req.user?.id === id) {
      throw new ValidationError('امکان حذف حساب کاربری فعلی خودتان وجود ندارد.');
    }
    const existing = db.prepare('SELECT id, full_name FROM employees WHERE id = ?').get(id) as
      | { id: number; full_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'کارمند مورد نظر یافت نشد.' });
      return;
    }

    const shiftsCnt = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM shifts WHERE employee_id = ?').get(id) as { cnt: number }).cnt
    );
    if (shiftsCnt > 0) {
      res.status(409).json({
        error: 'این کارمند دارای سابقه شیفت کاری در سیستم است؛ به‌جای حذف، می‌توانید حساب او را غیرفعال کنید.',
      });
      return;
    }

    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    recordAudit(req.user, 'حذف کارمند', 'employee', id, `حذف پرونده «${existing.full_name}»`);
    res.json({ success: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'خطا در حذف کارمند' });
  }
});
