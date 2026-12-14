import { NextRequest, NextResponse } from 'next/server';
import {
  createSessionToken,
  isAuthenticated,
  isPinEnabled,
  SESSION_COOKIE_NAME,
  verifyPin,
} from '@/lib/auth';

export async function GET() {
  const authenticated = await isAuthenticated();
  return NextResponse.json({
    pinEnabled: isPinEnabled(),
    authenticated,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const pin = String(body.pin || '');
  if (!verifyPin(pin)) {
    return NextResponse.json({ error: 'PIN kod yanlışdır' }, { status: 401 });
  }
  const token = createSessionToken();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 30,
    path: '/',
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
