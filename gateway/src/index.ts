import express from 'express';
import cors from 'cors';
import cron from 'node-cron';
import { config } from './config';
import {
  getWaState,
  logoutWhatsapp,
  processWhatsappQueue,
  startWhatsapp,
} from './whatsapp';
import { syncIcloudContacts } from './carddav';

const app = express();
app.use(cors());
app.use(express.json());

function requireSecret(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!config.gatewaySecret) return next();
  const provided = req.headers['x-gateway-secret'];
  if (provided !== config.gatewaySecret) {
    return res.status(401).json({ error: 'Unauthorized gateway request' });
  }
  next();
}

app.get('/', (_req, res) => {
  res.json({ ok: true, service: 'Lazer Studio Gateway', whatsapp: getWaState().status });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, whatsapp: getWaState().status, time: new Date().toISOString() });
});

app.get('/status', requireSecret, (_req, res) => {
  res.json(getWaState());
});

app.post('/whatsapp/reconnect', requireSecret, async (_req, res) => {
  await startWhatsapp();
  res.json({ ok: true });
});

app.post('/whatsapp/logout', requireSecret, async (_req, res) => {
  await logoutWhatsapp();
  res.json({ ok: true });
});

app.post('/jobs/process', requireSecret, async (_req, res) => {
  void processWhatsappQueue();
  res.json({ ok: true });
});

app.post('/sync/icloud', requireSecret, async (_req, res) => {
  try {
    const result = await syncIcloudContacts();
    res.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'iCloud sync xətası';
    res.status(500).json({ ok: false, error: message });
  }
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(`[gateway] Port ${config.port} üzərində işləyir`);
});

// Başlanğıcda WhatsApp bağlantısını aç
void startWhatsapp();

// Hər 1 dəqiqədə WhatsApp növbəsini yoxla
cron.schedule('* * * * *', () => {
  void processWhatsappQueue();
});

// Hər N dəqiqədə 2-tərəfli iCloud CardDAV sinxronizasiyası
const interval = Math.max(1, config.icloudIntervalMinutes);
cron.schedule(`*/${interval} * * * *`, () => {
  void syncIcloudContacts().catch((err) => {
    console.error('[cron/icloud] xəta:', err);
  });
});
