-- Lazer Epilyasiya CRM & Avtomatlaşdırma — Supabase PostgreSQL Sxemi
-- Supabase SQL Editor-da bir dəfə işə salın.

create extension if not exists pgcrypto;

-- 1. Müştərilər (iPhone Contacts M... ilə 2-tərəfli sinxron)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  full_name text not null default '',
  phone text not null,
  notes text not null default '',
  icloud_href text,
  icloud_etag text,
  pending_contact_push boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists clients_code_unique_idx on public.clients (upper(code));
create index if not exists clients_phone_idx on public.clients (phone);
create index if not exists clients_pending_push_idx on public.clients (pending_contact_push) where pending_contact_push = true;

-- 2. Bədən nahiyələri və standart qiymətlər (AZN)
create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_price numeric(10, 2) not null default 0,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Seanslar (Əsas seans + 14 günlük korreksiya izləmə)
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  session_type text not null check (session_type in ('main', 'correction')),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 45,
  zones jsonb not null default '[]'::jsonb,
  total_price numeric(10, 2) not null default 0,
  correction_deadline timestamptz,
  parent_session_id uuid references public.sessions(id) on delete set null,
  laser_params jsonb not null default '{}'::jsonb,
  enable_correction_reminders boolean not null default true,
  enable_pre_session_reminder boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sessions_client_idx on public.sessions (client_id, scheduled_at desc);
create index if not exists sessions_scheduled_idx on public.sessions (scheduled_at);

-- 4. WhatsApp Mesaj Növbəsi (10/13-cü gün xatırlatmalar + Seansdan əvvəl + Toplu mesaj)
create table if not exists public.whatsapp_jobs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  kind text not null check (kind in ('reminder_day10', 'reminder_day13', 'reminder_pre_session', 'broadcast', 'manual')),
  phone text not null,
  message_text text not null,
  scheduled_for timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'queued', 'sent', 'failed', 'cancelled')),
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_jobs_status_sched_idx on public.whatsapp_jobs (status, scheduled_for);

-- 5. Tətbiq Ayarları (tək istifadəçi üçün id = 1)
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  salon_name text not null default 'Lazer Studio',
  calendar_token text not null default encode(gen_random_bytes(16), 'hex'),
  shortcut_token text not null default encode(gen_random_bytes(16), 'hex'),
  day10_template text not null default 'Salam, {{ad}}! Lazer epilyasiya seansınızdan 10 gün keçdi. Pulsuz korreksiya üçün son 4 gününüz qalıb. Uyğun vaxt təyin etmək istəyirsinizsə yazın.',
  day13_template text not null default 'Salam, {{ad}}! Xatırladaq ki, pulsuz korreksiya müddətiniz sabah (14-cü gün) bitir. Gəlmək istəyirsinizsə bu gün vaxt təyin edək.',
  pre_session_template text not null default 'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.',
  auto_send_reminders boolean not null default false,
  reminder_send_hour integer not null default 10,
  icloud_apple_id text,
  icloud_app_password text,
  icloud_last_sync_at timestamptz,
  wa_status text not null default 'disconnected',
  wa_qr text,
  wa_phone text,
  wa_last_seen_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 6. WhatsApp Baileys sessiya məlumatları (VPS restart olsa belə QR itmir)
create table if not exists public.wa_auth_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- İlkin ayar sətiri və nümunə nahiyə qiymətləri (AZN)
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

insert into public.zones (name, default_price, sort_order)
select * from (values
  ('Üz', 15.00, 1),
  ('Qoltuqaltı', 10.00, 2),
  ('Qol (tam)', 25.00, 3),
  ('Qol (yarım)', 15.00, 4),
  ('Bikini (dərin)', 25.00, 5),
  ('Ayaq (tam)', 40.00, 6),
  ('Ayaq (dizdən aşağı)', 25.00, 7),
  ('Bel', 20.00, 8),
  ('Qarın', 15.00, 9),
  ('Bütün bədən', 85.00, 10)
) as seed(name, default_price, sort_order)
where not exists (select 1 from public.zones);

-- RLS aktivləşdiririk (Server-side Service Role Key ilə tam giriş, anon/public bağlıdır)
alter table public.clients enable row level security;
alter table public.zones enable row level security;
alter table public.sessions enable row level security;
alter table public.whatsapp_jobs enable row level security;
alter table public.app_settings enable row level security;
alter table public.wa_auth_state enable row level security;
