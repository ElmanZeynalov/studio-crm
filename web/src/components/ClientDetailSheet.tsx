'use client';

import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  CheckCircle2,
  Edit3,
  MessageCircle,
  Phone,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { CorrectionBadge } from './CorrectionBadge';
import { computeCorrectionStatus } from '@/lib/correction';
import { formatPhoneAz, formatWhatsappUrl } from '@/lib/contactParser';
import { formatLaserParams, getMainSessionNumbersMap } from '@/lib/sessionHelpers';
import { Client, LaserParams, Session, SessionType } from '@/lib/types';

interface ClientDetailSheetProps {
  client: Client | null;
  sessions: Session[];
  open: boolean;
  onClose: () => void;
  onClientUpdated: (client: Client) => void;
  onClientDeleted: () => void;
  onSessionUpdated: (session: Session) => void;
  onOpenEditSession: (session: Session) => void;
  onOpenNewSession: (opts: {
    clientId: string;
    type: SessionType;
    parentSessionId?: string | null;
  }) => void;
}

function formatAzDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('az-AZ', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Baku',
  });
}

function ClientDetailContent({
  client,
  sessions,
  onClose,
  onClientUpdated,
  onClientDeleted,
  onSessionUpdated,
  onOpenEditSession,
  onOpenNewSession,
}: Omit<ClientDetailSheetProps, 'open'> & { client: Client }) {
  const [editing, setEditing] = useState(false);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);
  const [code, setCode] = useState(client.code);
  const [fullName, setFullName] = useState(client.full_name);
  const [organization, setOrganization] = useState(client.organization || '');
  const [phone, setPhone] = useState(client.phone);
  const [notes, setNotes] = useState(client.notes || '');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [error, setError] = useState('');

  const [editingParamsSessionId, setEditingParamsSessionId] = useState<string | null>(null);
  const [paramsDraft, setParamsDraft] = useState<LaserParams>({});

  const sessionNumbers = useMemo(() => getMainSessionNumbersMap(sessions), [sessions]);

  const clientSessions = useMemo(() => {
    return sessions
      .filter((s) => s.client_id === client.id)
      .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
  }, [sessions, client.id]);

  const mainSessionCount = useMemo(
    () =>
      clientSessions.filter((s) => s.status !== 'cancelled' && s.session_type === 'main').length,
    [clientSessions]
  );

  const correctionCount = useMemo(
    () =>
      clientSessions.filter((s) => s.status !== 'cancelled' && s.session_type === 'correction')
        .length,
    [clientSessions]
  );

  const lastVisitSession = useMemo(
    () => clientSessions.find((s) => s.status !== 'cancelled') || null,
    [clientSessions]
  );

  const [historyFilter, setHistoryFilter] = useState<'all' | 'main' | 'correction'>('all');

  const visibleSessions = useMemo(() => {
    if (historyFilter === 'all') return clientSessions;
    return clientSessions.filter((s) => s.session_type === historyFilter);
  }, [clientSessions, historyFilter]);

  const correction = useMemo(
    () => computeCorrectionStatus(clientSessions),
    [clientSessions]
  );

  const totalSpent = useMemo(
    () =>
      clientSessions
        .filter((s) => s.status !== 'cancelled')
        .reduce((sum, s) => sum + Number(s.total_price), 0),
    [clientSessions]
  );

  const canOfferCorrection =
    correction.mainSession &&
    !correction.correctionSession &&
    correction.daysLeft >= 0;

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaveMessage('');
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          full_name: fullName,
          organization,
          phone,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Yenilənmədi');
        return;
      }
      onClientUpdated(data.client);
      setEditing(false);
      setSaveMessage(
        data.icloudSynced
          ? 'Yadda saxlanıldı və iPhone Contacts yeniləndi.'
          : 'Yadda saxlanıldı (iPhone Contacts sinxronu növbəyə alındı).'
      );
    } catch {
      setError('Şəbəkə xətası');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClient = async () => {
    const res = await fetch(`/api/clients/${client.id}`, { method: 'DELETE' });
    if (res.ok) {
      onClientDeleted();
    }
  };

  const patchSession = async (sessionId: string, body: Record<string, unknown>) => {
    const res = await fetch(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = await res.json();
      onSessionUpdated(data.session);
    }
  };

  const deleteSession = async (sessionId: string) => {
    const res = await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteSessionId(null);
      onClientUpdated(client);
    }
  };

  return (
    <div className="space-y-5">
      {/* Müştəri Kartı Xülasə Paneli */}
      <div className="p-4 rounded-2xl bg-[#1E2925] text-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CorrectionBadge summary={correction} />
          <span className="text-[11px] text-[#E8C7A1] font-mono font-semibold">
            {client.code}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <div className="p-2.5 rounded-xl bg-white/10">
            <p className="text-[10px] text-white/70">Ümumi ödəniş</p>
            <p className="font-mono text-base font-bold text-[#E8C7A1] mt-0.5">
              {totalSpent} AZN
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/10">
            <p className="text-[10px] text-white/70">Əsas seans</p>
            <p className="font-mono text-base font-bold mt-0.5">{mainSessionCount} dəfə</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/10">
            <p className="text-[10px] text-white/70">Korreksiya</p>
            <p className="font-mono text-base font-bold mt-0.5">{correctionCount} dəfə</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/10">
            <p className="text-[10px] text-white/70">Son gəliş</p>
            <p className="text-xs font-semibold mt-1 truncate">
              {lastVisitSession
                ? new Date(lastVisitSession.scheduled_at).toLocaleDateString('az-AZ', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'Asia/Baku',
                  })
                : 'Hələ yoxdur'}
            </p>
          </div>
        </div>

        {correction.mainSession && (
          <div className="text-[11px] text-white/85 bg-black/20 px-3 py-2 rounded-xl">
            {correction.correctionSession ? (
              <>
                Korreksiya tarixi:{' '}
                <strong>{formatAzDateTime(correction.correctionSession.scheduled_at)}</strong>
              </>
            ) : correction.daysLeft >= 0 && correction.deadlineIso ? (
              <>
                Pulsuz korreksiya son günü:{' '}
                <strong>
                  {new Date(correction.deadlineIso).toLocaleDateString('az-AZ', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'Asia/Baku',
                  })}
                </strong>{' '}
                ({correction.daysLeft} gün qalıb)
              </>
            ) : (
              <>Son əsas seansın 14 günlük korreksiya müddəti bitib.</>
            )}
          </div>
        )}
      </div>

      {(client.organization || client.notes) && (
        <div className="space-y-1.5">
          {client.organization && (
            <div className="text-xs px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C]">
              <span className="font-semibold text-[#646E68] mr-1">Təşkilat (Org):</span>
              {client.organization}
            </div>
          )}
          {client.notes && (
            <div className="text-xs px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C]">
              <span className="font-semibold text-[#646E68] mr-1">Qeyd:</span>
              {client.notes}
            </div>
          )}
        </div>
      )}

      {client.pending_contact_push && (
        <div className="text-xs px-3 py-2 rounded-xl bg-[#FBF4EB] text-[#8E6234] border border-[#EED9BF]">
          Son redaktə iPhone Contacts sinxronizasiyası gözləyir.
        </div>
      )}

      {saveMessage && (
        <div className="text-xs px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
          {saveMessage}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <a
          href={formatWhatsappUrl(client.phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="py-2.5 px-3 rounded-2xl bg-[#E9EFEA] text-[#1E2925] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition"
        >
          <MessageCircle className="w-4 h-4" /> WhatsApp
        </a>
        <a
          href={`tel:${client.phone}`}
          className="py-2.5 px-3 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition"
        >
          <Phone className="w-4 h-4" /> Zəng et
        </a>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="py-2.5 px-3 rounded-2xl bg-white border border-[#E8E2D9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition"
        >
          <Edit3 className="w-4 h-4" /> {editing ? 'Ləğv et' : 'Redaktə'}
        </button>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveClient}
          className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3"
        >
          <p className="text-xs text-[#646E68]">
            Burada etdiyiniz dəyişiklik iPhone Contacts-da da avtomatik{' '}
            <strong className="text-[#17201C]">
              {code || 'M...'} {fullName}
            </strong>{' '}
            kimi yenilənir.
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#646E68] mb-1">
                M-Kod
              </label>
              <input
                type="text"
                required
                pattern="^M\d+.*"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded-xl border border-[#E8E2D9] font-mono text-sm font-semibold focus:outline-none focus:border-[#1E2925]"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-[#646E68] mb-1">
                Ad Soyad
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aysel Əliyeva"
                className="w-full px-3 py-2 rounded-xl border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#646E68] mb-1">
              Təşkilat / Şirkət (Organization)
            </label>
            <input
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="İstəyə bağlı (iPhone Contacts Organization)"
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#646E68] mb-1">
              Telefon
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D9] text-sm font-mono focus:outline-none focus:border-[#1E2925]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#646E68] mb-1">Qeyd</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Dəri tipi, xüsusi qeydlər..."
              className="w-full px-3 py-2 rounded-xl border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
            />
          </div>
          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-[#1E2925] text-white text-sm font-semibold disabled:opacity-50"
          >
            {saving ? 'Saxlanılır...' : 'Dəyişikliyi Saxla və Telefona Göndər'}
          </button>

          <div className="pt-2 border-t border-[#F3EFE9]">
            {confirmDeleteClient ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-rose-700 font-medium">
                  Müştəri və seansları silinsin?
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteClient(false)}
                    className="px-3 py-1.5 rounded-lg bg-[#F3EFE9] text-xs font-semibold min-block-size-0"
                  >
                    Xeyr
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteClient()}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold min-block-size-0"
                  >
                    Bəli, Sil
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteClient(true)}
                className="text-xs font-semibold text-rose-600 flex items-center gap-1 min-block-size-0"
              >
                <Trash2 className="w-3.5 h-3.5" /> Müştərini sil
              </button>
            )}
          </div>
        </form>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenNewSession({ clientId: client.id, type: 'main' });
          }}
          className="flex-1 py-3 px-4 rounded-2xl bg-[#1E2925] text-white text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition"
        >
          <Plus className="w-4 h-4 text-[#E8C7A1]" /> Yeni Əsas Seans
        </button>

        {canOfferCorrection && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewSession({
                clientId: client.id,
                type: 'correction',
                parentSessionId: correction.mainSession?.id || null,
              });
            }}
            className="flex-1 py-3 px-4 rounded-2xl bg-[#FBF4EB] text-[#8E6234] border border-[#EED9BF] text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <Sparkles className="w-4 h-4" /> Pulsuz Korreksiya ({correction.daysLeft}g)
          </button>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold uppercase tracking-wider text-[#646E68]">
            Gəliş və Ödəniş Tarixçəsi ({clientSessions.length})
          </h3>
          {clientSessions.length > 0 && (
            <div className="flex gap-1 bg-[#F3EFE9] p-0.5 rounded-xl">
              {(
                [
                  ['all', 'Hamısı'],
                  ['main', 'Əsas'],
                  ['correction', 'Korr.'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistoryFilter(key)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold min-block-size-0 ${
                    historyFilter === key
                      ? 'bg-white text-[#17201C] shadow-xs'
                      : 'text-[#646E68]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {visibleSessions.length === 0 ? (
          <p className="text-sm text-[#646E68] bg-white p-4 rounded-2xl border border-[#E8E2D9]">
            {clientSessions.length === 0
              ? 'Hələ heç bir seans qeyd edilməyib.'
              : 'Bu filtrdə seans yoxdur.'}
          </p>
        ) : (
          <div className="space-y-2.5">
            {visibleSessions.map((s) => {
              const seqNum = sessionNumbers.get(s.id);
              const paramTags = formatLaserParams(s.laser_params);
              const remindersEnabled = s.enable_correction_reminders !== false;
              const isEditingParams = editingParamsSessionId === s.id;

              return (
                <div
                  key={s.id}
                  className={`p-3.5 rounded-2xl bg-white border ${
                    s.status === 'cancelled' ? 'border-[#E8E2D9] opacity-60' : 'border-[#E8E2D9]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            s.session_type === 'correction'
                              ? 'bg-[#FBF4EB] text-[#8E6234]'
                              : 'bg-[#E9EFEA] text-[#1E2925]'
                          }`}
                        >
                          {s.session_type === 'correction'
                            ? 'Korreksiya'
                            : `Seans #${seqNum || '—'}`}
                        </span>
                        <span className="text-xs font-medium text-[#646E68]">
                          {formatAzDateTime(s.scheduled_at)}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {s.zones.length > 0 ? (
                          s.zones.map((z, idx) => (
                            <span
                              key={`${s.id}-z-${idx}`}
                              className="text-xs px-2 py-0.5 rounded-lg bg-[#FAF8F5] border border-[#E8E2D9] text-[#17201C]"
                            >
                              {z.name}
                              {s.session_type !== 'correction' && Number(z.price) > 0
                                ? ` · ${Number(z.price)}₼`
                                : ''}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-[#646E68]">Nahiyə qeyd olunmayıb</span>
                        )}
                      </div>

                      {paramTags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {paramTags.map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#F3EFE9] text-[#646E68]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {s.notes && (
                        <p className="text-xs text-[#646E68] mt-1.5 italic">{s.notes}</p>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-mono text-base font-bold text-[#17201C]">
                        {Number(s.total_price)} ₼
                      </p>
                      <span
                        className={`text-[11px] font-semibold ${
                          s.status === 'completed'
                            ? 'text-emerald-700'
                            : s.status === 'cancelled'
                            ? 'text-rose-600'
                            : 'text-amber-700'
                        }`}
                      >
                        {s.status === 'completed'
                          ? 'Tamamlandı'
                          : s.status === 'cancelled'
                          ? 'Ləğv edilib'
                          : 'Planlaşdırılıb'}
                      </span>
                    </div>
                  </div>

                  {/* Redaktə, Xatırlatma, Lazer Parametrləri & Silmə */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2.5 pt-2 border-t border-[#F3EFE9]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenEditSession(s)}
                        className="px-2 py-1 rounded-lg bg-[#FAF8F5] border border-[#E8E2D9] text-[11px] font-semibold text-[#17201C] flex items-center gap-1 min-block-size-0"
                      >
                        <Edit3 className="w-3 h-3" /> Saat/Redaktə
                      </button>

                      {s.status !== 'cancelled' && s.session_type === 'main' && (
                        <button
                          type="button"
                          onClick={() =>
                            void patchSession(s.id, {
                              enable_correction_reminders: !remindersEnabled,
                            })
                          }
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 min-block-size-0 ${
                            remindersEnabled
                              ? 'bg-[#E9EFEA] text-[#1E2925]'
                              : 'bg-[#F3EFE9] text-[#646E68]'
                          }`}
                        >
                          {remindersEnabled ? (
                            <Bell className="w-3 h-3" />
                          ) : (
                            <BellOff className="w-3 h-3" />
                          )}
                          {remindersEnabled ? 'Xatırlatma' : 'Bağlı'}
                        </button>
                      )}

                      {s.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingParams) {
                              setEditingParamsSessionId(null);
                            } else {
                              setEditingParamsSessionId(s.id);
                              setParamsDraft({ ...(s.laser_params || {}) });
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-[#FAF8F5] border border-[#E8E2D9] text-[11px] font-semibold text-[#646E68] flex items-center gap-1 min-block-size-0"
                        >
                          <SlidersHorizontal className="w-3 h-3" /> J/Hz
                        </button>
                      )}
                    </div>

                    {confirmDeleteSessionId === s.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSessionId(null)}
                          className="px-2 py-1 rounded-lg bg-[#F3EFE9] text-[11px] font-semibold min-block-size-0"
                        >
                          Xeyr
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteSession(s.id)}
                          className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold min-block-size-0"
                        >
                          Sil
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label="Seansı sil"
                        onClick={() => setConfirmDeleteSessionId(s.id)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 min-block-size-0 min-inline-size-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {isEditingParams && (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] space-y-2">
                      <div className="grid grid-cols-4 gap-1.5">
                        <input
                          type="text"
                          placeholder="J"
                          value={paramsDraft.power_j || ''}
                          onChange={(e) =>
                            setParamsDraft((p) => ({ ...p, power_j: e.target.value }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-[#E8E2D9] bg-white font-mono text-xs min-block-size-0"
                        />
                        <input
                          type="text"
                          placeholder="Hz"
                          value={paramsDraft.frequency_hz || ''}
                          onChange={(e) =>
                            setParamsDraft((p) => ({ ...p, frequency_hz: e.target.value }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-[#E8E2D9] bg-white font-mono text-xs min-block-size-0"
                        />
                        <input
                          type="text"
                          placeholder="ms"
                          value={paramsDraft.pulse_ms || ''}
                          onChange={(e) =>
                            setParamsDraft((p) => ({ ...p, pulse_ms: e.target.value }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-[#E8E2D9] bg-white font-mono text-xs min-block-size-0"
                        />
                        <select
                          value={paramsDraft.skin_type || ''}
                          onChange={(e) =>
                            setParamsDraft((p) => ({ ...p, skin_type: e.target.value }))
                          }
                          className="px-1.5 py-1.5 rounded-lg border border-[#E8E2D9] bg-white text-xs min-block-size-0"
                        >
                          <option value="">Tip</option>
                          <option value="I">I</option>
                          <option value="II">II</option>
                          <option value="III">III</option>
                          <option value="IV">IV</option>
                          <option value="V">V</option>
                          <option value="VI">VI</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await patchSession(s.id, { laser_params: paramsDraft });
                          setEditingParamsSessionId(null);
                        }}
                        className="w-full py-1.5 rounded-lg bg-[#1E2925] text-white text-xs font-semibold min-block-size-0"
                      >
                        Parametrləri Saxla
                      </button>
                    </div>
                  )}

                  {s.status === 'scheduled' && (
                    <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-[#F3EFE9]">
                      <button
                        type="button"
                        onClick={() => void patchSession(s.id, { status: 'completed' })}
                        className="flex-1 py-1.5 px-2.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-1 min-block-size-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Tamamla
                      </button>
                      <a
                        href={`/api/sessions/${s.id}/ics`}
                        className="py-1.5 px-2.5 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-1 min-block-size-0"
                      >
                        <Calendar className="w-3.5 h-3.5" /> .ics
                      </a>
                      <button
                        type="button"
                        onClick={() => void patchSession(s.id, { status: 'cancelled' })}
                        className="py-1.5 px-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold flex items-center justify-center gap-1 min-block-size-0"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Ləğv
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function ClientDetailSheet(props: ClientDetailSheetProps) {
  if (!props.client) return null;
  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={`${props.client.code} ${props.client.full_name}`.trim()}
      subtitle={
        props.client.organization
          ? `${formatPhoneAz(props.client.phone)} • ${props.client.organization}`
          : formatPhoneAz(props.client.phone)
      }
    >
      <ClientDetailContent
        key={`${props.client.id}-${props.client.updated_at}-${props.open}`}
        client={props.client}
        sessions={props.sessions}
        onClose={props.onClose}
        onClientUpdated={props.onClientUpdated}
        onClientDeleted={props.onClientDeleted}
        onSessionUpdated={props.onSessionUpdated}
        onOpenEditSession={props.onOpenEditSession}
        onOpenNewSession={props.onOpenNewSession}
      />
    </BottomSheet>
  );
}
