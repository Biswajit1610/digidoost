import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { withIdempotency } from '../../middleware/idempotency';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { getSiteSettingsRecord } from '../admin/siteConfig.service';
import * as subService from './subscription.service';

const router = Router();
router.use(requireAuth);

const upgradeSchema = z
  .object({
    plan: z.string().trim().min(2).max(48).optional(),
    planCode: z.string().trim().min(2).max(48).optional(),
  })
  .refine((v) => Boolean(v.plan || v.planCode), { message: 'plan or planCode is required' });

const paymentRequestSchema = z.object({
  planCode: z.string().trim().min(2).max(48),
  couponCode: z.string().trim().max(40).nullable().optional(),
  paymentMethod: z.enum(['UPI', 'BANK_TRANSFER', 'CASH', 'RAZORPAY']).default('UPI'),
  utrReference: z.string().trim().min(4).max(120),
  attachmentId: z.string().uuid().nullable().optional(),
});

const partnerSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128).default('PartnerPass123!'),
});

const applyCodeSchema = z.object({
  referralCode: z.string().trim().min(4).max(24),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const summary = await subService.getPlanAndReferralSummary(req.user.id);
    res.json({ success: true, data: summary });
  })
);

router.post(
  '/payment-request',
  withIdempotency('payment-request'),
  validateRequest({ body: paymentRequestSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const payment = await subService.submitPaymentRequest({
      userId: req.user.id,
      planCode: req.body.planCode,
      couponCode: req.body.couponCode ?? null,
      paymentMethod: req.body.paymentMethod,
      utrReference: req.body.utrReference,
      attachmentId: req.body.attachmentId ?? null,
    });
    const full = await subService.getPlanAndReferralSummary(req.user.id);
    res.status(201).json({ success: true, data: { payment, ...full } });
  })
);

router.post(
  '/upgrade',
  withIdempotency('plan-upgrade'),
  validateRequest({ body: upgradeSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const settings = await getSiteSettingsRecord();
    if (!settings.allowDirectSelfUpgrade) {
      throw new ForbiddenError(
        'Direct self-upgrade is disabled. Please submit a UPI payment request with your UTR reference for admin approval.'
      );
    }
    const targetCode = (req.body.planCode || req.body.plan || '').trim().toUpperCase();
    const outcome = await subService.upgradeUserPlan(req.user.id, targetCode);
    const full = await subService.getPlanAndReferralSummary(req.user.id);
    res.json({
      success: true,
      data: {
        ...full,
        lastUpgradeReferralOutcome: outcome.referralEvent,
      },
    });
  })
);

router.post(
  '/apply-referral',
  validateRequest({ body: applyCodeSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } });
    if (me.referredByUserId) {
      throw new BadRequestError('Referral sponsor is already linked to this account.');
    }
    const sponsor = await prisma.user.findUnique({
      where: { referralCode: req.body.referralCode.trim().toUpperCase() },
    });
    if (!sponsor) throw new NotFoundError('Invalid referral code');
    if (sponsor.id === req.user.id) throw new BadRequestError('Cannot apply your own referral code.');

    await prisma.user.update({ where: { id: req.user.id }, data: { referredByUserId: sponsor.id } });
    const full = await subService.getPlanAndReferralSummary(req.user.id);
    res.json({ success: true, data: full });
  })
);

router.post(
  '/referrals',
  validateRequest({ body: partnerSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const partner = await subService.registerPartnerForUser(req.user.id, req.body);
    const full = await subService.getPlanAndReferralSummary(req.user.id);
    res.status(201).json({ success: true, data: { partner, ...full } });
  })
);

router.post(
  '/referrals/:partnerId/activate',
  withIdempotency('partner-activate'),
  validateRequest({ body: upgradeSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const settings = await getSiteSettingsRecord();
    if (!settings.allowDirectSelfUpgrade) {
      throw new ForbiddenError(
        'Direct partner activation is disabled. Submit a payment request for admin verification.'
      );
    }
    const partnerId = paramStr(req, 'partnerId');
    const partner = await prisma.user.findUnique({ where: { id: partnerId } });
    if (!partner) throw new NotFoundError('Partner user not found');
    if (partner.referredByUserId !== req.user.id) {
      throw new ForbiddenError('You can only activate a partner you directly referred.');
    }
    const targetCode = (req.body.planCode || req.body.plan || '').trim().toUpperCase();
    const outcome = await subService.upgradeUserPlan(partner.id, targetCode);
    const full = await subService.getPlanAndReferralSummary(req.user.id);
    res.json({
      success: true,
      data: {
        ...full,
        commissionOutcome: outcome.referralEvent,
      },
    });
  })
);

export default router;
