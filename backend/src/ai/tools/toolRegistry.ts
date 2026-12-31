import { DateTime } from 'luxon';
import { prisma } from '../../config/prisma';
import { createDebtRecord, recordDebtPayment } from '../../modules/debts/debts.service';
import { getEffectiveEntitlements } from '../../modules/admin/siteConfig.service';
import { getFinanceReport } from '../../modules/finance/finance.service';
import { createReminderRecord } from '../../modules/reminders/reminders.service';
import { isWhatsAppConfigured, sendWhatsAppMessage } from '../../notifications/adapters/whatsapp.adapter';
import { formatDecimalFixed, toPrismaDecimal } from '../../utils/decimal';
import { safeTimezone } from '../../utils/timezone';
import { AiToolDeclaration } from '../providers/aiProvider';
import { performWebSearch } from '../webSearch';
import { evaluateMathExpression } from './calculator';

export const AI_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: 'create_reminder',
    description: 'Schedule a one-time or recurring reminder or alarm for the authenticated user.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        category: { type: 'string', enum: ['GENERAL', 'PAYMENT', 'TASK', 'FOOD', 'ROUTINE', 'EVENT', 'DEBT'] },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        scheduledAtIso: { type: 'string' },
        isRecurring: { type: 'boolean' },
        frequency: { type: 'string', enum: ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] },
      },
      required: ['title', 'scheduledAtIso'],
    },
  },
  {
    name: 'update_reminder',
    description: 'Complete, snooze, or update an existing reminder belonging to the user.',
    parameters: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        action: { type: 'string', enum: ['complete', 'snooze', 'reschedule'] },
        snoozeMinutes: { type: 'number' },
        scheduledAtIso: { type: 'string' },
      },
      required: ['reminderId', 'action'],
    },
  },
  {
    name: 'delete_reminder',
    description: 'Delete a reminder owned by the user (requires explicit user confirmation).',
    parameters: { type: 'object', properties: { reminderId: { type: 'string' } }, required: ['reminderId'] },
  },
  {
    name: 'create_task',
    description: 'Create a prioritized task in the user task list and optionally schedule a linked alarm reminder.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        dueAtIso: { type: 'string' },
        description: { type: 'string' },
        createReminder: { type: 'boolean' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update task status or priority.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'UPCOMING', 'COMPLETED'] },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'create_transaction',
    description: 'Record a personal financial income or expense transaction in MySQL DECIMAL(19,4).',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['INCOME', 'EXPENSE'] },
        amount: { type: 'number' },
        title: { type: 'string' },
        categoryName: { type: 'string' },
        paymentMode: { type: 'string', enum: ['CASH', 'BANK', 'CARD', 'UPI', 'WALLET', 'OTHER'] },
        merchant: { type: 'string' },
      },
      required: ['direction', 'amount', 'title'],
    },
  },
  {
    name: 'create_debt',
    description: 'Create a new LENT or BORROWED debt record linked to a contact.',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['LENT', 'BORROWED'] },
        contactName: { type: 'string' },
        principalAmount: { type: 'number' },
        title: { type: 'string' },
        dueDateIso: { type: 'string' },
      },
      required: ['direction', 'contactName', 'principalAmount', 'title'],
    },
  },
  {
    name: 'record_debt_payment',
    description: 'Record an auditable repayment against an existing debt (requires user confirmation).',
    parameters: {
      type: 'object',
      properties: {
        debtId: { type: 'string' },
        amount: { type: 'number' },
        paymentMethod: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['debtId', 'amount'],
    },
  },
  {
    name: 'create_calendar_event',
    description: 'Create a scheduled calendar event or travel destination.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        startsAtIso: { type: 'string' },
        endsAtIso: { type: 'string' },
        location: { type: 'string' },
      },
      required: ['title', 'startsAtIso'],
    },
  },
  {
    name: 'create_note',
    description: 'Create a personal searchable note.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        category: { type: 'string' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'create_routine',
    description: 'Create a daily healthy routine (meal, water, sleep, exercise) synced with a recurring daily alarm.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        type: { type: 'string', enum: ['BREAKFAST', 'LUNCH', 'DINNER', 'WATER', 'SLEEP', 'WAKE', 'MEDICINE', 'CUSTOM'] },
        targetTimeHHMM: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'lookup_contact_message',
    description: 'Search user saved contacts in MySQL by name and prepare a WhatsApp / SMS / Call action.',
    parameters: {
      type: 'object',
      properties: {
        contactName: { type: 'string' },
        channel: { type: 'string', enum: ['WHATSAPP', 'CALL', 'SMS'] },
        messageBody: { type: 'string' },
      },
      required: ['contactName'],
    },
  },
  {
    name: 'search_user_records',
    description: 'Search tasks, reminders, notes, transactions, or debts owned by the user.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'generate_daily_summary',
    description: 'Generate an accurate live summary of the user reminders, tasks, finance balance, and debts.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'web_search',
    description: 'Search the live web using DuckDuckGo for up-to-date answers and citations.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'calculate_math',
    description: 'Safely evaluate mathematical formulas, percentages, tips, and loan math without eval.',
    parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
  },
];

const CONFIRMATION_REQUIRED_TOOLS = new Set(['delete_reminder', 'record_debt_payment']);

export interface ToolExecutionOutcome {
  toolName: string;
  status: 'SUCCESS' | 'FAILED' | 'CONFIRMATION_REQUIRED' | 'REJECTED';
  data?: unknown;
  error?: string;
}

export function buildIndiaWhatsAppLink(phone: string, text?: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const e164 = digits.length === 10 ? `91${digits}` : digits;
  return text ? `https://wa.me/${e164}?text=${encodeURIComponent(text)}` : `https://wa.me/${e164}`;
}

export async function executeControlledTool(params: {
  userId: string;
  toolName: string;
  rawArgs: Record<string, unknown>;
  bypassConfirmation?: boolean;
  messageId?: string;
}): Promise<ToolExecutionOutcome> {
  const startedAt = Date.now();
  const { userId, toolName, rawArgs, bypassConfirmation, messageId } = params;

  if (CONFIRMATION_REQUIRED_TOOLS.has(toolName) && !bypassConfirmation) {
    await prisma.aiToolExecution.create({
      data: {
        userId,
        messageId,
        toolName,
        arguments: rawArgs as object,
        status: 'CONFIRMATION_REQUIRED',
        durationMs: Date.now() - startedAt,
      },
    });
    return {
      toolName,
      status: 'CONFIRMATION_REQUIRED',
      data: { requiresConfirmation: true, proposedArgs: rawArgs },
    };
  }

  try {
    let result: unknown;
    const [pref, entitlements] = await Promise.all([
      prisma.userPreference.findUnique({ where: { userId } }),
      getEffectiveEntitlements(userId),
    ]);
    const tz = safeTimezone(pref?.timezone);
    const financeAllowed = entitlements.features.finance !== false;
    if (['create_transaction', 'create_debt', 'record_debt_payment'].includes(toolName) && !financeAllowed) {
      throw new Error('Financial Wallet is locked on the Free plan. Upgrade or unlock from Admin Panel.');
    }

    switch (toolName) {
      case 'create_reminder': {
        const title = String(rawArgs.title || '').trim();
        const scheduledAt = new Date(String(rawArgs.scheduledAtIso || Date.now() + 3600000));
        if (!title || Number.isNaN(scheduledAt.getTime())) throw new Error('Valid title and scheduledAtIso are required');
        result = await createReminderRecord({
          userId,
          title,
          description: rawArgs.description ? String(rawArgs.description) : null,
          category: (rawArgs.category as never) || 'GENERAL',
          priority: (rawArgs.priority as never) || 'MEDIUM',
          scheduledAt,
          timezone: tz,
          isRecurring: Boolean(rawArgs.isRecurring),
          frequency: rawArgs.frequency as never,
        });
        break;
      }

      case 'update_reminder': {
        let id = String(rawArgs.reminderId || '');
        let existing =
          id === 'LATEST' || id === 'ACTIVE'
            ? await prisma.reminder.findFirst({
                where: { userId, status: { in: ['TRIGGERED', 'PENDING', 'SNOOZED'] } },
                orderBy: [{ status: 'desc' }, { scheduledAt: 'asc' }],
              })
            : await prisma.reminder.findUnique({ where: { id } });
        if (!existing || existing.userId !== userId) throw new Error('Reminder not found or access denied');
        id = existing.id;
        const action = String(rawArgs.action || 'complete');
        if (action === 'complete') {
          result = await prisma.reminder.update({
            where: { id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
        } else if (action === 'snooze') {
          const mins = Number(rawArgs.snoozeMinutes || 10);
          result = await prisma.reminder.update({
            where: { id },
            data: { status: 'SNOOZED', snoozedUntil: new Date(Date.now() + mins * 60_000) },
          });
        } else {
          const dt = new Date(String(rawArgs.scheduledAtIso || ''));
          if (Number.isNaN(dt.getTime())) throw new Error('Invalid scheduledAtIso');
          result = await prisma.reminder.update({ where: { id }, data: { status: 'PENDING', scheduledAt: dt } });
        }
        break;
      }

      case 'delete_reminder': {
        const id = String(rawArgs.reminderId || '');
        const existing = await prisma.reminder.findUnique({ where: { id } });
        if (!existing || existing.userId !== userId) throw new Error('Reminder not found or access denied');
        await prisma.reminder.delete({ where: { id } });
        result = { deletedReminderId: id };
        break;
      }

      case 'create_task': {
        const title = String(rawArgs.title || '').trim();
        if (!title) throw new Error('Task title required');
        const dueAt = rawArgs.dueAtIso ? new Date(String(rawArgs.dueAtIso)) : null;
        const task = await prisma.task.create({
          data: {
            userId,
            title,
            description: rawArgs.description ? String(rawArgs.description) : null,
            priority: (rawArgs.priority as never) || 'MEDIUM',
            dueAt,
          },
        });
        let linkedReminder: unknown = null;
        if (dueAt && rawArgs.createReminder !== false && !Number.isNaN(dueAt.getTime())) {
          linkedReminder = await createReminderRecord({
            userId,
            title,
            description: `Task reminder`,
            category: 'TASK',
            priority: (rawArgs.priority as never) || 'MEDIUM',
            scheduledAt: dueAt,
            timezone: tz,
          });
        }
        result = { task, linkedReminder };
        break;
      }

      case 'update_task': {
        const id = String(rawArgs.taskId || '');
        const existing = await prisma.task.findUnique({ where: { id } });
        if (!existing || existing.userId !== userId) throw new Error('Task not found or access denied');
        result = await prisma.task.update({
          where: { id },
          data: {
            status: (rawArgs.status as never) || existing.status,
            priority: (rawArgs.priority as never) || existing.priority,
            completedAt: rawArgs.status === 'COMPLETED' ? new Date() : existing.completedAt,
          },
        });
        break;
      }

      case 'create_transaction': {
        const amount = Number(rawArgs.amount);
        const title = String(rawArgs.title || '').trim();
        const direction = rawArgs.direction === 'INCOME' ? 'INCOME' : 'EXPENSE';
        if (!Number.isFinite(amount) || amount <= 0 || !title) throw new Error('Positive amount and title required');
        let categoryId: string | null = null;
        if (rawArgs.categoryName) {
          const cat = await prisma.category.findFirst({
            where: { userId, name: { contains: String(rawArgs.categoryName) } },
          });
          if (cat) categoryId = cat.id;
        }
        const tx = await prisma.transaction.create({
          data: {
            userId,
            categoryId,
            direction,
            amount: toPrismaDecimal(amount),
            currency: pref?.currency || 'INR',
            title,
            paymentMode: (rawArgs.paymentMode as never) || 'UPI',
            occurredAt: new Date(),
            timezone: tz,
            merchant: rawArgs.merchant ? String(rawArgs.merchant) : null,
          },
        });
        result = { ...tx, amountDisplay: formatDecimalFixed(tx.amount, 2) };
        break;
      }

      case 'create_debt': {
        const dueDate = rawArgs.dueDateIso ? new Date(String(rawArgs.dueDateIso)) : null;
        const debt = await createDebtRecord({
          userId,
          contactName: String(rawArgs.contactName || ''),
          direction: rawArgs.direction === 'BORROWED' ? 'BORROWED' : 'LENT',
          principalAmount: Number(rawArgs.principalAmount),
          title: String(rawArgs.title || 'Debt record'),
          dueDate,
        });
        let linkedReminder: unknown = null;
        if (dueDate && rawArgs.createReminder !== false && !Number.isNaN(dueDate.getTime())) {
          linkedReminder = await createReminderRecord({
            userId,
            title: `${String(rawArgs.contactName || '')}: ${String(rawArgs.title || 'Payment due')}`,
            category: 'DEBT',
            priority: 'HIGH',
            scheduledAt: dueDate,
            timezone: tz,
          });
        }
        result = { debt, linkedReminder };
        break;
      }

      case 'record_debt_payment': {
        result = await recordDebtPayment({
          userId,
          debtId: String(rawArgs.debtId || ''),
          amount: Number(rawArgs.amount),
          paymentMethod: rawArgs.paymentMethod ? String(rawArgs.paymentMethod) : 'UPI',
          note: rawArgs.note ? String(rawArgs.note) : null,
        });
        break;
      }

      case 'create_calendar_event': {
        const startsAt = new Date(String(rawArgs.startsAtIso));
        const endsAt = rawArgs.endsAtIso ? new Date(String(rawArgs.endsAtIso)) : new Date(startsAt.getTime() + 3600000);
        const event = await prisma.calendarEvent.create({
          data: {
            userId,
            title: String(rawArgs.title || 'Event'),
            location: rawArgs.location ? String(rawArgs.location) : null,
            startsAt,
            endsAt,
            timezone: tz,
          },
        });
        let linkedReminder: unknown = null;
        if (rawArgs.createReminder !== false && !Number.isNaN(startsAt.getTime())) {
          const leadMins = Number(rawArgs.reminderMinutesBefore ?? 15);
          const candidate = new Date(startsAt.getTime() - leadMins * 60_000);
          const remAt = candidate.getTime() > Date.now() ? candidate : startsAt;
          linkedReminder = await createReminderRecord({
            userId,
            title: `${event.title}${event.location ? ` (${event.location})` : ''}`,
            category: 'EVENT',
            priority: 'HIGH',
            scheduledAt: remAt,
            timezone: tz,
          });
        }
        result = { event, linkedReminder };
        break;
      }

      case 'create_routine': {
        const title = String(rawArgs.title || '').trim();
        const type = String(rawArgs.type || 'CUSTOM');
        const targetTime = String(rawArgs.targetTimeHHMM || '08:00');
        if (!title) throw new Error('Routine title required');
        const routine = await prisma.routine.create({
          data: {
            userId,
            title,
            type: type as never,
            targetTime,
            targetDays: [0, 1, 2, 3, 4, 5, 6],
            reminderEnabled: true,
          },
        });
        const [hh, mm] = targetTime.split(':').map((n) => parseInt(n, 10) || 0);
        const nowLocal = DateTime.now().setZone(tz);
        let nextLocal = nowLocal.set({ hour: hh, minute: mm, second: 0, millisecond: 0 });
        if (nextLocal <= nowLocal) nextLocal = nextLocal.plus({ days: 1 });
        const linkedReminder = await createReminderRecord({
          userId,
          title,
          category: type === 'BREAKFAST' || type === 'LUNCH' || type === 'DINNER' || type === 'WATER' ? 'FOOD' : 'ROUTINE',
          priority: 'MEDIUM',
          scheduledAt: nextLocal.toUTC().toJSDate(),
          timezone: tz,
          isRecurring: true,
          frequency: 'DAILY',
        });
        result = { routine, linkedReminder };
        break;
      }

      case 'create_note': {
        result = await prisma.note.create({
          data: {
            userId,
            title: String(rawArgs.title || 'Note'),
            content: String(rawArgs.content || ''),
            category: rawArgs.category ? String(rawArgs.category) : 'General',
          },
        });
        break;
      }

      case 'lookup_contact_message': {
        const query = String(rawArgs.contactName || '').trim();
        const channel = String(rawArgs.channel || 'WHATSAPP');
        const messageBody = String(rawArgs.messageBody || '').trim();
        if (!query) throw new Error('Contact name is required');

        const contact = await prisma.contact.findFirst({
          where: { userId, name: { contains: query } },
          orderBy: { updatedAt: 'desc' },
        });
        const phone = contact?.whatsappNumber || contact?.phone || null;

        if (!contact || !phone) {
          result = {
            found: Boolean(contact),
            contactName: contact?.name || query,
            phone: null,
            actionUrl: null,
            cloudApiStatus: 'NOT_FOUND',
          };
        } else {
          const digits = phone.replace(/[^\d]/g, '');
          const cleanIntl = digits.length === 10 ? `91${digits}` : digits;
          const actionUrl =
            channel === 'CALL'
              ? `tel:+${cleanIntl}`
              : channel === 'SMS'
              ? `sms:+${cleanIntl}?body=${encodeURIComponent(messageBody)}`
              : buildIndiaWhatsAppLink(phone, messageBody);

          let cloudApiStatus: string = 'READY_DEEP_LINK';
          if (channel === 'WHATSAPP' && isWhatsAppConfigured() && messageBody) {
            const apiRes = await sendWhatsAppMessage({ toPhoneNumber: phone, body: messageBody });
            cloudApiStatus = apiRes.status;
          }

          result = {
            found: true,
            contactId: contact.id,
            contactName: contact.name,
            phone,
            channel,
            messageBody,
            actionUrl,
            cloudApiStatus,
          };
        }
        break;
      }

      case 'search_user_records': {
        const q = String(rawArgs.query || '').trim();
        const [tasks, reminders, notes, transactions, debts, contacts] = await Promise.all([
          prisma.task.findMany({ where: { userId, title: { contains: q } }, take: 5 }),
          prisma.reminder.findMany({ where: { userId, title: { contains: q } }, take: 5 }),
          prisma.note.findMany({ where: { userId, OR: [{ title: { contains: q } }, { content: { contains: q } }] }, take: 5 }),
          prisma.transaction.findMany({ where: { userId, title: { contains: q } }, take: 5 }),
          prisma.debt.findMany({ where: { userId, title: { contains: q } }, include: { contact: true }, take: 5 }),
          prisma.contact.findMany({ where: { userId, name: { contains: q } }, take: 5 }),
        ]);
        result = { tasks, reminders, notes, transactions, debts, contacts };
        break;
      }

      case 'generate_daily_summary': {
        const [pendingTasks, upcomingReminders, finance] = await Promise.all([
          prisma.task.count({ where: { userId, status: { in: ['TODO', 'IN_PROGRESS', 'UPCOMING'] } } }),
          prisma.reminder.count({ where: { userId, status: { in: ['PENDING', 'SNOOZED', 'TRIGGERED'] } } }),
          getFinanceReport(userId, 1),
        ]);
        result = {
          pendingTasks,
          upcomingReminders,
          currency: finance.currency,
          monthIncome: finance.currentMonth.income,
          monthExpense: finance.currentMonth.expense,
          totalBalance: finance.overall.totalBalance,
        };
        break;
      }

      case 'web_search': {
        const q = String(rawArgs.query || '').trim();
        if (!q) throw new Error('Search query required');
        result = { query: q, results: await performWebSearch(q, 5) };
        break;
      }

      case 'calculate_math': {
        const expr = String(rawArgs.expression || '').trim();
        result = { expression: expr, result: evaluateMathExpression(expr) };
        break;
      }

      default:
        throw new Error(`Unknown tool requested: ${toolName}`);
    }

    await prisma.aiToolExecution.create({
      data: {
        userId,
        messageId,
        toolName,
        arguments: rawArgs as object,
        result: (result as object) ?? undefined,
        status: 'SUCCESS',
        confirmedAt: bypassConfirmation ? new Date() : null,
        durationMs: Date.now() - startedAt,
      },
    });

    return { toolName, status: 'SUCCESS', data: result };
  } catch (err) {
    const msg = (err as Error).message;
    await prisma.aiToolExecution.create({
      data: {
        userId,
        messageId,
        toolName,
        arguments: rawArgs as object,
        status: 'FAILED',
        error: msg,
        durationMs: Date.now() - startedAt,
      },
    });
    return { toolName, status: 'FAILED', error: msg };
  }
}
