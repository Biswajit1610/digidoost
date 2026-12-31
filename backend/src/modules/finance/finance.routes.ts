import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { requireFeature } from '../../middleware/subscriptionGuard';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { safeTimezone } from '../../utils/timezone';
import { paramStr } from '../../utils/request';
import { createReminderRecord } from '../reminders/reminders.service';
import * as financeService from './finance.service';

const router = Router();
router.use(requireAuth);
router.use(requireFeature('finance', 'Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.'));

const categorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['INCOME', 'EXPENSE', 'BOTH']).default('EXPENSE'),
  color: z.string().max(24).default('#4F46E5'),
  icon: z.string().max(48).default('tag'),
});

const transactionSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  direction: z.enum(['INCOME', 'EXPENSE']),
  amount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
  currency: z.string().min(3).max(10).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  paymentMode: z.enum(['CASH', 'BANK', 'CARD', 'UPI', 'WALLET', 'OTHER']).default('UPI'),
  occurredAt: z.string().datetime().optional(),
  timezone: z.string().max(64).optional(),
  status: z.enum(['COMPLETED', 'PENDING', 'CANCELLED']).default('COMPLETED'),
  paymentStatus: z.enum(['PAID', 'DUE']).default('PAID'),
  attachmentId: z.string().uuid().nullable().optional(),
  merchant: z.string().max(120).nullable().optional(),
  tags: z.array(z.string().max(32)).max(10).optional(),
  reminderAt: z.string().datetime().nullable().optional(),
  reminderTitle: z.string().max(200).optional(),
});

const budgetSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(120),
  period: z.enum(['WEEKLY', 'MONTHLY', 'YEARLY']).default('MONTHLY'),
  limitAmount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
  currency: z.string().min(3).max(10).optional(),
  alertThresholdPct: z.number().int().min(10).max(100).default(80),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  isActive: z.boolean().default(true),
});

router.get(
  '/categories',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.category.findMany({
      where: { userId: req.user.id },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/categories',
  validateRequest({ body: categorySchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const category = await prisma.category.create({
      data: { userId: req.user.id, ...req.body },
    });
    res.status(201).json({ success: true, data: { category } });
  })
);

router.delete(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const cat = await prisma.category.findUnique({ where: { id: paramStr(req) } });
    if (!cat) throw new NotFoundError('Category not found');
    if (cat.userId !== req.user.id) throw new ForbiddenError();

    await prisma.category.delete({ where: { id: cat.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const {
      direction,
      categoryId,
      paymentMode,
      from,
      to,
      q,
      page = '1',
      limit = '25',
    } = req.query as Record<string, string | undefined>;

    const take = Math.min(100, Math.max(1, parseInt(limit || '25', 10)));
    const currentPage = Math.max(1, parseInt(page || '1', 10));
    const skip = (currentPage - 1) * take;

    const where = {
      userId: req.user.id,
      ...(direction && direction !== 'ALL' ? { direction: direction as never } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(paymentMode && paymentMode !== 'ALL' ? { paymentMode: paymentMode as never } : {}),
      ...(from || to
        ? {
            occurredAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [{ title: { contains: q } }, { merchant: { contains: q } }],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        include: {
          category: true,
          attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
        },
        orderBy: { occurredAt: 'desc' },
        skip,
        take,
      }),
      prisma.transaction.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        items: items.map((t) => ({
          ...t,
          amountDisplay: formatDecimalFixed(t.amount, 2),
          attachmentUrl: t.attachmentId ? `/api/v1/attachments/${t.attachmentId}/file` : null,
        })),
        total,
        page: currentPage,
        totalPages: Math.max(1, Math.ceil(total / take)),
      },
    });
  })
);

router.post(
  '/transactions',
  validateRequest({ body: transactionSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    if (req.body.categoryId) {
      const cat = await prisma.category.findUnique({ where: { id: req.body.categoryId } });
      if (!cat || cat.userId !== req.user.id) throw new ForbiddenError('Invalid categoryId');
    }
    if (req.body.attachmentId) {
      const att = await prisma.attachment.findUnique({ where: { id: req.body.attachmentId } });
      if (!att || att.userId !== req.user.id) throw new ForbiddenError('Invalid attachmentId');
    }

    const tx = await prisma.transaction.create({
      data: {
        userId: req.user.id,
        categoryId: req.body.categoryId ?? null,
        direction: req.body.direction,
        amount: toPrismaDecimal(req.body.amount),
        currency: req.body.currency || pref?.currency || 'INR',
        title: req.body.title,
        description: req.body.description ?? null,
        paymentMode: req.body.paymentMode,
        occurredAt: req.body.occurredAt ? new Date(req.body.occurredAt) : new Date(),
        timezone: safeTimezone(req.body.timezone || pref?.timezone),
        status: req.body.status,
        paymentStatus: req.body.paymentStatus,
        settledAt: req.body.paymentStatus === 'PAID' ? new Date() : null,
        attachmentId: req.body.attachmentId ?? null,
        merchant: req.body.merchant ?? null,
        tags: req.body.tags ?? undefined,
      },
      include: {
        category: true,
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
    });

    let reminder: unknown = null;
    if (req.body.reminderAt) {
      const remDate = new Date(req.body.reminderAt);
      if (!Number.isNaN(remDate.getTime())) {
        reminder = await createReminderRecord({
          userId: req.user.id,
          title: req.body.reminderTitle || `${tx.title} (₹${formatDecimalFixed(tx.amount, 2)})`,
          category: 'PAYMENT',
          priority: 'HIGH',
          scheduledAt: remDate,
          timezone: safeTimezone(pref?.timezone),
        });
      }
    }

    res.status(201).json({
      success: true,
      data: {
        transaction: {
          ...tx,
          amountDisplay: formatDecimalFixed(tx.amount, 2),
          attachmentUrl: tx.attachmentId ? `/api/v1/attachments/${tx.attachmentId}/file` : null,
        },
        reminder,
      },
    });
  })
);

router.post(
  '/transactions/:id/settle-due',
  validateRequest({
    body: z.object({
      paymentMode: z.enum(['CASH', 'BANK', 'CARD', 'UPI', 'WALLET', 'OTHER']).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.transaction.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Transaction not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        paymentStatus: 'PAID',
        settledAt: new Date(),
        ...(req.body.paymentMode ? { paymentMode: req.body.paymentMode } : {}),
      },
      include: {
        category: true,
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
    });
    res.json({
      success: true,
      data: {
        transaction: {
          ...updated,
          amountDisplay: formatDecimalFixed(updated.amount, 2),
          attachmentUrl: updated.attachmentId ? `/api/v1/attachments/${updated.attachmentId}/file` : null,
        },
      },
    });
  })
);

router.patch(
  '/transactions/:id',
  validateRequest({ body: transactionSchema.partial() }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.transaction.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Transaction not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        ...req.body,
        amount: req.body.amount !== undefined ? toPrismaDecimal(req.body.amount) : existing.amount,
        occurredAt: req.body.occurredAt ? new Date(req.body.occurredAt) : existing.occurredAt,
      },
      include: { category: true },
    });
    res.json({
      success: true,
      data: { transaction: { ...updated, amountDisplay: formatDecimalFixed(updated.amount, 2) } },
    });
  })
);

router.delete(
  '/transactions/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.transaction.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Transaction not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.transaction.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.get(
  '/budgets',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const budgets = await prisma.budget.findMany({
      where: { userId: req.user.id },
      include: { category: true },
      orderBy: { createdAt: 'desc' },
    });

    const enriched = await Promise.all(
      budgets.map(async (b) => {
        const spentRows = await prisma.transaction.findMany({
          where: {
            userId: req.user!.id,
            direction: 'EXPENSE',
            status: 'COMPLETED',
            occurredAt: { gte: b.startsAt, lte: b.endsAt },
            ...(b.categoryId ? { categoryId: b.categoryId } : {}),
          },
          select: { amount: true, paymentStatus: true },
        });
        let paidSpent = toDecimal(0);
        let dueAmount = toDecimal(0);
        for (const r of spentRows) {
          const amt = toDecimal(r.amount);
          if (r.paymentStatus === 'DUE') dueAmount = dueAmount.plus(amt);
          else paidSpent = paidSpent.plus(amt);
        }
        const spent = paidSpent.plus(dueAmount);
        const limit = toDecimal(b.limitAmount);
        const remaining = limit.minus(spent);
        const usedPct = limit.gt(0) ? Number(spent.div(limit).times(100).toFixed(1)) : 0;

        return {
          ...b,
          limitAmount: formatDecimalFixed(limit, 2),
          spentAmount: formatDecimalFixed(spent, 2),
          paidSpentAmount: formatDecimalFixed(paidSpent, 2),
          dueAmount: formatDecimalFixed(dueAmount, 2),
          remainingAmount: formatDecimalFixed(remaining, 2),
          usedPercentage: usedPct,
          isOverBudget: spent.gt(limit),
          hasDueItems: dueAmount.gt(0),
          isPendingUnspent: Boolean(b.categoryId && spent.eq(0) && limit.gt(0)),
          isNearLimit: usedPct >= b.alertThresholdPct && !spent.gt(limit),
        };
      })
    );

    res.json({ success: true, data: { items: enriched } });
  })
);

router.post(
  '/budgets',
  validateRequest({ body: budgetSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const budget = await prisma.budget.create({
      data: {
        userId: req.user.id,
        categoryId: req.body.categoryId ?? null,
        name: req.body.name,
        period: req.body.period,
        limitAmount: toPrismaDecimal(req.body.limitAmount),
        currency: req.body.currency || pref?.currency || 'INR',
        alertThresholdPct: req.body.alertThresholdPct,
        startsAt: new Date(req.body.startsAt),
        endsAt: new Date(req.body.endsAt),
        isActive: req.body.isActive,
      },
      include: { category: true },
    });
    res.status(201).json({ success: true, data: { budget } });
  })
);

router.delete(
  '/budgets/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.budget.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Budget not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.budget.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.get(
  '/daily',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const daily = await financeService.getDailyFinanceLedger(req.user.id, date);
    res.json({ success: true, data: daily });
  })
);

router.put(
  '/monthly-limit',
  validateRequest({
    body: z.object({
      limitAmount: z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d{1,4})?$/)]),
      currency: z.string().min(3).max(10).optional(),
      name: z.string().trim().min(1).max(120).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const monthlyWallet = await financeService.upsertMonthlyLimit({
      userId: req.user.id,
      limitAmount: req.body.limitAmount,
      currency: req.body.currency,
      name: req.body.name,
    });
    res.json({ success: true, data: { monthlyWallet } });
  })
);

router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const months = Math.min(24, Math.max(1, parseInt((req.query.months as string) || '6', 10)));
    const report = await financeService.getFinanceReport(req.user.id, months);
    res.json({ success: true, data: report });
  })
);

router.get(
  '/export-csv',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.transaction.findMany({
      where: { userId: req.user.id },
      include: { category: true },
      orderBy: { occurredAt: 'desc' },
    });
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const rows = [
      ['Date', 'Direction', 'Title', 'Category', 'PaymentMode', 'Amount', 'Currency', 'Merchant'].join(','),
      ...items.map((t) =>
        [
          t.occurredAt.toISOString(),
          t.direction,
          escapeCsv(t.title),
          escapeCsv(t.category?.name || 'Uncategorized'),
          t.paymentMode,
          formatDecimalFixed(t.amount, 4),
          t.currency,
          escapeCsv(t.merchant || ''),
        ].join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="digidoost-transactions.csv"');
    res.send(rows.join('\n'));
  })
);

export default router;
