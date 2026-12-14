import { NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { callGateway, isGatewayConfigured } from '@/lib/gateway';

export async function POST() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!isGatewayConfigured()) {
    return NextResponse.json(
      { error: '24/7 Gateway (GATEWAY_URL) hələ qoşulmayıb. Əvvəlcə VPS gateway-i qurun və ya .vcf / Shortcuts istifadə edin.' },
      { status: 400 }
    );
  }
  const res = await callGateway('/sync/icloud', { method: 'POST' });
  if (!res.ok) {
    return NextResponse.json({ error: res.error || 'iCloud sinxron xətası' }, { status: 500 });
  }
  return NextResponse.json(res.data);
}
