-- Mövcud Supabase bazasını yeniləmək üçün miqrasiya (SQL Editor-da işə salın)

alter table public.sessions
  add column if not exists laser_params jsonb not null default '{}'::jsonb,
  add column if not exists enable_correction_reminders boolean not null default true,
  add column if not exists enable_pre_session_reminder boolean not null default false;

alter table public.app_settings
  add column if not exists pre_session_template text not null default 'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.';

alter table public.whatsapp_jobs
  drop constraint if exists whatsapp_jobs_kind_check;

alter table public.whatsapp_jobs
  add constraint whatsapp_jobs_kind_check
  check (kind in ('reminder_day10', 'reminder_day13', 'reminder_pre_session', 'broadcast', 'manual'));
