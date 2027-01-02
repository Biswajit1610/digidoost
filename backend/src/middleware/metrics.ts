import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger';

const MAX_SAMPLES = 1000;
const SLOW_THRESHOLD_MS = 1000;
const samples: number[] = [];
let totalRequests = 0;
let serverErrors = 0;

function recordSample(durationMs: number, statusCode: number) {
  totalRequests += 1;
  if (statusCode >= 500) serverErrors += 1;
  if (samples.length >= MAX_SAMPLES) samples.shift();
  samples.push(durationMs);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

export function getLatencyStats() {
  const sorted = samples.slice().sort((a, b) => a - b);
  return {
    sampleCount: sorted.length,
    totalRequests,
    serverErrors,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

export function requestMetricsMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  const reqId = (req.headers['x-request-id'] as string | undefined) || crypto.randomUUID().slice(0, 12);
  res.setHeader('X-Request-Id', reqId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const isApi = req.path.startsWith('/api/');
    if (isApi && req.path !== '/api/v1/health') {
      recordSample(durationMs, res.statusCode);
    }
    if (durationMs >= SLOW_THRESHOLD_MS && !req.path.startsWith('/downloads/')) {
      logger.warn(
        { reqId, method: req.method, path: req.path, status: res.statusCode, durationMs: Number(durationMs.toFixed(1)) },
        'Slow API request detected'
      );
    }
  });

  next();
}
