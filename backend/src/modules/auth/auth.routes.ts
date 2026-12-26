import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { authLimiter } from '../../middleware/rateLimit';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { UnauthorizedError } from '../../utils/errors';
import { hashPassword, sha256Hex, verifyPassword } from '../../utils/crypto';
import { paramStr } from '../../utils/request';
import * as authService from './auth.service';

const router = Router();

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(120),
  timezone: z.string().max(64).optional(),
  currency: z.string().min(3).max(10).optional(),
  locale: z.string().max(10).optional(),
  deviceName: z.string().max(120).optional(),
  referralCode: z.string().trim().max(24).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceName: z.string().max(120).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

const verifyEmailSchema = z.object({
  token: z.string().min(10),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1),
  reason: z.string().max(500).optional(),
  immediate: z.boolean().default(true),
});

router.post(
  '/register',
  authLimiter,
  validateRequest({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const result = await authService.registerUser({
      ...req.body,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: result });
  })
);

router.post(
  '/login',
  authLimiter,
  validateRequest({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const result = await authService.loginUser({
      ...req.body,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  })
);

router.post(
  '/refresh',
  validateRequest({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    const token = req.body.refreshToken || (req.cookies?.refreshToken as string | undefined);
    if (!token) throw new UnauthorizedError('Refresh token missing');
    const tokens = await authService.rotateRefreshToken({
      refreshToken: token,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });
    res.json({ success: true, data: { tokens } });
  })
);

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const token = req.body?.refreshToken || (req.cookies?.refreshToken as string | undefined);
    if (token) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256Hex(token), userId: req.user!.id },
        data: { revokedAt: new Date() },
      });
    }
    res.json({ success: true, data: { loggedOut: true } });
  })
);

router.post(
  '/verify-email',
  validateRequest({ body: verifyEmailSchema }),
  asyncHandler(async (req, res) => {
    const result = await authService.verifyEmailToken(req.body.token);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/forgot-password',
  authLimiter,
  validateRequest({ body: forgotSchema }),
  asyncHandler(async (req, res) => {
    const result = await authService.requestPasswordReset(req.body.email);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/reset-password',
  authLimiter,
  validateRequest({ body: resetSchema }),
  asyncHandler(async (req, res) => {
    const result = await authService.resetPassword(req.body.token, req.body.newPassword);
    res.json({ success: true, data: result });
  })
);

router.post(
  '/change-password',
  requireAuth,
  validateRequest({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const valid = await verifyPassword(req.body.currentPassword, user.passwordHash);
    if (!valid) throw new UnauthorizedError('Current password incorrect');
    const passwordHash = await hashPassword(req.body.newPassword);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    res.json({ success: true, data: { changed: true } });
  })
);

router.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.refreshToken.findMany({
      where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, deviceName: true, ipAddress: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: { items: sessions } });
  })
);

router.delete(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await prisma.refreshToken.updateMany({
      where: { userId: req.user!.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.json({ success: true, data: { revokedCount: result.count } });
  })
);

router.delete(
  '/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await prisma.refreshToken.updateMany({
      where: { id: paramStr(req), userId: req.user!.id },
      data: { revokedAt: new Date() },
    });
    res.json({ success: true, data: { revoked: result.count > 0 } });
  })
);

router.post(
  '/export-data',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const job = await prisma.dataExportJob.create({
      data: { userId, format: 'JSON', status: 'COMPLETED', completedAt: new Date() },
    });
    const [profile, preferences, contacts, transactions, debts, reminders, tasks, routines, notes, memories] =
      await Promise.all([
        prisma.userProfile.findUnique({ where: { userId } }),
        prisma.userPreference.findUnique({ where: { userId } }),
        prisma.contact.findMany({ where: { userId } }),
        prisma.transaction.findMany({ where: { userId } }),
        prisma.debt.findMany({ where: { userId }, include: { payments: true } }),
        prisma.reminder.findMany({ where: { userId } }),
        prisma.task.findMany({ where: { userId } }),
        prisma.routine.findMany({ where: { userId } }),
        prisma.note.findMany({ where: { userId } }),
        prisma.memory.findMany({ where: { userId } }),
      ]);
    res.json({
      success: true,
      data: {
        exportJobId: job.id,
        exportedAt: new Date().toISOString(),
        profile,
        preferences,
        contacts,
        transactions,
        debts,
        reminders,
        tasks,
        routines,
        notes,
        memories,
      },
    });
  })
);

router.post(
  '/delete-account',
  requireAuth,
  validateRequest({ body: deleteAccountSchema }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const valid = await verifyPassword(req.body.password, user.passwordHash);
    if (!valid) throw new UnauthorizedError('Password incorrect');

    if (req.body.immediate) {
      await prisma.$transaction([
        prisma.debtPayment.deleteMany({ where: { userId: user.id } }),
        prisma.debt.deleteMany({ where: { userId: user.id } }),
        prisma.contact.deleteMany({ where: { userId: user.id } }),
        prisma.user.delete({ where: { id: user.id } }),
      ]);
      res.json({ success: true, data: { deleted: true } });
    } else {
      await prisma.accountDeletionJob.create({
        data: {
          userId: user.id,
          status: 'SCHEDULED',
          reason: req.body.reason,
          scheduledFor: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      res.json({ success: true, data: { scheduledForDeletion: true } });
    }
  })
);

export default router;
