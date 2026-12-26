import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { recordAdminAudit, requireAdminRole } from '../../middleware/adminAuth';
import { asyncHandler } from '../../utils/asyncHandler';
import { formatDecimalFixed, toPrismaDecimal } from '../../utils/decimal';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { paramStr } from '../../utils/request';

const router = Router();

// Complete registry of every editable viewer module table + AI Search/Chat history
const RESOURCE_LIST = [
  { key: 'ai_searches', label: 'AI Searches & Chats' },
  { key: 'notes', label: 'Notes & Alarms Book' },
  { key: 'reminders', label: 'Alarms & Reminders' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'calendar_events', label: 'Calendar Events' },
  { key: 'routines', label: 'Medicines & Routines' },
  { key: 'transactions', label: 'Finance Transactions' },
  { key: 'budgets', label: 'Khata Budgets' },
  { key: 'categories', label: 'Categories' },
  { key: 'debts', label: 'Debts & Repayments' },
  { key: 'contacts', label: 'Circle Contacts' },
  { key: 'family_care_profiles', label: 'Family Profiles' },
  { key: 'family_care_items', label: 'Family Care Items' },
  { key: 'wellness_daily_logs', label: 'Wellness Logs' },
  { key: 'whatsapp_templates', label: 'WhatsApp Templates' },
  { key: 'notifications', label: 'Notifications' },
] as const;

type EditableResourceKey = Exclude<(typeof RESOURCE_LIST)[number]['key'], 'ai_searches'>;

function getModel(resource: string) {
  const map: Record<EditableResourceKey, unknown> = {
    notes: prisma.note,
    reminders: prisma.reminder,
    tasks: prisma.task,
    calendar_events: prisma.calendarEvent,
    routines: prisma.routine,
    transactions: prisma.transaction,
    budgets: prisma.budget,
    categories: prisma.category,
    debts: prisma.debt,
    contacts: prisma.contact,
    family_care_profiles: prisma.familyCareProfile,
    family_care_items: prisma.familyCareItem,
    wellness_daily_logs: prisma.wellnessDailyLog,
    whatsapp_templates: prisma.whatsappTemplate,
    notifications: prisma.notification,
  };
  return (map as Record<string, any>)[resource] || null;
}

function coerceMoneyAndDates(resource: string, payload: Record<string, unknown>) {
  const data = { ...payload };
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  delete data.userName;
  delete data.userEmail;

  for (const field of ['amount', 'limitAmount', 'principalAmount', 'paidAmount', 'remainingAmount', 'sleepHours', 'workHours']) {
    if (data[field] !== undefined && data[field] !== null && data[field] !== '') {
      data[field] = toPrismaDecimal(String(data[field]));
    }
  }
  for (const dateField of ['scheduledAt', 'dueAt', 'dueDate', 'startsAt', 'endsAt', 'occurredAt', 'lentOrBorrowedAt', 'lastContactedAt']) {
    if (typeof data[dateField] === 'string' && data[dateField]) {
      const parsed = new Date(data[dateField] as string);
      if (!Number.isNaN(parsed.getTime())) data[dateField] = parsed;
    }
  }
  if (resource === 'reminders' && !data.notifyChannels) {
    data.notifyChannels = ['IN_APP', 'WEB_PUSH'];
  }
  if (resource === 'routines' && !data.targetDays) {
    data.targetDays = [0, 1, 2, 3, 4, 5, 6];
  }
  return data;
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: { resources: RESOURCE_LIST } });
  })
);

// Complete per-user dossier export (for individual CSV / Excel workbook / PDF reports)
router.get(
  '/export/user-dossier/:userId',
  asyncHandler(async (req, res) => {
    const userId = paramStr(req, 'userId');
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        referralCode: true,
        createdAt: true,
        profile: { select: { displayName: true, phoneNumber: true, whatsappNumber: true } },
        preferences: { select: { timezone: true, currency: true, locale: true } },
        subscription: true,
      },
    });
    if (!user) throw new NotFoundError('User not found');

    const [
      messages,
      notes,
      reminders,
      tasks,
      calendarEvents,
      routines,
      transactions,
      debts,
      contacts,
      familyProfiles,
      familyItems,
      wellnessLogs,
      payments,
      commissions,
    ] = await Promise.all([
      prisma.message.findMany({
        where: { conversation: { userId } },
        include: { conversation: { select: { title: true, channel: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.note.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.reminder.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.task.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.calendarEvent.findMany({ where: { userId }, orderBy: { startsAt: 'desc' }, take: 300 }),
      prisma.routine.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 }),
      prisma.transaction.findMany({ where: { userId }, orderBy: { occurredAt: 'desc' }, take: 500 }),
      prisma.debt.findMany({ where: { userId }, include: { contact: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 200 }),
      prisma.contact.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.familyCareProfile.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.familyCareItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.wellnessDailyLog.findMany({ where: { userId }, orderBy: { logDate: 'desc' }, take: 200 }),
      prisma.subscriptionPayment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.referralCommission.findMany({
        where: { OR: [{ uplineUserId: userId }, { downlineUserId: userId }] },
        include: {
          uplineUser: { select: { email: true, profile: { select: { displayName: true } } } },
          downlineUser: { select: { email: true, profile: { select: { displayName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    res.json({
      success: true,
      data: {
        generatedAt: new Date().toISOString(),
        user: {
          id: user.id,
          email: user.email,
          displayName: user.profile?.displayName || user.email,
          phone: user.profile?.phoneNumber || '',
          status: user.status,
          referralCode: user.referralCode || '',
          timezone: user.preferences?.timezone || 'Asia/Kolkata',
          currency: user.preferences?.currency || 'INR',
          planCode: user.subscription?.planCode || user.subscription?.plan || 'TRIAL',
          planStatus: user.subscription?.status || 'ACTIVE',
          expiresAt: user.subscription?.expiresAt || user.subscription?.trialEndsAt || null,
          createdAt: user.createdAt,
        },
        ai_searches: messages.map((m) => ({
          id: m.id,
          userId,
          role: m.role,
          conversationTitle: m.conversation.title,
          channel: m.conversation.channel,
          content: m.content,
          provider: m.provider || '',
          model: m.model || '',
          createdAt: m.createdAt,
        })),
        notes,
        reminders,
        tasks,
        calendar_events: calendarEvents,
        routines,
        transactions: transactions.map((t) => ({ ...t, amount: formatDecimalFixed(t.amount, 2) })),
        debts: debts.map((d) => ({
          ...d,
          contactName: d.contact.name,
          principalAmount: formatDecimalFixed(d.principalAmount, 2),
          paidAmount: formatDecimalFixed(d.paidAmount, 2),
          remainingAmount: formatDecimalFixed(d.remainingAmount, 2),
        })),
        contacts,
        family_care_profiles: familyProfiles,
        family_care_items: familyItems,
        wellness_daily_logs: wellnessLogs.map((w) => ({
          ...w,
          sleepHours: Number(w.sleepHours),
          workHours: Number(w.workHours),
        })),
        payments: payments.map((p) => ({
          ...p,
          originalAmount: formatDecimalFixed(p.originalAmount, 2),
          discountAmount: formatDecimalFixed(p.discountAmount, 2),
          finalAmount: formatDecimalFixed(p.finalAmount, 2),
        })),
        referrals: commissions.map((c) => ({
          id: c.id,
          uplineName: c.uplineUser.profile?.displayName || c.uplineUser.email,
          downlineName: c.downlineUser.profile?.displayName || c.downlineUser.email,
          planCode: c.planCode || c.downlinePlan,
          planAmount: formatDecimalFixed(c.planAmount, 2),
          commissionRate: Number(c.commissionRate),
          commissionAmount: formatDecimalFixed(c.commissionAmount, 2),
          status: c.status,
          payoutStatus: c.payoutStatus,
          payoutReference: c.payoutReference || '',
          createdAt: c.createdAt,
        })),
      },
    });
  })
);

router.get(
  '/:resource',
  asyncHandler(async (req, res) => {
    const resource = paramStr(req, 'resource');
    const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : undefined;
    const limitRaw = Number(req.query.limit || 150);
    const take = Math.min(1000, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 150));

    if (resource === 'ai_searches') {
      const msgs = await prisma.message.findMany({
        where: userId ? { conversation: { userId } } : {},
        include: {
          conversation: {
            select: {
              title: true,
              channel: true,
              userId: true,
              user: { select: { email: true, profile: { select: { displayName: true } } } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take,
      });

      const items = msgs.map((m) => ({
        id: m.id,
        userId: m.conversation.userId,
        userName: m.conversation.user.profile?.displayName || m.conversation.user.email,
        userEmail: m.conversation.user.email,
        conversationTitle: m.conversation.title,
        channel: m.conversation.channel,
        role: m.role,
        content: m.content,
        provider: m.provider || '',
        model: m.model || '',
        createdAt: m.createdAt,
      }));
      res.json({ success: true, data: { resource, items } });
      return;
    }

    const model = getModel(resource);
    if (!model) throw new BadRequestError(`Unsupported resource: ${resource}`);

    const [rows, users] = await Promise.all([
      model.findMany({
        where: userId ? { userId } : {},
        orderBy: resource === 'wellness_daily_logs' ? { logDate: 'desc' } : { createdAt: 'desc' },
        take,
      }),
      prisma.user.findMany({
        select: { id: true, email: true, profile: { select: { displayName: true } } },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, { name: u.profile?.displayName || u.email, email: u.email }]));
    const items = rows.map((r: Record<string, unknown>) => {
      const u = userMap.get(String(r.userId || ''));
      return {
        ...r,
        userName: u?.name || '',
        userEmail: u?.email || '',
      };
    });

    res.json({ success: true, data: { resource, items } });
  })
);

router.post(
  '/:resource',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    const resource = paramStr(req, 'resource');
    if (resource === 'ai_searches') throw new BadRequestError('AI chat logs are read-only audit records.');
    const model = getModel(resource);
    if (!model) throw new BadRequestError(`Unsupported resource: ${resource}`);
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body.userId !== 'string') {
      throw new BadRequestError('userId is required to create a record.');
    }
    const userExists = await prisma.user.findUnique({ where: { id: body.userId }, select: { id: true } });
    if (!userExists) throw new NotFoundError('Target user not found');

    const data = coerceMoneyAndDates(resource, body);
    const created = await model.create({ data });

    await recordAdminAudit({
      admin: req.admin,
      action: 'ADMIN_DATA_CREATE',
      targetType: resource,
      targetId: created.id,
      summary: `Created ${resource} row for user ${body.userId}`,
    });
    res.status(201).json({ success: true, data: { item: created } });
  })
);

router.patch(
  '/:resource/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    const resource = paramStr(req, 'resource');
    if (resource === 'ai_searches') throw new BadRequestError('AI chat logs are read-only audit records.');
    const id = paramStr(req, 'id');
    const model = getModel(resource);
    if (!model) throw new BadRequestError(`Unsupported resource: ${resource}`);

    const existing = await model.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError(`${resource} record not found`);

    const data = coerceMoneyAndDates(resource, req.body as Record<string, unknown>);
    delete data.userId;
    const updated = await model.update({ where: { id }, data });

    await recordAdminAudit({
      admin: req.admin,
      action: 'ADMIN_DATA_UPDATE',
      targetType: resource,
      targetId: id,
      summary: `Updated ${resource} row ${id}`,
    });
    res.json({ success: true, data: { item: updated } });
  })
);

router.delete(
  '/:resource/:id',
  requireAdminRole(['SUPER_ADMIN', 'OPS_MANAGER']),
  asyncHandler(async (req, res) => {
    const resource = paramStr(req, 'resource');
    const id = paramStr(req, 'id');

    if (resource === 'ai_searches') {
      const msg = await prisma.message.findUnique({ where: { id } });
      if (!msg) throw new NotFoundError('Search/chat log not found');
      await prisma.message.delete({ where: { id } });
      await recordAdminAudit({
        admin: req.admin,
        action: 'ADMIN_DATA_DELETE',
        targetType: 'ai_searches',
        targetId: id,
        summary: `Deleted chat/search message ${id}`,
      });
      res.json({ success: true, data: { deleted: true } });
      return;
    }

    const model = getModel(resource);
    if (!model) throw new BadRequestError(`Unsupported resource: ${resource}`);

    const existing = await model.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError(`${resource} record not found`);

    await model.delete({ where: { id } });

    await recordAdminAudit({
      admin: req.admin,
      action: 'ADMIN_DATA_DELETE',
      targetType: resource,
      targetId: id,
      summary: `Deleted ${resource} row ${id}`,
    });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
