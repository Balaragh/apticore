import { Request, Response, NextFunction } from 'express';
import { isOriginAllowed } from '../config/cors';
import { env, isProd } from '../config/env';
import { sendError } from '../utils/response';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface CsrfOptions {
  enforceProdOriginRequirement?: boolean;
}

/**
 * Origin/Referer-based CSRF protection for cookie-authenticated state-changing requests.
 *
 * - Safe methods (GET, HEAD, OPTIONS) pass without blocking.
 * - Any state-changing request carrying an Origin or Referer header must match allowed origins.
 * - Cross-site Sec-Fetch-Site requests without a verified allowed origin are rejected.
 * - In production, cookie-authenticated state-changing requests lacking Origin & Referer
 *   (and not using explicit Bearer auth) are rejected with 403 CSRF_FORBIDDEN.
 */
export function createCsrfProtection(options: CsrfOptions = {}) {
  const enforceProdRequirement = options.enforceProdOriginRequirement ?? isProd;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
    const fetchSite = typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].trim().toLowerCase()
      : '';

    if (originHeader) {
      if (originHeader === 'null' || !isOriginAllowed(originHeader)) {
        sendError(res, 'Cross-site request blocked by CSRF policy.', 403, 'CSRF_FORBIDDEN');
        return;
      }
      next();
      return;
    }

    if (refererHeader) {
      try {
        const refererOrigin = new URL(refererHeader).origin;
        if (!isOriginAllowed(refererOrigin)) {
          sendError(res, 'Cross-site referer blocked by CSRF policy.', 403, 'CSRF_FORBIDDEN');
          return;
        }
        next();
        return;
      } catch {
        sendError(res, 'Invalid referer header blocked by CSRF policy.', 403, 'CSRF_FORBIDDEN');
        return;
      }
    }

    if (fetchSite === 'cross-site') {
      sendError(res, 'Cross-site request blocked by CSRF policy.', 403, 'CSRF_FORBIDDEN');
      return;
    }

    const hasSessionCookie = Boolean(req.cookies?.[env.SESSION_COOKIE_NAME]);
    const hasBearerAuth = Boolean(req.headers.authorization?.startsWith('Bearer '));
    if (enforceProdRequirement && hasSessionCookie && !hasBearerAuth) {
      sendError(
        res,
        'Origin or Referer header is required for cookie-authenticated requests.',
        403,
        'CSRF_FORBIDDEN'
      );
      return;
    }

    next();
  };
}

export const csrfProtection = createCsrfProtection();
