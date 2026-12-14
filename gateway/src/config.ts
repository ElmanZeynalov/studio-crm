import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

export const config = {
  port: Number(process.env.PORT || 4000),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  gatewaySecret: process.env.GATEWAY_SECRET || '',
  timezone: process.env.TIMEZONE || 'Asia/Baku',
  minDelayMs: Number(process.env.BROADCAST_MIN_DELAY_MS || 20000),
  maxDelayMs: Number(process.env.BROADCAST_MAX_DELAY_MS || 45000),
  icloudIntervalMinutes: Number(process.env.ICLOUD_SYNC_INTERVAL_MINUTES || 3),
};

if (!config.supabaseUrl || !config.supabaseKey) {
  console.warn('[config] SUPABASE_URL və ya SUPABASE_SERVICE_ROLE_KEY təyin edilməyib.');
}

export const supabase = createClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
