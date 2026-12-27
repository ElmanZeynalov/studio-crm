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

    let gatewayResult: { ok: boolean; data?: unknown; error?: string } | null = null;
    if (!markAsSent) {
      if (!isGatewayConfigured()) {
        console.warn('[api/broadcast] GATEWAY_URL təyin edilməyib.');
        gatewayResult = { ok: false, error: 'GATEWAY_URL təyin edilməyib' };
      } else {
        gatewayResult = await callGateway('/jobs/process', {
          method: 'POST',
          body: { resume: true },
        });
        if (!gatewayResult.ok) {
          console.error('[api/broadcast] Gateway /jobs/process xətası:', gatewayResult.error);
        } else {
          console.log('[api/broadcast] Gateway /jobs/process cavabı:', gatewayResult.data);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      queuedCount: jobs.length,
      jobs,
      gatewayConfigured: isGatewayConfigured(),
      gatewayResult,
    });
  } catch (err) {
    console.error('[api/broadcast] POST xətası:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Toplu mesaj xətası' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const scope = req.nextUrl.searchParams.get('scope');
  if (scope === 'history') {
    const deletedCount = await db.clearBroadcastHistory();
    return NextResponse.json({ ok: true, deletedCount });
  }
  await db.cancelAllQueuedBroadcasts();
  if (isGatewayConfigured()) {
    await callGateway('/jobs/process', {
      method: 'POST',
      body: { clearPause: true },
    }).catch(() => null);
  }
  return NextResponse.json({ ok: true });
}
