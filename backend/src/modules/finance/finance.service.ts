import { DateTime } from 'luxon';
import { prisma } from '../../config/prisma';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';
import { getDayWindowUtc, getMonthWindowUtc, safeTimezone } from '../../utils/timezone';

export async function getMonthlyLimitStatus(userId: string, year?: number, month?: number) {
  const pref = await prisma.userPreference.findUnique({ where: { userId } });
  const tz = safeTimezone(pref?.timezone);
  const currency = pref?.currency || 'INR';
  const nowLocal = DateTime.now().setZone(tz);
  const { startUtc: monthStart, endUtc: monthEnd } = getMonthWindowUtc(
    tz,
    year ?? nowLocal.year,
    month ?? nowLocal.month
  );

  const [allBudgets, monthTx] = await Promise.all([
    prisma.budget.findMany({
      where: {
        userId,
        period: 'MONTHLY',
        isActive: true,
        startsAt: { lte: monthEnd },
        endsAt: { gte: monthStart },
      },
      include: { category: true },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.transaction.findMany({
      where: {
        userId,
        status: 'COMPLETED',
        occurredAt: { gte: monthStart, lte: monthEnd },
      },
      select: { direction: true, amount: true, categoryId: true, paymentMode: true, paymentStatus: true },
    }),
  ]);

  const khataBudgets = allBudgets.filter((b) => b.categoryId !== null);
  const legacyOverallBudget = allBudgets.find((b) => b.categoryId === null) || null;

  let monthIncome = toDecimal(0);
  let monthExpense = toDecimal(0);
  let monthDueExpense = toDecimal(0);
  let monthPaidExpense = toDecimal(0);
  for (const tx of monthTx) {
    const amt = toDecimal(tx.amount);
    if (tx.direction === 'INCOME') {
      monthIncome = monthIncome.plus(amt);
    } else {
      monthExpense = monthExpense.plus(amt);
      if (tx.paymentStatus === 'DUE') monthDueExpense = monthDueExpense.plus(amt);
      else monthPaidExpense = monthPaidExpense.plus(amt);
    }
  }

  const khataSum = khataBudgets.reduce((acc, b) => acc.plus(toDecimal(b.limitAmount)), toDecimal(0));
  const legacyLimit = legacyOverallBudget ? toDecimal(legacyOverallBudget.limitAmount) : toDecimal(0);
  const limitDec = khataBudgets.length > 0 ? khataSum : legacyLimit;

  // Core user rule: base monthly limit (sum of Khata budgets if configured) + added income - spent expense
  const remainingWallet = limitDec.plus(monthIncome).minus(monthExpense);
  const spentFromLimitPct = limitDec.gt(0) ? Number(monthExpense.div(limitDec).times(100).toFixed(1)) : 0;

  return {
    budgetId: legacyOverallBudget?.id ?? khataBudgets[0]?.id ?? null,
    currency,
    timezone: tz,
    monthKey: DateTime.fromJSDate(monthStart).setZone(tz).toFormat('yyyy-MM'),
    hasMonthlyLimit: limitDec.gt(0),
    isAutoSumFromKhatas: khataBudgets.length > 0,
    khataBudgetsCount: khataBudgets.length,
    khataTotalBudget: formatDecimalFixed(khataSum, 2),
    monthlyLimit: formatDecimalFixed(limitDec, 2),
    monthIncome: formatDecimalFixed(monthIncome, 2),
    monthExpense: formatDecimalFixed(monthExpense, 2),
    monthPaidExpense: formatDecimalFixed(monthPaidExpense, 2),
    monthDueExpense: formatDecimalFixed(monthDueExpense, 2),
    remainingWallet: formatDecimalFixed(remainingWallet, 2),
    spentFromLimitPct,
    isOverLimit: Boolean(limitDec.gt(0) && (remainingWallet.lt(0) || monthExpense.gt(limitDec))),
    isNearLimit: Boolean(limitDec.gt(0) && spentFromLimitPct >= (legacyOverallBudget?.alertThresholdPct || 80)),
  };
}

export async function upsertMonthlyLimit(params: {
  userId: string;
  limitAmount: number | string;
  currency?: string;
  name?: string;
}) {
  const pref = await prisma.userPreference.findUnique({ where: { userId: params.userId } });
  const tz = safeTimezone(pref?.timezone);
  const nowLocal = DateTime.now().setZone(tz);
  const { startUtc, endUtc } = getMonthWindowUtc(tz, nowLocal.year, nowLocal.month);

  const existing = await prisma.budget.findFirst({
    where: {
      userId: params.userId,
      categoryId: null,
      period: 'MONTHLY',
      isActive: true,
      startsAt: { lte: endUtc },
      endsAt: { gte: startUtc },
    },
    orderBy: { updatedAt: 'desc' },
  });

  if (existing) {
    await prisma.budget.update({
      where: { id: existing.id },
      data: {
        limitAmount: toPrismaDecimal(params.limitAmount),
        ...(params.currency ? { currency: params.currency } : {}),
        ...(params.name ? { name: params.name } : {}),
      },
    });
  } else {
    await prisma.budget.create({
      data: {
        userId: params.userId,
        categoryId: null,
        name: params.name || `Monthly Main Limit (${nowLocal.toFormat('MMM yyyy')})`,
        period: 'MONTHLY',
        limitAmount: toPrismaDecimal(params.limitAmount),
        currency: params.currency || pref?.currency || 'INR',
        alertThresholdPct: 80,
        startsAt: startUtc,
        endsAt: endUtc,
        isActive: true,
      },
    });
  }

  return getMonthlyLimitStatus(params.userId, nowLocal.year, nowLocal.month);
}

export async function getDailyFinanceLedger(userId: string, dateIso?: string) {
  const pref = await prisma.userPreference.findUnique({ where: { userId } });
  const tz = safeTimezone(pref?.timezone);
  const currency = pref?.currency || 'INR';
  const targetDt = dateIso ? DateTime.fromISO(dateIso, { zone: tz }) : DateTime.now().setZone(tz);
  const safeDt = targetDt.isValid ? targetDt : DateTime.now().setZone(tz);
  const dateStr = safeDt.toFormat('yyyy-MM-dd');
  const { startUtc, endUtc } = getDayWindowUtc(tz, dateStr);

  const [items, wallet] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        status: 'COMPLETED',
        occurredAt: { gte: startUtc, lte: endUtc },
      },
      include: {
        category: true,
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
      orderBy: { occurredAt: 'desc' },
    }),
    getMonthlyLimitStatus(userId, safeDt.year, safeDt.month),
  ]);

  let dayIncome = toDecimal(0);
  let dayExpense = toDecimal(0);
  let dayPaid = toDecimal(0);
  let dayDue = toDecimal(0);
  for (const tx of items) {
    const amt = toDecimal(tx.amount);
    if (tx.direction === 'INCOME') {
      dayIncome = dayIncome.plus(amt);
    } else {
      dayExpense = dayExpense.plus(amt);
      if (tx.paymentStatus === 'DUE') dayDue = dayDue.plus(amt);
      else dayPaid = dayPaid.plus(amt);
    }
  }

  return {
    date: dateStr,
    timezone: tz,
    currency,
    income: formatDecimalFixed(dayIncome, 2),
    expense: formatDecimalFixed(dayExpense, 2),
    paidExpense: formatDecimalFixed(dayPaid, 2),
    dueExpense: formatDecimalFixed(dayDue, 2),
    net: formatDecimalFixed(dayIncome.minus(dayExpense), 2),
    transactions: items.map((t) => ({
      ...t,
      amountDisplay: formatDecimalFixed(t.amount, 2),
      attachmentUrl: t.attachmentId ? `/api/v1/attachments/${t.attachmentId}/file` : null,
    })),
    monthlyWallet: wallet,
  };
}

export async function getFinanceReport(userId: string, months = 6) {
  const pref = await prisma.userPreference.findUnique({ where: { userId } });
  const tz = safeTimezone(pref?.timezone);
  const currency = pref?.currency || 'INR';

  const nowLocal = DateTime.now().setZone(tz);
  const { startUtc: monthStart, endUtc: monthEnd } = getMonthWindowUtc(tz, nowLocal.year, nowLocal.month);
  const todayStr = nowLocal.toFormat('yyyy-MM-dd');
  const { startUtc: todayStart, endUtc: todayEnd } = getDayWindowUtc(tz, todayStr);
  const rangeStart = nowLocal.minus({ months: months - 1 }).startOf('month').toUTC().toJSDate();

  const [allTx, rangeTx, categories, wallet] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, status: 'COMPLETED' },
      select: { direction: true, amount: true },
    }),
    prisma.transaction.findMany({
      where: { userId, status: 'COMPLETED', occurredAt: { gte: rangeStart, lte: monthEnd } },
      include: {
        category: true,
        attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
      orderBy: { occurredAt: 'desc' },
    }),
    prisma.category.findMany({ where: { userId } }),
    getMonthlyLimitStatus(userId, nowLocal.year, nowLocal.month),
  ]);

  let totalIncome = toDecimal(0);
  let totalExpense = toDecimal(0);
  for (const tx of allTx) {
    if (tx.direction === 'INCOME') totalIncome = totalIncome.plus(toDecimal(tx.amount));
    else totalExpense = totalExpense.plus(toDecimal(tx.amount));
  }
  const totalBalance = totalIncome.minus(totalExpense);

  let monthIncome = toDecimal(0);
  let monthExpense = toDecimal(0);
  let monthCashExpense = toDecimal(0);
  let monthOnlineExpense = toDecimal(0);
  let monthDueExpense = toDecimal(0);
  let todayIncome = toDecimal(0);
  let todayExpense = toDecimal(0);
  const paymentModeTotals = new Map<string, ReturnType<typeof toDecimal>>();
  const todayTransactions: Array<(typeof rangeTx)[number] & { amountDisplay: string; attachmentUrl: string | null }> = [];
  const categoryMap = new Map<string, { name: string; color: string; amount: ReturnType<typeof toDecimal> }>();

  for (const tx of rangeTx) {
    const amt = toDecimal(tx.amount);
    if (tx.occurredAt >= todayStart && tx.occurredAt <= todayEnd) {
      if (tx.direction === 'INCOME') todayIncome = todayIncome.plus(amt);
      else todayExpense = todayExpense.plus(amt);
      todayTransactions.push({
        ...tx,
        amountDisplay: formatDecimalFixed(tx.amount, 2),
        attachmentUrl: tx.attachmentId ? `/api/v1/attachments/${tx.attachmentId}/file` : null,
      });
    }

    if (tx.occurredAt >= monthStart && tx.occurredAt <= monthEnd) {
      if (tx.direction === 'INCOME') {
        monthIncome = monthIncome.plus(amt);
      } else {
        monthExpense = monthExpense.plus(amt);
        if (tx.paymentStatus === 'DUE') monthDueExpense = monthDueExpense.plus(amt);
        if (tx.paymentMode === 'CASH') {
          monthCashExpense = monthCashExpense.plus(amt);
        } else if (['UPI', 'BANK', 'CARD', 'WALLET'].includes(tx.paymentMode)) {
          monthOnlineExpense = monthOnlineExpense.plus(amt);
        }
        paymentModeTotals.set(tx.paymentMode, (paymentModeTotals.get(tx.paymentMode) ?? toDecimal(0)).plus(amt));

        const catName = tx.category?.name || 'Uncategorized';
        const catColor = tx.category?.color || '#64748B';
        const cur = categoryMap.get(catName) ?? { name: catName, color: catColor, amount: toDecimal(0) };
        cur.amount = cur.amount.plus(amt);
        categoryMap.set(catName, cur);
      }
    }
  }

  const transferAnalytics = {
    cashExpense: formatDecimalFixed(monthCashExpense, 2),
    onlineExpense: formatDecimalFixed(monthOnlineExpense, 2),
    cashPct: monthExpense.gt(0) ? Number(monthCashExpense.div(monthExpense).times(100).toFixed(1)) : 0,
    onlinePct: monthExpense.gt(0) ? Number(monthOnlineExpense.div(monthExpense).times(100).toFixed(1)) : 0,
    dueExpense: formatDecimalFixed(monthDueExpense, 2),
    modes: ['UPI', 'CASH', 'BANK', 'CARD', 'WALLET', 'OTHER'].map((mode) => {
      const val = paymentModeTotals.get(mode) ?? toDecimal(0);
      return {
        mode,
        amount: Number(val.toFixed(2)),
        percentage: monthExpense.gt(0) ? Number(val.div(monthExpense).times(100).toFixed(1)) : 0,
      };
    }),
  };

  const categoryBreakdown = Array.from(categoryMap.values())
    .map((item) => ({
      name: item.name,
      color: item.color,
      amount: Number(item.amount.toFixed(2)),
      percentage: monthExpense.gt(0) ? Number(item.amount.div(monthExpense).times(100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const monthlyCashFlow: Array<{ monthKey: string; label: string; income: number; expense: number; net: number }> = [];
  for (let i = months - 1; i >= 0; i--) {
    const dt = nowLocal.minus({ months: i });
    const start = dt.startOf('month').toUTC().toJSDate();
    const end = dt.endOf('month').toUTC().toJSDate();
    let inc = toDecimal(0);
    let exp = toDecimal(0);
    for (const tx of rangeTx) {
      if (tx.occurredAt >= start && tx.occurredAt <= end) {
        if (tx.direction === 'INCOME') inc = inc.plus(toDecimal(tx.amount));
        else exp = exp.plus(toDecimal(tx.amount));
      }
    }
    monthlyCashFlow.push({
      monthKey: dt.toFormat('yyyy-MM'),
      label: dt.toFormat('MMM'),
      income: Number(inc.toFixed(2)),
      expense: Number(exp.toFixed(2)),
      net: Number(inc.minus(exp).toFixed(2)),
    });
  }

  const savingsRatePct = monthIncome.gt(0)
    ? Math.max(0, Math.min(100, Number(monthIncome.minus(monthExpense).div(monthIncome).times(100).toFixed(1))))
    : 0;
  const healthScore = Math.min(100, Math.max(20, Math.round(45 + savingsRatePct * 0.55)));

  return {
    currency,
    timezone: tz,
    overall: {
      totalIncome: formatDecimalFixed(totalIncome, 2),
      totalExpense: formatDecimalFixed(totalExpense, 2),
      totalBalance: formatDecimalFixed(totalBalance, 2),
    },
    currentMonth: {
      income: formatDecimalFixed(monthIncome, 2),
      expense: formatDecimalFixed(monthExpense, 2),
      net: formatDecimalFixed(monthIncome.minus(monthExpense), 2),
      savingsRatePct,
    },
    today: {
      date: todayStr,
      income: formatDecimalFixed(todayIncome, 2),
      expense: formatDecimalFixed(todayExpense, 2),
      net: formatDecimalFixed(todayIncome.minus(todayExpense), 2),
      transactions: todayTransactions.slice(0, 12),
    },
    monthlyWallet: wallet,
    healthScore: {
      score: healthScore,
      grade: healthScore >= 80 ? 'Excellent' : healthScore >= 60 ? 'Good' : 'Watch Spending',
    },
    categoryBreakdown,
    transferAnalytics,
    monthlyCashFlow,
    categoriesCount: categories.length,
  };
}
