import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { safeTimezone } from '../../utils/timezone';
import { createReminderRecord } from '../reminders/reminders.service';

const router = Router();
router.use(requireAuth);

const circleContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().max(32).nullable().optional(),
  whatsappNumber: z.string().max(32).nullable().optional(),
  upiId: z.string().max(120).nullable().optional(),
  email: z.string().email().max(255).nullable().optional(),
  relationship: z.string().max(64).nullable().optional(),
  circleGroup: z.enum(['FAMILY', 'FRIEND', 'RELATIVE', 'WORK']).default('FRIEND'),
  birthday: z.string().regex(/^\d{2}-\d{2}$|^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  anniversary: z.string().regex(/^\d{2}-\d{2}$|^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  contactFrequencyDays: z.number().int().min(1).max(365).default(30),
  lastContactedAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

const scheduleGreetingSchema = z.object({
  occasion: z.enum(['BIRTHDAY', 'ANNIVERSARY', 'CHECKIN', 'SOCIAL_POST']).default('CHECKIN'),
  messageText: z.string().trim().min(1).max(1500),
  scheduledAt: z.string().datetime(),
  repeatYearly: z.boolean().default(false),
});

function daysUntilNextMonthDay(mmddOrIso: string | null | undefined, tz: string): number | null {
  if (!mmddOrIso) return null;
  const parts = mmddOrIso.split('-').map((n) => parseInt(n, 10));
  const month = parts.length === 3 ? parts[1] : parts[0];
  const day = parts.length === 3 ? parts[2] : parts[1];
  if (!month || !day) return null;
  const now = DateTime.now().setZone(tz).startOf('day');
  let next = now.set({ month, day });
  if (!next.isValid) return null;
  if (next < now) next = next.plus({ years: 1 });
  return Math.round(next.diff(now, 'days').days);
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const now = Date.now();

    const contacts = await prisma.contact.findMany({
      where: { userId: req.user.id },
      orderBy: [{ name: 'asc' }],
    });

    const enriched = contacts.map((c) => {
      const refDate = c.lastContactedAt || c.createdAt;
      const daysSinceContact = Math.max(0, Math.floor((now - refDate.getTime()) / 86400_000));
      const isOverdueContact = daysSinceContact >= (c.contactFrequencyDays || 30);
      const daysToBirthday = daysUntilNextMonthDay(c.birthday, tz);
      const daysToAnniversary = daysUntilNextMonthDay(c.anniversary, tz);

      return {
        ...c,
        daysSinceContact,
        isOverdueContact,
        daysToBirthday,
        daysToAnniversary,
      };
    });

    const overdueCount = enriched.filter((c) => c.isOverdueContact).length;
    const upcomingEventsCount = enriched.filter(
      (c) =>
        (c.daysToBirthday !== null && c.daysToBirthday <= 30) ||
        (c.daysToAnniversary !== null && c.daysToAnniversary <= 30)
    ).length;

    res.json({
      success: true,
      data: {
        contacts: enriched,
        summary: {
          totalContacts: enriched.length,
          overdueCount,
          upcomingEventsCount,
        },
      },
    });
  })
);

router.post(
  '/contacts',
  validateRequest({ body: circleContactSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const lastContactedAt = req.body.lastContactedAt ? new Date(req.body.lastContactedAt) : new Date();
    const contact = await prisma.contact.upsert({
      where: { userId_name: { userId: req.user.id, name: req.body.name } },
      update: {
        phone: req.body.phone ?? undefined,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || undefined,
        upiId: req.body.upiId ?? undefined,
        email: req.body.email ?? undefined,
        relationship: req.body.relationship ?? undefined,
        circleGroup: req.body.circleGroup,
        birthday: req.body.birthday ?? undefined,
        anniversary: req.body.anniversary ?? undefined,
        contactFrequencyDays: req.body.contactFrequencyDays,
        ...(req.body.lastContactedAt ? { lastContactedAt } : {}),
        notes: req.body.notes ?? undefined,
      },
      create: {
        userId: req.user.id,
        name: req.body.name,
        phone: req.body.phone ?? null,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || null,
        upiId: req.body.upiId ?? null,
        email: req.body.email ?? null,
        relationship: req.body.relationship ?? null,
        circleGroup: req.body.circleGroup,
        birthday: req.body.birthday ?? null,
        anniversary: req.body.anniversary ?? null,
        contactFrequencyDays: req.body.contactFrequencyDays,
        lastContactedAt,
        notes: req.body.notes ?? null,
      },
    });

    res.status(201).json({ success: true, data: { contact } });
  })
);

router.post(
  '/contacts/:id/mark-contacted',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const contact = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!contact) throw new NotFoundError('Contact not found');
    if (contact.userId !== req.user.id) throw new ForbiddenError();

    const updated = await prisma.contact.update({
      where: { id: contact.id },
      data: { lastContactedAt: new Date() },
    });
    res.json({ success: true, data: { contact: updated } });
  })
);

router.post(
  '/contacts/:id/schedule-greeting',
  validateRequest({ body: scheduleGreetingSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const contact = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!contact) throw new NotFoundError('Contact not found');
    if (contact.userId !== req.user.id) throw new ForbiddenError();

    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const reminder = await createReminderRecord({
      userId: req.user.id,
      title: `${req.body.occasion} Greeting: ${contact.name}`,
      description: req.body.messageText,
      category: 'EVENT',
      priority: 'HIGH',
      scheduledAt: new Date(req.body.scheduledAt),
      timezone: tz,
      isRecurring: req.body.repeatYearly,
      frequency: req.body.repeatYearly ? 'YEARLY' : undefined,
      advanceLabel: req.body.occasion,
    });

    res.status(201).json({ success: true, data: { reminder } });
  })
);

export default router;
