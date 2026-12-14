import { NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db, isSupabaseConfigured } from '@/lib/db';
import { isGatewayConfigured } from '@/lib/gateway';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [clients, sessions, zones, whatsapp_jobs, settings] = await Promise.all([
      db.listClients(),
      db.listSessions(),
      db.listZones(),
      db.listWhatsappJobs(),
      db.getSettings(),
    ]);

    return NextResponse.json({
      clients,
      sessions,
      zones,
      whatsapp_jobs,
      settings,
      meta: {
        supabaseConfigured: isSupabaseConfigured(),
        gatewayConfigured: isGatewayConfigured(),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Yükləmə xətası' },
      { status: 500 }
    );
  }
}
