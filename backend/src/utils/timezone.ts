import { DateTime } from 'luxon';

export function safeTimezone(tz?: string | null): string {
  if (!tz) return 'Asia/Kolkata';
  const dt = DateTime.now().setZone(tz);
  return dt.isValid ? tz : 'Asia/Kolkata';
}

export function getUserLocalDateString(timezone: string, referenceUtc = new Date()): string {
  const zone = safeTimezone(timezone);
  return DateTime.fromJSDate(referenceUtc, { zone: 'utc' }).setZone(zone).toFormat('yyyy-MM-dd');
}

export function getDayWindowUtc(timezone: string, dateIso?: string): { startUtc: Date; endUtc: Date } {
  const zone = safeTimezone(timezone);
  const localRef = dateIso
    ? DateTime.fromISO(dateIso, { zone })
    : DateTime.now().setZone(zone);
  const base = localRef.isValid ? localRef : DateTime.now().setZone(zone);
  return {
    startUtc: base.startOf('day').toUTC().toJSDate(),
    endUtc: base.endOf('day').toUTC().toJSDate(),
  };
}

export function getMonthWindowUtc(timezone: string, year?: number, month?: number) {
  const zone = safeTimezone(timezone);
  const now = DateTime.now().setZone(zone);
  const target = now.set({ year: year ?? now.year, month: month ?? now.month, day: 1 });
  return {
    startUtc: target.startOf('month').toUTC().toJSDate(),
    endUtc: target.endOf('month').toUTC().toJSDate(),
    label: target.toFormat('MMM yyyy'),
  };
}

export function isWithinQuietHours(params: {
  enabled: boolean;
  startHHMM: string;
  endHHMM: string;
  timezone: string;
  atUtc?: Date;
}): boolean {
  if (!params.enabled) return false;
  const zone = safeTimezone(params.timezone);
  const local = DateTime.fromJSDate(params.atUtc ?? new Date(), { zone: 'utc' }).setZone(zone);
  const [sh, sm] = params.startHHMM.split(':').map((n) => parseInt(n, 10) || 0);
  const [eh, em] = params.endHHMM.split(':').map((n) => parseInt(n, 10) || 0);
  const currentMins = local.hour * 60 + local.minute;
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;
  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins < endMins;
  }
  return currentMins >= startMins || currentMins < endMins;
}

export function computeNextRecurrence(params: {
  currentUtc: Date;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM_CRON';
  intervalValue: number;
  timezone: string;
}): Date {
  const zone = safeTimezone(params.timezone);
  let local = DateTime.fromJSDate(params.currentUtc, { zone: 'utc' }).setZone(zone);
  const nowLocal = DateTime.now().setZone(zone);

  const step = () => {
    switch (params.frequency) {
      case 'DAILY':
        return local.plus({ days: params.intervalValue });
      case 'WEEKLY':
        return local.plus({ weeks: params.intervalValue });
      case 'MONTHLY':
        return local.plus({ months: params.intervalValue });
      case 'YEARLY':
        return local.plus({ years: params.intervalValue });
      default:
        return local.plus({ days: 1 });
    }
  };

  do {
    local = step();
  } while (local <= nowLocal);

  return local.toUTC().toJSDate();
}
