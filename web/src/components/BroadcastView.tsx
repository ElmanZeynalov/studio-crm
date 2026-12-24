'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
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

type AudienceMode = 'all' | 'dormant_60' | 'non_active_correction' | 'custom';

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
  const gatewayConnected = gatewayConfigured && settings.wa_status === 'connected';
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
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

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
    () => jobs.filter((j) => j.kind === 'broadcast' || j.kind === 'manual'),
    [jobs]
  );

  const queuedCount = allBroadcastJobs.filter((j) => j.status === 'queued').length;
  const sentCount = allBroadcastJobs.filter((j) => j.status === 'sent').length;
  const failedCount = allBroadcastJobs.filter((j) => j.status === 'failed').length;

  // Əvvəlcə son tamamlananları (Göndərildi/Xəta), sonra növbədəkiləri göstər
  const recentBroadcastJobs = useMemo(() => {
    const rank = (s: WhatsappJob['status']) =>
      s === 'sent' ? 0 : s === 'failed' ? 1 : s === 'queued' || s === 'pending' ? 2 : 3;
    return [...allBroadcastJobs]
      .sort((a, b) => {
        const ra = rank(a.status);
        const rb = rank(b.status);
        if (ra !== rb) return ra - rb;
        const ta = new Date(a.sent_at || a.created_at).getTime();
        const tb = new Date(b.sent_at || b.created_at).getTime();
        return tb - ta;
      })
      .slice(0, 30);
  }, [allBroadcastJobs]);

  useEffect(() => {
    if (queuedCount === 0) return;
    const timer = setInterval(() => {
      void onRefreshAll();
    }, 5000);
    return () => clearInterval(timer);
  }, [queuedCount, onRefreshAll]);

  const previewSample = useMemo(() => {
    const sample = targetClients[0] || clients[0];
    if (!sample) return message;
    return formatPersonalizedMessage(message, sample);
  }, [message, targetClients, clients]);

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
      const res = await fetch('/api/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          clientIds: targetClients.map((c) => c.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Göndəriş xətası');
        return;
      }
      setNotice(
        `${data.queuedCount} müştəriyə mesaj növbəyə alındı. Gateway onları 20–45 san fasilə ilə göndərəcək.`
      );
      await onRefreshAll();
    } finally {
      setSending(false);
    }
  };

  const handleStopQueue = async () => {
    await fetch('/api/broadcast', { method: 'DELETE' });
    setNotice('Növbədəki toplu göndəriş dayandırıldı.');
    await onRefreshAll();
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
          {gatewayConnected ? '7/24 Aktiv' : 'Qoşulmayıb'}
        </span>
      </div>

      {!gatewayConnected && (
        <div className="p-3.5 rounded-2xl bg-[#FBF4EB] border border-[#EED9BF] text-xs text-[#8E6234]">
          <strong>WhatsApp Gateway qoşulu deyil.</strong> Ayarlar (⚙️) bölməsindən QR kodu skan
          edib 7/24 göndərişi aktivləşdirin.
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
                          {c.full_name || 'Adsız'}
                        </span>
                        <span className="font-mono text-[11px] text-[#646E68]">
                          {formatPhoneAz(c.phone)}
                          {c.organization ? ` • ${c.organization}` : ''}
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
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
          />
          <div className="p-3 rounded-2xl bg-[#E9EFEA]/70 text-xs text-[#1E2925]">
            <span className="font-semibold">Önizləmə:</span> {previewSample}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#646E68] bg-white px-3.5 py-2.5 rounded-2xl border border-[#E8E2D9]">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>Ban qorunması: mesajlar təsadüfi 20–45 saniyə fasilə ilə göndərilir.</span>
        </div>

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

      {/* Son Göndəriş Tarixçəsi */}
      {recentBroadcastJobs.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#646E68]">
              Son Toplu Mesaj Tarixçəsi
            </h2>
            <span className="text-xs text-[#646E68]">
              Göndərildi: <strong>{sentCount}</strong>
              {failedCount > 0 ? (
                <>
                  {' '}
                  • Xəta: <strong className="text-rose-600">{failedCount}</strong>
                </>
              ) : null}{' '}
              • Gözləyir: <strong>{queuedCount}</strong>
            </span>
          </div>
          <div className="space-y-1.5">
            {recentBroadcastJobs.slice(0, 10).map((job) => (
              <div
                key={job.id}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E8E2D9] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono text-[#17201C] block">
                    {formatPhoneAz(job.phone)}
                  </span>
                  {job.status === 'failed' && job.error_message && (
                    <span className="text-[11px] text-rose-600 block truncate">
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
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
