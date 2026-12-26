import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';

export function withIdempotency(scope: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.headers['idempotency-key'];
    if (!key || typeof key !== 'string' || key.trim().length < 4) {
      return next();
    }

    const userId = req.user?.id ?? null;
    const compositeKey = `${scope}:${userId ?? 'anon'}:${key.trim().slice(0, 100)}`;

    const existing = await prisma.idempotencyKey.findUnique({
      where: { keyValue: compositeKey },
    });

    if (existing && existing.expiresAt > new Date() && existing.responseBody) {
      return res.status(existing.responseCode ?? 200).json(existing.responseBody);
    }

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        prisma.idempotencyKey
          .upsert({
            where: { keyValue: compositeKey },
            update: {
              responseCode: res.statusCode,
              responseBody: body as object,
              expiresAt,
            },
            create: {
              userId,
              keyValue: compositeKey,
              scope,
              responseCode: res.statusCode,
              responseBody: body as object,
              expiresAt,
            },
          })
          .catch(() => undefined);
      }
      return origJson(body);
    }) as typeof res.json;

    return next();
  };
}
