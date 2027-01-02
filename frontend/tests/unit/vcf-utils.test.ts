import { describe, expect, it } from 'vitest';
import { chunkArray, cleanContactPhone, dedupeBulkContacts, stripVcfPhotos } from '../../src/utils/vcfUtils';

describe('vcfUtils', () => {
  it('cleans and clamps phone numbers safely to 32 chars', () => {
    expect(cleanContactPhone('+91 (033) 2444-5555-6666-7777-8888-9999')?.length).toBeLessThanOrEqual(32);
    expect(cleanContactPhone('   ')).toBeNull();
  });

  it('dedupes contacts, keeps phone-only fallback name, and strips invalid email', () => {
    const out = dedupeBulkContacts([
      { name: '', phone: '+91 98300 11111', email: 'bad-email' },
      { name: 'Maa', phone: '', email: '' },
      { name: 'maa', phone: '+919830022222', email: 'maa@example.com' },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ name: '+91 98300 11111', phone: '+91 98300 11111', email: null });
    expect(out[1]).toEqual({ name: 'maa', phone: '+919830022222', email: 'maa@example.com' });
  });

  it('strips base64 PHOTO lines including folded continuations and chunks arrays', () => {
    const raw = [
      'BEGIN:VCARD',
      'FN:Ananya',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ',
      ' continuation',
      'TEL:+919830000001',
      'END:VCARD',
    ].join('\r\n');
    const stripped = stripVcfPhotos(raw);
    expect(stripped).not.toContain('PHOTO');
    expect(stripped).not.toContain('continuation');
    expect(stripped).toContain('TEL:+919830000001');
    expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
