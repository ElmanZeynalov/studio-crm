'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  StopCircle,
} from 'lucide-react';
import { computeSalonAnalytics } from '@/lib/analytics';
import { formatPhoneAz } from '@/lib/contactParser';
import { computeCorrectionStatus } from '@/lib/correction';
import { AppSettings, Client, Session, WhatsappJob } from '@/lib/types';

interface BroadcastViewProps {
  clients: Client[];
  sessions: Session[];
  jobs: WhatsappJob[];
  settings: AppSettings;
  gatewayConfigured: boolean;
  initialAudienceIds?: string[] | null;
  initialMessage?: string | null;
  onSelectClient: (client: Client) => void;
  onRefreshAll: () => Promise<void>;
}

interface GatewayDiagnostics {
  gatewayConfigured: boolean;
  wa_status: string;
  wa_phone: string | null;
  gatewayError: string | null;
  gatewayLive: {
    status?: string;
    phone?: string | null;
    processingQueue?: boolean;
    autoPausedReason?: string | null;
    quietHoursActive?: boolean;
    quietHoursWindow?: string;
    lastError?: string | null;
    lastRunAt?: string | null;
    recentLogs?: string[];
  } | null;
}

type AudienceMode = 'all' | 'dormant_60' | 'non_active_correction' | 'custom';

const AVG_MSG_SECONDS = 75;
const BAKU_OFFSET_MS = 4 * 3600 * 1000;

function formatClockSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const rem = safe % 86400;
  const h = Math.floor(rem / 3600);
  const m = Math.floor((rem % 3600) / 60);
  const s = rem % 60;
  const hhmmss = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return days > 0 ? `${days}g ${hhmmss}` : hhmmss;
}

function formatDurationSummary(totalSeconds: number): string {
  const totalMins = Math.max(1, Math.round(totalSeconds / 60));
  if (totalMins < 60) return `${totalMins} dəq`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m > 0 ? `${h} saat ${m} dəq` : `${h} saat`;
}

function formatBakuEtaTime(nowMs: number, finishMs: number): string {
  const nowBaku = new Date(nowMs + BAKU_OFFSET_MS);
  const endBaku = new Date(finishMs + BAKU_OFFSET_MS);
  const nowDayStart = Date.UTC(
    nowBaku.getUTCFullYear(),
    nowBaku.getUTCMonth(),
    nowBaku.getUTCDate()
  );
  const endDayStart = Date.UTC(
    endBaku.getUTCFullYear(),
    endBaku.getUTCMonth(),
    endBaku.getUTCDate()
  );
  const diffDays = Math.round((endDayStart - nowDayStart) / 86400_000);
  const hh = String(endBaku.getUTCHours()).padStart(2, '0');
  const mm = String(endBaku.getUTCMinutes()).padStart(2, '0');
  if (diffDays === 0) return `Bu gün ${hh}:${mm}`;
  if (diffDays === 1) return `Sabah ${hh}:${mm}`;
  const dd = String(endBaku.getUTCDate()).padStart(2, '0');
  const mo = String(endBaku.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}.${mo} ${hh}:${mm}`;
}

function computeBroadcastEta(
  nowMs: number,
  queuedCount: number,
  latestSentAtMs: number,
  quietPaused: boolean,
  autoPaused: boolean
): {
  countdownText: string;
  etaLabel: string;
  activeDurationLabel: string;
} | null {
  if (queuedCount <= 0 || nowMs <= 0) return null;

  const elapsedSinceLastMs = latestSentAtMs > 0 ? Math.max(0, nowMs - latestSentAtMs) : 0;
  let currentMsgWaitSec = 0;
  if (autoPaused || quietPaused) {
    currentMsgWaitSec = AVG_MSG_SECONDS;
  } else if (latestSentAtMs > 0 && elapsedSinceLastMs < AVG_MSG_SECONDS * 1000) {
    currentMsgWaitSec = Math.max(1, AVG_MSG_SECONDS - Math.floor(elapsedSinceLastMs / 1000));
  }

  const activeSeconds = Math.max(
    10,
    (queuedCount - 1) * AVG_MSG_SECONDS + currentMsgWaitSec
  );

  let remMs = activeSeconds * 1000;
  let curMs = nowMs;
  for (let step = 0; step < 14 && remMs > 0; step++) {
    const b = new Date(curMs + BAKU_OFFSET_MS);
    const h = b.getUTCHours();
    const m = b.getUTCMinutes();
    const s = b.getUTCSeconds();
    const ms = b.getUTCMilliseconds();
    if (h < 9) {
      curMs += (9 - h) * 3600_000 - m * 60_000 - s * 1000 - ms;
    } else {
      const toMidnightMs = (24 - h) * 3600_000 - m * 60_000 - s * 1000 - ms;
      if (remMs <= toMidnightMs) {
        curMs += remMs;
        remMs = 0;
      } else {
        remMs -= toMidnightMs;
        curMs += toMidnightMs;
      }
    }
  }

  const wallSecondsLeft = Math.max(0, Math.round((curMs - nowMs) / 1000));
  return {
    countdownText: formatClockSeconds(wallSecondsLeft),
    etaLabel: formatBakuEtaTime(nowMs, curMs),
    activeDurationLabel: formatDurationSummary(activeSeconds),
  };
}

function formatPersonalizedMessage(template: string, client: Client): string {
  const displayName = client.full_name?.trim() || client.code;
  return template
    .replace(/\{\{ad\}\}/gi, displayName)
    .replace(/\{\{kod\}\}/gi, client.code);
}

export function BroadcastView({
  clients,
  sessions,
  jobs,
  settings,
  gatewayConfigured,
  initialAudienceIds,
  initialMessage,
  onSelectClient,
  onRefreshAll,
}: BroadcastViewProps) {
  const [audience, setAudience] = useState<AudienceMode>(
    initialAudienceIds && initialAudienceIds.length > 0 ? 'custom' : 'all'
  );
  const [customIds, setCustomIds] = useState<string[]>(initialAudienceIds || []);
  const [customSearch, setCustomSearch] = useState('');
  const [message, setMessage] = useState(
    initialMessage ||
      'Salam, {{ad}}! Bayram kampaniyamız başladı — bütün nahiyələrdə xüsusi endirimlərdən yararlanmaq üçün yazın.'
  );
  const [sending, setSending] = useState(false);
  const [probing, setProbing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [gatewayDebug, setGatewayDebug] = useState<GatewayDiagnostics | null>(null);
  const liveWaStatus = gatewayDebug?.gatewayLive?.status || settings.wa_status;
  const gatewayConnected = gatewayConfigured && liveWaStatus === 'connected';
  const [historyFilter, setHistoryFilter] = useState<'all' | 'sent' | 'failed' | 'queued'>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  const clientsById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const clientsByPhoneDigits = useMemo(() => {
    const map = new Map<string, Client>();
    for (const c of clients) {
      const digits = c.phone.replace(/\D/g, '');
      if (digits) map.set(digits, c);
    }
    return map;
  }, [clients]);

  const dormantTwoMonthsClients = useMemo(
    () => computeSalonAnalytics(clients, sessions, 'all', 60).dormantClients,
    [clients, sessions]
  );

  const nonActiveCorrectionClients = useMemo(() => {
    const now = new Date();
    return clients.filter((c) => {
      const cs = sessions.filter((s) => s.client_id === c.id);
      const summary = computeCorrectionStatus(cs, now);
      return (
        summary.state === 'none' ||
        summary.state === 'expired' ||
        summary.state === 'correction_done'
      );
    });
  }, [clients, sessions]);

  const targetClients = useMemo(() => {
    if (audience === 'all') return clients;
    if (audience === 'dormant_60') return dormantTwoMonthsClients.map((d) => d.client);
    if (audience === 'non_active_correction') return nonActiveCorrectionClients;
    const set = new Set(customIds);
    return clients.filter((c) => set.has(c.id));
  }, [audience, clients, dormantTwoMonthsClients, nonActiveCorrectionClients, customIds]);

  const allBroadcastJobs = useMemo(
    () =>
      jobs.filter(
        (j) => (j.kind === 'broadcast' || j.kind === 'manual') && j.status !== 'cancelled'
      ),
    [jobs]
  );

  const queuedCount = allBroadcastJobs.filter(
    (j) => j.status === 'queued' || j.status === 'pending'
  ).length;
  const sentCount = allBroadcastJobs.filter((j) => j.status === 'sent').length;
  const failedCount = allBroadcastJobs.filter((j) => j.status === 'failed').length;
  const totalCount = sentCount + failedCount + queuedCount;
  const completedCount = sentCount + failedCount;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const latestSentAtMs = useMemo(() => {
    let maxMs = 0;
    for (const j of allBroadcastJobs) {
      if (j.status === 'sent' && j.sent_at) {
        const t = new Date(j.sent_at).getTime();
        if (Number.isFinite(t) && t > maxMs) maxMs = t;
      }
    }
    return maxMs;
  }, [allBroadcastJobs]);

  // Əvvəlcə son tamamlananları (Göndərildi/Xəta), sonra növbədəkiləri göstər
  const sortedBroadcastJobs = useMemo(() => {
    const rank = (s: WhatsappJob['status']) =>
      s === 'sent' ? 0 : s === 'failed' ? 1 : s === 'queued' || s === 'pending' ? 2 : 3;
    return [...allBroadcastJobs].sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      const ta = new Date(a.sent_at || a.created_at).getTime();
      const tb = new Date(b.sent_at || b.created_at).getTime();
      return tb - ta;
    });
  }, [allBroadcastJobs]);

  const filteredHistoryJobs = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return sortedBroadcastJobs.filter((job) => {
      if (historyFilter === 'sent' && job.status !== 'sent') return false;
      if (historyFilter === 'failed' && job.status !== 'failed') return false;
      if (
        historyFilter === 'queued' &&
        job.status !== 'queued' &&
        job.status !== 'pending'
      ) {
        return false;
      }
      if (!q) return true;
      const client =
        (job.client_id ? clientsById.get(job.client_id) : undefined) ||
        clientsByPhoneDigits.get(job.phone.replace(/\D/g, ''));
      return (
        job.phone.toLowerCase().includes(q) ||
        formatPhoneAz(job.phone).toLowerCase().includes(q) ||
        (qDigits.length >= 3 && job.phone.replace(/\D/g, '').includes(qDigits)) ||
        (client?.code || '').toLowerCase().includes(q) ||
        (client?.full_name || '').toLowerCase().includes(q) ||
        (client?.organization || '').toLowerCase().includes(q)
      );
    });
  }, [sortedBroadcastJobs, historyFilter, historySearch, clientsById, clientsByPhoneDigits]);

  const visibleHistoryJobs = useMemo(
    () => (showAllHistory ? filteredHistoryJobs : filteredHistoryJobs.slice(0, 30)),
    [filteredHistoryJobs, showAllHistory]
  );

  const fetchGatewayDiagnostics = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp', { cache: 'no-store' });
      const data = (await res.json()) as GatewayDiagnostics;
      setGatewayDebug(data);
      if (data.gatewayError || data.gatewayLive?.lastError) {
        console.error('[WhatsApp Gateway Xəta]', {
          gatewayConfigured: data.gatewayConfigured,
          wa_status: data.wa_status,
          gatewayError: data.gatewayError,
          liveLastError: data.gatewayLive?.lastError,
          liveStatus: data.gatewayLive?.status,
          recentLogs: data.gatewayLive?.recentLogs,
        });
      } else {
        console.info('[WhatsApp Gateway Debug]', {
          gatewayConfigured: data.gatewayConfigured,
          wa_status: data.wa_status,
          liveStatus: data.gatewayLive?.status,
          phone: data.gatewayLive?.phone || data.wa_phone,
          processingQueue: data.gatewayLive?.processingQueue,
          lastRunAt: data.gatewayLive?.lastRunAt,
          recentLogs: data.gatewayLive?.recentLogs,
        });
      }
    } catch (err) {
      console.error('[WhatsApp Gateway Debug] /api/whatsapp xətası:', err);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchGatewayDiagnostics();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchGatewayDiagnostics]);

  useEffect(() => {
    const failed = allBroadcastJobs.filter((j) => j.status === 'failed');
    if (failed.length > 0) {
      console.warn(
        '[WhatsApp Uğursuz Mesajlar]',
        failed.slice(0, 10).map((f) => ({
          phone: f.phone,
          error: f.error_message,
          created_at: f.created_at,
        }))
      );
    }
  }, [allBroadcastJobs]);

  useEffect(() => {
    if (queuedCount === 0) return;
    const timer = setInterval(() => {
      void onRefreshAll();
      void fetchGatewayDiagnostics();
    }, 5000);
    return () => clearInterval(timer);
  }, [queuedCount, onRefreshAll, fetchGatewayDiagnostics]);

  useEffect(() => {
    if (queuedCount === 0) return;
    const init = setTimeout(() => setNowMs(Date.now()), 0);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearTimeout(init);
      clearInterval(tick);
    };
  }, [queuedCount]);

  const broadcastEta = useMemo(
    () =>
      computeBroadcastEta(
        nowMs,
        queuedCount,
        latestSentAtMs,
        Boolean(gatewayDebug?.gatewayLive?.quietHoursActive),
        Boolean(gatewayDebug?.gatewayLive?.autoPausedReason)
      ),
    [
      nowMs,
      queuedCount,
      latestSentAtMs,
      gatewayDebug?.gatewayLive?.quietHoursActive,
      gatewayDebug?.gatewayLive?.autoPausedReason,
    ]
  );

  const previewSample = useMemo(() => {
    const sample = targetClients[0] || clients[0];
    if (!sample) return message;
    return formatPersonalizedMessage(message, sample);
  }, [message, targetClients, clients]);

  const estimatedDurationLabel = useMemo(() => {
    if (targetClients.length <= 1) return '';
    const avgMinutes = Math.round(((targetClients.length - 1) * 75) / 60);
    if (avgMinutes < 60) return `~${Math.max(1, avgMinutes)} dəq`;
    const hours = Math.floor(avgMinutes / 60);
    const mins = avgMinutes % 60;
    return mins > 0 ? `~${hours} saat ${mins} dəq` : `~${hours} saat`;
  }, [targetClients.length]);

  const filteredCustomClients = useMemo(() => {
    const q = customSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.full_name.toLowerCase().includes(q) ||
        (c.organization || '').toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        formatPhoneAz(c.phone).toLowerCase().includes(q) ||
        (qDigits.length >= 3 && c.phone.replace(/\D/g, '').includes(qDigits))
    );
  }, [clients, customSearch]);

  const toggleCustomClient = (id: string) => {
    setCustomIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendGatewayBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        message,
        clientIds: targetClients.map((c) => c.id),
      };
      console.info('[WhatsApp Broadcast] Göndərilir:', {
        count: payload.clientIds.length,
        gatewayConnected,
      });
      const res = await fetch('/api/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      console.info('[WhatsApp Broadcast] API cavabı:', data);

      if (!res.ok) {
        console.error('[WhatsApp Broadcast Xəta]', data);
        setError(data.error || 'Göndəriş xətası');
        return;
      }

      if (data.gatewayResult && !data.gatewayResult.ok) {
        console.error('[WhatsApp Gateway Tetikleme Xətası]', data.gatewayResult);
        setError(
          `Növbəyə yazıldı (${data.queuedCount}), amma Gateway cavab vermədi: ${
            data.gatewayResult.error || 'Naməlum xəta'
          }`
        );
      } else {
        setNotice(
          `${data.queuedCount} müştəriyə mesaj növbəyə alındı. Gateway onları 60–90 san fasilə ilə göndərəcək.`
        );
      }
      await Promise.all([onRefreshAll(), fetchGatewayDiagnostics()]);
    } catch (err) {
      console.error('[WhatsApp Broadcast Exception]', err);
      setError('Şəbəkə xətası');
    } finally {
      setSending(false);
    }
  };

  const handleProcessNow = async (resume = false) => {
    setProbing(true);
    setError('');
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'process_now', resume }),
      });
      const data = await res.json();
      console.info('[WhatsApp Process Now] Cavab:', data);
      if (!res.ok || !data.ok) {
        console.error('[WhatsApp Process Now Xəta]', data);
        setError(`Gateway xətası: ${data.error || 'Cavab alınmadı'}`);
      } else {
        setNotice('Gateway növbəni işləməyə başladı.');
      }
      await Promise.all([onRefreshAll(), fetchGatewayDiagnostics()]);
    } catch (err) {
      console.error('[WhatsApp Process Now Exception]', err);
      setError('Gateway sorğusu alınmadı');
    } finally {
      setProbing(false);
    }
  };

  const handleStopQueue = async () => {
    await fetch('/api/broadcast', { method: 'DELETE' });
    setNotice('Növbədəki toplu göndəriş dayandırıldı.');
    await Promise.all([onRefreshAll(), fetchGatewayDiagnostics()]);
  };

  const handleResetHistory = async () => {
    setResetting(true);
    setError('');
    try {
      const res = await fetch('/api/broadcast?scope=history', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Tarixçə sıfırlanarkən xəta oldu');
        return;
      }
      setConfirmingReset(false);
      setHistoryFilter('all');
      setHistorySearch('');
      setShowAllHistory(false);
      setNotice(`Toplu mesaj tarixçəsi sıfırlandı (${data.deletedCount ?? 0} qeyd silindi).`);
      await onRefreshAll();
    } catch {
      setError('Tarixçə sıfırlanarkən şəbəkə xətası');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#17201C]">Toplu WhatsApp</h1>
          <p className="text-xs text-[#646E68]">
            WhatsApp Business ilə müştərilərə 7/24 avtomatik mesaj göndərin
          </p>
        </div>
        <span
          className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${
            gatewayConnected
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          {gatewayConnected
            ? '7/24 Aktiv'
            : liveWaStatus === 'qr_ready'
            ? 'QR Skan Gözləyir'
            : liveWaStatus === 'connecting'
            ? 'Qoşulur...'
            : 'Qoşulmayıb'}
        </span>
      </div>

      {!gatewayConnected && (
        <div className="p-3.5 rounded-2xl bg-[#FBF4EB] border border-[#EED9BF] text-xs text-[#8E6234]">
          {liveWaStatus === 'qr_ready' ? (
            <>
              <strong>WhatsApp yeni QR skan istəyir.</strong> Sağ yuxarıdan{' '}
              <strong>Ayarlar (⚙️)</strong> bölməsinə keçib QR kodu skan edin.
            </>
          ) : (
            <>
              <strong>WhatsApp Gateway qoşulu deyil.</strong> Ayarlar (⚙️) bölməsindən QR kodu skan
              edib 7/24 göndərişi aktivləşdirin.
            </>
          )}
        </div>
      )}

      <form onSubmit={handleSendGatewayBroadcast} className="space-y-4">
        {/* Auditoriya seçimi */}
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-[#17201C]">
            Kimlərə göndərilsin?
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['all', `Hamısı (${clients.length})`],
                ['dormant_60', `2+ ay gəlməyən (${dormantTwoMonthsClients.length})`],
                ['non_active_correction', `Korreksiyasız (${nonActiveCorrectionClients.length})`],
                ['custom', `Özüm seç (${customIds.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAudience(key)}
                className={`py-2.5 px-2 rounded-2xl text-xs font-semibold border transition ${
                  audience === key
                    ? 'bg-[#1E2925] text-white border-[#1E2925]'
                    : 'bg-white text-[#646E68] border-[#E8E2D9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {audience === 'dormant_60' && (
          <div className="p-3 rounded-2xl bg-white border border-[#EED9BF] space-y-1.5">
            {dormantTwoMonthsClients.length === 0 ? (
              <p className="text-xs text-[#646E68]">
                Son seansından 60+ gün keçən və gələcək seansı olmayan müştəri hələ yoxdur.
              </p>
            ) : (
              <>
                <p className="text-[11px] font-semibold text-[#8E6234]">
                  Avtomatik seçilən {dormantTwoMonthsClients.length} müştəri (60+ gün):
                </p>
                <div className="max-h-36 overflow-y-auto divide-y divide-[#F3EFE9]">
                  {dormantTwoMonthsClients.map((item) => (
                    <button
                      key={item.client.id}
                      type="button"
                      onClick={() => onSelectClient(item.client)}
                      className="w-full py-2 flex items-center justify-between text-xs text-left min-block-size-0"
                    >
                      <span className="truncate pr-2 text-[#17201C]">
                        <span className="font-mono font-bold mr-1.5">{item.client.code}</span>
                        {item.client.full_name || 'Adsız'}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#8E6234] shrink-0">
                        {item.daysSinceLastVisit} gün →
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {audience === 'custom' && (
          <div className="space-y-2 p-3 rounded-2xl bg-white border border-[#E8E2D9]">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#646E68] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={customSearch}
                  onChange={(e) => setCustomSearch(e.target.value)}
                  placeholder="M-kod, ad və ya nömrə axtar..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] text-xs focus:outline-none focus:border-[#1E2925]"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setCustomIds(
                    customIds.length === clients.length ? [] : clients.map((c) => c.id)
                  )
                }
                className="px-2.5 py-2 rounded-xl bg-[#F3EFE9] text-[11px] font-semibold text-[#17201C] shrink-0 min-block-size-0"
              >
                {customIds.length === clients.length ? 'Təmizlə' : 'Hamısı'}
              </button>
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-[#F3EFE9]">
              {filteredCustomClients.length === 0 ? (
                <p className="py-3 text-center text-xs text-[#646E68]">Müştəri tapılmadı</p>
              ) : (
                filteredCustomClients.map((c) => {
                  const checked = customIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="px-1 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-medium text-[#17201C] block truncate">
                          <span className="font-mono font-bold mr-1.5">{c.code}</span>
                          {c.full_name ||
                            (c.organization &&
                            c.organization.trim().toUpperCase() !== c.code.toUpperCase()
                              ? c.organization
                              : '') ||
                            'Adsız'}
                        </span>
                        <span className="font-mono text-[11px] text-[#646E68]">
                          {formatPhoneAz(c.phone)}
                          {c.organization &&
                          c.full_name &&
                          c.organization.trim().toUpperCase() !== c.code.toUpperCase()
                            ? ` • ${c.organization}`
                            : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectClient(c);
                        }}
                        className="px-2 py-1 rounded-lg bg-[#F3EFE9] text-[10px] font-semibold text-[#17201C] shrink-0 min-block-size-0"
                      >
                        Kart
                      </button>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCustomClient(c.id)}
                        className="w-5 h-5 accent-[#1E2925] shrink-0"
                      />
                    </label>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Mesaj Mətni */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[13px] font-semibold text-[#17201C]">Mesaj mətni</label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setMessage((m) => `${m} {{ad}}`)}
                className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-[#F3EFE9] text-[#17201C] min-block-size-0"
              >
                +{'{{ad}}'}
              </button>
              <button
                type="button"
                onClick={() => setMessage((m) => `${m} {{kod}}`)}
                className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-[#F3EFE9] text-[#17201C] min-block-size-0"
              >
                +{'{{kod}}'}
              </button>
            </div>
          </div>
          <textarea
            rows={6}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm leading-relaxed focus:outline-none focus:border-[#1E2925]"
          />
          <div className="p-3 rounded-2xl bg-[#E9EFEA]/70 text-xs text-[#1E2925] space-y-1">
            <span className="font-semibold block">Önizləmə:</span>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{previewSample}</p>
          </div>
        </div>

        <div className="flex items-start gap-2 text-xs text-[#646E68] bg-white px-3.5 py-2.5 rounded-2xl border border-[#E8E2D9]">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            Ban qorunması: mesajlar təsadüfi <strong>60–90 saniyə</strong> fasilə ilə göndərilir
            {estimatedDurationLabel
              ? ` (${targetClients.length} müştəri ≈ ${estimatedDurationLabel})`
              : ''}
            . Gecə <strong>00:00–09:00</strong> arası göndəriş dayanır və səhər 09:00-da
            avtomatik davam edir.
          </span>
        </div>

        {!message.toLowerCase().includes('{{ad}}') && targetClients.length >= 20 && (
          <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 px-3.5 py-2.5 rounded-2xl border border-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Məsləhət: Mətnə <strong>{'{{ad}}'}</strong> əlavə edin ki, hamıya eyni şablon
              getməsin (spam riskini azaldır).
            </span>
          </div>
        )}

        {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}
        {notice && (
          <div className="p-3 rounded-2xl bg-emerald-50 text-emerald-800 text-xs font-medium border border-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={sending || targetClients.length === 0 || !gatewayConnected}
            className="flex-1 py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"
          >
            <Send className="w-4 h-4 text-[#E8C7A1]" />
            {sending
              ? 'Növbəyə alınır...'
              : `${targetClients.length} Müştəriyə Göndər`}
          </button>

          {queuedCount > 0 && (
            <button
              type="button"
              onClick={handleStopQueue}
              className="px-4 py-3.5 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-sm flex items-center gap-1.5"
            >
              <StopCircle className="w-4 h-4" /> Dayandır
            </button>
          )}
        </div>
      </form>

      {gatewayDebug?.gatewayLive?.quietHoursActive && (
        <div className="p-3 rounded-2xl bg-[#F3EFE9] border border-[#E8E2D9] text-xs text-[#1E2925] flex items-start gap-2">
          <Moon className="w-4 h-4 text-[#B88655] shrink-0 mt-0.5" />
          <span>
            <strong>Gecə sükutu aktivdir</strong> (
            {gatewayDebug.gatewayLive.quietHoursWindow || '00:00–09:00'}). Gecə 12-dən sonra
            mesaj göndərilmir; növbədəki mesajlar səhər saat 09:00-da avtomatik davam edəcək.
          </span>
        </div>
      )}

      {(gatewayDebug?.gatewayError ||
        gatewayDebug?.gatewayLive?.lastError ||
        gatewayDebug?.gatewayLive?.autoPausedReason) && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2">
          <div className="flex items-center gap-1.5 font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {gatewayDebug?.gatewayLive?.autoPausedReason
              ? 'Növbə Hesabı Qorumaq Üçün Avtomatik Dayandırıldı'
              : 'Gateway Diaqnostika Xətası'}
          </div>
          {gatewayDebug.gatewayError && <p>Bağlantı: {gatewayDebug.gatewayError}</p>}
          {gatewayDebug.gatewayLive?.autoPausedReason && (
            <p>{gatewayDebug.gatewayLive.autoPausedReason}</p>
          )}
          {gatewayDebug.gatewayLive?.lastError &&
            gatewayDebug.gatewayLive.lastError !== gatewayDebug.gatewayLive?.autoPausedReason && (
              <p>Son xəta: {gatewayDebug.gatewayLive.lastError}</p>
            )}
          {gatewayDebug.gatewayLive?.autoPausedReason && queuedCount > 0 && (
            <button
              type="button"
              disabled={probing}
              onClick={() => void handleProcessNow(true)}
              className="px-3 py-1.5 rounded-xl bg-rose-700 text-white text-xs font-semibold min-block-size-0"
            >
              {probing ? 'Başladılır...' : 'Məhdudiyyət Bitibsə Davam Et'}
            </button>
          )}
        </div>
      )}

      {/* Son Göndəriş Tarixçəsi */}
      {allBroadcastJobs.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#646E68]">
              Son Toplu Mesaj Tarixçəsi
            </h2>
            <div className="flex items-center gap-1.5">
              {queuedCount > 0 && (
                <button
                  type="button"
                  disabled={probing}
                  onClick={() => void handleProcessNow(false)}
                  className="px-2.5 py-1 rounded-lg bg-[#F3EFE9] text-[#17201C] text-[11px] font-semibold flex items-center gap-1 min-block-size-0"
                >
                  <RefreshCw className={`w-3 h-3 ${probing ? 'animate-spin' : ''}`} />
                  İndi Yoxla
                </button>
              )}
              {sentCount + failedCount > 0 &&
                (confirmingReset ? (
                  <>
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={() => void handleResetHistory()}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold min-block-size-0"
                    >
                      {resetting ? 'Silinir...' : 'Təsdiqlə (Sıfırla)'}
                    </button>
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={() => setConfirmingReset(false)}
                      className="px-2 py-1 rounded-lg bg-[#F3EFE9] text-[#646E68] text-[11px] font-semibold min-block-size-0"
                    >
                      Ləğv
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#F3EFE9] text-[#17201C] text-[11px] font-semibold flex items-center gap-1 min-block-size-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Sıfırla
                  </button>
                ))}
            </div>
          </div>

          {queuedCount > 0 && broadcastEta && (
            <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#646E68]">
                  <Clock className="w-3.5 h-3.5 text-[#B88655] shrink-0" />
                  <span>
                    {gatewayDebug?.gatewayLive?.autoPausedReason
                      ? 'Avto-əyləc (gözləmədə)'
                      : gatewayDebug?.gatewayLive?.quietHoursActive
                      ? 'Gecə fasiləsi (09:00-da davam)'
                      : 'Bitməsinə qalan vaxt'}
                  </span>
                </div>
                <span className="font-mono text-base font-bold text-[#1E2925] tabular-nums">
                  {gatewayDebug?.gatewayLive?.autoPausedReason
                    ? 'Dayandırılıb'
                    : broadcastEta.countdownText}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#F3EFE9] overflow-hidden">
                <div
                  className="h-full bg-[#1E2925] rounded-full transition-all duration-500"
                  style={{ width: `${Math.max(completedCount > 0 ? 2 : 0, progressPct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-[#646E68]">
                <span>
                  Təxmini bitmə:{' '}
                  <strong className="text-[#17201C]">{broadcastEta.etaLabel}</strong>
                </span>
                <span>
                  {completedCount}/{totalCount} ({progressPct}%) • Aktiv iş: ~
                  {broadcastEta.activeDurationLabel}
                </span>
              </div>
            </div>
          )}

          {/* Kliklənə bilən Status Filtrləri */}
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ['all', `Hamısı`, totalCount, 'bg-[#1E2925] text-white'],
                ['sent', `Göndərildi`, sentCount, 'bg-emerald-700 text-white'],
                ['failed', `Xəta`, failedCount, 'bg-rose-600 text-white'],
                ['queued', `Gözləyir`, queuedCount, 'bg-amber-600 text-white'],
              ] as const
            ).map(([key, label, count, activeCls]) => {
              const active = historyFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setHistoryFilter(key);
                    setShowAllHistory(false);
                  }}
                  className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold border transition flex flex-col items-center justify-center leading-tight min-block-size-0 ${
                    active
                      ? `${activeCls} border-transparent shadow-sm`
                      : 'bg-white text-[#646E68] border-[#E8E2D9]'
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono text-xs font-bold mt-0.5">{count}</span>
                </button>
              );
            })}
          </div>

          {gatewayDebug?.gatewayLive?.recentLogs &&
            gatewayDebug.gatewayLive.recentLogs.length > 0 && (
              <div className="px-3 py-2 rounded-xl bg-[#F3EFE9]/70 font-mono text-[10px] text-[#646E68] truncate">
                {gatewayDebug.gatewayLive.recentLogs[0]}
              </div>
            )}

          {filteredHistoryJobs.length > 6 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#646E68] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Tarixçədə M-kod, ad və ya nömrə axtar..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-[#E8E2D9] text-xs focus:outline-none focus:border-[#1E2925]"
              />
            </div>
          )}

          {visibleHistoryJobs.length === 0 ? (
            <p className="p-4 rounded-xl bg-white border border-[#E8E2D9] text-center text-xs text-[#646E68]">
              Bu kateqoriyada mesaj yoxdur.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-0.5">
              {visibleHistoryJobs.map((job) => {
                const client =
                  (job.client_id ? clientsById.get(job.client_id) : undefined) ||
                  clientsByPhoneDigits.get(job.phone.replace(/\D/g, ''));
                const displayName =
                  client?.full_name?.trim() ||
                  (client?.organization &&
                  client.organization.trim().toUpperCase() !== client.code.toUpperCase()
                    ? client.organization.trim()
                    : '') ||
                  'Adsız müştəri';
                return (
                  <button
                    key={job.id}
                    type="button"
                    disabled={!client}
                    onClick={() => client && onSelectClient(client)}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white border border-[#E8E2D9] flex items-center justify-between gap-2 text-xs active:scale-[0.99] transition"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {client?.code && (
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E9EFEA] text-[#1E2925]">
                            {client.code}
                          </span>
                        )}
                        <span className="font-semibold text-[#17201C] truncate">
                          {displayName}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#646E68] block mt-0.5">
                        {formatPhoneAz(job.phone)}
                      </span>
                      {job.status === 'failed' && job.error_message && (
                        <span className="text-[11px] text-rose-600 block mt-0.5 break-words">
                          {job.error_message}
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 font-semibold px-2 py-0.5 rounded-md ${
                        job.status === 'sent'
                          ? 'bg-emerald-50 text-emerald-700'
                          : job.status === 'failed'
                          ? 'bg-rose-50 text-rose-700'
                          : job.status === 'cancelled'
                          ? 'bg-gray-100 text-gray-500'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {job.status === 'sent'
                        ? 'Göndərildi'
                        : job.status === 'failed'
                        ? 'Xəta'
                        : job.status === 'cancelled'
                        ? 'Ləğv'
                        : 'Növbədə'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!showAllHistory && filteredHistoryJobs.length > 30 && (
            <button
              type="button"
              onClick={() => setShowAllHistory(true)}
              className="w-full py-2.5 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold"
            >
              Hamısını göstər ({filteredHistoryJobs.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
