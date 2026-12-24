import { XMLParser } from 'fast-xml-parser';
import crypto from 'crypto';
import { db } from './db';
import { decodeXmlEntities, parseSingleVcard } from './contactParser';

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
});

function unfoldVcard(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/=\r\n/g, '')
    .replace(/=\n/g, '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');
}

function buildUpdatedVcard(
  existingVcard: string | null,
  code: string,
  fullName: string,
  organization: string,
  phone: string
): string {
  const combinedName = [code.trim(), fullName.trim()].filter(Boolean).join(' ');
  const orgClean = organization.trim();

  if (!existingVcard) {
    const uid = crypto.randomUUID();
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:${uid}`,
      `FN:${combinedName}`,
      `N:;${combinedName};;;`,
      `TEL;TYPE=CELL:${phone}`,
    ];
    if (orgClean) lines.push(`ORG:${orgClean}`);
    lines.push('END:VCARD', '');
    return lines.join('\r\n');
  }

  const lines = unfoldVcard(existingVcard).split(/\r?\n/).filter(Boolean);
  let hasFn = false;
  let hasN = false;
  let hasTel = false;
  let hasOrg = false;

  const updated = lines.map((line) => {
    if (/^(?:item\d+\.)?FN[:;]/i.test(line)) {
      hasFn = true;
      return `FN:${combinedName}`;
    }
    if (/^(?:item\d+\.)?N[:;]/i.test(line)) {
      hasN = true;
      return `N:;${combinedName};;;`;
    }
    if (/^(?:item\d+\.)?ORG[:;]/i.test(line)) {
      hasOrg = true;
      return `ORG:${orgClean}`;
    }
    if (!hasTel && /^(?:item\d+\.)?TEL[:;]/i.test(line)) {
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
  if (!hasOrg && orgClean) updated.splice(insertAt, 0, `ORG:${orgClean}`);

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
    signal: AbortSignal.timeout(12000),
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
    throw new Error(
      `iCloud giriş xətası (${step1.status}). Apple ID və App-Specific Password-u yoxlayın.`
    );
  }

  const xml1 = parser.parse(step1.text);
  const resp1 = asArray(xml1?.multistatus?.response)[0];
  const propstat1 =
    asArray(resp1?.propstat).find((ps) => ps?.prop?.['current-user-principal']) ||
    asArray(resp1?.propstat)[0];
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
  const propstat2 =
    asArray(resp2?.propstat).find((ps) => ps?.prop?.['addressbook-home-set']) ||
    asArray(resp2?.propstat)[0];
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
 * Birbaşa Vercel Serverless üzərindən 2-tərəfli iCloud CardDAV sinxronu.
 * VPS/Gateway tələb etmir.
 */
export async function syncIcloudContactsDirect(): Promise<{
  ok: boolean;
  pushed: number;
  pulled: number;
  skipped?: boolean;
}> {
  const { appleId, appPassword } = await db.getIcloudCredentials();
  if (!appleId || !appPassword) {
    return { ok: true, pushed: 0, pulled: 0, skipped: true };
  }

  const authHeader = 'Basic ' + Buffer.from(`${appleId}:${appPassword}`).toString('base64');
  const addressbookUrl = await discoverAddressbookUrl(authHeader);

  // 1) PULL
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

  const parsedContacts: {
    code: string;
    fullName: string;
    organization: string;
    phone: string;
    href: string;
    etag: string | null;
  }[] = [];

  for (const item of responses) {
    const href = item?.href ? resolveUrl(addressbookUrl, item.href) : null;
    const propstats = asArray(item?.propstat);
    const propWithData = propstats.find((ps) => ps?.prop?.['address-data'])?.prop;
    const etag = propWithData?.getetag || propstats[0]?.prop?.getetag || null;
    const vcard = propWithData?.['address-data'];
    if (!href || typeof vcard !== 'string') continue;

    const contact = parseSingleVcard(vcard);
    if (!contact) continue;

    parsedContacts.push({
      code: contact.code,
      fullName: contact.fullName,
      organization: contact.organization,
      phone: contact.phone,
      href,
      etag,
    });
  }

  const { pulled } = await db.syncPulledIcloudContactsBulk(parsedContacts);

  // 2) PUSH
  const pendingClients = await db.listPendingPushClients();
  let pushed = 0;
  for (const client of pendingClients) {
    try {
      let existingVcard: string | null = null;
      let freshEtag: string | null = client.icloud_etag;
      const targetUrl = client.icloud_href
        ? resolveUrl(addressbookUrl, client.icloud_href)
        : `${addressbookUrl.replace(/\/?$/, '/')}${client.id}.vcf`;

      if (client.icloud_href) {
        const getRes = await fetch(targetUrl, {
          headers: { Authorization: authHeader },
          signal: AbortSignal.timeout(8000),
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
        client.organization || '',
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
        signal: AbortSignal.timeout(8000),
      });

      if (putRes.status === 412 && client.icloud_href) {
        delete putHeaders['If-Match'];
        putRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: putHeaders,
          body: vcardBody,
          signal: AbortSignal.timeout(8000),
        });
      }

      if (putRes.ok || putRes.status === 201 || putRes.status === 204) {
        const newEtag = putRes.headers.get('etag');
        await db.markClientIcloudPushed(client.id, targetUrl, newEtag || freshEtag);
        pushed++;
      }
    } catch (err) {
      console.error('[icloud] push error for client', client.code, err);
    }
  }

  await db.touchIcloudSyncAt();
  return { ok: true, pushed, pulled };
}
