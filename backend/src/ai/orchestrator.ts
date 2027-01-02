import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { getDecryptedGlobalAiProviders } from '../modules/admin/siteConfig.service';
import { decryptSecret } from '../utils/crypto';
import { BadRequestError } from '../utils/errors';
import { safeTimezone } from '../utils/timezone';
import { detectPromptInjection, redactSensitiveData } from './guardrails';
import { AiChatMessage, callAiProvider, ProviderCredentials } from './providers/aiProvider';
import { queryPythonAiEngine } from './pythonBridge';
import { AI_TOOL_DECLARATIONS, executeControlledTool, ToolExecutionOutcome } from './tools/toolRegistry';
import {
  detectMessageLanguage,
  parseNaturalAlarmAction,
  parseNaturalDebtObligation,
  parseNaturalFinance,
  parseNaturalReminder,
  parseNaturalTaskIntent,
  parseNaturalTravelPlan,
  parseNaturalWhatsAppOrCall,
  SupportedLang,
} from './totalReminderParser';
import { detectTranslationIntent, formatTranslationReply, translateTextFast } from './translator';
import { formatWebSearchResultsMarkdown, performWebSearch, WebSearchResultItem } from './webSearch';

export interface StreamEventWriter {
  send: (event: string, data: unknown) => void;
}

async function resolveProviderCandidates(userId: string, preferredProvider?: string): Promise<ProviderCredentials[]> {
  const [globalConfigs, userConfigs] = await Promise.all([
    getDecryptedGlobalAiProviders(),
    prisma.aiProviderConfig.findMany({
      where: { userId, isEnabled: true },
      orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
    }),
  ]);

  const candidates: ProviderCredentials[] = [];

  // 1. Admin-managed global AI providers take priority (so every user gets Q&A automatically when Admin adds a key!)
  for (const cfg of globalConfigs) {
    candidates.push({ provider: cfg.provider, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, modelName: cfg.modelName });
  }

  // 2. Per-user fallback configs if configured
  for (const cfg of userConfigs) {
    let apiKey: string | null = null;
    if (cfg.encryptedApiKey) {
      try {
        apiKey = decryptSecret(cfg.encryptedApiKey);
      } catch {
        apiKey = null;
      }
    }
    candidates.push({ provider: cfg.provider, apiKey, baseUrl: cfg.baseUrl, modelName: cfg.modelName });
  }

  // 3. Server .env fallback keys
  if (env.OPENAI_API_KEY) candidates.push({ provider: 'OPENAI', apiKey: env.OPENAI_API_KEY, modelName: env.OPENAI_MODEL });
  if (env.GEMINI_API_KEY) candidates.push({ provider: 'GEMINI', apiKey: env.GEMINI_API_KEY, modelName: env.GEMINI_MODEL });
  if (env.ANTHROPIC_API_KEY) candidates.push({ provider: 'ANTHROPIC', apiKey: env.ANTHROPIC_API_KEY, modelName: env.ANTHROPIC_MODEL });

  if (preferredProvider) {
    const key = preferredProvider.trim().toUpperCase();
    candidates.sort((a, b) => {
      const aMatch = a.provider === key || a.modelName.toUpperCase() === key;
      const bMatch = b.provider === key || b.modelName.toUpperCase() === key;
      return aMatch === bMatch ? 0 : aMatch ? -1 : 1;
    });
  }
  return candidates;
}

async function executeLocalCompanionIntelligence(params: {
  userId: string;
  userMessage: string;
  timezone: string;
  assistantName: string;
  locale: string;
  webSearchEnabled?: boolean;
  attachmentContext?: string;
}): Promise<{ reply: string; toolOutcomes: ToolExecutionOutcome[] }> {
  const text = params.userMessage.trim();
  const lower = text.toLowerCase();
  const lang: SupportedLang = detectMessageLanguage(text, params.locale);
  const outcomes: ToolExecutionOutcome[] = [];

  // 0. Live Alarm Control ("অ্যালার্ম ১০ মিনিট স্নুজ করো", "stop alarm", "अलार्म बंद करो")
  const alarmAction = parseNaturalAlarmAction(text);
  if (alarmAction) {
    const out = await executeControlledTool({
      userId: params.userId,
      toolName: 'update_reminder',
      rawArgs: {
        reminderId: 'ACTIVE',
        action: alarmAction.action,
        snoozeMinutes: alarmAction.snoozeMinutes,
      },
    });
    outcomes.push(out);
    if (out.status === 'SUCCESS') {
      const rem = out.data as { title?: string };
      const msg =
        alarmAction.action === 'snooze'
          ? lang === 'en'
            ? `### ⏰ Alarm Snoozed\n"${rem.title || 'Active alarm'}" snoozed for **${alarmAction.snoozeMinutes} minutes**.`
            : lang === 'hi'
            ? `### ⏰ अलार्म स्नूज़ हो गया\n"${rem.title || 'सक्रिय अलार्म'}" को **${alarmAction.snoozeMinutes} मिनट** के लिए आगे बढ़ा दिया गया है।`
            : `### ⏰ অ্যালার্ম স্নুজ হয়েছে\n"${rem.title || 'চলমান অ্যালার্ম'}" **${alarmAction.snoozeMinutes} মিনিট** পর আবার বাজবে।`
          : lang === 'en'
          ? `### ✅ Alarm Completed\n"${rem.title || 'Active alarm'}" marked as completed.`
          : lang === 'hi'
          ? `### ✅ अलार्म बंद हो गया\n"${rem.title || 'सक्रिय अलार्म'}" को पूर्ण चिह्नित कर दिया गया।`
          : `### ✅ অ্যালার্ম বন্ধ ও সম্পন্ন হয়েছে\n"${rem.title || 'চলমান অ্যালার্ম'}" সম্পন্ন হিসেবে সেভ করা হয়েছে।`;
      return { reply: msg, toolOutcomes: outcomes };
    }
  }

  // 0A-Task. Explicit Task Creation (+ auto-linked Reminder when scheduled)
  const parsedTask = parseNaturalTaskIntent(text, params.timezone);
  if (parsedTask) {
    const tOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_task',
      rawArgs: {
        title: parsedTask.title,
        priority: parsedTask.priority,
        dueAtIso: parsedTask.dueAtUtc,
        createReminder: Boolean(parsedTask.dueAtUtc),
      },
    });
    outcomes.push(tOut);
    if (tOut.status === 'SUCCESS') {
      const reply =
        lang === 'en'
          ? `### ✅ Task Saved${parsedTask.dueAtUtc ? ' with Alarm Reminder' : ''}\n- **Task:** "${parsedTask.title}"\n- **Priority:** ${parsedTask.priority}`
          : lang === 'hi'
          ? `### ✅ कार्य सहेजा गया${parsedTask.dueAtUtc ? ' (अलार्म सहित)' : ''}\n- **कार्य:** "${parsedTask.title}"\n- **प्राथमिकता:** ${parsedTask.priority}`
          : `### ✅ নতুন কাজ সেভ হয়েছে${parsedTask.dueAtUtc ? ' (অ্যালার্ম যুক্ত)' : ''}\n- **কাজ:** "${parsedTask.title}"\n- **প্রায়োরিটি:** ${parsedTask.priority}`;
      return { reply, toolOutcomes: outcomes };
    }
  }

  // 00. Saved-Contact WhatsApp / Call / SMS Resolution
  const parsedComm = parseNaturalWhatsAppOrCall(text);
  if (parsedComm) {
    const out = await executeControlledTool({
      userId: params.userId,
      toolName: 'lookup_contact_message',
      rawArgs: {
        contactName: parsedComm.contactQuery,
        channel: parsedComm.channel,
        messageBody: parsedComm.messageBody,
      },
    });
    outcomes.push(out);
    if (out.status === 'SUCCESS') {
      const data = out.data as {
        found: boolean;
        contactName: string;
        phone: string | null;
        channel: string;
        messageBody: string;
        actionUrl: string | null;
        cloudApiStatus: string;
      };

      if (!data.phone) {
        const notFoundReply =
          lang === 'en'
            ? `### 📇 "${parsedComm.contactQuery}" Not Found in Phonebook\nSave their number in **Mobile Hub** (\`.vcf\` import or quick add) or **Debts** and I can prepare instant WhatsApp/Call links!`
            : lang === 'hi'
            ? `### 📇 "${parsedComm.contactQuery}" फोनबुक में नहीं मिला\nकृपया **मोबाइल हब** से \`.vcf\` अपलोड करें या संपर्क जोड़ें, फिर मैं तुरंत व्हाट्सएप/कॉल लिंक बना दूंगा!`
            : `### 📇 "${parsedComm.contactQuery}" নম্বরটি সেভ করা নেই\nআপনার **Digidoost ফোনবুক**-এ "${parsedComm.contactQuery}"-এর নম্বর এখনো পাওয়া যায়নি।\n\n👉 **মোবাইল হাব** থেকে ফোনবুক কন্ট্যাক্ট বা \`.vcf\` ফাইল ইমপোর্ট করলেই আমি সরাসরি WhatsApp/কল লিঙ্ক তৈরি করে দিতে পারব!`;
        return { reply: notFoundReply, toolOutcomes: outcomes };
      }

      const channelTitle =
        lang === 'en'
          ? data.channel === 'CALL'
            ? 'Direct Call Ready'
            : data.channel === 'SMS'
            ? 'SMS Link Ready'
            : 'WhatsApp Message Ready'
          : lang === 'hi'
          ? data.channel === 'CALL'
            ? 'कॉल लिंक तैयार'
            : data.channel === 'SMS'
            ? 'SMS लिंक तैयार'
            : 'व्हाट्सएप संदेश तैयार'
          : data.channel === 'CALL'
          ? 'কল করার লিঙ্ক তৈরি'
          : data.channel === 'SMS'
          ? 'SMS পাঠানোর লিঙ্ক তৈরি'
          : 'WhatsApp মেসেজ প্রস্তুত';

      const cloudNote =
        data.cloudApiStatus === 'SENT'
          ? lang === 'en'
            ? '\n- **Server Delivery:** ✅ Sent directly via Meta WhatsApp Cloud API.'
            : lang === 'hi'
            ? '\n- **सर्वर डिलीवरी:** ✅ Meta WhatsApp Cloud API से भेजा गया।'
            : '\n- **সার্ভার ডেলিভারি:** ✅ Meta WhatsApp Cloud API দিয়ে মেসেজ পাঠানো হয়েছে।'
          : '';

      const linkBtnLabel =
        lang === 'en'
          ? data.channel === 'CALL'
            ? `📞 Call ${data.contactName} (${data.phone})`
            : data.channel === 'SMS'
            ? `💬 Send SMS to ${data.contactName}`
            : `💬 Message ${data.contactName} on WhatsApp`
          : lang === 'hi'
          ? data.channel === 'CALL'
            ? `📞 ${data.contactName} को कॉल करें (${data.phone})`
            : data.channel === 'SMS'
            ? `💬 ${data.contactName} को SMS भेजें`
            : `💬 WhatsApp पर ${data.contactName} को भेजें`
          : data.channel === 'CALL'
          ? `📞 ${data.contactName}-কে কল করুন (${data.phone})`
          : data.channel === 'SMS'
          ? `💬 ${data.contactName}-কে SMS পাঠান`
          : `💬 WhatsApp-এ ${data.contactName}-কে পাঠান`;

      const tapLabel =
        lang === 'en'
          ? '👇 Tap below to open directly:'
          : lang === 'hi'
          ? '👇 सीधे खोलने के लिए नीचे टैप करें:'
          : '👇 এক ক্লিকে খুলতে নিচের লিঙ্কে ট্যাপ করুন:';

      return {
        reply: `### 📲 ${channelTitle}\n- **${lang === 'en' ? 'Contact' : lang === 'hi' ? 'संपर्क' : 'পরিচিতি'}:** ${data.contactName} (${data.phone})\n${
          data.messageBody ? `- **${lang === 'en' ? 'Message' : lang === 'hi' ? 'संदेश' : 'মেসেজ'}:** "${data.messageBody}"\n` : ''
        }${cloudNote}\n\n${tapLabel}\n[${linkBtnLabel}](${data.actionUrl})`,
        toolOutcomes: outcomes,
      };
    }
  }

  // 0A. Debt Obligations
  const parsedDebt = parseNaturalDebtObligation(text);
  if (parsedDebt) {
    const debtOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_debt',
      rawArgs: {
        direction: parsedDebt.direction,
        contactName: parsedDebt.personName,
        principalAmount: parsedDebt.amount,
        title: parsedDebt.title,
      },
    });
    outcomes.push(debtOut);
    if (debtOut.status === 'FAILED') {
      return {
        reply:
          lang === 'en'
            ? `🔒 **Financial Wallet Locked** — ${debtOut.error || 'Upgrade or contact Admin to unlock Finance & Debts.'}`
            : lang === 'hi'
            ? `🔒 **फाइनेंशियल वॉलेट लॉक है** — अनलॉक करने के लिए प्लान अपग्रेड करें या एडमिन से संपर्क करें।`
            : `🔒 **ফিন্যান্সিয়াল ওয়ালেট লক করা আছে** — চালু করতে Settings থেকে প্ল্যান আপগ্রেড করুন বা অ্যাডমিনের সাথে যোগাযোগ করুন।`,
        toolOutcomes: outcomes,
      };
    }
    const noteOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_note',
      rawArgs: { title: parsedDebt.title, content: parsedDebt.originalText, category: 'দেনা-পাওনা' },
    });
    outcomes.push(noteOut);
    if (debtOut.status === 'SUCCESS') {
      const reply =
        lang === 'en'
          ? `### 🤝 Debt Record Saved\n- **Contact:** ${parsedDebt.personName}\n- **Type:** ${parsedDebt.direction}\n- **Amount:** ₹${parsedDebt.amount.toFixed(2)}\n- **Note:** "${parsedDebt.originalText}"`
          : lang === 'hi'
          ? `### 🤝 लेन-देन खाते में सहेजा गया\n- **व्यक्ति:** ${parsedDebt.personName}\n- **प्रकार:** ${parsedDebt.direction === 'BORROWED' ? 'देना है' : 'लेना है'}\n- **राशि:** ₹${parsedDebt.amount.toFixed(2)}\n- **नोट:** "${parsedDebt.originalText}"`
          : `### 🤝 ধার ও পাওনা খাতায় সেভ হয়েছে\n- **ব্যক্তি:** ${parsedDebt.personName}\n- **ধরন:** ${parsedDebt.direction === 'BORROWED' ? 'দিতে হবে (দেনা)' : 'পাবেন (পাওনা)'}\n- **পরিমাণ:** ₹${parsedDebt.amount.toFixed(2)}\n- **নোট:** "${parsedDebt.originalText}"`;
      return { reply, toolOutcomes: outcomes };
    }
  }

  // 0B. Travel / Destination Plan ("বিকাল ৫টায় সল্টলেক যাব")
  const parsedTravel = parseNaturalTravelPlan(text, params.timezone);
  if (parsedTravel) {
    const eventOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_calendar_event',
      rawArgs: {
        title: parsedTravel.title,
        location: parsedTravel.location,
        startsAtIso: parsedTravel.startsAtUtc,
        endsAtIso: parsedTravel.endsAtUtc,
        reminderMinutesBefore: 30,
        createReminder: true,
      },
    });
    outcomes.push(eventOut);
    if (eventOut.status === 'SUCCESS') {
      const reply =
        lang === 'en'
          ? `### 📍 Trip & Alarm Scheduled\n- **Plan:** "${parsedTravel.title}"\n- **Location:** ${parsedTravel.location}\n- **Time:** ${parsedTravel.humanScheduleDesc}\n- **Alarm:** Automatically scheduled 30 minutes before departure.`
          : lang === 'hi'
          ? `### 📍 यात्रा और अलार्म सेट हो गया\n- **योजना:** "${parsedTravel.title}"\n- **स्थान:** ${parsedTravel.location}\n- **समय:** ${parsedTravel.humanScheduleDesc}\n- **अलार्म:** निकलने से 30 मिनट पहले अलार्म बजेगा।`
          : `### 📍 যাওয়ার সময়সূচী ও অ্যালার্ম সেট হয়েছে\n- **প্ল্যান:** "${parsedTravel.title}"\n- **গন্তব্য:** ${parsedTravel.location}\n- **সময়:** ${parsedTravel.humanScheduleDesc}\n- **অ্যালার্ম:** যাওয়ার ৩০ মিনিট আগে অ্যালার্ম বাজবে (ক্যালেন্ডার থেকে Google Maps দেখতে পারবেন)।`;
      return { reply, toolOutcomes: outcomes };
    }
  }

  // 0C. Finance ("আজকে আমার ৫০ টাকা খরচ হয়েছে চাল কিনতে গিয়ে")
  const parsedFinance = parseNaturalFinance(text);
  if (parsedFinance) {
    let handledAsDebt = false;
    if (parsedFinance.direction === 'INCOME' && parsedFinance.personName) {
      const matchedDebt = await prisma.debt.findFirst({
        where: {
          userId: params.userId,
          direction: 'LENT',
          status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] },
          contact: { name: { contains: parsedFinance.personName } },
        },
        include: { contact: true },
      });
      if (matchedDebt && Number(matchedDebt.remainingAmount) >= parsedFinance.amount) {
        const payOut = await executeControlledTool({
          userId: params.userId,
          toolName: 'record_debt_payment',
          rawArgs: {
            debtId: matchedDebt.id,
            amount: parsedFinance.amount,
            paymentMethod: parsedFinance.paymentMode,
            note: parsedFinance.originalText,
          },
          bypassConfirmation: true,
        });
        outcomes.push(payOut);
        handledAsDebt = true;
      }
    }

    if (!handledAsDebt) {
      const txOut = await executeControlledTool({
        userId: params.userId,
        toolName: 'create_transaction',
        rawArgs: {
          direction: parsedFinance.direction,
          amount: parsedFinance.amount,
          title: parsedFinance.title,
          categoryName: parsedFinance.categoryName,
          paymentMode: parsedFinance.paymentMode,
          merchant: parsedFinance.personName,
        },
      });
      outcomes.push(txOut);
      if (txOut.status === 'FAILED') {
        return {
          reply:
            lang === 'en'
              ? `🔒 **Financial Wallet Locked** — ${txOut.error || 'Upgrade or contact Admin to unlock Finance & Khata.'}`
              : lang === 'hi'
              ? `🔒 **फाइनेंशियल वॉलेट लॉक है** — अनलॉक करने के लिए प्लान अपग्रेड करें या एडमिन से संपर्क करें।`
              : `🔒 **ফিন্যান্সিয়াল ওয়ালেট লক করা আছে** — চালু করতে Settings থেকে প্ল্যান আপগ্রেড করুন বা অ্যাডমিনের সাথে যোগাযোগ করুন।`,
          toolOutcomes: outcomes,
        };
      }
    }

    const noteOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_note',
      rawArgs: {
        title: parsedFinance.title,
        content: `${parsedFinance.originalText}\n[₹${parsedFinance.amount.toFixed(2)} • ${parsedFinance.paymentMode}]`,
        category: parsedFinance.direction === 'EXPENSE' ? 'খরচ' : 'আয়',
      },
    });
    outcomes.push(noteOut);

    const reply =
      lang === 'en'
        ? `### ✅ Transaction & Note Saved\n- **Type:** ${parsedFinance.direction}\n- **Amount:** ₹${parsedFinance.amount.toFixed(2)}\n- **Exact Note:** "${parsedFinance.originalText}"\n- **Category:** ${parsedFinance.categoryName}`
        : lang === 'hi'
        ? `### ✅ हिसाब व नोट सुरक्षित सहेजा गया\n- **प्रकार:** ${parsedFinance.direction === 'EXPENSE' ? 'खर्च' : 'आय'}\n- **राशि:** ₹${parsedFinance.amount.toFixed(2)}\n- **मुख्य नोट:** "${parsedFinance.originalText}"\n- **श्रेणी:** ${parsedFinance.categoryName}`
        : `### ✅ অটোমেটিক হিসাব ও নোট সেভ হয়েছে\n- **ধরন:** ${parsedFinance.direction === 'EXPENSE' ? 'খরচ' : 'টাকা পাওয়া'}\n- **পরিমাণ:** ₹${parsedFinance.amount.toFixed(2)}\n- **মূল লেখা (নোট):** "${parsedFinance.originalText}"\n- **ক্যাটাগরি:** ${parsedFinance.categoryName}`;
    return { reply, toolOutcomes: outcomes };
  }

  // 1. Total Reminder & Alarm Engine
  const parsedReminder = parseNaturalReminder(text, params.timezone);
  if (parsedReminder) {
    const out = await executeControlledTool({
      userId: params.userId,
      toolName: 'create_reminder',
      rawArgs: {
        title: parsedReminder.title,
        description: parsedReminder.hasExplicitReminderMessage
          ? `Alarm speaks: "${parsedReminder.spokenMessage}"\nOriginal: ${parsedReminder.originalText}`
          : undefined,
        scheduledAtIso: parsedReminder.scheduledAtUtc,
        category: parsedReminder.category,
        priority: parsedReminder.priority,
        isRecurring: Boolean(parsedReminder.recurrenceFrequency),
        frequency: parsedReminder.recurrenceFrequency,
      },
    });
    outcomes.push(out);
    if (out.status === 'SUCCESS') {
      if (parsedReminder.hasExplicitReminderMessage) {
        const noteDate = new Date(parsedReminder.scheduledAtUtc).toLocaleDateString('en-CA', { timeZone: params.timezone });
        await prisma.note
          .create({
            data: {
              userId: params.userId,
              title: `⏰ ${parsedReminder.spokenMessage.slice(0, 175)}`,
              content: `অ্যালার্ম সময়: ${parsedReminder.humanScheduleDesc}\nবাজার সময় বলবে: "${parsedReminder.spokenMessage}"\nমূল ভয়েস: ${parsedReminder.originalText}`,
              category: 'Alarm Note',
              forDate: noteDate,
              tags: ['alarm-reminder'],
            },
          })
          .catch(() => undefined);
      }
      const reply =
        lang === 'en'
          ? `### ⏰ Alarm & Reminder Set!\n- **Spoken Message at Alarm:** "${parsedReminder.spokenMessage}"\n- **Time (${params.timezone}):** ${parsedReminder.humanScheduleDesc}${
              parsedReminder.recurrenceFrequency ? ` (Repeats: **${parsedReminder.recurrenceFrequency}**)` : ''
            }\n- **Category:** ${parsedReminder.category}${
              parsedReminder.hasExplicitReminderMessage ? '\n- **Saved Note:** Added cleanly to your Notes as an Alarm Note.' : ''
            }\n\nWhen the alarm rings, Digidoost will ring and speak this message aloud!`
          : lang === 'hi'
          ? `### ⏰ अलार्म व रिमाइंडर सेट हो गया!\n- **अलार्म बजने पर बोलेगा:** "${parsedReminder.spokenMessage}"\n- **समय (${params.timezone}):** ${parsedReminder.humanScheduleDesc}${
              parsedReminder.recurrenceFrequency ? ` (दोहराव: **${parsedReminder.recurrenceFrequency}**)` : ''
            }\n- **श्रेणी:** ${parsedReminder.category}${
              parsedReminder.hasExplicitReminderMessage ? '\n- **नोट:** यह संदेश आपके Notes में भी साफ लिख दिया गया है।' : ''
            }\n\nनिर्धारित समय पर अलार्म बजेगा और यह संदेश बोलकर सुनाएगा!`
          : `### ⏰ অ্যালার্ম ও রিমাইন্ডার সেট হয়ে গেছে!\n- **অ্যালার্ম বাজার সময় বলবে:** "${parsedReminder.spokenMessage}"\n- **সময় (${params.timezone}):** ${parsedReminder.humanScheduleDesc}${
              parsedReminder.recurrenceFrequency ? ` (পুনরাবৃত্তি: **${parsedReminder.recurrenceFrequency}**)` : ''
            }\n- **ক্যাটাগরি:** ${parsedReminder.category}${
              parsedReminder.hasExplicitReminderMessage ? '\n- **নোট:** বোঝার সুবিধার জন্য আপনার Notes-এও পরিষ্কারভাবে লিখে রাখা হয়েছে।' : ''
            }\n\nনির্ধারিত সময়ে অ্যালার্ম বেজে উঠবে এবং ঠিক এই কথাটাই মুখে বলে শোনাবে!`;
      return { reply, toolOutcomes: outcomes };
    }
  }

  // 2. Python AI NLU Sidecar enrichment if running
  const contacts = await prisma.contact.findMany({
    where: { userId: params.userId },
    select: { name: true, phone: true },
    take: 25,
  });
  const pyHint = await queryPythonAiEngine({
    text,
    timezone: params.timezone,
    assistantName: params.assistantName,
    locale: lang,
    contacts,
  });

  // 3. Calculator
  if (/^[\d\s+\-*/().^%]+$/.test(text.replace(/×/g, '*').replace(/÷/g, '/')) || /^calc(?:ulate)?\s+/i.test(text)) {
    const expr = text.replace(/^calc(?:ulate)?\s+/i, '');
    const calcOut = await executeControlledTool({
      userId: params.userId,
      toolName: 'calculate_math',
      rawArgs: { expression: expr },
    });
    outcomes.push(calcOut);
    if (calcOut.status === 'SUCCESS') {
      const c = calcOut.data as { expression: string; result: number };
      return {
        reply: `### 🧮 ${lang === 'en' ? 'Calculation Result' : lang === 'hi' ? 'गणना परिणाम' : 'হিসাবের ফলাফল'}\n\`${c.expression}\` = **${c.result}**`,
        toolOutcomes: outcomes,
      };
    }
  }

  // 4. Daily summary / Reminders view
  if (/(সব\s+রিমাইন্ডার|রিমাইন্ডার\s+দেখাও|summary|show\s+reminders|सार|सारांश|सभी\s+अलार्म|সারাদিনের\s+হিসাব|সারাংশ)/i.test(lower)) {
    const sumOut = await executeControlledTool({ userId: params.userId, toolName: 'generate_daily_summary', rawArgs: {} });
    outcomes.push(sumOut);
    const activeReminders = await prisma.reminder.findMany({
      where: { userId: params.userId, status: { in: ['PENDING', 'SNOOZED', 'TRIGGERED'] } },
      orderBy: { scheduledAt: 'asc' },
      take: 6,
    });
    const d = (sumOut.data ?? {}) as {
      currency?: string;
      monthIncome?: string;
      monthExpense?: string;
      totalBalance?: string;
      pendingTasks?: number;
    };
    const remList = activeReminders.length
      ? activeReminders.map((r, i) => `${i + 1}. **${r.title}** (${r.category})`).join('\n')
      : lang === 'en'
      ? 'No upcoming alarms right now.'
      : lang === 'hi'
      ? 'अभी कोई आगामी अलार्म नहीं है।'
      : 'এখন কোনো আসন্ন অ্যালার্ম নেই।';

    const reply =
      lang === 'en'
        ? `### 📊 Your Daily Summary & Alarms\n- **Total Balance:** ${d.currency || 'INR'} ${d.totalBalance || '0'}\n- **Month Income / Expense:** ${d.currency || 'INR'} ${d.monthIncome || '0'} / ${d.monthExpense || '0'}\n- **Pending Tasks:** ${d.pendingTasks ?? 0}\n\n**Upcoming Alarms:**\n${remList}`
        : lang === 'hi'
        ? `### 📊 आपका दैनिक सारांश और अलार्म\n- **कुल बैलेंस:** ${d.currency || 'INR'} ${d.totalBalance || '0'}\n- **इस माह आय / खर्च:** ${d.currency || 'INR'} ${d.monthIncome || '0'} / ${d.monthExpense || '0'}\n- **लंबित कार्य:** ${d.pendingTasks ?? 0}\n\n**आगामी अलार्म:**\n${remList}`
        : `### 📊 আপনার সারাদিনের হিসাব ও অ্যালার্ম\n- **মোট ব্যালেন্স:** ${d.currency || 'INR'} ${d.totalBalance || '0'}\n- **এই মাসের আয় / খরচ:** ${d.currency || 'INR'} ${d.monthIncome || '0'} / ${d.monthExpense || '0'}\n- **বাকি কাজ:** ${d.pendingTasks ?? 0}টি\n\n**আসন্ন অ্যালার্মসমূহ:**\n${remList}`;
    return { reply, toolOutcomes: outcomes };
  }

  if (params.webSearchEnabled) {
    const results = await performWebSearch(text, 6, lang);
    outcomes.push({
      toolName: 'web_search',
      status: results.length > 0 ? 'SUCCESS' : 'FAILED',
      data: { query: text, results },
    });
    return {
      reply: formatWebSearchResultsMarkdown(text, results, lang),
      toolOutcomes: outcomes,
    };
  }

  const hintBanner = params.attachmentContext
    ? lang === 'en'
      ? `\n\n📎 **Attached File:** Received safely.`
      : lang === 'hi'
      ? `\n\n📎 **संलग्न फ़ाइल:** प्राप्त हो गई है।`
      : `\n\n📎 **সংযুক্ত ডকুমেন্ট:** আপনার ফাইলটি গ্রহণ করা হয়েছে। নির্দিষ্ট প্রশ্ন লিখলে উত্তর দিতে পারব।`
    : '';

  // Keep pyHint unused fallback guard clean so honest Q&A guidance is always returned when no LLM key is active.
  void pyHint;

  if (lang === 'en') {
    return {
      reply: `I'm **${params.assistantName}**, your everyday companion! I can set alarms & reminders, track expenses & debts, save notes, open WhatsApp shortcuts, translate between Bengali/Hindi/English, and search the web.\n\nTry saying:\n- ⏰ \`Set alarm in 10 minutes\`\n- 📲 \`Message a friend on WhatsApp saying see you tomorrow\`\n- 💰 \`Spent 50 on groceries today\`\n- 🌐 \`Translate good morning to Bengali\`` + hintBanner,
      toolOutcomes: outcomes,
    };
  }
  if (lang === 'hi') {
    return {
      reply: `मैं **${params.assistantName}** हूँ, आपका रोज़मर्रा का साथी! मैं अलार्म और रिमाइंडर लगा सकता हूँ, खर्च व उधार जोड़ सकता हूँ, नोट्स सहेज सकता हूँ, व्हाट्सएप शॉर्टकट खोल सकता हूँ, अनुवाद कर सकता हूँ और वेब पर जानकारी खोज सकता हूँ।\n\nयह आज़माएँ:\n- ⏰ \`10 मिनट बाद अलार्म लगा दो\`\n- 💰 \`आज 50 रुपये खर्च हुए\`\n- 🌐 \`Good morning हिंदी में अनुवाद करो\`` + hintBanner,
      toolOutcomes: outcomes,
    };
  }

  return {
    reply: `আমি **${params.assistantName}**, আপনার প্রতিদিনের ডিজিটাল বন্ধু! আমি অ্যালার্ম ও রিমাইন্ডার সেট করতে পারি, খরচ ও দেনা-পাওনা লিখতে পারি, নোট সেভ করতে পারি, WhatsApp শর্টকাট খুলতে পারি, বাংলা/হিন্দি/ইংরেজি অনুবাদ করতে পারি এবং ওয়েব সার্চ করতে পারি।\n\nএখনই চেষ্টা করুন:\n- ⏰ \`১০ মিনিট পর একটা অ্যালার্ম দাও\`\n- 📲 \`বন্ধুকে হোয়াটসঅ্যাপ করো কাল দেখা হবে\`\n- 💰 \`আজকে ৫০ টাকা খরচ হয়েছে চাল কিনতে\`\n- 🌐 \`Good morning বাংলায় ট্রান্সলেট করো\`` + hintBanner,
    toolOutcomes: outcomes,
  };
}

async function executeTurnCore(params: {
  userId: string;
  conversationId?: string;
  message: string;
  channel?: 'WEB' | 'VOICE' | 'QUICK_ASK';
  preferredProvider?: string;
  webSearchEnabled?: boolean;
  attachmentIds?: string[];
  sse?: StreamEventWriter;
  signal?: AbortSignal;
}) {
  const injectionCheck = detectPromptInjection(params.message);
  if (injectionCheck.isInjected) {
    throw new BadRequestError(injectionCheck.reason || 'Request rejected by safety guardrails', {
      code: 'PROMPT_INJECTION_BLOCKED',
      patterns: injectionCheck.matchedPatterns,
    });
  }

  const cleanInput = redactSensitiveData(params.message).redactedText;

  let conversation = params.conversationId
    ? await prisma.conversation.findUnique({ where: { id: params.conversationId } })
    : null;
  if (conversation && conversation.userId !== params.userId) {
    conversation = null;
  }
  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: {
        userId: params.userId,
        title: cleanInput.slice(0, 64),
        channel: params.channel || 'WEB',
      },
    });
  }

  const [pref, persona, memories, history, candidates] = await Promise.all([
    prisma.userPreference.findUnique({ where: { userId: params.userId } }),
    prisma.aiPersona.findFirst({ where: { userId: params.userId, isActive: true } }),
    prisma.memory.findMany({ where: { userId: params.userId, isActive: true }, take: 8 }),
    prisma.message.findMany({ where: { conversationId: conversation.id }, orderBy: { createdAt: 'asc' }, take: 12 }),
    resolveProviderCandidates(params.userId, params.preferredProvider),
  ]);

  const tz = safeTimezone(pref?.timezone);
  const assistantName = persona?.name || 'দিগিদোস্ত';
  const locale = pref?.locale || 'bn';

  let attachmentContext = '';
  if (params.attachmentIds && params.attachmentIds.length > 0) {
    const files = await prisma.attachment.findMany({
      where: { id: { in: params.attachmentIds }, userId: params.userId },
      select: { originalName: true, mimeType: true, sizeBytes: true },
    });
    if (files.length > 0) {
      attachmentContext = files.map((f) => `${f.originalName} (${f.mimeType})`).join(', ');
    }
  }

  const userMsgRecord = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: 'USER',
      content: cleanInput,
    },
  });

  params.sse?.send('ready', { conversationId: conversation.id, userMessageId: userMsgRecord.id });

  const toolOutcomes: ToolExecutionOutcome[] = [];
  let finalText = '';
  let usedProvider = 'DIGIDOOST_COMPANION';
  let usedModel = 'bengali-pa-nlu-v2';
  let usedFallback = false;

  // 0. Fast & accurate Translation Engine (runs BEFORE reminders/finance so phrases like "Translate 'see you at 5pm' to Bengali" never set alarms!)
  const uiFallbackLang: 'bn' | 'hi' | 'en' = locale === 'hi' ? 'hi' : locale === 'en' ? 'en' : 'bn';
  const transIntent = detectTranslationIntent(cleanInput, uiFallbackLang);
  if (transIntent) {
    let sourceToTranslate = transIntent.sourceText;
    if (!sourceToTranslate && transIntent.needsPreviousMessage) {
      const prevMsg = [...history].reverse().find((h) => h.content && h.content.trim() && h.role === 'ASSISTANT') ||
        [...history].reverse().find((h) => h.content && h.content.trim());
      if (prevMsg) {
        sourceToTranslate = prevMsg.content.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*#`_~>]/g, '').trim();
      }
    }

    if (sourceToTranslate) {
      try {
        const tr = await translateTextFast(sourceToTranslate, transIntent.targetLang);
        const uiLang = detectMessageLanguage(cleanInput, uiFallbackLang);
        finalText = formatTranslationReply(sourceToTranslate, tr.translatedText, transIntent.targetLang, uiLang);
        usedProvider = 'DIGIDOOST_TRANSLATE';
        usedModel = 'gtx-neural-fast';
      } catch (trErr) {
        logger.warn({ err: (trErr as Error).message }, 'Fast translate failed; will fall back to LLM');
      }
    } else {
      finalText =
        uiFallbackLang === 'en'
          ? 'Please share the exact word or sentence you want translated (e.g., `Translate Good morning to Bengali`).'
          : uiFallbackLang === 'hi'
          ? 'कृपया वह वाक्य लिखें जिसका अनुवाद करना है (जैसे: `Translate Good morning to Hindi`)।'
          : 'কোন লেখাটি অনুবাদ করতে চান তা লিখুন বা বলুন (যেমন: `Good morning বাংলায় ট্রান্সলেট করো`)।';
      usedProvider = 'DIGIDOOST_TRANSLATE';
      usedModel = 'gtx-neural-fast';
    }
  }

  // Deterministic Local + Python Fast Path for reliable actions (no hallucination)
  const localFastResult = !finalText
    ? await executeLocalCompanionIntelligence({
        userId: params.userId,
        userMessage: cleanInput,
        timezone: tz,
        assistantName,
        locale,
        webSearchEnabled: false,
        attachmentContext,
      })
    : { reply: finalText, toolOutcomes: [] };

  // When Web Search is ON, perform real multi-source search and let the LLM summarize cleanly with sources (or return crisp formatted results if LLM unavailable).
  if (!finalText && params.webSearchEnabled) {
    const searchLang = detectMessageLanguage(cleanInput, uiFallbackLang);
    const liveResults = await performWebSearch(cleanInput, 6, searchLang);
    toolOutcomes.push({
      toolName: 'web_search',
      status: liveResults.length > 0 ? 'SUCCESS' : 'FAILED',
      data: { query: cleanInput, results: liveResults },
    });
    const formattedSources = formatWebSearchResultsMarkdown(cleanInput, liveResults, searchLang);

    if (candidates.length > 0 && liveResults.length > 0) {
      const srcContext = liveResults
        .map((r, i) => `[${i + 1}] ${r.title} (${r.source || 'Web'})\nURL: ${r.url}\nSnippet: ${r.snippet}`)
        .join('\n\n');
      const langRule =
        searchLang === 'en'
          ? 'Write strictly in clear English.'
          : searchLang === 'hi'
          ? 'Write strictly in natural Hindi (हिन्दी).'
          : 'Write strictly in clear, natural Bengali (বাংলা).';
      for (const creds of candidates) {
        try {
          const aiWeb = await callAiProvider({
            creds,
            messages: [
              {
                role: 'system',
                content: `You are ${assistantName}. Answer the user's question accurately using ONLY the live web search snippets below. ${langRule} Summarize clearly in 3-5 sentences and cite sources with markdown links.`,
              },
              {
                role: 'user',
                content: `Question: ${cleanInput}\n\nLive Web Search Results:\n${srcContext}`,
              },
            ],
            tools: [],
          });
          if (aiWeb.content?.trim()) {
            usedProvider = creds.provider;
            usedModel = creds.modelName;
            finalText = `${aiWeb.content.trim()}\n\n---\n${formattedSources}`;
            await prisma.aiUsageLog
              .create({
                data: {
                  userId: params.userId,
                  conversationId: conversation.id,
                  provider: creds.provider,
                  model: creds.modelName,
                  promptTokens: aiWeb.usage.promptTokens,
                  completionTokens: aiWeb.usage.completionTokens,
                  totalTokens: aiWeb.usage.totalTokens,
                  success: true,
                },
              })
              .catch(() => undefined);
            break;
          }
        } catch (err) {
          logger.warn({ err: (err as Error).message }, 'Web search AI summary failed; returning structured live links');
        }
      }
    }
    if (!finalText) {
      finalText = formattedSources;
      usedProvider = 'DIGIDOOST_WEB_SEARCH';
      usedModel = 'wiki-gnews-ddg-live';
    }
  } else if (!finalText && (localFastResult.toolOutcomes.length > 0 || candidates.length === 0)) {
    finalText = localFastResult.reply;
    toolOutcomes.push(...localFastResult.toolOutcomes);
  } else if (!finalText) {
    const memoryContext = memories.length
      ? `\nKnown user preferences/memories:\n${memories.map((m) => `- ${m.key}: ${m.content}`).join('\n')}`
      : '';
    const requestedBn = /(বাংলায়|বাংলায়|বাংলাতে|\bin bengali\b|\bin bangla\b)/i.test(cleanInput);
    const requestedHi = /(হিন্দিতে|हिन्दी\s*में|हिंदी\s*में|\bin hindi\b)/i.test(cleanInput);
    const requestedEn = /(ইংরেজিতে|\bin english\b)/i.test(cleanInput);
    const effectiveLang = requestedBn ? 'bn' : requestedHi ? 'hi' : requestedEn ? 'en' : detectMessageLanguage(cleanInput, locale);
    const langInstruction =
      effectiveLang === 'en'
        ? 'Respond strictly in clear English.'
        : effectiveLang === 'hi'
        ? 'Respond strictly in natural Hindi (हिन्दी).'
        : 'Respond strictly in warm natural Bengali (বাংলা).';
    const sysPrompt = `You are ${assistantName}, the user's warm, helpful digital friend & all-day personal assistant. ${langInstruction} Timezone: ${tz}, Currency: ${pref?.currency || 'INR'}. Answer general knowledge questions directly and concisely without unnecessary tool calls; only call web_search when the user explicitly asks to search the web or needs very recent real-time news. Never fabricate database records or external WhatsApp delivery — always invoke the authenticated backend tools and report real results.${memoryContext}`;

    const chatMessages: AiChatMessage[] = [
      { role: 'system', content: sysPrompt },
      ...history.map((h) => ({ role: h.role.toLowerCase() as 'user' | 'assistant', content: h.content })),
      { role: 'user', content: cleanInput },
    ];

    const activeTools = params.webSearchEnabled
      ? AI_TOOL_DECLARATIONS
      : AI_TOOL_DECLARATIONS.filter((t) => t.name !== 'web_search');

    for (const creds of candidates) {
      try {
        let aiRes;
        try {
          aiRes = await callAiProvider({ creds, messages: chatMessages, tools: activeTools });
        } catch (toolErr) {
          logger.warn({ provider: creds.provider, model: creds.modelName, err: (toolErr as Error).message }, 'AI call with tools failed; retrying plain Q&A without tools');
          aiRes = await callAiProvider({ creds, messages: chatMessages, tools: [] });
        }
        usedProvider = creds.provider;
        usedModel = creds.modelName;

        for (const tc of aiRes.toolCalls) {
          const outcome = await executeControlledTool({
            userId: params.userId,
            toolName: tc.name,
            rawArgs: tc.arguments,
          });
          toolOutcomes.push(outcome);
        }

        let synthesized = aiRes.content?.trim() || '';
        if (!synthesized && toolOutcomes.length > 0) {
          const contextLines = toolOutcomes.map((o) => {
            if (o.toolName === 'web_search' && o.status === 'SUCCESS') {
              const results = ((o.data as { results?: WebSearchResultItem[] })?.results ?? []).slice(0, 5);
              return `web_search results:\n${results.map((r) => `- ${r.title}: ${r.snippet} (${r.url})`).join('\n')}`;
            }
            return `${o.toolName} (${o.status}): ${JSON.stringify(o.data ?? o.error ?? '').slice(0, 600)}`;
          });
          try {
            const followUp = await callAiProvider({
              creds,
              messages: [
                ...chatMessages,
                {
                  role: 'user',
                  content: `Real backend tool outputs:\n${contextLines.join('\n\n')}\n\nNow write a clear, accurate, direct reply to my question based on these real results. Do not just list tool names.`,
                },
              ],
              tools: [],
            });
            synthesized = followUp.content?.trim() || '';
            aiRes.usage.promptTokens += followUp.usage.promptTokens;
            aiRes.usage.completionTokens += followUp.usage.completionTokens;
            aiRes.usage.totalTokens += followUp.usage.totalTokens;
          } catch (synthErr) {
            logger.warn({ err: (synthErr as Error).message }, 'Tool result synthesis call failed');
          }
          if (!synthesized) {
            const ws = toolOutcomes.find((o) => o.toolName === 'web_search' && o.status === 'SUCCESS');
            const wsResults = ((ws?.data as { results?: WebSearchResultItem[] })?.results ?? []).slice(0, 4);
            if (wsResults.length > 0) {
              synthesized = wsResults.map((r) => `- **[${r.title}](${r.url})** — ${r.snippet}`).join('\n');
            } else if (ws) {
              synthesized =
                effectiveLang === 'en'
                  ? 'Web search returned no live results right now. Please try again shortly.'
                  : effectiveLang === 'hi'
                  ? 'अभी वेब खोज में कोई लाइव परिणाम नहीं मिला। कृपया थोड़ी देर बाद पुनः प्रयास करें।'
                  : 'এই মুহূর্তে ওয়েব সার্চে কোনো ফলাফল পাওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।';
            } else {
              synthesized = toolOutcomes
                .map((o) => `• ${o.toolName}: ${o.error || o.status}`)
                .join('\n');
            }
          }
        }

        finalText = synthesized || localFastResult.reply;

        await prisma.aiUsageLog.create({
          data: {
            userId: params.userId,
            conversationId: conversation.id,
            provider: creds.provider,
            model: creds.modelName,
            promptTokens: aiRes.usage.promptTokens,
            completionTokens: aiRes.usage.completionTokens,
            totalTokens: aiRes.usage.totalTokens,
            success: true,
          },
        });
        break;
      } catch (err) {
        logger.warn({ provider: creds.provider, model: creds.modelName, err: (err as Error).message }, 'AI provider call failed');
        await prisma.aiUsageLog
          .create({
            data: {
              userId: params.userId,
              conversationId: conversation.id,
              provider: creds.provider,
              model: creds.modelName,
              promptTokens: 0,
              completionTokens: 0,
              totalTokens: 0,
              success: false,
              errorMessage: (err as Error).message?.slice(0, 240) || 'Provider request failed',
            },
          })
          .catch(() => undefined);
        usedFallback = true;
      }
    }

    if (!finalText) {
      finalText = localFastResult.reply;
    }
  }

  for (const outcome of toolOutcomes) {
    params.sse?.send('tool', { type: 'tool', outcome });
  }

  if (params.sse) {
    const chunks = finalText.match(/.{1,24}(\s|$)|\S+/g) || [finalText];
    for (const chunk of chunks) {
      if (params.signal?.aborted) break;
      params.sse.send('delta', { type: 'delta', delta: chunk });
    }
  }

  const requiresConfirmation = toolOutcomes.some((t) => t.status === 'CONFIRMATION_REQUIRED');

  const assistantMsg = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      role: 'ASSISTANT',
      content: finalText,
      provider: usedProvider,
      model: usedModel,
      toolCalls: toolOutcomes as unknown as object,
      requiresConfirmation,
      confirmationStatus: requiresConfirmation ? 'PENDING' : 'NONE',
    },
  });

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: new Date() },
  });

  params.sse?.send('done', {
    conversationId: conversation.id,
    messageId: assistantMsg.id,
    assistantMessage: assistantMsg,
    provider: usedProvider,
    model: usedModel,
    toolOutcomes,
  });

  return {
    conversationId: conversation.id,
    userMessage: userMsgRecord,
    assistantMessage: assistantMsg,
    toolOutcomes,
    provider: usedProvider,
    model: usedModel,
    usedFallback,
  };
}

export async function processChatTurn(params: {
  userId: string;
  conversationId?: string;
  message: string;
  channel?: 'WEB' | 'VOICE' | 'QUICK_ASK';
  preferredProvider?: string;
  webSearchEnabled?: boolean;
  attachmentIds?: string[];
}) {
  return executeTurnCore(params);
}

export async function streamChatTurn(params: {
  userId: string;
  conversationId?: string;
  message: string;
  channel?: 'WEB' | 'VOICE' | 'QUICK_ASK';
  preferredProvider?: string;
  webSearchEnabled?: boolean;
  attachmentIds?: string[];
  sse: StreamEventWriter;
  signal: AbortSignal;
}) {
  return executeTurnCore(params);
}

export async function confirmPendingAction(params: { userId: string; messageId: string; approved: boolean }) {
  const msg = await prisma.message.findUnique({
    where: { id: params.messageId },
    include: { conversation: true },
  });
  if (!msg || msg.conversation.userId !== params.userId) {
    throw new BadRequestError('Pending confirmation message not found');
  }

  if (!params.approved) {
    const updated = await prisma.message.update({
      where: { id: msg.id },
      data: { confirmationStatus: 'REJECTED' },
    });
    return { message: updated, outcomes: [] };
  }

  const execs = await prisma.aiToolExecution.findMany({
    where: { messageId: msg.id, userId: params.userId, status: 'CONFIRMATION_REQUIRED' },
  });
  const outcomes: ToolExecutionOutcome[] = [];
  for (const ex of execs) {
    const out = await executeControlledTool({
      userId: params.userId,
      toolName: ex.toolName,
      rawArgs: ex.arguments as Record<string, unknown>,
      bypassConfirmation: true,
    });
    outcomes.push(out);
  }

  const updated = await prisma.message.update({
    where: { id: msg.id },
    data: { confirmationStatus: 'CONFIRMED' },
  });

  return { message: updated, outcomes };
}

export async function summarizeConversationToMemory(params: { userId: string; conversationId: string }) {
  const conv = await prisma.conversation.findUnique({
    where: { id: params.conversationId },
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 10 } },
  });
  if (!conv || conv.userId !== params.userId) {
    throw new BadRequestError('Conversation not found');
  }

  const summary = conv.messages
    .reverse()
    .map((m) => `${m.role}: ${m.content.slice(0, 120)}`)
    .join('\n')
    .slice(0, 1500);

  const memory = await prisma.memory.create({
    data: {
      userId: params.userId,
      category: 'GENERAL',
      key: `Chat Summary: ${conv.title.slice(0, 60)}`,
      content: summary,
      importance: 3,
      sources: {
        create: {
          userId: params.userId,
          sourceType: 'CONVERSATION',
          conversationId: conv.id,
          excerpt: conv.title,
        },
      },
    },
  });

  return memory;
}
