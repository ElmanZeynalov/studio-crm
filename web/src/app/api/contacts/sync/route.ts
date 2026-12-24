import { NextRequest, NextResponse } from 'next/server';
import { isAuthenticated } from '@/lib/auth';
import { parseVcfContacts, splitCodeAndName } from '@/lib/contactParser';
import { db } from '@/lib/db';

/**
 * Həm Apple Shortcuts (shortcut_token ilə), həm də PWA daxilindən .vcf importu qəbul edir.
 * Yalnız M\d+ formatlı kontaktları ayırır və saxlayır.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const settings = await db.getSettings();

  const headerToken = req.headers.get('x-shortcut-token');
  const bodyToken = typeof body.token === 'string' ? body.token : '';
  const hasValidToken =
    Boolean(settings.shortcut_token) &&
    (headerToken === settings.shortcut_token || bodyToken === settings.shortcut_token);

  if (!hasValidToken && !(await isAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  if (typeof body.vcf === 'string' && body.vcf.trim()) {
    const parsed = parseVcfContacts(body.vcf);
    for (const item of parsed) {
      const res = await db.upsertClientFromSync({
        code: item.code,
        full_name: item.fullName,
        organization: item.organization,
        phone: item.phone,
      });
      if (res.created) createdCount++;
      else updatedCount++;
    }
  } else if (Array.isArray(body.contacts)) {
    for (const entry of body.contacts) {
      const rawName = String(entry?.name || entry?.fullName || '');
      const rawPhone = String(entry?.phone || '');
      const organization = String(entry?.organization || entry?.org || '').trim();
      const parsed = splitCodeAndName(rawName);
      if (!parsed || !rawPhone.trim()) {
        skippedCount++;
        continue;
      }
      const res = await db.upsertClientFromSync({
        code: parsed.code,
        full_name: parsed.fullName,
        organization,
        phone: rawPhone,
      });
      if (res.created) createdCount++;
      else updatedCount++;
    }
  } else {
    return NextResponse.json(
      { error: 'vcf və ya contacts massivi göndərilməlidir' },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    created: createdCount,
    updated: updatedCount,
    skipped: skippedCount,
  });
}
