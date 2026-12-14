import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const zones = await db.listZones();
  return NextResponse.json({ zones });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const default_price = Number(body.default_price ?? 0);
    if (!name) {
      return NextResponse.json({ error: 'Nahiyə adı boş ola bilməz' }, { status: 400 });
    }
    const zone = await db.createZone({ name, default_price });
    return NextResponse.json({ zone }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Xəta baş verdi' },
      { status: 400 }
    );
  }
}
