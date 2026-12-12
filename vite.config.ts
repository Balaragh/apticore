import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

const FORBIDDEN_VITE_SECRET_PATTERN =
  /^VITE_.*(SECRET|PASSWORD|PRIVATE_KEY|MONGODB_URI|MONGO_URI|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|RESEND_API_KEY|SMTP_PASS|AI_API_KEY|HEYGEN_API_KEY|TAVUS_API_KEY|SIMLI_API_KEY)/i;

function isLocalhostApiUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.localhost')
    );
  } catch {
    return /(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/]|$)/i.test(trimmed);
  }
}

export function validateProdApiBaseUrl(rawApiBase: string | undefined): string {
  const trimmed = (rawApiBase || '').trim();
  if (!trimmed) {
    throw new Error(
      'Production Build Error: VITE_API_BASE_URL is required for production builds and cannot be omitted or empty. Configure VITE_API_BASE_URL (e.g. https://your-backend.onrender.com/api) in your deployment environment variables (e.g. Vercel Project Settings > Environment Variables).'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Production Build Error: VITE_API_BASE_URL ("${trimmed}") is invalid. Must be a valid absolute https:// URL (e.g. https://your-backend.onrender.com/api).`
    );
  }

  if (parsed.protocol === 'http:') {
    if (isLocalhostApiUrl(trimmed)) {
      throw new Error(
        `Production Build Error: VITE_API_BASE_URL ("${trimmed}") cannot point to localhost in production.`
      );
    }
    throw new Error(
      `Production Build Error: VITE_API_BASE_URL ("${trimmed}") must use https:// in production.`
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(
      `Production Build Error: VITE_API_BASE_URL ("${trimmed}") uses unsupported protocol "${parsed.protocol}". Must use https:// in production.`
    );
  }

  if (isLocalhostApiUrl(trimmed)) {
    throw new Error(
      `Production Build Error: VITE_API_BASE_URL ("${trimmed}") cannot point to localhost in production.`
    );
  }

  if (parsed.search || parsed.hash) {
    throw new Error(
      `Production Build Error: VITE_API_BASE_URL ("${trimmed}") must not contain query strings or URL fragments.`
    );
  }

  return trimmed;
}

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };

  // Never allow backend secrets to be exposed via VITE_* variables
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('VITE_') && FORBIDDEN_VITE_SECRET_PATTERN.test(key) && value && value.trim() !== '') {
      throw new Error(
        `Security Error: Backend secret "${key}" must NEVER be exposed as a frontend VITE_* variable.`
      );
    }
  }

  const isProdBuild = command === 'build' && mode === 'production';
  if (isProdBuild) {
    validateProdApiBaseUrl(env.VITE_API_BASE_URL || env.VITE_API_URL);
  }

  return {
    plugins: [react(), tailwindcss()],
    define: isProdBuild
      ? {
          'import.meta.env.VITE_DEMO_MODE': JSON.stringify('false'),
        }
      : undefined,
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
  };
});
