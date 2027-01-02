import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { safeTimezone } from '../../utils/timezone';
import { createReminderRecord } from '../reminders/reminders.service';

const router = Router();
router.use(requireAuth);

export const BUILTIN_CIRCLE_GROUPS = [
  { code: 'FAMILY', name: 'Family', defaultFrequencyDays: 15, sortOrder: 1 },
  { code: 'FRIEND', name: 'Friend', defaultFrequencyDays: 15, sortOrder: 2 },
  { code: 'BUSINESS', name: 'Business', defaultFrequencyDays: 15, sortOrder: 3 },
  { code: 'OTHERS', name: 'Others', defaultFrequencyDays: 30, sortOrder: 4 },
] as const;

export function normalizeCircleGroupCode(raw: string | undefined | null): string {
  const upper = (raw || 'FRIEND').trim().toUpperCase();
  if (upper === 'WORK') return 'BUSINESS';
  if (upper === 'RELATIVE') return 'OTHERS';
  return upper;
}

export async function ensureUserCircleGroups(userId: string) {
  const existing = await prisma.circleGroup.findMany({
    where: { userId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  if (existing.length > 0) return existing;

  for (const g of BUILTIN_CIRCLE_GROUPS) {
    await prisma.circleGroup.upsert({
      where: { userId_code: { userId, code: g.code } },
      update: {},
      create: {
        userId,
        code: g.code,
        name: g.name,
        defaultFrequencyDays: g.defaultFrequencyDays,
        isDefault: true,
        sortOrder: g.sortOrder,
      },
    });
  }
  return prisma.circleGroup.findMany({
    where: { userId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
}

const circleGroupCreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  defaultFrequencyDays: z.number().int().min(1).max(365).default(15),
});

const circleGroupUpdateSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  defaultFrequencyDays: z.number().int().min(1).max(365).optional(),
});

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const circleContactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.preprocess(emptyToNull, z.string().trim().max(32).nullable().optional()),
  whatsappNumber: z.preprocess(emptyToNull, z.string().trim().max(32).nullable().optional()),
  upiId: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  email: z.preprocess(emptyToNull, z.string().trim().email().max(255).nullable().optional()),
  relationship: z.preprocess(emptyToNull, z.string().trim().max(64).nullable().optional()),
  circleGroup: z.string().trim().min(1).max(64).default('FRIEND'),
  birthday: z.preprocess(emptyToNull, z.string().regex(/^\d{2}-\d{2}$|^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  anniversary: z.preprocess(emptyToNull, z.string().regex(/^\d{2}-\d{2}$|^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  contactFrequencyDays: z.number().int().min(1).max(365).optional(),
  lastContactedAt: z.string().datetime().nullable().optional(),
  notes: z.preprocess(emptyToNull, z.string().max(1000).nullable().optional()),
});

const circleContactPatchSchema = circleContactSchema.partial();

const scheduleGreetingSchema = z.object({
  occasion: z.enum(['BIRTHDAY', 'ANNIVERSARY', 'CHECKIN', 'SOCIAL_POST']).default('CHECKIN'),
  messageText: z.string().trim().min(1).max(1500),
  scheduledAt: z.string().datetime(),
  repeatYearly: z.boolean().default(false),
});

const logInteractionSchema = z.object({
  channel: z.enum(['CALL', 'WHATSAPP', 'SMS', 'MANUAL']),
  note: z.string().trim().max(255).nullable().optional(),
});

const bulkContactsSchema = z.object({
  circleGroup: z.string().trim().min(1).max(64).default('FRIEND'),
  overwriteGroup: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        name: z.preprocess((v) => (v == null ? '' : String(v)), z.string().max(500)).optional().default(''),
        phone: z.preprocess((v) => (v == null ? null : String(v)), z.string().max(200).nullable()).optional(),
        email: z.preprocess((v) => (v == null ? null : String(v)), z.string().max(500).nullable()).optional(),
      })
    )
    .min(1)
    .max(500),
});

const assignGroupMembersSchema = z.object({
  contactIds: z.array(z.string().uuid()).max(5000),
  applyGroupFrequency: z.boolean().default(true),
  syncMembers: z.boolean().default(true),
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
  '/groups',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const groups = await ensureUserCircleGroups(req.user.id);
    res.json({ success: true, data: { items: groups } });
  })
);

router.post(
  '/groups',
  validateRequest({ body: circleGroupCreateSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await ensureUserCircleGroups(req.user.id);
    const slugBase = req.body.name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    const code = `${slugBase || 'GROUP'}_${Date.now().toString(36).slice(-4).toUpperCase()}`;

    const group = await prisma.circleGroup.create({
      data: {
        userId: req.user.id,
        name: req.body.name,
        code,
        defaultFrequencyDays: req.body.defaultFrequencyDays,
        isDefault: false,
        sortOrder: existing.length + 1,
      },
    });
    res.status(201).json({ success: true, data: { group } });
  })
);

router.patch(
  '/groups/:id',
  validateRequest({ body: circleGroupUpdateSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const group = await prisma.circleGroup.findUnique({ where: { id: paramStr(req) } });
    if (!group) throw new NotFoundError('Group not found');
    if (group.userId !== req.user.id) throw new ForbiddenError();

    const updated = await prisma.circleGroup.update({
      where: { id: group.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.defaultFrequencyDays !== undefined ? { defaultFrequencyDays: req.body.defaultFrequencyDays } : {}),
      },
    });
    res.json({ success: true, data: { group: updated } });
  })
);

router.delete(
  '/groups/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const group = await prisma.circleGroup.findUnique({ where: { id: paramStr(req) } });
    if (!group) throw new NotFoundError('Group not found');
    if (group.userId !== req.user.id) throw new ForbiddenError();
    if (group.isDefault) {
      throw new BadRequestError('Built-in groups (Family, Friend, Business, Others) cannot be deleted.');
    }

    await prisma.$transaction([
      prisma.contact.updateMany({
        where: { userId: req.user.id, circleGroup: group.code },
        data: { circleGroup: 'OTHERS' },
      }),
      prisma.circleGroup.delete({ where: { id: group.id } }),
    ]);
    res.json({ success: true, data: { deleted: true } });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
    const tz = safeTimezone(pref?.timezone);
    const now = Date.now();

    const [groups, contacts, interactions, greetingReminders, diaryNotes] = await Promise.all([
      ensureUserCircleGroups(req.user.id),
      prisma.contact.findMany({
        where: { userId: req.user.id },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.contactInteraction.findMany({
        where: { userId: req.user.id },
        orderBy: [{ createdAt: 'desc' }],
        take: 400,
        include: { contact: { select: { name: true, phone: true, circleGroup: true } } },
      }),
      prisma.reminder.findMany({
        where: {
          userId: req.user.id,
          status: { in: ['PENDING', 'SNOOZED', 'TRIGGERED'] },
          category: 'EVENT',
          title: { contains: 'Greeting:' },
        },
        orderBy: { scheduledAt: 'asc' },
        select: {
          id: true,
          title: true,
          description: true,
          scheduledAt: true,
          advanceLabel: true,
          metadata: true,
          recurringScheduleId: true,
        },
      }),
      prisma.note.findMany({
        where: { userId: req.user.id, isArchived: false, contactId: { not: null } },
        orderBy: [{ forDate: 'desc' }, { updatedAt: 'desc' }],
        take: 400,
        select: {
          id: true,
          contactId: true,
          title: true,
          content: true,
          forDate: true,
          category: true,
          updatedAt: true,
          attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
        },
      }),
    ]);

    const groupByCode = new Map(groups.map((g) => [g.code, g]));
    const statsByContact = new Map<
      string,
      { callCount: number; whatsappCount: number; smsCount: number; manualCount: number; totalInteractions: number; lastChannel: string | null; lastInteractionAt: string | null }
    >();

    const greetingsByContactId = new Map<
      string,
      Array<{ id: string; occasion: string; scheduledAt: string; messageText: string; repeatYearly: boolean }>
    >();
    const contactIdByNameLower = new Map(contacts.map((c) => [c.name.trim().toLowerCase(), c.id]));

    for (const gr of greetingReminders) {
      const meta = (gr.metadata || {}) as { greetingContactId?: string; occasion?: string };
      let targetCid = meta.greetingContactId || null;
      if (!targetCid) {
        const afterColon = gr.title.split('Greeting:')[1]?.trim().toLowerCase();
        if (afterColon) targetCid = contactIdByNameLower.get(afterColon) || null;
      }
      if (!targetCid) continue;
      const list = greetingsByContactId.get(targetCid) || [];
      list.push({
        id: gr.id,
        occasion: meta.occasion || gr.advanceLabel || 'GREETING',
        scheduledAt: gr.scheduledAt.toISOString(),
        messageText: gr.description || '',
        repeatYearly: Boolean(gr.recurringScheduleId),
      });
      greetingsByContactId.set(targetCid, list);
    }

    const diaryByContactId = new Map<
      string,
      Array<{
        id: string;
        title: string;
        content: string;
        forDate: string | null;
        updatedAt: string;
        attachment: { id: string; originalName: string; mimeType: string; url: string } | null;
      }>
    >();
    for (const dn of diaryNotes) {
      if (!dn.contactId) continue;
      const arr = diaryByContactId.get(dn.contactId) || [];
      arr.push({
        id: dn.id,
        title: dn.title,
        content: dn.content,
        forDate: dn.forDate,
        updatedAt: dn.updatedAt.toISOString(),
        attachment: dn.attachment
          ? {
              id: dn.attachment.id,
              originalName: dn.attachment.originalName,
              mimeType: dn.attachment.mimeType,
              url: `/api/v1/attachments/${dn.attachment.id}/file`,
            }
          : null,
      });
      diaryByContactId.set(dn.contactId, arr);
    }

    let totalCalls = 0;
    let totalWhatsApp = 0;
    let totalSms = 0;
    let totalManual = 0;

    for (const log of interactions) {
      let s = statsByContact.get(log.contactId);
      if (!s) {
        s = {
          callCount: 0,
          whatsappCount: 0,
          smsCount: 0,
          manualCount: 0,
          totalInteractions: 0,
          lastChannel: log.channel,
          lastInteractionAt: log.createdAt.toISOString(),
        };
        statsByContact.set(log.contactId, s);
      }
      s.totalInteractions += 1;
      if (log.channel === 'CALL') {
        s.callCount += 1;
        totalCalls += 1;
      } else if (log.channel === 'WHATSAPP') {
        s.whatsappCount += 1;
        totalWhatsApp += 1;
      } else if (log.channel === 'SMS') {
        s.smsCount += 1;
        totalSms += 1;
      } else {
        s.manualCount += 1;
        totalManual += 1;
      }
    }

    const enriched = contacts.map((c) => {
      const normalizedGroup = normalizeCircleGroupCode(c.circleGroup);
      const matchedGroup = groupByCode.get(normalizedGroup) || groupByCode.get(c.circleGroup);
      const freqDays = c.contactFrequencyDays || matchedGroup?.defaultFrequencyDays || 15;
      const st = statsByContact.get(c.id);
      const totalInt = st?.totalInteractions ?? 0;

      // Only treated as contacted if an explicit interaction or lastContactedAt was recorded!
      const refIso = st?.lastInteractionAt || (c.lastContactedAt ? c.lastContactedAt.toISOString() : null);
      const hasEverConnected = Boolean(refIso || totalInt > 0);
      const daysSinceContact = refIso ? Math.max(0, Math.floor((now - new Date(refIso).getTime()) / 86400_000)) : null;

      const isConnected = Boolean(hasEverConnected && daysSinceContact !== null && daysSinceContact < freqDays);
      const isOverdueContact = !isConnected;
      const daysRemaining = isConnected && daysSinceContact !== null ? Math.max(0, freqDays - daysSinceContact) : 0;

      const daysToBirthday = daysUntilNextMonthDay(c.birthday, tz);
      const daysToAnniversary = daysUntilNextMonthDay(c.anniversary, tz);
      const scheduledGreetings = greetingsByContactId.get(c.id) || [];
      const diaryEntries = diaryByContactId.get(c.id) || [];

      return {
        ...c,
        circleGroup: matchedGroup?.code || normalizedGroup,
        groupName: matchedGroup?.name || normalizedGroup,
        contactFrequencyDays: freqDays,
        daysSinceContact: daysSinceContact ?? 0,
        hasEverConnected,
        isConnected,
        isOverdueContact,
        daysRemaining,
        daysToBirthday,
        daysToAnniversary,
        scheduledGreetings,
        diaryCount: diaryEntries.length,
        recentDiary: diaryEntries.slice(0, 3),
        callCount: st?.callCount ?? 0,
        whatsappCount: st?.whatsappCount ?? 0,
        smsCount: st?.smsCount ?? 0,
        manualCount: st?.manualCount ?? 0,
        totalInteractions: totalInt,
        lastChannel: st?.lastChannel ?? null,
        lastInteractionAt: st?.lastInteractionAt ?? null,
      };
    });

    const connectedCount = enriched.filter((c) => c.isConnected).length;
    const notConnectedCount = enriched.length - connectedCount;
    const contactedCount = enriched.filter((c) => c.totalInteractions > 0).length;
    const connectionRatePct = enriched.length > 0 ? Math.round((connectedCount / enriched.length) * 100) : 0;
    const upcomingEventsCount = enriched.filter(
      (c) =>
        (c.daysToBirthday !== null && c.daysToBirthday <= 30) ||
        (c.daysToAnniversary !== null && c.daysToAnniversary <= 30)
    ).length;

    const groupsWithStats = groups.map((g) => {
      const members = enriched.filter((c) => c.circleGroup === g.code);
      const grpConnected = members.filter((c) => c.isConnected).length;
      return {
        ...g,
        totalCount: members.length,
        connectedCount: grpConnected,
        notConnectedCount: members.length - grpConnected,
      };
    });

    const recentInteractions = interactions.slice(0, 20).map((i) => ({
      id: i.id,
      contactId: i.contactId,
      contactName: i.contact.name,
      circleGroup: normalizeCircleGroupCode(i.contact.circleGroup),
      channel: i.channel,
      note: i.note,
      createdAt: i.createdAt.toISOString(),
    }));

    res.json({
      success: true,
      data: {
        groups: groupsWithStats,
        contacts: enriched,
        recentInteractions,
        summary: {
          totalContacts: enriched.length,
          connectedCount,
          notConnectedCount,
          connectionRatePct,
          contactedCount,
          totalCalls,
          totalWhatsApp,
          totalSms,
          totalManual,
          totalInteractions: totalCalls + totalWhatsApp + totalSms + totalManual,
          overdueCount: notConnectedCount,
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
    const groups = await ensureUserCircleGroups(req.user.id);
    const code = normalizeCircleGroupCode(req.body.circleGroup);
    const matchedGroup = groups.find((g) => g.code === code) || groups.find((g) => g.code === req.body.circleGroup);
    const freqDays = req.body.contactFrequencyDays ?? matchedGroup?.defaultFrequencyDays ?? 15;
    const explicitLast = req.body.lastContactedAt ? new Date(req.body.lastContactedAt) : null;

    const contact = await prisma.contact.upsert({
      where: { userId_name: { userId: req.user.id, name: req.body.name } },
      update: {
        phone: req.body.phone ?? undefined,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || undefined,
        upiId: req.body.upiId ?? undefined,
        email: req.body.email ?? undefined,
        relationship: req.body.relationship ?? undefined,
        circleGroup: matchedGroup?.code || code,
        birthday: req.body.birthday ?? undefined,
        anniversary: req.body.anniversary ?? undefined,
        contactFrequencyDays: freqDays,
        ...(explicitLast ? { lastContactedAt: explicitLast } : {}),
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
        circleGroup: matchedGroup?.code || code,
        birthday: req.body.birthday ?? null,
        anniversary: req.body.anniversary ?? null,
        contactFrequencyDays: freqDays,
        // Start newly added contacts as Not Connected (red) until an actual Call/WhatsApp/SMS or explicit mark!
        lastContactedAt: explicitLast,
        notes: req.body.notes ?? null,
      },
    });

    res.status(201).json({ success: true, data: { contact } });
  })
);

router.patch(
  '/contacts/:id',
  validateRequest({ body: circleContactPatchSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Contact not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    const groups = await ensureUserCircleGroups(req.user.id);
    let nextGroup = existing.circleGroup;
    if (req.body.circleGroup) {
      const code = normalizeCircleGroupCode(req.body.circleGroup);
      const matched = groups.find((g) => g.code === code) || groups.find((g) => g.code === req.body.circleGroup);
      nextGroup = matched?.code || code;
    }

    const updated = await prisma.contact.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.phone !== undefined ? { phone: req.body.phone, whatsappNumber: req.body.whatsappNumber ?? req.body.phone } : {}),
        ...(req.body.relationship !== undefined ? { relationship: req.body.relationship } : {}),
        ...(req.body.circleGroup !== undefined ? { circleGroup: nextGroup } : {}),
        ...(req.body.birthday !== undefined ? { birthday: req.body.birthday } : {}),
        ...(req.body.anniversary !== undefined ? { anniversary: req.body.anniversary } : {}),
        ...(req.body.contactFrequencyDays !== undefined ? { contactFrequencyDays: req.body.contactFrequencyDays } : {}),
        ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
      },
    });
    res.json({ success: true, data: { contact: updated } });
  })
);

router.delete(
  '/contacts/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Contact not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.contact.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/contacts/:id/log-interaction',
  validateRequest({ body: logInteractionSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const contact = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!contact) throw new NotFoundError('Contact not found');
    if (contact.userId !== req.user.id) throw new ForbiddenError();

    const now = new Date();
    const [interaction, updated] = await prisma.$transaction([
      prisma.contactInteraction.create({
        data: {
          userId: req.user.id,
          contactId: contact.id,
          channel: req.body.channel,
          note: req.body.note ?? null,
          createdAt: now,
        },
      }),
      prisma.contact.update({
        where: { id: contact.id },
        data: { lastContactedAt: now },
      }),
    ]);

    res.status(201).json({ success: true, data: { interaction, contact: updated } });
  })
);

router.post(
  '/contacts/:id/mark-contacted',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const contact = await prisma.contact.findUnique({ where: { id: paramStr(req) } });
    if (!contact) throw new NotFoundError('Contact not found');
    if (contact.userId !== req.user.id) throw new ForbiddenError();

    const now = new Date();
    const [updated] = await prisma.$transaction([
      prisma.contact.update({
        where: { id: contact.id },
        data: { lastContactedAt: now },
      }),
      prisma.contactInteraction.create({
        data: {
          userId: req.user.id,
          contactId: contact.id,
          channel: 'MANUAL',
          note: 'Marked connected',
          createdAt: now,
        },
      }),
    ]);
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
      metadata: {
        greetingContactId: contact.id,
        greetingContactName: contact.name,
        greetingPhone: contact.whatsappNumber || contact.phone || null,
        occasion: req.body.occasion,
      },
    });

    res.status(201).json({ success: true, data: { reminder } });
  })
);

router.delete(
  '/greetings/:reminderId',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const reminderId = paramStr(req, 'reminderId');
    const rem = await prisma.reminder.findUnique({ where: { id: reminderId } });
    if (!rem) throw new NotFoundError('Scheduled greeting not found');
    if (rem.userId !== req.user.id) throw new ForbiddenError();

    await prisma.reminder.delete({ where: { id: rem.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/contacts/bulk',
  validateRequest({ body: bulkContactsSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const groups = await ensureUserCircleGroups(userId);
    const code = normalizeCircleGroupCode(req.body.circleGroup);
    const matchedGroup = groups.find((g) => g.code === code) || groups.find((g) => g.code === req.body.circleGroup);
    const targetCode = matchedGroup?.code || code;
    const freqDays = matchedGroup?.defaultFrequencyDays ?? 15;
    const overwriteGroup = Boolean(req.body.overwriteGroup);

    const sanitizePhone = (raw: string | null | undefined): string | null => {
      if (!raw) return null;
      const cleaned = raw.replace(/[^\d+\s()-]/g, '').replace(/\s+/g, ' ').trim();
      if (!cleaned) return null;
      if (cleaned.length <= 32) return cleaned;
      const compact = cleaned.replace(/[^\d+]/g, '').slice(0, 32);
      return compact || null;
    };

    const deduped = new Map<string, { name: string; phone: string | null; email: string | null }>();
    let skippedCount = 0;

    for (const raw of req.body.items) {
      const cleanPhone = sanitizePhone(raw.phone);
      const rawName = (raw.name || '').replace(/\s+/g, ' ').trim();
      const cleanName = (rawName || cleanPhone || '').slice(0, 120);
      if (!cleanName) {
        skippedCount += 1;
        continue;
      }
      const rawEmail = (raw.email || '').trim();
      const cleanEmail = rawEmail && rawEmail.includes('@') && rawEmail.length <= 255 ? rawEmail : null;
      const key = cleanName.toLowerCase();
      const prev = deduped.get(key);
      if (!prev || (!prev.phone && cleanPhone)) {
        deduped.set(key, {
          name: cleanName,
          phone: cleanPhone || prev?.phone || null,
          email: cleanEmail || prev?.email || null,
        });
      }
    }

    const entries = Array.from(deduped.values());
    let importedCount = 0;
    const BATCH_SIZE = 20;
    for (let i = 0; i < entries.length; i += BATCH_SIZE) {
      const batch = entries.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((entry) =>
          prisma.contact.upsert({
            where: { userId_name: { userId, name: entry.name } },
            update: {
              ...(entry.phone ? { phone: entry.phone, whatsappNumber: entry.phone } : {}),
              ...(entry.email ? { email: entry.email } : {}),
              ...(overwriteGroup ? { circleGroup: targetCode, contactFrequencyDays: freqDays } : {}),
            },
            create: {
              userId,
              name: entry.name,
              phone: entry.phone,
              whatsappNumber: entry.phone,
              email: entry.email,
              circleGroup: targetCode,
              contactFrequencyDays: freqDays,
              lastContactedAt: null,
            },
          })
        )
      );
      importedCount += batch.length;
    }

    res.status(201).json({ success: true, data: { importedCount, skippedCount, circleGroup: targetCode } });
  })
);

router.post(
  '/groups/:code/members',
  validateRequest({ body: assignGroupMembersSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const key = paramStr(req, 'code');
    const groups = await ensureUserCircleGroups(userId);
    const group = groups.find((g) => g.code === key || g.id === key);
    if (!group) throw new NotFoundError('Group not found');

    const selectedIds: string[] = Array.from(new Set((req.body.contactIds as string[]).map((id) => String(id))));

    const stats = await prisma.$transaction(async (tx) => {
      let addedCount = 0;
      let removedCount = 0;

      if (selectedIds.length > 0) {
        const added = await tx.contact.updateMany({
          where: { userId, id: { in: selectedIds }, circleGroup: { not: group.code } },
          data: {
            circleGroup: group.code,
            ...(req.body.applyGroupFrequency ? { contactFrequencyDays: group.defaultFrequencyDays } : {}),
          },
        });
        addedCount = added.count;

        if (req.body.applyGroupFrequency) {
          await tx.contact.updateMany({
            where: { userId, id: { in: selectedIds }, circleGroup: group.code },
            data: { contactFrequencyDays: group.defaultFrequencyDays },
          });
        }
      }

      // Move unchecked contacts out of THIS group into OTHERS without touching any other group
      if (req.body.syncMembers && group.code !== 'OTHERS') {
        const removed = await tx.contact.updateMany({
          where: {
            userId,
            circleGroup: group.code,
            ...(selectedIds.length > 0 ? { id: { notIn: selectedIds } } : {}),
          },
          data: { circleGroup: 'OTHERS' },
        });
        removedCount = removed.count;
      }

      const totalInGroup = await tx.contact.count({
        where: { userId, circleGroup: group.code },
      });

      return { addedCount, removedCount, totalInGroup };
    });

    res.json({
      success: true,
      data: {
        updatedCount: stats.addedCount,
        addedCount: stats.addedCount,
        removedCount: stats.removedCount,
        totalInGroup: stats.totalInGroup,
        group,
      },
    });
  })
);

export default router;
