export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('994') && digits.length >= 12) return `+${digits.slice(0, 12)}`;
  if (digits.startsWith('0') && digits.length === 10) return `+994${digits.slice(1)}`;
  if (digits.length === 9) return `+994${digits}`;
  return `+${digits}`;
}

export function formatWhatsappUrl(phone: string, text?: string): string {
  const digits = phone.replace(/\D/g, '');
  const base = `https://wa.me/${digits}`;
  if (!text) return base;
  return `${base}?text=${encodeURIComponent(text)}`;
}

/**
 * "M1234 Aysel Əliyeva" -> { code: "M1234", fullName: "Aysel Əliyeva" }
 * Yalnız "M" + rəqəmlə başlayan kontaktları müştəri kimi tanıyır.
 */
export function splitCodeAndName(rawName: string): { code: string; fullName: string } | null {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^(M\d+[A-Za-z0-9_-]*)\b(.*)$/i);
  if (!match) return null;
  return {
    code: match[1].toUpperCase(),
    fullName: match[2].trim(),
  };
}

export interface ParsedVcfContact {
  code: string;
  fullName: string;
  phone: string;
}

export function parseVcfContacts(vcfText: string): ParsedVcfContact[] {
  const unfolded = vcfText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: ParsedVcfContact[] = [];

  for (const card of cards) {
    const lines = card.split(/\r?\n/);
    let fn = '';
    let nField = '';
    let tel = '';

    for (const line of lines) {
      if (/^FN[:;]/i.test(line)) {
        fn = line.split(':').slice(1).join(':').trim();
      } else if (/^N[:;]/i.test(line)) {
        const parts = line.split(':').slice(1).join(':').split(';');
        nField = [parts[1], parts[0]].filter(Boolean).join(' ').trim();
      } else if (!tel && /^TEL[:;]/i.test(line)) {
        tel = line.split(':').slice(1).join(':').trim();
      }
    }

    const displayName = fn || nField;
    if (!displayName) continue;
    const parsed = splitCodeAndName(displayName);
    if (!parsed) continue;
    const phone = normalizePhone(tel);
    if (!phone) continue;

    results.push({
      code: parsed.code,
      fullName: parsed.fullName,
      phone,
    });
  }

  return results;
}
