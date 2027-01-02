export interface SanitizedBulkContact {
  name: string;
  phone: string | null;
  email: string | null;
}

export function cleanContactPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  const keepFormatted = trimmed.replace(/[^\d+\s()-]/g, '').trim();
  if (!keepFormatted) return null;
  if (keepFormatted.length <= 32) return keepFormatted;
  const compact = keepFormatted.replace(/[^\d+]/g, '');
  return compact ? compact.slice(0, 32) : null;
}

export function sanitizeBulkContact(raw: {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
}): SanitizedBulkContact | null {
  const phone = cleanContactPhone(raw.phone);
  const rawName = (raw.name || '').replace(/\s+/g, ' ').trim();
  const name = (rawName || phone || '').slice(0, 120);
  if (!name) return null;
  const rawEmail = (raw.email || '').trim();
  const email = rawEmail && rawEmail.includes('@') && rawEmail.length <= 255 ? rawEmail : null;
  return { name, phone, email };
}

export function dedupeBulkContacts(items: Array<{ name?: string | null; phone?: string | null; email?: string | null }>): SanitizedBulkContact[] {
  const byName = new Map<string, SanitizedBulkContact>();
  for (const item of items) {
    const clean = sanitizeBulkContact(item);
    if (!clean) continue;
    const key = clean.name.toLowerCase();
    const prev = byName.get(key);
    if (!prev || (!prev.phone && clean.phone)) {
      byName.set(key, {
        name: clean.name,
        phone: clean.phone || prev?.phone || null,
        email: clean.email || prev?.email || null,
      });
    }
  }
  return Array.from(byName.values());
}

export function chunkArray<T>(items: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Strips huge embedded PHOTO/LOGO/SOUND/KEY base64 payloads (including RFC folded continuation lines)
 * from .vcf files before uploading so 10-20 MB phone exports shrink to ~50-200 KB.
 */
export function stripVcfPhotos(rawVcf: string): string {
  const unfolded = rawVcf.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    if (/^(PHOTO|LOGO|SOUND|KEY)[;:]/i.test(line)) continue;
    kept.push(line);
  }
  return kept.join('\n');
}
