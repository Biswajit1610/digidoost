import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { isSmtpConfigured } from '../../notifications/adapters/email.adapter';
import { isSmsConfigured } from '../../notifications/adapters/sms.adapter';
import { isWhatsAppConfigured } from '../../notifications/adapters/whatsapp.adapter';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  DEFAULT_DASHBOARD_PHRASES,
  DEFAULT_FEATURE_HIGHLIGHTS,
  DEFAULT_HERO_CONFIG,
  DEFAULT_NAV_CONFIG,
  DEFAULT_STARTER_CATEGORIES,
  getDynamicPlansList,
  getPublicActiveAiProviders,
  getSiteSettingsRecord,
  validateCouponForPlan,
} from './siteConfig.service';

const router = Router();

router.get(
  '/site-config',
  asyncHandler(async (_req, res) => {
    const [settings, plans, announcements, aiStatus] = await Promise.all([
      getSiteSettingsRecord(),
      getDynamicPlansList(false),
      prisma.broadcastAnnouncement.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      getPublicActiveAiProviders(),
    ]);

    const now = Date.now();
    const activeAnnouncements = announcements.filter(
      (a) =>
        (!a.startsAt || a.startsAt.getTime() <= now) &&
        (!a.endsAt || a.endsAt.getTime() >= now)
    );

    res.json({
      success: true,
      data: {
        settings: {
          appName: settings.appName,
          appBadge: settings.appBadge,
          tagline: settings.tagline,
          footerText: settings.footerText,
          primaryColor: settings.primaryColor,
          secondaryColor: settings.secondaryColor,
          defaultLocale: settings.defaultLocale,
          defaultTheme: settings.defaultTheme,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          supportWhatsapp: settings.supportWhatsapp,
          upiId: settings.upiId,
          upiPayeeName: settings.upiPayeeName,
          qrNote: settings.qrNote,
          gracePeriodDays: settings.gracePeriodDays,
          globalCommissionRatePct: Number(settings.globalCommissionRatePct),
          allowDirectSelfUpgrade: settings.allowDirectSelfUpgrade,
          maintenanceMode: settings.maintenanceMode,
          maintenanceMessage: settings.maintenanceMessage,
          navConfig: Array.isArray(settings.navConfig) ? settings.navConfig : DEFAULT_NAV_CONFIG,
          uiTextOverrides: settings.uiTextOverrides || { en: {}, bn: {}, hi: {} },
          starterCategories: Array.isArray(settings.starterCategories) ? settings.starterCategories : DEFAULT_STARTER_CATEGORIES,
          dashboardQuickChips: Array.isArray(settings.dashboardQuickChips) ? settings.dashboardQuickChips : [],
          dashboardPhrases: Array.isArray(settings.dashboardPhrases) ? settings.dashboardPhrases : DEFAULT_DASHBOARD_PHRASES,
          featureHighlights: Array.isArray(settings.featureHighlights) ? settings.featureHighlights : DEFAULT_FEATURE_HIGHLIGHTS,
          heroConfig: settings.heroConfig || DEFAULT_HERO_CONFIG,
          aiStatus,
          integrationsStatus: {
            emailConfigured: isSmtpConfigured(),
            whatsappApiConfigured: isWhatsAppConfigured(),
            smsGatewayConfigured: isSmsConfigured(),
            razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
          },
        },
        plans,
        announcements: activeAnnouncements,
      },
    });
  })
);

router.post(
  '/coupons/validate',
  validateRequest({
    body: z.object({
      code: z.string().trim().min(2).max(40),
      planCode: z.string().trim().min(2).max(48),
    }),
  }),
  asyncHandler(async (req, res) => {
    const result = await validateCouponForPlan(req.body.code, req.body.planCode);
    res.json({ success: true, data: result });
  })
);

export default router;
