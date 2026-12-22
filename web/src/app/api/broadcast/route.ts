import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db, renderMessageTemplate } from '@/lib/db';
import { callGateway, isGatewayConfigured } from '@/lib/gateway';

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const messageTemplate = String(body.message || '').trim();
    const clientIds: string[] = Array.isArray(body.clientIds) ? body.clientIds : [];

    if (!messageTemplate) {
      return NextResponse.json({ error: 'Mesaj mətni boş ola bilməz' }, { status: 400 });
    }
    if (clientIds.length === 0) {
      return NextResponse.json({ error: 'Ən azı 1 müştəri seçin' }, { status: 400 });
    }

    const allClients = await db.listClients();
    const selectedSet = new Set(clientIds);
    const targets = allClients.filter((c) => selectedSet.has(c.id) && c.phone);
    const markAsSent = body.markAsSent === true;
    const nowIso = new Date().toISOString();

    const jobs = await db.createWhatsappJobs(
      targets.map((client) => ({
        client_id: client.id,
        kind: markAsSent ? 'manual' : 'broadcast',
        phone: client.phone,
        message_text: renderMessageTemplate(messageTemplate, client),
        status: markAsSent ? 'sent' : 'queued',
        sent_at: markAsSent ? nowIso : null,
      }))
    );

    if (!markAsSent && isGatewayConfigured()) {
      void callGateway('/jobs/process', { method: 'POST' });
    }

    return NextResponse.json({ ok: true, queuedCount: jobs.length, jobs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Toplu mesaj xətası' },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await db.cancelAllQueuedBroadcasts();
  return NextResponse.json({ ok: true });
}
