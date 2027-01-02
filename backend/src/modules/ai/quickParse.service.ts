import { prisma } from '../../config/prisma';
import {
  parseNaturalFinance,
  parseNaturalReminder,
  parseNaturalTaskIntent,
} from '../../ai/totalReminderParser';
import { toPrismaDecimal } from '../../utils/decimal';
import { safeTimezone } from '../../utils/timezone';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';
import { createReminderRecord } from '../reminders/reminders.service';

export interface QuickParsedActionResult {
  module: 'FAMILY_CARE' | 'CIRCLE_GREETING' | 'FINANCE' | 'MEDICINE' | 'TASK' | 'REMINDER' | 'NOTE';
  summary: string;
  recordId?: string;
}

const VOICE_REMINDER_SPLIT_RX =
  /(?:রিমাইন্ডার|রিমেইন্ডার|রিমান্ডার|মনে\s*করি(?:য়ে|য়ে)|মনে\s*করে\s*(?:দিও|দেবে|দাও)|স্মরণ|रिमाइंडर|रिमाईंडर|याद\s*दिला|\breminder\b)/i;

function splitMultiClauseCommand(input: string): string[] {
  // Never split across an explicit "time + alarm, মনে করিয়ে দিও / याद दिलाना / Reminder <spoken message>" single-alarm sentence!
  if (/(?:অ্যালার্ম|এলার্ম|अलार्म|\balarm\b)/i.test(input) && VOICE_REMINDER_SPLIT_RX.test(input)) {
    return [input.trim()];
  }
  return input
    .split(/(?:\s+(?:and|also|&)\s+|[,;।\n]+|\s+(?:এবং|আর|আরও)\s+|\s+(?:और|तथा)\s+)/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
}

export async function parseAndExecuteQuickCommand(params: {
  userId: string;
  text: string;
}) {
  const [pref, entitlements] = await Promise.all([
    prisma.userPreference.findUnique({ where: { userId: params.userId } }),
    getEffectiveEntitlements(params.userId),
  ]);
  const financeEnabled = entitlements.features.finance !== false;
  const tz = safeTimezone(pref?.timezone);
  const clauses = splitMultiClauseCommand(params.text);
  const actions: QuickParsedActionResult[] = [];

  for (const clause of clauses.length > 0 ? clauses : [params.text]) {
    // 0. Explicit "alarm + মনে করিয়ে দিও / याद दिलाना / Reminder <spoken message>" ALWAYS creates a spoken alarm + clean note first
    const hasExplicitVoiceReminderSplit =
      /(?:অ্যালার্ম|এলার্ম|अलार्म|\balarm\b)/i.test(clause) &&
      VOICE_REMINDER_SPLIT_RX.test(clause);
    if (hasExplicitVoiceReminderSplit) {
      const remParsed = parseNaturalReminder(clause, tz);
      if (remParsed) {
        const rem = await createReminderRecord({
          userId: params.userId,
          title: remParsed.title,
          description: `Alarm speaks: "${remParsed.spokenMessage}"\nOriginal: ${remParsed.originalText}`,
          category: remParsed.category,
          priority: remParsed.priority,
          scheduledAt: new Date(remParsed.scheduledAtUtc),
          timezone: tz,
          isRecurring: Boolean(remParsed.recurrenceFrequency),
          frequency: remParsed.recurrenceFrequency,
          metadata: { spokenMessage: remParsed.spokenMessage, originalVoiceText: remParsed.originalText },
        });
        const noteDate = new Date(remParsed.scheduledAtUtc).toLocaleDateString('en-CA', { timeZone: tz });
        await prisma.note
          .create({
            data: {
              userId: params.userId,
              title: `⏰ ${remParsed.spokenMessage.slice(0, 175)}`,
              content: `অ্যালার্ম সময়: ${remParsed.humanScheduleDesc}\nবাজার সময় বলবে: "${remParsed.spokenMessage}"\nমূল ভয়েস: ${remParsed.originalText}`,
              category: 'Alarm Note',
              forDate: noteDate,
              tags: ['alarm-reminder'],
            },
          })
          .catch(() => undefined);
        actions.push({
          module: 'REMINDER',
          summary: `Alarm (${remParsed.humanScheduleDesc}) — বলবে: "${remParsed.spokenMessage}" (নোটও সেভ হয়েছে)`,
          recordId: rem.id,
        });
        continue;
      }
    }

    // 1. Check Family Care mention (Dad/Mom/Elder/Child pill/doctor/vaccination)
    const familyTargetMatch = clause.match(
      /\b(dad|father|mom|mother|maa|baba|parent|child|kid|son|daughter|grandma|grandpa)\b|(বাবা|মা|দাদু|ঠাকুমা|সন্তান|ছেলে|মেয়ে|মেয়ে)|(पापा|माँ|मां|दादा|बच्चे)/i
    );
    const isMedicineClause = /\b(pill|tablet|medicine|med|dose|vaccine|clinic|doctor)\b|(ওষুধ|ট্যাবলেট|ডোজ|টিকা|ডাক্তার)|(दवाई|गोली|डॉक्टर)/i.test(clause);

    if (familyTargetMatch && isMedicineClause) {
      const targetRaw = (familyTargetMatch[0] || 'Family Member').trim();
      let profile = await prisma.familyCareProfile.findFirst({
        where: { userId: params.userId, name: { contains: targetRaw } },
      });
      if (!profile) {
        profile = await prisma.familyCareProfile.findFirst({ where: { userId: params.userId } });
      }
      const parsedRem = parseNaturalReminder(clause, tz);
      const scheduleTime = parsedRem
        ? new Date(parsedRem.scheduledAtUtc).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })
        : '20:00';

      const careItem = await prisma.familyCareItem.create({
        data: {
          userId: params.userId,
          profileId: profile?.id ?? null,
          itemType: /clinic|doctor/i.test(clause) ? 'DOCTOR_VISIT' : /vaccine/i.test(clause) ? 'VACCINATION' : 'MEDICATION',
          title: clause.slice(0, 190),
          scheduleTime,
          dueDate: parsedRem ? new Date(parsedRem.scheduledAtUtc) : null,
          visibilityScope: 'CAREGIVER_ONLY',
        },
      });
      if (parsedRem) {
        await createReminderRecord({
          userId: params.userId,
          title: profile ? `[${profile.name}] ${clause}` : clause,
          category: 'ROUTINE',
          priority: 'HIGH',
          scheduledAt: new Date(parsedRem.scheduledAtUtc),
          timezone: tz,
        });
      }
      actions.push({
        module: 'FAMILY_CARE',
        summary: `Family Care (${profile?.name || targetRaw}): ${clause} (${scheduleTime})`,
        recordId: careItem.id,
      });
      continue;
    }

    // 2. Circle / Birthday / Anniversary greeting
    if (/(birthday|anniversary|wish|greeting|puja)|(জন্মদিন|বিবাহবার্ষিকী|শুভেচ্ছা|উইশ)|(जन्मदिन|सालगिरह|शुभकामना)/i.test(clause)) {
      const parsedRem = parseNaturalReminder(clause, tz);
      const scheduledAt = parsedRem ? new Date(parsedRem.scheduledAtUtc) : new Date(Date.now() + 86400_000);
      const rem = await createReminderRecord({
        userId: params.userId,
        title: clause.slice(0, 190),
        category: 'EVENT',
        priority: 'HIGH',
        scheduledAt,
        timezone: tz,
      });
      actions.push({
        module: 'CIRCLE_GREETING',
        summary: `Circle Greeting Reminder: ${clause}`,
        recordId: rem.id,
      });
      continue;
    }

    // 3. Finance Expense / Income (skip & inform when Financial Wallet is locked)
    const financeParsed = parseNaturalFinance(clause);
    if (financeParsed) {
      if (!financeEnabled) {
        actions.push({
          module: 'FINANCE',
          summary: `Financial Wallet is locked on the Free plan (${financeParsed.title}). Upgrade or unlock from Admin Panel.`,
        });
        continue;
      }
      const cat = await prisma.category.findFirst({
        where: { userId: params.userId, name: { contains: financeParsed.categoryName.split(' ')[0] } },
      });
      const tx = await prisma.transaction.create({
        data: {
          userId: params.userId,
          categoryId: cat?.id ?? null,
          direction: financeParsed.direction,
          amount: toPrismaDecimal(financeParsed.amount),
          currency: pref?.currency || 'INR',
          title: financeParsed.title,
          paymentMode: financeParsed.paymentMode,
          paymentStatus: 'PAID',
          settledAt: new Date(),
          occurredAt: new Date(),
          timezone: tz,
        },
      });
      actions.push({
        module: 'FINANCE',
        summary: `${financeParsed.direction}: Rs ${financeParsed.amount} — ${financeParsed.title}`,
        recordId: tx.id,
      });
      continue;
    }

    // 4. Personal Medicine Dose
    if (isMedicineClause) {
      const parsedRem = parseNaturalReminder(clause, tz);
      const hhmm = parsedRem
        ? new Date(parsedRem.scheduledAtUtc).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })
        : '09:00';
      const med = await prisma.routine.create({
        data: {
          userId: params.userId,
          title: clause.slice(0, 150),
          type: 'MEDICINE',
          targetTime: hhmm,
          doseTimes: [hhmm],
          targetDays: [0, 1, 2, 3, 4, 5, 6],
        },
      });
      if (parsedRem) {
        await createReminderRecord({
          userId: params.userId,
          title: clause.slice(0, 190),
          category: 'ROUTINE',
          priority: 'HIGH',
          scheduledAt: new Date(parsedRem.scheduledAtUtc),
          timezone: tz,
          isRecurring: true,
          frequency: 'DAILY',
        });
      }
      actions.push({
        module: 'MEDICINE',
        summary: `Medicine Schedule (${hhmm}): ${clause}`,
        recordId: med.id,
      });
      continue;
    }

    // 5. General Reminder or Task
    const remParsed = parseNaturalReminder(clause, tz);
    if (remParsed) {
      const rem = await createReminderRecord({
        userId: params.userId,
        title: remParsed.title,
        description: remParsed.hasExplicitReminderMessage
          ? `Alarm speaks: "${remParsed.spokenMessage}"\nOriginal: ${remParsed.originalText}`
          : null,
        category: remParsed.category,
        priority: remParsed.priority,
        scheduledAt: new Date(remParsed.scheduledAtUtc),
        timezone: tz,
        isRecurring: Boolean(remParsed.recurrenceFrequency),
        frequency: remParsed.recurrenceFrequency,
        metadata: remParsed.hasExplicitReminderMessage
          ? { spokenMessage: remParsed.spokenMessage, originalVoiceText: remParsed.originalText }
          : undefined,
      });

      if (remParsed.hasExplicitReminderMessage) {
        const noteDate = new Date(remParsed.scheduledAtUtc).toLocaleDateString('en-CA', { timeZone: tz });
        await prisma.note
          .create({
            data: {
              userId: params.userId,
              title: `⏰ ${remParsed.spokenMessage.slice(0, 175)}`,
              content: `অ্যালার্ম সময়: ${remParsed.humanScheduleDesc}\nবাজার সময় বলবে: "${remParsed.spokenMessage}"\nমূল ভয়েস: ${remParsed.originalText}`,
              category: 'Alarm Note',
              forDate: noteDate,
              tags: ['alarm-reminder'],
            },
          })
          .catch(() => undefined);
      }

      actions.push({
        module: 'REMINDER',
        summary: remParsed.hasExplicitReminderMessage
          ? `Alarm (${remParsed.humanScheduleDesc}) — বলবে: "${remParsed.spokenMessage}" (নোটও সেভ হয়েছে)`
          : `Alarm (${remParsed.humanScheduleDesc}): ${remParsed.title}`,
        recordId: rem.id,
      });
      continue;
    }

    const taskParsed = parseNaturalTaskIntent(clause, tz);
    if (taskParsed) {
      const task = await prisma.task.create({
        data: {
          userId: params.userId,
          title: taskParsed.title,
          priority: taskParsed.priority,
          dueAt: taskParsed.dueAtUtc ? new Date(taskParsed.dueAtUtc) : null,
        },
      });
      actions.push({
        module: 'TASK',
        summary: `Task: ${task.title}`,
        recordId: task.id,
      });
      continue;
    }

    // 6. Fallback Note
    const note = await prisma.note.create({
      data: {
        userId: params.userId,
        title: clause.slice(0, 180),
        content: clause,
        category: 'Quick Voice/Text',
      },
    });
    actions.push({
      module: 'NOTE',
      summary: `Note saved: ${note.title}`,
      recordId: note.id,
    });
  }

  return {
    originalText: params.text,
    parsedCount: actions.length,
    actions,
  };
}
