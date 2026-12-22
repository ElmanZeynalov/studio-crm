'use client';

import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Check, Clock, Copy, ExternalLink, Plus } from 'lucide-react';
import { getAvailableSlotsForDay } from '@/lib/sessionHelpers';
import { AppSettings, Client, Session } from '@/lib/types';

interface CalendarViewProps {
  clients: Client[];
  sessions: Session[];
  settings: AppSettings;
  onSelectClient: (client: Client) => void;
  onOpenNewSessionOnDate: (dateStr: string, timeStr?: string) => void;
}

function toBakuDateStr(date: Date): string {
  const baku = new Date(date.getTime() + 4 * 60 * 60 * 1000);
  return baku.toISOString().slice(0, 10);
}

export function CalendarView({
  clients,
  sessions,
  settings,
  onSelectClient,
  onOpenNewSessionOnDate,
}: CalendarViewProps) {
  const [selectedDate, setSelectedDate] = useState(() => toBakuDateStr(new Date()));
  const [copiedCal, setCopiedCal] = useState(false);
  const [copiedSlots, setCopiedSlots] = useState(false);
  const [showCalHelp, setShowCalHelp] = useState(false);

  const clientsById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const upcomingDays = useMemo(() => {
    const days: { dateStr: string; dayNum: string; weekDay: string }[] = [];
    const now = new Date();
    for (let i = -2; i < 14; i++) {
      const d = new Date(now.getTime() + i * 86400000);
      const dateStr = toBakuDateStr(d);
      days.push({
        dateStr,
        dayNum: d.toLocaleDateString('az-AZ', { day: '2-digit', timeZone: 'Asia/Baku' }),
        weekDay: d.toLocaleDateString('az-AZ', { weekday: 'short', timeZone: 'Asia/Baku' }),
      });
    }
    return days;
  }, []);

  const sessionCountsByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      if (s.status === 'cancelled') continue;
      const d = toBakuDateStr(new Date(s.scheduled_at));
      map.set(d, (map.get(d) || 0) + 1);
    }
    return map;
  }, [sessions]);

  const daySessions = useMemo(() => {
    return sessions
      .filter(
        (s) => s.status !== 'cancelled' && toBakuDateStr(new Date(s.scheduled_at)) === selectedDate
      )
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  }, [sessions, selectedDate]);

  const availableSlots = useMemo(
    () => getAvailableSlotsForDay(sessions, selectedDate, 45),
    [sessions, selectedDate]
  );

  const httpsFeedUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/api/calendar/${settings.calendar_token}.ics`;
  }, [settings.calendar_token]);

  const webcalUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const host = window.location.host;
    const protocol = window.location.protocol === 'https:' ? 'webcal:' : 'http:';
    return `${protocol}//${host}/api/calendar/${settings.calendar_token}.ics`;
  }, [settings.calendar_token]);

  const copyWebcal = async () => {
    if (!httpsFeedUrl) return;
    await navigator.clipboard.writeText(httpsFeedUrl);
    setCopiedCal(true);
    setTimeout(() => setCopiedCal(false), 2500);
  };

  const copyAvailableSlots = async () => {
    if (availableSlots.length === 0) return;
    const dateLabel = new Date(`${selectedDate}T12:00:00+04:00`).toLocaleDateString('az-AZ', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      timeZone: 'Asia/Baku',
    });
    const text = `${dateLabel} üçün boş saatlarımız:\n${availableSlots.join(', ')}\nSizə hansı saat uyğundur?`;
    await navigator.clipboard.writeText(text);
    setCopiedSlots(true);
    setTimeout(() => setCopiedSlots(false), 2500);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#17201C]">Təqvim</h1>
          <p className="text-xs text-[#646E68]">Seans saatları və Apple Calendar</p>
        </div>

        <button
          type="button"
          onClick={() => onOpenNewSessionOnDate(selectedDate)}
          className="px-3.5 py-2.5 rounded-2xl bg-[#1E2925] text-white text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
        >
          <Plus className="w-4 h-4 text-[#E8C7A1]" /> Vaxt Təyin Et
        </button>
      </div>

      {/* Apple Calendar abunə kartı */}
      <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9] space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#17201C] flex items-center gap-1.5">
              <CalendarIcon className="w-3.5 h-3.5 text-[#B88655]" />
              Apple Calendar Canlı Sinxron
            </p>
            <p className="text-[11px] text-[#646E68] mt-0.5 truncate">
              Seansların iPhone təqvimində görünməsi üçün 1 dəfə qoşun
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={copyWebcal}
              className="px-3 py-2 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center gap-1"
            >
              {copiedCal ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedCal ? 'Kopyalandı' : 'Link'}
            </button>
            {webcalUrl && (
              <a
                href={webcalUrl}
                className="px-3 py-2 rounded-xl bg-[#E9EFEA] text-[#1E2925] text-xs font-semibold flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Qoş
              </a>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCalHelp((v) => !v)}
          className="text-[11px] font-semibold text-[#B88655] underline min-block-size-0"
        >
          {showCalHelp ? 'Bələdçini gizlə' : 'Qoş düyməsi işləmirsə iPhone-da necə qoşulur?'}
        </button>

        {showCalHelp && (
          <ol className="text-[11px] text-[#646E68] space-y-1 bg-[#FAF8F5] p-3 rounded-xl border border-[#F3EFE9] list-decimal pl-5">
            <li>Yuxarıdakı <strong>Link</strong> düyməsinə basıb ünvanı kopyalayın.</li>
            <li>
              iPhone <strong>Settings → Apps → Calendar → Calendar Accounts → Add Account → Other → Add Subscribed Calendar</strong> açın.
            </li>
            <li>
              Linki <strong>Server</strong> yerinə yapışdırıb <strong>Save</strong> edin. (Dərhal görmək üçün hər seansın yanındakı <strong>.ics</strong> düyməsini də basa bilərsiniz.)
            </li>
          </ol>
        )}
      </div>

      {/* Tarix seçici zolaq */}
      <div className="flex items-center gap-2">
        <div className="flex-1 flex gap-2 overflow-x-auto no-scrollbar py-1">
          {upcomingDays.map((d) => {
            const active = d.dateStr === selectedDate;
            const count = sessionCountsByDay.get(d.dateStr) || 0;
            return (
              <button
                key={d.dateStr}
                type="button"
                onClick={() => setSelectedDate(d.dateStr)}
                className={`min-w-[54px] py-2.5 px-2 rounded-2xl flex flex-col items-center justify-center border transition shrink-0 ${
                  active
                    ? 'bg-[#1E2925] text-white border-[#1E2925]'
                    : 'bg-white text-[#17201C] border-[#E8E2D9]'
                }`}
              >
                <span className={`text-[10px] uppercase ${active ? 'text-[#E8C7A1]' : 'text-[#646E68]'}`}>
                  {d.weekDay}
                </span>
                <span className="text-base font-bold font-mono mt-0.5">{d.dayNum}</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full mt-1 ${
                    count > 0 ? (active ? 'bg-[#E8C7A1]' : 'bg-[#B88655]') : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="px-3.5 py-2 rounded-xl bg-white border border-[#E8E2D9] text-xs font-semibold text-[#17201C]"
        />
      </div>

      {/* Seçilmiş günün seansları */}
      <div className="space-y-2.5">
        {daySessions.length === 0 ? (
          <div className="p-5 rounded-2xl bg-white border border-[#E8E2D9] text-center space-y-2">
            <p className="text-sm text-[#646E68]">Bu tarixdə təyin olunmuş seans yoxdur.</p>
            <button
              type="button"
              onClick={() => onOpenNewSessionOnDate(selectedDate)}
              className="text-xs font-semibold text-[#1E2925] underline"
            >
              + Bu günə seans əlavə et
            </button>
          </div>
        ) : (
          daySessions.map((session) => {
            const client = clientsById.get(session.client_id);
            const start = new Date(session.scheduled_at);
            const end = new Date(start.getTime() + (session.duration_minutes || 45) * 60000);
            const fmt = (dt: Date) =>
              dt.toLocaleTimeString('az-AZ', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Baku',
              });

            return (
              <div
                key={session.id}
                className="p-4 rounded-2xl bg-white border border-[#E8E2D9] flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => client && onSelectClient(client)}
                  className="text-left min-w-0 flex-1 min-block-size-0"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#1E2925] bg-[#E9EFEA] px-2 py-0.5 rounded-md">
                      {fmt(start)} – {fmt(end)}
                    </span>
                    <span className="text-[11px] font-semibold text-[#B88655]">
                      {session.session_type === 'correction' ? 'Korreksiya' : 'Əsas'}
                    </span>
                  </div>
                  <p className="font-semibold text-sm text-[#17201C] mt-1.5 truncate">
                    {client?.code} {client?.full_name || ''}
                  </p>
                  <p className="text-xs text-[#646E68] truncate">
                    {session.zones.map((z) => z.name).join(', ') || 'Nahiyə seçilməyib'}
                  </p>
                </button>

                <div className="text-right shrink-0 space-y-1">
                  <p className="font-mono text-sm font-bold text-[#17201C]">
                    {Number(session.total_price)} ₼
                  </p>
                  <a
                    href={`/api/sessions/${session.id}/ics`}
                    className="inline-block px-2.5 py-1 rounded-lg bg-[#F3EFE9] text-[11px] font-semibold text-[#17201C]"
                  >
                    .ics
                  </a>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Boş Saatlar & WhatsApp üçün Kopyala */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold text-[#17201C] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#B88655]" />
              Boş Saatlar (10:00 – 18:30)
            </h2>
            <p className="text-[11px] text-[#646E68]">
              Saata toxunub dərhal seans yazın və ya kopyalayın
            </p>
          </div>
          {availableSlots.length > 0 && (
            <button
              type="button"
              onClick={copyAvailableSlots}
              className="px-3 py-1.5 rounded-xl bg-[#E9EFEA] text-[#1E2925] text-[11px] font-semibold flex items-center gap-1 shrink-0 min-block-size-0"
            >
              {copiedSlots ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedSlots ? 'Kopyalandı' : 'WhatsApp Kopyala'}
            </button>
          )}
        </div>

        {availableSlots.length === 0 ? (
          <p className="text-xs text-[#646E68]">Bu gün üçün boş saat qalmayıb.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {availableSlots.map((timeStr) => (
              <button
                key={timeStr}
                type="button"
                onClick={() => onOpenNewSessionOnDate(selectedDate, timeStr)}
                className="px-2.5 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] font-mono text-xs font-semibold text-[#17201C] active:scale-95 transition min-block-size-0"
              >
                {timeStr}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
