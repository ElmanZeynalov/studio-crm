export function isGatewayConfigured(): boolean {
  return Boolean(process.env.GATEWAY_URL);
}

export async function callGateway(
  endpoint: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const baseUrl = process.env.GATEWAY_URL;
  if (!baseUrl) {
    return { ok: false, error: 'GATEWAY_URL təyin edilməyib' };
  }
  const url = `${baseUrl.replace(/\/$/, '')}${endpoint}`;
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.GATEWAY_SECRET
          ? { 'x-gateway-secret': process.env.GATEWAY_SECRET }
          : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[gateway-client] ${endpoint} HTTP ${res.status}:`, data);
    }
    return { ok: res.ok, data, error: res.ok ? undefined : data?.error || `HTTP ${res.status}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gateway əlçatan deyil';
    console.error(`[gateway-client] ${endpoint} exception:`, message);
    return {
      ok: false,
      error: message,
    };
  }
}
