import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { getDayWindowUtc, safeTimezone } from '../../utils/timezone';
import { paramStr } from '../../utils/request';
import { createReminderRecord } from '../reminders/reminders.service';
import { getDayPlan, getMonthOverview } from './calendar.service';

const router = Router();
router.use(requireAuth);

const eventSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  location: z.string().max(255).nullable().optional(),
  eventType: z.enum(['MEETING', 'APPOINTMENT', 'PERSONAL', 'DEADLINE', 'ROUTINE', 'OTHER']).default('PERSONAL'),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  allDay: z.boolean().default(false),
  timezone: z.string().max(64).optional(),
  color: z.string().max(24).default('#4F46E5'),
  createReminder: z.boolean().default(true),
  reminderMinutesBefore: z.number().int().min(0).max(1440).default(15),
});

router.get(
  '/events',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const { from, to } = req.query as Record<string, string | undefined>;
    const items = await prisma.calendarEvent.findMany({
      where: {
        userId: req.user.id,
        ...(from || to
          ? {
              startsAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      orderBy: { startsAt: 'asc' },
    });
    res.json({ success: true, data: { items } });
  })
);

router.get(
  '/month',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const y = req.query.year ? parseInt(String(req.query.year), 10) : undefined;
    const m = req.query.month ? parseInt(String(req.query.month), 10) : undefined;
    const data = await getMonthOverview(req.user.id, Number.isNaN(y) ? undefined : y, Number.isNaN(m) ? undefined : m);
    res.json({ success: true, data });
  })
);

router.get(
  '/day-plan',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const plan = await getDayPlan(req.user.id, date);
    res.json({ success: true, data: plan });
  })
);

router.get(
  '/agenda',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const { date } = req.query as { date?: string };
    const { startUtc, endUtc } = getDayWindowUtc(tz, date);

    const [events, tasks, reminders] = await Promise.all([
      prisma.calendarEvent.findMany({
        where: { userId: req.user.id, startsAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
        orderBy: { startsAt: 'asc' },
      }),
      prisma.task.findMany({
        where: { userId: req.user.id, dueAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
        orderBy: { dueAt: 'asc' },
      }),
      prisma.reminder.findMany({
        where: { userId: req.user.id, scheduledAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
        orderBy: { scheduledAt: 'asc' },
      }),
    ]);

    res.json({ success: true, data: { timezone: tz, events, tasks, reminders } });
  })
);

router.post(
  '/events',
  validateRequest({ body: eventSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(req.body.timezone || pref?.timezone);
    const startsAt = new Date(req.body.startsAt);
    const event = await prisma.calendarEvent.create({
      data: {
        userId: req.user.id,
        title: req.body.title,
        description: req.body.description ?? null,
        location: req.body.location ?? null,
        eventType: req.body.eventType,
        startsAt,
        endsAt: new Date(req.body.endsAt),
        allDay: req.body.allDay,
        timezone: tz,
        color: req.body.color,
      },
    });

    let reminder: unknown = null;
    if (req.body.createReminder !== false && !Number.isNaN(startsAt.getTime())) {
      const leadMs = (req.body.reminderMinutesBefore ?? 15) * 60_000;
      const candidate = new Date(startsAt.getTime() - leadMs);
      const scheduledAt = candidate.getTime() > Date.now() ? candidate : startsAt;
      reminder = await createReminderRecord({
        userId: req.user.id,
        title: `${event.title}${event.location ? ` (${event.location})` : ''}`,
        description: event.description,
        category: 'EVENT',
        priority: 'HIGH',
        scheduledAt,
        timezone: tz,
      });
    }

    res.status(201).json({ success: true, data: { event, reminder } });
  })
);

router.patch(
  '/events/:id',
  validateRequest({ body: eventSchema.partial().extend({ status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']).optional() }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.calendarEvent.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Calendar event not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const event = await prisma.calendarEvent.update({
      where: { id: existing.id },
      data: {
        ...req.body,
        startsAt: req.body.startsAt ? new Date(req.body.startsAt) : existing.startsAt,
        endsAt: req.body.endsAt ? new Date(req.body.endsAt) : existing.endsAt,
      },
    });
    res.json({ success: true, data: { event } });
  })
);

router.delete(
  '/events/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.calendarEvent.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Calendar event not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.calendarEvent.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
