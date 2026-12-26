import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import { encryptSecret, generateRandomToken, hashPassword } from '../src/utils/crypto';
import { toPrismaDecimal } from '../src/utils/decimal';
import { ensureUserWhatsappTemplates } from '../src/modules/notifications/whatsappTemplates.routes';
import { ensureDefaultPlansAndSettings } from '../src/modules/admin/siteConfig.service';

const prisma = new PrismaClient();

async function main() {
  await ensureDefaultPlansAndSettings();
  const email = 'demo@digidoost.app';
  const existing = await prisma.user.findUnique({ where: { email } });
  let user = existing;

  if (!user) {
    const passwordHash = await hashPassword('DemoPass123!');
    user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        onboardingCompleted: true,
        referralCode: 'DG-BISWA01',
        profile: {
          create: {
            displayName: 'Biswajit Ruidas',
            firstName: 'Biswajit',
            lastName: 'Ruidas',
            phoneNumber: '+919830099887',
            whatsappNumber: '+919830099887',
            bio: 'Personal Companion Workspace — Kolkata (IST)',
          },
        },
        preferences: {
          create: {
            theme: 'light',
            locale: 'en',
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            quietHoursEnabled: true,
            quietHoursStart: '23:00',
            quietHoursEnd: '06:30',
          },
        },
        aiPersonas: {
          create: {
            name: 'Digidoost',
            style: 'FRIENDLY',
            avatarStyle: 'orb-indigo',
            isActive: true,
          },
        },
      },
    });
  } else {
    console.log('Seed user already present, syncing English-first defaults:', email);
    await prisma.userProfile.upsert({
      where: { userId: user.id },
      update: {
        displayName: 'Biswajit Ruidas',
        firstName: 'Biswajit',
        lastName: 'Ruidas',
        bio: 'Personal Companion Workspace — Kolkata (IST)',
      },
      create: {
        userId: user.id,
        displayName: 'Biswajit Ruidas',
        firstName: 'Biswajit',
        lastName: 'Ruidas',
      },
    });
    await prisma.userPreference.updateMany({
      where: { userId: user.id },
      data: { locale: 'en' },
    });
    await prisma.aiPersona.updateMany({
      where: { userId: user.id },
      data: { name: 'Digidoost' },
    });
    await prisma.user.update({
      where: { id: user.id },
      data: { referralCode: user.referralCode || 'DG-BISWA01' },
    });
  }

  await prisma.userSubscription.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id,
      plan: 'TRIAL',
      status: 'ACTIVE',
      maxAlarmDates: 2,
      priceInr: toPrismaDecimal(0),
      trialEndsAt: new Date(Date.now() + 30 * 86400_000),
    },
  });

  await ensureUserWhatsappTemplates(user.id);

  const starterKhataCats = [
    { name: 'Food & Grocery', type: 'EXPENSE' as const, color: '#D97706', icon: 'utensils', budget: '6000.00' },
    { name: 'Healthcare & Pharmacy', type: 'EXPENSE' as const, color: '#E11D48', icon: 'heart', budget: '2500.00' },
    { name: 'Tuition & Education', type: 'EXPENSE' as const, color: '#2563EB', icon: 'book', budget: '3500.00' },
    { name: 'Personal & Own', type: 'EXPENSE' as const, color: '#7C3AED', icon: 'user', budget: '3000.00' },
  ];

  const nowIst = DateTime.now().setZone('Asia/Kolkata');
  for (const khata of starterKhataCats) {
    let cat = await prisma.category.findFirst({ where: { userId: user.id, name: khata.name } });
    if (!cat) {
      cat = await prisma.category.create({
        data: { userId: user.id, name: khata.name, type: khata.type, color: khata.color, icon: khata.icon, isDefault: true },
      });
    }
    const existingKhataBudget = await prisma.budget.findFirst({
      where: { userId: user.id, categoryId: cat.id, period: 'MONTHLY', isActive: true },
    });
    if (!existingKhataBudget) {
      await prisma.budget.create({
        data: {
          userId: user.id,
          categoryId: cat.id,
          name: `${khata.name} Khata`,
          period: 'MONTHLY',
          limitAmount: toPrismaDecimal(khata.budget),
          currency: 'INR',
          alertThresholdPct: 80,
          startsAt: nowIst.startOf('month').toUTC().toJSDate(),
          endsAt: nowIst.endOf('month').toUTC().toJSDate(),
          isActive: true,
        },
      });
    }
  }

  const existingOverallBudget = await prisma.budget.findFirst({
    where: { userId: user.id, period: 'MONTHLY', categoryId: null, isActive: true },
  });
  if (!existingOverallBudget) {
    await prisma.budget.create({
      data: {
        userId: user.id,
        name: 'Monthly Main Limit',
        period: 'MONTHLY',
        limitAmount: toPrismaDecimal('15000.00'),
        currency: 'INR',
        alertThresholdPct: 80,
        startsAt: nowIst.startOf('month').toUTC().toJSDate(),
        endsAt: nowIst.endOf('month').toUTC().toJSDate(),
        isActive: true,
      },
    });
  }

  const existingMedicines = await prisma.routine.count({
    where: { userId: user.id, type: 'MEDICINE', isActive: true },
  });
  if (existingMedicines === 0) {
    await prisma.routine.createMany({
      data: [
        {
          userId: user.id,
          title: 'Daily Vitamin & BP Course (3 Doses)',
          type: 'MEDICINE',
          targetTime: '08:30',
          doseTimes: ['08:30', '13:30', '21:30'],
          targetDays: [0, 1, 2, 3, 4, 5, 6],
          targetValue: '1 Tablet • After Meal',
        },
      ],
    });
  }

  // Hub-and-Spoke Demo Seed: Family Care, Zero-UI Profile, Encrypted Health Vault, Circle CRM, Wellness
  const existingFamily = await prisma.familyCareProfile.count({ where: { userId: user.id } });
  if (existingFamily === 0) {
    const dadProfile = await prisma.familyCareProfile.create({
      data: {
        userId: user.id,
        name: 'Father (Subhash Ruidas)',
        roleType: 'ELDER',
        ageGroup: '68 yrs',
        phone: '+919830011001',
        whatsappNumber: '+919830011001',
        emergencySosPhone: '+919830011001',
        isSosPrimary: true,
        schoolOrClinic: 'Apollo Multispecialty Clinic, Kolkata',
        allergiesOrNotes: 'Daily BP & evening walk schedule',
        zeroUiToken: `demo-care-${generateRandomToken(8)}`,
        zeroUiEnabled: true,
      },
    });
    const kidProfile = await prisma.familyCareProfile.create({
      data: {
        userId: user.id,
        name: 'Aarav Ruidas',
        roleType: 'CHILD',
        ageGroup: '8 yrs',
        emergencySosPhone: '+919830099887',
        schoolOrClinic: 'South Point School',
        allergiesOrNotes: 'School pickup at 2:30 PM & upcoming flu booster',
        zeroUiToken: `demo-child-${generateRandomToken(8)}`,
        zeroUiEnabled: false,
      },
    });

    await prisma.familyCareItem.createMany({
      data: [
        {
          userId: user.id,
          profileId: dadProfile.id,
          itemType: 'MEDICATION',
          title: 'Evening BP Tablet (Telma 40)',
          scheduleTime: '20:00',
          visibilityScope: 'CAREGIVER_ONLY',
          status: 'PENDING',
        },
        {
          userId: user.id,
          profileId: kidProfile.id,
          itemType: 'VACCINATION',
          title: 'Annual Flu Booster & School Medical Check',
          dueDate: new Date(Date.now() + 5 * 86400_000),
          assignedToName: 'Spouse / Parent',
          visibilityScope: 'SHARED_ALL',
          status: 'PENDING',
        },
        {
          userId: user.id,
          itemType: 'GROCERY',
          title: 'Pick up fresh fruits, milk & pharmacy refill',
          assignedToName: 'Brother / Family',
          visibilityScope: 'SHARED_ALL',
          status: 'PENDING',
        },
      ],
    });

    await prisma.healthVaultEntry.create({
      data: {
        userId: user.id,
        profileId: dadProfile.id,
        title: 'Cardiology Prescription & Emergency Note',
        recordType: 'PRESCRIPTION',
        encryptedPayload: encryptSecret('Telma 40 once nightly after dinner; Blood group B+; Emergency Dr. Sen +919830022211'),
        summaryHint: 'Encrypted with AES-256-GCM',
      },
    });
  }

  const existingWellness = await prisma.wellnessDailyLog.count({ where: { userId: user.id } });
  if (existingWellness === 0) {
    const todayIst = DateTime.now().setZone('Asia/Kolkata');
    for (let offset = 3; offset >= 0; offset--) {
      const d = todayIst.minus({ days: offset }).toFormat('yyyy-MM-dd');
      const busy = offset % 2 === 1;
      await prisma.wellnessDailyLog.create({
        data: {
          userId: user.id,
          logDate: d,
          stepsCount: busy ? 4800 : 7900,
          waterGlasses: busy ? 6 : 8,
          workoutMinutes: busy ? 15 : 35,
          workoutType: busy ? 'Light Stretch' : 'Morning Brisk Walk',
          sleepHours: toPrismaDecimal(busy ? 6.0 : 7.5),
          workHours: toPrismaDecimal(busy ? 10.0 : 8.0),
          stressLevel: busy ? 4 : 2,
          notes: busy ? 'Long work day' : 'Balanced routine',
        },
      });
    }
  }

  await prisma.contact.updateMany({
    where: { userId: user.id, name: 'Sumit Ghosh', lastContactedAt: null },
    data: {
      circleGroup: 'FRIEND',
      lastContactedAt: new Date(Date.now() - 35 * 86400_000),
      contactFrequencyDays: 30,
      birthday: DateTime.now().setZone('Asia/Kolkata').plus({ days: 4 }).toFormat('MM-dd'),
    },
  });

  if (existing) {
    return;
  }

  await prisma.category.createMany({
    data: [
      { userId: user.id, name: 'Salary', type: 'INCOME', color: '#059669', icon: 'wallet', isDefault: true },
      { userId: user.id, name: 'Food & Grocery', type: 'EXPENSE', color: '#D97706', icon: 'utensils', isDefault: true },
      { userId: user.id, name: 'Travel & Commute', type: 'EXPENSE', color: '#2563EB', icon: 'car', isDefault: true },
      { userId: user.id, name: 'Bills & Recharge', type: 'EXPENSE', color: '#4F46E5', icon: 'zap', isDefault: true },
      { userId: user.id, name: 'Healthcare & Pharmacy', type: 'EXPENSE', color: '#E11D48', icon: 'heart', isDefault: true },
    ],
  });

  const foodCat = await prisma.category.findFirst({ where: { userId: user.id, name: 'Food & Grocery' } });
  const salaryCat = await prisma.category.findFirst({ where: { userId: user.id, name: 'Salary' } });

  await prisma.transaction.createMany({
    data: [
      {
        userId: user.id,
        categoryId: salaryCat?.id,
        direction: 'INCOME',
        amount: toPrismaDecimal('55000.00'),
        currency: 'INR',
        title: 'Monthly Salary',
        paymentMode: 'BANK',
        occurredAt: new Date(Date.now() - 5 * 86400_000),
        timezone: 'Asia/Kolkata',
      },
      {
        userId: user.id,
        categoryId: foodCat?.id,
        direction: 'EXPENSE',
        amount: toPrismaDecimal('420.00'),
        currency: 'INR',
        title: 'Weekly Groceries & Vegetables',
        paymentMode: 'UPI',
        occurredAt: new Date(Date.now() - 2 * 86400_000),
        timezone: 'Asia/Kolkata',
      },
    ],
  });

  const rahul = await prisma.contact.create({
    data: {
      userId: user.id,
      name: 'Rahul Bose',
      phone: '+919830011223',
      whatsappNumber: '+919830011223',
      upiId: 'rahul@oksbi',
      relationship: 'Friend',
    },
  });

  await prisma.contact.create({
    data: {
      userId: user.id,
      name: 'Sumit Ghosh',
      phone: '+919830044556',
      whatsappNumber: '+919830044556',
      relationship: 'Colleague',
    },
  });

  const debt = await prisma.debt.create({
    data: {
      userId: user.id,
      contactId: rahul.id,
      direction: 'BORROWED',
      principalAmount: toPrismaDecimal('500.00'),
      paidAmount: toPrismaDecimal('0'),
      remainingAmount: toPrismaDecimal('500.00'),
      currency: 'INR',
      title: 'Borrowed from Rahul - settle tomorrow',
      lentOrBorrowedAt: new Date(),
      dueDate: new Date(Date.now() + 86400_000),
    },
  });

  await prisma.debtPayment.create({
    data: {
      debtId: debt.id,
      userId: user.id,
      amount: toPrismaDecimal('500.00'),
      balanceBefore: toPrismaDecimal('0'),
      balanceAfter: toPrismaDecimal('500.00'),
      entryType: 'INITIAL',
      paymentMethod: 'LEDGER',
      note: 'Initial debt entry',
    },
  });

  const days = [0, 1, 2, 3, 4, 5, 6];
  await prisma.routine.createMany({
    data: [
      { userId: user.id, title: 'Morning Wake & Drink 1 Glass Water', type: 'WAKE', targetTime: '06:30', targetDays: days },
      { userId: user.id, title: 'Morning Breakfast', type: 'BREAKFAST', targetTime: '08:30', targetDays: days },
      { userId: user.id, title: 'Afternoon Lunch', type: 'LUNCH', targetTime: '13:30', targetDays: days },
      { userId: user.id, title: 'Night Wind Down & Sleep Prep', type: 'SLEEP', targetTime: '22:30', targetDays: days },
    ],
  });

  const nextEvening = DateTime.now().setZone('Asia/Kolkata').plus({ hours: 3 });
  const tomorrowMorning = DateTime.now().setZone('Asia/Kolkata').plus({ days: 1 }).set({ hour: 10, minute: 0, second: 0 });
  const tomorrowEvening = DateTime.now().setZone('Asia/Kolkata').plus({ days: 1 }).set({ hour: 18, minute: 30, second: 0 });

  await prisma.calendarEvent.createMany({
    data: [
      {
        userId: user.id,
        title: 'Evening Meetup with Friends (Salt Lake)',
        location: 'Salt Lake Sector V, Kolkata',
        eventType: 'PERSONAL',
        startsAt: nextEvening.toUTC().toJSDate(),
        endsAt: nextEvening.plus({ hours: 1 }).toUTC().toJSDate(),
        timezone: 'Asia/Kolkata',
      },
      {
        userId: user.id,
        title: '10:00 AM - Doctor & Health Checkup',
        location: 'Apollo Clinic, Kolkata',
        eventType: 'APPOINTMENT',
        startsAt: tomorrowMorning.toUTC().toJSDate(),
        endsAt: tomorrowMorning.plus({ hours: 1 }).toUTC().toJSDate(),
        timezone: 'Asia/Kolkata',
      },
      {
        userId: user.id,
        title: '06:30 PM - Monthly Grocery Shopping',
        location: 'Local Market',
        eventType: 'PERSONAL',
        startsAt: tomorrowEvening.toUTC().toJSDate(),
        endsAt: tomorrowEvening.plus({ hours: 1 }).toUTC().toJSDate(),
        timezone: 'Asia/Kolkata',
      },
    ],
  });

  await prisma.reminder.create({
    data: {
      userId: user.id,
      title: '10:30 PM - Put phone away & sleep on time',
      category: 'ROUTINE',
      priority: 'HIGH',
      scheduledAt: DateTime.now().setZone('Asia/Kolkata').plus({ hours: 2 }).toUTC().toJSDate(),
      timezone: 'Asia/Kolkata',
      notifyChannels: ['IN_APP', 'WEB_PUSH'],
    },
  });

  console.log('Seed completed cleanly for:', email);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
