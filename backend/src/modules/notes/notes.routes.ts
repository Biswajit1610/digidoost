import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { enforceWritableSubscription } from '../../middleware/subscriptionGuard';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { toPrismaDecimal } from '../../utils/decimal';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { getDayWindowUtc, safeTimezone } from '../../utils/timezone';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';
import { createDebtRecord } from '../debts/debts.service';
import { createReminderRecord } from '../reminders/reminders.service';

const router = Router();
router.use(requireAuth);
router.use(enforceWritableSubscription);

const createNoteSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().min(1).max(50000),
  category: z.string().trim().max(64).default('General'),
  forDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  contactId: z.string().uuid().nullable().optional(),
  attachmentId: z.string().uuid().nullable().optional(),
  tags: z.array(z.string().max(64)).max(15).optional(),
  isPinned: z.boolean().default(false),
  color: z.string().max(24).nullable().optional(),
  reminderAt: z.string().datetime().nullable().optional(),
  reminderCategory: z.enum(['GENERAL', 'PAYMENT', 'TASK', 'FOOD', 'ROUTINE', 'EVENT', 'DEBT']).optional(),
  reminderPriority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  isRecurring: z.boolean().optional(),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).optional(),
  notifyChannels: z.array(z.enum(['IN_APP', 'WEB_PUSH', 'EMAIL', 'WHATSAPP', 'SMS'])).optional(),
  linkedFinance: z
    .object({
      direction: z.enum(['INCOME', 'EXPENSE']),
      amount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
      paymentMode: z.enum(['CASH', 'BANK', 'CARD', 'UPI', 'WALLET', 'OTHER']).default('CASH'),
    })
    .optional(),
  linkedDebt: z
    .object({
      direction: z.enum(['LENT', 'BORROWED']),
      amount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
      contactName: z.string().trim().min(1).max(120),
      contactPhone: z.string().max(32).optional(),
    })
    .optional(),
});

const createMemorySchema = z.object({
  category: z
    .enum(['PREFERENCE', 'FACT', 'GOAL', 'ROUTINE', 'RELATIONSHIP', 'FINANCE_RULE', 'GENERAL'])
    .default('GENERAL'),
  key: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(4000),
  importance: z.number().int().min(1).max(5).default(3),
  isPinned: z.boolean().default(false),
});

router.get(
  '/notes',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const { q, category, archived = 'false', date, contactId, page, limit } = req.query as Record<string, string>;
    let dateFilter: Record<string, unknown> = {};
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
      const { startUtc, endUtc } = getDayWindowUtc(safeTimezone(pref?.timezone), date);
      dateFilter = {
        OR: [
          { forDate: date },
          { forDate: null, createdAt: { gte: startUtc, lte: endUtc } },
        ],
      };
    }

    const where = {
      userId: req.user.id,
      isArchived: archived === 'true',
      ...(category ? { category } : {}),
      ...(contactId ? { contactId } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { content: { contains: q } },
              { contact: { name: { contains: q } } },
            ],
          }
        : {}),
      ...dateFilter,
    };

    const parsedPage = Math.max(1, parseInt(page || '1', 10) || 1);
    const take = Math.min(500, Math.max(1, parseInt(limit || '200', 10) || 200));
    const skip = page ? (parsedPage - 1) * take : 0;

    const [items, total] = await Promise.all([
      prisma.note.findMany({
        where,
        include: {
          contact: { select: { id: true, name: true, phone: true, whatsappNumber: true, circleGroup: true } },
          attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
        },
        orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
        skip,
        take,
      }),
      prisma.note.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        items: items.map((n) => ({
          ...n,
          attachment: n.attachment ? { ...n.attachment, url: `/api/v1/attachments/${n.attachment.id}/file` } : null,
        })),
        pagination: {
          page: parsedPage,
          limit: take,
          total,
          totalPages: Math.max(1, Math.ceil(total / take)),
        },
      },
    });
  })
);

router.post(
  '/notes',
  validateRequest({ body: createNoteSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const {
      reminderAt,
      reminderCategory,
      reminderPriority,
      isRecurring,
      frequency,
      notifyChannels,
      linkedFinance,
      linkedDebt,
      ...noteFields
    } = req.body;

    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);

    let reminder: { id: string; scheduledAt: Date } | null = null;
    if (reminderAt) {
      const dt = new Date(reminderAt);
      if (!Number.isNaN(dt.getTime())) {
        reminder = await createReminderRecord({
          userId: req.user.id,
          title: noteFields.title,
          description: noteFields.content.slice(0, 300),
          category: reminderCategory || 'GENERAL',
          priority: reminderPriority || 'MEDIUM',
          scheduledAt: dt,
          timezone: tz,
          isRecurring: Boolean(isRecurring),
          frequency: isRecurring ? frequency || 'DAILY' : undefined,
          notifyChannels: notifyChannels || ['IN_APP', 'WEB_PUSH'],
        });
      }
    }

    let transaction: unknown = null;
    if (linkedFinance || linkedDebt) {
      const ent = await getEffectiveEntitlements(req.user.id);
      if (ent.features.finance === false) {
        throw new ForbiddenError('Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.');
      }
    }
    if (linkedFinance) {
      let occurredAt = new Date();
      if (noteFields.forDate) {
        const nowInTz = DateTime.now().setZone(tz);
        const targetDay = DateTime.fromISO(noteFields.forDate, { zone: tz }).set({
          hour: nowInTz.hour,
          minute: nowInTz.minute,
          second: nowInTz.second,
        });
        if (targetDay.isValid) {
          occurredAt = targetDay.toUTC().toJSDate();
        }
      }
      transaction = await prisma.transaction.create({
        data: {
          userId: req.user.id,
          direction: linkedFinance.direction,
          amount: toPrismaDecimal(linkedFinance.amount),
          currency: pref?.currency || 'INR',
          title: noteFields.title,
          description: noteFields.content.slice(0, 400),
          paymentMode: linkedFinance.paymentMode || 'CASH',
          occurredAt,
          timezone: tz,
        },
      });
    }

    let debt: unknown = null;
    if (linkedDebt) {
      debt = await createDebtRecord({
        userId: req.user.id,
        contactName: linkedDebt.contactName,
        contactPhone: linkedDebt.contactPhone,
        direction: linkedDebt.direction,
        principalAmount: linkedDebt.amount,
        title: noteFields.title,
        description: noteFields.content.slice(0, 400),
        dueDate: reminderAt ? new Date(reminderAt) : null,
      });
    }

    let validContactId: string | null = null;
    if (noteFields.contactId) {
      const c = await prisma.contact.findFirst({ where: { id: noteFields.contactId, userId: req.user.id } });
      if (!c) throw new NotFoundError('Linked contact not found');
      validContactId = c.id;
    }
    let validAttachmentId: string | null = null;
    if (noteFields.attachmentId) {
      const att = await prisma.attachment.findFirst({ where: { id: noteFields.attachmentId, userId: req.user.id } });
      if (!att) throw new NotFoundError('Audio attachment not found');
      validAttachmentId = att.id;
    }

    const extraTags: string[] = Array.isArray(noteFields.tags) ? [...noteFields.tags] : [];
    if (reminder) extraTags.push(`alarm:${reminder.scheduledAt.toISOString()}`);
    if (transaction) extraTags.push(`finance:${linkedFinance!.direction}`);
    if (debt) extraTags.push(`debt:${linkedDebt!.direction}`);

    const note = await prisma.note.create({
      data: {
        userId: req.user.id,
        ...noteFields,
        contactId: validContactId,
        attachmentId: validAttachmentId,
        tags: extraTags.length > 0 ? extraTags : undefined,
      },
      include: {
        contact: { select: { id: true, name: true, phone: true, whatsappNumber: true, circleGroup: true } },
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
    });

    res.status(201).json({
      success: true,
      data: {
        note: {
          ...note,
          attachment: note.attachment ? { ...note.attachment, url: `/api/v1/attachments/${note.attachment.id}/file` } : null,
        },
        reminder,
        transaction,
        debt,
      },
    });
  })
);

router.patch(
  '/notes/:id',
  validateRequest({
    body: createNoteSchema
      .pick({ title: true, content: true, category: true, forDate: true, contactId: true, attachmentId: true, isPinned: true, color: true })
      .partial()
      .extend({ isArchived: z.boolean().optional() }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.note.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Note not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const note = await prisma.note.update({
      where: { id: existing.id },
      data: req.body,
      include: {
        contact: { select: { id: true, name: true, phone: true, whatsappNumber: true, circleGroup: true } },
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
    });
    res.json({ success: true, data: { note } });
  })
);

router.post(
  '/notes/:id/attach-alarm',
  validateRequest({
    body: z.object({
      scheduledAt: z.string().datetime(),
      isRecurring: z.boolean().default(false),
      frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']).optional(),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('HIGH'),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.note.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Note not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const dt = new Date(req.body.scheduledAt);
    const reminder = await createReminderRecord({
      userId: req.user.id,
      title: existing.title,
      description: existing.content.slice(0, 300),
      category: 'GENERAL',
      priority: req.body.priority,
      scheduledAt: dt,
      timezone: safeTimezone(pref?.timezone),
      isRecurring: req.body.isRecurring,
      frequency: req.body.isRecurring ? req.body.frequency || 'DAILY' : undefined,
      notifyChannels: ['IN_APP', 'WEB_PUSH'],
    });

    const curTags = Array.isArray(existing.tags) ? (existing.tags as string[]) : [];
    const nextTags = [...curTags.filter((t) => !t.startsWith('alarm:')), `alarm:${dt.toISOString()}`];
    const updatedNote = await prisma.note.update({
      where: { id: existing.id },
      data: { tags: nextTags },
    });

    res.status(201).json({ success: true, data: { note: updatedNote, reminder } });
  })
);

router.delete(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.note.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Note not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.note.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.get(
  '/memories',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const { q, category, activeOnly = 'true' } = req.query as Record<string, string>;
    const items = await prisma.memory.findMany({
      where: {
        userId: req.user.id,
        ...(activeOnly === 'true' ? { isActive: true } : {}),
        ...(category ? { category: category as never } : {}),
        ...(q ? { OR: [{ key: { contains: q } }, { content: { contains: q } }] } : {}),
      },
      include: { sources: true },
      orderBy: [{ isPinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/memories',
  validateRequest({ body: createMemorySchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const memory = await prisma.memory.create({
      data: {
        userId: req.user.id,
        ...req.body,
        sources: {
          create: {
            userId: req.user.id,
            sourceType: 'USER_MANUAL',
            excerpt: req.body.content.slice(0, 200),
          },
        },
      },
      include: { sources: true },
    });
    res.status(201).json({ success: true, data: { memory } });
  })
);

router.patch(
  '/memories/:id',
  validateRequest({ body: createMemorySchema.partial().extend({ isActive: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.memory.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Memory record not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const memory = await prisma.memory.update({ where: { id: existing.id }, data: req.body });
    res.json({ success: true, data: { memory } });
  })
);

router.delete(
  '/memories/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.memory.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Memory record not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.memory.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
