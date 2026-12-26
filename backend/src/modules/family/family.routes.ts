import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendEmailNotification } from '../../notifications/adapters/email.adapter';
import { isSmsConfigured, sendSmsNotification } from '../../notifications/adapters/sms.adapter';
import { isWhatsAppConfigured, sendWhatsAppMessage } from '../../notifications/adapters/whatsapp.adapter';
import { asyncHandler } from '../../utils/asyncHandler';
import { decryptSecret, encryptSecret, generateRandomToken } from '../../utils/crypto';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { safeTimezone } from '../../utils/timezone';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';
import { createReminderRecord } from '../reminders/reminders.service';

const router = Router();
router.use(requireAuth);

const profileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  roleType: z.enum(['ELDER', 'PARENT', 'CHILD', 'SPOUSE']).default('ELDER'),
  ageGroup: z.string().max(40).nullable().optional(),
  phone: z.string().max(32).nullable().optional(),
  whatsappNumber: z.string().max(32).nullable().optional(),
  emergencySosPhone: z.string().max(32).nullable().optional(),
  isSosPrimary: z.boolean().default(false),
  schoolOrClinic: z.string().max(160).nullable().optional(),
  allergiesOrNotes: z.string().max(2000).nullable().optional(),
  zeroUiEnabled: z.boolean().default(true),
});

const careItemSchema = z.object({
  profileId: z.string().uuid().nullable().optional(),
  itemType: z.enum(['MEDICATION', 'DOCTOR_VISIT', 'VACCINATION', 'SCHOOL', 'TASK', 'GROCERY']).default('MEDICATION'),
  title: z.string().trim().min(1).max(200),
  scheduleTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  assignedToName: z.string().max(120).nullable().optional(),
  visibilityScope: z.enum(['CAREGIVER_ONLY', 'SHARED_ALL']).default('CAREGIVER_ONLY'),
  notes: z.string().max(1000).nullable().optional(),
  createAlarm: z.boolean().default(true),
});

const shareMemberSchema = z.object({
  memberEmail: z.string().email().max(255),
  memberName: z.string().trim().min(1).max(120),
  role: z.enum(['CAREGIVER', 'SPOUSE', 'DEPENDENT', 'CHILD']).default('SPOUSE'),
  canViewMedical: z.boolean().optional(),
  canViewTasks: z.boolean().default(true),
});

const vaultSchema = z.object({
  profileId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(180),
  recordType: z.enum(['PRESCRIPTION', 'LAB_REPORT', 'VACCINE_CERT', 'EMERGENCY_NOTE']).default('PRESCRIPTION'),
  secretDetails: z.string().trim().min(1).max(6000),
  summaryHint: z.string().max(160).nullable().optional(),
  attachmentId: z.string().uuid().nullable().optional(),
});

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;

    const [profiles, ownItems, members, sharedAccess] = await Promise.all([
      prisma.familyCareProfile.findMany({
        where: { userId },
        orderBy: [{ isSosPrimary: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.familyCareItem.findMany({
        where: { userId },
        include: {
          profile: { select: { id: true, name: true, roleType: true, zeroUiToken: true, whatsappNumber: true, phone: true } },
        },
        orderBy: [{ status: 'asc' }, { scheduleTime: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.familyShareMember.findMany({
        where: { ownerUserId: userId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.familyShareMember.findMany({
        where: { memberUserId: userId, canViewTasks: true },
        include: {
          owner: { select: { id: true, email: true, profile: { select: { displayName: true } } } },
        },
      }),
    ]);

    const sharedItems = [];
    for (const share of sharedAccess) {
      const itemsFromOwner = await prisma.familyCareItem.findMany({
        where: {
          userId: share.ownerUserId,
          ...(share.role === 'CAREGIVER' && share.canViewMedical
            ? {}
            : { visibilityScope: 'SHARED_ALL' }),
        },
        include: {
          profile: { select: { id: true, name: true, roleType: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });
      for (const item of itemsFromOwner) {
        sharedItems.push({
          ...item,
          sharedByName: share.owner.profile?.displayName || share.owner.email,
          viewerRole: share.role,
        });
      }
    }

    const sosContacts = profiles
      .filter((p) => p.emergencySosPhone || p.isSosPrimary)
      .map((p) => ({
        id: p.id,
        name: p.name,
        roleType: p.roleType,
        sosPhone: p.emergencySosPhone || p.phone || '',
        isPrimary: p.isSosPrimary,
      }));

    res.json({
      success: true,
      data: {
        profiles,
        items: ownItems,
        sharedItems,
        members,
        sosContacts,
      },
    });
  })
);

router.post(
  '/profiles',
  validateRequest({ body: profileSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const ent = await getEffectiveEntitlements(req.user.id);
    if (!ent.features.familyCare) {
      throw new ForbiddenError('Family Care is not included in your current plan. Please upgrade in Settings.');
    }
    const existingCount = await prisma.familyCareProfile.count({ where: { userId: req.user.id } });
    if (existingCount >= ent.maxFamilyProfiles) {
      throw new ForbiddenError(
        `Your current plan allows up to ${ent.maxFamilyProfiles} family profiles. Upgrade your plan to add more.`
      );
    }
    const zeroUiToken = generateRandomToken(16);
    const profile = await prisma.familyCareProfile.create({
      data: {
        userId: req.user.id,
        name: req.body.name,
        roleType: req.body.roleType,
        ageGroup: req.body.ageGroup ?? null,
        phone: req.body.phone ?? null,
        whatsappNumber: req.body.whatsappNumber || req.body.phone || null,
        emergencySosPhone: req.body.emergencySosPhone || req.body.phone || null,
        isSosPrimary: req.body.isSosPrimary,
        schoolOrClinic: req.body.schoolOrClinic ?? null,
        allergiesOrNotes: req.body.allergiesOrNotes ?? null,
        zeroUiEnabled: req.body.zeroUiEnabled,
        zeroUiToken,
      },
    });
    res.status(201).json({ success: true, data: { profile } });
  })
);

router.delete(
  '/profiles/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const p = await prisma.familyCareProfile.findUnique({ where: { id: paramStr(req) } });
    if (!p) throw new NotFoundError('Family profile not found');
    if (p.userId !== req.user.id) throw new ForbiddenError();
    await prisma.familyCareProfile.delete({ where: { id: p.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/items',
  validateRequest({ body: careItemSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    let profileName: string | null = null;
    if (req.body.profileId) {
      const prof = await prisma.familyCareProfile.findUnique({ where: { id: req.body.profileId } });
      if (!prof || prof.userId !== req.user.id) throw new ForbiddenError('Invalid family profile');
      profileName = prof.name;
    }

    const item = await prisma.familyCareItem.create({
      data: {
        userId: req.user.id,
        profileId: req.body.profileId ?? null,
        itemType: req.body.itemType,
        title: req.body.title,
        scheduleTime: req.body.scheduleTime ?? null,
        dueDate: req.body.dueDate ? new Date(req.body.dueDate) : null,
        assignedToName: req.body.assignedToName ?? null,
        visibilityScope: req.body.visibilityScope,
        notes: req.body.notes ?? null,
      },
      include: { profile: true },
    });

    let reminder: unknown = null;
    if (req.body.createAlarm && (req.body.scheduleTime || req.body.dueDate)) {
      const pref = await prisma.userPreference.findUnique({ where: { userId: req.user.id } });
      const tz = safeTimezone(pref?.timezone);
      let runAt: Date;
      if (req.body.dueDate) {
        runAt = new Date(req.body.dueDate);
      } else {
        const [hh, mm] = (req.body.scheduleTime || '09:00').split(':').map((n: string) => parseInt(n, 10) || 0);
        let dt = DateTime.now().setZone(tz).set({ hour: hh, minute: mm, second: 0, millisecond: 0 });
        if (dt <= DateTime.now().setZone(tz)) dt = dt.plus({ days: 1 });
        runAt = dt.toUTC().toJSDate();
      }
      reminder = await createReminderRecord({
        userId: req.user.id,
        title: profileName ? `[${profileName}] ${item.title}` : item.title,
        category: item.itemType === 'MEDICATION' ? 'ROUTINE' : 'TASK',
        priority: item.itemType === 'MEDICATION' ? 'HIGH' : 'MEDIUM',
        scheduledAt: runAt,
        timezone: tz,
        isRecurring: item.itemType === 'MEDICATION' && Boolean(req.body.scheduleTime),
        frequency: item.itemType === 'MEDICATION' && req.body.scheduleTime ? 'DAILY' : undefined,
      });
    }

    res.status(201).json({ success: true, data: { item, reminder } });
  })
);

router.post(
  '/items/:id/status',
  validateRequest({
    body: z.object({ status: z.enum(['PENDING', 'COMPLETED', 'SKIPPED']) }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.familyCareItem.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Care item not found');

    if (existing.userId !== req.user.id) {
      const share = await prisma.familyShareMember.findFirst({
        where: { ownerUserId: existing.userId, memberUserId: req.user.id, canViewTasks: true },
      });
      if (!share || (existing.visibilityScope === 'CAREGIVER_ONLY' && share.role !== 'CAREGIVER')) {
        throw new ForbiddenError();
      }
    }

    const updated = await prisma.familyCareItem.update({
      where: { id: existing.id },
      data: {
        status: req.body.status,
        lastTakenAt: req.body.status === 'COMPLETED' ? new Date() : existing.lastTakenAt,
        lastTapChannel: 'APP_CAREGIVER',
      },
    });
    res.json({ success: true, data: { item: updated } });
  })
);

router.post(
  '/items/:id/notify-elder',
  validateRequest({
    body: z.object({
      channel: z.enum(['ZERO_UI_LINK', 'WHATSAPP', 'SMS', 'VOICE_CALL']).default('ZERO_UI_LINK'),
      baseUrl: z.string().url().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const item = await prisma.familyCareItem.findUnique({
      where: { id: paramStr(req) },
      include: { profile: true },
    });
    if (!item) throw new NotFoundError('Care item not found');
    if (item.userId !== req.user.id) throw new ForbiddenError();

    const origin = req.body.baseUrl || process.env.FRONTEND_URL?.split(',')[0] || 'http://localhost:5174';
    const zeroUiPath = item.profile?.zeroUiToken ? `/care-tap/${item.profile.zeroUiToken}` : '';
    const zeroUiUrl = zeroUiPath ? `${origin}${zeroUiPath}` : '';
    const recipient = item.profile?.whatsappNumber || item.profile?.phone || '';
    const cleanDigits = recipient.replace(/[^0-9]/g, '');
    const msgText = `Hi ${item.profile?.name || 'there'}, reminder: ${item.title}${item.scheduleTime ? ` at ${item.scheduleTime}` : ''}. Tap to confirm: ${zeroUiUrl}`;

    let serverDispatched = false;
    let deliveryNote = 'Zero-UI one-tap link ready.';

    if (req.body.channel === 'WHATSAPP' && recipient) {
      if (isWhatsAppConfigured()) {
        const resWa = await sendWhatsAppMessage({ toPhoneNumber: recipient, body: msgText });
        serverDispatched = resWa.status === 'SENT';
        deliveryNote = resWa.errorMessage || 'Sent via WhatsApp Cloud API';
      } else {
        deliveryNote = 'WhatsApp Cloud API credentials not configured — use generated wa.me link for 1-tap send.';
      }
    } else if (req.body.channel === 'SMS' && recipient) {
      if (isSmsConfigured()) {
        const resSms = await sendSmsNotification({ toPhoneNumber: recipient, body: msgText });
        serverDispatched = resSms.status === 'SENT';
        deliveryNote = resSms.errorMessage || 'Sent via configured SMS gateway';
      } else {
        deliveryNote = 'SMS gateway credentials not configured — use generated sms: link or Zero-UI URL.';
      }
    } else if (req.body.channel === 'VOICE_CALL') {
      deliveryNote = 'Automated server voice calls require external telephony (e.g., Twilio Voice API). Use direct Call button (tel:) below.';
    }

    if (recipient && req.body.channel !== 'ZERO_UI_LINK') {
      await prisma.notificationDelivery.create({
        data: {
          userId: req.user.id,
          channel: req.body.channel === 'SMS' ? 'SMS' : req.body.channel === 'WHATSAPP' ? 'WHATSAPP' : 'IN_APP',
          recipient,
          status: serverDispatched ? 'SENT' : 'SKIPPED_UNCONFIGURED',
          errorMessage: serverDispatched ? null : deliveryNote,
        },
      });
    }

    res.json({
      success: true,
      data: {
        serverDispatched,
        deliveryNote,
        zeroUiPath,
        zeroUiUrl,
        waUrl: cleanDigits ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(msgText)}` : null,
        smsUrl: recipient ? `sms:${recipient}?body=${encodeURIComponent(msgText)}` : null,
        telUrl: recipient ? `tel:${recipient}` : null,
      },
    });
  })
);

router.delete(
  '/items/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const item = await prisma.familyCareItem.findUnique({ where: { id: paramStr(req) } });
    if (!item) throw new NotFoundError('Care item not found');
    if (item.userId !== req.user.id) throw new ForbiddenError();
    await prisma.familyCareItem.delete({ where: { id: item.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/members',
  validateRequest({ body: shareMemberSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const ent = await getEffectiveEntitlements(req.user.id);
    if (!ent.features.familyCare) {
      throw new ForbiddenError('Family sharing is not included in your current plan.');
    }
    const email = req.body.memberEmail.trim().toLowerCase();
    const existingMember = await prisma.familyShareMember.findUnique({
      where: { ownerUserId_memberEmail: { ownerUserId: req.user.id, memberEmail: email } },
    });
    if (!existingMember) {
      const memberCount = await prisma.familyShareMember.count({ where: { ownerUserId: req.user.id } });
      if (memberCount >= ent.maxShareMembers) {
        throw new ForbiddenError(
          `Your current plan allows up to ${ent.maxShareMembers} shared family member(s). Upgrade your plan to invite more.`
        );
      }
    }
    const targetUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    const canViewMedical = req.body.canViewMedical ?? req.body.role === 'CAREGIVER';

    const member = await prisma.familyShareMember.upsert({
      where: { ownerUserId_memberEmail: { ownerUserId: req.user.id, memberEmail: email } },
      update: {
        memberName: req.body.memberName,
        memberUserId: targetUser?.id ?? null,
        role: req.body.role,
        canViewMedical,
        canViewTasks: req.body.canViewTasks,
      },
      create: {
        ownerUserId: req.user.id,
        memberUserId: targetUser?.id ?? null,
        memberEmail: email,
        memberName: req.body.memberName,
        role: req.body.role,
        canViewMedical,
        canViewTasks: req.body.canViewTasks,
      },
    });

    await sendEmailNotification({
      to: email,
      subject: 'Digidoost Family Care Sharing Invite',
      text: `You were invited as ${req.body.role} to shared family tasks & schedules on Digidoost.`,
    }).catch(() => undefined);

    res.status(201).json({ success: true, data: { member } });
  })
);

router.delete(
  '/members/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const m = await prisma.familyShareMember.findUnique({ where: { id: paramStr(req) } });
    if (!m) throw new NotFoundError('Family member not found');
    if (m.ownerUserId !== req.user.id) throw new ForbiddenError();
    await prisma.familyShareMember.delete({ where: { id: m.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

// Encrypted Health & Family Vault (AES-256-GCM at rest in MySQL)
router.get(
  '/vault',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const entries = await prisma.healthVaultEntry.findMany({
      where: { userId: req.user.id },
      include: { profile: { select: { id: true, name: true, roleType: true } } },
      orderBy: { recordedAt: 'desc' },
    });

    const items = entries.map((e) => {
      let secretDetails = '';
      try {
        secretDetails = decryptSecret(e.encryptedPayload);
      } catch {
        secretDetails = '[Unable to decrypt with current key]';
      }
      return {
        id: e.id,
        title: e.title,
        recordType: e.recordType,
        summaryHint: e.summaryHint,
        attachmentId: e.attachmentId,
        recordedAt: e.recordedAt,
        profile: e.profile,
        secretDetails,
        encryptionAlgorithm: 'AES-256-GCM',
      };
    });

    res.json({ success: true, data: { items } });
  })
);

router.post(
  '/vault',
  validateRequest({ body: vaultSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const ent = await getEffectiveEntitlements(req.user.id);
    if (!ent.features.healthVault) {
      throw new ForbiddenError('Encrypted Health Vault requires a paid subscription plan. Please upgrade in Settings.');
    }
    if (req.body.profileId) {
      const prof = await prisma.familyCareProfile.findUnique({ where: { id: req.body.profileId } });
      if (!prof || prof.userId !== req.user.id) throw new ForbiddenError('Invalid profileId');
    }

    const encryptedPayload = encryptSecret(req.body.secretDetails);
    const created = await prisma.healthVaultEntry.create({
      data: {
        userId: req.user.id,
        profileId: req.body.profileId ?? null,
        title: req.body.title,
        recordType: req.body.recordType,
        encryptedPayload,
        summaryHint: req.body.summaryHint ?? null,
        attachmentId: req.body.attachmentId ?? null,
      },
      include: { profile: { select: { id: true, name: true, roleType: true } } },
    });

    res.status(201).json({
      success: true,
      data: {
        entry: {
          id: created.id,
          title: created.title,
          recordType: created.recordType,
          summaryHint: created.summaryHint,
          recordedAt: created.recordedAt,
          profile: created.profile,
          secretDetails: req.body.secretDetails,
          encryptionAlgorithm: 'AES-256-GCM',
        },
      },
    });
  })
);

router.delete(
  '/vault/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const entry = await prisma.healthVaultEntry.findUnique({ where: { id: paramStr(req) } });
    if (!entry) throw new NotFoundError('Vault record not found');
    if (entry.userId !== req.user.id) throw new ForbiddenError();
    await prisma.healthVaultEntry.delete({ where: { id: entry.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
