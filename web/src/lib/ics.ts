import { formatPhoneAz } from './contactParser';
import { Client, Session } from './types';

function formatIcsDateUtc(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function buildVevent(session: Session, client: Client | undefined, salonName: string): string {
  const start = new Date(session.scheduled_at);
  const end = new Date(start.getTime() + (session.duration_minutes || 45) * 60 * 1000);
  const clientLabel = client
    ? `${client.code}${client.full_name ? ` ${client.full_name}` : ''}`
    : 'Müştəri';
  const typeLabel = session.session_type === 'correction' ? 'Korreksiya' : 'Lazer Seans';
  const summary = `${typeLabel}: ${clientLabel}`;
  const zonesList = session.zones.map((z) => z.name).join(', ');
  const descLines = [
    `Müştəri: ${clientLabel}`,
    client?.phone ? `Telefon: ${formatPhoneAz(client.phone)}` : '',
    zonesList ? `Nahiyələr: ${zonesList}` : '',
    `Qiymət: ${Number(session.total_price).toFixed(0)} AZN`,
    session.notes ? `Qeyd: ${session.notes}` : '',
    `Salon: ${salonName}`,
  ]
    .filter(Boolean)
    .join('\n');

  const updatedMs = new Date(session.updated_at || session.created_at).getTime();
  const sequence = Number.isFinite(updatedMs) ? Math.floor(updatedMs / 1000) : 0;

  return [
    'BEGIN:VEVENT',
    `UID:session-${session.id}@lazerstudio`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${formatIcsDateUtc(session.updated_at || session.created_at)}`,
    `DTSTART:${formatIcsDateUtc(start.toISOString())}`,
    `DTEND:${formatIcsDateUtc(end.toISOString())}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descLines)}`,
    `STATUS:${session.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(summary)}`,
    'END:VALARM',
    'END:VEVENT',
  ].join('\r\n');
}

export function buildIcsFeed(
  sessions: Session[],
  clientsById: Map<string, Client>,
  salonName: string
): string {
  const cutoffCancelledMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const relevantEvents = sessions
    .filter((s) => {
      if (s.status !== 'cancelled') return true;
      return new Date(s.scheduled_at).getTime() >= cutoffCancelledMs;
    })
    .map((s) => buildVevent(s, clientsById.get(s.client_id), salonName));

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lazer Studio CRM//AZ//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(salonName)}`,
    'X-WR-TIMEZONE:Asia/Baku',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
    ...relevantEvents,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function buildSingleSessionIcs(
  session: Session,
  client: Client | undefined,
  salonName: string
): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lazer Studio CRM//AZ//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    buildVevent(session, client, salonName),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
