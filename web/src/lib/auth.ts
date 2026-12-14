import crypto from 'crypto';
import { cookies } from 'next/headers';

const COOKIE_NAME = 'ls_session';

function getSecret(): string {
  return process.env.AUTH_SECRET || 'lazer-studio-dev-secret-change-in-prod';
}

export function isPinEnabled(): boolean {
  return Boolean(process.env.APP_PIN && process.env.APP_PIN.trim().length > 0);
}

export function verifyPin(pin: string): boolean {
  const expected = (process.env.APP_PIN || '').trim();
  if (!expected) return true;
  const a = Buffer.from(pin.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createSessionToken(): string {
  const payload = Buffer.from(JSON.stringify({ iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!isPinEnabled()) return true;
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isAuthenticated(): Promise<boolean> {
  if (!isPinEnabled()) return true;
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
