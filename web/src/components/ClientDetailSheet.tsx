'use client';

import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  MessageCircle,
  Phone,
  Plus,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { CorrectionBadge } from './CorrectionBadge';
import { computeCorrectionStatus } from '@/lib/correction';
import { formatWhatsappUrl } from '@/lib/contactParser';
import { Client, Session, SessionType } from '@/lib/types';

interface ClientDetailSheetProps {
  client: Client | null;
  sessions: Session[];
  open: boolean;
  onClose: () => void;
  onClientUpdated: (client: Client) => void;
  onSessionUpdated: (session: Session) => void;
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
  });
}

function ClientDetailContent({
  client,
  sessions,
  onClose,
  onClientUpdated,
  onSessionUpdated,
  onOpenNewSession,
}: Omit<ClientDetailSheetProps, 'open'> & { client: Client }) {
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState(client.code);
  const [fullName, setFullName] = useState(client.full_name);
  const [phone, setPhone] = useState(client.phone);
  const [notes, setNotes] = useState(client.notes || '');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [error, setError] = useState('');

  const clientSessions = useMemo(() => {
    return sessions
      .filter((s) => s.client_id === client.id)
      .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
  }, [sessions, client.id]);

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

  const handleSessionStatus = async (sessionId: string, status: 'completed' | 'cancelled') => {
    const res = await fetch(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      const data = await res.json();
      onSessionUpdated(data.session);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CorrectionBadge summary={correction} />
        <span className="text-xs font-medium text-[#646E68]">
          Cəmi: <strong className="text-[#17201C]">{totalSpent} AZN</strong> (
          {clientSessions.filter((s) => s.status !== 'cancelled').length} seans)
        </span>
      </div>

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
        <h3 className="text-[13px] font-bold uppercase tracking-wider text-[#646E68]">
          Seans Tarixçəsi
        </h3>

        {clientSessions.length === 0 ? (
          <p className="text-sm text-[#646E68] bg-white p-4 rounded-2xl border border-[#E8E2D9]">
            Hələ heç bir seans qeyd edilməyib.
          </p>
        ) : (
          <div className="space-y-2.5">
            {clientSessions.map((s) => (
              <div
                key={s.id}
                className={`p-3.5 rounded-2xl bg-white border ${
                  s.status === 'cancelled' ? 'border-[#E8E2D9] opacity-60' : 'border-[#E8E2D9]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          s.session_type === 'correction'
                            ? 'bg-[#FBF4EB] text-[#8E6234]'
                            : 'bg-[#E9EFEA] text-[#1E2925]'
                        }`}
                      >
                        {s.session_type === 'correction' ? 'Korreksiya' : 'Əsas Seans'}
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
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[#646E68]">Nahiyə qeyd olunmayıb</span>
                      )}
                    </div>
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

                {s.status === 'scheduled' && (
                  <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-[#F3EFE9]">
                    <button
                      type="button"
                      onClick={() => handleSessionStatus(s.id, 'completed')}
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
                      onClick={() => handleSessionStatus(s.id, 'cancelled')}
                      className="py-1.5 px-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold flex items-center justify-center gap-1 min-block-size-0"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Ləğv
                    </button>
                  </div>
                )}
              </div>
            ))}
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
      subtitle={props.client.phone}
    >
      <ClientDetailContent
        key={`${props.client.id}-${props.client.updated_at}-${props.open}`}
        client={props.client}
        sessions={props.sessions}
        onClose={props.onClose}
        onClientUpdated={props.onClientUpdated}
        onSessionUpdated={props.onSessionUpdated}
        onOpenNewSession={props.onOpenNewSession}
      />
    </BottomSheet>
  );
}
