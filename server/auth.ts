import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response, NextFunction } from 'express';
import type { TeacherUser } from '../shared/types.js';

export const TEACHER_COOKIE_NAME = 'exam_teacher_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function getOrCreateSessionSecret(db: DatabaseSync): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16 && !envSecret.includes('change-this')) {
    return envSecret;
  }
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('session_secret') as
    | { value: string }
    | undefined;
  if (row?.value) {
    return row.value;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('session_secret', generated);
  return generated;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function createSignedToken(payload: Record<string, unknown>, secret: string, ttlSeconds: number): string {
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifySignedToken<T extends Record<string, unknown>>(token: string, secret: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = signPayload(payloadB64, secret);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T & { exp?: number };
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  teacher?: TeacherUser;
}

export function requireTeacherAuth(db: DatabaseSync, secret: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = req.cookies?.[TEACHER_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบสำหรับครูก่อนดำเนินการ' });
      return;
    }
    const payload = verifySignedToken<{ teacherId: number }>(token, secret);
    if (!payload) {
      res.status(401).json({ error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
      return;
    }
    const teacher = db
      .prepare('SELECT id, username, display_name FROM teachers WHERE id = ?')
      .get(payload.teacherId) as TeacherUser | undefined;
    if (!teacher) {
      res.status(401).json({ error: 'ไม่พบบัญชีครูผู้สอน' });
      return;
    }
    req.teacher = teacher;
    next();
  };
}
