import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from '../db/connection.ts';
import { getLocalDateTime } from '../utils/validation.ts';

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
  role: 'manager' | 'librarian' | 'assistant';
  position: string;
}

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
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
      'SELECT id, username, full_name, role, position, is_active FROM employees WHERE id = ?'
    )
    .get(claims.uid) as
    | {
        id: number;
        username: string | null;
        full_name: string;
        role: 'manager' | 'librarian' | 'assistant';
        position: string;
        is_active: number;
      }
    | undefined;

  if (!row || row.is_active !== 1) {
    res.status(401).json({ error: 'حساب کاربری غیرفعال است یا وجود ندارد.' });
    return;
  }

  req.user = {
    id: row.id,
    username: row.username || 'admin',
    fullName: row.full_name,
    role: row.role,
    position: row.position,
  };
  next();
}

export function requireRole(...allowedRoles: Array<'manager' | 'librarian' | 'assistant'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'دسترسی غیرمجاز' });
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
