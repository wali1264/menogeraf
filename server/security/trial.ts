import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, db } from '../db/connection.ts';

export const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (168 hours)
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000; // 5 minutes
const SYNC_PERSIST_INTERVAL_MS = 60 * 1000; // Persist lastSeen every 60s max

// Compiled inside server bundle; used strictly to sign local trial anchor integrity
const INTERNAL_TRIAL_HMAC_KEY = crypto
  .createHash('sha256')
  .update('ghj-lib-central::2026::7d-eval-anchor-v1::kabul-af')
  .digest();

interface SignedTrialPayload {
  v: 1;
  installedAt: number;
  lastSeen: number;
  tampered: boolean;
  sig: string;
}

export interface TrialStatus {
  active: boolean;
  expired: boolean;
  tampered: boolean;
  clockRollback: boolean;
  installedAt: number;
  expiresAt: number;
  remainingMs: number;
  remainingHours: number;
  remainingMinutes: number;
  totalDays: number;
}

let lastPersistedAt = 0;

function ensureTrialTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trial_license_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      installed_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      tampered INTEGER NOT NULL DEFAULT 0,
      signature TEXT NOT NULL
    );
  `);
}

function getAnchorFilePath(): string {
  const customDir = (process.env.LIBRARY_TRIAL_ANCHOR_DIR || '').trim();
  const baseDir = customDir ? path.resolve(customDir) : DATA_DIR;
  return path.join(baseDir, '.ghj_eval_anchor.dat');
}

function computeSignature(installedAt: number, lastSeen: number, tampered: boolean): string {
  const msg = `v1:${installedAt}:${lastSeen}:${tampered ? 1 : 0}`;
  return crypto.createHmac('sha256', INTERNAL_TRIAL_HMAC_KEY).update(msg).digest('hex');
}

function verifyPayload(payload: Partial<SignedTrialPayload> | null | undefined): payload is SignedTrialPayload {
  if (!payload || payload.v !== 1) return false;
  if (typeof payload.installedAt !== 'number' || !Number.isFinite(payload.installedAt) || payload.installedAt <= 0) {
    return false;
  }
  if (typeof payload.lastSeen !== 'number' || !Number.isFinite(payload.lastSeen) || payload.lastSeen <= 0) {
    return false;
  }
  if (typeof payload.tampered !== 'boolean' || typeof payload.sig !== 'string' || payload.sig.length !== 64) {
    return false;
  }
  const expected = computeSignature(payload.installedAt, payload.lastSeen, payload.tampered);
  try {
    const a = Buffer.from(payload.sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function readDbAnchor(): { exists: boolean; valid: boolean; payload?: SignedTrialPayload } {
  ensureTrialTable();
  const row = db
    .prepare('SELECT installed_at, last_seen, tampered, signature FROM trial_license_state WHERE id = 1')
    .get() as
    | { installed_at: number; last_seen: number; tampered: number; signature: string }
    | undefined;
  if (!row) return { exists: false, valid: false };

  const candidate: SignedTrialPayload = {
    v: 1,
    installedAt: Number(row.installed_at),
    lastSeen: Number(row.last_seen),
    tampered: Boolean(row.tampered),
    sig: String(row.signature || ''),
  };
  return {
    exists: true,
    valid: verifyPayload(candidate),
    payload: candidate,
  };
}

function readFileAnchor(): { exists: boolean; valid: boolean; payload?: SignedTrialPayload } {
  const anchorPath = getAnchorFilePath();
  if (!fs.existsSync(anchorPath)) {
    return { exists: false, valid: false };
  }
  try {
    const raw = fs.readFileSync(anchorPath, 'utf8').trim();
    const decoded = Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<SignedTrialPayload>;
    if (!verifyPayload(parsed)) {
      return { exists: true, valid: false };
    }
    return { exists: true, valid: true, payload: parsed };
  } catch {
    return { exists: true, valid: false };
  }
}

function persistAnchors(installedAt: number, lastSeen: number, tampered: boolean): void {
  const sig = computeSignature(installedAt, lastSeen, tampered);

  ensureTrialTable();
  db.prepare(
    `INSERT INTO trial_license_state (id, installed_at, last_seen, tampered, signature)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       installed_at = excluded.installed_at,
       last_seen = excluded.last_seen,
       tampered = excluded.tampered,
       signature = excluded.signature`
  ).run(installedAt, lastSeen, tampered ? 1 : 0, sig);

  try {
    const anchorPath = getAnchorFilePath();
    const dir = path.dirname(anchorPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload: SignedTrialPayload = { v: 1, installedAt, lastSeen, tampered, sig };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    fs.writeFileSync(anchorPath, encoded, 'utf8');
  } catch {
    // SQLite anchor remains primary fallback if external anchor directory is read-only
  }
}

export function getTrialStatus(nowMs: number = Date.now()): TrialStatus {
  const dbAnchor = readDbAnchor();
  const fileAnchor = readFileAnchor();

  let installedAt = nowMs;
  let lastSeen = nowMs;
  let tampered = false;
  let needsWrite = false;

  const validPayloads: SignedTrialPayload[] = [];
  if (dbAnchor.exists) {
    if (dbAnchor.valid && dbAnchor.payload) {
      validPayloads.push(dbAnchor.payload);
    } else {
      tampered = true;
      needsWrite = true;
    }
  } else {
    needsWrite = true;
  }

  if (fileAnchor.exists) {
    if (fileAnchor.valid && fileAnchor.payload) {
      validPayloads.push(fileAnchor.payload);
    } else {
      tampered = true;
      needsWrite = true;
    }
  } else {
    needsWrite = true;
  }

  if (validPayloads.length > 0) {
    installedAt = Math.min(...validPayloads.map((p) => p.installedAt));
    lastSeen = Math.max(...validPayloads.map((p) => p.lastSeen));
    if (validPayloads.some((p) => p.tampered)) {
      tampered = true;
    }
    // Synchronize if one anchor was wiped/recreated (e.g. DB deleted or reinstalled)
    if (
      validPayloads.length < 2 ||
      (dbAnchor.valid && fileAnchor.valid && dbAnchor.payload && fileAnchor.payload &&
        (dbAnchor.payload.installedAt !== fileAnchor.payload.installedAt ||
          dbAnchor.payload.lastSeen !== fileAnchor.payload.lastSeen ||
          dbAnchor.payload.tampered !== fileAnchor.payload.tampered))
    ) {
      needsWrite = true;
    }
  }

  const clockRollback = nowMs < lastSeen - CLOCK_ROLLBACK_TOLERANCE_MS;
  const effectiveNow = Math.max(nowMs, lastSeen);
  const nextLastSeen = Math.max(lastSeen, nowMs);

  if (nextLastSeen - lastPersistedAt >= SYNC_PERSIST_INTERVAL_MS || nextLastSeen > lastSeen) {
    if (nextLastSeen - lastPersistedAt >= SYNC_PERSIST_INTERVAL_MS) {
      needsWrite = true;
    }
  }

  if (needsWrite) {
    persistAnchors(installedAt, nextLastSeen, tampered);
    lastPersistedAt = nowMs;
  }

  const expiresAt = installedAt + TRIAL_DURATION_MS;
  const remainingMs = tampered || clockRollback ? 0 : Math.max(0, expiresAt - effectiveNow);
  const expired = tampered || clockRollback || remainingMs <= 0;

  return {
    active: !expired,
    expired,
    tampered,
    clockRollback,
    installedAt,
    expiresAt,
    remainingMs,
    remainingHours: Math.floor(remainingMs / (60 * 60 * 1000)),
    remainingMinutes: Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000)),
    totalDays: 7,
  };
}
