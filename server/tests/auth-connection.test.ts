import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { app } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { User, Session, VerificationToken } from '../src/models';
import { createOriginChecker } from '../src/config/cors';
import { authFetchJson } from '../../src/contexts/auth-context';
import { resolveApiBaseUrl } from '../../src/lib/config';

describe('Authentication Server Connection & Error-Handling Regression Suite', () => {
  const testEmail = 'auth.conn.test@example.com';
  const testPassword = 'Password123!';
  let testUserId = '';

  beforeAll(async () => {
    await connectDB();
    const existing = await User.findOne({ email: testEmail });
    if (existing) {
      await VerificationToken.deleteMany({ userId: existing._id });
      await Session.deleteMany({ userId: existing._id });
      await User.deleteOne({ _id: existing._id });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (testUserId) {
      await VerificationToken.deleteMany({ userId: testUserId });
      await Session.deleteMany({ userId: testUserId });
      await User.deleteOne({ _id: testUserId });
    }
    await disconnectDB();
  });

  it('1. Reports server unreachable when backend refuses connection or returns 502/503/504 gateway error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(
      authFetchJson('/auth/login', { method: 'POST' }, 'Invalid email or password')
    ).rejects.toThrow('Unable to connect to authentication server. Please check your network or server status.');

    // Vite proxy / Render gateway 502 must NOT masquerade as "Invalid email or password"
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } })
    );
    await expect(
      authFetchJson('/auth/login', { method: 'POST' }, 'Invalid email or password')
    ).rejects.toThrow('Unable to connect to authentication server. Please check your network or server status.');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Service Unavailable', { status: 503, headers: { 'Content-Type': 'text/html' } })
    );
    await expect(
      authFetchJson('/auth/register', { method: 'POST' }, 'Registration failed')
    ).rejects.toThrow('Unable to connect to authentication server. Please check your network or server status.');
  });

  it('2. Detects incorrect API base URL returning HTML SPA fallback instead of JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );

    await expect(
      authFetchJson('/auth/login', { method: 'POST' }, 'Invalid email or password')
    ).rejects.toThrow(/non-JSON response.*VITE_API_BASE_URL/i);

    expect(() => resolveApiBaseUrl('', true)).toThrow(/VITE_API_BASE_URL is required/);
  });

  it('3. Handles CORS origins cleanly (localhost, 127.0.0.1, [::1] in dev; strict FRONTEND_ORIGIN in prod)', async () => {
    const devOriginCheck = createOriginChecker('http://localhost:5173', false);
    expect(devOriginCheck('http://localhost:5173')).toBe(true);
    expect(devOriginCheck('http://127.0.0.1:5173')).toBe(true);
    expect(devOriginCheck('http://[::1]:5173')).toBe(true);
    expect(devOriginCheck('https://evil.example.com')).toBe(false);

    const prodOriginCheck = createOriginChecker('https://app.yourdomain.com', true);
    expect(prodOriginCheck('https://app.yourdomain.com')).toBe(true);
    expect(prodOriginCheck('http://localhost:5173')).toBe(false);
    expect(prodOriginCheck('http://[::1]:5173')).toBe(false);

    const allowedPreflight = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'http://[::1]:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe('http://[::1]:5173');
    expect(allowedPreflight.headers['access-control-allow-credentials']).toBe('true');

    const rejectedCors = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'https://untrusted.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(rejectedCors.status).toBe(403);
    expect(rejectedCors.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('4-6. Full health, CSRF, registration, login, and cookie session verification end-to-end', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.status).toBe('healthy');

    // Cross-site Referer on POST blocked by CSRF
    const csrfBlocked = await request(app)
      .post('/api/auth/login')
      .set('Referer', 'https://attacker.example/form.html')
      .send({ email: testEmail, password: testPassword });
    expect(csrfBlocked.status).toBe(403);
    expect(csrfBlocked.body.error.code).toBe('CSRF_FORBIDDEN');

    // Registration sets HttpOnly cookie
    const regRes = await request(app)
      .post('/api/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({
        name: 'Connection Tester',
        email: testEmail,
        password: testPassword,
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.email).toBe(testEmail);
    testUserId = regRes.body.data.id;
    const regCookie = regRes.headers['set-cookie'][0].split(';')[0];
    expect(regCookie).toContain('apticore_session=');

    // Login sets new HttpOnly cookie
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', [regCookie])
      .send({
        email: testEmail,
        password: testPassword,
      });
    expect(loginRes.status).toBe(200);
    const loginCookie = loginRes.headers['set-cookie'][0].split(';')[0];

    // Cookie session verification succeeds
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', [loginCookie]);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe(testEmail);
  });

  it('7. Preserves server JSON error messages cleanly without false network error masking', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      authFetchJson('/auth/login', { method: 'POST' }, 'Invalid email or password')
    ).rejects.toThrow('Invalid email or password.');

    // A 500 JSON message mentioning "fetch" should NOT be rewritten to network failure
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch session user' },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      authFetchJson('/auth/me', { method: 'GET' }, 'Request failed')
    ).rejects.toThrow('Failed to fetch session user');
  });
});
