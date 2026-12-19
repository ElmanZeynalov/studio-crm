import { Client, LaserParams, Session } from './types';

export interface SessionConflict {
  session: Session;
  client: Client | undefined;
  startTimeLabel: string;
  endTimeLabel: string;
}

/**
 * Seçilən vaxt aralığı ilə toqquşan (ləğv edilməmiş) seansları tapır.
 */
export function findSessionConflicts(
  sessions: Session[],
  clientsById: Map<string, Client>,
  scheduledAtIso: string,
  durationMinutes: number,
  excludeSessionId?: string
): SessionConflict[] {
  const startMs = new Date(scheduledAtIso).getTime();
  if (Number.isNaN(startMs)) return [];
  const endMs = startMs + Math.max(10, durationMinutes) * 60000;

  const fmt = (ms: number) =>
    new Date(ms).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' });

  const conflicts: SessionConflict[] = [];
  for (const s of sessions) {
    if (s.status === 'cancelled') continue;
    if (excludeSessionId && s.id === excludeSessionId) continue;
    const sStart = new Date(s.scheduled_at).getTime();
    const sEnd = sStart + (s.duration_minutes || 45) * 60000;
    if (startMs < sEnd && endMs > sStart) {
      conflicts.push({
        session: s,
        client: clientsById.get(s.client_id),
        startTimeLabel: fmt(sStart),
        endTimeLabel: fmt(sEnd),
      });
    }
  }

  return conflicts.sort(
    (a, b) =>
      new Date(a.session.scheduled_at).getTime() - new Date(b.session.scheduled_at).getTime()
  );
}

/**
 * Hər müştərinin ləğv edilməmiş əsas seanslarına xronoloji #1, #2, #3... nömrəsi verir.
 */
export function getMainSessionNumbersMap(sessions: Session[]): Map<string, number> {
  const byClient = new Map<string, Session[]>();
  for (const s of sessions) {
    if (s.status === 'cancelled' || s.session_type !== 'main') continue;
    const arr = byClient.get(s.client_id) || [];
    arr.push(s);
    byClient.set(s.client_id, arr);
  }

  const map = new Map<string, number>();
  for (const list of byClient.values()) {
    list.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
    list.forEach((s, idx) => map.set(s.id, idx + 1));
  }
  return map;
}

export function getClientMainSessionCount(sessions: Session[], clientId: string): number {
  return sessions.filter(
    (s) => s.client_id === clientId && s.status !== 'cancelled' && s.session_type === 'main'
  ).length;
}

export function hasLaserParams(params?: LaserParams | null): boolean {
  if (!params) return false;
  return Boolean(
    params.power_j?.trim() ||
      params.frequency_hz?.trim() ||
      params.pulse_ms?.trim() ||
      params.skin_type?.trim()
  );
}

export function formatLaserParams(params?: LaserParams | null): string[] {
  if (!params) return [];
  const tags: string[] = [];
  if (params.power_j?.trim()) tags.push(`${params.power_j.trim()} J`);
  if (params.frequency_hz?.trim()) tags.push(`${params.frequency_hz.trim()} Hz`);
  if (params.pulse_ms?.trim()) tags.push(`${params.pulse_ms.trim()} ms`);
  if (params.skin_type?.trim()) tags.push(`Tip ${params.skin_type.trim()}`);
  return tags;
}

export function getLastLaserParamsForClient(
  sessions: Session[],
  clientId: string
): LaserParams | null {
  const sorted = sessions
    .filter((s) => s.client_id === clientId && s.status !== 'cancelled' && hasLaserParams(s.laser_params))
    .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
  return sorted[0]?.laser_params || null;
}
