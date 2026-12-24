'use client';

import { useMemo, useState } from 'react';
import {
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
} from 'lucide-react';
import { CorrectionBadge } from './CorrectionBadge';
import { computeCorrectionStatus } from '@/lib/correction';
import { formatWhatsappUrl } from '@/lib/contactParser';
import { formatLaserParams, getMainSessionNumbersMap } from '@/lib/sessionHelpers';
import { AppSettings, Client, Session, WhatsappJob } from '@/lib/types';

interface TodayViewProps {
  clients: Client[];
  sessions: Session[];
  jobs: WhatsappJob[];
  settings: AppSettings;
  gatewayConfigured: boolean;
  onOpenClient: (client: Client) => void;
  onOpenNewSession: () => void;
  onSessionUpdated: (session: Session) => void;
  onJobUpdated: (job: WhatsappJob) => void;
}

function isSameBakuDay(isoA: string, dateB: Date): boolean {
  const offset = 4 * 60 * 60 * 1000;
  const a = new Date(new Date(isoA).getTime() + offset);
  const b = new Date(dateB.getTime() + offset);
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('az-AZ', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TodayView({
  clients,
  sessions,
  jobs,
  settings,
  gatewayConfigured,
  onOpenClient,
  onOpenNewSession,
  onSessionUpdated,
  onJobUpdated,
}: TodayViewProps) {
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const clientsById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const sessionNumbers = useMemo(() => getMainSessionNumbersMap(sessions), [sessions]);
  const now = useMemo(() => new Date(), []);

  const todaySessions = useMemo(() => {
    return sessions
      .filter((s) => s.status !== 'cancelled' && isSameBakuDay(s.scheduled_at, now))
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  }, [sessions, now]);

  const todayRevenue = useMemo(
    () =>
      todaySessions
        .filter((s) => s.status === 'completed')
        .reduce((sum, s) => sum + Number(s.total_price), 0),
    [todaySessions]
  );

  // 10-cu, 13-cü gün və seansdan 1 gün əvvəl xatırlatmaları (yalnız xatırlatması aktiv olan seanslar)
  const dueReminders = useMemo(() => {
    const list: {
      client: Client;
      dayLabel: '10-cu gün' | '13-cü gün' | 'Seans öncəsi';
      job: WhatsappJob | null;
      messageText: string;
      daysLeft: number;
    }[] = [];

    for (const client of clients) {
      const clientSessions = sessions.filter((s) => s.client_id === client.id);
      const summary = computeCorrectionStatus(clientSessions, now);
      if (
        (summary.state === 'day10' || summary.state === 'day13') &&
        summary.mainSession?.enable_correction_reminders !== false
      ) {
        const kind = summary.state === 'day10' ? 'reminder_day10' : 'reminder_day13';
        const matchingJob =
          jobs.find(
            (j) =>
              j.client_id === client.id &&
              j.kind === kind &&
              j.session_id === summary.mainSession?.id
          ) || null;

        if (!matchingJob || (matchingJob.status !== 'sent' && matchingJob.status !== 'cancelled')) {
          const template =
            summary.state === 'day10' ? settings.day10_template : settings.day13_template;
          const displayName = client.full_name?.trim() || client.code;
          const messageText =
            matchingJob?.message_text ||
            template.replace(/\{\{ad\}\}/gi, displayName).replace(/\{\{kod\}\}/gi, client.code);

          list.push({
            client,
            dayLabel: summary.state === 'day10' ? '10-cu gün' : '13-cü gün',
            job: matchingJob,
            messageText,
            daysLeft: summary.daysLeft,
          });
        }
      }
    }

    // Seansdan 1 gün əvvəl xatırlatma işləri
    for (const job of jobs) {
      if (job.kind !== 'reminder_pre_session') continue;
      if (job.status === 'sent' || job.status === 'cancelled') continue;
      if (new Date(job.scheduled_for).getTime() > now.getTime()) continue;
      const client = job.client_id ? clientsById.get(job.client_id) : undefined;
      if (!client) continue;
      list.push({
        client,
        dayLabel: 'Seans öncəsi',
        job,
        messageText: job.message_text,
        daysLeft: 0,
      });
    }

    return list;
  }, [clients, clientsById, sessions, jobs, settings, now]);

  const handleCompleteSession = async (sessionId: string) => {
    const res = await fetch(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    if (res.ok) {
      const data = await res.json();
      onSessionUpdated(data.session);
    }
  };

  const handleQueueJob = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue_job', jobId }),
      });
      if (res.ok) {
        const data = await res.json();
        onJobUpdated(data.job);
      }
    } finally {
      setBusyJobId(null);
    }
  };

  const handleMarkSent = async (jobId: string) => {
    const res = await fetch('/api/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_sent', jobId }),
    });
    if (res.ok) {
      const data = await res.json();
      onJobUpdated(data.job);
    }
  };

  const dateTitle = now.toLocaleDateString('az-AZ', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  });

  return (
    <div className="space-y-6">
      {/* Üst Başlıq & Statistika */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B88655]">
            {dateTitle}
          </p>
          <h1 className="text-2xl font-bold text-[#17201C] mt-0.5">{settings.salon_name}</h1>
        </div>
        <button
          type="button"
          onClick={onOpenNewSession}
          className="px-4 py-2.5 rounded-2xl bg-[#1E2925] text-white text-sm font-semibold flex items-center gap-1.5 shadow-sm active:scale-95 transition shrink-0"
        >
          <Plus className="w-4 h-4 text-[#E8C7A1]" /> Seans
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9]">
          <p className="text-[11px] font-medium text-[#646E68]">Bugünkü seans</p>
          <p className="text-xl font-bold font-mono text-[#17201C] mt-1">
            {todaySessions.length}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9]">
          <p className="text-[11px] font-medium text-[#646E68]">Xatırlatma</p>
          <p className="text-xl font-bold font-mono text-[#B88655] mt-1">
            {dueReminders.length}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#E8E2D9]">
          <p className="text-[11px] font-medium text-[#646E68]">Bugün gəlir</p>
          <p className="text-xl font-bold font-mono text-[#1E2925] mt-1">
            {todayRevenue} ₼
          </p>
        </div>
      </div>

      {/* Korreksiya Xatırlatmaları (10-cu və 13-cü gün) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#B88655]" />
            Korreksiya Xatırlatmaları
          </h2>
          <span className="text-xs text-[#646E68]">10 və 13-cü gün</span>
        </div>

        {dueReminders.length === 0 ? (
          <div className="p-4 rounded-2xl bg-white border border-[#E8E2D9] text-sm text-[#646E68]">
            Bu gün üçün gözləyən korreksiya xatırlatması yoxdur.
          </div>
        ) : (
          <div className="space-y-2.5">
            {dueReminders.map(({ client, dayLabel, job, messageText }) => (
              <div
                key={`${client.id}-${dayLabel}`}
                className="p-4 rounded-2xl bg-white border border-[#EED9BF] space-y-3 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenClient(client)}
                    className="text-left min-w-0 min-block-size-0"
                  >
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-[#FBF4EB] text-[#8E6234] mr-2">
                      {client.code}
                    </span>
                    <span className="font-semibold text-sm text-[#17201C]">
                      {client.full_name || 'Adsız'}
                    </span>
                  </button>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                      dayLabel === '13-cü gün'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {dayLabel}
                  </span>
                </div>

                <p className="text-xs text-[#646E68] bg-[#FAF8F5] p-2.5 rounded-xl border border-[#F3EFE9] leading-relaxed whitespace-pre-wrap break-words">
                  {messageText}
                </p>

                <div className="flex items-center gap-2">
                  <a
                    href={formatWhatsappUrl(client.phone, messageText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (job) void handleMarkSent(job.id);
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-[#1E2925] text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-[#E8C7A1]" />
                    WhatsApp-da Göndər
                  </a>

                  {gatewayConfigured && job && settings.wa_status === 'connected' && (
                    <button
                      type="button"
                      disabled={busyJobId === job.id || job.status === 'queued'}
                      onClick={() => handleQueueJob(job.id)}
                      className="py-2 px-3 rounded-xl bg-[#E9EFEA] text-[#1E2925] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {job.status === 'queued' ? 'Növbədə' : 'Avto At'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bugünkü Seanslar */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#1E2925]" />
            Bugünkü Seanslar
          </h2>
          <span className="text-xs text-[#646E68]">{todaySessions.length} seans</span>
        </div>

        {todaySessions.length === 0 ? (
          <div className="p-5 rounded-2xl bg-white border border-[#E8E2D9] text-center space-y-2">
            <Sparkles className="w-6 h-6 text-[#B88655] mx-auto" />
            <p className="text-sm text-[#646E68]">Bu gün üçün planlaşdırılmış seans yoxdur.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {todaySessions.map((session) => {
              const client = clientsById.get(session.client_id);
              const clientSessions = sessions.filter((s) => s.client_id === session.client_id);
              const correction = computeCorrectionStatus(clientSessions, now);
              const seqNum = sessionNumbers.get(session.id);
              const paramTags = formatLaserParams(session.laser_params);

              return (
                <div
                  key={session.id}
                  className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => client && onOpenClient(client)}
                      className="text-left min-w-0 flex-1 min-block-size-0"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-[#1E2925]">
                          {formatTime(session.scheduled_at)}
                        </span>
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-[#F3EFE9] text-[#17201C]">
                          {client?.code || '—'}
                        </span>
                        <span className="font-semibold text-sm text-[#17201C] truncate">
                          {client?.full_name || 'Müştəri'}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E9EFEA] text-[#1E2925]">
                          {session.session_type === 'correction'
                            ? 'Korreksiya'
                            : `Seans #${seqNum || '—'}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {session.zones.map((z, idx) => (
                          <span
                            key={`${session.id}-z-${idx}`}
                            className="text-xs px-2 py-0.5 rounded-lg bg-[#FAF8F5] border border-[#E8E2D9]"
                          >
                            {z.name}
                          </span>
                        ))}
                      </div>
                      {paramTags.length > 0 && (
                        <p className="text-[10px] font-mono text-[#646E68] mt-1.5">
                          {paramTags.join(' · ')}
                        </p>
                      )}
                    </button>

                    <div className="text-right shrink-0">
                      <p className="font-mono text-base font-bold text-[#17201C]">
                        {Number(session.total_price)} ₼
                      </p>
                      <span
                        className={`text-[11px] font-semibold ${
                          session.status === 'completed' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {session.status === 'completed' ? 'Tamamlandı' : 'Gözləyir'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F3EFE9]">
                    <CorrectionBadge summary={correction} />
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`/api/sessions/${session.id}/ics`}
                        className="px-2.5 py-1.5 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center gap-1 min-block-size-0"
                      >
                        <Calendar className="w-3.5 h-3.5" /> .ics
                      </a>
                      {session.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => handleCompleteSession(session.id)}
                          className="px-3 py-1.5 rounded-xl bg-[#1E2925] text-white text-xs font-semibold flex items-center gap-1 min-block-size-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#E8C7A1]" /> Tamamla
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
