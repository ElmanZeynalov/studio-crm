'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Crown,
  MessageCircle,
  Send,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserX,
} from 'lucide-react';
import { computeSalonAnalytics, StatsPeriod } from '@/lib/analytics';
import { formatWhatsappUrl } from '@/lib/contactParser';
import { Client, Session } from '@/lib/types';

interface StatsViewProps {
  clients: Client[];
  sessions: Session[];
  onSelectClient: (client: Client) => void;
  onSendBroadcastToClients: (clientIds: string[], suggestedMessage: string) => void;
}

const PERIOD_OPTIONS: { key: StatsPeriod; label: string }[] = [
  { key: 'month', label: 'Bu ay' },
  { key: 'week', label: 'Bu həftə' },
  { key: 'last_month', label: 'Keçən ay' },
  { key: '30d', label: 'Son 30 gün' },
  { key: 'all', label: 'Bütün vaxt' },
];

const DORMANT_THRESHOLDS = [
  { days: 60, label: '60+ gün' },
  { days: 90, label: '90+ gün' },
  { days: 30, label: '30+ gün' },
  { days: 0, label: 'Heç gəlməyib' },
];

export function StatsView({
  clients,
  sessions,
  onSelectClient,
  onSendBroadcastToClients,
}: StatsViewProps) {
  const [period, setPeriod] = useState<StatsPeriod>('month');
  const [dormantDays, setDormantDays] = useState<number>(60);
  const [zoneSortMode, setZoneSortMode] = useState<'revenue' | 'count'>('revenue');

  const analytics = useMemo(
    () => computeSalonAnalytics(clients, sessions, period, dormantDays),
    [clients, sessions, period, dormantDays]
  );

  const sortedZones = useMemo(() => {
    const copy = [...analytics.zoneStats];
    if (zoneSortMode === 'count') {
      copy.sort((a, b) => b.count - a.count || b.revenue - a.revenue);
    }
    return copy;
  }, [analytics.zoneStats, zoneSortMode]);

  const maxZoneValue = useMemo(() => {
    if (sortedZones.length === 0) return 1;
    return Math.max(
      1,
      ...sortedZones.map((z) => (zoneSortMode === 'revenue' ? z.revenue : z.count))
    );
  }, [sortedZones, zoneSortMode]);

  const maxDailyBar = useMemo(
    () => Math.max(1, ...analytics.dailyBars.map((b) => b.revenue)),
    [analytics.dailyBars]
  );

  const totalWorkMinutes = analytics.paidMinutes + analytics.correctionMinutes;
  const paidTimePct =
    totalWorkMinutes > 0 ? Math.round((analytics.paidMinutes / totalWorkMinutes) * 100) : 100;

  const formatHoursMins = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} dəq`;
    return m > 0 ? `${h} s ${m} dəq` : `${h} saat`;
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#17201C]">Statistika</h1>
        <p className="text-xs text-[#646E68]">Gəlir, nahiyələr və geri dönməyən müştərilər</p>
      </div>

      {/* Dövr seçici */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setPeriod(opt.key)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition ${
              period === opt.key
                ? 'bg-[#1E2925] text-white'
                : 'bg-white text-[#646E68] border border-[#E8E2D9]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* 1. Əsas Gəlir Kartı */}
      <section className="p-5 rounded-[26px] bg-[#1E2925] text-white space-y-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-[#E8C7A1] font-medium">Tamamlanmış Gəlir</p>
            <p className="text-3xl font-bold font-mono mt-1">
              {analytics.completedRevenue} <span className="text-lg font-sans">AZN</span>
            </p>
          </div>

          {analytics.revenueChangePct !== null && (
            <span
              className={`inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                analytics.revenueChangePct >= 0
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : 'bg-rose-500/20 text-rose-200'
              }`}
            >
              {analytics.revenueChangePct >= 0 ? (
                <ArrowUpRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowDownRight className="w-3.5 h-3.5" />
              )}
              {analytics.revenueChangePct >= 0 ? '+' : ''}
              {analytics.revenueChangePct}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/15">
          <div>
            <p className="text-[11px] text-white/65">Planlı gəlir</p>
            <p className="font-mono text-sm font-bold text-[#E8C7A1] mt-0.5">
              {analytics.scheduledRevenue} ₼
            </p>
          </div>
          <div>
            <p className="text-[11px] text-white/65">Orta çek</p>
            <p className="font-mono text-sm font-bold mt-0.5">{analytics.avgTicket} ₼</p>
          </div>
          <div>
            <p className="text-[11px] text-white/65">Ödənişli seans</p>
            <p className="font-mono text-sm font-bold mt-0.5">{analytics.completedPaidCount}</p>
          </div>
        </div>
      </section>

      {/* Son 7 günün mini qrafiki */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-[#17201C] flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-[#B88655]" />
            Son 7 Günün Gəliri
          </h2>
          <span className="text-[11px] text-[#646E68]">Günlük AZN</span>
        </div>

        <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
          {analytics.dailyBars.map((bar, idx) => {
            const heightPct = bar.revenue > 0 ? Math.max(12, Math.round((bar.revenue / maxDailyBar) * 100)) : 4;
            return (
              <div key={`${bar.label}-${idx}`} className="flex flex-col items-center h-full justify-end gap-1">
                <span className="text-[10px] font-mono text-[#646E68]">
                  {bar.revenue > 0 ? `${bar.revenue}` : ''}
                </span>
                <div className="w-full flex-1 flex items-end">
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t-lg transition-all ${
                      bar.revenue > 0 ? 'bg-[#1E2925]' : 'bg-[#F3EFE9]'
                    }`}
                  />
                </div>
                <span className="text-[10px] font-semibold text-[#646E68] uppercase">
                  {bar.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Uzun Zamandır Gəlməyən Müştərilər */}
      <section className="p-4 rounded-2xl bg-white border border-[#EED9BF] space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-1.5">
              <UserX className="w-4 h-4 text-[#B88655]" />
              Gəlməyən Müştərilər
            </h2>
            <p className="text-[11px] text-[#646E68] mt-0.5">
              Gələcək seansı olmayan və uzun müddətdir yazılmayanlar
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#FBF4EB] text-[#8E6234] font-mono text-xs font-bold shrink-0">
            {analytics.dormantClients.length} nəfər
          </span>
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {DORMANT_THRESHOLDS.map((t) => (
            <button
              key={t.days}
              type="button"
              onClick={() => setDormantDays(t.days)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition min-block-size-0 ${
                dormantDays === t.days
                  ? 'bg-[#B88655] text-white'
                  : 'bg-[#FAF8F5] text-[#646E68] border border-[#E8E2D9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {analytics.dormantClients.length === 0 ? (
          <p className="text-xs text-[#646E68] bg-[#FAF8F5] p-3 rounded-xl">
            Bu filtrə uyğun gəlməyən müştəri yoxdur.
          </p>
        ) : (
          <>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {analytics.dormantClients.map((item) => {
                const displayName = item.client.full_name || item.client.code;
                const inviteText =
                  item.daysSinceLastVisit !== null
                    ? `Salam, ${displayName}! Son lazer epilyasiya seansınızdan ${item.daysSinceLastVisit} gün keçdi. Növbəti seans üçün uyğun vaxt təyin edəkmi?`
                    : `Salam, ${displayName}! Lazer epilyasiya seansı üçün uyğun vaxt təyin etmək istəyirsinizsə bizə yazın.`;

                return (
                  <div
                    key={item.client.id}
                    className="p-3 rounded-2xl bg-[#FAF8F5] border border-[#E8E2D9] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectClient(item.client)}
                      className="text-left min-w-0 flex-1 min-block-size-0"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#E9EFEA] text-[#1E2925]">
                          {item.client.code}
                        </span>
                        <span className="font-semibold text-sm text-[#17201C] truncate">
                          {item.client.full_name || 'Adsız'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#646E68] mt-1 truncate">
                        {item.daysSinceLastVisit !== null ? (
                          <>
                            <strong className="text-[#8E6234]">
                              {item.daysSinceLastVisit} gün əvvəl
                            </strong>{' '}
                            •{' '}
                            {item.lastSession?.zones.map((z) => z.name).join(', ') || 'Seans'}
                          </>
                        ) : (
                          'Hələ heç bir seansı yoxdur'
                        )}
                      </p>
                    </button>

                    <a
                      href={formatWhatsappUrl(item.client.phone, inviteText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="WhatsApp yaz"
                      className="w-10 h-10 rounded-xl bg-[#1E2925] text-[#E8C7A1] flex items-center justify-center shrink-0 active:scale-95 transition"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                onSendBroadcastToClients(
                  analytics.dormantClients.map((d) => d.client.id),
                  'Salam, {{ad}}! Uzun müddətdir görüşmürük. Növbəti lazer epilyasiya seansınız üçün uyğun vaxt təyin etmək istəyirsinizsə yazın.'
                )
              }
              className="w-full py-3 rounded-2xl bg-[#1E2925] text-white text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <Send className="w-3.5 h-3.5 text-[#E8C7A1]" />
              Bu {analytics.dormantClients.length} Müştəriyə Toplu Mesaj Yaz
            </button>
          </>
        )}
      </section>

      {/* 3. Korreksiya & İş Vaxtı Balansı */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <h2 className="text-[14px] font-bold text-[#17201C] flex items-center gap-1.5">
          <Clock className="w-4 h-4 text-[#B88655]" />
          Korreksiya və Vaxt Balansı
        </h2>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#F3EFE9]">
            <p className="text-[10px] text-[#646E68]">Korreksiya faizi</p>
            <p className="font-mono text-base font-bold text-[#17201C] mt-0.5">
              {analytics.correctionRatePct}%
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#F3EFE9]">
            <p className="text-[10px] text-[#646E68]">Pulsuz korreksiya</p>
            <p className="font-mono text-base font-bold text-[#B88655] mt-0.5">
              {analytics.completedCorrectionCount} seans
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#F3EFE9]">
            <p className="text-[10px] text-[#646E68]">Ləğv edilən</p>
            <p className="font-mono text-base font-bold text-rose-600 mt-0.5">
              {analytics.cancelledCount}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-[#646E68]">
            <span>Ödənişli iş: {formatHoursMins(analytics.paidMinutes)} ({paidTimePct}%)</span>
            <span>Korreksiya: {formatHoursMins(analytics.correctionMinutes)}</span>
          </div>
          <div className="h-2.5 rounded-full bg-[#FBF4EB] overflow-hidden flex">
            <div
              style={{ width: `${paidTimePct}%` }}
              className="h-full bg-[#1E2925] rounded-full"
            />
          </div>
        </div>
      </section>

      {/* 4. Nahiyələr üzrə Analiz */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-[#17201C] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#B88655]" />
            Nahiyələr üzrə Analiz
          </h2>
          <div className="flex p-0.5 rounded-xl bg-[#F3EFE9]">
            <button
              type="button"
              onClick={() => setZoneSortMode('revenue')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold min-block-size-0 ${
                zoneSortMode === 'revenue' ? 'bg-white text-[#17201C] shadow-xs' : 'text-[#646E68]'
              }`}
            >
              AZN
            </button>
            <button
              type="button"
              onClick={() => setZoneSortMode('count')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold min-block-size-0 ${
                zoneSortMode === 'count' ? 'bg-white text-[#17201C] shadow-xs' : 'text-[#646E68]'
              }`}
            >
              Say
            </button>
          </div>
        </div>

        {sortedZones.length === 0 ? (
          <p className="text-xs text-[#646E68]">Bu dövrdə tamamlanmış seans yoxdur.</p>
        ) : (
          <div className="space-y-2.5">
            {sortedZones.map((z) => {
              const val = zoneSortMode === 'revenue' ? z.revenue : z.count;
              const widthPct = Math.max(6, Math.round((val / maxZoneValue) * 100));
              return (
                <div key={z.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-[#17201C]">{z.name}</span>
                    <span className="font-mono text-[#646E68]">
                      {z.count} seans • <strong className="text-[#17201C]">{z.revenue} ₼</strong>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F3EFE9] overflow-hidden">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full bg-[#B88655] rounded-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Yeni vs Daimi & Top Müştərilər */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-[#17201C] flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-[#B88655]" />
            Müştəri Sədaqəti
          </h2>
          <div className="flex gap-2 text-xs">
            <span className="px-2 py-0.5 rounded-lg bg-[#E9EFEA] text-[#1E2925] font-semibold">
              Yeni: {analytics.newClientsCount}
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-[#FBF4EB] text-[#8E6234] font-semibold">
              Daimi: {analytics.returningClientsCount}
            </span>
          </div>
        </div>

        {analytics.topClients.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[#F3EFE9]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#646E68] flex items-center gap-1">
              <Crown className="w-3.5 h-3.5 text-[#B88655]" /> Ən Çox Gəlir Gətirən Müştərilər
            </p>
            <div className="space-y-1.5">
              {analytics.topClients.map((entry, idx) => (
                <button
                  key={entry.client.id}
                  type="button"
                  onClick={() => onSelectClient(entry.client)}
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF8F5] flex items-center justify-between text-xs hover:bg-[#F3EFE9] transition min-block-size-0"
                >
                  <span className="truncate">
                    <span className="font-mono font-bold text-[#B88655] mr-1.5">#{idx + 1}</span>
                    <span className="font-mono font-semibold text-[#1E2925] mr-1.5">
                      {entry.client.code}
                    </span>
                    <span className="font-medium text-[#17201C]">
                      {entry.client.full_name || 'Adsız'}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-[#17201C] shrink-0 ml-2">
                    {entry.totalSpent} ₼ ({entry.sessionsCount})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
