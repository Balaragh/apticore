import crypto from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';

// Load server/.env only in non-production environments so local dev files never bleed into production
if (process.env.NODE_ENV !== 'production') {
  const cwdEnvPath = path.resolve(process.cwd(), '.env');
  const serverEnvPath = path.resolve(__dirname, '../../.env');
  const envPathToLoad = fs.existsSync(serverEnvPath) ? serverEnvPath : cwdEnvPath;
  dotenv.config({ path: envPathToLoad });
}

const knownInsecureSecrets = new Set([
  'apticore-default-secret-session-key-32chars!',
  'apticore-dev-session-secret-key-32charsmin!',
  'your-secure-random-session-secret-minimum-32-chars-long',
  'change-me',
  'change_me',
  'changethis',
  'secret',
  'dev-secret',
  'development-secret',
  'session-secret',
  'supersecret',
  '12345678901234567890123456789012',
]);

const knownPlaceholderValues = new Set([
  'your_gemini_or_openai_api_key_here',
  'your_key_here',
  'your_api_key_here',
  'your_heygen_streaming_api_key_here',
  'changeme',
  'change-me',
]);

function isLocalhostHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '0.0.0.0' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost')
  );
}

function isLocalhostMongoUri(uri: string): boolean {
  if (uri === 'mongodb://localhost:27017/apticore') {
    return true;
  }
  const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//i, '');
  const hostSection = withoutScheme.split('/')[0]?.split('@').pop() || '';
  const hosts = hostSection.split(',').map((h) => h.trim()).filter(Boolean);
  return hosts.some((entry) => {
    const hostname = entry.startsWith('[')
      ? entry.slice(0, entry.indexOf(']') + 1)
      : entry.split(':')[0] || '';
    return isLocalhostHost(hostname);
  });
}

function isPlaceholderValue(value?: string): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed === '' || knownPlaceholderValues.has(trimmed.toLowerCase());
}

const envBoolean = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') return false;
  }
  return val;
}, z.boolean());

const baseEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().default('mongodb://localhost:27017/apticore'),
    FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
    APP_PUBLIC_URL: z.string().trim().optional().default(''),

    // Never hardcode a static fallback secret in source; ephemeral random secret generated only in non-prod if unset
    SESSION_SECRET: z.string().optional(),
    SESSION_COOKIE_NAME: z.string().min(1).default('apticore_session'),
    SESSION_COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
    SESSION_COOKIE_DOMAIN: z.string().trim().optional().default(''),
    SESSION_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(365).default(7),

    MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().max(50).default(5),
    UPLOAD_DIR: z.string().min(1).default('uploads/resumes'),

    // Resume Object Storage Provider (local | s3)
    RESUME_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    AWS_REGION: z.string().default('us-east-1'),
    S3_BUCKET_NAME: z.string().optional().default(''),
    AWS_ACCESS_KEY_ID: z.string().optional().default(''),
    AWS_SECRET_ACCESS_KEY: z.string().optional().default(''),
    S3_ENDPOINT: z.string().optional().default(''),
    S3_FORCE_PATH_STYLE: envBoolean.default(false),

    AI_PROVIDER: z.enum(['gemini', 'openai', 'groq', 'mock']).default('mock'),
    AI_API_KEY: z.string().optional().default(''),
    AI_MODEL: z.string().default('gemini-1.5-flash'),

    EMAIL_PROVIDER: z.enum(['console', 'smtp', 'resend']).default('console'),
    EMAIL_FROM: z
      .string()
      .min(3)
      .refine((val) => /[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/.test(val), {
        message: 'EMAIL_FROM must contain a valid sender email address (e.g. "AptiCore <noreply@yourdomain.com>").',
      })
      .default('AptiCore Support <support@apticore.com>'),
    AUTO_VERIFY_EMAIL: envBoolean.default(false),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),

    ICE_SERVERS_JSON: z
      .string()
      .default('[{"urls":"stun:stun.l.google.com:19302"},{"urls":"stun:stun1.l.google.com:19302"}]'),

    // Photorealistic Avatar Video Provider (none | tavus | liveavatar | heygen | simli)
    AVATAR_PROVIDER: z.enum(['heygen', 'liveavatar', 'tavus', 'simli', 'none']).default('none'),
    HEYGEN_API_KEY: z.string().optional().default(''),
    HEYGEN_AVATAR_ID: z.string().optional().default(''),
    HEYGEN_VOICE_ID: z.string().optional().default(''),
    LIVEAVATAR_API_KEY: z.string().optional().default(''),
    LIVEAVATAR_AVATAR_ID: z.string().optional().default(''),
    LIVEAVATAR_VOICE_ID: z.string().optional().default(''),
    LIVEAVATAR_CONTEXT_ID: z.string().optional().default(''),
    TAVUS_API_KEY: z.string().optional().default(''),
    TAVUS_REPLICA_ID: z.string().optional().default(''),
    TAVUS_PERSONA_ID: z.string().optional().default(''),
    TAVUS_CALLBACK_URL: z.string().optional().default(''),
    TAVUS_CALLBACK_SECRET: z.string().optional().default(''),
    TAVUS_ENABLE_RECORDING: envBoolean.default(false),
    SIMLI_API_KEY: z.string().optional().default(''),
  })
  .superRefine((data, ctx) => {
    const isProduction = data.NODE_ENV === 'production';

    // ─── 1. Production Essential Settings Validation ──────────────────────────
    if (isProduction) {
      // MONGODB_URI validation
      const rawMongo = data.MONGODB_URI?.trim();
      if (!rawMongo || isLocalhostMongoUri(rawMongo)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message:
            'MONGODB_URI must be explicitly configured in production (e.g. MongoDB Atlas connection string "mongodb+srv://..."). Default localhost URI is prohibited in production.',
        });
      } else if (!rawMongo.startsWith('mongodb://') && !rawMongo.startsWith('mongodb+srv://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message: 'MONGODB_URI must start with "mongodb://" or "mongodb+srv://".',
        });
      }

      // SESSION_SECRET validation
      const rawSecret = data.SESSION_SECRET?.trim();
      const secretLower = (rawSecret || '').toLowerCase();
      const uniqueCharCount = rawSecret ? new Set(rawSecret).size : 0;
      const isKnownInsecure =
        !rawSecret ||
        rawSecret.length < 32 ||
        uniqueCharCount < 10 ||
        knownInsecureSecrets.has(secretLower) ||
        secretLower.includes('default') ||
        secretLower.includes('change-me') ||
        secretLower.includes('changeme') ||
        secretLower.includes('dev-session-secret') ||
        secretLower.includes('your-secure-random') ||
        secretLower.includes('placeholder');

      if (isKnownInsecure) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message:
            'SESSION_SECRET must be explicitly configured with a secure random key of at least 32 characters in production. Known development default secrets are strictly rejected.',
        });
      }

      // FRONTEND_ORIGIN validation
      const rawOrigin = data.FRONTEND_ORIGIN?.trim();
      const origins = rawOrigin ? rawOrigin.split(',').map((o) => o.trim()).filter(Boolean) : [];
      if (origins.length === 0 || rawOrigin === 'http://localhost:5173') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FRONTEND_ORIGIN'],
          message:
            'FRONTEND_ORIGIN must be explicitly configured with your production frontend URL (e.g. "https://your-app.vercel.app"). Localhost defaults are prohibited in production.',
        });
      } else if (origins.some((o) => o === '*' || o.includes('*'))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FRONTEND_ORIGIN'],
          message:
            'FRONTEND_ORIGIN cannot be wildcard "*" when credentials and session cookies are enabled.',
        });
      } else {
        for (const origin of origins) {
          try {
            const parsedOrigin = new URL(origin);
            if (isLocalhostHost(parsedOrigin.hostname)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['FRONTEND_ORIGIN'],
                message:
                  'FRONTEND_ORIGIN cannot point to localhost or loopback addresses in production. Localhost defaults are prohibited in production.',
              });
              break;
            }
            if (parsedOrigin.protocol !== 'https:') {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['FRONTEND_ORIGIN'],
                message:
                  'FRONTEND_ORIGIN must use "https://" in production so Secure session cookies can be transmitted.',
              });
              break;
            }
            if (parsedOrigin.pathname !== '/' || parsedOrigin.search || parsedOrigin.hash) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['FRONTEND_ORIGIN'],
                message: `FRONTEND_ORIGIN must be an origin without paths or queries (got "${origin}").`,
              });
              break;
            }
          } catch {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['FRONTEND_ORIGIN'],
              message: `FRONTEND_ORIGIN contains an invalid URL: "${origin}".`,
            });
            break;
          }
        }
      }

      if (data.SESSION_COOKIE_DOMAIN) {
        const cookieDomain = data.SESSION_COOKIE_DOMAIN.trim();
        if (
          cookieDomain.includes('://') ||
          cookieDomain.includes('/') ||
          /\s/.test(cookieDomain) ||
          isLocalhostHost(cookieDomain.replace(/^\./, ''))
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['SESSION_COOKIE_DOMAIN'],
            message:
              'SESSION_COOKIE_DOMAIN must be a valid non-localhost domain name without scheme or path.',
          });
        }
      }

      // Enforce genuine email provider in production (console delivery prohibited)
      if (data.EMAIL_PROVIDER === 'console') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EMAIL_PROVIDER'],
          message:
            'EMAIL_PROVIDER must be configured to "resend" or "smtp" in production to deliver genuine verification and password-reset emails. Console email delivery is prohibited in production.',
        });
      }

      if (data.APP_PUBLIC_URL) {
        try {
          const parsedAppUrl = new URL(data.APP_PUBLIC_URL);
          if (parsedAppUrl.protocol !== 'https:' || isLocalhostHost(parsedAppUrl.hostname)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['APP_PUBLIC_URL'],
              message: 'APP_PUBLIC_URL must be a non-localhost https:// URL in production.',
            });
          }
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['APP_PUBLIC_URL'],
            message: 'APP_PUBLIC_URL must be a valid URL.',
          });
        }
      }

      // Enforce that email auto-verification is impossible in production
      data.AUTO_VERIFY_EMAIL = false;
    } else if (data.SESSION_SECRET && data.SESSION_SECRET.trim() !== '' && data.SESSION_SECRET.trim().length < 16) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET must be at least 16 characters when explicitly set in non-production environments.',
      });
    }

    // ─── 2. Conditional Provider Validation (when non-mock/non-none enabled) ───
    // AI Provider
    if (data.AI_PROVIDER !== 'mock') {
      if (isPlaceholderValue(data.AI_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AI_API_KEY'],
          message: `AI_API_KEY is required when AI_PROVIDER is set to "${data.AI_PROVIDER}". Set AI_PROVIDER=mock if you wish to use mock responses without an API key.`,
        });
      }
    }

    // Email Provider
    if (data.EMAIL_PROVIDER === 'resend') {
      if (isPlaceholderValue(data.RESEND_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RESEND_API_KEY'],
          message:
            'RESEND_API_KEY is required when EMAIL_PROVIDER is set to "resend". Set EMAIL_PROVIDER=console for local logging.',
        });
      }
    } else if (data.EMAIL_PROVIDER === 'smtp') {
      if (!data.SMTP_HOST || data.SMTP_HOST.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_HOST'],
          message: 'SMTP_HOST is required when EMAIL_PROVIDER is set to "smtp".',
        });
      }
      if (!data.SMTP_USER || data.SMTP_USER.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_USER'],
          message: 'SMTP_USER is required when EMAIL_PROVIDER is set to "smtp".',
        });
      }
      if (!data.SMTP_PASS || data.SMTP_PASS.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_PASS'],
          message: 'SMTP_PASS is required when EMAIL_PROVIDER is set to "smtp".',
        });
      }
    }

    // Avatar Provider
    if (data.AVATAR_PROVIDER === 'heygen') {
      if (isPlaceholderValue(data.HEYGEN_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['HEYGEN_API_KEY'],
          message:
            'HEYGEN_API_KEY is required when AVATAR_PROVIDER is set to "heygen". Set AVATAR_PROVIDER=none to disable avatar integration.',
        });
      }
    } else if (data.AVATAR_PROVIDER === 'liveavatar') {
      if (isPlaceholderValue(data.LIVEAVATAR_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['LIVEAVATAR_API_KEY'],
          message:
            'LIVEAVATAR_API_KEY is required when AVATAR_PROVIDER is set to "liveavatar". Set AVATAR_PROVIDER=none to disable avatar integration.',
        });
      }
    } else if (data.AVATAR_PROVIDER === 'tavus') {
      if (isPlaceholderValue(data.TAVUS_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TAVUS_API_KEY'],
          message:
            'TAVUS_API_KEY is required when AVATAR_PROVIDER is set to "tavus". Set AVATAR_PROVIDER=none to disable avatar integration.',
        });
      }
    } else if (data.AVATAR_PROVIDER === 'simli') {
      if (isPlaceholderValue(data.SIMLI_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SIMLI_API_KEY'],
          message:
            'SIMLI_API_KEY is required when AVATAR_PROVIDER is set to "simli". Set AVATAR_PROVIDER=none to disable avatar integration.',
        });
      }
    }

    // ICE_SERVERS_JSON validation
    try {
      const iceParsed = JSON.parse(data.ICE_SERVERS_JSON);
      if (!Array.isArray(iceParsed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ICE_SERVERS_JSON'],
          message: 'ICE_SERVERS_JSON must be a JSON array of RTCIceServer objects.',
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ICE_SERVERS_JSON'],
        message: 'ICE_SERVERS_JSON must be valid JSON.',
      });
    }

    // ─── 3. Resume Storage Provider Validation ────────────────────────────────
    if (isProduction && data.RESUME_STORAGE_PROVIDER === 'local') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESUME_STORAGE_PROVIDER'],
        message:
          'RESUME_STORAGE_PROVIDER must be configured to "s3" in production on Render to ensure persistent storage across restarts. Ephemeral local storage is prohibited in production.',
      });
    }

    if (data.RESUME_STORAGE_PROVIDER === 's3') {
      if (!data.S3_BUCKET_NAME || data.S3_BUCKET_NAME.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['S3_BUCKET_NAME'],
          message: 'S3_BUCKET_NAME is required when RESUME_STORAGE_PROVIDER is set to "s3".',
        });
      }
      if (!data.AWS_ACCESS_KEY_ID || data.AWS_ACCESS_KEY_ID.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AWS_ACCESS_KEY_ID'],
          message: 'AWS_ACCESS_KEY_ID is required when RESUME_STORAGE_PROVIDER is set to "s3".',
        });
      }
      if (!data.AWS_SECRET_ACCESS_KEY || data.AWS_SECRET_ACCESS_KEY.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AWS_SECRET_ACCESS_KEY'],
          message: 'AWS_SECRET_ACCESS_KEY is required when RESUME_STORAGE_PROVIDER is set to "s3".',
        });
      }
    }
  });

const envSchema = baseEnvSchema.transform((data) => ({
  ...data,
  SESSION_SECRET:
    data.SESSION_SECRET && data.SESSION_SECRET.trim() !== ''
      ? data.SESSION_SECRET.trim()
      : crypto.randomBytes(32).toString('hex'),
}));

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('\n❌ Invalid backend environment configuration:');
  for (const issue of parsed.error.issues) {
    const field = issue.path.join('.') || 'CONFIGURATION';
    console.error(`   - [${field}]: ${issue.message}`);
  }
  console.error('\nPlease check your environment variables or server/.env configuration.\n');
  process.exit(1);
}

export const env = parsed.data;
export { envSchema };
export type Env = z.infer<typeof envSchema>;

export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
