import { NextFunction, Request, Response } from 'express';
import { getEffectiveEntitlements, PlanFeaturesMap } from '../modules/admin/siteConfig.service';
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

export function requireFeature(feature: keyof PlanFeaturesMap, customMessage?: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next();
      const entitlements = await getEffectiveEntitlements(req.user.id);
      if (entitlements.features[feature] === false) {
        return next(
          new ForbiddenError(
            customMessage ||
              `This module (${feature}) is locked on your current plan. Upgrade or contact Admin to unlock it.`
          )
        );
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
