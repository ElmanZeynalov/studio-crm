export type SessionType = 'main' | 'correction';
export type SessionStatus = 'scheduled' | 'completed' | 'cancelled';
export type WhatsappJobKind =
  | 'reminder_day10'
  | 'reminder_day13'
  | 'reminder_pre_session'
  | 'broadcast'
  | 'manual';
export type WhatsappJobStatus = 'pending' | 'queued' | 'sent' | 'failed' | 'cancelled';

export interface Client {
  id: string;
  code: string;
  full_name: string;
  organization: string;
  phone: string;
  notes: string;
  icloud_href: string | null;
  icloud_etag: string | null;
  pending_contact_push: boolean;
  created_at: string;
  updated_at: string;
}

export interface Zone {
  id: string;
  name: string;
  default_price: number;
  sort_order: number;
  is_active: boolean;
}

export interface SessionZoneItem {
  zone_id: string | null;
  name: string;
  price: number;
}

export interface LaserParams {
  power_j?: string;
  frequency_hz?: string;
  pulse_ms?: string;
  skin_type?: string;
}

export interface Session {
  id: string;
  client_id: string;
  session_type: SessionType;
  status: SessionStatus;
  scheduled_at: string;
  duration_minutes: number;
  zones: SessionZoneItem[];
  total_price: number;
  correction_deadline: string | null;
  parent_session_id: string | null;
  laser_params?: LaserParams;
  enable_correction_reminders?: boolean;
  enable_pre_session_reminder?: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface WhatsappJob {
  id: string;
  client_id: string | null;
  session_id: string | null;
  kind: WhatsappJobKind;
  phone: string;
  message_text: string;
  scheduled_for: string;
  status: WhatsappJobStatus;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface AppSettings {
  id: number;
  salon_name: string;
  calendar_token: string;
  shortcut_token: string;
  day10_template: string;
  day13_template: string;
  pre_session_template?: string;
  auto_send_reminders: boolean;
  reminder_send_hour: number;
  icloud_apple_id: string | null;
  icloud_app_password_set?: boolean;
  icloud_app_password?: string | null;
  icloud_last_sync_at: string | null;
  wa_status: string;
  wa_qr: string | null;
  wa_phone: string | null;
  wa_last_seen_at: string | null;
}

export type CorrectionState =
  | 'none'
  | 'correction_scheduled'
  | 'correction_done'
  | 'active'
  | 'day10'
  | 'day13'
  | 'last_day'
  | 'expired';

export interface CorrectionSummary {
  state: CorrectionState;
  daysLeft: number;
  daysElapsed: number;
  mainSession: Session | null;
  correctionSession: Session | null;
  deadlineIso: string | null;
}
