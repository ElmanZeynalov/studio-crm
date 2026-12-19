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
    const session = await db.updateSession(id, {
      status: body.status,
      scheduled_at: body.scheduled_at,
      duration_minutes: body.duration_minutes,
      zones: body.zones,
      total_price: body.total_price !== undefined ? Number(body.total_price) : undefined,
      laser_params: body.laser_params,
      enable_correction_reminders: body.enable_correction_reminders,
      enable_pre_session_reminder: body.enable_pre_session_reminder,
      notes: body.notes,
    });
    return NextResponse.json({ session });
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
    await db.deleteSession(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Silmə xətası' },
      { status: 400 }
    );
  }
}
