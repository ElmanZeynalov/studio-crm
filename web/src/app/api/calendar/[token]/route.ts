import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { buildIcsFeed } from '@/lib/ics';

export const dynamic = 'force-dynamic';

/**
 * Apple Calendar abunəliyi (webcal://.../api/calendar/[token])
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const cleanToken = token.replace(/\.ics$/i, '');
  const settings = await db.getSettings();

  if (!settings.calendar_token || cleanToken !== settings.calendar_token) {
    return new NextResponse('Unauthorized calendar token', { status: 401 });
  }

  const [sessions, clients] = await Promise.all([db.listSessions(), db.listClients()]);
  const clientsById = new Map(clients.map((c) => [c.id, c]));
  const ics = buildIcsFeed(sessions, clientsById, settings.salon_name);

  return new NextResponse(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}
