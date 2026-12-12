import { env, isProd } from './env';

function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim().replace(/\/+$/, '');
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed;
  }
}

export function createOriginChecker(frontendOrigin: string, isProduction: boolean) {
  const configuredOrigins = frontendOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .map(normalizeOrigin);

  return (origin: string | undefined): boolean => {
    if (!origin) {
      return true;
    }

    const cleanOrigin = normalizeOrigin(origin);

    if (configuredOrigins.includes(cleanOrigin)) {
      return true;
    }

    // Preserve localhost, 127.0.0.1, and IPv6 [::1] for local development and testing
    if (!isProduction) {
      const isLocalhost = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(cleanOrigin);
      if (isLocalhost) {
        return true;
      }
    }

    return false;
  };
}

/**
 * Validates whether an incoming HTTP request origin or Socket.IO origin is allowed.
 *
 * Rules:
 * - Requests without an origin (e.g. mobile apps, curl, server-to-server health checks) are allowed.
 * - Allowed production origins match FRONTEND_ORIGIN (normalized, comma-separated support).
 * - Wildcards (*) are strictly forbidden when credentials (cookies) are required.
 * - Localhost and 127.0.0.1 on any port are preserved in non-production environments (development & test).
 * - Trailing slashes are stripped to avoid accidental mismatch (e.g. https://domain.com/ vs https://domain.com).
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  return createOriginChecker(env.FRONTEND_ORIGIN, isProd)(origin);
}

export const corsOriginDelegate = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (isOriginAllowed(origin)) {
    callback(null, true);
  } else {
    const err: any = new Error('Blocked by CORS policy');
    err.statusCode = 403;
    err.code = 'CORS_FORBIDDEN';
    callback(err);
  }
};
