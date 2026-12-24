import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';
import { syncIcloudContactsDirect } from '@/lib/icloud';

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
      organization: body.organization,
      phone: body.phone,
      notes: body.notes,
    });

    let icloudSynced = false;
    try {
      const syncRes = await syncIcloudContactsDirect();
      icloudSynced = !syncRes.skipped && syncRes.pushed > 0;
    } catch {
      // Xəta olsa belə bazada saxlanılıb və pending_contact_push = true qalır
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
