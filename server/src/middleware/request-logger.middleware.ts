import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { isTest } from '../config/env';

const SENSITIVE_KEY_PATTERN =
  /^(password|currentpassword|newpassword|confirmpassword|pass|token|accesstoken|refreshtoken|sessiontoken|guesttoken|serversessiontoken|cookie|set-cookie|authorization|x-api-key|apikey|secret|callback_secret|tavus_callback_secret)$/i;

const SENSITIVE_QUERY_PARAM_PATTERN =
  /(token|password|secret|authorization|cookie|guestToken|key|code)=([^&\s]+)/gi;

export function redactUrl(rawUrl: string): string {
  if (!rawUrl) return '/';
  return rawUrl.replace(SENSITIVE_QUERY_PARAM_PATTERN, '$1=[REDACTED]');
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}

export interface HttpLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  type: 'http_request';
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ip: string;
  userAgent: string;
  userId?: string;
  headers: Record<string, string>;
}

export interface RequestLoggerOptions {
  write?: (line: string) => void;
  enabled?: boolean;
}

export function createRequestLogger(options: RequestLoggerOptions = {}) {
  const shouldLog = options.enabled ?? (!isTest || process.env.LOG_HTTP_REQUESTS === 'true');
  const write = options.write ?? ((line: string) => console.log(line));

  return (req: Request, res: Response, next: NextFunction): void => {
    const incomingId = typeof req.headers['x-request-id'] === 'string'
      ? req.headers['x-request-id'].trim().slice(0, 64)
      : '';
    const requestId = incomingId || crypto.randomUUID();
    (req as any).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    if (!shouldLog) {
      next();
      return;
    }

    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const statusCode = res.statusCode;
      const level: HttpLogEntry['level'] =
        statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';

      const sanitizedHeaders: Record<string, string> = {};
      for (const [key, val] of Object.entries(req.headers)) {
        if (val === undefined) continue;
        const normalizedVal = Array.isArray(val) ? val.join(', ') : String(val);
        if (
          key.toLowerCase() === 'cookie' ||
          key.toLowerCase() === 'authorization' ||
          key.toLowerCase() === 'x-api-key' ||
          key.toLowerCase() === 'set-cookie'
        ) {
          sanitizedHeaders[key] = '[REDACTED]';
        } else if (
          key.toLowerCase() === 'origin' ||
          key.toLowerCase() === 'referer' ||
          key.toLowerCase() === 'host' ||
          key.toLowerCase() === 'content-type'
        ) {
          sanitizedHeaders[key] = normalizedVal;
        }
      }

      const entry: HttpLogEntry = {
        timestamp: new Date().toISOString(),
        level,
        type: 'http_request',
        requestId,
        method: req.method,
        path: redactUrl(req.originalUrl || req.url || '/'),
        statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        ip: req.ip || req.socket?.remoteAddress || '',
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
        userId: (req as any).user?.id ? String((req as any).user.id) : undefined,
        headers: sanitizedHeaders,
      };

      write(JSON.stringify(entry));
    });

    next();
  };
}

export const requestLogger = createRequestLogger();
