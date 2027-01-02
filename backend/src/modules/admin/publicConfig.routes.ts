import fs from 'fs';
import path from 'path';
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

router.get(
  '/app-version',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    const otaMetaPath = path.resolve(process.cwd(), 'ota', 'web-bundle.json');
    const releaseMetaPath = path.resolve(process.cwd(), 'uploads', 'app-release.json');
    const apkPath = path.resolve(process.cwd(), 'uploads', 'digidoost.apk');

    let otaMeta: {
      webVersion?: string;
      builtAt?: string;
      appVersion?: string;
      sha256?: string;
      sizeBytes?: number;
    } = {};
    try {
      if (fs.existsSync(otaMetaPath)) {
        otaMeta = JSON.parse(fs.readFileSync(otaMetaPath, 'utf8'));
      }
    } catch {
      otaMeta = {};
    }

    let releaseMeta: {
      versionCode?: number;
      versionName?: string;
      releaseNotesEn?: string;
      releaseNotesBn?: string;
      releaseNotesHi?: string;
      forceUpdate?: boolean;
    } = {};
    try {
      if (fs.existsSync(releaseMetaPath)) {
        releaseMeta = JSON.parse(fs.readFileSync(releaseMetaPath, 'utf8'));
      }
    } catch {
      releaseMeta = {};
    }

    let apkSizeBytes = 0;
    try {
      if (fs.existsSync(apkPath)) {
        apkSizeBytes = fs.statSync(apkPath).size;
      }
    } catch {
      apkSizeBytes = 0;
    }

    const versionCode = Number(releaseMeta.versionCode) || 7;
    const versionName = String(releaseMeta.versionName || otaMeta.appVersion || '1.6');
    const webVersion = String(otaMeta.webVersion || `${versionName}.0`);

    res.json({
      success: true,
      data: {
        versionCode,
        versionName,
        webVersion,
        builtAt: otaMeta.builtAt || null,
        webBundleUrl: fs.existsSync(path.resolve(process.cwd(), 'ota', 'web-bundle.zip'))
          ? '/downloads/web-bundle.zip'
          : null,
        webBundleSha256: otaMeta.sha256 || '',
        webBundleSizeBytes: Number(otaMeta.sizeBytes) || 0,
        apkUrl: '/downloads/digidoost.apk',
        apkSizeBytes,
        releaseNotesEn:
          releaseMeta.releaseNotesEn ||
          'Voice alarms now speak your exact message after "reminder" (1 minute to 1 month+), save a clean Alarm Note, and wait until you finish speaking.',
        releaseNotesBn:
          releaseMeta.releaseNotesBn ||
          'ভয়েস অ্যালার্মে "রিমাইন্ডার" বলার পর যে মেসেজ বলবেন, বাজার সময় ঠিক সেটাই মুখে বলবে (১ মিনিট থেকে ১ মাস+ সাপোর্ট), নোট হিসেবে লিখবে এবং কথা শেষ না হওয়া পর্যন্ত নিজে থেকে সাবমিট হবে না।',
        releaseNotesHi:
          releaseMeta.releaseNotesHi ||
          'वॉइस अलार्म में "रिमाइंडर" बोलने के बाद जो संदेश बोलेंगे, बजने पर वही बोलकर सुनाएगा (1 मिनट से 1 महीने+ सपोर्ट), नोट में लिखेगा और बोलना खत्म किए बिना ऑटो-सेव नहीं होगा।',
        forceUpdate: Boolean(releaseMeta.forceUpdate),
      },
    });
  })
);

export default router;
