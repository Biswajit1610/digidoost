import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { requireFeature } from '../../middleware/subscriptionGuard';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { safeTimezone } from '../../utils/timezone';
import { createReminderRecord } from '../reminders/reminders.service';
import * as debtsService from './debts.service';

const router = Router();
router.use(requireAuth);

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.preprocess(emptyToNull, z.string().trim().max(32).nullable().optional()),
  whatsappNumber: z.preprocess(emptyToNull, z.string().trim().max(32).nullable().optional()),
  upiId: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  email: z.preprocess(emptyToNull, z.string().trim().email().max(255).nullable().optional()),
  relationship: z.preprocess(emptyToNull, z.string().trim().max(64).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().max(1000).nullable().optional()),
});

const importVcfSchema = z.object({
  vcfContent: z.string().min(10).max(8_000_000),
  circleGroup: z.string().trim().min(1).max(64).optional(),
  contactFrequencyDays: z.number().int().min(1).max(365).optional(),
  overwriteGroup: z.boolean().optional().default(false),
});

const createDebtSchema = z.object({
  contactId: z.string().uuid().optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  contactPhone: z.string().max(32).optional(),
  direction: z.enum(['LENT', 'BORROWED']),
  principalAmount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
  currency: z.string().min(3).max(10).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  lentOrBorrowedAt: z.string().datetime().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  createReminder: z.boolean().optional(),
});

const paymentSchema = z.object({
  amount: z.union([z.number(), z.string().regex(/^-?\d+(\.\d{1,4})?$/)]),
  paymentMethod: z.string().max(40).default('UPI'),
  note: z.string().max(1000).nullable().optional(),
  paidAt: z.string().datetime().optional(),
  entryType: z.enum(['PAYMENT', 'ADJUSTMENT']).default('PAYMENT'),
});

router.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.contact.findMany({
      where: { userId: req.user.id },
      orderBy: { name: 'asc' },
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/contacts',
  validateRequest({ body: contactSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const contact = await prisma.contact.upsert({
      where: { userId_name: { userId: req.user.id, name: req.body.name } },
      update: {
        phone: req.body.phone ?? undefined,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || undefined,
        upiId: req.body.upiId ?? undefined,
        email: req.body.email ?? undefined,
        relationship: req.body.relationship ?? undefined,
        notes: req.body.notes ?? undefined,
      },
      create: {
        userId: req.user.id,
        name: req.body.name,
        phone: req.body.phone ?? null,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || null,
        upiId: req.body.upiId ?? null,
        email: req.body.email ?? null,
        relationship: req.body.relationship ?? null,
        notes: req.body.notes ?? null,
      },
    });
    res.status(201).json({ success: true, data: { contact } });
  })
);

router.post(
  '/contacts/import-vcf',
  validateRequest({ body: importVcfSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const parsed = debtsService.parseVCardContacts(req.body.vcfContent);
    const targetGroup = req.body.circleGroup?.trim().toUpperCase() || 'FRIEND';
    const targetFreq = req.body.contactFrequencyDays || 15;
    const overwriteGroup = Boolean(req.body.overwriteGroup);
    let importedCount = 0;

    const BATCH_SIZE = 20;
    for (let i = 0; i < parsed.length; i += BATCH_SIZE) {
      const batch = parsed.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((c) =>
          prisma.contact.upsert({
            where: { userId_name: { userId, name: c.name } },
            update: {
              ...(c.phone ? { phone: c.phone, whatsappNumber: c.phone } : {}),
              ...(c.email ? { email: c.email } : {}),
              ...(overwriteGroup ? { circleGroup: targetGroup, contactFrequencyDays: targetFreq } : {}),
            },
            create: {
              userId,
              name: c.name,
              phone: c.phone ?? null,
              whatsappNumber: c.phone ?? null,
              email: c.email ?? null,
              circleGroup: targetGroup,
              contactFrequencyDays: targetFreq,
              lastContactedAt: null,
            },
          })
        )
      );
      importedCount += batch.length;
    }

    res.json({ success: true, data: { importedCount } });
  })
);

router.get(
  '/',
  requireFeature('finance', 'Debts & Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.'),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await debtsService.getDebtSummaryAndLedger(req.user.id);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/',
  requireFeature('finance', 'Debts & Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.'),
  validateRequest({ body: createDebtSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const dueDate = req.body.dueDate ? new Date(req.body.dueDate) : null;
    const { createReminder, ...debtPayload } = req.body;
    const debt = await debtsService.createDebtRecord({
      userId: req.user.id,
      ...debtPayload,
      lentOrBorrowedAt: req.body.lentOrBorrowedAt ? new Date(req.body.lentOrBorrowedAt) : undefined,
      dueDate,
    });
    let reminder: unknown = null;
    if (dueDate && createReminder !== false && !Number.isNaN(dueDate.getTime())) {
      const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
      reminder = await createReminderRecord({
        userId: req.user.id,
        title: `${debt.contact?.name || 'Debt'}: ${debt.title}`,
        category: 'DEBT',
        priority: 'HIGH',
        scheduledAt: dueDate,
        timezone: safeTimezone(pref?.timezone),
      });
    }
    res.status(201).json({ success: true, data: { debt, reminder } });
  })
);

router.post(
  '/:id/payments',
  requireFeature('finance', 'Debts & Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.'),
  validateRequest({ body: paymentSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await debtsService.recordDebtPayment({
      userId: req.user.id,
      debtId: paramStr(req),
      amount: req.body.amount,
      paymentMethod: req.body.paymentMethod,
      note: req.body.note,
      paidAt: req.body.paidAt ? new Date(req.body.paidAt) : undefined,
      entryType: req.body.entryType,
    });
    res.status(201).json({ success: true, data: result });
  })
);

router.delete(
  '/:id',
  requireFeature('finance', 'Debts & Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.'),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.debt.findUnique({
      where: { id: paramStr(req) },
      include: { payments: true },
    });
    if (!existing) throw new NotFoundError('Debt record not found');
    if (existing.userId !== req.user.id) throw new ConflictError('Unauthorized');
    if (existing.payments.some((p) => p.entryType === 'PAYMENT')) {
      throw new ConflictError('Cannot delete a debt with recorded payment history. Record an adjustment instead.');
    }

    await prisma.$transaction([
      prisma.debtPayment.deleteMany({ where: { debtId: existing.id } }),
      prisma.debt.delete({ where: { id: existing.id } }),
    ]);
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
