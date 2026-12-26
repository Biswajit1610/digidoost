import { describe, expect, it } from 'vitest';
import { formatDecimalFixed, sumDecimals, toDecimal, toPrismaDecimal } from '../../src/utils/decimal';
import {
  computeNextRecurrence,
  getDayWindowUtc,
  getUserLocalDateString,
  isWithinQuietHours,
  safeTimezone,
} from '../../src/utils/timezone';

describe('Financial DECIMAL(19,4) Precision Utilities', () => {
  it('avoids IEEE-754 floating-point drift on decimal additions', () => {
    const total = sumDecimals(['0.10', '0.20', '50.25', '100.45']);
    expect(formatDecimalFixed(total, 2)).toBe('151.00');
    expect(toDecimal('0.1').plus(toDecimal('0.2')).toFixed(4)).toBe('0.3000');
  });

  it('converts strings safely to Prisma.Decimal rounded to 4 decimal places', () => {
    const dec = toPrismaDecimal('1234.56789');
    expect(dec.toString()).toBe('1234.5679');
    expect(formatDecimalFixed(null, 2)).toBe('0.00');
  });
});

describe('Timezone & Scheduler Recurrence Utilities', () => {
  it('validates IANA timezones with Asia/Kolkata fallback', () => {
    expect(safeTimezone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(safeTimezone('Asia/Dhaka')).toBe('Asia/Dhaka');
    expect(safeTimezone('Invalid/Zone')).toBe('Asia/Kolkata');
  });

  it('computes accurate local day windows in UTC', () => {
    const win = getDayWindowUtc('Asia/Kolkata', '2026-12-18');
    expect(win.startUtc < win.endUtc).toBe(true);
    expect(getUserLocalDateString('Asia/Kolkata', win.startUtc)).toBe('2026-12-18');
  });

  it('evaluates overnight quiet hours correctly in local timezone', () => {
    // 23:30 IST = 18:00 UTC
    const lateNightUtc = new Date('2026-12-18T18:00:00.000Z');
    // 11:30 IST = 06:00 UTC
    const middayUtc = new Date('2026-12-18T06:00:00.000Z');

    expect(
      isWithinQuietHours({
        enabled: true,
        startHHMM: '22:30',
        endHHMM: '06:30',
        timezone: 'Asia/Kolkata',
        atUtc: lateNightUtc,
      })
    ).toBe(true);

    expect(
      isWithinQuietHours({
        enabled: true,
        startHHMM: '22:30',
        endHHMM: '06:30',
        timezone: 'Asia/Kolkata',
        atUtc: middayUtc,
      })
    ).toBe(false);
  });

  it('advances daily recurring schedules strictly into the future', () => {
    const pastUtc = new Date(Date.now() - 36 * 60 * 60 * 1000);
    const next = computeNextRecurrence({
      currentUtc: pastUtc,
      frequency: 'DAILY',
      intervalValue: 1,
      timezone: 'Asia/Kolkata',
    });
    expect(next.getTime()).toBeGreaterThan(Date.now());
  });
});
