import { NextFunction, Request, Response } from 'express';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively checks an object or array for MongoDB operator keys (`$...`)
 * or prototype pollution keys (`__proto__`, `constructor`, `prototype`).
 */
function hasUnsafeKeys(value: unknown, depth = 0): boolean {
  if (depth > 20 || value === null || value === undefined || typeof value !== 'object') {
    return false;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasUnsafeKeys(item, depth + 1)) {
        return true;
      }
    }
    return false;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key.startsWith('$') || FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    const prop = (value as Record<string, unknown>)[key];
    if (hasUnsafeKeys(prop, depth + 1)) {
      return true;
    }
  }

  return false;
}

/**
 * Rejects requests containing MongoDB operator injection keys (`$ne`, `$gt`, etc.)
 * or prototype-pollution keys in `req.body` or `req.query`.
 */
export function rejectUnsafeOperators(req: Request, res: Response, next: NextFunction): void {
  if (hasUnsafeKeys(req.body) || hasUnsafeKeys(req.query)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Invalid characters or operators in request payload.',
      },
    });
    return;
  }
  next();
}
