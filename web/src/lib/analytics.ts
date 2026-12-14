import { Client, Session } from './types';

export type StatsPeriod = 'week' | 'month' | 'last_month' | '30d' | 'all';

const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toBakuDate(ms: number): Date {
  return new Date(ms + BAKU_OFFSET_MS);
}

function startOfBakuDayMs(date: Date): number {
  const b = toBakuDate(date.getTime());
  return Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) - BAKU_OFFSET_MS;
}

export function getPeriodRange(
  period: StatsPeriod,
  now: Date = new Date()
): {
  startMs: number;
  endMs: number;
  prevStartMs: number | null;
  prevEndMs: number | null;
  label: string;
} {
  const b = toBakuDate(now.getTime());
  const y = b.getUTCFullYear();
  const m = b.getUTCMonth();
  const d = b.getUTCDate();
  const todayStart = Date.UTC(y, m, d) - BAKU_OFFSET_MS;
  const tomorrowStart = todayStart + MS_PER_DAY;

  if (period === 'week') {
    // Bazar ertəsindən başlayan həftə
    const dayOfWeek = (b.getUTCDay() + 6) % 7;
    const weekStart = todayStart - dayOfWeek * MS_PER_DAY;
    return {
      startMs: weekStart,
      endMs: weekStart + 7 * MS_PER_DAY,
      prevStartMs: weekStart - 7 * MS_PER_DAY,
      prevEndMs: weekStart,
      label: 'Bu həftə',
    };
  }

  if (period === 'month') {
    const monthStart = Date.UTC(y, m, 1) - BAKU_OFFSET_MS;
    const nextMonthStart = Date.UTC(y, m + 1, 1) - BAKU_OFFSET_MS;
    const prevMonthStart = Date.UTC(y, m - 1, 1) - BAKU_OFFSET_MS;
    return {
      startMs: monthStart,
      endMs: nextMonthStart,
      prevStartMs: prevMonthStart,
      prevEndMs: monthStart,
      label: 'Bu ay',
    };
  }

  if (period === 'last_month') {
    const monthStart = Date.UTC(y, m - 1, 1) - BAKU_OFFSET_MS;
    const nextMonthStart = Date.UTC(y, m, 1) - BAKU_OFFSET_MS;
    const prevMonthStart = Date.UTC(y, m - 2, 1) - BAKU_OFFSET_MS;
    return {
      startMs: monthStart,
      endMs: nextMonthStart,
      prevStartMs: prevMonthStart,
      prevEndMs: monthStart,
      label: 'Keçən ay',
    };
  }

  if (period === '30d') {
    const startMs = tomorrowStart - 30 * MS_PER_DAY;
    return {
      startMs,
      endMs: tomorrowStart,
      prevStartMs: startMs - 30 * MS_PER_DAY,
      prevEndMs: startMs,
      label: 'Son 30 gün',
    };
  }

  return {
    startMs: 0,
    endMs: Number.MAX_SAFE_INTEGER,
    prevStartMs: null,
    prevEndMs: null,
    label: 'Bütün vaxt',
  };
}

export interface DormantClientInfo {
  client: Client;
  lastSession: Session | null;
  daysSinceLastVisit: number | null; // null = heç vaxt gəlməyib
  totalSpent: number;
  visitCount: number;
}

export interface ZoneStatItem {
  name: string;
  count: number;
  revenue: number;
}

export interface DailyBarItem {
  label: string;
  revenue: number;
  sessionsCount: number;
}

export interface SalonAnalytics {
  completedRevenue: number;
  prevRevenue: number | null;
  revenueChangePct: number | null;
  scheduledRevenue: number;
  scheduledCount: number;
  completedPaidCount: number;
  completedCorrectionCount: number;
  cancelledCount: number;
  avgTicket: number;
  paidMinutes: number;
  correctionMinutes: number;
  correctionRatePct: number;
  newClientsCount: number;
  returningClientsCount: number;
  zoneStats: ZoneStatItem[];
  dailyBars: DailyBarItem[];
  topClients: { client: Client; totalSpent: number; sessionsCount: number }[];
  dormantClients: DormantClientInfo[];
}

export function computeSalonAnalytics(
  clients: Client[],
  sessions: Session[],
  period: StatsPeriod,
  dormantMinDays: number = 60,
  now: Date = new Date()
): SalonAnalytics {
  const { startMs, endMs, prevStartMs, prevEndMs } = getPeriodRange(period, now);
  const nowMs = now.getTime();
  const todayStart = startOfBakuDayMs(now);

  // Hər müştərinin ilk tamamlanmış əsas/korreksiya seans vaxtını tap (Yeni vs Daimi üçün)
  const firstVisitByClient = new Map<string, number>();
  const allStatsByClient = new Map<
    string,
    { lastSession: Session | null; totalSpent: number; visitCount: number; hasUpcoming: boolean }
  >();

  for (const s of sessions) {
    if (s.status === 'cancelled') continue;
    const t = new Date(s.scheduled_at).getTime();

    const prevEntry = allStatsByClient.get(s.client_id) || {
      lastSession: null,
      totalSpent: 0,
      visitCount: 0,
      hasUpcoming: false,
    };

    if (s.status === 'scheduled' && t >= todayStart) {
      prevEntry.hasUpcoming = true;
    }

    if (s.status === 'completed' || (s.status === 'scheduled' && t < nowMs)) {
      const first = firstVisitByClient.get(s.client_id);
      if (first === undefined || t < first) {
        firstVisitByClient.set(s.client_id, t);
      }
      if (
        !prevEntry.lastSession ||
        t > new Date(prevEntry.lastSession.scheduled_at).getTime()
      ) {
        prevEntry.lastSession = s;
      }
      if (s.status === 'completed') {
        prevEntry.totalSpent += Number(s.total_price);
        prevEntry.visitCount += 1;
      }
    }
    allStatsByClient.set(s.client_id, prevEntry);
  }

  // Seçilən dövrün seansları
  const inPeriod = sessions.filter((s) => {
    const t = new Date(s.scheduled_at).getTime();
    return t >= startMs && t < endMs;
  });

  const completedInPeriod = inPeriod.filter((s) => s.status === 'completed');
  const scheduledInPeriod = inPeriod.filter((s) => s.status === 'scheduled');
  const cancelledInPeriod = inPeriod.filter((s) => s.status === 'cancelled');

  const completedPaid = completedInPeriod.filter((s) => s.session_type === 'main');
  const completedCorrection = completedInPeriod.filter((s) => s.session_type === 'correction');

  const completedRevenue = completedInPeriod.reduce((sum, s) => sum + Number(s.total_price), 0);
  const scheduledRevenue = scheduledInPeriod.reduce((sum, s) => sum + Number(s.total_price), 0);
  const avgTicket =
    completedPaid.length > 0
      ? Math.round(
          completedPaid.reduce((sum, s) => sum + Number(s.total_price), 0) / completedPaid.length
        )
      : 0;

  let prevRevenue: number | null = null;
  let revenueChangePct: number | null = null;
  if (prevStartMs !== null && prevEndMs !== null) {
    prevRevenue = sessions
      .filter((s) => {
        const t = new Date(s.scheduled_at).getTime();
        return s.status === 'completed' && t >= prevStartMs && t < prevEndMs;
      })
      .reduce((sum, s) => sum + Number(s.total_price), 0);

    if (prevRevenue > 0) {
      revenueChangePct = Math.round(((completedRevenue - prevRevenue) / prevRevenue) * 100);
    } else if (completedRevenue > 0) {
      revenueChangePct = 100;
    } else {
      revenueChangePct = 0;
    }
  }

  const paidMinutes = completedPaid.reduce((sum, s) => sum + (s.duration_minutes || 45), 0);
  const correctionMinutes = completedCorrection.reduce(
    (sum, s) => sum + (s.duration_minutes || 20),
    0
  );

  // Korreksiyaya qayıdış faizi
  const correctionRatePct =
    completedPaid.length > 0
      ? Math.min(100, Math.round((completedCorrection.length / completedPaid.length) * 100))
      : 0;

  // Yeni vs Daimi müştərilər (bu dövrdə seansa gələnlər)
  const visitedClientsInPeriod = new Set(completedInPeriod.map((s) => s.client_id));
  let newClientsCount = 0;
  let returningClientsCount = 0;
  for (const cid of visitedClientsInPeriod) {
    const first = firstVisitByClient.get(cid);
    if (first !== undefined && first >= startMs && first < endMs) {
      newClientsCount++;
    } else {
      returningClientsCount++;
    }
  }

  // Nahiyə statistikası (seçilən dövr)
  const zoneMap = new Map<string, ZoneStatItem>();
  for (const s of completedInPeriod) {
    for (const z of s.zones) {
      const key = z.name.trim();
      const item = zoneMap.get(key) || { name: key, count: 0, revenue: 0 };
      item.count += 1;
      item.revenue += s.session_type === 'correction' ? 0 : Number(z.price || 0);
      zoneMap.set(key, item);
    }
  }
  const zoneStats = Array.from(zoneMap.values()).sort((a, b) => b.revenue - a.revenue || b.count - a.count);

  // Son 7 günün mini qrafiki (və ya həftənin günləri)
  const dailyBars: DailyBarItem[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dayStart = todayStart - offset * MS_PER_DAY;
    const dayEnd = dayStart + MS_PER_DAY;
    const dayCompleted = sessions.filter((s) => {
      const t = new Date(s.scheduled_at).getTime();
      return s.status === 'completed' && t >= dayStart && t < dayEnd;
    });
    const label = new Date(dayStart + BAKU_OFFSET_MS).toLocaleDateString('az-AZ', {
      weekday: 'short',
    });
    dailyBars.push({
      label,
      revenue: dayCompleted.reduce((sum, s) => sum + Number(s.total_price), 0),
      sessionsCount: dayCompleted.length,
    });
  }

  // Top müştərilər (bütün vaxt üzrə ümumi xərc)
  const topClients = clients
    .map((client) => {
      const st = allStatsByClient.get(client.id);
      return {
        client,
        totalSpent: st?.totalSpent || 0,
        sessionsCount: st?.visitCount || 0,
      };
    })
    .filter((item) => item.totalSpent > 0)
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 5);

  // Uzun zamandır gəlməyən (və gələcək seansı olmayan) müştərilər
  const dormantClients: DormantClientInfo[] = [];
  for (const client of clients) {
    const st = allStatsByClient.get(client.id);
    if (st?.hasUpcoming) continue;

    if (!st?.lastSession) {
      if (dormantMinDays === 0) {
        dormantClients.push({
          client,
          lastSession: null,
          daysSinceLastVisit: null,
          totalSpent: 0,
          visitCount: 0,
        });
      }
      continue;
    }

    const lastDayMs = startOfBakuDayMs(new Date(st.lastSession.scheduled_at));
    const daysSince = Math.max(0, Math.floor((todayStart - lastDayMs) / MS_PER_DAY));
    if (daysSince >= dormantMinDays && dormantMinDays > 0) {
      dormantClients.push({
        client,
        lastSession: st.lastSession,
        daysSinceLastVisit: daysSince,
        totalSpent: st.totalSpent,
        visitCount: st.visitCount,
      });
    }
  }

  dormantClients.sort(
    (a, b) => (b.daysSinceLastVisit ?? 9999) - (a.daysSinceLastVisit ?? 9999)
  );

  return {
    completedRevenue,
    prevRevenue,
    revenueChangePct,
    scheduledRevenue,
    scheduledCount: scheduledInPeriod.length,
    completedPaidCount: completedPaid.length,
    completedCorrectionCount: completedCorrection.length,
    cancelledCount: cancelledInPeriod.length,
    avgTicket,
    paidMinutes,
    correctionMinutes,
    correctionRatePct,
    newClientsCount,
    returningClientsCount,
    zoneStats,
    dailyBars,
    topClients,
    dormantClients,
  };
}
