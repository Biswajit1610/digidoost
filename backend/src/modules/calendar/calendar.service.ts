import { DateTime } from 'luxon';
import { prisma } from '../../config/prisma';
import { formatDecimalFixed, toDecimal } from '../../utils/decimal';
import { getDayWindowUtc, getMonthWindowUtc, safeTimezone } from '../../utils/timezone';

export interface DayTimelineItem {
  id: string;
  kind: 'EVENT' | 'TASK' | 'REMINDER' | 'MEDICINE' | 'ROUTINE';
  title: string;
  subtitle?: string | null;
  timeHHMM: string;
  timeLabel: string;
  sortMinutes: number;
  status: string;
  location?: string | null;
  color?: string | null;
  priority?: string | null;
  targetValue?: string | null;
  sourceId: string;
}

function toLocalDayMinutes(dtUtc: Date, tz: string): { sortMinutes: number; timeHHMM: string; timeLabel: string } {
  const local = DateTime.fromJSDate(dtUtc, { zone: 'utc' }).setZone(tz);
  return {
    sortMinutes: local.hour * 60 + local.minute,
    timeHHMM: local.toFormat('HH:mm'),
    timeLabel: local.toFormat('hh:mm a'),
  };
}

function parseHHMM(hhmm: string): { sortMinutes: number; timeHHMM: string; timeLabel: string } {
  const [hRaw, mRaw] = hhmm.split(':').map((n) => parseInt(n, 10) || 0);
  const hour = Math.max(0, Math.min(23, hRaw));
  const minute = Math.max(0, Math.min(59, mRaw));
  const dt = DateTime.fromObject({ hour, minute });
  return {
    sortMinutes: hour * 60 + minute,
    timeHHMM: dt.toFormat('HH:mm'),
    timeLabel: dt.toFormat('hh:mm a'),
  };
}

export async function getDayPlan(userId: string, dateIso?: string) {
  const pref = await prisma.userPreference.findUnique({ where: { userId } });
  const tz = safeTimezone(pref?.timezone);
  const currency = pref?.currency || 'INR';
  const parsed = dateIso ? DateTime.fromISO(dateIso, { zone: tz }) : DateTime.now().setZone(tz);
  const targetDt = parsed.isValid ? parsed : DateTime.now().setZone(tz);
  const dateStr = targetDt.toFormat('yyyy-MM-dd');
  // Map Luxon weekday (1=Mon..7=Sun) to JS 0=Sun..6=Sat matching routine.targetDays
  const jsWeekday = targetDt.weekday % 7;
  const { startUtc, endUtc } = getDayWindowUtc(tz, dateStr);

  const [events, tasks, reminders, routines, notes, transactions] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: { userId, startsAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
      orderBy: { startsAt: 'asc' },
    }),
    prisma.task.findMany({
      where: { userId, dueAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
      orderBy: { dueAt: 'asc' },
    }),
    prisma.reminder.findMany({
      where: {
        userId,
        status: { not: 'CANCELLED' },
        OR: [
          { scheduledAt: { gte: startUtc, lte: endUtc } },
          { snoozedUntil: { gte: startUtc, lte: endUtc } },
        ],
      },
      orderBy: { scheduledAt: 'asc' },
    }),
    prisma.routine.findMany({
      where: { userId, isActive: true },
      include: { logs: { where: { logDate: dateStr } } },
      orderBy: { targetTime: 'asc' },
    }),
    prisma.note.findMany({
      where: {
        userId,
        isArchived: false,
        OR: [
          { forDate: dateStr },
          { forDate: null, createdAt: { gte: startUtc, lte: endUtc } },
        ],
      },
      include: {
        contact: { select: { id: true, name: true, phone: true, circleGroup: true } },
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
      orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
    }),
    prisma.transaction.findMany({
      where: { userId, status: 'COMPLETED', occurredAt: { gte: startUtc, lte: endUtc } },
      include: { category: true },
      orderBy: { occurredAt: 'desc' },
    }),
  ]);

  const activeDayRoutines = routines.filter((r) => {
    const days = Array.isArray(r.targetDays) ? (r.targetDays as number[]) : [0, 1, 2, 3, 4, 5, 6];
    return days.includes(jsWeekday);
  });

  const timeline: DayTimelineItem[] = [];

  for (const ev of events) {
    const tm = toLocalDayMinutes(ev.startsAt, tz);
    timeline.push({
      id: `event-${ev.id}`,
      sourceId: ev.id,
      kind: 'EVENT',
      title: ev.title,
      subtitle: ev.description,
      ...tm,
      status: ev.status,
      location: ev.location,
      color: ev.color,
    });
  }

  for (const tk of tasks) {
    if (!tk.dueAt) continue;
    const tm = toLocalDayMinutes(tk.dueAt, tz);
    timeline.push({
      id: `task-${tk.id}`,
      sourceId: tk.id,
      kind: 'TASK',
      title: tk.title,
      subtitle: tk.description,
      ...tm,
      status: tk.status,
      priority: tk.priority,
    });
  }

  for (const rem of reminders) {
    const effective = rem.snoozedUntil || rem.scheduledAt;
    const tm = toLocalDayMinutes(effective, tz);
    timeline.push({
      id: `reminder-${rem.id}`,
      sourceId: rem.id,
      kind: 'REMINDER',
      title: rem.title,
      subtitle: rem.description,
      ...tm,
      status: rem.status,
      priority: rem.priority,
    });
  }

  for (const rt of activeDayRoutines) {
    const slots =
      Array.isArray(rt.doseTimes) && rt.doseTimes.length > 0
        ? (rt.doseTimes as string[]).filter((t) => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t))
        : [rt.targetTime];
    const uniqueSlots = Array.from(new Set(slots.length > 0 ? slots : [rt.targetTime]));
    for (const slot of uniqueSlots) {
      const tm = parseHHMM(slot);
      const matchedLog = rt.logs.find((l) => l.doseTime === slot) || (uniqueSlots.length === 1 ? rt.logs[0] : undefined);
      const logStatus = matchedLog?.status || 'PENDING';
      timeline.push({
        id: `routine-${rt.id}-${slot}`,
        sourceId: rt.id,
        kind: rt.type === 'MEDICINE' ? 'MEDICINE' : 'ROUTINE',
        title: uniqueSlots.length > 1 ? `${rt.title} (${slot})` : rt.title,
        subtitle: rt.targetValue,
        ...tm,
        status: logStatus,
        targetValue: rt.targetValue,
      });
    }
  }

  timeline.sort((a, b) => a.sortMinutes - b.sortMinutes);

  let dayIncome = toDecimal(0);
  let dayExpense = toDecimal(0);
  for (const tx of transactions) {
    if (tx.direction === 'INCOME') dayIncome = dayIncome.plus(toDecimal(tx.amount));
    else dayExpense = dayExpense.plus(toDecimal(tx.amount));
  }

  const medicines = activeDayRoutines.filter((r) => r.type === 'MEDICINE');
  const otherRoutines = activeDayRoutines.filter((r) => r.type !== 'MEDICINE');

  return {
    date: dateStr,
    timezone: tz,
    currency,
    timeline,
    events,
    tasks,
    reminders,
    medicines,
    routines: otherRoutines,
    notes,
    finance: {
      income: formatDecimalFixed(dayIncome, 2),
      expense: formatDecimalFixed(dayExpense, 2),
      net: formatDecimalFixed(dayIncome.minus(dayExpense), 2),
      transactions: transactions.map((t) => ({ ...t, amountDisplay: formatDecimalFixed(t.amount, 2) })),
    },
  };
}

export async function getMonthOverview(userId: string, year?: number, month?: number) {
  const pref = await prisma.userPreference.findUnique({ where: { userId } });
  const tz = safeTimezone(pref?.timezone);
  const currency = pref?.currency || 'INR';
  const nowLocal = DateTime.now().setZone(tz);
  const targetYear = year ?? nowLocal.year;
  const targetMonth = month ?? nowLocal.month;
  const firstDay = nowLocal.set({ year: targetYear, month: targetMonth, day: 1 });
  const { startUtc, endUtc, label } = getMonthWindowUtc(tz, targetYear, targetMonth);

  const monthDates: string[] = [];
  const daysInMonth = firstDay.daysInMonth || 30;
  for (let d = 1; d <= daysInMonth; d++) {
    monthDates.push(firstDay.set({ day: d }).toFormat('yyyy-MM-dd'));
  }

  const [events, tasks, reminders, notes, transactions] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: { userId, startsAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
      select: { startsAt: true },
    }),
    prisma.task.findMany({
      where: { userId, dueAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
      select: { dueAt: true },
    }),
    prisma.reminder.findMany({
      where: { userId, scheduledAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
      select: { scheduledAt: true },
    }),
    prisma.note.findMany({
      where: {
        userId,
        isArchived: false,
        OR: [
          { forDate: { in: monthDates } },
          { forDate: null, createdAt: { gte: startUtc, lte: endUtc } },
        ],
      },
      select: { forDate: true, createdAt: true, category: true, contactId: true },
    }),
    prisma.transaction.findMany({
      where: { userId, status: 'COMPLETED', occurredAt: { gte: startUtc, lte: endUtc } },
      select: { occurredAt: true, direction: true, amount: true },
    }),
  ]);

  const map: Record<
    string,
    {
      date: string;
      eventsCount: number;
      tasksCount: number;
      remindersCount: number;
      notesCount: number;
      diaryCount: number;
      transactionsCount: number;
      expenseTotal: number;
      incomeTotal: number;
      totalItems: number;
    }
  > = {};

  for (const ds of monthDates) {
    map[ds] = {
      date: ds,
      eventsCount: 0,
      tasksCount: 0,
      remindersCount: 0,
      notesCount: 0,
      diaryCount: 0,
      transactionsCount: 0,
      expenseTotal: 0,
      incomeTotal: 0,
      totalItems: 0,
    };
  }

  const keyFor = (utc: Date) => DateTime.fromJSDate(utc, { zone: 'utc' }).setZone(tz).toFormat('yyyy-MM-dd');

  for (const ev of events) {
    const k = keyFor(ev.startsAt);
    if (map[k]) {
      map[k].eventsCount++;
      map[k].totalItems++;
    }
  }
  for (const tk of tasks) {
    if (!tk.dueAt) continue;
    const k = keyFor(tk.dueAt);
    if (map[k]) {
      map[k].tasksCount++;
      map[k].totalItems++;
    }
  }
  for (const rem of reminders) {
    const k = keyFor(rem.scheduledAt);
    if (map[k]) {
      map[k].remindersCount++;
      map[k].totalItems++;
    }
  }
  for (const nt of notes) {
    const k = nt.forDate || keyFor(nt.createdAt);
    if (map[k]) {
      map[k].notesCount++;
      if (nt.contactId || nt.category === 'Diary') map[k].diaryCount++;
      map[k].totalItems++;
    }
  }
  for (const tx of transactions) {
    const k = keyFor(tx.occurredAt);
    if (map[k]) {
      map[k].transactionsCount++;
      map[k].totalItems++;
      const amt = Number(toDecimal(tx.amount).toFixed(2));
      if (tx.direction === 'EXPENSE') map[k].expenseTotal = Number((map[k].expenseTotal + amt).toFixed(2));
      else map[k].incomeTotal = Number((map[k].incomeTotal + amt).toFixed(2));
    }
  }

  return {
    year: targetYear,
    month: targetMonth,
    monthLabel: label,
    timezone: tz,
    currency,
    days: map,
  };
}
