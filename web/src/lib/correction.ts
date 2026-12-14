import { CorrectionSummary, Session } from './types';

const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;

function toBakuDayStamp(dateInput: string | Date): number {
  const ms = typeof dateInput === 'string' ? new Date(dateInput).getTime() : dateInput.getTime();
  const bakuDate = new Date(ms + BAKU_OFFSET_MS);
  return Date.UTC(bakuDate.getUTCFullYear(), bakuDate.getUTCMonth(), bakuDate.getUTCDate());
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function addDaysIso(isoDate: string, days: number, setHourBaku?: number): string {
  const baseMs = new Date(isoDate).getTime();
  const target = new Date(baseMs + days * MS_PER_DAY);
  if (setHourBaku !== undefined) {
    const baku = new Date(target.getTime() + BAKU_OFFSET_MS);
    const utcMs =
      Date.UTC(baku.getUTCFullYear(), baku.getUTCMonth(), baku.getUTCDate(), setHourBaku, 0, 0) -
      BAKU_OFFSET_MS;
    return new Date(utcMs).toISOString();
  }
  return target.toISOString();
}

export function computeCorrectionStatus(
  clientSessions: Session[],
  now: Date = new Date()
): CorrectionSummary {
  const activeSessions = clientSessions
    .filter((s) => s.status !== 'cancelled')
    .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());

  const mainSession = activeSessions.find((s) => s.session_type === 'main') || null;
  if (!mainSession) {
    return {
      state: 'none',
      daysLeft: 0,
      daysElapsed: 0,
      mainSession: null,
      correctionSession: null,
      deadlineIso: null,
    };
  }

  const mainTime = new Date(mainSession.scheduled_at).getTime();
  const deadlineIso = mainSession.correction_deadline || addDaysIso(mainSession.scheduled_at, 14);
  const deadlineTime = new Date(deadlineIso).getTime();

  const correctionSession =
    activeSessions.find(
      (s) =>
        s.session_type === 'correction' &&
        (s.parent_session_id === mainSession.id ||
          (new Date(s.scheduled_at).getTime() >= mainTime &&
            new Date(s.scheduled_at).getTime() <= deadlineTime + MS_PER_DAY))
    ) || null;

  const daysElapsed = Math.floor((toBakuDayStamp(now) - toBakuDayStamp(mainSession.scheduled_at)) / MS_PER_DAY);
  const daysLeft = 14 - daysElapsed;

  if (correctionSession) {
    return {
      state: correctionSession.status === 'completed' ? 'correction_done' : 'correction_scheduled',
      daysLeft: Math.max(0, daysLeft),
      daysElapsed: Math.max(0, daysElapsed),
      mainSession,
      correctionSession,
      deadlineIso,
    };
  }

  if (daysLeft < 0) {
    return {
      state: 'expired',
      daysLeft,
      daysElapsed,
      mainSession,
      correctionSession: null,
      deadlineIso,
    };
  }

  let state: CorrectionSummary['state'] = 'active';
  if (daysElapsed === 10) state = 'day10';
  else if (daysElapsed === 13) state = 'day13';
  else if (daysLeft === 0) state = 'last_day';

  return {
    state,
    daysLeft,
    daysElapsed: Math.max(0, daysElapsed),
    mainSession,
    correctionSession: null,
    deadlineIso,
  };
}
