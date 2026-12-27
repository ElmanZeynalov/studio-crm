import { createClient, SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AppSettings,
  Client,
  LaserParams,
  Session,
  SessionStatus,
  SessionType,
  SessionZoneItem,
  WhatsappJob,
  WhatsappJobKind,
  WhatsappJobStatus,
  Zone,
} from './types';
import { addDaysIso } from './correction';
import { normalizePhone } from './contactParser';

function resolveSupabaseCreds(): { url: string; key: string } {
  const url =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.STORAGE_SUPABASE_URL ||
    process.env.CRM_SUPABASE_URL ||
    '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.STORAGE_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRM_SUPABASE_SERVICE_ROLE_KEY ||
    '';
  return { url: url.trim(), key: key.trim() };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = resolveSupabaseCreds();
  return Boolean(url && key);
}

let cachedSupabase: SupabaseClient | null = null;
function getSupabase(): SupabaseClient {
  if (!cachedSupabase) {
    const { url, key } = resolveSupabaseCreds();
    cachedSupabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedSupabase;
}

export function renderMessageTemplate(
  template: string,
  client: Client,
  extra?: { scheduledAt?: string }
): string {
  const displayName = client.full_name?.trim() || client.code;
  const timeStr = extra?.scheduledAt
    ? new Date(extra.scheduledAt).toLocaleTimeString('az-AZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Baku',
      })
    : '';
  return template
    .replace(/\{\{ad\}\}/gi, displayName)
    .replace(/\{\{kod\}\}/gi, client.code)
    .replace(/\{\{saat\}\}/gi, timeStr);
}

// ============================================================================
// Lokal JSON Yaddaş (Supabase env təyin edilmədikdə lokal test/demo üçün)
// ============================================================================
interface LocalDbShape {
  clients: Client[];
  zones: Zone[];
  sessions: Session[];
  whatsapp_jobs: WhatsappJob[];
  settings: AppSettings;
}

const LOCAL_DB_PATH = path.join(process.cwd(), '.data', 'db.json');

function createSeedData(): LocalDbShape {
  const now = new Date();
  const isoAgo = (days: number, hour = 14) => {
    const d = new Date(now.getTime() - days * 86400000);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const isoToday = (hour: number, minute = 0) => {
    const d = new Date(now);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };

  const zones: Zone[] = [
    { id: 'z-1', name: 'Üz', default_price: 15, sort_order: 1, is_active: true },
    { id: 'z-2', name: 'Qoltuqaltı', default_price: 10, sort_order: 2, is_active: true },
    { id: 'z-3', name: 'Qol (tam)', default_price: 25, sort_order: 3, is_active: true },
    { id: 'z-4', name: 'Qol (yarım)', default_price: 15, sort_order: 4, is_active: true },
    { id: 'z-5', name: 'Bikini (dərin)', default_price: 25, sort_order: 5, is_active: true },
    { id: 'z-6', name: 'Ayaq (tam)', default_price: 40, sort_order: 6, is_active: true },
    { id: 'z-7', name: 'Ayaq (dizdən aşağı)', default_price: 25, sort_order: 7, is_active: true },
    { id: 'z-8', name: 'Bel', default_price: 20, sort_order: 8, is_active: true },
    { id: 'z-9', name: 'Qarın', default_price: 15, sort_order: 9, is_active: true },
    { id: 'z-10', name: 'Bütün bədən', default_price: 85, sort_order: 10, is_active: true },
  ];

  const c1: Client = {
    id: 'c-1042',
    code: 'M1042',
    full_name: 'Aysel Əliyeva',
    organization: '',
    phone: '+994503214567',
    notes: 'Həssas dəri, aşağı güc',
    icloud_href: null,
    icloud_etag: null,
    pending_contact_push: false,
    created_at: isoAgo(30),
    updated_at: isoAgo(10),
  };
  const c2: Client = {
    id: 'c-1085',
    code: 'M1085',
    full_name: 'Nərmin Həsənova',
    organization: '',
    phone: '+994557891234',
    notes: '',
    icloud_href: null,
    icloud_etag: null,
    pending_contact_push: false,
    created_at: isoAgo(25),
    updated_at: isoAgo(13),
  };
  const c3: Client = {
    id: 'c-1103',
    code: 'M1103',
    full_name: 'Günel Məmmədova',
    organization: '',
    phone: '+994704569876',
    notes: 'Bütün bədən paketi',
    icloud_href: null,
    icloud_etag: null,
    pending_contact_push: false,
    created_at: isoAgo(18),
    updated_at: isoAgo(3),
  };
  const c4: Client = {
    id: 'c-1120',
    code: 'M1120',
    full_name: 'Leyla Quliyeva',
    organization: '',
    phone: '+994516543210',
    notes: '',
    icloud_href: null,
    icloud_etag: null,
    pending_contact_push: false,
    created_at: isoAgo(40),
    updated_at: isoAgo(20),
  };
  const c5: Client = {
    id: 'c-0912',
    code: 'M0912',
    full_name: 'Günay Kərimova',
    organization: '',
    phone: '+994508887766',
    notes: 'Uzun müddətdir gəlməyən nümunə müştəri',
    icloud_href: null,
    icloud_etag: null,
    pending_contact_push: false,
    created_at: isoAgo(90),
    updated_at: isoAgo(68),
  };

  const s1Time = isoAgo(10, 15);
  const s2Time = isoAgo(13, 12);
  const s3Time = isoAgo(3, 16);
  const s4Time = isoToday(15, 30);
  const s5Time = isoToday(17, 0);
  const s6Time = isoAgo(68, 13);

  const sessions: Session[] = [
    {
      id: 's-1',
      client_id: c1.id,
      session_type: 'main',
      status: 'completed',
      scheduled_at: s1Time,
      duration_minutes: 45,
      zones: [
        { zone_id: 'z-2', name: 'Qoltuqaltı', price: 10 },
        { zone_id: 'z-3', name: 'Qol (tam)', price: 25 },
        { zone_id: 'z-5', name: 'Bikini (dərin)', price: 25 },
      ],
      total_price: 60,
      correction_deadline: addDaysIso(s1Time, 14),
      parent_session_id: null,
      laser_params: { power_j: '14', frequency_hz: '10', pulse_ms: '30', skin_type: 'III' },
      enable_correction_reminders: true,
      enable_pre_session_reminder: false,
      notes: '',
      created_at: s1Time,
      updated_at: s1Time,
    },
    {
      id: 's-2',
      client_id: c2.id,
      session_type: 'main',
      status: 'completed',
      scheduled_at: s2Time,
      duration_minutes: 60,
      zones: [
        { zone_id: 'z-6', name: 'Ayaq (tam)', price: 40 },
        { zone_id: 'z-1', name: 'Üz', price: 15 },
      ],
      total_price: 55,
      correction_deadline: addDaysIso(s2Time, 14),
      parent_session_id: null,
      laser_params: { power_j: '16', frequency_hz: '8', pulse_ms: '25', skin_type: 'II' },
      enable_correction_reminders: true,
      enable_pre_session_reminder: false,
      notes: '',
      created_at: s2Time,
      updated_at: s2Time,
    },
    {
      id: 's-3',
      client_id: c3.id,
      session_type: 'main',
      status: 'completed',
      scheduled_at: s3Time,
      duration_minutes: 75,
      zones: [{ zone_id: 'z-10', name: 'Bütün bədən', price: 85 }],
      total_price: 80,
      correction_deadline: addDaysIso(s3Time, 14),
      parent_session_id: null,
      laser_params: { power_j: '12', frequency_hz: '10', pulse_ms: '35', skin_type: 'IV' },
      enable_correction_reminders: true,
      enable_pre_session_reminder: false,
      notes: '5 AZN endirim edildi',
      created_at: s3Time,
      updated_at: s3Time,
    },
    {
      id: 's-4',
      client_id: c4.id,
      session_type: 'main',
      status: 'scheduled',
      scheduled_at: s4Time,
      duration_minutes: 45,
      zones: [
        { zone_id: 'z-2', name: 'Qoltuqaltı', price: 10 },
        { zone_id: 'z-7', name: 'Ayaq (dizdən aşağı)', price: 25 },
      ],
      total_price: 35,
      correction_deadline: addDaysIso(s4Time, 14),
      parent_session_id: null,
      laser_params: {},
      enable_correction_reminders: true,
      enable_pre_session_reminder: true,
      notes: '',
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
    {
      id: 's-5',
      client_id: c1.id,
      session_type: 'correction',
      status: 'scheduled',
      scheduled_at: s5Time,
      duration_minutes: 20,
      zones: [{ zone_id: 'z-3', name: 'Qol (tam)', price: 0 }],
      total_price: 0,
      correction_deadline: null,
      parent_session_id: 's-1',
      laser_params: { power_j: '14', frequency_hz: '10', pulse_ms: '30', skin_type: 'III' },
      enable_correction_reminders: false,
      enable_pre_session_reminder: false,
      notes: '14 günlük pulsuz korreksiya',
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
    {
      id: 's-6',
      client_id: c5.id,
      session_type: 'main',
      status: 'completed',
      scheduled_at: s6Time,
      duration_minutes: 45,
      zones: [
        { zone_id: 'z-6', name: 'Ayaq (tam)', price: 40 },
        { zone_id: 'z-2', name: 'Qoltuqaltı', price: 10 },
      ],
      total_price: 50,
      correction_deadline: addDaysIso(s6Time, 14),
      parent_session_id: null,
      laser_params: { power_j: '15', frequency_hz: '9', pulse_ms: '30', skin_type: 'III' },
      enable_correction_reminders: true,
      enable_pre_session_reminder: false,
      notes: '',
      created_at: s6Time,
      updated_at: s6Time,
    },
  ];

  const settings: AppSettings = {
    id: 1,
    salon_name: 'Lazer Studio',
    calendar_token: 'demo-calendar-token-987654',
    shortcut_token: 'demo-shortcut-token-123456',
    day10_template:
      'Salam, {{ad}}! Lazer epilyasiya seansınızdan 10 gün keçdi. Pulsuz korreksiya üçün son 4 gününüz qalıb. Uyğun vaxt təyin etmək istəyirsinizsə yazın.',
    day13_template:
      'Salam, {{ad}}! Xatırladaq ki, pulsuz korreksiya müddətiniz sabah (14-cü gün) bitir. Gəlmək istəyirsinizsə bu gün vaxt təyin edək.',
    pre_session_template:
      'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.',
    auto_send_reminders: false,
    reminder_send_hour: 10,
    icloud_apple_id: null,
    icloud_app_password: null,
    icloud_last_sync_at: null,
    wa_status: 'disconnected',
    wa_qr: null,
    wa_phone: null,
    wa_last_seen_at: null,
  };

  const whatsapp_jobs: WhatsappJob[] = [
    {
      id: 'j-1',
      client_id: c1.id,
      session_id: 's-1',
      kind: 'reminder_day10',
      phone: c1.phone,
      message_text: renderMessageTemplate(settings.day10_template, c1),
      scheduled_for: isoToday(10, 0),
      status: 'pending',
      error_message: null,
      sent_at: null,
      created_at: s1Time,
    },
    {
      id: 'j-2',
      client_id: c2.id,
      session_id: 's-2',
      kind: 'reminder_day13',
      phone: c2.phone,
      message_text: renderMessageTemplate(settings.day13_template, c2),
      scheduled_for: isoToday(10, 0),
      status: 'pending',
      error_message: null,
      sent_at: null,
      created_at: s2Time,
    },
  ];

  return { clients: [c1, c2, c3, c4, c5], zones, sessions, whatsapp_jobs, settings };
}

function readLocalDb(): LocalDbShape {
  if (process.env.VERCEL) {
    throw new Error(
      'Vercel-də SUPABASE_URL və SUPABASE_SERVICE_ROLE_KEY təyin edilməyib (Settings → Environment Variables).'
    );
  }
  try {
    if (fs.existsSync(LOCAL_DB_PATH)) {
      const raw = fs.readFileSync(LOCAL_DB_PATH, 'utf-8');
      return JSON.parse(raw) as LocalDbShape;
    }
  } catch {
    // yenidən yarat
  }
  const seed = createSeedData();
  writeLocalDb(seed);
  return seed;
}

function writeLocalDb(data: LocalDbShape) {
  const dir = path.dirname(LOCAL_DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

// ============================================================================
// Birləşdirilmiş Data API
// ============================================================================
export const db = {
  async getSettings(): Promise<AppSettings> {
    if (!isSupabaseConfigured()) {
      const s = readLocalDb().settings;
      return {
        ...s,
        icloud_app_password_set: Boolean(s.icloud_app_password),
        icloud_app_password: null,
      };
    }
    const { data, error } = await getSupabase()
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      icloud_app_password_set: Boolean(data.icloud_app_password),
      icloud_app_password: null,
    };
  },

  async getIcloudCredentials(): Promise<{ appleId: string | null; appPassword: string | null }> {
    if (!isSupabaseConfigured()) {
      const s = readLocalDb().settings;
      return {
        appleId: s.icloud_apple_id || null,
        appPassword: s.icloud_app_password || null,
      };
    }
    const { data } = await getSupabase()
      .from('app_settings')
      .select('icloud_apple_id, icloud_app_password')
      .eq('id', 1)
      .maybeSingle();
    return {
      appleId: data?.icloud_apple_id || null,
      appPassword: data?.icloud_app_password || null,
    };
  },

  async touchIcloudSyncAt(): Promise<void> {
    const now = new Date().toISOString();
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.settings.icloud_last_sync_at = now;
      writeLocalDb(data);
      return;
    }
    await getSupabase().from('app_settings').update({ icloud_last_sync_at: now }).eq('id', 1);
  },

  async updateSettings(
    patch: Partial<AppSettings> & { icloud_app_password?: string | null }
  ): Promise<AppSettings> {
    const cleanPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    const allowed: (keyof AppSettings)[] = [
      'salon_name',
      'day10_template',
      'day13_template',
      'pre_session_template',
      'auto_send_reminders',
      'reminder_send_hour',
      'icloud_apple_id',
    ];
    for (const k of allowed) {
      if (patch[k] !== undefined) cleanPatch[k] = patch[k];
    }
    if (patch.icloud_app_password !== undefined && patch.icloud_app_password !== '***') {
      cleanPatch.icloud_app_password = patch.icloud_app_password || null;
    }

    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.settings = { ...data.settings, ...cleanPatch } as AppSettings;
      writeLocalDb(data);
      return this.getSettings();
    }
    const { error } = await getSupabase()
      .from('app_settings')
      .update(cleanPatch)
      .eq('id', 1);
    if (error) throw new Error(error.message);
    return this.getSettings();
  },

  async listClients(): Promise<Client[]> {
    if (!isSupabaseConfigured()) {
      return [...readLocalDb().clients]
        .map((c) => ({ ...c, organization: c.organization || '' }))
        .sort((a, b) => a.code.localeCompare(b.code));
    }
    const { data, error } = await getSupabase()
      .from('clients')
      .select('*')
      .order('code', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map((c) => ({ ...c, organization: c.organization || '' }));
  },

  async getClient(id: string): Promise<Client | null> {
    if (!isSupabaseConfigured()) {
      const found = readLocalDb().clients.find((c) => c.id === id) || null;
      return found ? { ...found, organization: found.organization || '' } : null;
    }
    const { data } = await getSupabase().from('clients').select('*').eq('id', id).maybeSingle();
    return data ? { ...data, organization: data.organization || '' } : null;
  },

  async upsertClientFromSync(input: {
    code: string;
    full_name: string;
    organization?: string;
    phone: string;
  }): Promise<{ client: Client; created: boolean }> {
    const code = input.code.trim().toUpperCase();
    const fullName = input.full_name.trim();
    const organization = (input.organization || code).trim();
    const phone = normalizePhone(input.phone);

    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.clients.findIndex((c) => c.code.toUpperCase() === code);
      const now = new Date().toISOString();
      if (idx >= 0) {
        if (!data.clients[idx].pending_contact_push) {
          data.clients[idx] = {
            ...data.clients[idx],
            full_name: fullName || data.clients[idx].full_name,
            organization: organization || data.clients[idx].organization || '',
            phone: phone || data.clients[idx].phone,
            updated_at: now,
          };
          writeLocalDb(data);
        }
        return { client: data.clients[idx], created: false };
      }
      const created: Client = {
        id: crypto.randomUUID(),
        code,
        full_name: fullName,
        organization,
        phone,
        notes: '',
        icloud_href: null,
        icloud_etag: null,
        pending_contact_push: false,
        created_at: now,
        updated_at: now,
      };
      data.clients.push(created);
      writeLocalDb(data);
      return { client: created, created: true };
    }

    const sb = getSupabase();
    const { data: existing } = await sb
      .from('clients')
      .select('*')
      .ilike('code', code)
      .maybeSingle();

    if (existing) {
      if (!existing.pending_contact_push) {
        const updatePayload: Record<string, unknown> = {
          full_name: fullName || existing.full_name,
          organization: organization || existing.organization || '',
          phone: phone || existing.phone,
          updated_at: new Date().toISOString(),
        };
        let { data: updated, error } = await sb
          .from('clients')
          .update(updatePayload)
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error && error.message.includes('organization')) {
          delete updatePayload.organization;
          ({ data: updated, error } = await sb
            .from('clients')
            .update(updatePayload)
            .eq('id', existing.id)
            .select('*')
            .single());
        }
        if (error) throw new Error(error.message);
        return { client: { ...updated, organization: updated.organization || '' }, created: false };
      }
      return { client: { ...existing, organization: existing.organization || '' }, created: false };
    }

    const insertPayload: Record<string, unknown> = {
      code,
      full_name: fullName,
      organization,
      phone,
      pending_contact_push: false,
    };
    let { data: created, error } = await sb
      .from('clients')
      .insert(insertPayload)
      .select('*')
      .single();
    if (error && error.message.includes('organization')) {
      delete insertPayload.organization;
      ({ data: created, error } = await sb
        .from('clients')
        .insert(insertPayload)
        .select('*')
        .single());
    }
    if (error) throw new Error(error.message);
    return { client: { ...created, organization: created.organization || '' }, created: true };
  },

  async syncPulledIcloudContactsBulk(
    contacts: {
      code: string;
      fullName: string;
      organization: string;
      phone: string;
      href: string;
      etag: string | null;
    }[]
  ): Promise<{ pulled: number }> {
    const now = new Date().toISOString();
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      let pulled = 0;
      for (const input of contacts) {
        const idx = data.clients.findIndex(
          (c) => c.code.toUpperCase() === input.code.toUpperCase() || c.icloud_href === input.href
        );
        if (idx >= 0) {
          const existing = data.clients[idx];
          if (existing.pending_contact_push) {
            if (!existing.icloud_href) {
              data.clients[idx] = { ...existing, icloud_href: input.href, icloud_etag: input.etag };
            }
            continue;
          }
          const changed =
            existing.icloud_etag !== input.etag ||
            existing.code !== input.code ||
            existing.full_name !== input.fullName ||
            (existing.organization || '') !== input.organization ||
            existing.phone !== input.phone;
          if (changed) {
            data.clients[idx] = {
              ...existing,
              code: input.code,
              full_name: input.fullName,
              organization: input.organization,
              phone: input.phone,
              icloud_href: input.href,
              icloud_etag: input.etag,
              updated_at: now,
            };
            pulled++;
          }
        } else {
          data.clients.push({
            id: crypto.randomUUID(),
            code: input.code,
            full_name: input.fullName,
            organization: input.organization,
            phone: input.phone,
            notes: '',
            icloud_href: input.href,
            icloud_etag: input.etag,
            pending_contact_push: false,
            created_at: now,
            updated_at: now,
          });
          pulled++;
        }
      }
      writeLocalDb(data);
      return { pulled };
    }

    const sb = getSupabase();
    const { data: allRows, error: fetchErr } = await sb.from('clients').select('*');
    if (fetchErr) throw new Error(fetchErr.message);

    const existingList = allRows || [];
    const hasOrgCol =
      existingList.length === 0 ? true : Object.prototype.hasOwnProperty.call(existingList[0], 'organization');

    const byHref = new Map<string, (typeof existingList)[number]>();
    const byCode = new Map<string, (typeof existingList)[number]>();
    const touchedIds = new Set<string>();
    for (const row of existingList) {
      if (row.icloud_href) byHref.set(row.icloud_href, row);
      if (row.code) byCode.set(String(row.code).toUpperCase(), row);
    }

    const ops: (() => Promise<void>)[] = [];
    const toInsert: Record<string, unknown>[] = [];
    let pulled = 0;

    for (const input of contacts) {
      const existing = byHref.get(input.href) || byCode.get(input.code.toUpperCase());
      if (existing) {
        touchedIds.add(existing.id);
        const hasCorruptedLegacyData =
          String(existing.full_name || '').includes('&#') ||
          /^\+0\d{9}13$/.test(String(existing.phone || ''));

        if (existing.pending_contact_push && !hasCorruptedLegacyData) {
          if (!existing.icloud_href) {
            ops.push(async () => {
              await sb
                .from('clients')
                .update({ icloud_href: input.href, icloud_etag: input.etag })
                .eq('id', existing.id);
            });
          }
          continue;
        }

        const existingOrg = String(existing.organization || '');
        const changed =
          hasCorruptedLegacyData ||
          existing.icloud_etag !== input.etag ||
          existing.code !== input.code ||
          existing.full_name !== input.fullName ||
          existing.phone !== input.phone ||
          (hasOrgCol && existingOrg !== input.organization);

        if (changed) {
          pulled++;
          ops.push(async () => {
            const payload: Record<string, unknown> = {
              code: input.code,
              full_name: input.fullName,
              phone: input.phone,
              icloud_href: input.href,
              icloud_etag: input.etag,
              updated_at: now,
            };
            if (hasCorruptedLegacyData && existing.pending_contact_push) {
              payload.pending_contact_push = false;
            }
            if (hasOrgCol) payload.organization = input.organization;
            const { error } = await sb.from('clients').update(payload).eq('id', existing.id);
            if (error && hasOrgCol && error.message.includes('organization')) {
              delete payload.organization;
              await sb.from('clients').update(payload).eq('id', existing.id);
            }
          });
        }
      } else {
        pulled++;
        const row: Record<string, unknown> = {
          code: input.code,
          full_name: input.fullName,
          phone: input.phone,
          icloud_href: input.href,
          icloud_etag: input.etag,
          pending_contact_push: false,
        };
        if (hasOrgCol) row.organization = input.organization;
        toInsert.push(row);
      }
    }

    // iCloud cavabında gəlməyən, amma köhnə &#13; / +0...13 qalmış sətirləri də təmizlə
    for (const row of existingList) {
      if (touchedIds.has(row.id)) continue;
      const rawName = String(row.full_name || '');
      const rawPhone = String(row.phone || '');
      const cleanedName = rawName.replace(/&#(?:13|10);/gi, '').trim();
      const azCorruptedMatch = rawPhone.match(/^\+0((?:10|12|50|51|55|60|70|77|99)\d{7})13$/);
      const cleanedPhone = azCorruptedMatch ? `+994${azCorruptedMatch[1]}` : rawPhone;
      if (cleanedName !== rawName || cleanedPhone !== rawPhone) {
        pulled++;
        ops.push(async () => {
          await sb
            .from('clients')
            .update({
              full_name: cleanedName,
              phone: cleanedPhone,
              updated_at: now,
            })
            .eq('id', row.id);
        });
      }
    }

    // 25-lik paralel paketlərlə yenilə ki, Vercel timeout-a düşməsin
    const CHUNK = 25;
    for (let i = 0; i < ops.length; i += CHUNK) {
      await Promise.all(ops.slice(i, i + CHUNK).map((fn) => fn()));
    }

    if (toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += 100) {
        const chunk = toInsert.slice(i, i + 100);
        let { error } = await sb.from('clients').insert(chunk);
        if (error && error.message.includes('organization')) {
          const stripped = chunk.map((r) => {
            const copy = { ...r };
            delete copy.organization;
            return copy;
          });
          ({ error } = await sb.from('clients').insert(stripped));
        }
        if (error) console.error('[icloud] bulk insert error:', error.message);
      }
    }

    return { pulled };
  },

  async syncPulledIcloudContact(input: {
    code: string;
    fullName: string;
    organization?: string;
    phone: string;
    href: string;
    etag: string | null;
  }): Promise<'inserted' | 'updated' | 'linked' | 'skipped'> {
    await this.syncPulledIcloudContactsBulk([
      {
        code: input.code,
        fullName: input.fullName,
        organization: input.organization || '',
        phone: input.phone,
        href: input.href,
        etag: input.etag,
      },
    ]);
    return 'updated';
  },

  async listPendingPushClients(): Promise<Client[]> {
    if (!isSupabaseConfigured()) {
      return readLocalDb().clients.filter((c) => c.pending_contact_push);
    }
    const { data } = await getSupabase()
      .from('clients')
      .select('*')
      .eq('pending_contact_push', true);
    return data || [];
  },

  async markClientIcloudPushed(id: string, href: string, etag: string | null): Promise<void> {
    const now = new Date().toISOString();
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.clients.findIndex((c) => c.id === id);
      if (idx >= 0) {
        data.clients[idx] = {
          ...data.clients[idx],
          icloud_href: href,
          icloud_etag: etag,
          pending_contact_push: false,
          updated_at: now,
        };
        writeLocalDb(data);
      }
      return;
    }
    await getSupabase()
      .from('clients')
      .update({
        icloud_href: href,
        icloud_etag: etag,
        pending_contact_push: false,
        updated_at: now,
      })
      .eq('id', id);
  },

  async createClient(input: {
    code: string;
    full_name: string;
    organization?: string;
    phone: string;
    notes?: string;
    pushToContact?: boolean;
  }): Promise<Client> {
    const code = input.code.trim().toUpperCase();
    const fullName = input.full_name.trim();
    const organization = (input.organization || code).trim();
    const phone = normalizePhone(input.phone);
    const notes = (input.notes || '').trim();
    const push = input.pushToContact ?? true;

    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      if (data.clients.some((c) => c.code.toUpperCase() === code)) {
        throw new Error(`${code} kodlu müştəri artıq mövcuddur.`);
      }
      const now = new Date().toISOString();
      const created: Client = {
        id: crypto.randomUUID(),
        code,
        full_name: fullName,
        organization,
        phone,
        notes,
        icloud_href: null,
        icloud_etag: null,
        pending_contact_push: push,
        created_at: now,
        updated_at: now,
      };
      data.clients.push(created);
      writeLocalDb(data);
      return created;
    }

    const insertPayload: Record<string, unknown> = {
      code,
      full_name: fullName,
      organization,
      phone,
      notes,
      pending_contact_push: push,
    };
    let { data, error } = await getSupabase()
      .from('clients')
      .insert(insertPayload)
      .select('*')
      .single();
    if (error && error.message.includes('organization')) {
      delete insertPayload.organization;
      ({ data, error } = await getSupabase()
        .from('clients')
        .insert(insertPayload)
        .select('*')
        .single());
    }
    if (error) throw new Error(error.message);
    return { ...data, organization: data.organization || '' };
  },

  async updateClient(
    id: string,
    patch: {
      code?: string;
      full_name?: string;
      organization?: string;
      phone?: string;
      notes?: string;
    }
  ): Promise<Client> {
    const updateFields: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    let contactChanged = false;
    if (patch.code !== undefined) {
      const nextCode = patch.code.trim().toUpperCase();
      updateFields.code = nextCode;
      if (patch.organization === undefined) {
        updateFields.organization = nextCode;
      }
      contactChanged = true;
    }
    if (patch.full_name !== undefined) {
      updateFields.full_name = patch.full_name.trim();
      contactChanged = true;
    }
    if (patch.organization !== undefined) {
      updateFields.organization = patch.organization.trim();
      contactChanged = true;
    }
    if (patch.phone !== undefined) {
      updateFields.phone = normalizePhone(patch.phone);
      contactChanged = true;
    }
    if (patch.notes !== undefined) {
      updateFields.notes = patch.notes.trim();
    }
    if (contactChanged) {
      updateFields.pending_contact_push = true;
    }

    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.clients.findIndex((c) => c.id === id);
      if (idx === -1) throw new Error('Müştəri tapılmadı');
      data.clients[idx] = { ...data.clients[idx], ...updateFields } as Client;
      writeLocalDb(data);
      return data.clients[idx];
    }

    let { data, error } = await getSupabase()
      .from('clients')
      .update(updateFields)
      .eq('id', id)
      .select('*')
      .single();
    if (error && error.message.includes('organization')) {
      delete updateFields.organization;
      ({ data, error } = await getSupabase()
        .from('clients')
        .update(updateFields)
        .eq('id', id)
        .select('*')
        .single());
    }
    if (error) throw new Error(error.message);
    return { ...data, organization: data.organization || '' };
  },

  async deleteClient(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.clients = data.clients.filter((c) => c.id !== id);
      data.sessions = data.sessions.filter((s) => s.client_id !== id);
      data.whatsapp_jobs = data.whatsapp_jobs.filter((j) => j.client_id !== id);
      writeLocalDb(data);
      return;
    }
    const { error } = await getSupabase().from('clients').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  async listZones(): Promise<Zone[]> {
    if (!isSupabaseConfigured()) {
      return [...readLocalDb().zones].sort((a, b) => a.sort_order - b.sort_order);
    }
    const { data, error } = await getSupabase()
      .from('zones')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  },

  async createZone(input: { name: string; default_price: number }): Promise<Zone> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const maxOrder = data.zones.reduce((m, z) => Math.max(m, z.sort_order), 0);
      const created: Zone = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        default_price: Number(input.default_price) || 0,
        sort_order: maxOrder + 1,
        is_active: true,
      };
      data.zones.push(created);
      writeLocalDb(data);
      return created;
    }
    const sb = getSupabase();
    const { data: maxRow } = await sb
      .from('zones')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data, error } = await sb
      .from('zones')
      .insert({
        name: input.name.trim(),
        default_price: Number(input.default_price) || 0,
        sort_order: (maxRow?.sort_order || 0) + 1,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  async updateZone(
    id: string,
    patch: { name?: string; default_price?: number; is_active?: boolean }
  ): Promise<Zone> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.zones.findIndex((z) => z.id === id);
      if (idx === -1) throw new Error('Nahiyə tapılmadı');
      data.zones[idx] = { ...data.zones[idx], ...patch };
      writeLocalDb(data);
      return data.zones[idx];
    }
    const { data, error } = await getSupabase()
      .from('zones')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  async deleteZone(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.zones = data.zones.filter((z) => z.id !== id);
      writeLocalDb(data);
      return;
    }
    const { error } = await getSupabase().from('zones').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  async listSessions(): Promise<Session[]> {
    if (!isSupabaseConfigured()) {
      return [...readLocalDb().sessions].sort(
        (a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime()
      );
    }
    const { data, error } = await getSupabase()
      .from('sessions')
      .select('*')
      .order('scheduled_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },

  async getSession(id: string): Promise<Session | null> {
    if (!isSupabaseConfigured()) {
      return readLocalDb().sessions.find((s) => s.id === id) || null;
    }
    const { data } = await getSupabase().from('sessions').select('*').eq('id', id).maybeSingle();
    return data;
  },

  async createSession(input: {
    client_id: string;
    session_type: SessionType;
    status: SessionStatus;
    scheduled_at: string;
    duration_minutes?: number;
    zones: SessionZoneItem[];
    total_price: number;
    parent_session_id?: string | null;
    laser_params?: LaserParams;
    enable_correction_reminders?: boolean;
    enable_pre_session_reminder?: boolean;
    notes?: string;
  }): Promise<Session> {
    const client = await this.getClient(input.client_id);
    if (!client) throw new Error('Müştəri tapılmadı');
    const settings = await this.getSettings();

    const correctionDeadline =
      input.session_type === 'main' ? addDaysIso(input.scheduled_at, 14) : null;
    const enableCorrectionReminders =
      input.session_type === 'main' ? input.enable_correction_reminders !== false : false;
    const enablePreSessionReminder = Boolean(input.enable_pre_session_reminder);
    const laserParams: LaserParams = input.laser_params || {};

    let created: Session;
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const now = new Date().toISOString();
      created = {
        id: crypto.randomUUID(),
        client_id: input.client_id,
        session_type: input.session_type,
        status: input.status,
        scheduled_at: input.scheduled_at,
        duration_minutes: input.duration_minutes || (input.session_type === 'correction' ? 20 : 45),
        zones: input.zones,
        total_price: Number(input.total_price),
        correction_deadline: correctionDeadline,
        parent_session_id: input.parent_session_id || null,
        laser_params: laserParams,
        enable_correction_reminders: enableCorrectionReminders,
        enable_pre_session_reminder: enablePreSessionReminder,
        notes: (input.notes || '').trim(),
        created_at: now,
        updated_at: now,
      };
      data.sessions.push(created);

      // Əsas seansda istifadəçi xatırlatma seçibsə, 10-cu və 13-cü gün xatırlatmalarını planla
      if (
        created.session_type === 'main' &&
        created.status !== 'cancelled' &&
        enableCorrectionReminders
      ) {
        const hour = settings.reminder_send_hour ?? 10;
        data.whatsapp_jobs.push(
          {
            id: crypto.randomUUID(),
            client_id: client.id,
            session_id: created.id,
            kind: 'reminder_day10',
            phone: client.phone,
            message_text: renderMessageTemplate(settings.day10_template, client),
            scheduled_for: addDaysIso(created.scheduled_at, 10, hour),
            status: 'pending',
            error_message: null,
            sent_at: null,
            created_at: now,
          },
          {
            id: crypto.randomUUID(),
            client_id: client.id,
            session_id: created.id,
            kind: 'reminder_day13',
            phone: client.phone,
            message_text: renderMessageTemplate(settings.day13_template, client),
            scheduled_for: addDaysIso(created.scheduled_at, 13, hour),
            status: 'pending',
            error_message: null,
            sent_at: null,
            created_at: now,
          }
        );
      }

      // İstifadəçi seansdan 1 gün əvvəl xatırlatma seçibsə
      if (enablePreSessionReminder && created.status === 'scheduled') {
        const preTpl =
          settings.pre_session_template ||
          'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.';
        const dayBeforeMs = new Date(created.scheduled_at).getTime() - 24 * 60 * 60 * 1000;
        const scheduledFor = new Date(Math.max(Date.now(), dayBeforeMs)).toISOString();
        data.whatsapp_jobs.push({
          id: crypto.randomUUID(),
          client_id: client.id,
          session_id: created.id,
          kind: 'reminder_pre_session',
          phone: client.phone,
          message_text: renderMessageTemplate(preTpl, client, {
            scheduledAt: created.scheduled_at,
          }),
          scheduled_for: scheduledFor,
          status: 'pending',
          error_message: null,
          sent_at: null,
          created_at: now,
        });
      }

      // Korreksiya təyin olunubsa, gözləyən xatırlatmaları ləğv et
      if (created.session_type === 'correction' && created.status !== 'cancelled') {
        data.whatsapp_jobs = data.whatsapp_jobs.map((j) =>
          j.client_id === client.id &&
          (j.kind === 'reminder_day10' || j.kind === 'reminder_day13') &&
          j.status === 'pending'
            ? { ...j, status: 'cancelled' }
            : j
        );
      }

      writeLocalDb(data);
      return created;
    }

    const sb = getSupabase();
    const { data, error } = await sb
      .from('sessions')
      .insert({
        client_id: input.client_id,
        session_type: input.session_type,
        status: input.status,
        scheduled_at: input.scheduled_at,
        duration_minutes: input.duration_minutes || (input.session_type === 'correction' ? 20 : 45),
        zones: input.zones,
        total_price: Number(input.total_price),
        correction_deadline: correctionDeadline,
        parent_session_id: input.parent_session_id || null,
        laser_params: laserParams,
        enable_correction_reminders: enableCorrectionReminders,
        enable_pre_session_reminder: enablePreSessionReminder,
        notes: (input.notes || '').trim(),
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    created = data;

    const jobsToInsert: {
      client_id: string;
      session_id: string;
      kind: WhatsappJobKind;
      phone: string;
      message_text: string;
      scheduled_for: string;
      status: WhatsappJobStatus;
    }[] = [];

    if (
      created.session_type === 'main' &&
      created.status !== 'cancelled' &&
      enableCorrectionReminders
    ) {
      const hour = settings.reminder_send_hour ?? 10;
      jobsToInsert.push(
        {
          client_id: client.id,
          session_id: created.id,
          kind: 'reminder_day10',
          phone: client.phone,
          message_text: renderMessageTemplate(settings.day10_template, client),
          scheduled_for: addDaysIso(created.scheduled_at, 10, hour),
          status: 'pending',
        },
        {
          client_id: client.id,
          session_id: created.id,
          kind: 'reminder_day13',
          phone: client.phone,
          message_text: renderMessageTemplate(settings.day13_template, client),
          scheduled_for: addDaysIso(created.scheduled_at, 13, hour),
          status: 'pending',
        }
      );
    }

    if (enablePreSessionReminder && created.status === 'scheduled') {
      const preTpl =
        settings.pre_session_template ||
        'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.';
      const dayBeforeMs = new Date(created.scheduled_at).getTime() - 24 * 60 * 60 * 1000;
      jobsToInsert.push({
        client_id: client.id,
        session_id: created.id,
        kind: 'reminder_pre_session',
        phone: client.phone,
        message_text: renderMessageTemplate(preTpl, client, {
          scheduledAt: created.scheduled_at,
        }),
        scheduled_for: new Date(Math.max(Date.now(), dayBeforeMs)).toISOString(),
        status: 'pending',
      });
    }

    if (jobsToInsert.length > 0) {
      await sb.from('whatsapp_jobs').insert(jobsToInsert);
    }

    if (created.session_type === 'correction' && created.status !== 'cancelled') {
      await sb
        .from('whatsapp_jobs')
        .update({ status: 'cancelled' })
        .eq('client_id', client.id)
        .in('kind', ['reminder_day10', 'reminder_day13'])
        .eq('status', 'pending');
    }

    return created;
  },

  async updateSession(
    id: string,
    patch: Partial<{
      status: SessionStatus;
      scheduled_at: string;
      duration_minutes: number;
      zones: SessionZoneItem[];
      total_price: number;
      laser_params: LaserParams;
      enable_correction_reminders: boolean;
      enable_pre_session_reminder: boolean;
      notes: string;
    }>
  ): Promise<Session> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.sessions.findIndex((s) => s.id === id);
      if (idx === -1) throw new Error('Seans tapılmadı');
      const existing = data.sessions[idx];
      const nextScheduled = patch.scheduled_at ?? existing.scheduled_at;
      const correction_deadline =
        existing.session_type === 'main' ? addDaysIso(nextScheduled, 14) : existing.correction_deadline;

      data.sessions[idx] = {
        ...existing,
        ...patch,
        correction_deadline,
        updated_at: new Date().toISOString(),
      };
      if (patch.status === 'cancelled') {
        data.whatsapp_jobs = data.whatsapp_jobs.map((j) =>
          j.session_id === id && j.status === 'pending' ? { ...j, status: 'cancelled' } : j
        );
      }
      if (patch.enable_correction_reminders === false) {
        data.whatsapp_jobs = data.whatsapp_jobs.map((j) =>
          j.session_id === id &&
          (j.kind === 'reminder_day10' || j.kind === 'reminder_day13') &&
          j.status === 'pending'
            ? { ...j, status: 'cancelled' }
            : j
        );
      } else if (patch.enable_correction_reminders === true && existing.session_type === 'main') {
        const client = data.clients.find((c) => c.id === existing.client_id);
        const hasPending = data.whatsapp_jobs.some(
          (j) =>
            j.session_id === id &&
            (j.kind === 'reminder_day10' || j.kind === 'reminder_day13') &&
            (j.status === 'pending' || j.status === 'sent' || j.status === 'queued')
        );
        if (client && !hasPending) {
          const hour = data.settings.reminder_send_hour ?? 10;
          const now = new Date().toISOString();
          data.whatsapp_jobs.push(
            {
              id: crypto.randomUUID(),
              client_id: client.id,
              session_id: id,
              kind: 'reminder_day10',
              phone: client.phone,
              message_text: renderMessageTemplate(data.settings.day10_template, client),
              scheduled_for: addDaysIso(nextScheduled, 10, hour),
              status: 'pending',
              error_message: null,
              sent_at: null,
              created_at: now,
            },
            {
              id: crypto.randomUUID(),
              client_id: client.id,
              session_id: id,
              kind: 'reminder_day13',
              phone: client.phone,
              message_text: renderMessageTemplate(data.settings.day13_template, client),
              scheduled_for: addDaysIso(nextScheduled, 13, hour),
              status: 'pending',
              error_message: null,
              sent_at: null,
              created_at: now,
            }
          );
        }
      }
      if (patch.enable_pre_session_reminder === false) {
        data.whatsapp_jobs = data.whatsapp_jobs.map((j) =>
          j.session_id === id && j.kind === 'reminder_pre_session' && j.status === 'pending'
            ? { ...j, status: 'cancelled' }
            : j
        );
      }
      if (patch.scheduled_at && patch.status !== 'cancelled') {
        const hour = data.settings.reminder_send_hour ?? 10;
        const dayBeforeMs = new Date(nextScheduled).getTime() - 24 * 60 * 60 * 1000;
        data.whatsapp_jobs = data.whatsapp_jobs.map((j) => {
          if (j.session_id !== id || j.status !== 'pending') return j;
          if (j.kind === 'reminder_day10') {
            return { ...j, scheduled_for: addDaysIso(nextScheduled, 10, hour) };
          }
          if (j.kind === 'reminder_day13') {
            return { ...j, scheduled_for: addDaysIso(nextScheduled, 13, hour) };
          }
          if (j.kind === 'reminder_pre_session') {
            return {
              ...j,
              scheduled_for: new Date(Math.max(Date.now(), dayBeforeMs)).toISOString(),
            };
          }
          return j;
        });
      }
      writeLocalDb(data);
      return data.sessions[idx];
    }

    const sb = getSupabase();
    const existing = await this.getSession(id);
    if (!existing) throw new Error('Seans tapılmadı');

    const updatePayload: Record<string, unknown> = {
      ...patch,
      updated_at: new Date().toISOString(),
    };
    const nextScheduled = patch.scheduled_at ?? existing.scheduled_at;
    if (patch.scheduled_at && existing.session_type === 'main') {
      updatePayload.correction_deadline = addDaysIso(patch.scheduled_at, 14);
    }

    const { data, error } = await sb
      .from('sessions')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (patch.status === 'cancelled') {
      await sb
        .from('whatsapp_jobs')
        .update({ status: 'cancelled' })
        .eq('session_id', id)
        .eq('status', 'pending');
    }
    if (patch.enable_correction_reminders === false) {
      await sb
        .from('whatsapp_jobs')
        .update({ status: 'cancelled' })
        .eq('session_id', id)
        .in('kind', ['reminder_day10', 'reminder_day13'])
        .eq('status', 'pending');
    } else if (patch.enable_correction_reminders === true && existing.session_type === 'main') {
      const [{ data: existingJobs }, client, settings] = await Promise.all([
        sb
          .from('whatsapp_jobs')
          .select('id, kind, status')
          .eq('session_id', id)
          .in('kind', ['reminder_day10', 'reminder_day13'])
          .in('status', ['pending', 'queued', 'sent']),
        this.getClient(existing.client_id),
        this.getSettings(),
      ]);
      if (client && (!existingJobs || existingJobs.length === 0)) {
        const hour = settings.reminder_send_hour ?? 10;
        await sb.from('whatsapp_jobs').insert([
          {
            client_id: client.id,
            session_id: id,
            kind: 'reminder_day10',
            phone: client.phone,
            message_text: renderMessageTemplate(settings.day10_template, client),
            scheduled_for: addDaysIso(nextScheduled, 10, hour),
            status: 'pending',
          },
          {
            client_id: client.id,
            session_id: id,
            kind: 'reminder_day13',
            phone: client.phone,
            message_text: renderMessageTemplate(settings.day13_template, client),
            scheduled_for: addDaysIso(nextScheduled, 13, hour),
            status: 'pending',
          },
        ]);
      }
    }
    if (patch.enable_pre_session_reminder === false) {
      await sb
        .from('whatsapp_jobs')
        .update({ status: 'cancelled' })
        .eq('session_id', id)
        .eq('kind', 'reminder_pre_session')
        .eq('status', 'pending');
    }
    if (patch.scheduled_at && patch.status !== 'cancelled') {
      const settings = await this.getSettings();
      const hour = settings.reminder_send_hour ?? 10;
      const dayBeforeMs = new Date(nextScheduled).getTime() - 24 * 60 * 60 * 1000;
      await Promise.all([
        sb
          .from('whatsapp_jobs')
          .update({ scheduled_for: addDaysIso(nextScheduled, 10, hour) })
          .eq('session_id', id)
          .eq('kind', 'reminder_day10')
          .eq('status', 'pending'),
        sb
          .from('whatsapp_jobs')
          .update({ scheduled_for: addDaysIso(nextScheduled, 13, hour) })
          .eq('session_id', id)
          .eq('kind', 'reminder_day13')
          .eq('status', 'pending'),
        sb
          .from('whatsapp_jobs')
          .update({ scheduled_for: new Date(Math.max(Date.now(), dayBeforeMs)).toISOString() })
          .eq('session_id', id)
          .eq('kind', 'reminder_pre_session')
          .eq('status', 'pending'),
      ]);
    }
    return data;
  },

  async deleteSession(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.sessions = data.sessions.filter((s) => s.id !== id);
      data.whatsapp_jobs = data.whatsapp_jobs.filter((j) => j.session_id !== id);
      writeLocalDb(data);
      return;
    }
    const sb = getSupabase();
    await sb.from('whatsapp_jobs').delete().eq('session_id', id);
    const { error } = await sb.from('sessions').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  async listWhatsappJobs(): Promise<WhatsappJob[]> {
    if (!isSupabaseConfigured()) {
      return [...readLocalDb().whatsapp_jobs].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }
    const sb = getSupabase();
    const allRows: WhatsappJob[] = [];
    const pageSize = 1000;
    for (let from = 0; from < 5000; from += pageSize) {
      const { data, error } = await sb
        .from('whatsapp_jobs')
        .select('*')
        .or('kind.neq.broadcast,status.neq.cancelled')
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < pageSize) break;
    }
    return allRows;
  },

  async createWhatsappJobs(
    jobs: {
      client_id: string | null;
      session_id?: string | null;
      kind: WhatsappJobKind;
      phone: string;
      message_text: string;
      status: WhatsappJobStatus;
      scheduled_for?: string;
      sent_at?: string | null;
    }[]
  ): Promise<WhatsappJob[]> {
    const now = new Date().toISOString();
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const created: WhatsappJob[] = jobs.map((j) => ({
        id: crypto.randomUUID(),
        client_id: j.client_id,
        session_id: j.session_id ?? null,
        kind: j.kind,
        phone: j.phone,
        message_text: j.message_text,
        scheduled_for: j.scheduled_for || now,
        status: j.status,
        error_message: null,
        sent_at: j.sent_at ?? (j.status === 'sent' ? now : null),
        created_at: now,
      }));
      data.whatsapp_jobs.push(...created);
      writeLocalDb(data);
      return created;
    }
    const { data, error } = await getSupabase()
      .from('whatsapp_jobs')
      .insert(
        jobs.map((j) => ({
          client_id: j.client_id,
          session_id: j.session_id ?? null,
          kind: j.kind,
          phone: j.phone,
          message_text: j.message_text,
          scheduled_for: j.scheduled_for || now,
          status: j.status,
          sent_at: j.sent_at ?? (j.status === 'sent' ? now : null),
        }))
      )
      .select('*');
    if (error) throw new Error(error.message);
    return data || [];
  },

  async updateWhatsappJob(
    id: string,
    patch: Partial<{ status: WhatsappJobStatus; scheduled_for: string; sent_at: string | null }>
  ): Promise<WhatsappJob> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const idx = data.whatsapp_jobs.findIndex((j) => j.id === id);
      if (idx === -1) throw new Error('Job tapılmadı');
      data.whatsapp_jobs[idx] = { ...data.whatsapp_jobs[idx], ...patch };
      writeLocalDb(data);
      return data.whatsapp_jobs[idx];
    }
    const { data, error } = await getSupabase()
      .from('whatsapp_jobs')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  async cancelAllQueuedBroadcasts(): Promise<void> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      data.whatsapp_jobs = data.whatsapp_jobs.map((j) =>
        j.kind === 'broadcast' && (j.status === 'queued' || j.status === 'pending')
          ? { ...j, status: 'cancelled' }
          : j
      );
      writeLocalDb(data);
      return;
    }
    await getSupabase()
      .from('whatsapp_jobs')
      .update({ status: 'cancelled' })
      .eq('kind', 'broadcast')
      .in('status', ['queued', 'pending']);
  },

  async clearBroadcastHistory(): Promise<number> {
    if (!isSupabaseConfigured()) {
      const data = readLocalDb();
      const before = data.whatsapp_jobs.length;
      data.whatsapp_jobs = data.whatsapp_jobs.filter(
        (j) =>
          !(
            (j.kind === 'broadcast' || j.kind === 'manual') &&
            (j.status === 'sent' || j.status === 'failed' || j.status === 'cancelled')
          )
      );
      writeLocalDb(data);
      return before - data.whatsapp_jobs.length;
    }
    const { count, error } = await getSupabase()
      .from('whatsapp_jobs')
      .delete({ count: 'exact' })
      .in('kind', ['broadcast', 'manual'])
      .in('status', ['sent', 'failed', 'cancelled']);
    if (error) throw new Error(error.message);
    return count ?? 0;
  },
};
