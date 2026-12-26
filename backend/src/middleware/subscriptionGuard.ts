import { NextFunction, Request, Response } from 'express';
import { getEffectiveEntitlements } from '../modules/admin/siteConfig.service';
import { ForbiddenError } from '../utils/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function enforceWritableSubscription(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.user || SAFE_METHODS.has(req.method.toUpperCase())) return next();
    const entitlements = await getEffectiveEntitlements(req.user.id);
    if (entitlements.isReadOnly) {
      return next(
        new ForbiddenError(
          'Your subscription has expired past the grace period. Your account is in read-only mode — please renew your plan in Settings to make changes.'
        )
      );
    }
    return next();
  } catch (err) {
    return next(err);
  }
}
