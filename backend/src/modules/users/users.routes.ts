import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { UnauthorizedError } from '../../utils/errors';
import { safeTimezone } from '../../utils/timezone';
import subscriptionRoutes from './subscription.routes';
import { ensureUserSubscriptionAndCode } from './subscription.service';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';

const router = Router();
router.use(requireAuth);
router.use('/plan', subscriptionRoutes);

const profileSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  firstName: z.string().trim().max(80).nullable().optional(),
  lastName: z.string().trim().max(80).nullable().optional(),
  phoneNumber: z.string().trim().max(32).nullable().optional(),
  whatsappNumber: z.string().trim().max(32).nullable().optional(),
  avatarColor: z.string().max(24).optional(),
  bio: z.string().max(500).nullable().optional(),
});

const enabledModulesSchema = z.object({
  familyCare: z.boolean().default(true),
  elderCare: z.boolean().default(true),
  childCare: z.boolean().default(true),
  circleCrm: z.boolean().default(true),
  wellness: z.boolean().default(true),
  finance: z.boolean().default(true),
});

const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark']).optional(),
  locale: z.string().max(10).optional(),
  timezone: z.string().max(64).optional(),
  currency: z.string().min(3).max(10).optional(),
  dateFormat: z.string().max(24).optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietHoursStart: z.string().max(8).optional(),
  quietHoursEnd: z.string().max(8).optional(),
  inAppSoundEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  emailAlertsEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  dailySummaryTime: z.string().max(8).optional(),
  enabledModules: enabledModulesSchema.optional(),
});

const onboardingSchema = z.object({
  assistantName: z.string().trim().min(1).max(80).default('Digidoost'),
  assistantStyle: z.enum(['FRIENDLY', 'PROFESSIONAL', 'CONCISE']).default('FRIENDLY'),
  avatarStyle: z.string().max(48).default('orb-indigo'),
  timezone: z.string().max(64).default('Asia/Kolkata'),
  currency: z.string().min(3).max(10).default('INR'),
  locale: z.string().max(10).default('en'),
  theme: z.enum(['light', 'dark']).default('light'),
  starterRoutines: z.boolean().default(true),
  enabledModules: enabledModulesSchema.optional(),
});

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    await ensureUserSubscriptionAndCode(req.user.id);
    const [user, entitlements] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: req.user.id },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          onboardingCompleted: true,
          referralCode: true,
          lastLoginAt: true,
          createdAt: true,
          profile: true,
          preferences: true,
          subscription: true,
          aiPersonas: { where: { isActive: true }, orderBy: { createdAt: 'desc' } },
        },
      }),
      getEffectiveEntitlements(req.user.id),
    ]);
    res.json({ success: true, data: { user: { ...user, entitlements } } });
  })
);

router.patch(
  '/profile',
  validateRequest({ body: profileSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const profile = await prisma.userProfile.upsert({
      where: { userId: req.user.id },
      update: req.body,
      create: {
        userId: req.user.id,
        displayName: req.body.displayName || req.user.email.split('@')[0],
        ...req.body,
      },
    });
    res.json({ success: true, data: { profile } });
  })
);

router.patch(
  '/preferences',
  validateRequest({ body: preferencesSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const payload = { ...req.body };
    if (payload.timezone) payload.timezone = safeTimezone(payload.timezone);
    const preferences = await prisma.userPreference.upsert({
      where: { userId: req.user.id },
      update: payload,
      create: { userId: req.user.id, ...payload },
    });
    res.json({ success: true, data: { preferences } });
  })
);

router.post(
  '/onboarding',
  validateRequest({ body: onboardingSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const tz = safeTimezone(req.body.timezone);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { onboardingCompleted: true } });

      await tx.userPreference.upsert({
        where: { userId },
        update: {
          timezone: tz,
          currency: req.body.currency,
          locale: req.body.locale,
          theme: req.body.theme,
          ...(req.body.enabledModules ? { enabledModules: req.body.enabledModules } : {}),
        },
        create: {
          userId,
          timezone: tz,
          currency: req.body.currency,
          locale: req.body.locale,
          theme: req.body.theme,
          ...(req.body.enabledModules ? { enabledModules: req.body.enabledModules } : {}),
        },
      });

      const activePersona = await tx.aiPersona.findFirst({ where: { userId, isActive: true } });
      if (activePersona) {
        await tx.aiPersona.update({
          where: { id: activePersona.id },
          data: {
            name: req.body.assistantName,
            style: req.body.assistantStyle,
            avatarStyle: req.body.avatarStyle,
          },
        });
      } else {
        await tx.aiPersona.create({
          data: {
            userId,
            name: req.body.assistantName,
            style: req.body.assistantStyle,
            avatarStyle: req.body.avatarStyle,
            isActive: true,
          },
        });
      }

      if (req.body.starterRoutines) {
        const count = await tx.routine.count({ where: { userId } });
        if (count === 0) {
          const days = [0, 1, 2, 3, 4, 5, 6];
          await tx.routine.createMany({
            data: [
              { userId, title: 'Morning Wake & Drink Water', type: 'WAKE', targetTime: '06:30', targetDays: days, targetValue: '1 glass' },
              { userId, title: 'Morning Breakfast', type: 'BREAKFAST', targetTime: '08:30', targetDays: days },
              { userId, title: 'Afternoon Lunch', type: 'LUNCH', targetTime: '13:30', targetDays: days },
              { userId, title: 'Evening Wind Down & Sleep', type: 'SLEEP', targetTime: '22:30', targetDays: days, targetValue: '7-8 hours' },
            ],
          });
        }
      }
    });

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        onboardingCompleted: true,
        profile: true,
        preferences: true,
        aiPersonas: { where: { isActive: true } },
      },
    });
    res.json({ success: true, data: { user } });
  })
);

export default router;
