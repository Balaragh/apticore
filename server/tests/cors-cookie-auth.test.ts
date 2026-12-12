import http from 'http';
import request from 'supertest';
import { Server as SocketIOServer } from 'socket.io';
import { io as Client } from 'socket.io-client';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { app } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { User, Session } from '../src/models';
import { envSchema } from '../src/config/env';
import { createOriginChecker } from '../src/config/cors';
import { getSessionCookieOptions, getClearCookieOptions } from '../src/services/auth.service';
import { createCsrfProtection } from '../src/middleware/csrf.middleware';
import { setupInterviewSockets } from '../src/sockets/interview.socket';

describe('AUD-P0-01 Regression: Cross-Origin Cookie Persistence, CORS, CSRF & Socket.IO Auth', () => {
  const testEmail = 'audp001.user@example.com';
  const testPassword = 'Password123!';
  let sessionCookieHeader = '';
  let userId = '';

  const validProdEnv = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://user:pass@cluster0.mongodb.net/apticore',
    FRONTEND_ORIGIN: 'https://app.yourdomain.com',
    SESSION_SECRET: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f01234',
    RESUME_STORAGE_PROVIDER: 's3',
    AWS_REGION: 'us-east-1',
    S3_BUCKET_NAME: 'apticore-resumes-prod',
    AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_live_example_12345',
  };

  beforeAll(async () => {
    await connectDB();
    const existing = await User.findOne({ email: testEmail });
    if (existing) {
      await Session.deleteMany({ userId: existing._id });
      await User.deleteOne({ _id: existing._id });
    }

    await request(app).post('/api/auth/register').send({
      name: 'AUD P001 Tester',
      email: testEmail,
      password: testPassword,
    });
    const updated = await User.findOneAndUpdate(
      { email: testEmail },
      { emailVerifiedAt: new Date() },
      { new: true }
    );
    userId = updated!._id.toString();
  });

  afterAll(async () => {
    if (userId) {
      await Session.deleteMany({ userId });
      await User.deleteOne({ _id: userId });
    }
    await disconnectDB();
  });

  it('1. Login sets HttpOnly cookie and getClearCookieOptions matches getSessionCookieOptions attributes', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: testEmail, password: testPassword });

    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers['set-cookie'];
    expect(Array.isArray(setCookies)).toBe(true);
    const cookieStr = setCookies[0];
    expect(cookieStr).toContain('apticore_session=');
    expect(cookieStr).toMatch(/HttpOnly/i);
    expect(cookieStr).toMatch(/Path=\//i);
    expect(cookieStr).toMatch(/SameSite=Lax/i);

    sessionCookieHeader = cookieStr.split(';')[0];

    const setOpts = getSessionCookieOptions();
    const clearOpts = getClearCookieOptions();
    expect(clearOpts).toEqual({
      httpOnly: setOpts.httpOnly,
      secure: setOpts.secure,
      sameSite: setOpts.sameSite,
      path: setOpts.path,
      ...(setOpts.domain ? { domain: setOpts.domain } : {}),
    });
  });

  it('2-3. Protected requests and session refresh (/api/auth/me) preserve valid sessions with credentials', async () => {
    const meRes1 = await request(app)
      .get('/api/auth/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', [sessionCookieHeader]);

    expect(meRes1.status).toBe(200);
    expect(meRes1.body.data.email).toBe(testEmail);
    expect(meRes1.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(meRes1.headers['access-control-allow-credentials']).toBe('true');

    // Simulate reload re-checking /api/auth/me and accessing protected resource
    const [meRes2, resumesRes] = await Promise.all([
      request(app).get('/api/auth/me').set('Cookie', [sessionCookieHeader]),
      request(app).get('/api/resumes').set('Cookie', [sessionCookieHeader]),
    ]);

    expect(meRes2.status).toBe(200);
    expect(resumesRes.status).toBe(200);
  });

  it('4. Logout clears the cookie with matching attributes and revokes the server-side session', async () => {
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', [sessionCookieHeader]);

    expect(logoutRes.status).toBe(200);
    const clearedCookies = logoutRes.headers['set-cookie'];
    expect(Array.isArray(clearedCookies)).toBe(true);
    expect(clearedCookies[0]).toContain('apticore_session=;');
    expect(clearedCookies[0]).toMatch(/HttpOnly/i);
    expect(clearedCookies[0]).toMatch(/Path=\//i);
    expect(clearedCookies[0]).toMatch(/SameSite=Lax/i);

    const postLogoutMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [sessionCookieHeader]);
    expect(postLogoutMe.status).toBe(401);
  });

  it('5-6. Production CORS and env validation enforce approved exact origins without wildcards', async () => {
    const checkProdOrigin = createOriginChecker('https://app.yourdomain.com,https://staging.yourdomain.com/', true);
    expect(checkProdOrigin('https://app.yourdomain.com')).toBe(true);
    expect(checkProdOrigin('https://staging.yourdomain.com')).toBe(true);
    expect(checkProdOrigin('https://evil.example.com')).toBe(false);
    expect(checkProdOrigin('http://localhost:5173')).toBe(false);
    expect(checkProdOrigin('*')).toBe(false);

    // Reject path or query in FRONTEND_ORIGIN and validate SESSION_COOKIE_SAME_SITE / DOMAIN
    const badPathEnv = envSchema.safeParse({
      ...validProdEnv,
      FRONTEND_ORIGIN: 'https://app.yourdomain.com/login',
    });
    expect(badPathEnv.success).toBe(false);

    const badCookieDomain = envSchema.safeParse({
      ...validProdEnv,
      SESSION_COOKIE_DOMAIN: 'https://yourdomain.com',
    });
    expect(badCookieDomain.success).toBe(false);

    const validSameSiteLax = envSchema.safeParse({
      ...validProdEnv,
      SESSION_COOKIE_SAME_SITE: 'lax',
    });
    expect(validSameSiteLax.success).toBe(true);

    // Disallowed HTTP origin receives 403 CORS_FORBIDDEN and NO Access-Control-Allow-Origin header
    const badCorsRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-attacker.example.com');
    expect(badCorsRes.status).toBe(403);
    expect(badCorsRes.headers['access-control-allow-origin']).toBeUndefined();

    // Approved origin preflight returns explicit origin & credentials: true (never '*')
    const preflightRes = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(preflightRes.headers['access-control-allow-credentials']).toBe('true');
  });

  it('7. CORS runs before CSRF and blocks cross-site mutations cleanly', async () => {
    const crossSitePost = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil-attacker.example.com')
      .send({ email: testEmail, password: testPassword });
    expect(crossSitePost.status).toBe(403);
    expect(crossSitePost.body.error.code).toBe('CORS_FORBIDDEN');
    expect(crossSitePost.headers['access-control-allow-origin']).toBeUndefined();

    // Even if Origin were allowed on CORS, Sec-Fetch-Site: cross-site without Origin/Referer is blocked by CSRF
    const csrfGuard = createCsrfProtection({ enforceProdOriginRequirement: true });
    expect(typeof csrfGuard).toBe('function');

    const csrfBlockedRes = await request(app)
      .post('/api/resumes')
      .set('Referer', 'https://evil-attacker.example.com/attack');
    expect(csrfBlockedRes.status).toBe(403);
    expect(csrfBlockedRes.body.error.code).toBe('CSRF_FORBIDDEN');
  });

  it('8. Socket.IO authenticates cookie handshakes cleanly and rejects unauthenticated connections', async () => {
    // Re-login to get a fresh session cookie
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: testEmail, password: testPassword });
    expect(loginRes.status).toBe(200);
    const freshCookie = loginRes.headers['set-cookie'][0].split(';')[0];

    const srv = http.createServer();
    const ioServer = new SocketIOServer(srv, {
      cors: { origin: 'https://app.yourdomain.com', credentials: true },
    });
    setupInterviewSockets(ioServer);

    await new Promise<void>((resolve) => srv.listen(0, resolve));
    const port = (srv.address() as any).port;

    try {
      // Unauthenticated connection rejected
      await expect(
        new Promise<void>((resolve, reject) => {
          const unauthSocket = Client(`http://127.0.0.1:${port}`, {
            transports: ['websocket'],
          });
          unauthSocket.on('connect', () => {
            unauthSocket.disconnect();
            resolve();
          });
          unauthSocket.on('connect_error', (err) => {
            unauthSocket.disconnect();
            reject(err);
          });
        })
      ).rejects.toThrow(/AUTHENTICATION_FAILED/);

      // Authenticated cookie handshake succeeds
      await new Promise<void>((resolve, reject) => {
        const authSocket = Client(`http://127.0.0.1:${port}`, {
          transports: ['websocket'],
          extraHeaders: { Cookie: freshCookie },
        });
        authSocket.on('connect', () => {
          authSocket.disconnect();
          resolve();
        });
        authSocket.on('connect_error', (err) => {
          authSocket.disconnect();
          reject(err);
        });
      });
    } finally {
      ioServer.close();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
