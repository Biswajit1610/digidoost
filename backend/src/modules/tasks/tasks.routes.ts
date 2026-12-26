import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { safeTimezone } from '../../utils/timezone';
import { paramStr } from '../../utils/request';
import { createReminderRecord } from '../reminders/reminders.service';

const router = Router();
router.use(requireAuth);

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  status: z.enum(['TODO', 'IN_PROGRESS', 'UPCOMING', 'COMPLETED', 'CANCELLED']).default('TODO'),
  dueAt: z.string().datetime().nullable().optional(),
  tags: z.array(z.string().max(32)).max(10).optional(),
  createReminder: z.boolean().optional(),
  reminderLeadMinutes: z.number().int().min(0).max(1440).default(0),
});

const updateTaskSchema = createTaskSchema.partial();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const { status, priority, q } = req.query as Record<string, string | undefined>;
    const items = await prisma.task.findMany({
      where: {
        userId: req.user.id,
        ...(status ? { status: status as never } : {}),
        ...(priority ? { priority: priority as never } : {}),
        ...(q ? { title: { contains: q } } : {}),
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/',
  validateRequest({ body: createTaskSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const dueAt = req.body.dueAt ? new Date(req.body.dueAt) : null;
    const task = await prisma.task.create({
      data: {
        userId: req.user.id,
        title: req.body.title,
        description: req.body.description ?? null,
        priority: req.body.priority,
        status: req.body.status,
        dueAt,
        tags: req.body.tags ?? undefined,
      },
    });

    let reminder: unknown = null;
    if (dueAt && req.body.createReminder !== false && !Number.isNaN(dueAt.getTime())) {
      const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
      const leadMs = (req.body.reminderLeadMinutes ?? 0) * 60_000;
      const candidate = new Date(dueAt.getTime() - leadMs);
      const scheduledAt = candidate.getTime() > Date.now() ? candidate : dueAt;
      reminder = await createReminderRecord({
        userId: req.user.id,
        title: task.title,
        description: task.description,
        category: 'TASK',
        priority: task.priority,
        scheduledAt,
        timezone: safeTimezone(pref?.timezone),
      });
    }

    res.status(201).json({ success: true, data: { task, reminder } });
  })
);

router.patch(
  '/:id',
  validateRequest({ body: updateTaskSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.task.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Task not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const nextStatus = req.body.status ?? existing.status;
    const completedAt =
      nextStatus === 'COMPLETED' && existing.status !== 'COMPLETED'
        ? new Date()
        : nextStatus !== 'COMPLETED'
        ? null
        : existing.completedAt;

    const task = await prisma.task.update({
      where: { id: existing.id },
      data: {
        ...req.body,
        dueAt: req.body.dueAt === undefined ? existing.dueAt : req.body.dueAt ? new Date(req.body.dueAt) : null,
        completedAt,
      },
    });
    res.json({ success: true, data: { task } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.task.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Task not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.task.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
