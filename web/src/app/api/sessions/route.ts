import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sessions = await db.listSessions();
  return NextResponse.json({ sessions });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    if (!body.client_id) {
      return NextResponse.json({ error: 'Müştəri seçilməlidir' }, { status: 400 });
    }
    if (!body.scheduled_at) {
      return NextResponse.json({ error: 'Tarix və saat seçilməlidir' }, { status: 400 });
    }

    const session = await db.createSession({
      client_id: String(body.client_id),
      session_type: body.session_type === 'correction' ? 'correction' : 'main',
      status:
        body.status === 'completed' || body.status === 'cancelled'
          ? body.status
          : 'scheduled',
      scheduled_at: String(body.scheduled_at),
      duration_minutes: Number(body.duration_minutes || 45),
      zones: Array.isArray(body.zones) ? body.zones : [],
      total_price: Number(body.total_price ?? 0),
      parent_session_id: body.parent_session_id || null,
      laser_params: body.laser_params && typeof body.laser_params === 'object' ? body.laser_params : {},
      enable_correction_reminders: body.enable_correction_reminders !== false,
      enable_pre_session_reminder: Boolean(body.enable_pre_session_reminder),
      notes: String(body.notes || ''),
    });

    return NextResponse.json({ session }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Seans əlavə edilmədi' },
      { status: 400 }
    );
  }
}
