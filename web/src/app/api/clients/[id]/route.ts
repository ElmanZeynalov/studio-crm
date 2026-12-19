import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';
import { callGateway, isGatewayConfigured } from '@/lib/gateway';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = await req.json();
    if (body.code !== undefined && !/^M\d+/i.test(String(body.code).trim())) {
      return NextResponse.json(
        { error: 'Kod M və rəqəm formatında olmalıdır (məs: M1234)' },
        { status: 400 }
      );
    }

    const client = await db.updateClient(id, {
      code: body.code,
      full_name: body.full_name,
      phone: body.phone,
      notes: body.notes,
    });

    let icloudSynced = false;
    if (isGatewayConfigured()) {
      const gw = await callGateway('/sync/icloud', { method: 'POST' });
      icloudSynced = gw.ok;
    }

    return NextResponse.json({ client, icloudSynced });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Yeniləmə xətası' },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { id } = await context.params;
    await db.deleteClient(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Silmə xətası' },
      { status: 400 }
    );
  }
}
