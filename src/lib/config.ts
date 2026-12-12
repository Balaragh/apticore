/**
 * Shared frontend application configuration.
 * Centralizes API base URL, Socket.IO origin derivation, and environment flags.
 */

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Checks whether a URL or host string targets a local loopback/development host.
 */
export function isLocalhostUrl(url: string): boolean {
  const trimmed = url.trim();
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

/**
 * Resolves and validates the API base URL.
 * Strictly blocks localhost and insecure HTTP API URLs in production builds.
 */
export function resolveApiBaseUrl(rawApiBase: unknown, isProd: boolean): string {
  if (typeof rawApiBase !== 'string' || rawApiBase.trim() === '') {
    if (isProd) {
      throw new Error(
        'Configuration error: VITE_API_BASE_URL is required in production builds and must be a valid https:// backend URL. Relative /api fallback is disabled in production.'
      );
    }
    // Fallback for local Vite dev server proxy only
    return '/api';
  }

  let trimmed = stripTrailingSlashes(rawApiBase.trim());

  if (!isProd && trimmed === '/api') {
    return '/api';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Configuration error: Invalid VITE_API_BASE_URL ("${trimmed}"). Must be a valid ${isProd ? 'https://' : 'http:// or https://'} URL.`
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Configuration error: Unsupported protocol "${parsed.protocol}" in VITE_API_BASE_URL. Only HTTP/HTTPS URLs are accepted.`
    );
  }

  if (parsed.search || parsed.hash) {
    throw new Error(
      `Configuration error: VITE_API_BASE_URL ("${trimmed}") must not include query parameters or fragments.`
    );
  }

  if (isProd) {
    if (isLocalhostUrl(trimmed)) {
      throw new Error(
        'Security configuration error: Localhost API URLs (VITE_API_BASE_URL) cannot be used in production. Configure VITE_API_BASE_URL to your production HTTPS backend URL.'
      );
    }
    if (parsed.protocol === 'http:') {
      throw new Error(
        'Security configuration error: Insecure http:// API URLs cannot be used in production. Configure VITE_API_BASE_URL with https://.'
      );
    }
  }

  // If an absolute origin was provided without '/api' suffix (e.g. 'http://localhost:5000' or 'https://api.domain.com'), normalize to /api
  if (!trimmed.endsWith('/api')) {
    trimmed = `${trimmed}/api`;
  }
  return trimmed;
}

/**
 * Derives Socket.IO base URL from the configured API_BASE_URL.
 * Does NOT hard-code localhost:5000 as a production fallback.
 */
export function resolveSocketUrl(
  apiBaseUrl: string,
  isProd: boolean,
  windowOrigin?: string
): string {
  if (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://')) {
    if (isProd && isLocalhostUrl(apiBaseUrl)) {
      throw new Error(
        'Security configuration error: Localhost Socket.IO URLs cannot be used in production.'
      );
    }
    try {
      const parsed = new URL(apiBaseUrl);
      const cleanPath = stripTrailingSlashes(parsed.pathname.replace(/\/api\/?$/, ''));
      return `${parsed.origin}${cleanPath}`;
    } catch {
      return stripTrailingSlashes(apiBaseUrl.replace(/\/api\/?$/, ''));
    }
  }

  if (!isProd) {
    return 'http://localhost:5000';
  }

  return windowOrigin || '';
}

/**
 * Resolves demo mode flag.
 * Demo mode is unconditionally disabled in production regardless of VITE_DEMO_MODE.
 */
export function resolveDemoMode(rawDemoMode: unknown, isProd: boolean): boolean {
  if (isProd) {
    return false;
  }
  return String(rawDemoMode ?? '').trim().toLowerCase() === 'true';
}

const rawApiBase = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;

export const API_BASE_URL: string = resolveApiBaseUrl(rawApiBase, import.meta.env.PROD);

export const SOCKET_URL: string = resolveSocketUrl(
  API_BASE_URL,
  import.meta.env.PROD,
  typeof window !== 'undefined' ? window.location.origin : ''
);

/**
 * Helper to build normalized endpoint URLs without duplicate slashes.
 * e.g. getApiUrl('/auth/me') -> 'http://localhost:5000/api/auth/me'
 */
export function getApiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${cleanEndpoint}`;
}

/**
 * Safe Demo Mode flag:
 * Strictly disabled in production regardless of VITE_DEMO_MODE.
 */
export const IS_DEMO: boolean = resolveDemoMode(import.meta.env.VITE_DEMO_MODE, import.meta.env.PROD);
