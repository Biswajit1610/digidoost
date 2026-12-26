import crypto from 'crypto';
import { Prisma, SubscriptionPlan } from '@prisma/client';
import { Router } from 'express';
import fs from 'fs/promises';
import { z } from 'zod';
import { callAiProvider } from '../../ai/providers/aiProvider';
import { prisma } from '../../config/prisma';
import { recordAdminAudit, requireAdmin, requireAdminRole } from '../../middleware/adminAuth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { decryptSecret, encryptSecret, hashPassword, signAdminAccessToken, verifyPassword } from '../../utils/crypto';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { activateUserPlanInternal } from '../users/subscription.service';
import adminDataRoutes from './adminData.routes';
import {
  ALL_TRUE_FEATURES,
  DEFAULT_DASHBOARD_PHRASES,
  DEFAULT_FEATURE_HIGHLIGHTS,
  DEFAULT_HERO_CONFIG,
  DEFAULT_NAV_CONFIG,
  DEFAULT_STARTER_CATEGORIES,
  ensureDefaultPlansAndSettings,
  getDynamicPlansList,
  getEffectiveEntitlements,
  getRawGlobalAiProviders,
  getSiteSettingsRecord,
  type GlobalAiProviderStored,
} from './siteConfig.service';

const router = Router();

// Public Admin Login (Completely isolated from viewer /api/v1/auth/login!)
router.post(
  '/auth/login',
  validateRequest({
    body: z.object({
      email: z.string().email(),
      password: z.string().min(1),
    }),
  }),
  asyncHandler(async (req, res) => {
    await ensureDefaultPlansAndSettings();
    const email = req.body.email.trim().toLowerCase();
    const admin = await prisma.adminUser.findUnique({ where: { email } });
    if (!admin || !admin.isActive) {
      throw new UnauthorizedError('Invalid admin credentials.');
    }
    const ok = await verifyPassword(req.body.password, admin.passwordHash);
    if (!ok) throw new UnauthorizedError('Invalid admin credentials.');

    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    const token = signAdminAccessToken(admin.id, admin.email, admin.role);
    await recordAdminAudit({
      admin: { id: admin.id, email: admin.email },
      action: 'ADMIN_LOGIN',
      targetType: 'admin_user',
      targetId: admin.id,
      summary: `Admin signed in (${admin.email})`,
    });

    res.json({
      success: true,
      data: {
        token,
        admin: {
          id: admin.id,
          email: admin.email,
          displayName: admin.displayName,
          role: admin.role,
          lastLoginAt: admin.lastLoginAt,
        },
      },
    });
  })
);

// Every route below requires Admin JWT (strictly rejects customer tokens!)
router.use(requireAdmin);
router.use('/data', adminDataRoutes);

router.get(
  '/auth/me',
  asyncHandler(async (req, res) => {
    if (!req.admin) throw new UnauthorizedError();
    res.json({ success: true, data: { admin: req.admin } });
  })
);

router.post(
  '/auth/change-password',
  validateRequest({
    body: z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128) }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.admin) throw new UnauthorizedError();
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: req.admin.id } });
    const ok = await verifyPassword(req.body.currentPassword, admin.passwordHash);
    if (!ok) throw new BadRequestError('Current password is incorrect.');
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash: await hashPassword(req.body.newPassword) },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'CHANGE_PASSWORD',
      targetType: 'admin_user',
      targetId: admin.id,
      summary: 'Admin changed password',
    });
    res.json({ success: true, data: { updated: true } });
  })
);

// 1. Revenue & SaaS Analytics Overview
router.get(
  '/analytics',
  asyncHandler(async (_req, res) => {
    await ensureDefaultPlansAndSettings();
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const sevenDaysLater = new Date(now.getTime() + 7 * 86400_000);
    const thirtyDaysLater = new Date(now.getTime() + 30 * 86400_000);

    const [
      totalUsers,
      suspendedUsers,
      allSubs,
      allPayments,
      commissions,
      plans,
      recentAudits,
      recentPayments,
      notesCount,
      remindersCount,
      transactionsCount,
      debtsCount,
      tasksCount,
      familyProfilesCount,
      aiQueriesCount,
      activeConversationsCount,
      userQueryMessages,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: 'SUSPENDED' } }),
      prisma.userSubscription.findMany({ select: { planCode: true, plan: true, status: true, paidAt: true, expiresAt: true, trialEndsAt: true } }),
      prisma.subscriptionPayment.findMany({ select: { status: true, finalAmount: true, discountAmount: true, planCode: true, reviewedAt: true, createdAt: true } }),
      prisma.referralCommission.findMany({ select: { status: true, payoutStatus: true, commissionAmount: true, planAmount: true } }),
      getDynamicPlansList(true),
      prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.subscriptionPayment.findMany({
        include: { user: { select: { email: true, profile: { select: { displayName: true } } } } },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.note.count(),
      prisma.reminder.count(),
      prisma.transaction.count(),
      prisma.debt.count(),
      prisma.task.count(),
      prisma.familyCareProfile.count(),
      prisma.message.count({ where: { role: 'USER' } }),
      prisma.conversation.count(),
      prisma.message.findMany({
        where: { role: 'USER' },
        select: {
          conversation: {
            select: {
              userId: true,
              user: { select: { email: true, profile: { select: { displayName: true } } } },
            },
          },
        },
        take: 1000,
      }),
    ]);

    let activePaid = 0;
    let trialActive = 0;
    let expiredCount = 0;
    let expiring7d = 0;
    let expiring30d = 0;
    const planSubscribers = new Map<string, number>();

    for (const s of allSubs) {
      const code = s.planCode || s.plan;
      planSubscribers.set(code, (planSubscribers.get(code) || 0) + 1);
      const isPaid = Boolean(s.paidAt && code !== 'TRIAL');
      const end = isPaid ? s.expiresAt : s.trialEndsAt;
      if (end && end.getTime() < now.getTime()) {
        expiredCount++;
      } else {
        if (isPaid) activePaid++;
        else trialActive++;
        if (end && end.getTime() <= sevenDaysLater.getTime()) expiring7d++;
        if (end && end.getTime() <= thirtyDaysLater.getTime()) expiring30d++;
      }
    }

    let totalRevenue = toDecimal(0);
    let monthRevenue = toDecimal(0);
    let pendingAmount = toDecimal(0);
    let rejectedAmount = toDecimal(0);
    let totalDiscounts = toDecimal(0);
    let approvedPaymentsCount = 0;
    let pendingPaymentsCount = 0;
    let rejectedPaymentsCount = 0;
    const revenueByPlan = new Map<string, ReturnType<typeof toDecimal>>();

    for (const p of allPayments) {
      const amt = toDecimal(p.finalAmount);
      if (p.status === 'APPROVED') {
        approvedPaymentsCount++;
        totalRevenue = totalRevenue.plus(amt);
        totalDiscounts = totalDiscounts.plus(toDecimal(p.discountAmount));
        const ts = p.reviewedAt || p.createdAt;
        if (ts >= monthStart) monthRevenue = monthRevenue.plus(amt);
        revenueByPlan.set(p.planCode, (revenueByPlan.get(p.planCode) || toDecimal(0)).plus(amt));
      } else if (p.status === 'PENDING_APPROVAL') {
        pendingPaymentsCount++;
        pendingAmount = pendingAmount.plus(amt);
      } else if (p.status === 'REJECTED') {
        rejectedPaymentsCount++;
        rejectedAmount = rejectedAmount.plus(amt);
      }
    }

    const conversionRatePct = totalUsers > 0 ? Number(((activePaid / totalUsers) * 100).toFixed(1)) : 0;
    const arpuInr = activePaid > 0 ? formatDecimalFixed(totalRevenue.div(activePaid), 2) : '0.00';

    const searchCountByUser = new Map<string, { userId: string; name: string; email: string; queries: number }>();
    for (const m of userQueryMessages) {
      const uid = m.conversation.userId;
      const prev = searchCountByUser.get(uid);
      if (prev) prev.queries += 1;
      else {
        searchCountByUser.set(uid, {
          userId: uid,
          name: m.conversation.user.profile?.displayName || m.conversation.user.email,
          email: m.conversation.user.email,
          queries: 1,
        });
      }
    }
    const topSearchUsers = Array.from(searchCountByUser.values()).sort((a, b) => b.queries - a.queries).slice(0, 10);

    let earnedPendingPayout = toDecimal(0);
    let earnedPaidOut = toDecimal(0);
    let forfeitedBase = toDecimal(0);
    for (const c of commissions) {
      if (c.status === 'EARNED') {
        if (c.payoutStatus === 'PAID') earnedPaidOut = earnedPaidOut.plus(toDecimal(c.commissionAmount));
        else earnedPendingPayout = earnedPendingPayout.plus(toDecimal(c.commissionAmount));
      } else {
        forfeitedBase = forfeitedBase.plus(toDecimal(c.planAmount));
      }
    }

    res.json({
      success: true,
      data: {
        kpis: {
          totalUsers,
          activePaid,
          trialActive,
          expiredCount,
          suspendedUsers,
          expiring7d,
          expiring30d,
          conversionRatePct,
          arpuInr,
          totalRevenueInr: formatDecimalFixed(totalRevenue, 2),
          monthRevenueInr: formatDecimalFixed(monthRevenue, 2),
          totalDiscountsInr: formatDecimalFixed(totalDiscounts, 2),
          approvedPaymentsCount,
          pendingPaymentsCount,
          rejectedPaymentsCount,
          pendingAmountInr: formatDecimalFixed(pendingAmount, 2),
          rejectedAmountInr: formatDecimalFixed(rejectedAmount, 2),
          pendingPayoutInr: formatDecimalFixed(earnedPendingPayout, 2),
          paidOutInr: formatDecimalFixed(earnedPaidOut, 2),
          forfeitedBaseInr: formatDecimalFixed(forfeitedBase, 2),
        },
        engagement: {
          notesCount,
          remindersCount,
          transactionsCount,
          debtsCount,
          tasksCount,
          familyProfilesCount,
          aiQueriesCount,
          activeConversationsCount,
        },
        paymentStatusBreakdown: [
          { status: 'APPROVED', count: approvedPaymentsCount, amount: Number(totalRevenue.toFixed(2)) },
          { status: 'PENDING', count: pendingPaymentsCount, amount: Number(pendingAmount.toFixed(2)) },
          { status: 'REJECTED', count: rejectedPaymentsCount, amount: Number(rejectedAmount.toFixed(2)) },
        ],
        topSearchUsers,
        planBreakdown: plans.map((p) => ({
          code: p.code,
          name: p.name,
          subscribers: planSubscribers.get(p.code) || 0,
          revenueInr: Number((revenueByPlan.get(p.code) || toDecimal(0)).toFixed(2)),
          priceInr: p.priceInr,
          isActive: p.isActive,
        })),
        recentPayments: recentPayments.map((rp) => ({
          ...rp,
          finalAmount: formatDecimalFixed(rp.finalAmount, 2),
          userName: rp.user.profile?.displayName || rp.user.email,
          userEmail: rp.user.email,
        })),
        recentAudits,
      },
    });
  })
);

// 2. Dynamic Subscription Plans CRUD
const planSchema = z.object({
  code: z.string().trim().min(2).max(48).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(120),
  tagline: z.string().max(200).nullable().optional(),
  priceInr: z.number().nonnegative(),
  durationMonths: z.number().int().min(1).max(600).nullable().optional(),
  isLifetime: z.boolean().default(false),
  isTrial: z.boolean().default(false),
  isPopular: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(999).default(10),
  maxAlarmDates: z.number().int().min(1).max(100).default(3),
  maxFamilyProfiles: z.number().int().min(0).max(500).default(5),
  maxShareMembers: z.number().int().min(0).max(500).default(3),
  maxReceipts: z.number().int().min(0).max(100000).default(100),
  commissionRatePct: z.number().min(0).max(90).default(15),
  features: z.record(z.boolean()).optional(),
  highlights: z.array(z.string().max(180)).default([]),
  isActive: z.boolean().default(true),
});

router.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const items = await getDynamicPlansList(true);
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/plans',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: planSchema }),
  asyncHandler(async (req, res) => {
    const existing = await prisma.subscriptionPlanConfig.findUnique({ where: { code: req.body.code } });
    if (existing) throw new ConflictError(`Plan code ${req.body.code} already exists.`);
    const created = await prisma.subscriptionPlanConfig.create({
      data: {
        code: req.body.code,
        name: req.body.name,
        tagline: req.body.tagline ?? null,
        priceInr: toPrismaDecimal(req.body.priceInr),
        durationMonths: req.body.isLifetime ? null : (req.body.durationMonths ?? 12),
        isLifetime: req.body.isLifetime,
        isTrial: req.body.isTrial,
        isPopular: req.body.isPopular,
        sortOrder: req.body.sortOrder,
        maxAlarmDates: req.body.maxAlarmDates,
        maxFamilyProfiles: req.body.maxFamilyProfiles,
        maxShareMembers: req.body.maxShareMembers,
        maxReceipts: req.body.maxReceipts,
        commissionRatePct: toPrismaDecimal(req.body.commissionRatePct),
        features: { ...ALL_TRUE_FEATURES, ...(req.body.features || {}) } as Prisma.InputJsonValue,
        highlights: req.body.highlights as Prisma.InputJsonValue,
        isActive: req.body.isActive,
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'CREATE_PLAN',
      targetType: 'subscription_plan',
      targetId: created.id,
      summary: `Created plan ${created.code} (Rs ${req.body.priceInr})`,
    });
    res.status(201).json({ success: true, data: { plan: created } });
  })
);

router.patch(
  '/plans/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: planSchema.partial() }),
  asyncHandler(async (req, res) => {
    const existing = await prisma.subscriptionPlanConfig.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Plan not found');

    const updated = await prisma.subscriptionPlanConfig.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.tagline !== undefined ? { tagline: req.body.tagline } : {}),
        ...(req.body.priceInr !== undefined ? { priceInr: toPrismaDecimal(req.body.priceInr) } : {}),
        ...(req.body.isLifetime !== undefined ? { isLifetime: req.body.isLifetime } : {}),
        ...(req.body.durationMonths !== undefined ? { durationMonths: req.body.isLifetime ? null : req.body.durationMonths } : {}),
        ...(req.body.isPopular !== undefined ? { isPopular: req.body.isPopular } : {}),
        ...(req.body.sortOrder !== undefined ? { sortOrder: req.body.sortOrder } : {}),
        ...(req.body.maxAlarmDates !== undefined ? { maxAlarmDates: req.body.maxAlarmDates } : {}),
        ...(req.body.maxFamilyProfiles !== undefined ? { maxFamilyProfiles: req.body.maxFamilyProfiles } : {}),
        ...(req.body.maxShareMembers !== undefined ? { maxShareMembers: req.body.maxShareMembers } : {}),
        ...(req.body.maxReceipts !== undefined ? { maxReceipts: req.body.maxReceipts } : {}),
        ...(req.body.commissionRatePct !== undefined ? { commissionRatePct: toPrismaDecimal(req.body.commissionRatePct) } : {}),
        ...(req.body.features !== undefined
          ? { features: { ...(existing.features as Record<string, boolean>), ...req.body.features } as Prisma.InputJsonValue }
          : {}),
        ...(req.body.highlights !== undefined ? { highlights: req.body.highlights as Prisma.InputJsonValue } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'UPDATE_PLAN',
      targetType: 'subscription_plan',
      targetId: updated.id,
      summary: `Updated plan ${updated.code} (${updated.name})`,
    });
    res.json({ success: true, data: { plan: updated } });
  })
);

router.delete(
  '/plans/:id',
  requireAdminRole(['SUPER_ADMIN']),
  asyncHandler(async (req, res) => {
    const existing = await prisma.subscriptionPlanConfig.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Plan not found');
    await prisma.subscriptionPlanConfig.delete({ where: { id: existing.id } });
    await recordAdminAudit({
      admin: req.admin,
      action: 'DELETE_PLAN',
      targetType: 'subscription_plan',
      targetId: existing.id,
      summary: `Deleted plan ${existing.code}`,
    });
    res.json({ success: true, data: { deleted: true } });
  })
);

// 3. Payment Requests Queue (Approve / Reject / Refund / Screenshot Proof)
router.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status !== 'ALL' ? req.query.status : undefined;
    const rows = await prisma.subscriptionPayment.findMany({
      where: status ? { status: status as never } : {},
      include: {
        user: { select: { id: true, email: true, profile: { select: { displayName: true, phoneNumber: true } } } },
        reviewedByAdmin: { select: { displayName: true, email: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 150,
    });
    res.json({
      success: true,
      data: {
        items: rows.map((r) => ({
          ...r,
          originalAmount: formatDecimalFixed(r.originalAmount, 2),
          discountAmount: formatDecimalFixed(r.discountAmount, 2),
          finalAmount: formatDecimalFixed(r.finalAmount, 2),
          userName: r.user.profile?.displayName || r.user.email,
          userEmail: r.user.email,
        })),
      },
    });
  })
);

router.get(
  '/payments/:id/attachment',
  asyncHandler(async (req, res) => {
    const pay = await prisma.subscriptionPayment.findUnique({ where: { id: paramStr(req) } });
    if (!pay || !pay.attachmentId) throw new NotFoundError('Payment screenshot not found');
    const att = await prisma.attachment.findUnique({ where: { id: pay.attachmentId } });
    if (!att) throw new NotFoundError('Attachment missing');
    const buffer = await fs.readFile(att.storagePath).catch(() => null);
    if (!buffer) throw new NotFoundError('Attachment file missing on disk');
    res.setHeader('Content-Type', att.mimeType);
    res.send(buffer);
  })
);

router.post(
  '/payments/:id/approve',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: z.object({ reviewNote: z.string().max(500).optional() }) }),
  asyncHandler(async (req, res) => {
    const pay = await prisma.subscriptionPayment.findUnique({ where: { id: paramStr(req) } });
    if (!pay) throw new NotFoundError('Payment request not found');
    if (pay.status === 'APPROVED') throw new BadRequestError('Payment is already approved.');

    const invoiceNumber = `INV-${new Date().getUTCFullYear()}-${pay.id.slice(0, 8).toUpperCase()}`;

    await prisma.subscriptionPayment.update({
      where: { id: pay.id },
      data: {
        status: 'APPROVED',
        invoiceNumber,
        reviewedByAdminId: req.admin!.id,
        reviewNote: req.body.reviewNote || 'Verified & approved by admin.',
        reviewedAt: new Date(),
      },
    });

    if (pay.couponCode) {
      await prisma.coupon.updateMany({
        where: { code: pay.couponCode },
        data: { usedCount: { increment: 1 } },
      });
    }

    const activation = await activateUserPlanInternal({
      userId: pay.userId,
      planCode: pay.planCode,
      paidAmountInr: Number(pay.finalAmount),
    });

    await prisma.notification.create({
      data: {
        userId: pay.userId,
        type: 'SYSTEM',
        title: `Plan Activated: ${pay.planName}`,
        body: `Your payment (${invoiceNumber}) of Rs ${formatDecimalFixed(pay.finalAmount, 2)} was approved.`,
        actionUrl: '/settings',
      },
    });

    await recordAdminAudit({
      admin: req.admin,
      action: 'APPROVE_PAYMENT',
      targetType: 'subscription_payment',
      targetId: pay.id,
      summary: `Approved ${invoiceNumber} for ${pay.planCode} (Rs ${formatDecimalFixed(pay.finalAmount, 2)})`,
    });

    res.json({ success: true, data: { approved: true, invoiceNumber, referralOutcome: activation.referralEvent } });
  })
);

router.post(
  '/payments/:id/reject',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: z.object({ reviewNote: z.string().max(500).default('Payment verification failed.') }) }),
  asyncHandler(async (req, res) => {
    const pay = await prisma.subscriptionPayment.findUnique({ where: { id: paramStr(req) } });
    if (!pay) throw new NotFoundError('Payment request not found');
    await prisma.subscriptionPayment.update({
      where: { id: pay.id },
      data: {
        status: 'REJECTED',
        reviewedByAdminId: req.admin!.id,
        reviewNote: req.body.reviewNote,
        reviewedAt: new Date(),
      },
    });
    await prisma.notification.create({
      data: {
        userId: pay.userId,
        type: 'SYSTEM',
        title: `Payment Review Update: ${pay.planName}`,
        body: `Your payment request was declined: ${req.body.reviewNote}`,
        actionUrl: '/settings',
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'REJECT_PAYMENT',
      targetType: 'subscription_payment',
      targetId: pay.id,
      summary: `Rejected payment ${pay.id} (${req.body.reviewNote})`,
    });
    res.json({ success: true, data: { rejected: true } });
  })
);

// 4. Coupons CRUD
const couponSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/),
  description: z.string().max(255).nullable().optional(),
  discountType: z.enum(['PERCENT', 'FLAT']).default('PERCENT'),
  discountValue: z.number().positive(),
  maxUses: z.number().int().positive().nullable().optional(),
  applicablePlans: z.array(z.string()).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
});

router.get(
  '/coupons',
  asyncHandler(async (_req, res) => {
    const rows = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
    res.json({
      success: true,
      data: { items: rows.map((c) => ({ ...c, discountValue: Number(c.discountValue) })) },
    });
  })
);

router.post(
  '/coupons',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: couponSchema }),
  asyncHandler(async (req, res) => {
    const created = await prisma.coupon.create({
      data: {
        code: req.body.code.toUpperCase(),
        description: req.body.description ?? null,
        discountType: req.body.discountType,
        discountValue: toPrismaDecimal(req.body.discountValue),
        maxUses: req.body.maxUses ?? null,
        applicablePlans: req.body.applicablePlans ? (req.body.applicablePlans as Prisma.InputJsonValue) : undefined,
        expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
        isActive: req.body.isActive,
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'CREATE_COUPON',
      targetType: 'coupon',
      targetId: created.id,
      summary: `Created coupon ${created.code}`,
    });
    res.status(201).json({ success: true, data: { coupon: created } });
  })
);

router.patch(
  '/coupons/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: couponSchema.partial() }),
  asyncHandler(async (req, res) => {
    const c = await prisma.coupon.findUnique({ where: { id: paramStr(req) } });
    if (!c) throw new NotFoundError('Coupon not found');
    const updated = await prisma.coupon.update({
      where: { id: c.id },
      data: {
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
        ...(req.body.discountType !== undefined ? { discountType: req.body.discountType } : {}),
        ...(req.body.discountValue !== undefined ? { discountValue: toPrismaDecimal(req.body.discountValue) } : {}),
        ...(req.body.maxUses !== undefined ? { maxUses: req.body.maxUses } : {}),
        ...(req.body.expiresAt !== undefined ? { expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
    });
    res.json({ success: true, data: { coupon: updated } });
  })
);

router.delete(
  '/coupons/:id',
  requireAdminRole(['SUPER_ADMIN']),
  asyncHandler(async (req, res) => {
    const c = await prisma.coupon.findUnique({ where: { id: paramStr(req) } });
    if (!c) throw new NotFoundError('Coupon not found');
    await prisma.coupon.delete({ where: { id: c.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

// 5. Subscriber / User Management + Custom Plan Overrides
router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'ALL';

    const users = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { email: { contains: q } },
              { profile: { displayName: { contains: q } } },
              { referralCode: { contains: q } },
            ],
          }
        : {},
      select: {
        id: true,
        email: true,
        status: true,
        referralCode: true,
        createdAt: true,
        lastLoginAt: true,
        profile: { select: { displayName: true, phoneNumber: true, whatsappNumber: true } },
        subscription: true,
        _count: {
          select: {
            notes: true,
            reminders: true,
            transactions: true,
            tasks: true,
            familyCareProfiles: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const now = Date.now();
    const enriched = users
      .map((u) => {
        const sub = u.subscription;
        const planCode = sub?.planCode || sub?.plan || 'TRIAL';
        const isPaid = Boolean(sub?.paidAt && planCode !== 'TRIAL');
        const end = isPaid ? sub?.expiresAt : sub?.trialEndsAt;
        const isExpired = Boolean(end && end.getTime() < now);
        const daysLeft = end ? Math.max(0, Math.ceil((end.getTime() - now) / 86400_000)) : null;

        return {
          id: u.id,
          email: u.email,
          displayName: u.profile?.displayName || u.email,
          phoneNumber: u.profile?.phoneNumber || null,
          status: u.status,
          referralCode: u.referralCode,
          createdAt: u.createdAt,
          lastLoginAt: u.lastLoginAt,
          counts: u._count,
          subscription: sub
            ? {
                planCode,
                status: sub.status,
                priceInr: formatDecimalFixed(sub.priceInr, 2),
                maxAlarmDates: sub.maxAlarmDates,
                isPaid,
                isExpired,
                daysLeft,
                expiresAt: sub.expiresAt,
                trialEndsAt: sub.trialEndsAt,
                paidAt: sub.paidAt,
                customOverrides: sub.customOverrides,
                adminNotes: sub.adminNotes,
              }
            : null,
        };
      })
      .filter((u) => {
        if (filter === 'SUSPENDED') return u.status === 'SUSPENDED';
        if (filter === 'ACTIVE_PAID') return Boolean(u.subscription?.isPaid && !u.subscription.isExpired);
        if (filter === 'TRIAL') return Boolean(!u.subscription?.isPaid && !u.subscription?.isExpired);
        if (filter === 'EXPIRING_SOON')
          return Boolean(
            u.subscription &&
              u.subscription.daysLeft !== null &&
              u.subscription.daysLeft <= 14 &&
              !u.subscription.isExpired
          );
        if (filter === 'EXPIRED') return Boolean(u.subscription?.isExpired);
        return true;
      });

    res.json({ success: true, data: { items: enriched } });
  })
);

router.get(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        status: true,
        referralCode: true,
        createdAt: true,
        lastLoginAt: true,
        profile: true,
        preferences: true,
        subscription: true,
        subscriptionPayments: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!user) throw new NotFoundError('User not found');
    const entitlements = await getEffectiveEntitlements(id);
    res.json({
      success: true,
      data: {
        user: {
          ...user,
          subscriptionPayments: user.subscriptionPayments.map((p) => ({
            ...p,
            finalAmount: formatDecimalFixed(p.finalAmount, 2),
          })),
        },
        entitlements,
      },
    });
  })
);

router.patch(
  '/users/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({
    body: z.object({
      status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
      displayName: z.string().trim().min(2).max(120).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundError('User not found');

    if (req.body.status) {
      await prisma.user.update({ where: { id }, data: { status: req.body.status } });
    }
    if (req.body.displayName) {
      await prisma.userProfile.upsert({
        where: { userId: id },
        update: { displayName: req.body.displayName },
        create: { userId: id, displayName: req.body.displayName },
      });
    }
    await recordAdminAudit({
      admin: req.admin,
      action: 'UPDATE_USER',
      targetType: 'user',
      targetId: id,
      summary: `Updated user ${user.email}: ${JSON.stringify(req.body)}`,
    });
    res.json({ success: true, data: { updated: true } });
  })
);

router.patch(
  '/users/:id/subscription',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({
    body: z.object({
      planCode: z.string().trim().min(2).max(48).optional(),
      status: z.enum(['ACTIVE', 'EXPIRED', 'CANCELLED']).optional(),
      extendDays: z.number().int().min(-365).max(3650).optional(),
      expiresAt: z.string().datetime().nullable().optional(),
      maxAlarmDates: z.number().int().min(1).max(100).optional(),
      customOverrides: z.record(z.unknown()).nullable().optional(),
      adminNotes: z.string().max(2000).nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const sub = await prisma.userSubscription.findUnique({ where: { userId: id } });
    if (!sub) throw new NotFoundError('Subscription record not found');

    const plans = await getDynamicPlansList(true);
    let nextPlanCode = sub.planCode || sub.plan;
    let nextPlanEnum: SubscriptionPlan = sub.plan;
    let nextMaxAlarm = req.body.maxAlarmDates ?? sub.maxAlarmDates;
    let nextPaidAt = sub.paidAt;
    let nextPrice = sub.priceInr;
    let nextExpires = req.body.expiresAt !== undefined ? (req.body.expiresAt ? new Date(req.body.expiresAt) : null) : sub.expiresAt;
    let nextTrialEnds = sub.trialEndsAt;

    if (req.body.planCode) {
      const targetPlan = plans.find((p) => p.code === req.body.planCode);
      if (!targetPlan) throw new NotFoundError(`Plan code ${req.body.planCode} not found`);
      nextPlanCode = targetPlan.code;
      nextPlanEnum = (['TRIAL', 'BASIC_3Y', 'STANDARD_7Y', 'UNLIMITED_LIFETIME'].includes(targetPlan.code)
        ? targetPlan.code
        : 'UNLIMITED_LIFETIME') as SubscriptionPlan;
      nextMaxAlarm = req.body.maxAlarmDates ?? targetPlan.maxAlarmDates;
      nextPrice = toPrismaDecimal(targetPlan.priceInr);
      if (!targetPlan.isTrial) {
        nextPaidAt = sub.paidAt ?? new Date();
        if (targetPlan.isLifetime) {
          nextExpires = null;
        } else if (req.body.expiresAt === undefined && targetPlan.durationMonths) {
          const base = new Date();
          nextExpires = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + targetPlan.durationMonths, base.getUTCDate()));
        }
      }
    }

    if (req.body.extendDays) {
      const deltaMs = req.body.extendDays * 86400_000;
      if (nextPlanCode === 'TRIAL') {
        nextTrialEnds = new Date((sub.trialEndsAt?.getTime() || Date.now()) + deltaMs);
      } else {
        const baseMs = Math.max(Date.now(), nextExpires?.getTime() || Date.now());
        nextExpires = new Date(baseMs + deltaMs);
      }
    }

    const updated = await prisma.userSubscription.update({
      where: { userId: id },
      data: {
        planCode: nextPlanCode,
        plan: nextPlanEnum,
        status: req.body.status ?? sub.status,
        maxAlarmDates: nextMaxAlarm,
        priceInr: nextPrice,
        paidAt: nextPaidAt,
        expiresAt: nextExpires,
        trialEndsAt: nextTrialEnds,
        ...(req.body.customOverrides !== undefined
          ? { customOverrides: req.body.customOverrides ? (req.body.customOverrides as Prisma.InputJsonValue) : Prisma.JsonNull }
          : {}),
        ...(req.body.adminNotes !== undefined ? { adminNotes: req.body.adminNotes } : {}),
      },
    });

    await recordAdminAudit({
      admin: req.admin,
      action: 'OVERRIDE_SUBSCRIPTION',
      targetType: 'user_subscription',
      targetId: id,
      summary: `Admin updated subscription for user ${id} to ${nextPlanCode}`,
      metadata: req.body,
    });

    res.json({ success: true, data: { subscription: updated } });
  })
);

// 6. Referrals & Payout Tracking
router.get(
  '/referrals',
  asyncHandler(async (_req, res) => {
    const items = await prisma.referralCommission.findMany({
      include: {
        uplineUser: { select: { email: true, profile: { select: { displayName: true } } } },
        downlineUser: { select: { email: true, profile: { select: { displayName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({
      success: true,
      data: {
        items: items.map((c) => ({
          ...c,
          planAmount: formatDecimalFixed(c.planAmount, 2),
          commissionRate: Number(c.commissionRate),
          commissionAmount: formatDecimalFixed(c.commissionAmount, 2),
          uplineUserId: c.uplineUserId,
          uplineEmail: c.uplineUser.email,
          uplineName: c.uplineUser.profile?.displayName || c.uplineUser.email,
          downlineEmail: c.downlineUser.email,
          downlineName: c.downlineUser.profile?.displayName || c.downlineUser.email,
        })),
      },
    });
  })
);

router.patch(
  '/referrals/:id/payout',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({
    body: z.object({
      payoutStatus: z.enum(['PENDING', 'PAID']),
      payoutReference: z.string().max(120).nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const c = await prisma.referralCommission.findUnique({ where: { id: paramStr(req) } });
    if (!c) throw new NotFoundError('Commission record not found');
    const updated = await prisma.referralCommission.update({
      where: { id: c.id },
      data: {
        payoutStatus: req.body.payoutStatus,
        payoutReference: req.body.payoutReference ?? null,
        paidOutAt: req.body.payoutStatus === 'PAID' ? new Date() : null,
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'UPDATE_PAYOUT',
      targetType: 'referral_commission',
      targetId: c.id,
      summary: `Marked commission ${c.id} payout as ${req.body.payoutStatus}`,
    });
    res.json({ success: true, data: { commission: updated } });
  })
);

// 7. Broadcast Announcements CRUD
const announcementSchema = z.object({
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().min(2).max(2000),
  variant: z.enum(['info', 'success', 'warning', 'promo']).default('info'),
  targetAudience: z.enum(['ALL', 'TRIAL', 'PAID', 'EXPIRED']).default('ALL'),
  ctaLabel: z.string().max(60).nullable().optional(),
  ctaUrl: z.string().max(300).nullable().optional(),
  isActive: z.boolean().default(true),
  endsAt: z.string().datetime().nullable().optional(),
});

router.get(
  '/announcements',
  asyncHandler(async (_req, res) => {
    const items = await prisma.broadcastAnnouncement.findMany({ orderBy: { createdAt: 'desc' } });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/announcements',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: announcementSchema }),
  asyncHandler(async (req, res) => {
    const created = await prisma.broadcastAnnouncement.create({
      data: {
        title: req.body.title,
        message: req.body.message,
        variant: req.body.variant,
        targetAudience: req.body.targetAudience,
        ctaLabel: req.body.ctaLabel ?? null,
        ctaUrl: req.body.ctaUrl ?? null,
        isActive: req.body.isActive,
        endsAt: req.body.endsAt ? new Date(req.body.endsAt) : null,
      },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'CREATE_ANNOUNCEMENT',
      targetType: 'broadcast_announcement',
      targetId: created.id,
      summary: `Created broadcast "${created.title}" (${created.targetAudience})`,
    });
    res.status(201).json({ success: true, data: { announcement: created } });
  })
);

router.patch(
  '/announcements/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: announcementSchema.partial() }),
  asyncHandler(async (req, res) => {
    const updated = await prisma.broadcastAnnouncement.update({
      where: { id: paramStr(req) },
      data: {
        ...req.body,
        ...(req.body.endsAt !== undefined ? { endsAt: req.body.endsAt ? new Date(req.body.endsAt) : null } : {}),
      },
    });
    res.json({ success: true, data: { announcement: updated } });
  })
);

router.delete(
  '/announcements/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    await prisma.broadcastAnnouncement.delete({ where: { id: paramStr(req) } });
    res.json({ success: true, data: { deleted: true } });
  })
);

// 8. Live Viewer App CMS & Global Site Settings
router.get(
  '/site-settings',
  asyncHandler(async (_req, res) => {
    const settings = await getSiteSettingsRecord();
    res.json({
      success: true,
      data: {
        settings: {
          ...settings,
          globalCommissionRatePct: Number(settings.globalCommissionRatePct),
          navConfig: Array.isArray(settings.navConfig) ? settings.navConfig : DEFAULT_NAV_CONFIG,
          starterCategories: Array.isArray(settings.starterCategories) ? settings.starterCategories : DEFAULT_STARTER_CATEGORIES,
          uiTextOverrides: settings.uiTextOverrides || { en: {}, bn: {}, hi: {} },
          dashboardQuickChips: Array.isArray(settings.dashboardQuickChips) ? settings.dashboardQuickChips : [],
          dashboardPhrases: Array.isArray(settings.dashboardPhrases) ? settings.dashboardPhrases : DEFAULT_DASHBOARD_PHRASES,
          featureHighlights: Array.isArray(settings.featureHighlights) ? settings.featureHighlights : DEFAULT_FEATURE_HIGHLIGHTS,
          heroConfig: settings.heroConfig || DEFAULT_HERO_CONFIG,
        },
      },
    });
  })
);

router.put(
  '/site-settings',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({
    body: z.object({
      appName: z.string().trim().min(1).max(80).optional(),
      appBadge: z.string().trim().min(1).max(80).optional(),
      tagline: z.string().max(240).optional(),
      footerText: z.string().max(240).optional(),
      primaryColor: z.string().max(24).optional(),
      secondaryColor: z.string().max(24).optional(),
      defaultLocale: z.enum(['en', 'bn', 'hi']).optional(),
      defaultTheme: z.enum(['light', 'dark']).optional(),
      supportEmail: z.string().max(255).nullable().optional(),
      supportPhone: z.string().max(32).nullable().optional(),
      supportWhatsapp: z.string().max(32).nullable().optional(),
      upiId: z.string().max(120).optional(),
      upiPayeeName: z.string().max(120).optional(),
      qrNote: z.string().max(500).nullable().optional(),
      gracePeriodDays: z.number().int().min(0).max(90).optional(),
      globalCommissionRatePct: z.number().min(0).max(90).optional(),
      allowDirectSelfUpgrade: z.boolean().optional(),
      maintenanceMode: z.boolean().optional(),
      maintenanceMessage: z.string().max(500).nullable().optional(),
      navConfig: z.array(z.record(z.unknown())).optional(),
      uiTextOverrides: z.record(z.record(z.string())).optional(),
      starterCategories: z.array(z.record(z.unknown())).optional(),
      presetWhatsappTemplates: z.array(z.record(z.unknown())).optional(),
      dashboardQuickChips: z.array(z.string()).optional(),
      dashboardPhrases: z.array(z.record(z.unknown())).optional(),
      featureHighlights: z.array(z.record(z.unknown())).optional(),
      heroConfig: z.record(z.string()).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    await ensureDefaultPlansAndSettings();
    const {
      globalCommissionRatePct,
      navConfig,
      uiTextOverrides,
      starterCategories,
      presetWhatsappTemplates,
      dashboardQuickChips,
      dashboardPhrases,
      featureHighlights,
      heroConfig,
      ...scalars
    } = req.body;

    const updated = await prisma.siteSetting.update({
      where: { id: 'default' },
      data: {
        ...scalars,
        ...(globalCommissionRatePct !== undefined ? { globalCommissionRatePct: toPrismaDecimal(globalCommissionRatePct) } : {}),
        ...(navConfig !== undefined ? { navConfig: navConfig as Prisma.InputJsonValue } : {}),
        ...(uiTextOverrides !== undefined ? { uiTextOverrides: uiTextOverrides as Prisma.InputJsonValue } : {}),
        ...(starterCategories !== undefined ? { starterCategories: starterCategories as Prisma.InputJsonValue } : {}),
        ...(presetWhatsappTemplates !== undefined ? { presetWhatsappTemplates: presetWhatsappTemplates as Prisma.InputJsonValue } : {}),
        ...(dashboardQuickChips !== undefined ? { dashboardQuickChips: dashboardQuickChips as Prisma.InputJsonValue } : {}),
        ...(dashboardPhrases !== undefined ? { dashboardPhrases: dashboardPhrases as Prisma.InputJsonValue } : {}),
        ...(featureHighlights !== undefined ? { featureHighlights: featureHighlights as Prisma.InputJsonValue } : {}),
        ...(heroConfig !== undefined ? { heroConfig: heroConfig as Prisma.InputJsonValue } : {}),
      },
    });

    await recordAdminAudit({
      admin: req.admin,
      action: 'UPDATE_SITE_CMS',
      targetType: 'site_settings',
      targetId: 'default',
      summary: `Updated live viewer CMS/settings (${Object.keys(req.body).join(', ')})`,
    });

    res.json({
      success: true,
      data: {
        settings: {
          ...updated,
          globalCommissionRatePct: Number(updated.globalCommissionRatePct),
        },
      },
    });
  })
);

// 8B. Global Admin-Managed AI Providers (API keys encrypted at rest; viewer auto-uses enabled providers)
const globalAiSchema = z.object({
  provider: z.enum(['OPENAI', 'ANTHROPIC', 'GEMINI', 'OLLAMA', 'CUSTOM_OPENAI']),
  label: z.string().trim().min(1).max(80),
  modelName: z.string().trim().min(1).max(120),
  apiKey: z.string().max(600).optional(),
  baseUrl: z.string().url().max(512).nullable().optional(),
  isEnabled: z.boolean().default(true),
  isDefault: z.boolean().default(true),
  priority: z.number().int().min(1).max(20).default(1),
});

function sanitizeGlobalAiRow(r: GlobalAiProviderStored) {
  return {
    id: r.id,
    provider: r.provider,
    label: r.label,
    modelName: r.modelName,
    baseUrl: r.baseUrl ?? null,
    hasApiKey: Boolean(r.encryptedApiKey),
    isEnabled: r.isEnabled,
    isDefault: r.isDefault,
    priority: r.priority ?? 1,
    updatedAt: r.updatedAt,
  };
}

router.get(
  '/ai-providers',
  asyncHandler(async (_req, res) => {
    const rows = await getRawGlobalAiProviders();
    res.json({ success: true, data: { items: rows.map(sanitizeGlobalAiRow) } });
  })
);

router.post(
  '/ai-providers',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: globalAiSchema }),
  asyncHandler(async (req, res) => {
    const rows = await getRawGlobalAiProviders();
    if (req.body.provider !== 'OLLAMA' && !req.body.apiKey?.trim()) {
      throw new BadRequestError('API key is required for this provider.');
    }
    const nextRows = req.body.isDefault ? rows.map((r) => ({ ...r, isDefault: false })) : [...rows];
    const item: GlobalAiProviderStored = {
      id: crypto.randomUUID(),
      provider: req.body.provider,
      label: req.body.label,
      modelName: req.body.modelName,
      baseUrl: req.body.baseUrl ?? null,
      encryptedApiKey: req.body.apiKey?.trim() ? encryptSecret(req.body.apiKey.trim()) : null,
      isEnabled: req.body.isEnabled,
      isDefault: req.body.isDefault,
      priority: req.body.priority,
      updatedAt: new Date().toISOString(),
    };
    nextRows.push(item);
    await prisma.siteSetting.update({
      where: { id: 'default' },
      data: { globalAiProviders: nextRows as unknown as Prisma.InputJsonValue },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'CREATE_GLOBAL_AI_PROVIDER',
      targetType: 'ai_provider',
      targetId: item.id,
      summary: `Added global AI provider ${item.label} (${item.provider} / ${item.modelName})`,
    });
    res.status(201).json({ success: true, data: { item: sanitizeGlobalAiRow(item) } });
  })
);

router.patch(
  '/ai-providers/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  validateRequest({ body: globalAiSchema.partial() }),
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const rows = await getRawGlobalAiProviders();
    const idx = rows.findIndex((r) => r.id === id);
    if (idx === -1) throw new NotFoundError('AI provider not found');

    const updatedRows = rows.map((r, i) => {
      const clearDef = req.body.isDefault === true && i !== idx;
      if (i !== idx) return clearDef ? { ...r, isDefault: false } : r;
      return {
        ...r,
        ...(req.body.provider !== undefined ? { provider: req.body.provider } : {}),
        ...(req.body.label !== undefined ? { label: req.body.label } : {}),
        ...(req.body.modelName !== undefined ? { modelName: req.body.modelName } : {}),
        ...(req.body.baseUrl !== undefined ? { baseUrl: req.body.baseUrl } : {}),
        ...(req.body.isEnabled !== undefined ? { isEnabled: req.body.isEnabled } : {}),
        ...(req.body.isDefault !== undefined ? { isDefault: req.body.isDefault } : {}),
        ...(req.body.priority !== undefined ? { priority: req.body.priority } : {}),
        ...(req.body.apiKey && req.body.apiKey.trim()
          ? { encryptedApiKey: encryptSecret(req.body.apiKey.trim()) }
          : {}),
        updatedAt: new Date().toISOString(),
      };
    });

    await prisma.siteSetting.update({
      where: { id: 'default' },
      data: { globalAiProviders: updatedRows as unknown as Prisma.InputJsonValue },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'UPDATE_GLOBAL_AI_PROVIDER',
      targetType: 'ai_provider',
      targetId: id,
      summary: `Updated global AI provider ${updatedRows[idx].label}`,
    });
    res.json({ success: true, data: { item: sanitizeGlobalAiRow(updatedRows[idx]) } });
  })
);

router.delete(
  '/ai-providers/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const rows = await getRawGlobalAiProviders();
    const target = rows.find((r) => r.id === id);
    if (!target) throw new NotFoundError('AI provider not found');
    const nextRows = rows.filter((r) => r.id !== id);
    await prisma.siteSetting.update({
      where: { id: 'default' },
      data: { globalAiProviders: nextRows as unknown as Prisma.InputJsonValue },
    });
    await recordAdminAudit({
      admin: req.admin,
      action: 'DELETE_GLOBAL_AI_PROVIDER',
      targetType: 'ai_provider',
      targetId: id,
      summary: `Deleted global AI provider ${target.label}`,
    });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/ai-providers/:id/test',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    const id = paramStr(req);
    const rows = await getRawGlobalAiProviders();
    const target = rows.find((r) => r.id === id);
    if (!target) throw new NotFoundError('AI provider not found');
    let apiKey: string | null = null;
    if (target.encryptedApiKey) {
      apiKey = decryptSecret(target.encryptedApiKey);
    }
    const resp = await callAiProvider({
      creds: {
        provider: target.provider,
        apiKey,
        baseUrl: target.baseUrl ?? null,
        modelName: target.modelName,
      },
      messages: [
        { role: 'system', content: 'Reply concisely with OK and the capital of India.' },
        { role: 'user', content: 'Connection test.' },
      ],
      tools: [],
    });
    res.json({ success: true, data: { ok: true, reply: resp.content.slice(0, 200), usage: resp.usage } });
  })
);

// 9. Audit Logs
router.get(
  '/audit-logs',
  asyncHandler(async (_req, res) => {
    const items = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 });
    res.json({ success: true, data: { items } });
  })
);

export default router;
