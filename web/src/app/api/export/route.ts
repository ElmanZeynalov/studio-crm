import { NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { formatPhoneAz } from '@/lib/contactParser';
import { db } from '@/lib/db';
import { formatLaserParams } from '@/lib/sessionHelpers';

function csvEscape(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [clients, sessions] = await Promise.all([db.listClients(), db.listSessions()]);
  const clientsById = new Map(clients.map((c) => [c.id, c]));

  const header = [
    'Tarix',
    'Saat',
    'Müştəri Kodu',
    'Ad Soyad',
    'Təşkilat (Organization)',
    'Telefon',
    'Seans Növü',
    'Status',
    'Nahiyələr',
    'Qiymət (AZN)',
    'Müddət (dəq)',
    'Lazer Parametrləri',
    'Qeyd',
  ];

  const rows: string[] = [header.map(csvEscape).join(',')];

  for (const s of sessions) {
    const c = clientsById.get(s.client_id);
    const dt = new Date(s.scheduled_at);
    const dateStr = dt.toLocaleDateString('az-AZ', { timeZone: 'Asia/Baku' });
    const timeStr = dt.toLocaleTimeString('az-AZ', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Baku',
    });

    rows.push(
      [
        dateStr,
        timeStr,
        c?.code || '',
        c?.full_name || '',
        c?.organization || '',
        c?.phone ? formatPhoneAz(c.phone) : '',
        s.session_type === 'correction' ? 'Korreksiya' : 'Əsas Seans',
        s.status,
        s.zones.map((z) => z.name).join(' + '),
        Number(s.total_price),
        s.duration_minutes,
        formatLaserParams(s.laser_params).join(' | '),
        s.notes,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  // Seansı olmayan müştəriləri də sona əlavə et ki, bütün baza tam olsun
  const clientsWithSessions = new Set(sessions.map((s) => s.client_id));
  for (const c of clients) {
    if (clientsWithSessions.has(c.id)) continue;
    rows.push(
      ['', '', c.code, c.full_name, c.organization || '', formatPhoneAz(c.phone), 'Seans yoxdur', '', '', 0, 0, '', c.notes]
        .map(csvEscape)
        .join(',')
    );
  }

  const csvContent = '\uFEFF' + rows.join('\r\n');
  const todayStr = new Date().toISOString().slice(0, 10);

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="lazer-studio-backup-${todayStr}.csv"`,
    },
  });
}
