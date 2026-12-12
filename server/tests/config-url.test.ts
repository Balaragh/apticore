import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import viteConfigExport, { validateProdApiBaseUrl } from '../../vite.config';
import { resolveApiBaseUrl, resolveSocketUrl, API_BASE_URL } from '../../src/lib/config';
import { ApiClient, apiClient } from '../../src/lib/api-client';

describe('AUD-P0-02 Regression: Production API URL Configuration Validation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('1. Allows production build and resolves URL cleanly when a valid HTTPS VITE_API_BASE_URL is configured', () => {
    process.env.VITE_API_BASE_URL = 'https://api.apticore-prod.example.com/api';
    delete process.env.VITE_API_URL;

    const configFactory = viteConfigExport as (env: { command: string; mode: string }) => any;
    const resolved = configFactory({ command: 'build', mode: 'production' });
    expect(resolved).toBeDefined();

    expect(validateProdApiBaseUrl('https://api.apticore-prod.example.com/api')).toBe(
      'https://api.apticore-prod.example.com/api'
    );
    expect(resolveApiBaseUrl('https://api.apticore-prod.example.com/api', true)).toBe(
      'https://api.apticore-prod.example.com/api'
    );
    expect(resolveApiBaseUrl('https://api.apticore-prod.example.com/', true)).toBe(
      'https://api.apticore-prod.example.com/api'
    );
    expect(resolveSocketUrl('https://api.apticore-prod.example.com/api', true)).toBe(
      'https://api.apticore-prod.example.com'
    );
  });

  it('2. Fails production build and resolveApiBaseUrl when VITE_API_BASE_URL is missing or empty (no silent /api fallback)', () => {
    delete process.env.VITE_API_BASE_URL;
    delete process.env.VITE_API_URL;

    const configFactory = viteConfigExport as (env: { command: string; mode: string }) => any;
    expect(() => configFactory({ command: 'build', mode: 'production' })).toThrow(
      /VITE_API_BASE_URL is required/
    );

    process.env.VITE_API_BASE_URL = '   ';
    expect(() => configFactory({ command: 'build', mode: 'production' })).toThrow(
      /VITE_API_BASE_URL is required/
    );

    expect(() => resolveApiBaseUrl(undefined, true)).toThrow(/Relative \/api fallback is disabled/);
    expect(() => resolveApiBaseUrl('', true)).toThrow(/Relative \/api fallback is disabled/);
    expect(() => resolveApiBaseUrl('   ', true)).toThrow(/Relative \/api fallback is disabled/);
  });

  it('3. Fails production build and resolveApiBaseUrl when VITE_API_BASE_URL is invalid, relative, localhost, or non-HTTPS', () => {
    const configFactory = viteConfigExport as (env: { command: string; mode: string }) => any;

    const invalidCases = [
      { value: '/api', pattern: /is invalid|Invalid VITE_API_BASE_URL/ },
      { value: 'not-a-valid-url', pattern: /is invalid|Invalid VITE_API_BASE_URL/ },
      { value: 'ftp://api.apticore-prod.example.com/api', pattern: /unsupported protocol/i },
      { value: 'http://api.apticore-prod.example.com/api', pattern: /must use https:\/\/|Insecure http:\/\// },
      { value: 'http://localhost:5000/api', pattern: /localhost/i },
      { value: 'https://localhost:5000/api', pattern: /localhost/i },
      { value: 'https://127.0.0.1:5000/api', pattern: /localhost/i },
      { value: 'https://api.apticore-prod.example.com/api?debug=1', pattern: /query/i },
    ];

    for (const tc of invalidCases) {
      process.env.VITE_API_BASE_URL = tc.value;
      expect(() => configFactory({ command: 'build', mode: 'production' })).toThrow(tc.pattern);
      expect(() => resolveApiBaseUrl(tc.value, true)).toThrow(tc.pattern);
    }
  });

  it('4. Preserves local development configuration (http://localhost:5000/api and Vite proxy /api fallback)', () => {
    delete process.env.VITE_API_BASE_URL;
    delete process.env.VITE_API_URL;

    const configFactory = viteConfigExport as (env: { command: string; mode: string }) => any;
    const devConfig = configFactory({ command: 'serve', mode: 'development' });
    expect(devConfig.server.proxy['/api'].target).toBe('http://localhost:5000');

    expect(resolveApiBaseUrl('http://localhost:5000/api', false)).toBe('http://localhost:5000/api');
    expect(resolveApiBaseUrl(undefined, false)).toBe('/api');
    expect(resolveApiBaseUrl('/api', false)).toBe('/api');
    expect(resolveSocketUrl('http://localhost:5000/api', false)).toBe('http://localhost:5000');
  });

  it('5. ApiClient and default apiClient dispatch requests using the configured base URL', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true, data: { ok: true } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );

    const configuredBase = resolveApiBaseUrl('https://api.apticore-prod.example.com/', true);
    const prodClient = new ApiClient(configuredBase);
    await prodClient.get('/auth/me', { params: { includeProfile: true } });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.apticore-prod.example.com/api/auth/me?includeProfile=true'
    );

    await apiClient.get('/health');
    expect(fetchMock.mock.calls[1][0]).toBe(`${API_BASE_URL}/health`);
  });
});
