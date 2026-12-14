import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';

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
    const zone = await db.updateZone(id, {
      name: body.name !== undefined ? String(body.name).trim() : undefined,
      default_price:
        body.default_price !== undefined ? Number(body.default_price) : undefined,
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : undefined,
    });
    return NextResponse.json({ zone });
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
    await db.deleteZone(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Silmə xətası' },
      { status: 400 }
    );
  }
}
