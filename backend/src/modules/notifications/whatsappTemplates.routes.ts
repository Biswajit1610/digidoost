import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';

export const PRESET_WHATSAPP_TEMPLATES = [
  {
    name: 'Happy Birthday Wishes',
    category: 'BIRTHDAY',
    body: 'Happy Birthday {{name}}! Wishing you great health, happiness, and a wonderful year ahead.',
    isDefault: true,
  },
  {
    name: 'Happy Anniversary Wishes',
    category: 'ANNIVERSARY',
    body: 'Happy Anniversary {{name}}! Wishing you both endless joy and togetherness.',
    isDefault: true,
  },
  {
    name: 'Happy Puja & Festive Wishes',
    category: 'PUJA',
    body: 'Warm festive wishes to you and your family, {{name}}! May this season bring peace and prosperity.',
    isDefault: true,
  },
  {
    name: 'Friendly Payment Reminder',
    category: 'PAYMENT',
    body: 'Hi {{name}}, sharing a quick friendly reminder regarding our pending balance of ₹{{amount}}. Thank you!',
    isDefault: true,
  },
];

export async function ensureUserWhatsappTemplates(userId: string) {
  const count = await prisma.whatsappTemplate.count({ where: { userId } });
  if (count === 0) {
    await prisma.whatsappTemplate.createMany({
      data: PRESET_WHATSAPP_TEMPLATES.map((t) => ({ userId, ...t })),
    });
  }
}

const router = Router();
router.use(requireAuth);

const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(40).default('CUSTOM'),
  body: z.string().trim().min(1).max(2000),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    await ensureUserWhatsappTemplates(req.user.id);
    const items = await prisma.whatsappTemplate.findMany({
      where: { userId: req.user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/',
  validateRequest({ body: templateSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const template = await prisma.whatsappTemplate.create({
      data: {
        userId: req.user.id,
        name: req.body.name,
        category: req.body.category.toUpperCase(),
        body: req.body.body,
        isDefault: false,
      },
    });
    res.status(201).json({ success: true, data: { template } });
  })
);

router.patch(
  '/:id',
  validateRequest({ body: templateSchema.partial() }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.whatsappTemplate.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Template not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const template = await prisma.whatsappTemplate.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.category !== undefined ? { category: req.body.category.toUpperCase() } : {}),
        ...(req.body.body !== undefined ? { body: req.body.body } : {}),
      },
    });
    res.json({ success: true, data: { template } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.whatsappTemplate.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Template not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.whatsappTemplate.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
