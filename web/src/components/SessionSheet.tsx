'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  Check,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { formatPhoneAz } from '@/lib/contactParser';
import {
  findSessionConflicts,
  formatLaserParams,
  getClientMainSessionCount,
  getLastLaserParamsForClient,
} from '@/lib/sessionHelpers';
import {
  Client,
  LaserParams,
  Session,
  SessionStatus,
  SessionType,
  SessionZoneItem,
  Zone,
} from '@/lib/types';

interface SessionSheetProps {
  open: boolean;
  onClose: () => void;
  clients: Client[];
  sessions: Session[];
  zones: Zone[];
  initialClientId?: string | null;
  initialType?: SessionType;
  parentSessionId?: string | null;
  initialDateStr?: string | null;
  initialTimeStr?: string | null;
  editingSession?: Session | null;
  onSaved: (session: Session) => void;
}

function toLocalDatetimeInputFromDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function getDefaultLocalDatetime(
  initialDateStr?: string | null,
  initialTimeStr?: string | null
): string {
  if (initialDateStr) {
    const t = initialTimeStr || '14:00';
    return `${initialDateStr}T${t}`;
  }
  const baseDate = new Date();
  baseDate.setMinutes(0, 0, 0);
  baseDate.setHours(baseDate.getHours() + 1);
  return toLocalDatetimeInputFromDate(baseDate);
}

function SessionForm({
  onClose,
  clients,
  sessions,
  zones,
  initialClientId,
  initialType = 'main',
  parentSessionId = null,
  initialDateStr,
  initialTimeStr,
  editingSession = null,
  onSaved,
}: Omit<SessionSheetProps, 'open'>) {
  const isEditing = Boolean(editingSession);
  const resolvedClientId = editingSession?.client_id || initialClientId || '';
  const initialLastParams = resolvedClientId
    ? getLastLaserParamsForClient(sessions, resolvedClientId)
    : null;

  const [clientId, setClientId] = useState(resolvedClientId);
  const [clientSearch, setClientSearch] = useState('');
  const [sessionType, setSessionType] = useState<SessionType>(
    editingSession?.session_type || initialType
  );
  const [status, setStatus] = useState<SessionStatus>(editingSession?.status || 'scheduled');
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    editingSession
      ? toLocalDatetimeInputFromDate(new Date(editingSession.scheduled_at))
      : getDefaultLocalDatetime(initialDateStr, initialTimeStr)
  );
  const [durationMinutes, setDurationMinutes] = useState(
    editingSession?.duration_minutes || (initialType === 'correction' ? 20 : 45)
  );
  const [selectedZoneIds, setSelectedZoneIds] = useState<string[]>(() => {
    if (!editingSession) return [];
    return editingSession.zones
      .map((sz) => sz.zone_id || zones.find((z) => z.name === sz.name)?.id || '')
      .filter(Boolean);
  });
  const [customPrice, setCustomPrice] = useState<string>(
    editingSession ? String(Number(editingSession.total_price)) : '0'
  );
  const [priceManuallyEdited, setPriceManuallyEdited] = useState(Boolean(editingSession));

  // Lazer parametrləri
  const initialParams = editingSession?.laser_params || initialLastParams || {};
  const [laserParams, setLaserParams] = useState<LaserParams>({ ...initialParams });
  const [showParams, setShowParams] = useState<boolean>(
    Boolean(
      initialParams.power_j ||
        initialParams.frequency_hz ||
        initialParams.pulse_ms ||
        initialParams.skin_type
    )
  );

  // Xatırlatma seçimləri (istifadəçi özü təyin edir)
  const [enableCorrectionReminders, setEnableCorrectionReminders] = useState<boolean>(
    editingSession ? editingSession.enable_correction_reminders !== false : true
  );
  const [enablePreSessionReminder, setEnablePreSessionReminder] = useState<boolean>(
    editingSession ? Boolean(editingSession.enable_pre_session_reminder) : false
  );

  const [notes, setNotes] = useState(editingSession?.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const clientsById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const activeZones = useMemo(() => zones.filter((z) => z.is_active), [zones]);

  const selectedZoneItems: SessionZoneItem[] = useMemo(() => {
    return selectedZoneIds
      .map((id) => activeZones.find((z) => z.id === id) || zones.find((z) => z.id === id))
      .filter((z): z is Zone => Boolean(z))
      .map((z) => ({
        zone_id: z.id,
        name: z.name,
        price: sessionType === 'correction' ? 0 : Number(z.default_price),
      }));
  }, [selectedZoneIds, activeZones, zones, sessionType]);

  const calculatedPrice = useMemo(() => {
    if (sessionType === 'correction') return 0;
    return selectedZoneItems.reduce((sum, item) => sum + Number(item.price), 0);
  }, [selectedZoneItems, sessionType]);

  const displayedPrice = priceManuallyEdited ? customPrice : String(calculatedPrice);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    if (!q) return clients.slice(0, 30);
    return clients
      .filter(
        (c) =>
          c.code.toLowerCase().includes(q) ||
          c.full_name.toLowerCase().includes(q) ||
          (c.organization || '').toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          formatPhoneAz(c.phone).toLowerCase().includes(q) ||
          (qDigits.length >= 3 && c.phone.replace(/\D/g, '').includes(qDigits))
      )
      .slice(0, 30);
  }, [clients, clientSearch]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  const nextMainSessionNumber = useMemo(() => {
    if (!clientId) return null;
    return getClientMainSessionCount(sessions, clientId) + 1;
  }, [sessions, clientId]);

  const previousClientParams = useMemo(() => {
    if (!clientId) return null;
    return getLastLaserParamsForClient(sessions, clientId);
  }, [sessions, clientId]);

  // Saat toqquşması (Double-Booking) yoxlaması
  const conflicts = useMemo(() => {
    if (!scheduledLocal || status === 'cancelled') return [];
    const parsed = new Date(scheduledLocal);
    if (Number.isNaN(parsed.getTime())) return [];
    return findSessionConflicts(
      sessions,
      clientsById,
      parsed.toISOString(),
      durationMinutes,
      editingSession?.id
    );
  }, [sessions, clientsById, scheduledLocal, durationMinutes, status, editingSession]);

  const handleSelectClient = (id: string) => {
    setClientId(id);
    const prev = getLastLaserParamsForClient(sessions, id);
    if (prev) {
      setLaserParams({ ...prev });
      setShowParams(true);
    }
  };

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
      const endpoint = editingSession ? `/api/sessions/${editingSession.id}` : '/api/sessions';
      const method = editingSession ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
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
          laser_params: laserParams,
          enable_correction_reminders:
            sessionType === 'main' ? enableCorrectionReminders : false,
          enable_pre_session_reminder:
            status === 'scheduled' ? enablePreSessionReminder : false,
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
      {!initialClientId && !isEditing && (
        <div className="space-y-2">
          <label className="block text-[13px] font-semibold text-[#17201C]">
            Müştəri (M-kod, ad və ya nömrə)
          </label>
          {selectedClient ? (
            <div className="flex items-center justify-between p-3 rounded-2xl bg-white border border-[#1E2925]">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-[#E9EFEA] text-[#1E2925]">
                    {selectedClient.code}
                  </span>
                  <span className="font-semibold text-sm">
                    {selectedClient.full_name || 'Adsız'}
                  </span>
                  {nextMainSessionNumber && sessionType === 'main' && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FBF4EB] text-[#8E6234]">
                      Seans #{nextMainSessionNumber}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#646E68] mt-0.5">
                  {formatPhoneAz(selectedClient.phone)}
                  {selectedClient.organization &&
                  selectedClient.organization.trim().toUpperCase() !==
                    selectedClient.code.toUpperCase()
                    ? ` • ${selectedClient.organization}`
                    : ''}
                </p>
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
                      onClick={() => handleSelectClient(c.id)}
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
                      <span className="text-xs text-[#646E68] ml-2 shrink-0">
                        {formatPhoneAz(c.phone)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {!isEditing && initialClientId && nextMainSessionNumber && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-[#E9EFEA]/70 text-xs text-[#1E2925]">
          <span>
            {sessionType === 'main'
              ? `Bu müştərinin ${nextMainSessionNumber}-cü əsas seansı olacaq`
              : '14 günlük pulsuz korreksiya seansı'}
          </span>
          <span className="font-mono font-bold">
            {sessionType === 'main' ? `#${nextMainSessionNumber}` : 'Korreksiya'}
          </span>
        </div>
      )}

      {!isEditing && (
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
      )}

      {/* Nahiyələr */}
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

      {/* Qiymət & Müddət */}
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

      {/* Tarix, Saat və Status */}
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
            className={`w-full px-3.5 py-2.5 rounded-2xl bg-white border text-sm font-medium focus:outline-none ${
              conflicts.length > 0
                ? 'border-rose-400 focus:border-rose-500'
                : 'border-[#E8E2D9] focus:border-[#1E2925]'
            }`}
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
            {isEditing && <option value="cancelled">Ləğv edilib</option>}
          </select>
        </div>
      </div>

      {/* Double-Booking Xəbərdarlığı */}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1.5 text-rose-800"
        >
          <p className="text-xs font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            Saat Toqquşması! Bu vaxtda artıq seans var:
          </p>
          {conflicts.map((c) => (
            <p key={c.session.id} className="text-xs font-medium pl-5">
              • <span className="font-mono font-bold">{c.startTimeLabel}–{c.endTimeLabel}</span>:{' '}
              {c.client?.code} {c.client?.full_name || 'Müştəri'}
            </p>
          ))}
        </div>
      )}

      {/* Lazer Parametrləri */}
      <div className="rounded-2xl bg-white border border-[#E8E2D9] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowParams((v) => !v)}
          className="w-full px-3.5 py-3 flex items-center justify-between text-xs font-semibold text-[#17201C]"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#B88655]" />
            Lazer Parametrləri (J / Hz / ms / Dəri tipi)
          </span>
          <span className="text-[11px] text-[#646E68]">
            {formatLaserParams(laserParams).join(' · ') || (showParams ? 'Gizlə' : 'Əlavə et')}
          </span>
        </button>

        {showParams && (
          <div className="px-3.5 pb-3.5 pt-1 border-t border-[#F3EFE9] space-y-2.5">
            {previousClientParams && !isEditing && (
              <div className="flex items-center justify-between text-[11px] bg-[#FAF8F5] px-2.5 py-1.5 rounded-xl">
                <span className="text-[#646E68]">
                  Ötən seans: <strong>{formatLaserParams(previousClientParams).join(' · ')}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setLaserParams({ ...previousClientParams })}
                  className="font-semibold text-[#B88655] min-block-size-0"
                >
                  Tətbiq et
                </button>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#646E68] mb-1">
                  Güc (J)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={laserParams.power_j || ''}
                  onChange={(e) =>
                    setLaserParams((p) => ({ ...p, power_j: e.target.value }))
                  }
                  placeholder="14"
                  className="w-full px-2.5 py-2 rounded-xl border border-[#E8E2D9] font-mono text-xs min-block-size-0"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#646E68] mb-1">
                  Tezlik (Hz)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={laserParams.frequency_hz || ''}
                  onChange={(e) =>
                    setLaserParams((p) => ({ ...p, frequency_hz: e.target.value }))
                  }
                  placeholder="10"
                  className="w-full px-2.5 py-2 rounded-xl border border-[#E8E2D9] font-mono text-xs min-block-size-0"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#646E68] mb-1">
                  Nəbz (ms)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={laserParams.pulse_ms || ''}
                  onChange={(e) =>
                    setLaserParams((p) => ({ ...p, pulse_ms: e.target.value }))
                  }
                  placeholder="30"
                  className="w-full px-2.5 py-2 rounded-xl border border-[#E8E2D9] font-mono text-xs min-block-size-0"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#646E68] mb-1">
                  Dəri tipi
                </label>
                <select
                  value={laserParams.skin_type || ''}
                  onChange={(e) =>
                    setLaserParams((p) => ({ ...p, skin_type: e.target.value }))
                  }
                  className="w-full px-2 py-2 rounded-xl border border-[#E8E2D9] text-xs bg-white min-block-size-0"
                >
                  <option value="">—</option>
                  <option value="I">I</option>
                  <option value="II">II</option>
                  <option value="III">III</option>
                  <option value="IV">IV</option>
                  <option value="V">V</option>
                  <option value="VI">VI</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Xatırlatma Seçimləri */}
      <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9] space-y-2.5">
        <p className="text-xs font-bold text-[#17201C] flex items-center gap-1.5">
          <Bell className="w-3.5 h-3.5 text-[#B88655]" />
          WhatsApp Xatırlatma Seçimi
        </p>

        {sessionType === 'main' && (
          <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
            <div>
              <span className="text-xs font-medium text-[#17201C] block">
                10 və 13-cü gün korreksiya xatırlatması
              </span>
              <span className="text-[11px] text-[#646E68]">
                {enableCorrectionReminders
                  ? 'Bu seans üçün xatırlatma aktivdir'
                  : 'Bu seans üçün xatırlatma göndərilməyəcək'}
              </span>
            </div>
            <input
              type="checkbox"
              checked={enableCorrectionReminders}
              onChange={(e) => setEnableCorrectionReminders(e.target.checked)}
              className="w-5 h-5 accent-[#1E2925]"
            />
          </label>
        )}

        {status === 'scheduled' && (
          <label className="flex items-center justify-between gap-3 cursor-pointer py-1 border-t border-[#F3EFE9] pt-2">
            <div>
              <span className="text-xs font-medium text-[#17201C] block">
                Seansdan 1 gün əvvəl xatırlatma
              </span>
              <span className="text-[11px] text-[#646E68]">
                Müştəriyə sabahkı seans saatını xatırlat
              </span>
            </div>
            <input
              type="checkbox"
              checked={enablePreSessionReminder}
              onChange={(e) => setEnablePreSessionReminder(e.target.checked)}
              className="w-5 h-5 accent-[#1E2925]"
            />
          </label>
        )}
      </div>

      {/* Qeyd */}
      <div>
        <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
          Qeyd (istəyə bağlı)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Məs: Endirim edildi, soyutma güclü..."
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="w-full py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-[15px] flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition"
      >
        <CalendarPlus className="w-4 h-4 text-[#E8C7A1]" />
        {saving
          ? 'Yadda saxlanılır...'
          : conflicts.length > 0
          ? 'Toqquşmaya baxmayaraq Saxla'
          : isEditing
          ? 'Dəyişiklikləri Saxla'
          : 'Seansı Yadda Saxla'}
      </button>
    </form>
  );
}

export function SessionSheet(props: SessionSheetProps) {
  const targetClientId = props.editingSession?.client_id || props.initialClientId;
  const initialClient = props.clients.find((c) => c.id === targetClientId);
  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={props.editingSession ? 'Seansı Redaktə Et' : 'Yeni Seans'}
      subtitle={
        initialClient
          ? `${initialClient.code} ${initialClient.full_name}`.trim()
          : 'Müştəri, nahiyələr və vaxt təyin edin'
      }
    >
      {props.open && (
        <SessionForm
          key={`${props.editingSession?.id || 'new'}-${props.initialClientId || ''}-${props.initialType || 'main'}-${props.initialDateStr || ''}-${props.initialTimeStr || ''}`}
          clients={props.clients}
          sessions={props.sessions}
          zones={props.zones}
          initialClientId={props.initialClientId}
          initialType={props.initialType}
          parentSessionId={props.parentSessionId}
          initialDateStr={props.initialDateStr}
          initialTimeStr={props.initialTimeStr}
          editingSession={props.editingSession}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      )}
    </BottomSheet>
  );
}
