import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { config, supabase } from './config';
import { useSupabaseAuthState } from './supabaseAuthState';

const logger = pino({ level: 'warn' });

let sock: WASocket | null = null;
let currentStatus: 'disconnected' | 'qr_ready' | 'connecting' | 'connected' = 'disconnected';
let currentQrDataUrl: string | null = null;
let currentPhone: string | null = null;
let isProcessingQueue = false;
let isStarting = false;
let isShuttingDown = false;
let reconnectTimer: NodeJS.Timeout | null = null;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs(): number {
  const min = Math.max(5000, config.minDelayMs);
  const max = Math.max(min, config.maxDelayMs);
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function normalizeWhatsappJid(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  let normalized = digits;
  if (normalized.startsWith('0') && normalized.length === 10) {
    normalized = '994' + normalized.slice(1);
  } else if (normalized.length === 9) {
    normalized = '994' + normalized;
  }
  return `${normalized}@s.whatsapp.net`;
}

async function persistWaStatus(
  status: typeof currentStatus,
  qr: string | null,
  phone: string | null
) {
  currentStatus = status;
  currentQrDataUrl = qr;
  currentPhone = phone;

  await supabase
    .from('app_settings')
    .update({
      wa_status: status,
      wa_qr: qr,
      wa_phone: phone,
      wa_last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
}

export function getWaState() {
  return {
    status: currentStatus,
    qr: currentQrDataUrl,
    phone: currentPhone,
    processingQueue: isProcessingQueue,
  };
}

export function stopWhatsapp() {
  isShuttingDown = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sock) {
    try {
      sock.ev.removeAllListeners('connection.update');
      sock.ev.removeAllListeners('creds.update');
      sock.end(undefined);
    } catch {
      // ignore cleanup errors on shutdown
    }
    sock = null;
  }
}

export async function startWhatsapp() {
  if (isShuttingDown || isStarting) return;
  isStarting = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (sock) {
    try {
      sock.ev.removeAllListeners('connection.update');
      sock.ev.removeAllListeners('creds.update');
      sock.end(undefined);
    } catch {
      // ignore previous socket close error
    }
    sock = null;
  }

  try {
    await persistWaStatus('connecting', null, currentPhone);

    const { state, saveCreds, clearState } = await useSupabaseAuthState();
    const { version } = await fetchLatestBaileysVersion();

    const activeSock = makeWASocket({
      version,
      auth: state,
      logger,
      printQRInTerminal: false,
      browser: ['Lazer Studio CRM', 'Safari', '17.0'],
      markOnlineOnConnect: false,
    });
    sock = activeSock;

    activeSock.ev.on('creds.update', saveCreds);

    activeSock.ev.on('connection.update', async (update) => {
      if (isShuttingDown || sock !== activeSock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        const qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        await persistWaStatus('qr_ready', qrDataUrl, null);
        console.log('[whatsapp] Yeni QR kod yaradıldı — PWA Ayarlardan skan edin.');
      }

      if (connection === 'open') {
        const rawId = activeSock.user?.id || '';
        const phone = rawId.split(':')[0] || rawId.split('@')[0] || null;
        await persistWaStatus('connected', null, phone);
        console.log('[whatsapp] Bağlantı quruldu:', phone);
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output
          ?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const replaced = statusCode === DisconnectReason.connectionReplaced;

        console.warn('[whatsapp] Bağlantı kəsildi. Kod:', statusCode);

        if (replaced) {
          // Yeni deploy/nüsxə qoşulanda köhnə instansiya statusu pozmamalı və geri döyüşməməlidir
          console.log('[whatsapp] Başqa instansiya qoşulduğu üçün yenidən cəhd dayandırıldı.');
          return;
        }

        if (loggedOut) {
          await clearState();
          await persistWaStatus('disconnected', null, null);
          reconnectTimer = setTimeout(() => void startWhatsapp(), 3000);
        } else {
          await persistWaStatus('connecting', null, currentPhone);
          reconnectTimer = setTimeout(() => void startWhatsapp(), 5000);
        }
      }
    });
  } finally {
    isStarting = false;
  }
}

export async function logoutWhatsapp() {
  try {
    if (sock) {
      await sock.logout();
    }
  } catch (err) {
    console.warn('[whatsapp] logout error:', err);
  }
  const { clearState } = await useSupabaseAuthState();
  await clearState();
  await persistWaStatus('disconnected', null, null);
  setTimeout(() => void startWhatsapp(), 1500);
}

/**
 * Növbədə gözləyən WhatsApp mesajlarını anti-ban gecikməsi ilə göndərir.
 */
export async function processWhatsappQueue() {
  if (isProcessingQueue || !sock || currentStatus !== 'connected') {
    return;
  }

  isProcessingQueue = true;
  try {
    const { data: settings } = await supabase
      .from('app_settings')
      .select('auto_send_reminders')
      .eq('id', 1)
      .maybeSingle();

    const nowIso = new Date().toISOString();

    // 1) İstifadəçi tərəfindən təsdiqlənmiş ('queued') işlər (toplu mesajlar və əl ilə göndərilənlər)
    // 2) auto_send_reminders = true olduqda vaxtı çatmış ('pending') 10/13-cü gün xatırlatmaları
    const statuses = settings?.auto_send_reminders ? ['queued', 'pending'] : ['queued'];

    const { data: jobs, error } = await supabase
      .from('whatsapp_jobs')
      .select('*')
      .in('status', statuses)
      .lte('scheduled_for', nowIso)
      .order('created_at', { ascending: true })
      .limit(20);

    if (error || !jobs || jobs.length === 0) return;

    for (let i = 0; i < jobs.length; i++) {
      if (!sock || currentStatus !== 'connected') break;
      const job = jobs[i];

      // Job-un ləğv olunub-olunmadığını son anda yenidən yoxla (Dayandır düyməsi üçün)
      const { data: freshJob } = await supabase
        .from('whatsapp_jobs')
        .select('status')
        .eq('id', job.id)
        .maybeSingle();

      if (!freshJob || freshJob.status === 'cancelled' || freshJob.status === 'sent') {
        continue;
      }

      try {
        const jid = normalizeWhatsappJid(job.phone);
        const [exists] = (await sock.onWhatsApp(jid)) || [];
        if (!exists?.exists) {
          await supabase
            .from('whatsapp_jobs')
            .update({
              status: 'failed',
              error_message: 'Nömrədə aktiv WhatsApp hesabı tapılmadı.',
            })
            .eq('id', job.id);
          continue;
        }

        await sock.sendMessage(exists.jid, { text: job.message_text });

        await supabase
          .from('whatsapp_jobs')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            error_message: null,
          })
          .eq('id', job.id);

        // Növbəti mesajdan əvvəl anti-ban fasiləsi
        if (i < jobs.length - 1) {
          await sleep(randomDelayMs());
        }
      } catch (sendErr) {
        const msg = sendErr instanceof Error ? sendErr.message : 'Göndərmə xətası';
        await supabase
          .from('whatsapp_jobs')
          .update({
            status: 'failed',
            error_message: msg,
          })
          .eq('id', job.id);
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}
