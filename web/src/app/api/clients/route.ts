import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';
import { callGateway, isGatewayConfigured } from '@/lib/gateway';

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const clients = await db.listClients();
  return NextResponse.json({ clients });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const code = String(body.code || '').trim().toUpperCase();
    const full_name = String(body.full_name || '').trim();
    const phone = String(body.phone || '').trim();
    const notes = String(body.notes || '').trim();

    if (!code || !/^M\d+/i.test(code)) {
      return NextResponse.json(
        { error: 'Müştəri kodu M və rəqəmlə başlamalıdır (məs: M1234)' },
        { status: 400 }
      );
    }
    if (!phone) {
      return NextResponse.json({ error: 'Telefon nömrəsi tələb olunur' }, { status: 400 });
    }

    const client = await db.createClient({
      code,
      full_name,
      phone,
      notes,
      pushToContact: body.pushToContact !== false,
    });

    if (isGatewayConfigured()) {
      void callGateway('/sync/icloud', { method: 'POST' });
    }

    return NextResponse.json({ client }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Müştəri yaradılmadı' },
      { status: 400 }
    );
  }
}
