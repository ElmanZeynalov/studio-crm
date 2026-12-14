import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildSingleSessionIcs } from '@/lib/ics';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const session = await db.getSession(id);
  if (!session) {
    return NextResponse.json({ error: 'Seans tapılmadı' }, { status: 404 });
  }
  const [client, settings] = await Promise.all([
    db.getClient(session.client_id),
    db.getSettings(),
  ]);
  const ics = buildSingleSessionIcs(session, client || undefined, settings.salon_name);

  return new NextResponse(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="seans-${session.id.slice(0, 8)}.ics"`,
    },
  });
}
