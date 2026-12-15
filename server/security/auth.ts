import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from '../db/connection.ts';
import { getLocalDateTime } from '../utils/validation.ts';
import {
  ALL_MODULES,
  DEFAULT_ROLE_SEED,
  EMPTY_PERMISSIONS,
  FULL_PERMISSIONS,
  sanitizeModuleList,
  sanitizePermissions,
  type ModuleId,
  type UserPermissions,
} from './permissions.ts';

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (cachedSessionSecret) return cachedSessionSecret;

  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS session_runtime (id INTEGER PRIMARY KEY CHECK (id = 1), signing_key TEXT NOT NULL)'
    );
    const row = db.prepare('SELECT signing_key FROM session_runtime WHERE id = 1').get() as
      | { signing_key: string }
      | undefined;
    if (row?.signing_key) {
      cachedSessionSecret = row.signing_key;
      return cachedSessionSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT OR IGNORE INTO session_runtime (id, signing_key) VALUES (1, ?)').run(generated);
    const persisted = db.prepare('SELECT signing_key FROM session_runtime WHERE id = 1').get() as
      | { signing_key: string }
      | undefined;
    cachedSessionSecret = persisted?.signing_key || generated;
    return cachedSessionSecret;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface SessionUser {
  id: number;
  username: string;
  fullName: string;
  role: string;
  roleLabel: string;
  isAdmin: boolean;
  position: string;
  allowedModules: ModuleId[];
  permissions: UserPermissions;
}

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
}

export interface RoleDefinitionRow {
  slug: string;
  label: string;
  is_admin: number;
  is_system: number;
  default_modules: string;
  default_permissions: string;
  sort_order: number;
}

export function resolveEmployeeAccess(row: {
  id: number;
  username: string | null;
  full_name: string;
  role: string;
  position: string;
  allowed_modules?: string | null;
  permissions_json?: string | null;
}): SessionUser {
  const roleRow = db
    .prepare('SELECT slug, label, is_admin, default_modules, default_permissions FROM roles WHERE slug = ?')
    .get(row.role) as
    | { slug: string; label: string; is_admin: number; default_modules: string; default_permissions: string }
    | undefined;

  const fallbackSeed = DEFAULT_ROLE_SEED.find((r) => r.slug === row.role);
  const isAdmin = roleRow ? roleRow.is_admin === 1 : row.role === 'manager';
  const roleLabel = roleRow?.label || fallbackSeed?.label || row.role;

  if (isAdmin) {
    return {
      id: row.id,
      username: row.username || 'admin',
      fullName: row.full_name,
      role: row.role,
      roleLabel,
      isAdmin: true,
      position: row.position,
      allowedModules: [...ALL_MODULES],
      permissions: { ...FULL_PERMISSIONS },
    };
  }

  const roleDefaultModules = roleRow
    ? sanitizeModuleList(roleRow.default_modules, ['dashboard'])
    : fallbackSeed
      ? [...fallbackSeed.default_modules]
      : (['dashboard'] as ModuleId[]);

  const roleDefaultPerms = roleRow
    ? sanitizePermissions(roleRow.default_permissions, EMPTY_PERMISSIONS)
    : fallbackSeed
      ? { ...fallbackSeed.default_permissions }
      : { ...EMPTY_PERMISSIONS };

  const allowedModules =
    row.allowed_modules !== null && row.allowed_modules !== undefined && row.allowed_modules.trim() !== ''
      ? sanitizeModuleList(row.allowed_modules, roleDefaultModules)
      : roleDefaultModules;

  const permissions =
    row.permissions_json !== null && row.permissions_json !== undefined && row.permissions_json.trim() !== ''
      ? sanitizePermissions(row.permissions_json, roleDefaultPerms)
      : roleDefaultPerms;

  return {
    id: row.id,
    username: row.username || 'staff',
    fullName: row.full_name,
    role: row.role,
    roleLabel,
    isAdmin: false,
    position: row.position,
    allowedModules,
    permissions,
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function createSessionToken(user: SessionUser): string {
  const payload = {
    uid: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): { uid: number; role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid: number;
      role: string;
      exp: number;
    };
    if (!parsed || typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'احراز هویت انجام نشده است. لطفاً ابتدا وارد سامانه شوید.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const claims = verifySessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'نشست کاربری نامعتبر یا منقضی شده است.' });
    return;
  }

  const row = db
    .prepare(
      'SELECT id, username, full_name, role, position, allowed_modules, permissions_json, is_active FROM employees WHERE id = ?'
    )
    .get(claims.uid) as
    | {
        id: number;
        username: string | null;
        full_name: string;
        role: string;
        position: string;
        allowed_modules: string | null;
        permissions_json: string | null;
        is_active: number;
      }
    | undefined;

  if (!row || row.is_active !== 1) {
    res.status(401).json({ error: 'حساب کاربری غیرفعال است یا وجود ندارد.' });
    return;
  }

  req.user = resolveEmployeeAccess(row);
  next();
}

export function requireAdminOnly(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'دسترسی غیرمجاز' });
    return;
  }
  if (!req.user.isAdmin) {
    res.status(403).json({
      error: 'شما مجوز انجام این عملیات را ندارید. این عملیات مخصوص مدیر اصلی کتابخانه است.',
    });
    return;
  }
  next();
}

export function requireAccess(options: {
  anyModule?: ModuleId[];
  permission?: keyof UserPermissions;
  anyPermission?: Array<keyof UserPermissions>;
  errorMessage?: string;
}) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'دسترسی غیرمجاز' });
      return;
    }
    if (user.isAdmin) {
      next();
      return;
    }

    if (options.anyModule && options.anyModule.length > 0) {
      const hasMod = options.anyModule.some((m) => user.allowedModules.includes(m));
      if (!hasMod) {
        res.status(403).json({
          error: options.errorMessage || 'شما اجازه دسترسی به این بخش را ندارید.',
        });
        return;
      }
    }

    if (options.permission && !user.permissions[options.permission]) {
      res.status(403).json({
        error: options.errorMessage || 'شما مجوز انجام این عملیات را ندارید.',
      });
      return;
    }

    if (options.anyPermission && options.anyPermission.length > 0) {
      const hasPerm = options.anyPermission.some((p) => user.permissions[p]);
      if (!hasPerm) {
        res.status(403).json({
          error: options.errorMessage || 'شما مجوز انجام این عملیات را ندارید.',
        });
        return;
      }
    }

    next();
  };
}

export function requireRole(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'دسترسی غیرمجاز' });
      return;
    }
    if (req.user.isAdmin && allowedRoles.includes('manager')) {
      next();
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: 'شما مجوز انجام این عملیات را ندارید. این عملیات مخصوص مدیر کتابخانه است.',
      });
      return;
    }
    next();
  };
}

export function recordAudit(
  user: SessionUser | undefined,
  action: string,
  entityType: string,
  entityId: string | number,
  details: string
): void {
  try {
    db.prepare(
      `INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      user?.id ?? null,
      user?.fullName ?? 'سیستم',
      user?.role ?? 'system',
      action,
      entityType,
      String(entityId),
      details,
      getLocalDateTime()
    );
  } catch {
    // Non-blocking audit logging
  }
}
