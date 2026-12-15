import { Router } from 'express';
import { db } from '../../db/connection.ts';
import {
  hashPassword,
  recordAudit,
  requireAccess,
  requireAuth,
  resolveEmployeeAccess,
  type AuthenticatedRequest,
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
  getLocalIsoDate,
  isValidIsoDate,
  parsePositiveInt,
  requireNonEmptyString,
  ValidationError,
} from '../../utils/validation.ts';

export const employeesRouter = Router();

interface RawEmployeeRow {
  id: number;
  employee_code: string;
  full_name: string;
  position: string;
  department: string;
  phone: string;
  email: string;
  hire_date: string;
  role: string;
  username: string | null;
  allowed_modules: string | null;
  permissions_json: string | null;
  is_active: number;
  has_password: number;
  created_at: string;
}

function serializeEmployee(row: RawEmployeeRow) {
  const access = resolveEmployeeAccess(row);
  return {
    id: row.id,
    employee_code: row.employee_code,
    full_name: row.full_name,
    position: row.position,
    department: row.department,
    phone: row.phone,
    email: row.email,
    hire_date: row.hire_date,
    role: row.role,
    role_label: access.roleLabel,
    is_admin: access.isAdmin,
    username: row.username,
    allowed_modules: access.allowedModules,
    permissions: access.permissions,
    is_active: row.is_active,
    has_password: row.has_password,
    created_at: row.created_at,
  };
}

const EMPLOYEE_SELECT_SQL = `
  SELECT id, employee_code, full_name, position, department, phone, email, hire_date,
         role, username, allowed_modules, permissions_json, is_active, created_at,
         CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END AS has_password
  FROM employees
`;

employeesRouter.get(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['employees', 'shifts', 'dashboard'] }),
  (_req, res) => {
    const rows = db.prepare(`${EMPLOYEE_SELECT_SQL} ORDER BY id ASC`).all() as unknown as RawEmployeeRow[];
    res.json({ employees: rows.map(serializeEmployee) });
  }
);

employeesRouter.post(
  '/',
  requireAuth,
  requireAccess({ anyModule: ['employees'], permission: 'manage_staff' }),
  (req: AuthenticatedRequest, res) => {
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

      const roleSlug = cleanString(req.body?.role || 'librarian', 50);
      const roleRow = db
        .prepare('SELECT slug, label, is_admin, default_modules, default_permissions FROM roles WHERE slug = ?')
        .get(roleSlug) as
        | { slug: string; label: string; is_admin: number; default_modules: string; default_permissions: string }
        | undefined;
      if (!roleRow) {
        throw new ValidationError('نقش انتخاب‌شده در سیستم تعریف نشده است.');
      }

      if (roleRow.is_admin === 1 && !req.user?.isAdmin) {
        throw new ValidationError('فقط مدیر اصلی کتابخانه می‌تواند کارمند با نقش مدیر ثبت کند.');
      }

      const defaultMods = sanitizeModuleList(roleRow.default_modules, ['dashboard']);
      const defaultPerms = sanitizePermissions(roleRow.default_permissions);

      const allowedModules =
        roleRow.is_admin === 1
          ? [...ALL_MODULES]
          : req.body?.allowed_modules !== undefined
            ? sanitizeModuleList(req.body.allowed_modules, defaultMods)
            : defaultMods;

      const permissions =
        roleRow.is_admin === 1
          ? { ...FULL_PERMISSIONS }
          : req.body?.permissions !== undefined
            ? sanitizePermissions(req.body.permissions, defaultPerms)
            : defaultPerms;

      if (!req.user?.isAdmin && permissions.manage_settings) {
        throw new ValidationError('اعطای دسترسی «تنظیمات و بکاپ» فقط توسط مدیر اصلی امکان‌پذیر است.');
      }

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
          `INSERT INTO employees (
             employee_code, full_name, position, department, phone, email, hire_date,
             role, username, password_hash, allowed_modules, permissions_json, is_active, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          employeeCode,
          fullName,
          position,
          department,
          phone,
          email,
          hireDate,
          roleSlug,
          username,
          passwordHash,
          JSON.stringify(allowedModules),
          JSON.stringify(permissions),
          getLocalDateTime()
        );

      const created = db
        .prepare(`${EMPLOYEE_SELECT_SQL} WHERE id = ?`)
        .get(result.lastInsertRowid) as unknown as RawEmployeeRow;

      recordAudit(
        req.user,
        'ثبت کارمند',
        'employee',
        Number(result.lastInsertRowid),
        `ثبت کارمند «${fullName}» با نقش ${roleRow.label}`
      );
      res.status(201).json({ employee: serializeEmployee(created) });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ثبت اطلاعات کارمند' });
    }
  }
);

employeesRouter.put(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['employees'], permission: 'manage_staff' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'شناسه کارمند', 1);
      const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as
        | {
            id: number;
            role: string;
            is_active: number;
            username: string | null;
            password_hash: string | null;
            allowed_modules: string | null;
            permissions_json: string | null;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'کارمند مورد نظر یافت نشد.' });
        return;
      }

      const existingRoleRow = db.prepare('SELECT is_admin FROM roles WHERE slug = ?').get(existing.role) as
        | { is_admin: number }
        | undefined;
      const wasAdmin = existingRoleRow ? existingRoleRow.is_admin === 1 : existing.role === 'manager';

      if (wasAdmin && !req.user?.isAdmin) {
        throw new ValidationError('ویرایش پرونده مدیر اصلی سیستم فقط توسط خود مدیر اصلی مجاز است.');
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

      const roleSlug = cleanString(req.body?.role || existing.role, 50);
      const targetRoleRow = db
        .prepare('SELECT slug, label, is_admin, default_modules, default_permissions FROM roles WHERE slug = ?')
        .get(roleSlug) as
        | { slug: string; label: string; is_admin: number; default_modules: string; default_permissions: string }
        | undefined;
      if (!targetRoleRow) {
        throw new ValidationError('نقش انتخاب‌شده در سیستم تعریف نشده است.');
      }
      const willBeAdmin = targetRoleRow.is_admin === 1;

      if (willBeAdmin && !req.user?.isAdmin) {
        throw new ValidationError('ارتقای کارمند به نقش مدیر اصلی فقط توسط مدیر اصلی امکان‌پذیر است.');
      }

      const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

      if (req.user?.id === id && isActive === 0) {
        throw new ValidationError('شما نمی‌توانید حساب فعال خودتان را غیرفعال کنید.');
      }
      if (req.user?.id === id && wasAdmin && !willBeAdmin) {
        throw new ValidationError('شما نمی‌توانید سطح دسترسی مدیریت خودتان را کاهش دهید.');
      }

      if (wasAdmin && (!willBeAdmin || isActive === 0)) {
        const otherManagers = db
          .prepare(
            `SELECT COUNT(*) AS cnt
             FROM employees e
             LEFT JOIN roles r ON r.slug = e.role
             WHERE COALESCE(r.is_admin, CASE WHEN e.role = 'manager' THEN 1 ELSE 0 END) = 1
               AND e.is_active = 1
               AND e.id != ?`
          )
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

      const fallbackMods = sanitizeModuleList(targetRoleRow.default_modules, ['dashboard']);
      const fallbackPerms = sanitizePermissions(targetRoleRow.default_permissions);

      const allowedModules = willBeAdmin
        ? [...ALL_MODULES]
        : req.body?.allowed_modules !== undefined
          ? sanitizeModuleList(req.body.allowed_modules, fallbackMods)
          : existing.allowed_modules
            ? sanitizeModuleList(existing.allowed_modules, fallbackMods)
            : fallbackMods;

      const permissions = willBeAdmin
        ? { ...FULL_PERMISSIONS }
        : req.body?.permissions !== undefined
          ? sanitizePermissions(req.body.permissions, fallbackPerms)
          : existing.permissions_json
            ? sanitizePermissions(existing.permissions_json, fallbackPerms)
            : fallbackPerms;

      if (!req.user?.isAdmin && permissions.manage_settings) {
        throw new ValidationError('اعطای دسترسی «تنظیمات و بکاپ» فقط توسط مدیر اصلی امکان‌پذیر است.');
      }

      db.prepare(
        `UPDATE employees
         SET employee_code = ?, full_name = ?, position = ?, department = ?, phone = ?, email = ?, hire_date = ?,
             role = ?, username = ?, password_hash = ?, allowed_modules = ?, permissions_json = ?, is_active = ?
         WHERE id = ?`
      ).run(
        employeeCode,
        fullName,
        position,
        department,
        phone,
        email,
        hireDate,
        roleSlug,
        username,
        passwordHash,
        JSON.stringify(allowedModules),
        JSON.stringify(permissions),
        isActive,
        id
      );

      const updated = db
        .prepare(`${EMPLOYEE_SELECT_SQL} WHERE id = ?`)
        .get(id) as unknown as RawEmployeeRow;

      recordAudit(req.user, 'ویرایش کارمند', 'employee', id, `به‌روزرسانی اطلاعات و دسترسی «${fullName}»`);
      res.json({ employee: serializeEmployee(updated) });
    } catch (err) {
      if (err instanceof ValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'خطا در ویرایش کارمند' });
    }
  }
);

employeesRouter.delete(
  '/:id',
  requireAuth,
  requireAccess({ anyModule: ['employees'], permission: 'manage_staff' }),
  (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user?.isAdmin && !req.user?.permissions.delete) {
        res.status(403).json({ error: 'شما مجوز حذف پرونده کارمندان را ندارید.' });
        return;
      }

      const id = parsePositiveInt(req.params.id, 'شناسه کارمند', 1);
      if (req.user?.id === id) {
        throw new ValidationError('امکان حذف حساب کاربری فعلی خودتان وجود ندارد.');
      }

      const existing = db.prepare('SELECT id, full_name, role FROM employees WHERE id = ?').get(id) as
        | { id: number; full_name: string; role: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'کارمند مورد نظر یافت نشد.' });
        return;
      }

      const targetRole = db.prepare('SELECT is_admin FROM roles WHERE slug = ?').get(existing.role) as
        | { is_admin: number }
        | undefined;
      if (targetRole?.is_admin === 1 && !req.user?.isAdmin) {
        throw new ValidationError('حذف حساب مدیر فقط توسط مدیر اصلی امکان‌پذیر است.');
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
  }
);
