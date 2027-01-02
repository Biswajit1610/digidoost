import { DebtDirection, DebtEntryType, DebtStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { formatDecimalFixed, toDecimal, toPrismaDecimal } from '../../utils/decimal';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';

export async function createDebtRecord(params: {
  userId: string;
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  direction: DebtDirection;
  principalAmount: string | number;
  currency?: string;
  title: string;
  description?: string | null;
  lentOrBorrowedAt?: Date;
  dueDate?: Date | null;
}) {
  const principal = toDecimal(params.principalAmount);
  if (principal.lte(0)) {
    throw new BadRequestError('Principal amount must be greater than zero');
  }

  let resolvedContactId = params.contactId;
  if (resolvedContactId) {
    const c = await prisma.contact.findUnique({ where: { id: resolvedContactId } });
    if (!c || c.userId !== params.userId) {
      throw new ForbiddenError('Contact does not belong to current user');
    }
  } else if (params.contactName && params.contactName.trim()) {
    const name = params.contactName.trim();
    const existing = await prisma.contact.findUnique({
      where: { userId_name: { userId: params.userId, name } },
    });
    if (existing) {
      resolvedContactId = existing.id;
    } else {
      const createdContact = await prisma.contact.create({
        data: {
          userId: params.userId,
          name,
          phone: params.contactPhone?.trim() || null,
          whatsappNumber: params.contactPhone?.trim() || null,
        },
      });
      resolvedContactId = createdContact.id;
    }
  } else {
    throw new BadRequestError('Either contactId or contactName is required');
  }

  const pref = await prisma.userPreference.findUnique({ where: { userId: params.userId } });
  const currency = params.currency || pref?.currency || 'INR';
  const occurredAt = params.lentOrBorrowedAt ?? new Date();

  const debt = await prisma.$transaction(async (tx) => {
    const created = await tx.debt.create({
      data: {
        userId: params.userId,
        contactId: resolvedContactId!,
        direction: params.direction,
        principalAmount: toPrismaDecimal(principal),
        paidAmount: toPrismaDecimal(0),
        remainingAmount: toPrismaDecimal(principal),
        currency,
        title: params.title,
        description: params.description ?? null,
        status: 'OPEN',
        lentOrBorrowedAt: occurredAt,
        dueDate: params.dueDate ?? null,
      },
      include: { contact: true },
    });

    await tx.debtPayment.create({
      data: {
        debtId: created.id,
        userId: params.userId,
        amount: toPrismaDecimal(principal),
        balanceBefore: toPrismaDecimal(0),
        balanceAfter: toPrismaDecimal(principal),
        entryType: 'INITIAL',
        paymentMethod: 'LEDGER',
        note: `Initial ${params.direction.toLowerCase()} record: ${params.title}`,
        paidAt: occurredAt,
      },
    });

    return created;
  });

  return debt;
}

export async function recordDebtPayment(params: {
  userId: string;
  debtId: string;
  amount: string | number;
  paymentMethod?: string;
  note?: string | null;
  paidAt?: Date;
  entryType?: DebtEntryType;
}) {
  const paymentVal = toDecimal(params.amount);
  const entryType = params.entryType ?? 'PAYMENT';
  if (entryType === 'PAYMENT' && paymentVal.lte(0)) {
    throw new BadRequestError('Repayment amount must be greater than zero');
  }

  return prisma.$transaction(async (tx) => {
    const debt = await tx.debt.findUnique({ where: { id: params.debtId } });
    if (!debt) throw new NotFoundError('Debt record not found');
    if (debt.userId !== params.userId) throw new ForbiddenError();

    const balanceBefore = toDecimal(debt.remainingAmount);
    if (balanceBefore.lte(0) && entryType === 'PAYMENT') {
      throw new BadRequestError('This debt is already fully settled');
    }

    if (entryType === 'PAYMENT' && paymentVal.gt(balanceBefore)) {
      throw new BadRequestError(
        `Repayment (${formatDecimalFixed(paymentVal)}) exceeds remaining balance (${formatDecimalFixed(balanceBefore)})`
      );
    }

    const delta = entryType === 'ADJUSTMENT' ? paymentVal : paymentVal.negated();
    const nextRemaining = balanceBefore.plus(delta);
    if (nextRemaining.lt(0)) {
      throw new BadRequestError('Resulting remaining balance cannot be negative');
    }

    const nextPaid =
      entryType === 'PAYMENT' ? toDecimal(debt.paidAmount).plus(paymentVal) : toDecimal(debt.paidAmount);

    let nextStatus: DebtStatus = debt.status;
    if (nextRemaining.eq(0)) nextStatus = 'SETTLED';
    else if (nextPaid.gt(0)) nextStatus = 'PARTIAL';
    else nextStatus = 'OPEN';

    const payment = await tx.debtPayment.create({
      data: {
        debtId: debt.id,
        userId: params.userId,
        amount: toPrismaDecimal(paymentVal.abs()),
        balanceBefore: toPrismaDecimal(balanceBefore),
        balanceAfter: toPrismaDecimal(nextRemaining),
        entryType,
        paymentMethod: params.paymentMethod || 'UPI',
        note: params.note ?? null,
        paidAt: params.paidAt ?? new Date(),
      },
    });

    const updatedDebt = await tx.debt.update({
      where: { id: debt.id },
      data: {
        paidAmount: toPrismaDecimal(nextPaid),
        remainingAmount: toPrismaDecimal(nextRemaining),
        status: nextStatus,
        settledAt: nextStatus === 'SETTLED' ? new Date() : null,
      },
      include: {
        contact: true,
        payments: { orderBy: { paidAt: 'asc' } },
      },
    });

    return { payment, debt: updatedDebt };
  });
}

export async function getDebtSummaryAndLedger(userId: string) {
  const [debts, contacts] = await Promise.all([
    prisma.debt.findMany({
      where: { userId },
      include: {
        contact: true,
        payments: { orderBy: { paidAt: 'asc' } },
      },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    }),
    prisma.contact.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    }),
  ]);

  let totalLentPrincipal = toDecimal(0);
  let totalLentOutstanding = toDecimal(0);
  let totalBorrowedPrincipal = toDecimal(0);
  let totalBorrowedOutstanding = toDecimal(0);

  for (const d of debts) {
    if (d.direction === 'LENT') {
      totalLentPrincipal = totalLentPrincipal.plus(toDecimal(d.principalAmount));
      totalLentOutstanding = totalLentOutstanding.plus(toDecimal(d.remainingAmount));
    } else {
      totalBorrowedPrincipal = totalBorrowedPrincipal.plus(toDecimal(d.principalAmount));
      totalBorrowedOutstanding = totalBorrowedOutstanding.plus(toDecimal(d.remainingAmount));
    }
  }

  const contactWise = contacts.map((c) => {
    const related = debts.filter((d) => d.contactId === c.id);
    const lent = related
      .filter((d) => d.direction === 'LENT')
      .reduce((acc, d) => acc.plus(toDecimal(d.remainingAmount)), toDecimal(0));
    const borrowed = related
      .filter((d) => d.direction === 'BORROWED')
      .reduce((acc, d) => acc.plus(toDecimal(d.remainingAmount)), toDecimal(0));
    return {
      ...c,
      lentOutstanding: formatDecimalFixed(lent, 2),
      borrowedOutstanding: formatDecimalFixed(borrowed, 2),
      netPosition: formatDecimalFixed(lent.minus(borrowed), 2),
      debtCount: related.length,
    };
  });

  return {
    summary: {
      totalLentPrincipal: formatDecimalFixed(totalLentPrincipal, 2),
      totalLentOutstanding: formatDecimalFixed(totalLentOutstanding, 2),
      totalBorrowedPrincipal: formatDecimalFixed(totalBorrowedPrincipal, 2),
      totalBorrowedOutstanding: formatDecimalFixed(totalBorrowedOutstanding, 2),
      netReceivable: formatDecimalFixed(totalLentOutstanding.minus(totalBorrowedOutstanding), 2),
    },
    debts: debts.map((d) => ({
      ...d,
      principalDisplay: formatDecimalFixed(d.principalAmount, 2),
      paidDisplay: formatDecimalFixed(d.paidAmount, 2),
      remainingDisplay: formatDecimalFixed(d.remainingAmount, 2),
    })),
    contacts: contactWise,
  };
}

function decodeQuotedPrintable(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '=' && i + 2 < input.length && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const encoded = Buffer.from(ch, 'utf8');
      for (const b of encoded) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function readVCardValue(line: string): string {
  const colonIdx = line.indexOf(':');
  if (colonIdx < 0) return '';
  const header = line.slice(0, colonIdx);
  const rawVal = line.slice(colonIdx + 1);
  if (/QUOTED-PRINTABLE/i.test(header)) {
    return decodeQuotedPrintable(rawVal).trim();
  }
  return rawVal.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ').trim();
}

export function parseVCardContacts(vcfContent: string): Array<{
  name: string;
  phone?: string;
  email?: string;
}> {
  const cards = vcfContent.split(/BEGIN:VCARD/i).slice(1);
  const byName = new Map<string, { name: string; phone?: string; email?: string }>();

  for (const card of cards) {
    const endIdx = card.search(/END:VCARD/i);
    const body = endIdx >= 0 ? card.slice(0, endIdx) : card;
    // Handle both RFC line folding and QUOTED-PRINTABLE soft line breaks (= at EOL)
    const unfolded = body
      .replace(/=\r?\n/g, '')
      .replace(/\r?\n[ \t]/g, '');
    const lines = unfolded.split(/\r?\n/);

    let fnName = '';
    let nFallback = '';
    let phone = '';
    let email = '';

    for (const line of lines) {
      if (/^(PHOTO|LOGO|SOUND|KEY)[;:]/i.test(line)) continue;
      if (/^FN[;:]/i.test(line)) {
        const val = readVCardValue(line).replace(/\s+/g, ' ').trim();
        if (val) fnName = val;
      } else if (/^N[;:]/i.test(line) && !nFallback) {
        const val = readVCardValue(line);
        const parts = val.split(';').map((s) => s.trim()).filter(Boolean);
        nFallback = parts.reverse().join(' ').replace(/\s+/g, ' ').trim();
      } else if (/^TEL[;:]/i.test(line) && !phone) {
        const raw = readVCardValue(line).replace(/[^\d+]/g, '');
        if (raw.length >= 5) phone = raw.slice(0, 32);
      } else if (/^EMAIL[;:]/i.test(line) && !email) {
        const raw = readVCardValue(line);
        if (raw.includes('@')) email = raw.slice(0, 255);
      }
    }

    const finalName = (fnName || nFallback || phone).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!finalName || (!phone && !email && !fnName && !nFallback)) continue;

    const key = finalName.toLowerCase();
    const prev = byName.get(key);
    if (!prev || (!prev.phone && phone)) {
      byName.set(key, {
        name: finalName,
        phone: phone || prev?.phone || undefined,
        email: email || prev?.email || undefined,
      });
    }
  }

  return Array.from(byName.values()).slice(0, 5000);
}
