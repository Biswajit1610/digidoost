import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { getUserLocalDateString, safeTimezone } from '../../utils/timezone';
import { paramStr } from '../../utils/request';
import { createReminderRecord } from '../reminders/reminders.service';

function extractDoseTimes(routine: { targetTime: string; doseTimes?: unknown }): string[] {
  if (Array.isArray(routine.doseTimes) && routine.doseTimes.length > 0) {
    const clean = routine.doseTimes
      .filter((t): t is string => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t))
      .sort();
    if (clean.length > 0) return Array.from(new Set(clean));
  }
  return [routine.targetTime];
}

async function syncRoutineDailyAlarm(
  userId: string,
  routine: { id?: string; title: string; type: string; targetTime: string; doseTimes?: unknown; targetValue?: string | null },
  timezone: string
) {
  const slots = extractDoseTimes(routine);
  const isFood = ['BREAKFAST', 'LUNCH', 'DINNER', 'WATER'].includes(routine.type);
  const isMedicine = routine.type === 'MEDICINE';
  const nowLocal = DateTime.now().setZone(timezone);
  const createdReminders = [];

  for (const slot of slots) {
    const [hh, mm] = slot.split(':').map((n) => parseInt(n, 10) || 0);
    let targetLocal = nowLocal.set({ hour: hh, minute: mm, second: 0, millisecond: 0 });
    if (targetLocal <= nowLocal) targetLocal = targetLocal.plus({ days: 1 });
    const title = isMedicine
      ? `${routine.title} (${slot})${routine.targetValue ? ` • ${routine.targetValue}` : ''}`
      : `${routine.title} (${slot})`;

    const created = await createReminderRecord({
      userId,
      title,
      description: isMedicine ? `Medicine dose (${slot}) - ${routine.targetValue || ''}` : null,
      category: isFood ? 'FOOD' : 'ROUTINE',
      priority: isMedicine ? 'HIGH' : 'MEDIUM',
      scheduledAt: targetLocal.toUTC().toJSDate(),
      timezone,
      isRecurring: true,
      frequency: 'DAILY',
      advanceLabel: isMedicine ? `Dose ${slot}` : slot,
      metadata: routine.id ? { routineId: routine.id, doseTime: slot } : undefined,
    });
    createdReminders.push(created);
  }
  return createdReminders[0] || null;
}

const router = Router();
router.use(requireAuth);

const routineSchema = z.object({
  title: z.string().trim().min(1).max(160),
  type: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'WATER', 'SLEEP', 'WAKE', 'MEDICINE', 'CUSTOM']).default('CUSTOM'),
  targetTime: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
  doseTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1).max(6).optional(),
  targetDays: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4, 5, 6]),
  targetValue: z.string().max(64).nullable().optional(),
  reminderEnabled: z.boolean().default(true),
});

const logRoutineSchema = z.object({
  logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  doseTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  status: z.enum(['COMPLETED', 'SKIPPED', 'PARTIAL']).default('COMPLETED'),
  actualValue: z.string().max(64).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const { date, type } = req.query as { date?: string; type?: string };
    const targetDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getUserLocalDateString(tz);

    const rawItems = await prisma.routine.findMany({
      where: {
        userId: req.user.id,
        isActive: true,
        ...(type && type !== 'ALL' ? { type: type as never } : {}),
      },
      include: {
        logs: {
          where: { logDate: targetDate },
        },
      },
      orderBy: { targetTime: 'asc' },
    });

    const items = rawItems.map((r) => {
      const doseTimes = extractDoseTimes(r);
      const doseLogs: Record<string, (typeof r.logs)[number]> = {};
      for (const slot of doseTimes) {
        const matched = r.logs.find((l) => l.doseTime === slot) || (doseTimes.length === 1 ? r.logs[0] : undefined);
        if (matched) doseLogs[slot] = matched;
      }
      return {
        ...r,
        doseTimes,
        doseLogs,
      };
    });

    res.json({ success: true, data: { today: targetDate, timezone: tz, items } });
  })
);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const { type, days = '14' } = req.query as { type?: string; days?: string };
    const numDays = Math.min(60, Math.max(1, parseInt(days || '14', 10)));
    const cutoff = DateTime.now().setZone(tz).minus({ days: numDays }).toFormat('yyyy-MM-dd');

    const logs = await prisma.routineLog.findMany({
      where: {
        userId: req.user.id,
        logDate: { gte: cutoff },
        ...(type && type !== 'ALL' ? { routine: { type: type as never } } : {}),
      },
      include: {
        routine: {
          select: { id: true, title: true, type: true, targetTime: true, targetValue: true },
        },
      },
      orderBy: [{ logDate: 'desc' }, { createdAt: 'desc' }],
    });

    res.json({ success: true, data: { timezone: tz, items: logs } });
  })
);

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const { type } = req.query as { type?: string };
    const nowLocal = DateTime.now().setZone(tz);
    const days: string[] = [];
    for (let i = 6; i >= 0; i--) {
      days.push(nowLocal.minus({ days: i }).toFormat('yyyy-MM-dd'));
    }

    const [routines, logs] = await Promise.all([
      prisma.routine.findMany({
        where: {
          userId: req.user.id,
          isActive: true,
          ...(type && type !== 'ALL' ? { type: type as never } : {}),
        },
      }),
      prisma.routineLog.findMany({
        where: {
          userId: req.user.id,
          logDate: { in: days },
          ...(type && type !== 'ALL' ? { routine: { type: type as never } } : {}),
        },
      }),
    ]);

    const totalActive = routines.length;
    const dailyBreakdown = days.map((d) => {
      const doneCount = logs.filter((l) => l.logDate === d && l.status === 'COMPLETED').length;
      const pct = totalActive > 0 ? Math.round((doneCount / totalActive) * 100) : 0;
      return { date: d, completed: doneCount, total: totalActive, rate: pct };
    });

    const todayItem = dailyBreakdown[dailyBreakdown.length - 1];
    const weeklyAvg =
      dailyBreakdown.length > 0
        ? Math.round(dailyBreakdown.reduce((s, d) => s + d.rate, 0) / dailyBreakdown.length)
        : 0;

    res.json({
      success: true,
      data: {
        timezone: tz,
        totalRoutines: totalActive,
        todayCompletionRate: todayItem?.rate ?? 0,
        weeklyCompletionRate: weeklyAvg,
        dailyBreakdown,
      },
    });
  })
);

router.post(
  '/',
  validateRequest({ body: routineSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const doseTimes = extractDoseTimes({
      targetTime: req.body.targetTime,
      doseTimes: req.body.doseTimes,
    });
    const primaryTime = doseTimes[0] || req.body.targetTime;

    const routine = await prisma.routine.create({
      data: {
        userId: req.user.id,
        title: req.body.title,
        type: req.body.type,
        targetTime: primaryTime,
        doseTimes,
        targetDays: req.body.targetDays,
        targetValue: req.body.targetValue ?? null,
        reminderEnabled: req.body.reminderEnabled,
      },
    });
    let reminder: unknown = null;
    if (req.body.reminderEnabled !== false) {
      const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
      reminder = await syncRoutineDailyAlarm(req.user.id, routine, safeTimezone(pref?.timezone));
    }
    res.status(201).json({ success: true, data: { routine: { ...routine, doseTimes, doseLogs: {} }, reminder } });
  })
);

router.post(
  '/:id/sync-alarm',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const routine = await prisma.routine.findUnique({ where: { id: paramStr(req) } });
    if (!routine) throw new NotFoundError('Routine not found');
    if (routine.userId !== req.user.id) throw new ForbiddenError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const reminder = await syncRoutineDailyAlarm(req.user.id, routine, safeTimezone(pref?.timezone));
    await prisma.routine.update({ where: { id: routine.id }, data: { reminderEnabled: true } });
    res.status(201).json({ success: true, data: { reminder } });
  })
);

router.post(
  '/:id/log',
  validateRequest({ body: logRoutineSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const routine = await prisma.routine.findUnique({ where: { id: paramStr(req) } });
    if (!routine) throw new NotFoundError('Routine not found');
    if (routine.userId !== req.user.id) throw new ForbiddenError();

    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const logDate = req.body.logDate || getUserLocalDateString(safeTimezone(pref?.timezone));
    const doseTime = req.body.doseTime || '';

    const log = await prisma.routineLog.upsert({
      where: { routineId_logDate_doseTime: { routineId: routine.id, logDate, doseTime } },
      update: {
        status: req.body.status,
        actualValue: req.body.actualValue ?? null,
        notes: req.body.notes ?? null,
        completedAt: req.body.status === 'COMPLETED' ? new Date() : null,
      },
      create: {
        routineId: routine.id,
        userId: req.user.id,
        logDate,
        doseTime,
        status: req.body.status,
        actualValue: req.body.actualValue ?? null,
        notes: req.body.notes ?? null,
        completedAt: req.body.status === 'COMPLETED' ? new Date() : null,
      },
    });
    res.json({ success: true, data: { log } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const routine = await prisma.routine.findUnique({ where: { id: paramStr(req) } });
    if (!routine) throw new NotFoundError('Routine not found');
    if (routine.userId !== req.user.id) throw new ForbiddenError();

    await prisma.routine.delete({ where: { id: routine.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
