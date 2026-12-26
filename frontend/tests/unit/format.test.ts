import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDateTime, formatTimeOnly, toLocalDateTimeInputValue } from '../../src/utils/format';

describe('Frontend Formatting & Indian Currency Utilities', () => {
  it('formats INR amounts with Indian numbering system cleanly', () => {
    const formatted = formatCurrency('125000.5', 'INR');
    expect(formatted).toContain('1,25,000.50');
    expect(formatted).toContain('₹');
  });

  it('handles NaN gracefully without crashing UI cards', () => {
    expect(formatCurrency('not-a-number', 'INR')).toBe('0.00 INR');
  });

  it('formats timestamps and times safely for Asia/Kolkata timezone', () => {
    const iso = '2026-12-18T12:00:00.000Z';
    expect(formatDateTime(iso, 'Asia/Kolkata')).toContain('18');
    expect(formatTimeOnly(iso, 'Asia/Kolkata')).toMatch(/5:30|05:30/);
  });

  it('formats future Date into local YYYY-MM-DDTHH:mm that round-trips cleanly without UTC shift', () => {
    const target = new Date(Date.now() + 3600_000);
    const localStr = toLocalDateTimeInputValue(target);
    expect(localStr).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const roundTrip = new Date(localStr).getTime();
    expect(Math.abs(roundTrip - target.getTime())).toBeLessThan(65_000);
  });
});
