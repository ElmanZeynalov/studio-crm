'use client';

import { useMemo, useState } from 'react';
import { CalendarPlus, Check, RotateCcw, Search } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Client, Session, SessionStatus, SessionType, SessionZoneItem, Zone } from '@/lib/types';

interface SessionSheetProps {
  open: boolean;
  onClose: () => void;
  clients: Client[];
  zones: Zone[];
  initialClientId?: string | null;
  initialType?: SessionType;
  parentSessionId?: string | null;
  initialDateStr?: string | null;
  onSaved: (session: Session) => void;
}

function getDefaultLocalDatetime(initialDateStr?: string | null): string {
  const baseDate = initialDateStr ? new Date(`${initialDateStr}T14:00:00`) : new Date();
  if (!initialDateStr) {
    baseDate.setMinutes(0, 0, 0);
    baseDate.setHours(baseDate.getHours() + 1);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${baseDate.getFullYear()}-${pad(baseDate.getMonth() + 1)}-${pad(baseDate.getDate())}` +
    `T${pad(baseDate.getHours())}:${pad(baseDate.getMinutes())}`
  );
}

function SessionForm({
  onClose,
  clients,
  zones,
  initialClientId,
  initialType = 'main',
  parentSessionId = null,
  initialDateStr,
  onSaved,
}: Omit<SessionSheetProps, 'open'>) {
  const [clientId, setClientId] = useState(initialClientId || '');
  const [clientSearch, setClientSearch] = useState('');
  const [sessionType, setSessionType] = useState<SessionType>(initialType);
  const [status, setStatus] = useState<SessionStatus>('scheduled');
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    getDefaultLocalDatetime(initialDateStr)
  );
  const [durationMinutes, setDurationMinutes] = useState(
    initialType === 'correction' ? 20 : 45
  );
  const [selectedZoneIds, setSelectedZoneIds] = useState<string[]>([]);
  const [customPrice, setCustomPrice] = useState<string>('0');
  const [priceManuallyEdited, setPriceManuallyEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const activeZones = useMemo(() => zones.filter((z) => z.is_active), [zones]);

  const selectedZoneItems: SessionZoneItem[] = useMemo(() => {
    return selectedZoneIds
      .map((id) => activeZones.find((z) => z.id === id))
      .filter((z): z is Zone => Boolean(z))
      .map((z) => ({
        zone_id: z.id,
        name: z.name,
        price: sessionType === 'correction' ? 0 : Number(z.default_price),
      }));
  }, [selectedZoneIds, activeZones, sessionType]);

  const calculatedPrice = useMemo(() => {
    if (sessionType === 'correction') return 0;
    return selectedZoneItems.reduce((sum, item) => sum + Number(item.price), 0);
  }, [selectedZoneItems, sessionType]);

  const displayedPrice = priceManuallyEdited ? customPrice : String(calculatedPrice);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients.slice(0, 30);
    return clients
      .filter(
        (c) =>
          c.code.toLowerCase().includes(q) ||
          c.full_name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [clients, clientSearch]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  const toggleZone = (id: string) => {
    setSelectedZoneIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId) {
      setError('Zəhmət olmasa müştəri seçin.');
      return;
    }
    if (!scheduledLocal) {
      setError('Tarix və saat seçin.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          session_type: sessionType,
          status,
          scheduled_at: new Date(scheduledLocal).toISOString(),
          duration_minutes: durationMinutes,
          zones: selectedZoneItems,
          total_price: Number(displayedPrice || 0),
          parent_session_id: sessionType === 'correction' ? parentSessionId : null,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Seans yadda saxlanılmadı');
        return;
      }
      onSaved(data.session);
      onClose();
    } catch {
      setError('Şəbəkə xətası baş verdi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {!initialClientId && (
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-[#17201C]">
            Müştəri (M-kod, ad və ya nömrə)
          </label>
          {selectedClient ? (
            <div className="flex items-center justify-between p-3 rounded-2xl bg-white border border-[#1E2925]">
              <div>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-[#E9EFEA] text-[#1E2925] mr-2">
                  {selectedClient.code}
                </span>
                <span className="font-semibold text-sm">{selectedClient.full_name || 'Adsız'}</span>
                <p className="text-xs text-[#646E68] mt-0.5">{selectedClient.phone}</p>
              </div>
              <button
                type="button"
                onClick={() => setClientId('')}
                className="text-xs font-semibold text-[#B88655] px-3 py-1.5 rounded-xl bg-[#FBF4EB]"
              >
                Dəyiş
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[#646E68] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="M1042, Aysel və ya 050..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
                />
              </div>
              <div className="max-h-40 overflow-y-auto rounded-2xl bg-white border border-[#E8E2D9] divide-y divide-[#F3EFE9]">
                {filteredClients.length === 0 ? (
                  <p className="p-3 text-xs text-[#646E68]">Müştəri tapılmadı</p>
                ) : (
                  filteredClients.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setClientId(c.id)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between hover:bg-[#FAF8F5] active:bg-[#F3EFE9]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-semibold text-[#1E2925] mr-2">
                          {c.code}
                        </span>
                        <span className="text-sm font-medium text-[#17201C]">
                          {c.full_name || 'Adsız'}
                        </span>
                      </div>
                      <span className="text-xs text-[#646E68] ml-2 shrink-0">{c.phone}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#F3EFE9]">
        <button
          type="button"
          onClick={() => {
            setSessionType('main');
            setPriceManuallyEdited(false);
            setDurationMinutes(45);
          }}
          className={`py-2.5 rounded-xl text-sm font-semibold transition ${
            sessionType === 'main' ? 'bg-[#1E2925] text-white shadow-sm' : 'text-[#646E68]'
          }`}
        >
          Əsas Seans
        </button>
        <button
          type="button"
          onClick={() => {
            setSessionType('correction');
            setPriceManuallyEdited(false);
            setDurationMinutes(20);
          }}
          className={`py-2.5 rounded-xl text-sm font-semibold transition ${
            sessionType === 'correction' ? 'bg-[#1E2925] text-white shadow-sm' : 'text-[#646E68]'
          }`}
        >
          Pulsuz Korreksiya
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[13px] font-semibold text-[#17201C]">
            Nahiyələr ({selectedZoneIds.length} seçilib)
          </label>
          {sessionType === 'main' && (
            <span className="text-xs text-[#646E68]">
              Avto cəm: <strong>{calculatedPrice} AZN</strong>
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {activeZones.map((zone) => {
            const selected = selectedZoneIds.includes(zone.id);
            return (
              <button
                key={zone.id}
                type="button"
                onClick={() => toggleZone(zone.id)}
                className={`px-3.5 py-2 rounded-2xl text-[13px] font-medium border flex items-center gap-1.5 transition active:scale-95 ${
                  selected
                    ? 'bg-[#1E2925] text-white border-[#1E2925]'
                    : 'bg-white text-[#17201C] border-[#E8E2D9]'
                }`}
              >
                {selected && <Check className="w-3.5 h-3.5 text-[#E8C7A1]" />}
                <span>{zone.name}</span>
                <span className={`text-xs ${selected ? 'text-[#E8C7A1]' : 'text-[#646E68]'}`}>
                  {sessionType === 'correction' ? '0' : Number(zone.default_price)} ₼
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[13px] font-semibold text-[#17201C]">Qiymət (AZN)</label>
            {priceManuallyEdited && (
              <button
                type="button"
                onClick={() => setPriceManuallyEdited(false)}
                className="text-[11px] font-semibold text-[#B88655] flex items-center gap-0.5 min-block-size-0"
              >
                <RotateCcw className="w-3 h-3" /> Avto
              </button>
            )}
          </div>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="1"
            value={displayedPrice}
            onChange={(e) => {
              setCustomPrice(e.target.value);
              setPriceManuallyEdited(true);
            }}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] font-mono text-base font-semibold focus:outline-none focus:border-[#1E2925]"
          />
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
            Müddət (dəq)
          </label>
          <select
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm font-medium focus:outline-none focus:border-[#1E2925]"
          >
            <option value={15}>15 dəq</option>
            <option value={20}>20 dəq</option>
            <option value={30}>30 dəq</option>
            <option value={45}>45 dəq</option>
            <option value={60}>60 dəq</option>
            <option value={90}>90 dəq</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
            Tarix və Saat
          </label>
          <input
            type="datetime-local"
            required
            value={scheduledLocal}
            onChange={(e) => setScheduledLocal(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm font-medium focus:outline-none focus:border-[#1E2925]"
          />
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-[#17201C] mb-1">Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as SessionStatus)}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm font-medium focus:outline-none focus:border-[#1E2925]"
          >
            <option value="scheduled">Planlaşdırılıb (Təqvimə düşür)</option>
            <option value="completed">Tamamlandı</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
          Qeyd (istəyə bağlı)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Məs: Güc 14J, endirim edildi..."
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      {sessionType === 'main' && (
        <p className="text-xs text-[#646E68] bg-[#E9EFEA]/70 px-3.5 py-2.5 rounded-2xl">
          Əsas seans yaradıldıqda <strong>14 günlük korreksiya müddəti</strong> və avtomatik{' '}
          <strong>10-cu / 13-cü gün</strong> xatırlatmaları aktivləşir.
        </p>
      )}

      {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="w-full py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-[15px] flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"
      >
        <CalendarPlus className="w-4 h-4 text-[#E8C7A1]" />
        {saving ? 'Yadda saxlanılır...' : 'Seansı Yadda Saxla'}
      </button>
    </form>
  );
}

export function SessionSheet(props: SessionSheetProps) {
  const initialClient = props.clients.find((c) => c.id === props.initialClientId);
  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title="Yeni Seans"
      subtitle={
        initialClient
          ? `${initialClient.code} ${initialClient.full_name}`.trim()
          : 'Müştəri, nahiyələr və vaxt təyin edin'
      }
    >
      {props.open && (
        <SessionForm
          key={`${props.initialClientId || ''}-${props.initialType || 'main'}-${props.initialDateStr || ''}`}
          clients={props.clients}
          zones={props.zones}
          initialClientId={props.initialClientId}
          initialType={props.initialType}
          parentSessionId={props.parentSessionId}
          initialDateStr={props.initialDateStr}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      )}
    </BottomSheet>
  );
}
