import type { Server } from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { db } from './server/db/connection.ts';
import { initializeSchema } from './server/db/schema.ts';
import { seedInitialData } from './server/db/seed.ts';
import { getTrialStatus } from './server/security/trial.ts';

// Core Routes (Professor's 5 Modules + Auth)
import { authRouter } from './server/routes/core/auth.ts';
import { booksRouter } from './server/routes/core/books.ts';
import { dashboardRouter } from './server/routes/core/dashboard.ts';
import { employeesRouter } from './server/routes/core/employees.ts';
import { reservationsRouter } from './server/routes/core/reservations.ts';
import { shiftsRouter } from './server/routes/core/shifts.ts';
import { visitorsRouter } from './server/routes/core/visitors.ts';

// Extended Routes (Recommended Full Edition — removable without affecting core)
import { adminRouter } from './server/routes/extended/admin.ts';
import { finesRouter } from './server/routes/extended/fines.ts';
import { loansRouter } from './server/routes/extended/loans.ts';
import { membersRouter } from './server/routes/extended/members.ts';
import { reportsRouter } from './server/routes/extended/reports.ts';

dotenv.config();

export interface StartServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
}

export async function startLibraryServer(
  options: StartServerOptions = {}
): Promise<{ app: express.Express; server: Server; port: number; close: () => Promise<void> }> {
  // 1. Initialize SQLite schema, seed base settings & anchor 7-day evaluation start
  initializeSchema();
  seedInitialData();
  getTrialStatus();

  const app = express();
  const requestedPort = options.port ?? Number(process.env.PORT ?? 3000);
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';

  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, system: 'Gharjistan University Central Library' });
  });

  app.get('/api/trial-status', (_req, res) => {
    const status = getTrialStatus();
    res.json({
      active: status.active,
      expired: status.expired,
      clockRollback: status.clockRollback,
      tampered: status.tampered,
      remainingMs: status.remainingMs,
      remainingHours: status.remainingHours,
      remainingMinutes: status.remainingMinutes,
      expiresAt: status.expiresAt,
    });
  });

  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/trial-status') {
      next();
      return;
    }
    const trial = getTrialStatus();
    if (trial.expired) {
      res.status(403).json({
        error: 'مهلت استفاده از نسخه آزمایشی ۷ روزه به پایان رسیده است.',
        code: 'TRIAL_EXPIRED',
        clockRollback: trial.clockRollback,
        tampered: trial.tampered,
      });
      return;
    }
    next();
  });

  // 2. Mount Core API Routes
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/books', booksRouter);
  app.use('/api/employees', employeesRouter);
  app.use('/api/shifts', shiftsRouter);
  app.use('/api/visitors', visitorsRouter);
  app.use('/api/reservations', reservationsRouter);

  // 3. Mount Extended API Routes (Independent of Core)
  app.use('/api/extended/members', membersRouter);
  app.use('/api/extended/loans', loansRouter);
  app.use('/api/extended/fines', finesRouter);
  app.use('/api/extended/reports', reportsRouter);
  app.use('/api/extended', adminRouter);

  // 4. Mount Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = options.distDir || process.env.LIBRARY_DIST_DIR || path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = await new Promise<Server>((resolve, reject) => {
    const srv = app.listen(requestedPort, host, () => resolve(srv));
    srv.on('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  console.log(`Gharjistan University Library server listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${actualPort}`);

  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => {
        try {
          db.close();
        } catch {
          // Ignore if already closed
        }
        resolve();
      });
    });

  return { app, server, port: actualPort, close };
}

if (process.env.LIBRARY_EMBEDDED_SERVER !== '1') {
  startLibraryServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
