'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Home,
  MessageCircle,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import { TodayView } from './TodayView';
import { ClientsView } from './ClientsView';
import { CalendarView } from './CalendarView';
import { StatsView } from './StatsView';
import { BroadcastView } from './BroadcastView';
import { SettingsView } from './SettingsView';
import { ClientDetailSheet } from './ClientDetailSheet';
import { SessionSheet } from './SessionSheet';
import { NewClientSheet } from './NewClientSheet';
import { PinLockScreen } from './PinLockScreen';
import { computeCorrectionStatus } from '@/lib/correction';
import {
  AppSettings,
  Client,
  Session,
  SessionType,
  WhatsappJob,
  Zone,
} from '@/lib/types';

type TabKey = 'today' | 'clients' | 'calendar' | 'stats' | 'broadcast' | 'settings';

interface BootstrapResponse {
  clients: Client[];
  sessions: Session[];
  zones: Zone[];
  whatsapp_jobs: WhatsappJob[];
  settings: AppSettings;
  meta: {
    supabaseConfigured: boolean;
    gatewayConfigured: boolean;
  };
}

export function AppShell({ initialAuthenticated }: { initialAuthenticated: boolean }) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [previousTab, setPreviousTab] = useState<TabKey>('today');
  const [broadcastPreset, setBroadcastPreset] = useState<{
    key: number;
    clientIds: string[];
    message: string;
  } | null>(null);
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(initialAuthenticated);
  const [error, setError] = useState('');

  // Sheets
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [sessionSheetConfig, setSessionSheetConfig] = useState<{
    open: boolean;
    clientId?: string | null;
    type?: SessionType;
    parentSessionId?: string | null;
    dateStr?: string | null;
    timeStr?: string | null;
    editingSession?: Session | null;
  }>({ open: false });
  const [refreshing, setRefreshing] = useState(false);
  const lastIcloudSyncRef = useRef<number>(0);

  const maybeAutoSyncIcloud = useCallback(async (settings: AppSettings) => {
    if (!settings.icloud_apple_id || !settings.icloud_app_password_set) return;
    if (Date.now() - lastIcloudSyncRef.current < 60_000) return;
    lastIcloudSyncRef.current = Date.now();
    try {
      const res = await fetch('/api/contacts/icloud', { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        if (d.pulled > 0 || d.pushed > 0) {
          const fresh = await fetch('/api/bootstrap', { cache: 'no-store' });
          if (fresh.ok) {
            setData((await fresh.json()) as BootstrapResponse);
          }
        }
      }
    } catch {
      // Səssiz davam et
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Məlumatlar yüklənmədi');
      }
      const json = (await res.json()) as BootstrapResponse;
      setData(json);
      setError('');
      void maybeAutoSyncIcloud(json.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xəta baş verdi');
    } finally {
      setLoading(false);
    }
  }, [maybeAutoSyncIcloud]);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    fetch('/api/bootstrap', { cache: 'no-store' })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || 'Məlumatlar yüklənmədi');
        }
        const json = (await res.json()) as BootstrapResponse;
        if (active) {
          setData(json);
          setError('');
          void maybeAutoSyncIcloud(json.settings);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Xəta baş verdi');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated, maybeAutoSyncIcloud]);

  // iPhone-da WhatsApp / Kontaktlardan app-a qayıdanda avtomatik yenilə
  useEffect(() => {
    if (!authenticated) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadBootstrap();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [authenticated, loadBootstrap]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await loadBootstrap();
    } finally {
      setRefreshing(false);
    }
  };

  const selectedClient = useMemo(
    () => data?.clients.find((c) => c.id === selectedClientId) || null,
    [data, selectedClientId]
  );

  const reminderCount = useMemo(() => {
    if (!data) return 0;
    const now = new Date();
    let count = 0;
    for (const c of data.clients) {
      const cs = data.sessions.filter((s) => s.client_id === c.id);
      const summary = computeCorrectionStatus(cs, now);
      if (
        (summary.state === 'day10' || summary.state === 'day13') &&
        summary.mainSession?.enable_correction_reminders !== false
      ) {
        const kind = summary.state === 'day10' ? 'reminder_day10' : 'reminder_day13';
        const job = data.whatsapp_jobs.find(
          (j) =>
            j.client_id === c.id &&
            j.kind === kind &&
            j.session_id === summary.mainSession?.id
        );
        if (!job || (job.status !== 'sent' && job.status !== 'cancelled')) {
          count++;
        }
      }
    }
    for (const job of data.whatsapp_jobs) {
      if (
        job.kind === 'reminder_pre_session' &&
        job.status !== 'sent' &&
        job.status !== 'cancelled' &&
        new Date(job.scheduled_for).getTime() <= now.getTime()
      ) {
        count++;
      }
    }
    return count;
  }, [data]);

  if (!authenticated) {
    return (
      <PinLockScreen
        onUnlocked={() => {
          setAuthenticated(true);
          setLoading(true);
        }}
      />
    );
  }

  if (loading || !data) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 bg-[#FAF8F5]">
        {error ? (
          <div className="text-center space-y-3">
            <p className="text-sm text-rose-600 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="px-4 py-2 rounded-xl bg-[#1E2925] text-white text-xs font-semibold"
            >
              Yenidən yoxla
            </button>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            <div className="w-10 h-10 rounded-full border-2 border-[#1E2925] border-t-transparent animate-spin mx-auto" />
            <p className="text-xs font-medium text-[#646E68]">Yüklənir...</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#FAF8F5] flex flex-col">
      {/* Üst Sağ Ayarlar Çubuğu (Variant A) */}
      <header className="w-full max-w-xl mx-auto px-4 safe-top flex items-center justify-between">
        {activeTab === 'settings' ? (
          <button
            type="button"
            onClick={() => setActiveTab(previousTab === 'settings' ? 'today' : previousTab)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2925] px-3 py-1.5 rounded-full bg-white border border-[#E8E2D9] min-block-size-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Geri qayıt
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#B88655]" />
            <span className="text-xs font-semibold tracking-wide text-[#646E68]">
              {data.settings.salon_name}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Yenilə"
            onClick={() => void handleManualRefresh()}
            className="w-9 h-9 rounded-full flex items-center justify-center border bg-white text-[#17201C] border-[#E8E2D9] min-block-size-0 min-inline-size-0 active:scale-95 transition"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            aria-label="Ayarlar"
            onClick={() => {
              if (activeTab === 'settings') {
                setActiveTab(previousTab === 'settings' ? 'today' : previousTab);
              } else {
                setPreviousTab(activeTab);
                setActiveTab('settings');
              }
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center border transition min-block-size-0 min-inline-size-0 ${
              activeTab === 'settings'
                ? 'bg-[#1E2925] text-[#E8C7A1] border-[#1E2925]'
                : 'bg-white text-[#17201C] border-[#E8E2D9]'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Əsas Məzmun */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 pb-28">
        <div className="pt-2">
          {activeTab === 'today' && (
            <TodayView
              clients={data.clients}
              sessions={data.sessions}
              jobs={data.whatsapp_jobs}
              settings={data.settings}
              gatewayConfigured={data.meta.gatewayConfigured}
              onOpenClient={(c) => setSelectedClientId(c.id)}
              onOpenNewSession={() => setSessionSheetConfig({ open: true, type: 'main' })}
              onSessionUpdated={() => void loadBootstrap()}
              onJobUpdated={() => void loadBootstrap()}
            />
          )}

          {activeTab === 'clients' && (
            <ClientsView
              clients={data.clients}
              sessions={data.sessions}
              icloudConfigured={Boolean(
                data.settings.icloud_apple_id && data.settings.icloud_app_password_set
              )}
              onSelectClient={(c) => setSelectedClientId(c.id)}
              onOpenNewClient={() => setNewClientOpen(true)}
              onOpenSettings={() => {
                setPreviousTab('clients');
                setActiveTab('settings');
              }}
              onRefreshAll={loadBootstrap}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              clients={data.clients}
              sessions={data.sessions}
              settings={data.settings}
              onSelectClient={(c) => setSelectedClientId(c.id)}
              onOpenNewSessionOnDate={(dateStr, timeStr) =>
                setSessionSheetConfig({ open: true, type: 'main', dateStr, timeStr })
              }
            />
          )}

          {activeTab === 'stats' && (
            <StatsView
              clients={data.clients}
              sessions={data.sessions}
              onSelectClient={(c) => setSelectedClientId(c.id)}
              onSendBroadcastToClients={(clientIds, suggestedMessage) => {
                setBroadcastPreset({
                  key: Date.now(),
                  clientIds,
                  message: suggestedMessage,
                });
                setActiveTab('broadcast');
              }}
            />
          )}

          {activeTab === 'broadcast' && (
            <BroadcastView
              key={broadcastPreset?.key || 0}
              clients={data.clients}
              sessions={data.sessions}
              jobs={data.whatsapp_jobs}
              settings={data.settings}
              gatewayConfigured={data.meta.gatewayConfigured}
              initialAudienceIds={broadcastPreset?.clientIds || null}
              initialMessage={broadcastPreset?.message || null}
              onSelectClient={(c) => setSelectedClientId(c.id)}
              onRefreshAll={loadBootstrap}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              zones={data.zones}
              settings={data.settings}
              gatewayConfigured={data.meta.gatewayConfigured}
              supabaseConfigured={data.meta.supabaseConfigured}
              onRefreshAll={loadBootstrap}
            />
          )}
        </div>
      </main>

      {/* iPhone Alt Naviqasiya Paneli (5 əsas tab) */}
      <nav
        aria-label="Əsas naviqasiya"
        className="fixed bottom-0 inset-x-0 z-30 bg-white/90 backdrop-blur-lg border-t border-[#E8E2D9] safe-bottom"
      >
        <div className="max-w-xl mx-auto px-2 pt-1.5 grid grid-cols-5">
          {(
            [
              { key: 'today', label: 'Bu gün', icon: Home, badge: reminderCount },
              { key: 'clients', label: 'Müştərilər', icon: Users, badge: 0 },
              { key: 'calendar', label: 'Təqvim', icon: Calendar, badge: 0 },
              { key: 'stats', label: 'Statistika', icon: BarChart3, badge: 0 },
              { key: 'broadcast', label: 'WhatsApp', icon: MessageCircle, badge: 0 },
            ] as const
          ).map(({ key, label, icon: Icon, badge }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'broadcast') setBroadcastPreset(null);
                  setActiveTab(key);
                }}
                className={`relative py-1.5 flex flex-col items-center justify-center gap-0.5 rounded-xl transition ${
                  active ? 'text-[#1E2925]' : 'text-[#646E68]'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                  {badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#B88655] text-white text-[10px] font-bold flex items-center justify-center">
                      {badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] ${active ? 'font-bold' : 'font-medium'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modallar (Native Dialog Bottom Sheets) */}
      <ClientDetailSheet
        client={selectedClient}
        sessions={data.sessions}
        open={Boolean(selectedClient)}
        onClose={() => setSelectedClientId(null)}
        onClientUpdated={() => void loadBootstrap()}
        onClientDeleted={() => {
          setSelectedClientId(null);
          void loadBootstrap();
        }}
        onSessionUpdated={() => void loadBootstrap()}
        onOpenEditSession={(session) => {
          setSelectedClientId(null);
          setSessionSheetConfig({
            open: true,
            clientId: session.client_id,
            editingSession: session,
          });
        }}
        onOpenNewSession={({ clientId, type, parentSessionId }) => {
          setSessionSheetConfig({
            open: true,
            clientId,
            type,
            parentSessionId,
          });
        }}
      />

      <SessionSheet
        open={sessionSheetConfig.open}
        onClose={() => setSessionSheetConfig({ open: false })}
        clients={data.clients}
        sessions={data.sessions}
        zones={data.zones}
        initialClientId={sessionSheetConfig.clientId}
        initialType={sessionSheetConfig.type}
        parentSessionId={sessionSheetConfig.parentSessionId}
        initialDateStr={sessionSheetConfig.dateStr}
        initialTimeStr={sessionSheetConfig.timeStr}
        editingSession={sessionSheetConfig.editingSession}
        onSaved={() => void loadBootstrap()}
      />

      <NewClientSheet
        open={newClientOpen}
        clients={data.clients}
        onClose={() => setNewClientOpen(false)}
        onCreated={(client) => {
          void loadBootstrap();
          setSelectedClientId(client.id);
        }}
      />
    </div>
  );
}
