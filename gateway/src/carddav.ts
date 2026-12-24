import { XMLParser } from 'fast-xml-parser';
import { randomUUID } from 'crypto';
import { supabase } from './config.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
});

interface ParsedContact {
  href: string;
  etag: string | null;
  code: string;
  fullName: string;
  organization: string;
  phone: string;
  rawVcard: string;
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

export function normalizePhone(raw: string): string {
  const cleaned = decodeXmlEntities(raw)
    .replace(/^tel:/i, '')
    .split(/[;,]/)[0]
    .replace(/\s+(?:ext\.?|x)\s*\d+$/i, '');

  let digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('9940') && digits.length >= 13) {
    digits = '994' + digits.slice(4);
  }
  if (digits.startsWith('994') && digits.length >= 12) return `+${digits.slice(0, 12)}`;
  if (digits.startsWith('0') && digits.length === 10) return `+994${digits.slice(1)}`;
  if (digits.length === 9) return `+994${digits}`;
  return `+${digits}`;
}

export function splitCodeAndName(rawName: string): { code: string; fullName: string } | null {
  const cleaned = decodeXmlEntities(rawName).trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^(M[0-9A-Za-z_-]*)\b(.*)$/i);
  if (!match) return null;
  const code = match[1].toUpperCase();
  if (!/^M\d+/i.test(code)) return null;
  const fullName = match[2].trim();
  return { code, fullName };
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

function unescapeVcardText(val: string): string {
  return decodeXmlEntities(val)
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function extractVcardPropertyRaw(line: string): { meta: string; rawVal: string } {
  const colonIdx = line.indexOf(':');
  if (colonIdx === -1) return { meta: '', rawVal: '' };
  const meta = line.slice(0, colonIdx).toUpperCase();
  let val = line.slice(colonIdx + 1).trim();
  if (meta.includes('QUOTED-PRINTABLE')) {
    val = decodeQuotedPrintableUtf8(val);
  }
  return { meta, rawVal: val };
}

function stripLeadingCode(text: string, code: string): string {
  const cleaned = text.trim();
  const match = cleaned.match(/^(M\d+[A-Za-z0-9_-]*)\b(.*)$/i);
  if (match && match[1].toUpperCase() === code.toUpperCase()) {
    return match[2].trim();
  }
  return cleaned;
}

function buildVcardNameLines(
  fullName: string,
  fallbackFn: string
): { fnLine: string; nLine: string; hasPersonName: boolean } {
  const clean = fullName.trim().replace(/\s+/g, ' ');
  if (!clean) {
    return {
      fnLine: `FN:${fallbackFn}`,
      nLine: 'N:;;;;',
      hasPersonName: false,
    };
  }
  const parts = clean.split(' ');
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const first = parts.slice(0, -1).join(' ');
    return {
      fnLine: `FN:${clean}`,
      nLine: `N:${last};${first};;;`,
      hasPersonName: true,
    };
  }
  return {
    fnLine: `FN:${clean}`,
    nLine: `N:;${clean};;;`,
    hasPersonName: true,
  };
}

function parseVcard(rawVcard: string, href: string, etag: string | null): ParsedContact | null {
  const unfolded = unfoldVcard(rawVcard);
  const lines = unfolded.split(/\r?\n/);

  let fn = '';
  let nField = '';
  let org = '';
  const telCandidates: { meta: string; phone: string }[] = [];

  for (const line of lines) {
    if (/^(?:item\d+\.)?FN[:;]/i.test(line)) {
      fn = unescapeVcardText(extractVcardPropertyRaw(line).rawVal);
    } else if (/^(?:item\d+\.)?N[:;]/i.test(line)) {
      const parts = extractVcardPropertyRaw(line).rawVal.split(/(?<!\\);/);
      nField = [parts[3], parts[1], parts[2], parts[0], parts[4]]
        .map((p) => (p ? unescapeVcardText(p) : ''))
        .filter(Boolean)
        .join(' ')
        .trim();
    } else if (/^(?:item\d+\.)?ORG[:;]/i.test(line)) {
      const parts = extractVcardPropertyRaw(line).rawVal.split(/(?<!\\);/);
      org = parts
        .map((p) => (p ? unescapeVcardText(p) : ''))
        .filter(Boolean)
        .join(' · ')
        .trim();
    } else if (/^(?:item\d+\.)?TEL[:;]/i.test(line)) {
      const { meta, rawVal } = extractVcardPropertyRaw(line);
      const phone = normalizePhone(unescapeVcardText(rawVal));
      if (phone) telCandidates.push({ meta, phone });
    }
  }

  const parsedOrg = org ? splitCodeAndName(org) : null;
  const parsedFn = fn ? splitCodeAndName(fn) : null;
  const parsedN = nField ? splitCodeAndName(nField) : null;
  const parsedFromName =
    parsedFn && parsedN
      ? parsedN.fullName.length > parsedFn.fullName.length
        ? parsedN
        : parsedFn
      : parsedFn || parsedN;

  const code = parsedOrg?.code || parsedFromName?.code;
  if (!code) return null;

  let fullName = '';
  if (parsedFromName && parsedFromName.code === code) {
    fullName = parsedFromName.fullName;
  } else {
    fullName = stripLeadingCode(nField || fn, code);
    if (fullName.toUpperCase() === code.toUpperCase()) fullName = '';
  }

  const preferredTel =
    telCandidates.find((t) => t.meta.includes('PREF')) ||
    telCandidates.find((t) => t.meta.includes('CELL')) ||
    telCandidates[0];
  if (!preferredTel) return null;

  return {
    href,
    etag,
    code,
    fullName,
    organization: code,
    phone: preferredTel.phone,
    rawVcard,
  };
}

function buildUpdatedVcard(
  existingVcard: string | null,
  code: string,
  fullName: string,
  phone: string
): string {
  const orgCode = code.trim().toUpperCase();
  const { fnLine, nLine, hasPersonName } = buildVcardNameLines(fullName, orgCode);

  if (!existingVcard) {
    const uid = randomUUID();
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:${uid}`,
      fnLine,
      nLine,
      `ORG:${orgCode}`,
      `TEL;TYPE=CELL:${phone}`,
    ];
    if (!hasPersonName) lines.push('X-ABShowAs:COMPANY');
    lines.push('END:VCARD', '');
    return lines.join('\r\n');
  }

  const lines = unfoldVcard(existingVcard).split(/\r?\n/).filter(Boolean);
  let hasFn = false;
  let hasN = false;
  let hasTel = false;
  let hasOrg = false;
  let hasShowAs = false;

  const updated = lines
    .map((line) => {
      if (/^(?:item\d+\.)?FN[:;]/i.test(line)) {
        hasFn = true;
        return fnLine;
      }
      if (/^(?:item\d+\.)?N[:;]/i.test(line)) {
        hasN = true;
        return nLine;
      }
      if (/^(?:item\d+\.)?ORG[:;]/i.test(line)) {
        hasOrg = true;
        return `ORG:${orgCode}`;
      }
      if (/^X-ABShowAs[:;]/i.test(line)) {
        hasShowAs = true;
        return hasPersonName ? '' : 'X-ABShowAs:COMPANY';
      }
      if (!hasTel && /^(?:item\d+\.)?TEL[:;]/i.test(line)) {
        hasTel = true;
        return `TEL;TYPE=CELL:${phone}`;
      }
      return line;
    })
    .filter(Boolean);

  const endIdx = updated.findIndex((l) => /^END:VCARD$/i.test(l));
  const insertAt = endIdx === -1 ? updated.length : endIdx;
  if (!hasFn) updated.splice(insertAt, 0, fnLine);
  if (!hasN) updated.splice(insertAt, 0, nLine);
  if (!hasOrg) updated.splice(insertAt, 0, `ORG:${orgCode}`);
  if (!hasTel) updated.splice(insertAt, 0, `TEL;TYPE=CELL:${phone}`);
  if (!hasShowAs && !hasPersonName) updated.splice(insertAt, 0, 'X-ABShowAs:COMPANY');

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

  const parsedContacts: ParsedContact[] = [];
  for (const item of responses) {
    const href = item?.href ? resolveUrl(addressbookUrl, item.href) : null;
    const propstats = asArray(item?.propstat);
    const propWithData = propstats.find((ps) => ps?.prop?.['address-data'])?.prop;
    const etag = propWithData?.getetag || propstats[0]?.prop?.getetag || null;
    const vcard = propWithData?.['address-data'];
    if (!href || typeof vcard !== 'string') continue;

    const contact = parseVcard(vcard, href, etag);
    if (contact) parsedContacts.push(contact);
  }

  const { data: allRows } = await supabase.from('clients').select('*');
  const existingList = allRows || [];
  const hasOrgCol =
    existingList.length === 0 ? true : Object.prototype.hasOwnProperty.call(existingList[0], 'organization');

  const byHref = new Map<string, (typeof existingList)[number]>();
  const byCode = new Map<string, (typeof existingList)[number]>();
  for (const row of existingList) {
    if (row.icloud_href) byHref.set(row.icloud_href, row);
    if (row.code) byCode.set(String(row.code).toUpperCase(), row);
  }

  const nowIso = new Date().toISOString();
  const ops: (() => Promise<void>)[] = [];
  const toInsert: Record<string, unknown>[] = [];
  let pulled = 0;

  for (const contact of parsedContacts) {
    const existing = byHref.get(contact.href) || byCode.get(contact.code.toUpperCase());
    if (existing?.pending_contact_push) {
      if (!existing.icloud_href) {
        ops.push(async () => {
          await supabase
            .from('clients')
            .update({ icloud_href: contact.href, icloud_etag: contact.etag })
            .eq('id', existing.id);
        });
      }
      continue;
    }

    if (existing) {
      const existingOrg = String(existing.organization || '');
      const changed =
        existing.icloud_etag !== contact.etag ||
        existing.code !== contact.code ||
        existing.full_name !== contact.fullName ||
        existing.phone !== contact.phone ||
        (hasOrgCol && existingOrg !== contact.organization);
      if (changed) {
        pulled++;
        ops.push(async () => {
          const payload: Record<string, unknown> = {
            code: contact.code,
            full_name: contact.fullName,
            phone: contact.phone,
            icloud_href: contact.href,
            icloud_etag: contact.etag,
            updated_at: nowIso,
          };
          if (hasOrgCol) payload.organization = contact.organization;
          const { error } = await supabase.from('clients').update(payload).eq('id', existing.id);
          if (error && hasOrgCol && error.message.includes('organization')) {
            delete payload.organization;
            await supabase.from('clients').update(payload).eq('id', existing.id);
          }
        });
      }
    } else {
      pulled++;
      const row: Record<string, unknown> = {
        code: contact.code,
        full_name: contact.fullName,
        phone: contact.phone,
        icloud_href: contact.href,
        icloud_etag: contact.etag,
        pending_contact_push: false,
      };
      if (hasOrgCol) row.organization = contact.organization;
      toInsert.push(row);
    }
  }

  for (let i = 0; i < ops.length; i += 25) {
    await Promise.all(ops.slice(i, i + 25).map((fn) => fn()));
  }
  if (toInsert.length > 0) {
    for (let i = 0; i < toInsert.length; i += 100) {
      const chunk = toInsert.slice(i, i + 100);
      let { error } = await supabase.from('clients').insert(chunk);
      if (error && error.message.includes('organization')) {
        const stripped = chunk.map((r) => {
          const copy = { ...r };
          delete copy.organization;
          return copy;
        });
        ({ error } = await supabase.from('clients').insert(stripped));
      }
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
