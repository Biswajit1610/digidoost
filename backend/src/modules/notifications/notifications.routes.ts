import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { isSmtpConfigured } from '../../notifications/adapters/email.adapter';
import { isPushConfigured } from '../../notifications/adapters/push.adapter';
import { isSmsConfigured } from '../../notifications/adapters/sms.adapter';
import { isWhatsAppConfigured } from '../../notifications/adapters/whatsapp.adapter';
import { dispatchUserNotification } from '../../notifications/dispatcher';
import { asyncHandler } from '../../utils/asyncHandler';
import { UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';

const router = Router();
router.use(requireAuth);

const pushSubSchema = z.object({
  endpoint: z.string().url().max(500),
  keys: z.object({
    p256dh: z.string().min(10).max(255),
    auth: z.string().min(10).max(255),
  }),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      prisma.notification.count({ where: { userId: req.user.id, isRead: false } }),
    ]);
    res.json({ success: true, data: { items, unreadCount } });
  })
);

router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    await prisma.notification.updateMany({
      where: { id: paramStr(req), userId: req.user.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ success: true, data: { read: true } });
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    await prisma.notification.updateMany({
      where: { userId: req.user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ success: true, data: { allRead: true } });
  })
);

router.delete(
  '/clear',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'read';
    const result = await prisma.notification.deleteMany({
      where: scope === 'all' ? { userId: req.user.id } : { userId: req.user.id, isRead: true },
    });
    res.json({ success: true, data: { deletedCount: result.count } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await prisma.notification.deleteMany({
      where: { id: paramStr(req), userId: req.user.id },
    });
    res.json({ success: true, data: { deleted: result.count > 0 } });
  })
);

router.get(
  '/deliveries',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.notificationDelivery.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    res.json({ success: true, data: { items } });
  })
);

router.get(
  '/channels-status',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const [subCount, user] = await Promise.all([
      prisma.pushSubscription.count({ where: { userId: req.user.id, isActive: true } }),
      prisma.user.findUnique({
        where: { id: req.user.id },
        include: { profile: true, preferences: true },
      }),
    ]);

    res.json({
      success: true,
      data: {
        vapidPublicKey: env.VAPID_PUBLIC_KEY || null,
        channels: {
          IN_APP: { configured: true, activeSubscriptions: 1 },
          WEB_PUSH: { configured: isPushConfigured(), activeSubscriptions: subCount },
          EMAIL: { configured: isSmtpConfigured(), destination: user?.email },
          WHATSAPP: {
            configured: isWhatsAppConfigured(),
            destination: user?.profile?.whatsappNumber || user?.profile?.phoneNumber || null,
          },
          SMS: {
            configured: isSmsConfigured(),
            provider: env.SMS_PROVIDER,
            destination: user?.profile?.phoneNumber || null,
          },
        },
      },
    });
  })
);

router.post(
  '/push-subscriptions',
  validateRequest({ body: pushSubSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const sub = await prisma.pushSubscription.upsert({
      where: { endpoint: req.body.endpoint },
      update: {
        userId: req.user.id,
        p256dh: req.body.keys.p256dh,
        auth: req.body.keys.auth,
        userAgent: req.headers['user-agent']?.slice(0, 250),
        isActive: true,
      },
      create: {
        userId: req.user.id,
        endpoint: req.body.endpoint,
        p256dh: req.body.keys.p256dh,
        auth: req.body.keys.auth,
        userAgent: req.headers['user-agent']?.slice(0, 250),
      },
    });
    res.status(201).json({ success: true, data: { subscription: sub } });
  })
);

router.post(
  '/test',
  validateRequest({ body: z.object({ channel: z.enum(['IN_APP', 'WEB_PUSH', 'EMAIL', 'WHATSAPP', 'SMS']).default('IN_APP') }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await dispatchUserNotification({
      userId: req.user.id,
      type: 'SYSTEM',
      title: 'Digidoost Test Notification',
      body: `Verifying test delivery channel (${req.body.channel}).`,
      actionUrl: '/settings',
      channels: [req.body.channel],
      bypassQuietHours: true,
    });
    res.json({ success: true, data: result });
  })
);

export default router;
