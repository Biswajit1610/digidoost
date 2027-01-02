import { describe, expect, it } from 'vitest';
import { parseVCardContacts } from '../../src/modules/debts/debts.service';

describe('parseVCardContacts', () => {
  it('keeps phone-only contacts without FN/N names and strips PHOTO base64 lines', () => {
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'TEL;TYPE=CELL:+91 98300-11111',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD',
      ' /continuationlinebase64data',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=A6=AE=E0=A6=BE',
      'TEL;CELL:+919830022222',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Das;Rohan;;;',
      'TEL:+91 98300 33333',
      'EMAIL:rohan@example.com',
      'END:VCARD',
    ].join('\r\n');

    const result = parseVCardContacts(vcf);
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ name: '+919830011111', phone: '+919830011111', email: undefined });
    expect(result[1]).toEqual({ name: 'মা', phone: '+919830022222', email: undefined });
    expect(result[2]).toEqual({ name: 'Rohan Das', phone: '+919830033333', email: 'rohan@example.com' });
  });

  it('handles quoted-printable soft line breaks and deduplicates by name keeping phone', () => {
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Ami=',
      't Roy',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Amit Roy',
      'TEL:+919830099999',
      'END:VCARD',
    ].join('\r\n');

    const result = parseVCardContacts(vcf);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ name: 'Amit Roy', phone: '+919830099999', email: undefined });
  });
});
