import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { toPrismaDecimal } from '../../utils/decimal';
import { UnauthorizedError } from '../../utils/errors';
import { getUserLocalDateString, safeTimezone } from '../../utils/timezone';

const router = Router();
router.use(requireAuth);

const dailyLogSchema = z.object({
  logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  stepsCount: z.number().int().min(0).max(200_000).default(0),
  waterGlasses: z.number().int().min(0).max(50).default(0),
  workoutMinutes: z.number().int().min(0).max(600).default(0),
  workoutType: z.string().max(80).nullable().optional(),
  sleepHours: z.number().min(0).max(24).default(7),
  workHours: z.number().min(0).max(24).default(8),
  stressLevel: z.number().int().min(1).max(5).default(2),
  notes: z.string().max(500).nullable().optional(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const todayStr = getUserLocalDateString(tz);
    const cutoff = DateTime.now().setZone(tz).minus({ days: 14 }).toFormat('yyyy-MM-dd');

    const [logs, prescriptions] = await Promise.all([
      prisma.wellnessDailyLog.findMany({
        where: { userId: req.user.id, logDate: { gte: cutoff } },
        orderBy: { logDate: 'asc' },
      }),
      prisma.routine.findMany({
        where: { userId: req.user.id, type: 'MEDICINE', isActive: true },
        include: { logs: { where: { logDate: todayStr } } },
        orderBy: { targetTime: 'asc' },
      }),
    ]);

    const todayLog = logs.find((l) => l.logDate === todayStr) || null;
    const count = logs.length || 1;
    const avgSteps = Math.round(logs.reduce((s, l) => s + l.stepsCount, 0) / count);
    const avgSleep = Number((logs.reduce((s, l) => s + Number(l.sleepHours), 0) / count).toFixed(1));
    const avgWork = Number((logs.reduce((s, l) => s + Number(l.workHours), 0) / count).toFixed(1));
    const avgStress = Number((logs.reduce((s, l) => s + l.stressLevel, 0) / count).toFixed(1));

    const highWorkDays = logs.filter((l) => Number(l.workHours) >= 9);
    const normalWorkDays = logs.filter((l) => Number(l.workHours) < 9);
    const highWorkAvgSleep =
      highWorkDays.length > 0
        ? Number((highWorkDays.reduce((s, l) => s + Number(l.sleepHours), 0) / highWorkDays.length).toFixed(1))
        : null;
    const normalWorkAvgSleep =
      normalWorkDays.length > 0
        ? Number((normalWorkDays.reduce((s, l) => s + Number(l.sleepHours), 0) / normalWorkDays.length).toFixed(1))
        : null;

    let correlationInsight = 'Log your sleep, work hours, and stress for a few days to reveal balance trends.';
    if (highWorkAvgSleep !== null && normalWorkAvgSleep !== null) {
      const diff = Number((normalWorkAvgSleep - highWorkAvgSleep).toFixed(1));
      correlationInsight =
        diff > 0.3
          ? `Long workdays (9h+) reduce your sleep by ~${diff} hrs on average (${highWorkAvgSleep}h vs ${normalWorkAvgSleep}h).`
          : `Your sleep remains steady around ${avgSleep}h even on busy workdays.`;
    } else if (logs.length > 0 && avgStress >= 4) {
      correlationInsight = `Your average stress is elevated (${avgStress}/5). Adding a 20m walk or earlier wind-down can help.`;
    }

    res.json({
      success: true,
      data: {
        todayDate: todayStr,
        timezone: tz,
        todayLog: todayLog
          ? { ...todayLog, sleepHours: Number(todayLog.sleepHours), workHours: Number(todayLog.workHours) }
          : null,
        summary: {
          daysLogged: logs.length,
          avgSteps,
          avgSleep,
          avgWork,
          avgStress,
          correlationInsight,
        },
        history: logs.map((l) => ({
          ...l,
          sleepHours: Number(l.sleepHours),
          workHours: Number(l.workHours),
        })),
        prescriptions,
      },
    });
  })
);

router.put(
  '/daily',
  validateRequest({ body: dailyLogSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const logDate = req.body.logDate || getUserLocalDateString(tz);

    const saved = await prisma.wellnessDailyLog.upsert({
      where: { userId_logDate: { userId: req.user.id, logDate } },
      update: {
        stepsCount: req.body.stepsCount,
        waterGlasses: req.body.waterGlasses,
        workoutMinutes: req.body.workoutMinutes,
        workoutType: req.body.workoutType ?? null,
        sleepHours: toPrismaDecimal(req.body.sleepHours),
        workHours: toPrismaDecimal(req.body.workHours),
        stressLevel: req.body.stressLevel,
        notes: req.body.notes ?? null,
      },
      create: {
        userId: req.user.id,
        logDate,
        stepsCount: req.body.stepsCount,
        waterGlasses: req.body.waterGlasses,
        workoutMinutes: req.body.workoutMinutes,
        workoutType: req.body.workoutType ?? null,
        sleepHours: toPrismaDecimal(req.body.sleepHours),
        workHours: toPrismaDecimal(req.body.workHours),
        stressLevel: req.body.stressLevel,
        notes: req.body.notes ?? null,
      },
    });

    res.json({
      success: true,
      data: {
        log: {
          ...saved,
          sleepHours: Number(saved.sleepHours),
          workHours: Number(saved.workHours),
        },
      },
    });
  })
);

export default router;
