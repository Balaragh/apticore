import rateLimit from 'express-rate-limit';
import { isTest } from '../config/env';

export interface LimiterFactoryOptions {
  windowMs?: number;
  max?: number;
  message?: string;
  forceEnable?: boolean;
}

export function createAuthLimiter(options: LimiterFactoryOptions = {}) {
  if (isTest && !options.forceEnable) {
    return (_req: any, _res: any, next: any) => next();
  }

  return rateLimit({
    windowMs: options.windowMs ?? 15 * 60 * 1000,
    max: options.max ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message:
          options.message ||
          'Too many authentication attempts. Please try again after 15 minutes.',
      },
    },
  });
}

export const authLimiter = createAuthLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
});

export const sensitiveAuthLimiter = createAuthLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many verification or password reset attempts. Please try again after 15 minutes.',
});

export const apiLimiter = isTest
  ? (_req: any, _res: any, next: any) => next()
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 200,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please slow down.',
        },
      },
    });

export const uploadLimiter = isTest
  ? (_req: any, _res: any, next: any) => next()
  : rateLimit({
      windowMs: 10 * 60 * 1000,
      max: 15,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many file uploads. Please wait a few minutes before trying again.',
        },
      },
    });

export const aiLimiter = isTest
  ? (_req: any, _res: any, next: any) => next()
  : rateLimit({
      windowMs: 5 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Question generation rate limit reached. Please wait a moment.',
        },
      },
    });

export const avatarLimiter = isTest
  ? (_req: any, _res: any, next: any) => next()
  : rateLimit({
      windowMs: 5 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many real-time avatar session requests. Please wait a moment.',
        },
      },
    });
