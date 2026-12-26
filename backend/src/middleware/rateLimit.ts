import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

const isTest = env.NODE_ENV === 'test';

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 2000 : 240,
  standardHeaders: true,
  legacyHeaders: false,
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'TOO_MANY_REQUESTS', message: 'Too many authentication attempts. Please try again later.' },
  },
});

export const aiChatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 1000 : 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT', message: 'Too many AI requests in a short burst. Please wait a moment.' },
  },
});
