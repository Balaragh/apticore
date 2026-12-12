import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { app, createApp } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import {
  User,
  Session,
  AvatarSession,
  InterviewQuestion,
  InterviewSession,
  InterviewResponse,
  Notification,
  AptitudeReservation,
  PracticeProgress,
  Resume,
} from '../src/models';
import { createCsrfProtection } from '../src/middleware/csrf.middleware';
import { createRequestLogger, redactSensitiveData } from '../src/middleware/request-logger.middleware';
import { ResumeStorageService } from '../src/services/storage.service';
import { ResumeParserService } from '../src/services/resume-parser.service';

describe('Phase 1 Production Blocker Remediation Regression Tests', () => {
  const userAEmail = 'p1.usera@example.com';
  const userBEmail = 'p1.userb@example.com';
  const interviewerEmail = 'p1.interviewer@example.com';
  const otherInterviewerEmail = 'p1.interviewer2@example.com';

  let userACookie = '';
  let userBCookie = '';
  let interviewerCookie = '';

  let userAId = '';
  let userBId = '';
  let interviewerId = '';
  let otherInterviewerId = '';

  const origTavusKey = process.env.TAVUS_API_KEY;
  const origAvatarProvider = process.env.AVATAR_PROVIDER;

  async function registerAndVerify(name: string, email: string, role: 'candidate' | 'interviewer') {
    await User.deleteMany({ email });
    const regRes = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123!',
      role,
    });
    expect(regRes.status).toBe(201);
    const userId = regRes.body.data.id;
    await User.findByIdAndUpdate(userId, {
      emailVerifiedAt: new Date(),
      accountStatus: 'active',
    });
    const loginRes = await request(app).post('/api/auth/login').send({
      email,
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers['set-cookie'][0].split(';')[0];
    return { userId, cookie };
  }

  async function cleanup() {
    const emails = [userAEmail, userBEmail, interviewerEmail, otherInterviewerEmail];
    const users = await User.find({ email: { $in: emails } });
    const ids = users.map((u) => u._id);
    if (ids.length > 0) {
      await AvatarSession.deleteMany({ userId: { $in: ids } });
      await InterviewQuestion.deleteMany({ userId: { $in: ids } });
      await InterviewResponse.deleteMany({ candidateId: { $in: ids } });
      await InterviewSession.deleteMany({
        $or: [{ candidateId: { $in: ids } }, { interviewerId: { $in: ids } }],
      });
      await Notification.deleteMany({ recipientId: { $in: ids } });
      await PracticeProgress.deleteMany({ userId: { $in: ids } });
      await Resume.deleteMany({ userId: { $in: ids } });
      await Session.deleteMany({ userId: { $in: ids } });
      await User.deleteMany({ _id: { $in: ids } });
    }
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await connectDB();
    await cleanup();

    const a = await registerAndVerify('Phase1 Candidate A', userAEmail, 'candidate');
    userAId = a.userId;
    userACookie = a.cookie;

    const b = await registerAndVerify('Phase1 Candidate B', userBEmail, 'candidate');
    userBId = b.userId;
    userBCookie = b.cookie;

    const i1 = await registerAndVerify('Phase1 Interviewer 1', interviewerEmail, 'interviewer');
    interviewerId = i1.userId;
    interviewerCookie = i1.cookie;

    const i2 = await registerAndVerify('Phase1 Interviewer 2', otherInterviewerEmail, 'interviewer');
    otherInterviewerId = i2.userId;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.TAVUS_API_KEY = origTavusKey;
    process.env.AVATAR_PROVIDER = origAvatarProvider;
  });

  afterAll(async () => {
    await cleanup();
    await disconnectDB();
  });

  describe('TASK 1 (SEC-02): Express Security Hardening', () => {
    it('sets Helmet security headers, hides x-powered-by, and applies CORS before CSRF', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-request-id']).toBeDefined();

      // Cross-site Referer without Origin hits CSRF after CORS middleware
      const csrfFailRes = await request(app)
        .post('/api/auth/logout')
        .set('Referer', 'https://evil-attacker.example/attack')
        .set('Cookie', [userACookie]);
      expect(csrfFailRes.status).toBe(403);
      expect(csrfFailRes.body.error.code).toBe('CSRF_FORBIDDEN');

      // Allowed origin failing CSRF (via production missing Origin/Referer on cookie auth, or Sec-Fetch-Site)
      const corsBeforeCsrfApp = express();
      corsBeforeCsrfApp.use(cookieParser());
      corsBeforeCsrfApp.use(
        (await import('cors')).default({
          origin: 'https://app.example.com',
          credentials: true,
        })
      );
      corsBeforeCsrfApp.use(
        '/api',
        createCsrfProtection({ enforceProdOriginRequirement: true })
      );
      corsBeforeCsrfApp.post('/api/test', (_req, res2) => res2.json({ ok: true }));
      const corsHeaderOnCsrfErr = await request(corsBeforeCsrfApp)
        .post('/api/test')
        .set('Origin', 'https://app.example.com')
        .set('Referer', 'https://evil.example/attack');
      // Even if a future rule fails CSRF after CORS, CORS headers are already attached
      expect(corsHeaderOnCsrfErr.headers['access-control-allow-origin']).toBe('https://app.example.com');

      const badOriginRes = await request(app)
        .post('/api/auth/login')
        .set('Origin', 'https://evil-attacker.example')
        .send({ email: userAEmail, password: 'Password123!' });
      expect(badOriginRes.status).toBe(403);
      expect(badOriginRes.body.error.code).toBe('CORS_FORBIDDEN');
      expect(badOriginRes.headers['access-control-allow-origin']).toBeUndefined();

      // Unit verify createCsrfProtection itself blocks disallowed Origin with CSRF_FORBIDDEN
      const csrfOnlyApp = express();
      csrfOnlyApp.use(cookieParser());
      csrfOnlyApp.use('/api', createCsrfProtection());
      csrfOnlyApp.post('/api/test', (_req, res2) => res2.json({ ok: true }));
      const csrfDirect = await request(csrfOnlyApp)
        .post('/api/test')
        .set('Origin', 'https://evil-attacker.example');
      expect(csrfDirect.status).toBe(403);
      expect(csrfDirect.body.error.code).toBe('CSRF_FORBIDDEN');
    });

    it('disables Swagger UI (/api/docs) in production mode while serving it in non-production', async () => {
      const devDocs = await request(app).get('/api/docs/');
      expect(devDocs.status).toBe(200);

      const prodApp = createApp({ isProduction: true });
      const prodDocs = await request(prodApp).get('/api/docs/');
      expect(prodDocs.status).toBe(404);
      expect(prodDocs.body.error.code).toBe('ROUTE_NOT_FOUND');
      expect(prodDocs.headers['content-security-policy']).toBeDefined();
    });
  });

  describe('TASK 2 (SEC-03): Avatar Session MongoDB Ownership & Fail-Closed Validation', () => {
    it('rejects unknown/missing avatar session IDs with 404 across control & chat endpoints', async () => {
      process.env.AVATAR_PROVIDER = 'tavus';
      process.env.TAVUS_API_KEY = 'test_tavus_key_sec03';

      const controlEndpoints: Array<{ path: string; body: Record<string, any> }> = [
        { path: '/start', body: { sessionId: 'unknown_session_999', sdp: { type: 'offer', sdp: 'v=0' } } },
        { path: '/speak', body: { sessionId: 'unknown_session_999', text: 'Hello' } },
        { path: '/respond', body: { sessionId: 'unknown_session_999', text: 'Hello', mode: 'respond' } },
        { path: '/keep-alive', body: { sessionId: 'unknown_session_999' } },
        { path: '/interrupt', body: { sessionId: 'unknown_session_999' } },
        { path: '/stop', body: { sessionId: 'unknown_session_999' } },
      ];

      for (const ep of controlEndpoints) {
        const res = await request(app)
          .post(`/api/interview/avatar${ep.path}`)
          .set('Cookie', [userACookie])
          .send(ep.body);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('AVATAR_SESSION_NOT_FOUND');
      }

      const chatRes = await request(app)
        .post('/api/interview/avatar/chat')
        .set('Cookie', [userACookie])
        .send({
          avatarSessionId: 'unknown_session_999',
          currentQuestion: 'Explain event loop.',
          candidateAnswer: 'The event loop processes microtasks before macrotasks.',
        });
      expect(chatRes.status).toBe(404);
      expect(chatRes.body.error.code).toBe('AVATAR_SESSION_NOT_FOUND');
    });

    it('persists avatar session ownership in MongoDB and blocks cross-user, expired, and closed sessions', async () => {
      process.env.AVATAR_PROVIDER = 'tavus';
      process.env.TAVUS_API_KEY = 'test_tavus_key_sec03';

      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const u = url.toString();
        if (u.includes('/v2/conversations') && !u.includes('/send-app-message') && !u.includes('/end')) {
          return new Response(
            JSON.stringify({
              conversation_id: 'tavus_persisted_001',
              conversation_url: 'https://tavus.daily.co/room_persisted_001',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      // User A creates session
      const createRes = await request(app)
        .post('/api/interview/avatar/session')
        .set('Cookie', [userACookie])
        .send({ provider: 'tavus', role: 'Backend Engineer' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.sessionId).toBe('tavus_persisted_001');

      const dbRecord = await AvatarSession.findOne({ providerSessionId: 'tavus_persisted_001' });
      expect(dbRecord).not.toBeNull();
      expect(dbRecord!.userId.toString()).toBe(userAId);
      expect(dbRecord!.status).toBe('active');

      // Cross-user (User B) blocked with 403 on all operations including chat
      for (const ep of [
        { path: '/speak', body: { sessionId: 'tavus_persisted_001', text: 'Hijack' } },
        { path: '/respond', body: { sessionId: 'tavus_persisted_001', text: 'Hijack', mode: 'echo' } },
        { path: '/interrupt', body: { sessionId: 'tavus_persisted_001' } },
        { path: '/stop', body: { sessionId: 'tavus_persisted_001' } },
      ]) {
        const crossRes = await request(app)
          .post(`/api/interview/avatar${ep.path}`)
          .set('Cookie', [userBCookie])
          .send(ep.body);
        expect(crossRes.status).toBe(403);
        expect(crossRes.body.error.code).toBe('FORBIDDEN');
      }

      const crossChat = await request(app)
        .post('/api/interview/avatar/chat')
        .set('Cookie', [userBCookie])
        .send({
          avatarSessionId: 'tavus_persisted_001',
          currentQuestion: 'Explain caching.',
          candidateAnswer: 'Redis provides low-latency in-memory caching.',
        });
      expect(crossChat.status).toBe(403);

      // Expired session fails closed with 404 and updates status to expired
      await AvatarSession.updateOne(
        { providerSessionId: 'tavus_persisted_001' },
        { $set: { expiresAt: new Date(Date.now() - 60_000) } }
      );
      const expiredSpeak = await request(app)
        .post('/api/interview/avatar/speak')
        .set('Cookie', [userACookie])
        .send({ sessionId: 'tavus_persisted_001', text: 'Should fail expired' });
      expect(expiredSpeak.status).toBe(404);
      expect(expiredSpeak.body.error.code).toBe('AVATAR_SESSION_EXPIRED');

      const expiredDoc = await AvatarSession.findOne({ providerSessionId: 'tavus_persisted_001' });
      expect(expiredDoc!.status).toBe('expired');

      // Reactivate, stop cleanly, and confirm closed session rejects further calls
      await AvatarSession.updateOne(
        { providerSessionId: 'tavus_persisted_001' },
        { $set: { status: 'active', expiresAt: new Date(Date.now() + 3600_000) } }
      );
      const stopRes = await request(app)
        .post('/api/interview/avatar/stop')
        .set('Cookie', [userACookie])
        .send({ sessionId: 'tavus_persisted_001' });
      expect(stopRes.status).toBe(200);

      const postStopSpeak = await request(app)
        .post('/api/interview/avatar/speak')
        .set('Cookie', [userACookie])
        .send({ sessionId: 'tavus_persisted_001', text: 'After stop' });
      expect(postStopSpeak.status).toBe(404);
      expect(postStopSpeak.body.error.code).toBe('AVATAR_SESSION_CLOSED');
    });
  });

  describe('TASK 3 (SEC-04): Private Question Evaluation IDOR', () => {
    let privateQuestionId = '';
    let curatedQuestionId = '';

    beforeAll(async () => {
      const qRes = await request(app)
        .post('/api/questions')
        .set('Cookie', [userACookie])
        .send({
          text: 'User A confidential internal system architecture question?',
          type: 'technical',
          difficulty: 'hard',
          topic: 'Architecture',
        });
      expect(qRes.status).toBe(201);
      privateQuestionId = qRes.body.data.id;

      const listRes = await request(app).get('/api/questions');
      const curated = listRes.body.data.find((q: any) => !q.userId);
      curatedQuestionId = curated.id;
    });

    it('allows owner and curated public evaluation, but blocks cross-user evaluation with 403', async () => {
      // Owner can evaluate their own private question
      const ownerEval = await request(app)
        .post(`/api/questions/${privateQuestionId}/evaluate`)
        .set('Cookie', [userACookie])
        .send({ answer: 'We partitioned the database by tenant key with read replicas.' });
      expect(ownerEval.status).toBe(200);

      // Another user CAN evaluate a curated public question
      const publicEval = await request(app)
        .post(`/api/questions/${curatedQuestionId}/evaluate`)
        .set('Cookie', [userBCookie])
        .send({ answer: 'Closures capture lexical scope references across async callbacks.' });
      expect(publicEval.status).toBe(200);

      // Another user CANNOT evaluate User A's private question
      const crossEval = await request(app)
        .post(`/api/questions/${privateQuestionId}/evaluate`)
        .set('Cookie', [userBCookie])
        .send({ answer: 'Trying to probe User A private question text.' });
      expect(crossEval.status).toBe(403);
      expect(crossEval.body.error.code).toBe('FORBIDDEN');

      // Non-existent ObjectId returns 404
      const missingEval = await request(app)
        .post('/api/questions/507f1f77bcf86cd799439011/evaluate')
        .set('Cookie', [userBCookie])
        .send({ answer: 'Test answer for missing question.' });
      expect(missingEval.status).toBe(404);
    });
  });

  describe('TASK 4 (BUG-03): Interviewer-to-Candidate Scheduling', () => {
    it('resolves the registered candidate account and never assigns the interviewer as candidate', async () => {
      const schedRes = await request(app)
        .post('/api/interviews')
        .set('Cookie', [interviewerCookie])
        .send({
          title: 'Senior Full Stack Panel',
          role: 'Full Stack Developer',
          type: 'technical',
          difficulty: 'medium',
          durationMinutes: 45,
          candidateEmail: userAEmail,
        });

      expect(schedRes.status).toBe(201);
      expect(schedRes.body.data.candidateId).toBe(userAId);
      expect(schedRes.body.data.interviewerId).toBe(interviewerId);
      expect(schedRes.body.data.candidateEmail).toBe(userAEmail);
      expect(schedRes.body.data.candidateId).not.toBe(interviewerId);

      // Candidate can fetch the interview scheduled for them
      const candidateGet = await request(app)
        .get(`/api/interviews/${schedRes.body.data.id}`)
        .set('Cookie', [userACookie]);
      expect(candidateGet.status).toBe(200);

      // Unrelated user B still denied
      const crossGet = await request(app)
        .get(`/api/interviews/${schedRes.body.data.id}`)
        .set('Cookie', [userBCookie]);
      expect(crossGet.status).toBe(403);
    });

    it('rejects missing, unregistered, self-assigned, or non-candidate emails when interviewer schedules', async () => {
      const missingEmail = await request(app)
        .post('/api/interviews')
        .set('Cookie', [interviewerCookie])
        .send({ title: 'No Candidate', role: 'Backend Developer' });
      expect(missingEmail.status).toBe(400);
      expect(missingEmail.body.error.code).toBe('CANDIDATE_EMAIL_REQUIRED');

      const unknownEmail = await request(app)
        .post('/api/interviews')
        .set('Cookie', [interviewerCookie])
        .send({
          title: 'Unknown Candidate',
          role: 'Backend Developer',
          candidateEmail: 'nonexistent.candidate@example.com',
        });
      expect(unknownEmail.status).toBe(404);
      expect(unknownEmail.body.error.code).toBe('CANDIDATE_NOT_FOUND');

      const selfAssign = await request(app)
        .post('/api/interviews')
        .set('Cookie', [interviewerCookie])
        .send({
          title: 'Self Assign',
          role: 'Backend Developer',
          candidateEmail: interviewerEmail,
        });
      expect(selfAssign.status).toBe(400);
      expect(selfAssign.body.error.code).toBe('INVALID_CANDIDATE');

      const wrongRole = await request(app)
        .post('/api/interviews')
        .set('Cookie', [interviewerCookie])
        .send({
          title: 'Wrong Role',
          role: 'Backend Developer',
          candidateEmail: otherInterviewerEmail,
        });
      expect(wrongRole.status).toBe(400);
      expect(wrongRole.body.error.code).toBe('INVALID_CANDIDATE_ROLE');
      expect(otherInterviewerId).toBeDefined();
    });
  });

  describe('TASK 7 (BUG-04 & DB-01): Resume .doc Removal & Schema Index Hygiene', () => {
    it('rejects .doc resume uploads and normalizes storage keys to PDF/DOCX only', async () => {
      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [userACookie])
        .attach('resume', Buffer.from('legacy doc bytes'), {
          filename: 'legacy_resume.doc',
          contentType: 'application/msword',
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_FILE_TYPE');

      expect(ResumeStorageService.generateStorageKey(userAId, 'legacy.doc')).toMatch(/\.pdf$/);
      expect(ResumeStorageService.generateStorageKey(userAId, 'modern.docx')).toMatch(/\.docx$/);
      await expect(
        ResumeParserService.extractRawText(Buffer.from('test'), 'application/msword')
      ).rejects.toThrow(/Unsupported document format/);
    });

    it('has no duplicate sessionId index definition on AptitudeReservation', () => {
      const indexes = AptitudeReservation.schema.indexes();
      const sessionIdIndexes = indexes.filter(
        ([spec]) => Object.keys(spec).length === 1 && spec.sessionId === 1
      );
      expect(sessionIdIndexes).toHaveLength(1);
    });
  });

  describe('TASK 8: Structured JSON HTTP Request Logging & Redaction', () => {
    it('emits structured JSON logs and redacts cookies, Authorization headers, passwords, and tokens', async () => {
      const logs: string[] = [];
      const loggerApp = express();
      loggerApp.use(
        createRequestLogger({
          enabled: true,
          write: (line) => logs.push(line),
        })
      );
      loggerApp.get('/api/test-log', (_req, res) => res.status(200).json({ ok: true }));

      await request(loggerApp)
        .get('/api/test-log?token=secret_token_123&guestToken=gt_456&page=1')
        .set('Cookie', ['apticore_session=super_secret_cookie'])
        .set('Authorization', 'Bearer super_secret_jwt')
        .set('X-Api-Key', 'secret_api_key');

      expect(logs).toHaveLength(1);
      const parsed = JSON.parse(logs[0]);
      expect(parsed.type).toBe('http_request');
      expect(parsed.level).toBe('info');
      expect(parsed.method).toBe('GET');
      expect(parsed.statusCode).toBe(200);
      expect(typeof parsed.durationMs).toBe('number');
      expect(parsed.path).toContain('token=[REDACTED]');
      expect(parsed.path).toContain('guestToken=[REDACTED]');
      expect(parsed.path).toContain('page=1');
      expect(parsed.path).not.toContain('secret_token_123');
      expect(parsed.path).not.toContain('gt_456');
      expect(parsed.headers.cookie).toBe('[REDACTED]');
      expect(parsed.headers.authorization).toBe('[REDACTED]');
      expect(parsed.headers['x-api-key']).toBe('[REDACTED]');
      expect(logs[0]).not.toContain('super_secret_cookie');
      expect(logs[0]).not.toContain('super_secret_jwt');
      expect(logs[0]).not.toContain('secret_api_key');

      const redactedBody = redactSensitiveData({
        email: 'user@example.com',
        password: 'MySecretPassword!',
        nested: {
          token: 'tok_abc',
          safeField: 'hello',
        },
      }) as any;
      expect(redactedBody.email).toBe('user@example.com');
      expect(redactedBody.password).toBe('[REDACTED]');
      expect(redactedBody.nested.token).toBe('[REDACTED]');
      expect(redactedBody.nested.safeField).toBe('hello');
    });
  });
});
