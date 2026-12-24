'use client';

import { useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, Upload, UserPlus } from 'lucide-react';
import { CorrectionBadge } from './CorrectionBadge';
import { formatPhoneAz } from '@/lib/contactParser';
import { computeCorrectionStatus } from '@/lib/correction';
import { Client, Session } from '@/lib/types';

interface ClientsViewProps {
  clients: Client[];
  sessions: Session[];
  icloudConfigured: boolean;
  onSelectClient: (client: Client) => void;
  onOpenNewClient: () => void;
  onOpenSettings: () => void;
  onRefreshAll: () => Promise<void>;
}

type FilterMode = 'all' | 'active' | 'reminders' | 'expired';

export function ClientsView({
  clients,
  sessions,
  icloudConfigured,
  onSelectClient,
  onOpenNewClient,
  onOpenSettings,
  onRefreshAll,
}: ClientsViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enrichedClients = useMemo(() => {
    const now = new Date();
    return clients.map((client) => {
      const clientSessions = sessions
        .filter((s) => s.client_id === client.id)
        .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
      const correction = computeCorrectionStatus(clientSessions, now);
      const lastSession = clientSessions.find((s) => s.status !== 'cancelled') || null;
      return { client, correction, lastSession };
    });
  }, [clients, sessions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return enrichedClients.filter(({ client, correction }) => {
      if (q) {
        const hit =
          client.code.toLowerCase().includes(q) ||
          client.full_name.toLowerCase().includes(q) ||
          (client.organization || '').toLowerCase().includes(q) ||
          client.phone.toLowerCase().includes(q) ||
          formatPhoneAz(client.phone).toLowerCase().includes(q) ||
          (qDigits.length >= 3 && client.phone.replace(/\D/g, '').includes(qDigits));
        if (!hit) return false;
      }

      if (filter === 'active') {
        return (
          correction.state === 'active' ||
          correction.state === 'day10' ||
          correction.state === 'day13' ||
          correction.state === 'last_day' ||
          correction.state === 'correction_scheduled'
        );
      }
      if (filter === 'reminders') {
        return correction.state === 'day10' || correction.state === 'day13';
      }
      if (filter === 'expired') {
        return correction.state === 'expired';
      }
      return true;
    });
  }, [enrichedClients, query, filter]);

  const handleVcfImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSyncing(true);
    setSyncNotice('');
    try {
      const vcf = await file.text();
      const res = await fetch('/api/contacts/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vcf }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSyncNotice(data.error || 'Import xətası');
      } else {
        setSyncNotice(
          `Kontaktlar yükləndi: ${data.created} yeni, ${data.updated} yeniləndi (yalnız M... kodlular).`
        );
        await onRefreshAll();
      }
    } finally {
      setSyncing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleIcloudSync = async () => {
    setSyncing(true);
    setSyncNotice('');
    try {
      const res = await fetch('/api/contacts/icloud', { method: 'POST' });
      const data = await res.json();
      console.info('[iCloud Sync] Cavab:', data);
      if (!res.ok) {
        console.error('[iCloud Sync Xəta]', data);
        setSyncNotice(data.error || 'iCloud sinxron xətası');
      } else {
        setSyncNotice(
          `iCloud sinxron tamamlandı: ${data.pulled || 0} gəldi, ${data.pushed || 0} telefona yazıldı.`
        );
        await onRefreshAll();
      }
    } catch (err) {
      console.error('[iCloud Sync Exception]', err);
      setSyncNotice('iCloud sinxron şəbəkə xətası');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#17201C]">Müştərilər</h1>
          <p className="text-xs text-[#646E68]">{clients.length} müştəri (M-kod ilə)</p>
        </div>

        <div className="flex items-center gap-1.5">
          {icloudConfigured && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleIcloudSync}
              aria-label="iCloud sinxron"
              className="p-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C] active:scale-95 transition disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title=".vcf kontakt yüklə"
            className="px-3 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C] text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
          >
            <Upload className="w-3.5 h-3.5" /> .vcf
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".vcf,text/vcard"
            onChange={handleVcfImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={onOpenNewClient}
            className="px-3.5 py-2.5 rounded-2xl bg-[#1E2925] text-white text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#E8C7A1]" /> Yeni
          </button>
        </div>
      </div>

      {!icloudConfigured && (
        <div className="p-3.5 rounded-2xl bg-[#FBF4EB] border border-[#EED9BF] flex items-center justify-between gap-2 text-xs text-[#8E6234]">
          <span>
            iPhone kontaktlarının avtomatik gəlməsi üçün <strong>iCloud Sinxron</strong> qoşun və
            ya <strong>.vcf</strong> yükləyin.
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3 py-1.5 rounded-xl bg-[#1E2925] text-white font-semibold shrink-0 min-block-size-0"
          >
            Qoş
          </button>
        </div>
      )}

      {syncNotice && (
        <div className="p-3 rounded-2xl bg-[#E9EFEA] text-[#1E2925] text-xs font-medium border border-[#CFE0D4]">
          {syncNotice}
        </div>
      )}

      {/* Ani Axtarış */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#646E68] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kod (M1234), ad soyad və ya telefon axtar..."
          className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      {/* Filtrlər */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['all', 'Hamısı'],
            ['active', 'Korreksiya Aktiv'],
            ['reminders', '10/13-cü gün'],
            ['expired', 'Vaxtı Bitib'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition ${
              filter === key
                ? 'bg-[#1E2925] text-white'
                : 'bg-white text-[#646E68] border border-[#E8E2D9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Müştəri Siyahısı */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="p-6 rounded-2xl bg-white border border-[#E8E2D9] text-center text-sm text-[#646E68]">
            Axtarışa uyğun müştəri tapılmadı.
          </div>
        ) : (
          filtered.map(({ client, correction, lastSession }) => (
            <button
              key={client.id}
              type="button"
              onClick={() => onSelectClient(client)}
              className="w-full text-left p-4 rounded-2xl bg-white border border-[#E8E2D9] active:scale-[0.99] transition space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-[#E9EFEA] text-[#1E2925]">
                      {client.code}
                    </span>
                    <span className="font-semibold text-[15px] text-[#17201C] truncate">
                      {client.full_name ||
                        (client.organization &&
                        client.organization.trim().toUpperCase() !== client.code.toUpperCase()
                          ? client.organization
                          : '') ||
                        'Adsız müştəri'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-1">
                    <p className="font-mono text-xs text-[#646E68]">
                      {formatPhoneAz(client.phone)}
                    </p>
                    {client.organization &&
                      client.full_name &&
                      client.organization.trim().toUpperCase() !== client.code.toUpperCase() && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#F3EFE9] text-[#646E68] truncate max-w-[180px]">
                          {client.organization}
                        </span>
                      )}
                  </div>
                </div>

                <CorrectionBadge summary={correction} />
              </div>

              {lastSession ? (
                <div className="flex items-center justify-between text-xs text-[#646E68] pt-2 border-t border-[#F3EFE9]">
                  <span className="truncate pr-2">
                    Son:{' '}
                    {new Date(lastSession.scheduled_at).toLocaleDateString('az-AZ', {
                      day: '2-digit',
                      month: 'short',
                    })}{' '}
                    •{' '}
                    {lastSession.zones.map((z) => z.name).join(', ') ||
                      (lastSession.session_type === 'correction' ? 'Korreksiya' : 'Seans')}
                  </span>
                  <span className="font-mono font-semibold text-[#17201C] shrink-0">
                    {Number(lastSession.total_price)} ₼
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between text-[11px] text-[#646E68] pt-2 border-t border-[#F3EFE9]">
                  <span>Keçmiş seans yoxdur</span>
                  <span className="font-semibold text-[#B88655]">Karta bax →</span>
                </div>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
