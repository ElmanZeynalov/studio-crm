import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { migrateIcloudMCodeToOrg, syncIcloudContactsDirect } from '@/lib/icloud';

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const result =
      body.action === 'migrate_m_to_org'
        ? await migrateIcloudMCodeToOrg(Number(body.limit) || 30)
        : await syncIcloudContactsDirect();
    if (result.skipped) {
      return NextResponse.json(
        {
          error:
            'iCloud məlumatları daxil edilməyib. Ayarlar → iCloud Kontakt Sinxronu bölməsinə Apple ID və App-Specific Password yazın.',
        },
        { status: 400 }
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'iCloud sinxron xətası' },
      { status: 500 }
    );
  }
}
