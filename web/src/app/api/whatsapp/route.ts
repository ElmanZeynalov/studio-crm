import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { db } from '@/lib/db';
import { callGateway, isGatewayConfigured } from '@/lib/gateway';

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const settings = await db.getSettings();
  let gatewayLive: unknown = null;
  let gatewayError: string | null = null;
  if (isGatewayConfigured()) {
    const res = await callGateway('/status', { method: 'GET' });
    if (res.ok) {
      gatewayLive = res.data;
    } else {
      gatewayError = res.error || 'Gateway /status xətası';
      console.error('[api/whatsapp] GET /status xətası:', gatewayError);
    }
  }
  return NextResponse.json({
    gatewayConfigured: isGatewayConfigured(),
    wa_status: settings.wa_status,
    wa_qr: settings.wa_qr,
    wa_phone: settings.wa_phone,
    wa_last_seen_at: settings.wa_last_seen_at,
    gatewayLive,
    gatewayError,
  });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || '');

  if (action === 'reconnect') {
    const res = await callGateway('/whatsapp/reconnect', { method: 'POST' });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === 'logout') {
    const res = await callGateway('/whatsapp/logout', { method: 'POST' });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === 'process_now') {
    const res = await callGateway('/jobs/process', {
      method: 'POST',
      body: body.resume ? { resume: true } : undefined,
    });
    if (!res.ok) {
      console.error('[api/whatsapp] process_now xətası:', res.error);
    }
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === 'queue_job' && body.jobId) {
    const job = await db.updateWhatsappJob(String(body.jobId), {
      status: 'queued',
      scheduled_for: new Date().toISOString(),
    });
    let gatewayResult = null;
    if (isGatewayConfigured()) {
      gatewayResult = await callGateway('/jobs/process', { method: 'POST' });
    }
    return NextResponse.json({ job, gatewayResult });
  }

  if (action === 'mark_sent' && body.jobId) {
    const job = await db.updateWhatsappJob(String(body.jobId), {
      status: 'sent',
      sent_at: new Date().toISOString(),
    });
    return NextResponse.json({ job });
  }

  if (action === 'cancel_job' && body.jobId) {
    const job = await db.updateWhatsappJob(String(body.jobId), {
      status: 'cancelled',
    });
    return NextResponse.json({ job });
  }

  return NextResponse.json({ error: 'Naməlum əməliyyat' }, { status: 400 });
}
