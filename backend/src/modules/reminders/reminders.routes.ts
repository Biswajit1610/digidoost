import crypto from 'crypto';
import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { withIdempotency } from '../../middleware/idempotency';
import { validateRequest } from '../../middleware/validate';
import { cancelReminderJob } from '../../queues/reminderQueue';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { getDayWindowUtc, safeTimezone } from '../../utils/timezone';
import { paramStr } from '../../utils/request';
import { getUserMaxAlarmDates } from '../users/subscription.service';
import * as remService from './reminders.service';

const router = Router();
router.use(requireAuth);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  category: z.enum(['GENERAL', 'PAYMENT', 'TASK', 'FOOD', 'ROUTINE', 'EVENT', 'DEBT']).default('GENERAL'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  scheduledAt: z.string().datetime(),
  timezone: z.string().max(64).optional(),
  notifyChannels: z.array(z.enum(['IN_APP', 'WEB_PUSH', 'EMAIL', 'WHATSAPP', 'SMS'])).optional(),
  soundEnabled: z.boolean().default(true),
  isRecurring: z.boolean().default(false),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).optional(),
  intervalValue: z.number().int().min(1).max(365).default(1),
});

const createBatchSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  category: z.enum(['GENERAL', 'PAYMENT', 'TASK', 'FOOD', 'ROUTINE', 'EVENT', 'DEBT']).default('EVENT'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('HIGH'),
  timezone: z.string().max(64).optional(),
  notifyChannels: z.array(z.enum(['IN_APP', 'WEB_PUSH', 'EMAIL', 'WHATSAPP', 'SMS'])).optional(),
  soundEnabled: z.boolean().default(true),
  isRecurring: z.boolean().default(false),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).optional(),
  entries: z
    .array(
      z.object({
        scheduledAt: z.string().datetime(),
        label: z.string().trim().max(60).optional(),
      })
    )
    .min(1)
    .max(7),
});

const snoozeSchema = z.object({
  snoozeMinutes: z.number().int().min(1).max(10080).default(15),
});

const rescheduleSchema = z.object({
  scheduledAt: z.string().datetime(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const status = req.query.status as string | undefined;
    const category = req.query.category as string | undefined;
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const { startUtc: todayStart, endUtc: todayEnd } = getDayWindowUtc(tz);

    const [items, allCounts, completedTodayCount] = await Promise.all([
      prisma.reminder.findMany({
        where: {
          userId: req.user.id,
          ...(status ? { status: status as never } : {}),
          ...(category ? { category: category as never } : {}),
        },
        include: { recurringSchedule: true },
        orderBy: [{ scheduledAt: 'asc' }],
      }),
      prisma.reminder.groupBy({
        by: ['status'],
        where: { userId: req.user.id },
        _count: { _all: true },
      }),
      prisma.reminder.count({
        where: {
          userId: req.user.id,
          status: 'COMPLETED',
          completedAt: { gte: todayStart, lte: todayEnd },
        },
      }),
    ]);

    const countByStatus = new Map(allCounts.map((c) => [c.status, c._count._all]));
    const completedCount = countByStatus.get('COMPLETED') || 0;
    const pendingCount = countByStatus.get('PENDING') || 0;
    const snoozedCount = countByStatus.get('SNOOZED') || 0;
    const triggeredCount = countByStatus.get('TRIGGERED') || 0;
    const totalCount = allCounts.reduce((acc, c) => acc + c._count._all, 0);

    res.json({
      success: true,
      data: {
        items,
        stats: {
          completedCount,
          completedTodayCount,
          pendingCount,
          snoozedCount,
          triggeredCount,
          totalCount,
          todayLabel: DateTime.now().setZone(tz).toFormat('yyyy-MM-dd'),
        },
      },
    });
  })
);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.reminderLog.findMany({
      where: { userId: req.user.id },
      include: { reminder: { select: { title: true, category: true } } },
      orderBy: { executedAt: 'desc' },
      take: 80,
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/',
  withIdempotency('create-reminder'),
  validateRequest({ body: createSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const reminder = await remService.createReminderRecord({
      userId: req.user.id,
      title: req.body.title,
      description: req.body.description,
      category: req.body.category,
      priority: req.body.priority,
      scheduledAt: new Date(req.body.scheduledAt),
      timezone: req.body.timezone || pref?.timezone || 'Asia/Kolkata',
      notifyChannels: req.body.notifyChannels,
      soundEnabled: req.body.soundEnabled,
      isRecurring: req.body.isRecurring,
      frequency: req.body.frequency,
      intervalValue: req.body.intervalValue,
    });
    res.status(201).json({ success: true, data: { reminder } });
  })
);

router.post(
  '/batch',
  validateRequest({ body: createBatchSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const maxAllowed = await getUserMaxAlarmDates(req.user.id);
    if (req.body.entries.length > maxAllowed) {
      throw new ForbiddenError(
        `Your current subscription plan allows up to ${maxAllowed} alarm date slots per event. Please upgrade your plan to add ${req.body.entries.length} dates.`
      );
    }

    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = req.body.timezone || pref?.timezone || 'Asia/Kolkata';
    const groupId = crypto.randomUUID();
    const reminders = [];

    for (const entry of req.body.entries) {
      const remTitle = entry.label ? `${req.body.title} (${entry.label})` : req.body.title;
      const created = await remService.createReminderRecord({
        userId: req.user.id,
        title: remTitle,
        description: req.body.description,
        category: req.body.category,
        priority: req.body.priority,
        scheduledAt: new Date(entry.scheduledAt),
        timezone: tz,
        notifyChannels: req.body.notifyChannels,
        soundEnabled: req.body.soundEnabled,
        isRecurring: req.body.isRecurring,
        frequency: req.body.frequency,
        groupId,
        advanceLabel: entry.label || null,
      });
      reminders.push(created);
    }

    res.status(201).json({ success: true, data: { groupId, reminders, maxAllowed } });
  })
);

router.post(
  '/:id/complete',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const reminder = await remService.completeReminderRecord(req.user.id, paramStr(req));
    res.json({ success: true, data: { reminder } });
  })
);

router.post(
  '/:id/snooze',
  validateRequest({ body: snoozeSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const reminder = await remService.snoozeReminderRecord(req.user.id, paramStr(req), req.body.snoozeMinutes);
    res.json({ success: true, data: { reminder } });
  })
);

router.post(
  '/:id/reschedule',
  validateRequest({ body: rescheduleSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const reminder = await remService.rescheduleReminderRecord(
      req.user.id,
      paramStr(req),
      new Date(req.body.scheduledAt)
    );
    res.json({ success: true, data: { reminder } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const rem = await prisma.reminder.findUnique({ where: { id: paramStr(req) } });
    if (!rem) throw new NotFoundError('Reminder not found');
    if (rem.userId !== req.user.id) throw new ForbiddenError();

    await cancelReminderJob(rem.bullmqJobId);
    await prisma.reminder.delete({ where: { id: rem.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
