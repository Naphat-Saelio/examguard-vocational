import crypto from 'node:crypto';
import type { TeacherUser } from '../shared/types.js';
import { errorJson, parseCookies, randomHex, type WorkerEnv } from './http.js';

export const TEACHER_COOKIE_NAME = 'exam_teacher_session';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function hashPassword(password: string): string {
  const salt = randomHex(16);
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

export async function getOrCreateSessionSecret(env: WorkerEnv): Promise<string> {
  const envSecret = env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16 && !envSecret.includes('change-this')) {
    return envSecret;
  }
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind('session_secret')
    .first<{ value: string }>();
  if (row?.value) {
    return row.value;
  }
  const generated = randomHex(32);
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    .bind('session_secret', generated)
    .run();
  return generated;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function createSignedToken(payload: Record<string, unknown>, secret: string, ttlSeconds: number): string {
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(body)));
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifySignedToken<T extends Record<string, unknown>>(token: string, secret: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = signPayload(payloadB64, secret);
  if (!timingSafeStringEqual(sig, expected)) {
    return null;
  }
  try {
    const parsed = JSON.parse(decoder.decode(fromBase64Url(payloadB64))) as T & { exp?: number };
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function authenticateTeacher(
  request: Request,
  env: WorkerEnv,
  secret: string
): Promise<{ teacher: TeacherUser } | { error: Response }> {
  const cookies = parseCookies(request);
  const token = cookies[TEACHER_COOKIE_NAME];
  if (!token) {
    return { error: errorJson('กรุณาเข้าสู่ระบบสำหรับครูก่อนดำเนินการ', 401) };
  }
  const payload = verifySignedToken<{ teacherId: number }>(token, secret);
  if (!payload) {
    return { error: errorJson('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 401) };
  }
  const teacher = await env.DB.prepare('SELECT id, username, display_name FROM teachers WHERE id = ?')
    .bind(payload.teacherId)
    .first<TeacherUser>();
  if (!teacher) {
    return { error: errorJson('ไม่พบบัญชีครูผู้สอน', 401) };
  }
  return { teacher };
}
