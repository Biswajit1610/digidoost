import { Router } from 'express';
import { DateTime } from 'luxon';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../utils/asyncHandler';
import { UnauthorizedError } from '../../utils/errors';
import { getDayWindowUtc, getUserLocalDateString, safeTimezone } from '../../utils/timezone';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';
import { getFinanceReport } from '../finance/finance.service';
import { getDebtSummaryAndLedger } from '../debts/debts.service';
import { getDayPlan } from '../calendar/calendar.service';

const router = Router();
router.use(requireAuth);

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const pref = await prisma.userPreference.findUnique({ where: { userId } });
    const tz = safeTimezone(pref?.timezone);
    const { startUtc, endUtc } = getDayWindowUtc(tz);
    const todayStr = getUserLocalDateString(tz);

    const entitlements = await getEffectiveEntitlements(userId);
    const financeEnabled = entitlements.features.finance !== false;

    const [
      upcomingReminders,
      pendingTasks,
      completedTasksCount,
      todayEvents,
      routines,
      financeReport,
      debtReport,
      recentNotes,
      unreadNotifications,
      persona,
      todayPlan,
      circleContacts,
      circleInteractions,
    ] = await Promise.all([
      prisma.reminder.findMany({
        where: { userId, status: { in: ['PENDING', 'SNOOZED', 'TRIGGERED'] } },
        orderBy: { scheduledAt: 'asc' },
        take: 6,
      }),
      prisma.task.findMany({
        where: { userId, status: { in: ['TODO', 'IN_PROGRESS', 'UPCOMING'] } },
        orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }],
        take: 8,
      }),
      prisma.task.count({ where: { userId, status: 'COMPLETED' } }),
      prisma.calendarEvent.findMany({
        where: { userId, startsAt: { gte: startUtc, lte: endUtc }, status: { not: 'CANCELLED' } },
        orderBy: { startsAt: 'asc' },
        take: 8,
      }),
      prisma.routine.findMany({
        where: { userId, isActive: true },
        include: { logs: { where: { logDate: todayStr } } },
        orderBy: { targetTime: 'asc' },
      }),
      getFinanceReport(userId, 6),
      getDebtSummaryAndLedger(userId),
      prisma.note.findMany({
        where: { userId, isArchived: false },
        include: { contact: { select: { id: true, name: true } } },
        orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
        take: 6,
      }),
      prisma.notification.count({ where: { userId, isRead: false } }),
      prisma.aiPersona.findFirst({ where: { userId, isActive: true }, orderBy: { createdAt: 'desc' } }),
      getDayPlan(userId, todayStr),
      prisma.contact.findMany({
        where: { userId },
        select: { id: true, contactFrequencyDays: true, lastContactedAt: true },
      }),
      prisma.contactInteraction.findMany({
        where: { userId },
        select: { contactId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
    ]);

    const latestByContact = new Map<string, Date>();
    for (const ci of circleInteractions) {
      if (!latestByContact.has(ci.contactId)) latestByContact.set(ci.contactId, ci.createdAt);
    }
    const nowMs = Date.now();
    let circleConnectedCount = 0;
    for (const c of circleContacts) {
      const ref = latestByContact.get(c.id) || c.lastContactedAt;
      if (ref) {
        const diffDays = Math.max(0, Math.floor((nowMs - ref.getTime()) / 86400_000));
        if (diffDays < (c.contactFrequencyDays || 15)) circleConnectedCount += 1;
      }
    }
    const contactConnection = {
      totalContacts: circleContacts.length,
      connectedCount: circleConnectedCount,
      notConnectedCount: Math.max(0, circleContacts.length - circleConnectedCount),
    };

    const normalizedRoutines = routines.map((r) => {
      const doseTimes =
        Array.isArray(r.doseTimes) && r.doseTimes.length > 0
          ? Array.from(new Set((r.doseTimes as string[]).filter((t) => /^\d{2}:\d{2}$/.test(t))))
          : [r.targetTime];
      const doseLogs: Record<string, (typeof r.logs)[number]> = {};
      for (const slot of doseTimes) {
        const matched = r.logs.find((l) => l.doseTime === slot) || (doseTimes.length === 1 ? r.logs[0] : undefined);
        if (matched) doseLogs[slot] = matched;
      }
      return { ...r, doseTimes, doseLogs };
    });

    const todayMedicines = normalizedRoutines.filter((r) => r.type === 'MEDICINE');

    const completedRoutinesToday = normalizedRoutines.filter((r) => r.logs.some((l) => l.status === 'COMPLETED')).length;
    const totalTasksForRate = pendingTasks.length + completedTasksCount;
    const productivityPct = totalTasksForRate > 0 ? Math.round((completedTasksCount / totalTasksForRate) * 100) : 0;

    const locale = pref?.locale || 'en';
    const dailySummaryLines =
      locale === 'bn'
        ? [
            `আসন্ন রিমাইন্ডার ${upcomingReminders.length}টি এবং সক্রিয় কাজ ${pendingTasks.length}টি রয়েছে।`,
            `আজকের রুটিন সম্পন্ন: ${completedRoutinesToday}/${routines.length}টি।`,
            `কনট্যাক্ট-টু-কানেকশন: ${contactConnection.connectedCount}/${contactConnection.totalContacts} জন সংযুক্ত।`,
            ...(financeEnabled
              ? [
                  `এই মাসের আয় ${financeReport.currency} ${financeReport.currentMonth.income} এবং খরচ ${financeReport.currency} ${financeReport.currentMonth.expense}।`,
                  `পাওনা (Receivable): ${financeReport.currency} ${debtReport.summary.totalLentOutstanding}, দেনা (Payable): ${financeReport.currency} ${debtReport.summary.totalBorrowedOutstanding}।`,
                ]
              : []),
          ]
        : locale === 'hi'
        ? [
            `आपके ${upcomingReminders.length} आगामी अलार्म और ${pendingTasks.length} लंबित कार्य हैं।`,
            `आज की दिनचर्या पूर्ण: ${completedRoutinesToday}/${routines.length}।`,
            `कॉन्टैक्ट-टू-कनेक्शन: ${contactConnection.connectedCount}/${contactConnection.totalContacts} लोग जुड़े हुए हैं।`,
            ...(financeEnabled
              ? [
                  `इस महीने आय ${financeReport.currency} ${financeReport.currentMonth.income} और खर्च ${financeReport.currency} ${financeReport.currentMonth.expense} है।`,
                  `लेना बाकी: ${financeReport.currency} ${debtReport.summary.totalLentOutstanding}, देना बाकी: ${financeReport.currency} ${debtReport.summary.totalBorrowedOutstanding}।`,
                ]
              : []),
          ]
        : [
            `You have ${upcomingReminders.length} upcoming reminders and ${pendingTasks.length} pending tasks.`,
            `Today's routines completed: ${completedRoutinesToday}/${routines.length}.`,
            `Contact to Connection: ${contactConnection.connectedCount}/${contactConnection.totalContacts} connected.`,
            ...(financeEnabled
              ? [
                  `Monthly income ${financeReport.currency} ${financeReport.currentMonth.income} vs expense ${financeReport.currency} ${financeReport.currentMonth.expense}.`,
                  `Receivable: ${financeReport.currency} ${debtReport.summary.totalLentOutstanding}, Payable: ${financeReport.currency} ${debtReport.summary.totalBorrowedOutstanding}.`,
                ]
              : []),
          ];

    res.json({
      success: true,
      data: {
        timezone: tz,
        todayDate: todayStr,
        persona,
        unreadNotifications,
        upcomingReminders,
        pendingTasks,
        completedTasksCount,
        productivityPct,
        todayEvents,
        routines: {
          items: normalizedRoutines,
          completedToday: completedRoutinesToday,
          totalActive: routines.length,
        },
        contactConnection,
        finance: financeEnabled
          ? financeReport
          : {
              ...financeReport,
              locked: true,
            },
        debts: debtReport.summary,
        recentNotes,
        todayMedicines,
        todayTimeline: todayPlan.timeline,
        dailySummary: dailySummaryLines.join(' '),
      },
    });
  })
);

router.get(
  '/pa-briefing',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const userId = req.user.id;
    const pref = await prisma.userPreference.findUnique({ where: { userId } });
    const tz = safeTimezone(pref?.timezone || 'Asia/Kolkata');
    const nowLocal = DateTime.now().setZone(tz);
    const hour = nowLocal.hour;
    const todayStr = getUserLocalDateString(tz);
    const { startUtc } = getDayWindowUtc(tz);
    const horizonUtc = nowLocal.plus({ days: 2 }).endOf('day').toUTC().toJSDate();

    const [profile, persona, routines, debts, upcomingEvents, pendingTasks, upcomingReminders, finance, contactsCount] =
      await Promise.all([
        prisma.userProfile.findUnique({ where: { userId } }),
        prisma.aiPersona.findFirst({ where: { userId, isActive: true }, orderBy: { createdAt: 'desc' } }),
        prisma.routine.findMany({
          where: { userId, isActive: true },
          include: { logs: { where: { logDate: todayStr }, take: 1 } },
          orderBy: { targetTime: 'asc' },
        }),
        prisma.debt.findMany({
          where: { userId, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] } },
          include: { contact: true },
          orderBy: { dueDate: 'asc' },
        }),
        prisma.calendarEvent.findMany({
          where: { userId, startsAt: { gte: startUtc, lte: horizonUtc }, status: { not: 'CANCELLED' } },
          orderBy: { startsAt: 'asc' },
          take: 6,
        }),
        prisma.task.findMany({
          where: { userId, status: { in: ['TODO', 'IN_PROGRESS', 'UPCOMING'] } },
          orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }],
          take: 6,
        }),
        prisma.reminder.findMany({
          where: { userId, status: { in: ['PENDING', 'SNOOZED', 'TRIGGERED'] } },
          orderBy: { scheduledAt: 'asc' },
          take: 6,
        }),
        getFinanceReport(userId, 1),
        prisma.contact.count({ where: { userId } }),
      ]);

    const locale = pref?.locale || 'en';
    const dayPart =
      locale === 'bn'
        ? hour < 12
          ? { key: 'MORNING', greeting: 'সুপ্রভাত', mealLabel: 'সকালের জলখাবার ও জল পান করার সময়' }
          : hour < 17
          ? { key: 'AFTERNOON', greeting: 'শুভ দুপুর', mealLabel: 'দুপুরের খাবার ও একটু বিশ্রামের সময়' }
          : hour < 21
          ? { key: 'EVENING', greeting: 'শুভ সন্ধ্যা', mealLabel: 'সন্ধ্যায় হালকা টিফিন / রাতের খাবারের প্রস্তুতি' }
          : { key: 'NIGHT', greeting: 'শুভ রাত্রি', mealLabel: 'রাতের খাবার সেরে ঘুমানোর সময়' }
        : locale === 'hi'
        ? hour < 12
          ? { key: 'MORNING', greeting: 'सुप्रभात', mealLabel: 'सुबह का नाश्ता और पानी पीने का समय' }
          : hour < 17
          ? { key: 'AFTERNOON', greeting: 'शुभ दोपहर', mealLabel: 'दोपहर का खाना और थोड़ा आराम' }
          : hour < 21
          ? { key: 'EVENING', greeting: 'शुभ संध्या', mealLabel: 'शाम का हल्का नाश्ता / रात के खाने की तैयारी' }
          : { key: 'NIGHT', greeting: 'शुभ रात्रि', mealLabel: 'डिनर के बाद सोने की तैयारी' }
        : hour < 12
        ? { key: 'MORNING', greeting: 'Good Morning', mealLabel: 'Morning breakfast & hydration time' }
        : hour < 17
        ? { key: 'AFTERNOON', greeting: 'Good Afternoon', mealLabel: 'Lunch & short midday recharge' }
        : hour < 21
        ? { key: 'EVENING', greeting: 'Good Evening', mealLabel: 'Evening snack / dinner preparation' }
        : { key: 'NIGHT', greeting: 'Good Night', mealLabel: 'Dinner & wind-down for sleep' };

    const mealRoutines = routines.filter((r) => ['BREAKFAST', 'LUNCH', 'DINNER', 'WATER'].includes(r.type));
    const sleepRoutines = routines.filter((r) => ['SLEEP', 'WAKE'].includes(r.type));
    const nextMealRoutine =
      mealRoutines.find((r) => !r.logs.some((l) => l.status === 'COMPLETED')) || mealRoutines[0] || null;
    const sleepRoutine = sleepRoutines.find((r) => r.type === 'SLEEP') || sleepRoutines[0] || null;

    const payables = debts
      .filter((d) => d.direction === 'BORROWED')
      .map((d) => ({
        id: d.id,
        contactName: d.contact?.name || 'Contact',
        phone: d.contact?.whatsappNumber || d.contact?.phone || null,
        upiId: d.contact?.upiId || d.contact?.notes?.match(/[\w.-]+@[\w.-]+/)?.[0] || null,
        amountOutstanding: Number(d.remainingAmount),
        title: d.title,
        dueDate: d.dueDate,
      }));

    const receivables = debts
      .filter((d) => d.direction === 'LENT')
      .map((d) => ({
        id: d.id,
        contactName: d.contact?.name || 'Contact',
        phone: d.contact?.whatsappNumber || d.contact?.phone || null,
        amountOutstanding: Number(d.remainingAmount),
        title: d.title,
        dueDate: d.dueDate,
      }));

    const placesToGo = upcomingEvents.map((ev) => ({
      id: ev.id,
      title: ev.title,
      location: ev.location || 'Scheduled Location',
      startsAt: ev.startsAt,
      mapsUrl: ev.location
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.location)}`
        : null,
    }));

    const doList = pendingTasks.slice(0, 4).map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      dueAt: t.dueAt,
    }));

    const monthIncome = Number(finance.currentMonth.income || 0);
    const monthExpense = Number(finance.currentMonth.expense || 0);
    const avoidList: string[] = [];

    if (hour >= 22) {
      avoidList.push(
        locale === 'en'
          ? 'Past 10 PM — avoid caffeine or bright screens and prepare for restful sleep.'
          : locale === 'hi'
          ? 'रात 10 बजे के बाद चाय/कॉफ़ी और ज़्यादा स्क्रीन से बचें और सोने की तैयारी करें।'
          : 'রাত ১০টা পার হয়েছে — এখন চা/কফি বা বেশি স্ক্রিন এড়িয়ে ঘুমানোর চেষ্টা করুন।'
      );
    } else if (hour >= 13 && hour <= 15) {
      avoidList.push(
        locale === 'en'
          ? 'Avoid working non-stop — drink water and rest your eyes briefly.'
          : locale === 'hi'
          ? 'लगातार काम करने से बचें — थोड़ा पानी पिएं और आंखों को आराम दें।'
          : 'দুপুরে একটানা কাজ না করে একটু জল খান ও চোখ বিশ্রাম দিন।'
      );
    }
    if (monthExpense > monthIncome && monthIncome > 0) {
      avoidList.push(
        locale === 'en'
          ? `Expenses (₹${Math.round(monthExpense)}) exceed monthly income — avoid impulse spending.`
          : locale === 'hi'
          ? `इस माह खर्च (₹${Math.round(monthExpense)}) आय से अधिक है — अनावश्यक खर्च टालें।`
          : `এই মাসে খরচ (₹${Math.round(monthExpense)}) আয়ের চেয়ে বেশি — বাড়তি খরচ কমান।`
      );
    }
    if (payables.length > 0) {
      avoidList.push(
        locale === 'en'
          ? `Remember to pay ${payables[0].contactName} ₹${Math.round(payables[0].amountOutstanding)} on time.`
          : locale === 'hi'
          ? `${payables[0].contactName} को ₹${Math.round(payables[0].amountOutstanding)} समय पर लौटाना न भूलें।`
          : `${payables[0].contactName}-কে ₹${Math.round(payables[0].amountOutstanding)} দিতে হবে — সময়মতো শোধ করুন।`
      );
    }
    if (avoidList.length === 0) {
      avoidList.push(
        locale === 'en'
          ? 'Stay calm, follow your scheduled alarms, and finish top priorities first.'
          : locale === 'hi'
          ? 'अनावश्यक तनाव न लें — अपने तय अलार्म और प्राथमिकताओं के अनुसार आगे बढ़ें।'
          : 'কাজের মাঝে অপ্রয়োজনীয় চিন্তা বাদ দিয়ে রিমাইন্ডার অনুযায়ী এগিয়ে যান।'
      );
    }

    res.json({
      success: true,
      data: {
        timezone: tz,
        localTimeFormatted: nowLocal.setLocale('en-IN').toFormat('hh:mm a • cccc, dd LLL'),
        greeting: `${dayPart.greeting}, ${profile?.displayName || req.user.email.split('@')[0]}`,
        assistantName: persona?.name || (locale === 'en' ? 'Digidoost' : locale === 'hi' ? 'दिगीदोस्त' : 'দিগিদোস্ত'),
        savedContactsCount: contactsCount,
        pillars: {
          whenToEat: {
            headline: nextMealRoutine
              ? `${nextMealRoutine.title} (${nextMealRoutine.targetTime || ''})`
              : dayPart.mealLabel,
            tip:
              locale === 'en'
                ? 'On-time meals and regular water keep energy high all day.'
                : locale === 'hi'
                ? 'समय पर भोजन और पानी आपके शरीर व मन को स्वस्थ रखेंगे।'
                : 'সময়মতো খাওয়া ও জল পান আপনার শরীর ও মন ভালো রাখবে।',
            completedCount: mealRoutines.filter((r) => r.logs.some((l) => l.status === 'COMPLETED')).length,
            totalCount: mealRoutines.length,
          },
          whenToSleep: {
            headline: sleepRoutine
              ? `${sleepRoutine.title} — ${sleepRoutine.targetTime || '22:30'}`
              : locale === 'en'
              ? '10:30 PM — Ideal Bedtime'
              : locale === 'hi'
              ? 'रात 10:30 — सोने का सही समय'
              : 'রাত ১০:৩০ — ঘুমের সেরা সময়',
            tip:
              locale === 'en'
                ? 'Keep screens away before bed and verify tomorrow morning’s alarm.'
                : locale === 'hi'
                ? 'सोने से पहले फोन दूर रखें और सुबह का अलार्म देख लें।'
                : hour >= 21
                ? 'শোয়ার আগে ফোন দূরে রাখুন ও অ্যালার্ম দেখে নিন।'
                : 'রাতে ৭–৮ ঘণ্টা নির্বিঘ্ন ঘুমের পরিকল্পনা রাখুন।',
          },
          whomToPay: {
            payables,
            receivables,
            totalPayable: payables.reduce((sum, p) => sum + p.amountOutstanding, 0),
            totalReceivable: receivables.reduce((sum, r) => sum + r.amountOutstanding, 0),
          },
          whereToGo: placesToGo,
          whatToDoAndAvoid: {
            doList,
            avoidList,
            nextReminder: upcomingReminders[0] || null,
          },
        },
      },
    });
  })
);

export default router;
