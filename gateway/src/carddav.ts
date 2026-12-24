import { XMLParser } from 'fast-xml-parser';
import { randomUUID } from 'crypto';
import { supabase } from './config';

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
});

interface ParsedContact {
  href: string;
  etag: string | null;
  code: string;
  fullName: string;
  phone: string;
  rawVcard: string;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('994') && digits.length >= 12) return `+${digits.slice(0, 12)}`;
  if (digits.startsWith('0') && digits.length === 10) return `+994${digits.slice(1)}`;
  if (digits.length === 9) return `+994${digits}`;
  return `+${digits}`;
}

export function splitCodeAndName(rawName: string): { code: string; fullName: string } | null {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^(M[0-9A-Za-z_-]*)\b(.*)$/i);
  if (!match) return null;
  const code = match[1].toUpperCase();
  if (!/^M\d+/i.test(code)) return null;
  const fullName = match[2].trim();
  return { code, fullName };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function unfoldVcard(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/=\r\n/g, '')
    .replace(/=\n/g, '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');
}

function decodeQuotedPrintableUtf8(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const encoded = Buffer.from(input[i], 'utf8');
      for (const b of encoded) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function extractVcardPropertyValue(line: string): string {
  const colonIdx = line.indexOf(':');
  if (colonIdx === -1) return '';
  const meta = line.slice(0, colonIdx).toUpperCase();
  let val = line.slice(colonIdx + 1).trim();
  if (meta.includes('QUOTED-PRINTABLE')) {
    val = decodeQuotedPrintableUtf8(val);
  }
  return val
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseVcard(rawVcard: string, href: string, etag: string | null): ParsedContact | null {
  const unfolded = unfoldVcard(rawVcard);
  const lines = unfolded.split(/\r?\n/);

  let fn = '';
  let nField = '';
  let tel = '';

  for (const line of lines) {
    if (/^FN[:;]/i.test(line)) {
      fn = extractVcardPropertyValue(line);
    } else if (/^N[:;]/i.test(line)) {
      const parts = extractVcardPropertyValue(line).split(';');
      nField = [parts[1], parts[0]].filter(Boolean).join(' ').trim();
    } else if (!tel && /^TEL[:;]/i.test(line)) {
      tel = extractVcardPropertyValue(line);
    }
  }

  const displayName = fn || nField;
  if (!displayName) return null;

  const parsed = splitCodeAndName(displayName);
  if (!parsed) return null;

  const phone = normalizePhone(tel);
  if (!phone) return null;

  return {
    href,
    etag,
    code: parsed.code,
    fullName: parsed.fullName,
    phone,
    rawVcard,
  };
}

function buildUpdatedVcard(
  existingVcard: string | null,
  code: string,
  fullName: string,
  phone: string
): string {
  const combinedName = [code.trim(), fullName.trim()].filter(Boolean).join(' ');

  if (!existingVcard) {
    const uid = randomUUID();
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:${uid}`,
      `FN:${combinedName}`,
      `N:;${combinedName};;;`,
      `TEL;TYPE=CELL:${phone}`,
      'END:VCARD',
      '',
    ].join('\r\n');
  }

  const lines = unfoldVcard(existingVcard).split(/\r?\n/).filter(Boolean);
  let hasFn = false;
  let hasN = false;
  let hasTel = false;

  const updated = lines.map((line) => {
    if (/^FN[:;]/i.test(line)) {
      hasFn = true;
      return `FN:${combinedName}`;
    }
    if (/^N[:;]/i.test(line)) {
      hasN = true;
      return `N:;${combinedName};;;`;
    }
    if (!hasTel && /^TEL[:;]/i.test(line)) {
      hasTel = true;
      return `TEL;TYPE=CELL:${phone}`;
    }
    return line;
  });

  const endIdx = updated.findIndex((l) => /^END:VCARD$/i.test(l));
  const insertAt = endIdx === -1 ? updated.length : endIdx;
  if (!hasFn) updated.splice(insertAt, 0, `FN:${combinedName}`);
  if (!hasN) updated.splice(insertAt, 0, `N:;${combinedName};;;`);
  if (!hasTel) updated.splice(insertAt, 0, `TEL;TYPE=CELL:${phone}`);

  return updated.join('\r\n') + '\r\n';
}

async function davRequest(
  url: string,
  method: string,
  authHeader: string,
  body?: string,
  headers: Record<string, string> = {}
) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/xml; charset=utf-8',
      ...headers,
    },
    body,
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, headers: res.headers, text };
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function resolveUrl(base: string, href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return new URL(href, base).toString();
}

async function discoverAddressbookUrl(authHeader: string): Promise<string> {
  const rootUrl = 'https://contacts.icloud.com/';
  const step1 = await davRequest(
    rootUrl,
    'PROPFIND',
    authHeader,
    `<?xml version="1.0" encoding="utf-8" ?>
     <d:propfind xmlns:d="DAV:">
       <d:prop><d:current-user-principal /></d:prop>
     </d:propfind>`,
    { Depth: '0' }
  );

  if (!step1.ok && step1.status !== 207) {
    throw new Error(`iCloud giriş xətası (${step1.status}). Apple ID və App-Specific Password-u yoxlayın.`);
  }

  const xml1 = parser.parse(step1.text);
  const resp1 = asArray(xml1?.multistatus?.response)[0];
  const propstat1 = asArray(resp1?.propstat).find((ps) => ps?.prop?.['current-user-principal']) || asArray(resp1?.propstat)[0];
  const principalHref = propstat1?.prop?.['current-user-principal']?.href;
  if (!principalHref) throw new Error('iCloud principal URL tapılmadı.');

  const principalUrl = resolveUrl(rootUrl, principalHref);
  const step2 = await davRequest(
    principalUrl,
    'PROPFIND',
    authHeader,
    `<?xml version="1.0" encoding="utf-8" ?>
     <d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
       <d:prop><card:addressbook-home-set /></d:prop>
     </d:propfind>`,
    { Depth: '0' }
  );

  const xml2 = parser.parse(step2.text);
  const resp2 = asArray(xml2?.multistatus?.response)[0];
  const propstat2 = asArray(resp2?.propstat).find((ps) => ps?.prop?.['addressbook-home-set']) || asArray(resp2?.propstat)[0];
  const homeHref = propstat2?.prop?.['addressbook-home-set']?.href;
  if (!homeHref) throw new Error('iCloud addressbook-home-set tapılmadı.');

  const homeUrl = resolveUrl(principalUrl, homeHref);
  const step3 = await davRequest(
    homeUrl,
    'PROPFIND',
    authHeader,
    `<?xml version="1.0" encoding="utf-8" ?>
     <d:propfind xmlns:d="DAV:">
       <d:prop><d:resourcetype /></d:prop>
     </d:propfind>`,
    { Depth: '1' }
  );

  const xml3 = parser.parse(step3.text);
  const responses = asArray(xml3?.multistatus?.response);
  for (const r of responses) {
    const propstats = asArray(r?.propstat);
    for (const ps of propstats) {
      if (ps?.prop?.resourcetype?.addressbook !== undefined && r?.href) {
        return resolveUrl(homeUrl, r.href);
      }
    }
  }

  throw new Error('iCloud ünvan kitabçası tapılmadı.');
}

/**
 * 2-tərəfli iCloud CardDAV sinxronizasiyası:
 * 1) iCloud Contacts-dakı M... kontaktlarını çəkir (push gözləyənləri əzmədən, amma href-i bağlayır).
 * 2) Platformada redaktə/əlavə edilən müştəriləri (pending_contact_push = true) iPhone iCloud Contacts-a yazır.
 */
export async function syncIcloudContacts(): Promise<{
  pushed: number;
  pulled: number;
  skipped?: boolean;
}> {
  const { data: settings } = await supabase
    .from('app_settings')
    .select('icloud_apple_id, icloud_app_password')
    .eq('id', 1)
    .maybeSingle();

  if (!settings?.icloud_apple_id || !settings?.icloud_app_password) {
    return { pushed: 0, pulled: 0, skipped: true };
  }

  const authHeader =
    'Basic ' +
    Buffer.from(`${settings.icloud_apple_id}:${settings.icloud_app_password}`).toString('base64');

  const addressbookUrl = await discoverAddressbookUrl(authHeader);

  // 1) PULL: iCloud Contacts-dakı M... kontaktlarını çək
  const reportRes = await davRequest(
    addressbookUrl,
    'REPORT',
    authHeader,
    `<?xml version="1.0" encoding="utf-8" ?>
     <card:addressbook-query xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
       <d:prop>
         <d:getetag />
         <card:address-data />
       </d:prop>
     </card:addressbook-query>`,
    { Depth: '1' }
  );

  if (!reportRes.ok && reportRes.status !== 207) {
    throw new Error(`iCloud kontakt oxuma xətası (${reportRes.status})`);
  }

  const parsedXml = parser.parse(reportRes.text);
  const responses = asArray(parsedXml?.multistatus?.response);

  let pulled = 0;
  for (const item of responses) {
    const href = item?.href ? resolveUrl(addressbookUrl, item.href) : null;
    const propstats = asArray(item?.propstat);
    const propWithData = propstats.find((ps) => ps?.prop?.['address-data'])?.prop;
    const etag = propWithData?.getetag || propstats[0]?.prop?.getetag || null;
    const vcard = propWithData?.['address-data'];
    if (!href || typeof vcard !== 'string') continue;

    const contact = parseVcard(vcard, href, etag);
    if (!contact) continue;

    const { data: existing } = await supabase
      .from('clients')
      .select('id, pending_contact_push, icloud_etag, icloud_href, code, full_name, phone')
      .or(`code.ilike."${contact.code}",icloud_href.eq."${href}"`)
      .maybeSingle();

    if (existing?.pending_contact_push) {
      // Href hələ bağlanmayıbsa bağla ki, PUSH yeni dublikat yaratmasın
      if (!existing.icloud_href) {
        await supabase
          .from('clients')
          .update({ icloud_href: href, icloud_etag: etag })
          .eq('id', existing.id);
      }
      continue;
    }

    if (existing) {
      const changed =
        existing.icloud_etag !== etag ||
        existing.code !== contact.code ||
        existing.full_name !== contact.fullName ||
        existing.phone !== contact.phone;
      if (changed) {
        await supabase
          .from('clients')
          .update({
            code: contact.code,
            full_name: contact.fullName,
            phone: contact.phone,
            icloud_href: href,
            icloud_etag: etag,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id);
        pulled++;
      }
    } else {
      await supabase.from('clients').insert({
        code: contact.code,
        full_name: contact.fullName,
        phone: contact.phone,
        icloud_href: href,
        icloud_etag: etag,
        pending_contact_push: false,
      });
      pulled++;
    }
  }

  // 2) PUSH: Platformada redaktə olunan və ya yaradılan müştəriləri iCloud-a yaz
  const { data: pendingClients } = await supabase
    .from('clients')
    .select('*')
    .eq('pending_contact_push', true);

  let pushed = 0;
  for (const client of pendingClients || []) {
    try {
      let existingVcard: string | null = null;
      let freshEtag: string | null = client.icloud_etag;
      const targetUrl = client.icloud_href
        ? resolveUrl(addressbookUrl, client.icloud_href)
        : `${addressbookUrl.replace(/\/?$/, '/')}${client.id}.vcf`;

      if (client.icloud_href) {
        const getRes = await fetch(targetUrl, {
          headers: { Authorization: authHeader },
        });
        if (getRes.ok) {
          existingVcard = await getRes.text();
          freshEtag = getRes.headers.get('etag') || freshEtag;
        }
      }

      const vcardBody = buildUpdatedVcard(
        existingVcard,
        client.code,
        client.full_name || '',
        client.phone
      );

      const putHeaders: Record<string, string> = {
        Authorization: authHeader,
        'Content-Type': 'text/vcard; charset=utf-8',
      };
      if (client.icloud_href && freshEtag) {
        putHeaders['If-Match'] = freshEtag;
      } else if (!client.icloud_href) {
        putHeaders['If-None-Match'] = '*';
      }

      let putRes = await fetch(targetUrl, {
        method: 'PUT',
        headers: putHeaders,
        body: vcardBody,
      });

      // ETag köhnəlibsə (412) təzə ETag-siz yenidən cəhd et
      if (putRes.status === 412 && client.icloud_href) {
        delete putHeaders['If-Match'];
        putRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: putHeaders,
          body: vcardBody,
        });
      }

      if (putRes.ok || putRes.status === 201 || putRes.status === 204) {
        const newEtag = putRes.headers.get('etag');
        await supabase
          .from('clients')
          .update({
            icloud_href: targetUrl,
            icloud_etag: newEtag || freshEtag,
            pending_contact_push: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', client.id);
        pushed++;
      }
    } catch (err) {
      console.error('[carddav] push error for client', client.code, err);
    }
  }

  await supabase
    .from('app_settings')
    .update({ icloud_last_sync_at: new Date().toISOString() })
    .eq('id', 1);

  return { pushed, pulled };
}
