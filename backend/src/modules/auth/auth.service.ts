import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import {
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../../utils/crypto';
import { BadRequestError, ConflictError, UnauthorizedError } from '../../utils/errors';
import { safeTimezone } from '../../utils/timezone';
import { sendEmailNotification } from '../../notifications/adapters/email.adapter';
import { env } from '../../config/env';
import { ensureUserSubscriptionAndCode, generateReferralCode } from '../users/subscription.service';
import { toPrismaDecimal } from '../../utils/decimal';

const DEFAULT_CATEGORIES = [
  { name: 'Salary', type: 'INCOME' as const, color: '#059669', icon: 'wallet' },
  { name: 'Business & Freelance', type: 'INCOME' as const, color: '#0D9488', icon: 'briefcase' },
  { name: 'Gift & Refund', type: 'INCOME' as const, color: '#10B981', icon: 'gift' },
  { name: 'Food & Grocery', type: 'EXPENSE' as const, color: '#D97706', icon: 'utensils' },
  { name: 'Travel & Commute', type: 'EXPENSE' as const, color: '#2563EB', icon: 'car' },
  { name: 'Bills & Recharge', type: 'EXPENSE' as const, color: '#4F46E5', icon: 'zap' },
  { name: 'Healthcare & Pharmacy', type: 'EXPENSE' as const, color: '#E11D48', icon: 'heart' },
  { name: 'Shopping & Household', type: 'EXPENSE' as const, color: '#7C3AED', icon: 'shopping-bag' },
  { name: 'Family & Gifts', type: 'EXPENSE' as const, color: '#EC4899', icon: 'users' },
  { name: 'Miscellaneous', type: 'BOTH' as const, color: '#64748B', icon: 'layers' },
];

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

export async function issueTokenPair(params: {
  userId: string;
  email: string;
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
  familyId?: string;
}): Promise<TokenPair> {
  const familyId = params.familyId ?? crypto.randomUUID();
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken(params.userId, params.email);
  const refreshToken = signRefreshToken(params.userId, params.email, familyId, jti);
  const tokenHash = sha256Hex(refreshToken);

  const session = await prisma.refreshToken.create({
    data: {
      id: jti,
      userId: params.userId,
      familyId,
      tokenHash,
      deviceName: params.deviceName || 'Web / Mobile Browser',
      userAgent: params.userAgent?.slice(0, 500),
      ipAddress: params.ipAddress?.slice(0, 64),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  return { accessToken, refreshToken, sessionId: session.id };
}

export async function registerUser(input: {
  email: string;
  password: string;
  displayName: string;
  timezone?: string;
  currency?: string;
  locale?: string;
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
  referralCode?: string;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError('An account with this email already exists.');
  }

  let sponsorId: string | null = null;
  if (input.referralCode && input.referralCode.trim()) {
    const sponsor = await prisma.user.findUnique({
      where: { referralCode: input.referralCode.trim().toUpperCase() },
      select: { id: true },
    });
    if (sponsor) sponsorId = sponsor.id;
  }

  const passwordHash = await hashPassword(input.password);
  const tz = safeTimezone(input.timezone || 'Asia/Kolkata');

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email,
        passwordHash,
        status: 'ACTIVE',
        referralCode: generateReferralCode(input.displayName),
        referredByUserId: sponsorId,
        profile: {
          create: {
            displayName: input.displayName.trim(),
            firstName: input.displayName.trim().split(/\s+/)[0] || null,
          },
        },
        preferences: {
          create: {
            timezone: tz,
            currency: input.currency || 'INR',
            locale: input.locale || 'en',
            theme: 'light',
          },
        },
        subscription: {
          create: {
            plan: 'TRIAL',
            status: 'ACTIVE',
            maxAlarmDates: 2,
            priceInr: toPrismaDecimal(0),
            trialEndsAt: new Date(Date.now() + 30 * 86400_000),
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

    await tx.category.createMany({
      data: DEFAULT_CATEGORIES.map((c) => ({
        userId: created.id,
        name: c.name,
        type: c.type,
        color: c.color,
        icon: c.icon,
        isDefault: true,
      })),
    });

    return created;
  });

  const rawVerifyToken = generateRandomToken(24);
  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256Hex(rawVerifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  const verifyUrl = `${env.FRONTEND_URL}/verify-email?token=${rawVerifyToken}`;
  await sendEmailNotification({
    to: email,
    subject: 'Verify your Digidoost email',
    text: `Welcome to Digidoost! Verify your email here: ${verifyUrl}`,
  }).catch(() => undefined);

  const tokens = await issueTokenPair({
    userId: user.id,
    email: user.email,
    deviceName: input.deviceName,
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  await ensureUserSubscriptionAndCode(user.id);
  const fullUser = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      onboardingCompleted: true,
      referralCode: true,
      createdAt: true,
      profile: true,
      preferences: true,
      subscription: true,
      aiPersonas: { where: { isActive: true } },
    },
  });

  return {
    user: fullUser,
    tokens,
    ...(env.NODE_ENV !== 'production' ? { devVerificationToken: rawVerifyToken } : {}),
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const tokens = await issueTokenPair({
    userId: user.id,
    email: user.email,
    deviceName: input.deviceName,
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  await ensureUserSubscriptionAndCode(user.id);
  const fullUser = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      onboardingCompleted: true,
      referralCode: true,
      createdAt: true,
      profile: true,
      preferences: true,
      subscription: true,
      aiPersonas: { where: { isActive: true } },
    },
  });

  return { user: fullUser, tokens };
}

export async function rotateRefreshToken(input: {
  refreshToken: string;
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  let payload;
  try {
    payload = verifyRefreshToken(input.refreshToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  const tokenHash = sha256Hex(input.refreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) {
    throw new UnauthorizedError('Refresh session not found');
  }

  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Refresh token reuse detected. All sessions in this family revoked.');
  }

  if (existing.expiresAt < new Date()) {
    throw new UnauthorizedError('Refresh token has expired');
  }

  const newTokens = await issueTokenPair({
    userId: payload.sub,
    email: payload.email,
    familyId: existing.familyId,
    deviceName: input.deviceName || existing.deviceName || undefined,
    userAgent: input.userAgent,
    ipAddress: input.ipAddress,
  });

  await prisma.refreshToken.update({
    where: { id: existing.id },
    data: { revokedAt: new Date(), replacedBy: newTokens.sessionId },
  });

  return newTokens;
}

export async function verifyEmailToken(rawToken: string) {
  const tokenHash = sha256Hex(rawToken.trim());
  const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new BadRequestError('Invalid or expired email verification token');
  }

  await prisma.$transaction([
    prisma.emailVerificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true, emailVerifiedAt: new Date() },
    }),
  ]);

  return { verified: true };
}

export async function requestPasswordReset(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return { sent: true };

  const rawToken = generateRandomToken(24);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256Hex(rawToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${rawToken}`;
  await sendEmailNotification({
    to: email,
    subject: 'Digidoost Password Reset',
    text: `Reset your password here: ${resetUrl}`,
  }).catch(() => undefined);

  return {
    sent: true,
    ...(env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
  };
}

export async function resetPassword(rawToken: string, newPassword: string) {
  const tokenHash = sha256Hex(rawToken.trim());
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new BadRequestError('Invalid or expired reset token');
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);

  return { reset: true };
}
