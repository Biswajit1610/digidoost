import { AdminRole, Prisma } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { verifyAdminAccessToken } from '../utils/crypto';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

declare global {
  namespace Express {
    interface Request {
      admin?: {
        id: string;
        email: string;
        displayName: string;
        role: AdminRole;
      };
    }
  }
}

export async function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : (req.cookies?.adminAccessToken as string | undefined);

    if (!token) {
      return next(new UnauthorizedError('Missing admin authentication token'));
    }

    const payload = verifyAdminAccessToken(token);
    const admin = await prisma.adminUser.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, displayName: true, role: true, isActive: true },
    });

    if (!admin || !admin.isActive) {
      return next(new UnauthorizedError('Admin account inactive or not found'));
    }

    req.admin = {
      id: admin.id,
      email: admin.email,
      displayName: admin.displayName,
      role: admin.role,
    };
    return next();
  } catch {
    return next(new UnauthorizedError('Invalid or expired admin token'));
  }
}

export function requireAdminRole(roles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.admin) return next(new UnauthorizedError('Admin authentication required'));
    if (!roles.includes(req.admin.role)) {
      return next(new ForbiddenError('Insufficient admin permissions for this action'));
    }
    return next();
  };
}

export async function recordAdminAudit(params: {
  admin?: { id: string; email: string };
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  metadata?: unknown;
}) {
  try {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: params.admin?.id ?? null,
        adminEmail: params.admin?.email || 'system',
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        summary: params.summary.slice(0, 500),
        metadata: params.metadata !== undefined ? (params.metadata as Prisma.InputJsonValue) : undefined,
      },
    });
  } catch {
    // audit logging must never crash the caller transaction response
  }
}
