import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { config, supabase } from './config.js';
import { useSupabaseAuthState } from './supabaseAuthState.js';

const logger = pino({ level: 'warn' });

let sock: WASocket | null = null;
let currentStatus: 'disconnected' | 'qr_ready' | 'connecting' | 'connected' = 'disconnected';
let currentQrDataUrl: string | null = null;
let currentPhone: string | null = null;
let isProcessingQueue = false;
let isStarting = false;
let isShuttingDown = false;
let reconnectTimer: NodeJS.Timeout | null = null;
let lastError: string | null = null;
let lastRunAt: string | null = null;
let lastMessageSentAtMs = 0;
let consecutiveSendFailures = 0;
let autoPausedReason: string | null = null;
const recentLogs: string[] = [];

function pushLog(msg: string, isError = false) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  recentLogs.unshift(line);
  if (recentLogs.length > 50) recentLogs.length = 50;
  if (isError) {
    lastError = msg;
    console.error(line);
  } else {
    console.log(line);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getLocalHour(timezone = config.timezone): number {
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(new Date());
    const hour = Number(formatted);
    return Number.isFinite(hour) ? hour % 24 : new Date().getHours();
  } catch {
    return new Date().getHours();
  }
}

function isQuietHoursNow(): boolean {
  const start = config.quietStartHour;
  const end = config.quietEndHour;
  if (start === end) return false;
  const hour = getLocalHour(config.timezone);
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

function formatQuietWindow(): string {
  const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return `${pad(config.quietStartHour)}–${pad(config.quietEndHour)}`;
}

async function sleepWithCancelCheck(ms: number) {
  let remaining = ms;
  while (
    remaining > 0 &&
    !isShuttingDown &&
    !autoPausedReason &&
    !isQuietHoursNow() &&
    sock &&
    currentStatus === 'connected'
  ) {
    const step = Math.min(remaining, 2000);
    await sleep(step);
    remaining -= step;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}: Timed Out (${ms}ms)`)), ms);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch((err) => {
        clearTimeout(t);
        reject(err);
      });
  });
}

function randomDelayMs(): number {
  const min = Math.max(3000, config.minDelayMs);
  const max = Math.max(min, config.maxDelayMs);
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function normalizeWhatsappJid(phone: string): string {
  let normalized = phone.replace(/\D/g, '');
  if (normalized.startsWith('00')) normalized = normalized.slice(2);
  if (normalized.startsWith('9940') && normalized.length >= 13) {
    normalized = '994' + normalized.slice(4);
  }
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

  const { error } = await supabase
    .from('app_settings')
    .update({
      wa_status: status,
      wa_qr: qr,
      wa_phone: phone,
      wa_last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);

  if (error) {
    pushLog(`[whatsapp] app_settings update xətası: ${error.message}`, true);
  }
}

export function getWaState() {
  return {
    status: currentStatus,
    qr: currentQrDataUrl,
    phone: currentPhone,
    processingQueue: isProcessingQueue,
    autoPausedReason,
    quietHoursActive: isQuietHoursNow(),
    quietHoursWindow: formatQuietWindow(),
    lastError,
    lastRunAt,
    recentLogs: recentLogs.slice(0, 25),
  };
}

export function clearQueuePause() {
  autoPausedReason = null;
  consecutiveSendFailures = 0;
  lastError = null;
}

export function resumeWhatsappQueue() {
  clearQueuePause();
  pushLog('[queue] Növbə istifadəçi tərəfindən davam etdirildi.');
  void processWhatsappQueue();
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
    const waWebVer = await fetchLatestWaWebVersion().catch(() => null);
    const { version } = waWebVer?.isLatest
      ? { version: waWebVer.version }
      : await fetchLatestBaileysVersion();
    pushLog(`[whatsapp] Socket başladılır (WA v${version.join('.')})...`);

    const activeSock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      browser: Browsers.macOS('Safari'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      connectTimeoutMs: 30000,
      defaultQueryTimeoutMs: 25000,
      keepAliveIntervalMs: 20000,
    });
    sock = activeSock;

    activeSock.ev.on('creds.update', () => {
      void saveCreds().catch((err) => {
        pushLog(
          `[whatsapp] saveCreds xətası: ${err instanceof Error ? err.message : String(err)}`,
          true
        );
      });
    });

    activeSock.ev.on('connection.update', async (update) => {
      if (isShuttingDown || sock !== activeSock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        const qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        await persistWaStatus('qr_ready', qrDataUrl, null);
        pushLog('[whatsapp] Yeni QR kod yaradıldı — PWA Ayarlardan skan edin.');
      }

      if (connection === 'open') {
        lastError = null;
        const rawId = activeSock.user?.id || '';
        const phone = rawId.split(':')[0] || rawId.split('@')[0] || null;
        await persistWaStatus('connected', null, phone);
        pushLog(`[whatsapp] Bağlantı quruldu: ${phone}`);
        setTimeout(() => void processWhatsappQueue(), 2000);
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output
          ?.statusCode;
        const errMsg =
          lastDisconnect?.error instanceof Error
            ? lastDisconnect.error.message
            : String(lastDisconnect?.error || '');
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const replaced = statusCode === DisconnectReason.connectionReplaced;

        pushLog(`[whatsapp] Bağlantı kəsildi. Kod: ${statusCode} (${errMsg})`, !replaced);

        if (replaced) {
          pushLog('[whatsapp] Başqa instansiya qoşulduğu üçün yenidən cəhd dayandırıldı.');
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pushLog(`[whatsapp] startWhatsapp xətası: ${msg}`, true);
    reconnectTimer = setTimeout(() => void startWhatsapp(), 5000);
  } finally {
    isStarting = false;
  }
}

export async function logoutWhatsapp() {
  clearQueuePause();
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
  if (isProcessingQueue) {
    console.log('[queue] Öncəki göndəriş dövrü hələ davam edir, gözlənilir.');
    return;
  }
  if (autoPausedReason) {
    console.log(`[queue] Növbə avtomatik dayandırılıb: ${autoPausedReason}`);
    return;
  }
  if (isQuietHoursNow()) {
    const quietMsg = `[queue] Gecə sükutu (${formatQuietWindow()}) aktivdir — səhər ${String(config.quietEndHour).padStart(2, '0')}:00-a qədər mesaj göndərilmir.`;
    if (!recentLogs.slice(0, 5).some((line) => line.includes('Gecə sükutu'))) {
      pushLog(quietMsg);
    } else {
      console.log(quietMsg);
    }
    return;
  }
  if (!sock || currentStatus !== 'connected') {
    pushLog(
      `[queue] Göndəriş başlamadı — WhatsApp statusu: ${currentStatus}, sock=${Boolean(sock)}`,
      true
    );
    return;
  }

  isProcessingQueue = true;
  lastRunAt = new Date().toISOString();

  try {
    const { data: settings, error: settingsErr } = await supabase
      .from('app_settings')
      .select('auto_send_reminders')
      .eq('id', 1)
      .maybeSingle();

    if (settingsErr) {
      pushLog(`[queue] app_settings oxuma xətası: ${settingsErr.message}`, true);
    }

    const nowIso = new Date().toISOString();
    const statuses = settings?.auto_send_reminders ? ['queued', 'pending'] : ['queued'];

    const { data: jobs, error } = await supabase
      .from('whatsapp_jobs')
      .select('*')
      .in('status', statuses)
      .lte('scheduled_for', nowIso)
      .order('created_at', { ascending: true })
      .limit(50);

    if (error) {
      pushLog(`[queue] whatsapp_jobs sorğu xətası: ${error.message}`, true);
      return;
    }

    if (!jobs || jobs.length === 0) {
      return;
    }

    pushLog(`[queue] ${jobs.length} mesaj növbədən götürüldü, 60–90 san fasilə ilə göndərilir...`);

    for (let i = 0; i < jobs.length; i++) {
      if (isQuietHoursNow()) {
        pushLog(
          `[queue] Gecə sükutu (${formatQuietWindow()}) başladığı üçün göndəriş dayandırıldı.`
        );
        break;
      }
      if (!sock || currentStatus !== 'connected' || isShuttingDown || autoPausedReason) {
        pushLog(`[queue] Döngü dayandı: status=${currentStatus}`, true);
        break;
      }
      const job = jobs[i];

      const { data: freshJob } = await supabase
        .from('whatsapp_jobs')
        .select('status')
        .eq('id', job.id)
        .maybeSingle();

      if (!freshJob || (freshJob.status !== 'queued' && freshJob.status !== 'pending')) {
        continue;
      }

      const jid = normalizeWhatsappJid(job.phone);
      let step = 'onWhatsApp';

      try {
        const waCheck = await withTimeout(
          sock.onWhatsApp(jid),
          25000,
          `onWhatsApp(${jid})`
        );
        const exists = waCheck?.[0];

        if (!exists?.exists) {
          const reason = `Nömrədə aktiv WhatsApp hesabı tapılmadı (${jid}).`;
          pushLog(`[queue] Xəta: ${reason}`, true);
          await supabase
            .from('whatsapp_jobs')
            .update({
              status: 'failed',
              error_message: reason,
            })
            .eq('id', job.id);
          await sleep(400);
          continue;
        }

        if (lastMessageSentAtMs > 0) {
          const targetDelayMs = randomDelayMs();
          const elapsed = Date.now() - lastMessageSentAtMs;
          const waitMs = Math.max(0, targetDelayMs - elapsed);
          if (waitMs > 0) {
            await sleepWithCancelCheck(waitMs);
          }
          if (isQuietHoursNow()) {
            pushLog(
              `[queue] Gecə sükutu (${formatQuietWindow()}) başladığı üçün göndəriş dayandırıldı.`
            );
            break;
          }
          if (!sock || currentStatus !== 'connected' || isShuttingDown || autoPausedReason) {
            pushLog(`[queue] Döngü gözləmə zamanı dayandı: status=${currentStatus}`, true);
            break;
          }
          const { data: recheckedJob } = await supabase
            .from('whatsapp_jobs')
            .select('status')
            .eq('id', job.id)
            .maybeSingle();
          if (!recheckedJob || (recheckedJob.status !== 'queued' && recheckedJob.status !== 'pending')) {
            continue;
          }
        }

        const targetJid = typeof exists.jid === 'string' && exists.jid ? exists.jid : jid;
        step = 'sendMessage';
        await withTimeout(
          sock.sendMessage(targetJid, { text: job.message_text }),
          25000,
          `sendMessage(${targetJid})`
        );

        lastMessageSentAtMs = Date.now();
        consecutiveSendFailures = 0;

        await supabase
          .from('whatsapp_jobs')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            error_message: null,
          })
          .eq('id', job.id);

        pushLog(`[queue] Göndərildi (${i + 1}/${jobs.length}) -> ${targetJid}`);
      } catch (sendErr) {
        if (step === 'sendMessage') {
          lastMessageSentAtMs = Date.now();
        }
        consecutiveSendFailures += 1;

        const rawMsg = sendErr instanceof Error ? sendErr.message : String(sendErr);
        const boomCode = (sendErr as { output?: { statusCode?: number } })?.output?.statusCode;
        const msg = `[${step}] ${rawMsg}${boomCode ? ` (HTTP ${boomCode})` : ''}`;
        pushLog(`[queue] Göndərmə xətası (${jid}): ${msg}`, true);

        const isRestrictedError =
          boomCode === 401 ||
          boomCode === 403 ||
          boomCode === 429 ||
          /restrict|spam|not-authorized|forbidden|blocked|rate.?limit|kısıt/i.test(rawMsg);
        const isSocketTimeoutOrClosed =
          /Timed Out|Connection Closed|408|428|515|closed/i.test(msg);

        if (isRestrictedError || consecutiveSendFailures >= 5) {
          if (!isSocketTimeoutOrClosed) {
            await supabase
              .from('whatsapp_jobs')
              .update({
                status: 'failed',
                error_message: msg,
              })
              .eq('id', job.id);
          }
          autoPausedReason = isRestrictedError
            ? `WhatsApp məhdudiyyət/spam xəbərdarlığı (${msg}). Hesabı qorumaq üçün növbə avtomatik dayandırıldı.`
            : `Ardıcıl ${consecutiveSendFailures} göndərmə xətası (${msg}). Hesabı qorumaq üçün növbə avtomatik dayandırıldı.`;
          pushLog(`[queue] AVTO-DAYANDIRMA: ${autoPausedReason}`, true);
          break;
        }

        if (isSocketTimeoutOrClosed) {
          pushLog('[queue] Socket dondu/vaxt aşımı — WhatsApp yenidən qoşulur...', true);
          setTimeout(() => void startWhatsapp(), 1500);
          break;
        }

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
