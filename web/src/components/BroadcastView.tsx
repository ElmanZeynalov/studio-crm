'use client';

import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  StopCircle,
} from 'lucide-react';
import { computeSalonAnalytics } from '@/lib/analytics';
import { computeCorrectionStatus } from '@/lib/correction';
import { formatWhatsappUrl } from '@/lib/contactParser';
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
type SendMode = 'sequential' | 'gateway';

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
  const [sendMode, setSendMode] = useState<SendMode>(
    gatewayConnected ? 'gateway' : 'sequential'
  );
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

  // Ardıcıl 1-klik göndəriş sessiyası
  const [runnerQueue, setRunnerQueue] = useState<Client[] | null>(null);
  const [runnerIndex, setRunnerIndex] = useState(0);
  const [runnerSentIds, setRunnerSentIds] = useState<string[]>([]);
  const [runnerSkippedCount, setRunnerSkippedCount] = useState(0);
  const [savingHistory, setSavingHistory] = useState(false);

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

  const recentBroadcastJobs = useMemo(
    () => jobs.filter((j) => j.kind === 'broadcast' || j.kind === 'manual').slice(0, 30),
    [jobs]
  );

  const queuedCount = recentBroadcastJobs.filter((j) => j.status === 'queued').length;
  const sentCount = recentBroadcastJobs.filter((j) => j.status === 'sent').length;

  const previewSample = useMemo(() => {
    const sample = targetClients[0] || clients[0];
    if (!sample) return message;
    return formatPersonalizedMessage(message, sample);
  }, [message, targetClients, clients]);

  const filteredCustomClients = useMemo(() => {
    const q = customSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.full_name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
    );
  }, [clients, customSearch]);

  const toggleCustomClient = (id: string) => {
    setCustomIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const startSequentialRunner = () => {
    setError('');
    setNotice('');
    if (!message.trim()) {
      setError('Mesaj mətni boş ola bilməz.');
      return;
    }
    const validTargets = targetClients.filter((c) => Boolean(c.phone));
    if (validTargets.length === 0) {
      setError('Nömrəsi olan ən azı 1 müştəri seçin.');
      return;
    }
    setRunnerQueue(validTargets);
    setRunnerIndex(0);
    setRunnerSentIds([]);
    setRunnerSkippedCount(0);
  };

  const finishSequentialRunner = async () => {
    if (runnerSentIds.length > 0) {
      setSavingHistory(true);
      try {
        await fetch('/api/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message,
            clientIds: runnerSentIds,
            markAsSent: true,
          }),
        });
        setNotice(`${runnerSentIds.length} müştəriyə WhatsApp göndərişi tarixçəyə yazıldı.`);
        await onRefreshAll();
      } finally {
        setSavingHistory(false);
      }
    }
    setRunnerQueue(null);
    setRunnerIndex(0);
    setRunnerSentIds([]);
    setRunnerSkippedCount(0);
  };

  const handleSendGatewayBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendMode === 'sequential') {
      startSequentialRunner();
      return;
    }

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

  const currentRunnerClient =
    runnerQueue && runnerIndex < runnerQueue.length ? runnerQueue[runnerIndex] : null;
  const runnerDone = Boolean(runnerQueue && runnerIndex >= runnerQueue.length);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#17201C]">Toplu WhatsApp</h1>
        <p className="text-xs text-[#646E68]">
          WhatsApp Business ilə müştərilərə təhlükəsiz mesaj göndərin
        </p>
      </div>

      {/* Aktiv Ardıcıl Göndəriş Kartı */}
      {runnerQueue && (
        <section className="p-5 rounded-[26px] bg-[#1E2925] text-white space-y-4 shadow-md">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-bold text-[#E8C7A1]">
              {Math.min(runnerIndex + 1, runnerQueue.length)} / {runnerQueue.length} müştəri
            </span>
            <span className="text-white/75">
              Göndərildi: <strong>{runnerSentIds.length}</strong> • Keçildi:{' '}
              <strong>{runnerSkippedCount}</strong>
            </span>
          </div>

          <div className="h-2 rounded-full bg-white/15 overflow-hidden">
            <div
              style={{
                width: `${Math.round((runnerIndex / Math.max(1, runnerQueue.length)) * 100)}%`,
              }}
              className="h-full bg-[#E8C7A1] transition-all"
            />
          </div>

          {currentRunnerClient ? (
            <>
              <div className="p-3.5 rounded-2xl bg-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#E8C7A1] text-[#17201C] mr-2">
                      {currentRunnerClient.code}
                    </span>
                    <span className="font-bold text-sm">
                      {currentRunnerClient.full_name || 'Adsız müştəri'}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-white/75">
                    {currentRunnerClient.phone}
                  </span>
                </div>
                <p className="text-xs text-white/90 leading-relaxed bg-black/20 p-2.5 rounded-xl">
                  {formatPersonalizedMessage(message, currentRunnerClient)}
                </p>
              </div>

              <a
                href={formatWhatsappUrl(
                  currentRunnerClient.phone,
                  formatPersonalizedMessage(message, currentRunnerClient)
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setRunnerSentIds((prev) =>
                    prev.includes(currentRunnerClient.id)
                      ? prev
                      : [...prev, currentRunnerClient.id]
                  );
                  setRunnerIndex((i) => i + 1);
                }}
                className="w-full py-3.5 rounded-2xl bg-[#E8C7A1] text-[#17201C] font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp Business-da Aç & Növbəti
              </a>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={runnerIndex === 0}
                  onClick={() => setRunnerIndex((i) => Math.max(0, i - 1))}
                  className="py-2 rounded-xl bg-white/10 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-40 min-block-size-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Geri
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRunnerSkippedCount((c) => c + 1);
                    setRunnerIndex((i) => i + 1);
                  }}
                  className="py-2 rounded-xl bg-white/10 text-xs font-semibold flex items-center justify-center gap-1 min-block-size-0"
                >
                  <SkipForward className="w-3.5 h-3.5" /> Keç
                </button>
                <button
                  type="button"
                  disabled={savingHistory}
                  onClick={() => void finishSequentialRunner()}
                  className="py-2 rounded-xl bg-rose-500/25 text-rose-100 text-xs font-semibold min-block-size-0"
                >
                  {savingHistory ? 'Yazılır...' : 'Bitir'}
                </button>
              </div>
            </>
          ) : (
            runnerDone && (
              <div className="text-center space-y-3 py-2">
                <Sparkles className="w-7 h-7 text-[#E8C7A1] mx-auto" />
                <p className="text-sm font-bold">
                  Bütün siyahı tamamlandı! ({runnerSentIds.length} müştəriyə açıldı)
                </p>
                <button
                  type="button"
                  disabled={savingHistory}
                  onClick={() => void finishSequentialRunner()}
                  className="w-full py-3 rounded-2xl bg-[#E8C7A1] text-[#17201C] text-sm font-bold"
                >
                  {savingHistory ? 'Yadda saxlanılır...' : 'Tarixçəyə Yaz və Bağla'}
                </button>
              </div>
            )
          )}
        </section>
      )}

      {/* Göndəriş Rejimi Seçimi */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#F3EFE9]">
        <button
          type="button"
          onClick={() => setSendMode('sequential')}
          className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition ${
            sendMode === 'sequential'
              ? 'bg-[#1E2925] text-white shadow-sm'
              : 'text-[#646E68]'
          }`}
        >
          1-Klik Ardıcıl (VPS-siz)
        </button>
        <button
          type="button"
          onClick={() => setSendMode('gateway')}
          className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition ${
            sendMode === 'gateway'
              ? 'bg-[#1E2925] text-white shadow-sm'
              : 'text-[#646E68]'
          }`}
        >
          Avto Gateway {gatewayConnected ? '• Aktiv' : ''}
        </button>
      </div>

      {sendMode === 'gateway' && !gatewayConnected && (
        <div className="p-3.5 rounded-2xl bg-[#FBF4EB] border border-[#EED9BF] text-xs text-[#8E6234]">
          <strong>Avto Gateway qoşulu deyil.</strong> Server olmadan elə indi göndərmək üçün
          yuxarıdan <strong>&quot;1-Klik Ardıcıl (VPS-siz)&quot;</strong> rejimini seçə bilərsiniz.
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
                        <span className="font-mono text-[11px] text-[#646E68]">{c.phone}</span>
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
          <span>
            {sendMode === 'sequential'
              ? 'Ban riski 0: hər müştəri üçün WhatsApp Business hazır mətnlə açılır.'
              : 'Ban qorunması: mesajlar təsadüfi 20–45 saniyə fasilə ilə göndərilir.'}
          </span>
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
            disabled={sending || targetClients.length === 0}
            className="flex-1 py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"
          >
            <Send className="w-4 h-4 text-[#E8C7A1]" />
            {sendMode === 'sequential'
              ? `Ardıcıl Göndərişə Başla (${targetClients.length})`
              : sending
              ? 'Növbəyə alınır...'
              : `${targetClients.length} Müştəriyə Növbəyə Al`}
          </button>

          {sendMode === 'gateway' && queuedCount > 0 && (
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
              Göndərildi: <strong>{sentCount}</strong> • Gözləyir: <strong>{queuedCount}</strong>
            </span>
          </div>
          <div className="space-y-1.5">
            {recentBroadcastJobs.slice(0, 10).map((job) => (
              <div
                key={job.id}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E8E2D9] flex items-center justify-between text-xs"
              >
                <span className="font-mono text-[#17201C]">{job.phone}</span>
                <span
                  className={`font-semibold px-2 py-0.5 rounded-md ${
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
