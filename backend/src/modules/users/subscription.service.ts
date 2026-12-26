import { SubscriptionPlan } from '@prisma/client';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { isSmtpConfigured } from '../../notifications/adapters/email.adapter';
import { isSmsConfigured } from '../../notifications/adapters/sms.adapter';
import { isWhatsAppConfigured } from '../../notifications/adapters/whatsapp.adapter';
import { hashPassword } from '../../utils/crypto';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import {
  getDynamicPlansList,
  getEffectiveEntitlements,
  getSiteSettingsRecord,
  validateCouponForPlan,
} from '../admin/siteConfig.service';

export interface PlanDefinition {
  code: SubscriptionPlan;
  name: string;
  priceInr: number;
  maxAlarmDates: number;
  durationYears: number | null;
  durationLabel: string;
  highlights: string[];
}

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    code: 'TRIAL',
    name: '30-Day Free Trial',
    priceInr: 0,
    maxAlarmDates: 2,
    durationYears: null,
    durationLabel: '30 Days Free',
    highlights: [
      'Up to 2 alarm date slots per event',
      'Full daily khata, medicine & notes access',
      'No commission eligibility until upgraded',
    ],
  },
  {
    code: 'BASIC_3Y',
    name: 'Basic 3-Year Plan',
    priceInr: 1000,
    maxAlarmDates: 3,
    durationYears: 3,
    durationLabel: 'One-time • 3 Years',
    highlights: [
      'Up to 3 advance/event alarm dates per reminder',
      'Eligible for referral partner commissions (once paid)',
      'Receipt gallery + WhatsApp templates included',
    ],
  },
  {
    code: 'STANDARD_7Y',
    name: 'Standard 7-Year Plan',
    priceInr: 2000,
    maxAlarmDates: 5,
    durationYears: 7,
    durationLabel: 'One-time • 7 Years',
    highlights: [
      'Up to 5 advance/event alarm dates per reminder',
      'Eligible for referral partner commissions (once paid)',
      'Full priority updates & backup export',
    ],
  },
  {
    code: 'UNLIMITED_LIFETIME',
    name: 'Unlimited Lifetime Plan',
    priceInr: 3000,
    maxAlarmDates: 7,
    durationYears: null,
    durationLabel: 'One-time • Lifetime',
    highlights: [
      'Up to 7 advance/event alarm dates per reminder',
      'Lifetime updates & permanent feature access',
      'Full referral partner earnings unlocked',
    ],
  },
];

function mapPlanCodeToEnum(code: string): SubscriptionPlan {
  if (code === 'TRIAL') return 'TRIAL';
  if (code === 'BASIC_3Y') return 'BASIC_3Y';
  if (code === 'STANDARD_7Y') return 'STANDARD_7Y';
  if (code === 'UNLIMITED_LIFETIME') return 'UNLIMITED_LIFETIME';
  return 'STANDARD_7Y';
}

export function getPlanDefinition(plan: SubscriptionPlan): PlanDefinition {
  return PLAN_CATALOG.find((p) => p.code === plan) || PLAN_CATALOG[0];
}

export function generateReferralCode(seedName?: string): string {
  const prefix = (seedName || 'DG')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 5)
    .padEnd(2, 'X');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `DG-${prefix}${suffix}`;
}

export async function ensureUserSubscriptionAndCode(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true, subscription: true },
  });
  if (!user) throw new NotFoundError('User not found');

  let referralCode = user.referralCode;
  if (!referralCode) {
    referralCode = generateReferralCode(user.profile?.firstName || user.email.split('@')[0]);
    try {
      await prisma.user.update({ where: { id: userId }, data: { referralCode } });
    } catch {
      referralCode = generateReferralCode();
      await prisma.user.update({ where: { id: userId }, data: { referralCode } });
    }
  }

  let sub = user.subscription;
  if (!sub) {
    const trialEndsAt = new Date(Date.now() + 30 * 86400_000);
    sub = await prisma.userSubscription.create({
      data: {
        userId,
        plan: 'TRIAL',
        status: 'ACTIVE',
        maxAlarmDates: 2,
        priceInr: toPrismaDecimal(0),
        trialEndsAt,
      },
    });
  }

  return { subscription: sub, referralCode };
}

export async function getUserMaxAlarmDates(userId: string): Promise<number> {
  await ensureUserSubscriptionAndCode(userId);
  const ent = await getEffectiveEntitlements(userId);
  return ent.maxAlarmDates || 2;
}

export async function getPlanAndReferralSummary(userId: string) {
  const { subscription, referralCode } = await ensureUserSubscriptionAndCode(userId);

  const [downlines, commissions, userMeta, settings, plans, entitlements, payments, rawAnnouncements] = await Promise.all([
    prisma.user.findMany({
      where: { referredByUserId: userId },
      select: {
        id: true,
        email: true,
        createdAt: true,
        profile: { select: { displayName: true } },
        subscription: { select: { plan: true, planCode: true, status: true, paidAt: true, priceInr: true, expiresAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.referralCommission.findMany({
      where: { uplineUserId: userId },
      include: {
        downlineUser: {
          select: { email: true, profile: { select: { displayName: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        referredBy: { select: { id: true, email: true, referralCode: true, profile: { select: { displayName: true } } } },
      },
    }),
    getSiteSettingsRecord(),
    getDynamicPlansList(false),
    getEffectiveEntitlements(userId),
    prisma.subscriptionPayment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.broadcastAnnouncement.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
  ]);

  let earnedTotal = toDecimal(0);
  let forfeitedTotal = toDecimal(0);
  for (const c of commissions) {
    if (c.status === 'EARNED') earnedTotal = earnedTotal.plus(toDecimal(c.commissionAmount));
    else forfeitedTotal = forfeitedTotal.plus(toDecimal(c.planAmount));
  }

  const now = new Date();
  const isPaid = entitlements.isPaid;
  const trialDaysLeft = isPaid
    ? 0
    : Math.max(0, Math.ceil((subscription.trialEndsAt.getTime() - now.getTime()) / 86400_000));
  const isTrialExpired = !isPaid && subscription.trialEndsAt.getTime() < now.getTime();

  const audienceMatches = (aud: string) => {
    if (aud === 'ALL') return true;
    if (aud === 'TRIAL') return !isPaid && !entitlements.isExpired;
    if (aud === 'PAID') return isPaid && !entitlements.isExpired;
    if (aud === 'EXPIRED') return entitlements.isExpired;
    return true;
  };
  const announcements = rawAnnouncements.filter(
    (a) =>
      (!a.startsAt || a.startsAt.getTime() <= now.getTime()) &&
      (!a.endsAt || a.endsAt.getTime() >= now.getTime()) &&
      audienceMatches(a.targetAudience)
  );

  return {
    subscription: {
      ...subscription,
      planCode: entitlements.planCode,
      planName: entitlements.planName,
      priceInr: formatDecimalFixed(subscription.priceInr, 2),
      maxAlarmDates: entitlements.maxAlarmDates,
      isPaid,
      isTrialExpired,
      trialDaysLeft,
      isExpired: entitlements.isExpired,
      inGracePeriod: entitlements.inGracePeriod,
      isReadOnly: entitlements.isReadOnly,
      daysLeft: entitlements.daysLeft,
    },
    entitlements,
    referralCode,
    referredBy: userMeta?.referredBy || null,
    commissionRatePct: entitlements.commissionRatePct,
    summary: {
      totalPartners: downlines.length,
      paidPartners: downlines.filter((d) => Boolean(d.subscription?.paidAt)).length,
      earnedCommissionInr: formatDecimalFixed(earnedTotal, 2),
      forfeitedBaseInr: formatDecimalFixed(forfeitedTotal, 2),
    },
    partners: downlines.map((d) => ({
      id: d.id,
      email: d.email,
      displayName: d.profile?.displayName || d.email,
      plan: d.subscription?.planCode || d.subscription?.plan || 'TRIAL',
      isPaid: Boolean(d.subscription?.paidAt && d.subscription.planCode !== 'TRIAL' && d.subscription.plan !== 'TRIAL'),
      paidAt: d.subscription?.paidAt || null,
      createdAt: d.createdAt,
    })),
    commissions: commissions.map((c) => ({
      ...c,
      planAmount: formatDecimalFixed(c.planAmount, 2),
      commissionRate: formatDecimalFixed(c.commissionRate, 2),
      commissionAmount: formatDecimalFixed(c.commissionAmount, 2),
      downlineName: c.downlineUser.profile?.displayName || c.downlineUser.email,
    })),
    payments: payments.map((p) => ({
      ...p,
      originalAmount: formatDecimalFixed(p.originalAmount, 2),
      discountAmount: formatDecimalFixed(p.discountAmount, 2),
      finalAmount: formatDecimalFixed(p.finalAmount, 2),
    })),
    announcements,
    sitePaymentInfo: {
      upiId: settings.upiId,
      upiPayeeName: settings.upiPayeeName,
      qrNote: settings.qrNote,
      allowDirectSelfUpgrade: settings.allowDirectSelfUpgrade,
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      gracePeriodDays: settings.gracePeriodDays,
      emailConfigured: isSmtpConfigured(),
      whatsappApiConfigured: isWhatsAppConfigured(),
      smsGatewayConfigured: isSmsConfigured(),
    },
    plans,
  };
}

export async function submitPaymentRequest(input: {
  userId: string;
  planCode: string;
  couponCode?: string | null;
  paymentMethod: 'UPI' | 'BANK_TRANSFER' | 'CASH' | 'RAZORPAY';
  utrReference: string;
  attachmentId?: string | null;
}) {
  await ensureUserSubscriptionAndCode(input.userId);
  const plans = await getDynamicPlansList(false);
  const planCode = input.planCode.trim().toUpperCase();
  const plan = plans.find((p) => p.code === planCode);
  if (!plan || plan.isTrial) {
    throw new BadRequestError('Please select a valid active paid subscription plan.');
  }

  let originalAmount = toDecimal(plan.priceInr);
  let discountAmount = toDecimal(0);
  let finalAmount = originalAmount;
  let appliedCouponCode: string | null = null;

  if (input.couponCode && input.couponCode.trim().length > 0) {
    const check = await validateCouponForPlan(input.couponCode, plan.code);
    if (!check.valid) {
      throw new BadRequestError(check.reason || 'Invalid coupon code.');
    }
    appliedCouponCode = check.code || null;
    originalAmount = toDecimal(check.originalAmount || plan.priceInr);
    discountAmount = toDecimal(check.discountAmount || 0);
    finalAmount = toDecimal(check.finalAmount || plan.priceInr);
  }

  if (input.attachmentId) {
    const att = await prisma.attachment.findUnique({ where: { id: input.attachmentId } });
    if (!att || att.userId !== input.userId) {
      throw new BadRequestError('Invalid payment screenshot attachment.');
    }
  }

  const payment = await prisma.subscriptionPayment.create({
    data: {
      userId: input.userId,
      planCode: plan.code,
      planName: plan.name,
      originalAmount: toPrismaDecimal(originalAmount),
      couponCode: appliedCouponCode,
      discountAmount: toPrismaDecimal(discountAmount),
      finalAmount: toPrismaDecimal(finalAmount),
      paymentMethod: input.paymentMethod,
      utrReference: input.utrReference.trim(),
      attachmentId: input.attachmentId ?? null,
      status: 'PENDING_APPROVAL',
    },
  });

  await prisma.notification.create({
    data: {
      userId: input.userId,
      type: 'SYSTEM',
      title: `Payment Submitted: ${plan.name}`,
      body: `UTR ${payment.utrReference} for Rs ${formatDecimalFixed(finalAmount, 2)} is awaiting admin verification.`,
      actionUrl: '/settings',
    },
  });

  return {
    ...payment,
    originalAmount: formatDecimalFixed(payment.originalAmount, 2),
    discountAmount: formatDecimalFixed(payment.discountAmount, 2),
    finalAmount: formatDecimalFixed(payment.finalAmount, 2),
  };
}

export async function activateUserPlanInternal(input: {
  userId: string;
  planCode: string;
  paidAmountInr?: number;
}) {
  const [plans, settings] = await Promise.all([getDynamicPlansList(true), getSiteSettingsRecord()]);
  const targetCode = input.planCode.trim().toUpperCase();
  const planDef = plans.find((p) => p.code === targetCode);
  if (!planDef) {
    throw new NotFoundError(`Subscription plan '${targetCode}' not found.`);
  }
  if (planDef.isTrial) {
    throw new BadRequestError('Cannot activate a trial plan as a paid purchase.');
  }

  await ensureUserSubscriptionAndCode(input.userId);
  const now = new Date();
  let expiresAt: Date | null = null;
  if (!planDef.isLifetime) {
    const months = planDef.durationMonths && planDef.durationMonths > 0 ? planDef.durationMonths : 12;
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    d.setUTCMonth(d.getUTCMonth() + months);
    expiresAt = d;
  }

  const collectedAmount = input.paidAmountInr !== undefined ? input.paidAmountInr : planDef.priceInr;
  const planEnum = mapPlanCodeToEnum(planDef.code);
  const commissionRatePct =
    planDef.commissionRatePct > 0 ? planDef.commissionRatePct : Number(settings.globalCommissionRatePct ?? 15);

  const result = await prisma.$transaction(async (tx) => {
    const existingSub = await tx.userSubscription.findUnique({ where: { userId: input.userId } });
    const paidAt = existingSub?.paidAt ?? now;

    const updatedSub = await tx.userSubscription.update({
      where: { userId: input.userId },
      data: {
        plan: planEnum,
        planCode: planDef.code,
        status: 'ACTIVE',
        maxAlarmDates: planDef.maxAlarmDates,
        priceInr: toPrismaDecimal(collectedAmount),
        paidAt,
        expiresAt,
      },
    });

    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, referredByUserId: true },
    });

    let referralEvent: { status: 'EARNED' | 'FORFEITED_UPLINE_UNPAID'; commissionAmount: string; reason: string } | null = null;

    if (user?.referredByUserId) {
      const uplineSub = await tx.userSubscription.findUnique({
        where: { userId: user.referredByUserId },
      });

      // Strict Business Rule: If upline has NOT paid BEFORE downline pays, upline loses commission for this payment
      const uplineAlreadyPaid = Boolean(
        uplineSub &&
          uplineSub.paidAt &&
          uplineSub.planCode !== 'TRIAL' &&
          uplineSub.plan !== 'TRIAL' &&
          (!uplineSub.expiresAt || uplineSub.expiresAt.getTime() > now.getTime())
      );

      if (uplineAlreadyPaid) {
        const commAmt = toDecimal(collectedAmount).times(commissionRatePct).div(100);
        const created = await tx.referralCommission.create({
          data: {
            uplineUserId: user.referredByUserId,
            downlineUserId: input.userId,
            downlinePlan: planEnum,
            planCode: planDef.code,
            planAmount: toPrismaDecimal(collectedAmount),
            commissionRate: toPrismaDecimal(commissionRatePct),
            commissionAmount: toPrismaDecimal(commAmt),
            status: 'EARNED',
            payoutStatus: 'PENDING',
            reason: `Upline held an active paid plan before downline purchased ${planDef.name}.`,
          },
        });
        referralEvent = {
          status: 'EARNED',
          commissionAmount: formatDecimalFixed(created.commissionAmount, 2),
          reason: created.reason,
        };
      } else {
        const created = await tx.referralCommission.create({
          data: {
            uplineUserId: user.referredByUserId,
            downlineUserId: input.userId,
            downlinePlan: planEnum,
            planCode: planDef.code,
            planAmount: toPrismaDecimal(collectedAmount),
            commissionRate: toPrismaDecimal(0),
            commissionAmount: toPrismaDecimal(0),
            status: 'FORFEITED_UPLINE_UNPAID',
            payoutStatus: 'PENDING',
            reason: `Forfeited: Upline remained on unpaid Trial when downline purchased ${planDef.name}.`,
          },
        });
        referralEvent = {
          status: 'FORFEITED_UPLINE_UNPAID',
          commissionAmount: '0.00',
          reason: created.reason,
        };
      }
    }

    return { updatedSub, referralEvent };
  });

  return result;
}

export async function upgradeUserPlan(userId: string, planCode: string) {
  return activateUserPlanInternal({ userId, planCode });
}

export async function registerPartnerForUser(
  uplineUserId: string,
  input: { displayName: string; email: string; password: string }
) {
  await ensureUserSubscriptionAndCode(uplineUserId);
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError('A Digidoost user with this email already exists.');
  }

  const passwordHash = await hashPassword(input.password);
  const created = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        email,
        passwordHash,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        onboardingCompleted: true,
        referredByUserId: uplineUserId,
        referralCode: generateReferralCode(input.displayName),
        profile: {
          create: {
            displayName: input.displayName.trim(),
            firstName: input.displayName.trim().split(/\s+/)[0] || null,
          },
        },
        preferences: {
          create: { locale: 'en', timezone: 'Asia/Kolkata', currency: 'INR', theme: 'light' },
        },
        subscription: {
          create: {
            plan: 'TRIAL',
            status: 'ACTIVE',
            maxAlarmDates: 2,
            priceInr: toPrismaDecimal(0),
            trialEndsAt: new Date(Date.now() + 30 * 86400_000),
          },
        },
      },
      select: { id: true, email: true, referralCode: true, createdAt: true },
    });
    return u;
  });

  return created;
}
