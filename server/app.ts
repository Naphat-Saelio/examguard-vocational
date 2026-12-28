import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createDatabase } from './db.js';
import { getOrCreateSessionSecret } from './auth.js';
import { createTeacherRouter } from './routes/teacher.js';
import { createStudentRouter } from './routes/student.js';

export interface AppInstance {
  app: express.Express;
  db: DatabaseSync;
  sessionSecret: string;
}

export function createApp(dbPath = process.env.DB_PATH || './data/exam.db'): AppInstance {
  const db = createDatabase(dbPath);
  const sessionSecret = getOrCreateSessionSecret(db);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Security headers aligned with Modern Web Guidance
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

    // Fetch Metadata check for non-navigation mutating API requests
    const secFetchSite = req.get('Sec-Fetch-Site');
    if (
      req.path.startsWith('/api/') &&
      secFetchSite &&
      !['same-origin', 'same-site', 'none'].includes(secFetchSite)
    ) {
      res.status(403).json({ error: 'Cross-site API requests are blocked' });
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/teacher', createTeacherRouter(db, sessionSecret));
  app.use('/api/student', createStudentRouter(db, sessionSecret));

  // Serve built client in production / single-server mode
  const candidateDistDirs = [
    path.resolve(import.meta.dirname, '..', 'dist-client'),
    path.resolve(import.meta.dirname, '..', '..', 'dist-client'),
  ];
  const clientDistDir = candidateDistDirs.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  if (clientDistDir) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return { app, db, sessionSecret };
}
