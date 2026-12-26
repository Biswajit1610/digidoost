import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { paramStr } from '../../utils/request';

const router = Router();

const tapSchema = z.object({
  itemId: z.string().uuid(),
  status: z.enum(['COMPLETED', 'SKIPPED']).default('COMPLETED'),
  channel: z.enum(['ZERO_UI_WEB', 'WHATSAPP', 'SMS']).default('ZERO_UI_WEB'),
});

// Public login-free endpoint strictly scoped by cryptographically random zeroUiToken
router.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const token = paramStr(req, 'token');
    const profile = await prisma.familyCareProfile.findUnique({
      where: { zeroUiToken: token },
      include: {
        careItems: {
          orderBy: [{ status: 'asc' }, { scheduleTime: 'asc' }],
        },
      },
    });

    if (!profile || !profile.zeroUiEnabled) {
      throw new NotFoundError('Care link not found or disabled');
    }

    res.json({
      success: true,
      data: {
        elderName: profile.name,
        roleType: profile.roleType,
        emergencySosPhone: profile.emergencySosPhone || profile.phone || null,
        items: profile.careItems.map((it) => ({
          id: it.id,
          itemType: it.itemType,
          title: it.title,
          scheduleTime: it.scheduleTime,
          status: it.status,
          lastTakenAt: it.lastTakenAt,
        })),
      },
    });
  })
);

router.post(
  '/:token/tap',
  validateRequest({ body: tapSchema }),
  asyncHandler(async (req, res) => {
    const token = paramStr(req, 'token');
    const profile = await prisma.familyCareProfile.findUnique({ where: { zeroUiToken: token } });
    if (!profile || !profile.zeroUiEnabled) {
      throw new NotFoundError('Care link not found or disabled');
    }

    const item = await prisma.familyCareItem.findUnique({ where: { id: req.body.itemId } });
    if (!item || item.profileId !== profile.id) {
      throw new ForbiddenError('Care item does not belong to this Care link');
    }

    const updated = await prisma.familyCareItem.update({
      where: { id: item.id },
      data: {
        status: req.body.status,
        lastTakenAt: req.body.status === 'COMPLETED' ? new Date() : item.lastTakenAt,
        lastTapChannel: req.body.channel,
      },
    });

    await prisma.notification.create({
      data: {
        userId: profile.userId,
        type: 'REMINDER',
        title: `${profile.name}: ${item.title} (${req.body.status})`,
        body: `Confirmed via Zero-UI One-Tap (${req.body.channel}).`,
        actionUrl: '/family-care',
      },
    });

    res.json({ success: true, data: { item: updated } });
  })
);

export default router;
