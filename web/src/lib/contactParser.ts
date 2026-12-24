export function decodeXmlEntities(raw: string): string {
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

/**
 * Nömrəni Azərbaycan standartı ilə göstərir: +994-55-555-55-55
 */
export function formatPhoneAz(raw: string): string {
  const normalized = normalizePhone(raw);
  const digits = normalized.replace(/\D/g, '');
  if (digits.startsWith('994') && digits.length === 12) {
    return `+994-${digits.slice(3, 5)}-${digits.slice(5, 8)}-${digits.slice(8, 10)}-${digits.slice(10, 12)}`;
  }
  return normalized || raw;
}

export function formatWhatsappUrl(phone: string, text?: string): string {
  const digits = normalizePhone(phone).replace(/\D/g, '');
  const base = `https://wa.me/${digits}`;
  if (!text) return base;
  return `${base}?text=${encodeURIComponent(text)}`;
}

/**
 * "M1234 Aysel Əliyeva" -> { code: "M1234", fullName: "Aysel Əliyeva" }
 * Yalnız "M" + rəqəmlə başlayan kontaktları müştəri kimi tanıyır.
 */
export function splitCodeAndName(rawName: string): { code: string; fullName: string } | null {
  const cleaned = decodeXmlEntities(rawName).trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^(M\d+[A-Za-z0-9_-]*)\b(.*)$/i);
  if (!match) return null;
  return {
    code: match[1].toUpperCase(),
    fullName: match[2].trim(),
  };
}

function decodeQuotedPrintableUtf8(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const encoded = new TextEncoder().encode(input[i]);
      for (const b of encoded) bytes.push(b);
    }
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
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

export interface ParsedVcfContact {
  code: string;
  fullName: string;
  organization: string;
  phone: string;
}

export interface VcardMigrationInfo {
  code: string;
  cleanFullName: string;
  existingOrg: string;
  phone: string;
  needsMigration: boolean;
}

function stripLeadingCode(text: string, code: string): string {
  const cleaned = text.trim();
  const match = cleaned.match(/^(M\d+[A-Za-z0-9_-]*)\b(.*)$/i);
  if (match && match[1].toUpperCase() === code.toUpperCase()) {
    return match[2].trim();
  }
  return cleaned;
}

export function buildVcardNameLines(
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

function extractRawVcardFields(vcardText: string) {
  const unfolded = decodeXmlEntities(vcardText)
    .replace(/=\r\n/g, '')
    .replace(/=\n/g, '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  let fn = '';
  let nRaw = '';
  let nField = '';
  let org = '';
  const telCandidates: { meta: string; phone: string }[] = [];

  for (const line of lines) {
    if (/^(?:item\d+\.)?FN[:;]/i.test(line)) {
      fn = unescapeVcardText(extractVcardPropertyRaw(line).rawVal);
    } else if (/^(?:item\d+\.)?N[:;]/i.test(line)) {
      nRaw = extractVcardPropertyRaw(line).rawVal;
      const parts = nRaw.split(/(?<!\\);/);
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

  const preferredTel =
    telCandidates.find((t) => t.meta.includes('PREF')) ||
    telCandidates.find((t) => t.meta.includes('CELL')) ||
    telCandidates[0];

  return { fn, nRaw, nField, org, preferredTel };
}

export function inspectVcardForMigration(vcardText: string): VcardMigrationInfo | null {
  const { fn, nRaw, nField, org, preferredTel } = extractRawVcardFields(vcardText);
  if (!preferredTel) return null;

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

  let cleanFullName = '';
  if (parsedFromName && parsedFromName.code === code) {
    cleanFullName = parsedFromName.fullName;
  } else {
    const rawCandidate = nField || fn;
    cleanFullName = stripLeadingCode(rawCandidate, code);
    if (cleanFullName.toUpperCase() === code.toUpperCase()) cleanFullName = '';
  }

  const orgIsExactCode = org.trim().toUpperCase() === code;
  const nHasCode = /\bM\d+/i.test(nRaw.replace(/;/g, ' '));
  const fnHasCodeWhenNamed = cleanFullName !== '' && /^M\d+\b/i.test(fn);
  const needsMigration = !orgIsExactCode || nHasCode || fnHasCodeWhenNamed;

  return {
    code,
    cleanFullName,
    existingOrg: org,
    phone: preferredTel.phone,
    needsMigration,
  };
}

export function parseSingleVcard(vcardText: string): ParsedVcfContact | null {
  const info = inspectVcardForMigration(vcardText);
  if (!info) return null;

  return {
    code: info.code,
    fullName: info.cleanFullName,
    organization: info.code,
    phone: info.phone,
  };
}

export function parseVcfContacts(vcfText: string): ParsedVcfContact[] {
  const unfolded = decodeXmlEntities(vcfText)
    .replace(/=\r\n/g, '')
    .replace(/=\n/g, '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: ParsedVcfContact[] = [];

  for (const card of cards) {
    const parsed = parseSingleVcard(card);
    if (parsed) results.push(parsed);
  }

  return results;
}
