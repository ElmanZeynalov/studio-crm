'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Send, ShieldCheck, StopCircle } from 'lucide-react';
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
  onRefreshAll: () => Promise<void>;
}

type AudienceMode = 'all' | 'non_active_correction' | 'custom';

export function BroadcastView({
  clients,
  sessions,
  jobs,
  settings,
  gatewayConfigured,
  initialAudienceIds,
  initialMessage,
  onRefreshAll,
}: BroadcastViewProps) {
  const [audience, setAudience] = useState<AudienceMode>(
    initialAudienceIds && initialAudienceIds.length > 0 ? 'custom' : 'all'
  );
  const [customIds, setCustomIds] = useState<string[]>(initialAudienceIds || []);
  const [message, setMessage] = useState(
    initialMessage ||
      'Salam, {{ad}}! Bayram kampaniyamız başladı — bütün nahiyələrdə xüsusi endirimlərdən yararlanmaq üçün yazın.'
  );
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const nonActiveCorrectionClients = useMemo(() => {
    const now = new Date();
    return clients.filter((c) => {
      const cs = sessions.filter((s) => s.client_id === c.id);
      const summary = computeCorrectionStatus(cs, now);
      return summary.state === 'none' || summary.state === 'expired' || summary.state === 'correction_done';
    });
  }, [clients, sessions]);

  const targetClients = useMemo(() => {
    if (audience === 'all') return clients;
    if (audience === 'non_active_correction') return nonActiveCorrectionClients;
    const set = new Set(customIds);
    return clients.filter((c) => set.has(c.id));
  }, [audience, clients, nonActiveCorrectionClients, customIds]);

  const recentBroadcastJobs = useMemo(
    () => jobs.filter((j) => j.kind === 'broadcast').slice(0, 30),
    [jobs]
  );

  const queuedCount = recentBroadcastJobs.filter((j) => j.status === 'queued').length;
  const sentCount = recentBroadcastJobs.filter((j) => j.status === 'sent').length;

  const previewSample = useMemo(() => {
    const sample = targetClients[0] || clients[0];
    if (!sample) return message;
    return message
      .replace(/\{\{ad\}\}/gi, sample.full_name || sample.code)
      .replace(/\{\{kod\}\}/gi, sample.code);
  }, [message, targetClients, clients]);

  const toggleCustomClient = (id: string) => {
    setCustomIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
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
      <div>
        <h1 className="text-2xl font-bold text-[#17201C]">Toplu WhatsApp</h1>
        <p className="text-xs text-[#646E68]">
          Bütün müştərilərə eyni anda təhlükəsiz kampaniya / elan göndərin
        </p>
      </div>

      {/* WhatsApp Gateway Status */}
      {(!gatewayConfigured || settings.wa_status !== 'connected') && (
        <div className="p-3.5 rounded-2xl bg-[#FBF4EB] border border-[#EED9BF] flex items-start gap-2.5 text-xs text-[#8E6234]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>WhatsApp QR Gateway qoşulmayıb.</strong> Mesajlar növbəyə yazılacaq, amma
            göndərilməsi üçün <strong>Ayarlar → WhatsApp QR</strong> bölməsindən QR kodu skan edin.
          </div>
        </div>
      )}

      <form onSubmit={handleSendBroadcast} className="space-y-4">
        {/* Auditoriya seçimi */}
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-[#17201C]">Kimlərə göndərilsin?</label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['all', `Hamısı (${clients.length})`],
                ['non_active_correction', `Digər (${nonActiveCorrectionClients.length})`],
                ['custom', `Seç (${customIds.length})`],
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

        {audience === 'custom' && (
          <div className="max-h-44 overflow-y-auto rounded-2xl bg-white border border-[#E8E2D9] divide-y divide-[#F3EFE9]">
            {clients.map((c) => {
              const checked = customIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="text-xs font-medium text-[#17201C]">
                    <span className="font-mono font-bold mr-1.5">{c.code}</span>
                    {c.full_name || 'Adsız'}
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCustomClient(c.id)}
                    className="w-4 h-4 accent-[#1E2925]"
                  />
                </label>
              );
            })}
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
            Ban qorunması: mesajlar təsadüfi <strong>20–45 saniyə</strong> fasilə ilə göndərilir.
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
            {sending ? 'Növbəyə alınır...' : `${targetClients.length} Müştəriyə Göndər`}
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

      {/* Son Göndəriş Növbəsi */}
      {recentBroadcastJobs.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#646E68]">
              Son Toplu Mesaj Növbəsi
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
