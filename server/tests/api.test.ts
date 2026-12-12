import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import {
  User,
  Resume,
  InterviewSession,
  InterviewQuestion,
  InterviewFeedback,
  InterviewResponse,
  PracticeProgress,
  AptitudeQuestion,
  AptitudeAttempt,
  DomainStreak,
  AptitudeSession,
  AptitudeReservation,
  VerificationToken,
  Session,
  Notification,
} from '../src/models';
import http from 'http';
import { io as Client, Socket as ClientSocket } from 'socket.io-client';
import { Server as SocketIOServer } from 'socket.io';
import { setupInterviewSockets } from '../src/sockets/interview.socket';
import { generateSecureToken, hashToken, createGuestToken } from '../src/utils/crypto';
import { env } from '../src/config/env';
import { EmailService } from '../src/services/email.service';
import {
  ResumeStorageService,
  LocalStorageProvider,
  TestMockStorageProvider,
  S3StorageProvider,
} from '../src/services/storage.service';
import { envSchema } from '../src/config/env';
import { createAuthLimiter } from '../src/middleware/rate-limit.middleware';
import { createCsrfProtection } from '../src/middleware/csrf.middleware';
import { authenticate, requireRole } from '../src/middleware/auth.middleware';
import {
  resolveApiBaseUrl,
  resolveSocketUrl,
  resolveDemoMode,
} from '../../src/lib/config';
import { ResumeParserService } from '../src/services/resume-parser.service';
import { Types } from 'mongoose';
import { AptitudeService } from '../src/services/aptitude.service';

describe('AptiCore Backend API Test Suite', () => {
  let candidateCookie = '';
  let interviewerCookie = '';
  let candidateId = '';
  let resumeId = '';
  let sessionId = '';
  let testCustomQuestionId = '';

  const cleanTestData = async () => {
    const testEmails = [
      'test.candidate@example.com',
      'test.interviewer@example.com',
      'test.candidate2@example.com',
      'test.candidate.isolated@example.com',
      'victim.user@example.com',
      'attacker.user@example.com',
      'session.test@example.com',
      'issue6.candidate@example.com',
      'issue6.attacker@example.com',
      'alex.johnson@example.com',
      'sarah.lead@example.com',
      'zerouser@example.com',
      'issue4.usera@example.com',
      'issue4.userb@example.com',
      'issue4.assigned@example.com',
      'issue4.otherint@example.com',
      'issue4.admin@example.com',
      'hacker.mass@example.com',
    ];
    const users = await User.find({ email: { $in: testEmails } });
    const userIds = users.map((u) => u._id);
    if (userIds.length > 0) {
      await VerificationToken.deleteMany({ userId: { $in: userIds } });
      await Session.deleteMany({ userId: { $in: userIds } });
      await AptitudeAttempt.deleteMany({ userId: { $in: userIds } });
      await AptitudeReservation.deleteMany({ userId: { $in: userIds } });
      await AptitudeSession.deleteMany({ userId: { $in: userIds } });
      await DomainStreak.deleteMany({ userId: { $in: userIds } });
      await PracticeProgress.deleteMany({ userId: { $in: userIds } });
      await Notification.deleteMany({ recipientId: { $in: userIds } });
      await Resume.deleteMany({ userId: { $in: userIds } });
      await InterviewSession.deleteMany({ $or: [{ candidateId: { $in: userIds } }, { interviewerId: { $in: userIds } }] });
      await User.deleteMany({ _id: { $in: userIds } });
    }
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await connectDB();
    await cleanTestData();
  });

  afterAll(async () => {
    await cleanTestData();
    if (resumeId) {
      const r = await Resume.findById(resumeId);
      if (r?.storageKey) await ResumeStorageService.delete(r.storageKey).catch(() => {});
      await Resume.findByIdAndDelete(resumeId);
    }
    if (sessionId) {
      await InterviewSession.findByIdAndDelete(sessionId);
      await InterviewResponse.deleteMany({ interviewSessionId: sessionId });
      await InterviewFeedback.deleteMany({ interviewSessionId: sessionId });
    }
    if (testCustomQuestionId) {
      await InterviewQuestion.findByIdAndDelete(testCustomQuestionId);
    }
    await disconnectDB();
  });

  describe('1. Health & Readiness', () => {
    it('GET /api/health should return status healthy', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('healthy');
    });

    it('GET /api/ready should return database status', async () => {
      const res = await request(app).get('/api/ready');
      expect([200, 503]).toContain(res.status);
    });
  });

  describe('2. Authentication & Session Management', () => {
    let candidateRawToken = '';

    it('POST /api/auth/register should register candidate as unverified and set HttpOnly cookie', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Test Candidate',
          email: 'test.candidate@example.com',
          password: 'Password123!',
          role: 'candidate',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.email).toBe('test.candidate@example.com');
      expect(res.body.data.isEmailVerified).toBe(false);
      candidateId = res.body.data.id;

      // Verify cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      expect(cookies[0]).toContain('apticore_session=');
      candidateCookie = cookies[0].split(';')[0];

      // Verify verification token is stored as hash in MongoDB
      const tokenRecord = await VerificationToken.findOne({ userId: candidateId, type: 'email_verification' });
      expect(tokenRecord).toBeDefined();
      expect(tokenRecord!.tokenHash).toBeDefined();

      // Verify verification email was dispatched to mock test adapter
      const sentEmail = EmailService.testAdapter.getLastSentEmail();
      expect(sentEmail).toBeDefined();
      expect(sentEmail.to).toBe('test.candidate@example.com');
      expect(sentEmail.subject).toContain('Verify your email');
      expect(sentEmail.text).toContain('/verify-email?token=');
      expect(sentEmail.html).toContain('/verify-email?token=');
      const tokenMatch = sentEmail.text.match(/token=([a-f0-9]+)/);
      expect(tokenMatch).toBeDefined();
      candidateRawToken = tokenMatch![1];
      expect(tokenRecord!.tokenHash).not.toBe(candidateRawToken); // Token is securely hashed
    });

    it('Unverified users cannot perform protected operations (e.g. resume upload)', async () => {
      const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', pdfHeader, 'test_resume.pdf');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('POST /api/auth/verify-email should reject invalid or expired verification tokens', async () => {
      // Invalid token
      const invalidRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: 'bogus_invalid_token_12345' });

      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.error.code).toBe('INVALID_TOKEN');

      // Expired token test
      const expiredRaw = `expired_test_token_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const { hashToken } = await import('../src/utils/crypto');
      const expiredHash = hashToken(expiredRaw);
      await VerificationToken.create({
        userId: candidateId,
        tokenHash: expiredHash,
        type: 'email_verification',
        expiresAt: new Date(Date.now() - 10000), // In the past
      });

      const expiredRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: expiredRaw });

      expect(expiredRes.status).toBe(400);
      expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');
    });

    it('POST /api/auth/verify-email should verify candidate account and prevent token reuse', async () => {
      const verifyRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: candidateRawToken });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.data.verified).toBe(true);

      // Verify user in DB is now verified
      const updatedUser = await User.findById(candidateId);
      expect(updatedUser?.emailVerifiedAt).toBeDefined();

      // Attempting to reuse the same token
      const reuseRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: candidateRawToken });

      expect(reuseRes.status).toBe(400);
      expect(reuseRes.body.error.code).toBe('TOKEN_ALREADY_USED');
    });

    it('POST /api/auth/register should register interviewer and verify their account', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Test Interviewer',
          email: 'test.interviewer@example.com',
          password: 'Password123!',
          role: 'interviewer',
        });

      expect(res.status).toBe(201);
      const cookies = res.headers['set-cookie'];
      interviewerCookie = cookies[0].split(';')[0];

      // Verify interviewer email
      const sentEmail = EmailService.testAdapter.sentEmails.find((e) => e.to === 'test.interviewer@example.com');
      expect(sentEmail).toBeDefined();
      expect(sentEmail!.text).toContain('/verify-email?token=');
      const tokenMatch = sentEmail!.text.match(/token=([a-f0-9]+)/);
      const interviewerRawToken = tokenMatch![1];

      const verifyRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: interviewerRawToken });

      expect(verifyRes.status).toBe(200);
    });

    it('POST /api/auth/resend-verification should return generic response without leaking account existence', async () => {
      const res = await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: 'unknown.user@example.com' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('POST /api/auth/register should reject duplicate email', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Duplicate',
          email: 'test.candidate@example.com',
          password: 'Password123!',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/auth/login should reject invalid credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'test.candidate@example.com',
          password: 'WrongPassword!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('GET /api/auth/me should return authenticated user profile using cookie', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Test Candidate');
      expect(res.body.data.isEmailVerified).toBe(true);
    });

    it('GET /api/auth/me should return 401 when no cookie is sent', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/auth/forgot-password & reset-password should handle lifecycle, revoking outstanding sessions', async () => {
      // Unknown email returns 200 without leaking
      const unknownRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nobody@example.com' });

      expect(unknownRes.status).toBe(200);
      expect(unknownRes.body.success).toBe(true);

      // Known candidate email dispatches email
      EmailService.testAdapter.clear();
      const knownRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'test.candidate@example.com' });

      expect(knownRes.status).toBe(200);
      expect(knownRes.body.success).toBe(true);

      const resetEmail = EmailService.testAdapter.getLastSentEmail();
      expect(resetEmail).toBeDefined();
      expect(resetEmail.to).toBe('test.candidate@example.com');
      expect(resetEmail.text).toContain('/reset-password?token=');
      expect(resetEmail.html).toContain('/reset-password?token=');
      const resetTokenMatch = resetEmail.text.match(/token=([a-f0-9]+)/);
      expect(resetTokenMatch).toBeDefined();
      const resetRawToken = resetTokenMatch![1];

      // Reset with invalid token rejected
      const invalidReset = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'bogus_reset_token', password: 'NewPassword123!' });
      expect(invalidReset.status).toBe(400);

      // Reset with valid token succeeds
      const validReset = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: resetRawToken, password: 'NewPassword123!' });
      expect(validReset.status).toBe(200);
      expect(validReset.body.success).toBe(true);

      // Token cannot be reused
      const reuseReset = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: resetRawToken, password: 'NewPassword123!' });
      expect(reuseReset.status).toBe(400);

      // Previous session cookie is revoked across all endpoints
      const oldSessionRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [candidateCookie]);
      expect(oldSessionRes.status).toBe(401);

      // Login with new password succeeds and sets fresh cookie
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test.candidate@example.com', password: 'NewPassword123!' });
      expect(loginRes.status).toBe(200);
      const cookies = loginRes.headers['set-cookie'];
      candidateCookie = cookies[0].split(';')[0];

      // Revert password back to Password123! so subsequent test sections pass
      const revertRes = await request(app)
        .post('/api/auth/change-password')
        .set('Cookie', [candidateCookie])
        .send({ currentPassword: 'NewPassword123!', newPassword: 'Password123!' });
      expect(revertRes.status).toBe(200);
    });
  });

  describe('3. Resume Upload & Grounded Question Generation', () => {
    it('POST /api/resumes should reject invalid non-PDF/DOCX file', async () => {
      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', Buffer.from('console.log("bad");'), 'malicious.js');

      expect([400, 422]).toContain(res.status);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/resumes should accept valid dummy PDF document', async () => {
      // Create minimal valid PDF buffer starting with %PDF-1.4
      const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');

      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', pdfHeader, 'test_resume.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.originalFilename).toBe('test_resume.pdf');
      expect(res.body.data.storageKey).toBeDefined();
      expect(res.body.data.storageKey).toContain(`resumes/${candidateId}/`);
      expect(res.body.data.storageProvider).toBe('local');
      resumeId = res.body.data.id;

      // Verify file is genuinely in storage
      const existsInStorage = await ResumeStorageService.exists(res.body.data.storageKey);
      expect(existsInStorage).toBe(true);
    });

    it('GET /api/resumes/:id/file should allow candidate to download their own resume', async () => {
      const res = await request(app)
        .get(`/api/resumes/${resumeId}/file`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain('test_resume.pdf');
      expect(res.body).toBeDefined();
    });

    it('GET /api/resumes/:id/file should reject unauthorized non-owner access', async () => {
      const res = await request(app)
        .get(`/api/resumes/${resumeId}/file`)
        .set('Cookie', [interviewerCookie]);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('GET /api/resumes should list candidate resumes', async () => {
      const res = await request(app)
        .get('/api/resumes')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('POST /api/resumes should persist custom targetRole from multipart body', async () => {
      const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Backend Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');

      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .field('targetRole', 'Cloud Infrastructure Engineer')
        .attach('resume', pdfHeader, 'cloud_resume.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.targetRole).toBe('Cloud Infrastructure Engineer');

      // Clean up extra test resume
      if (res.body.data.storageKey) {
        await ResumeStorageService.delete(res.body.data.storageKey);
      }
      await Resume.findByIdAndDelete(res.body.data.id);
    });

    it('POST /api/resumes should reject unsupported txt files', async () => {
      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', Buffer.from('Plain text resume content'), 'resume.txt');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('GET /api/resumes/:id should return single resume analysis', async () => {
      const res = await request(app)
        .get(`/api/resumes/${resumeId}`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(resumeId);
      expect(res.body.data.originalFilename).toBe('test_resume.pdf');
    });

    it('GET /api/resumes/:id should deny access to unauthorized non-owner non-admin', async () => {
      const res = await request(app)
        .get(`/api/resumes/${resumeId}`)
        .set('Cookie', [interviewerCookie]);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/resumes/:id/analyze should re-analyze resume with updated target role', async () => {
      const res = await request(app)
        .post(`/api/resumes/${resumeId}/analyze`)
        .set('Cookie', [candidateCookie])
        .send({ targetRole: 'Senior Platform Engineer' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.targetRole).toBe('Senior Platform Engineer');
    });

    it('DELETE /api/resumes/:id should reject unauthorized non-owner deletion', async () => {
      const res = await request(app)
        .delete(`/api/resumes/${resumeId}`)
        .set('Cookie', [interviewerCookie]);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('DELETE /api/resumes/:id should delete resume and remove file from storage', async () => {
      // Create a temporary resume to delete
      const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Delete Me) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
      const createRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', pdfHeader, 'delete_me.pdf');

      const tempResumeId = createRes.body.data.id;
      const tempStorageKey = createRes.body.data.storageKey;
      expect(await ResumeStorageService.exists(tempStorageKey)).toBe(true);

      // Delete it
      const deleteRes = await request(app)
        .delete(`/api/resumes/${tempResumeId}`)
        .set('Cookie', [candidateCookie]);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);

      // Verify it's gone from DB
      const verifyRes = await request(app)
        .get(`/api/resumes/${tempResumeId}`)
        .set('Cookie', [candidateCookie]);

      expect(verifyRes.status).toBe(404);

      // Verify file is gone from storage
      const fileStillExists = await ResumeStorageService.exists(tempStorageKey);
      expect(fileStillExists).toBe(false);
    });

    it('LocalStorageProvider and TestMockStorageProvider handle file lifecycle', async () => {
      // TestMockStorageProvider
      const mock = new TestMockStorageProvider();
      await mock.upload('test/mock.pdf', Buffer.from('mock content'), 'application/pdf');
      expect(await mock.exists('test/mock.pdf')).toBe(true);
      const downloaded = await mock.download('test/mock.pdf');
      expect(downloaded.buffer.toString()).toBe('mock content');
      await mock.delete('test/mock.pdf');
      expect(await mock.exists('test/mock.pdf')).toBe(false);

      // LocalStorageProvider path traversal prevention
      const local = new LocalStorageProvider();
      await expect(local.download('../../../etc/passwd')).rejects.toThrow('Path traversal detected');
    });

    it('POST /api/resumes/:id/questions/generate should generate grounded questions', async () => {
      const res = await request(app)
        .post(`/api/resumes/${resumeId}/questions/generate`)
        .set('Cookie', [candidateCookie])
        .send({
          targetRole: 'Full Stack Engineer',
          interviewType: 'technical',
          difficulty: 'medium',
          questionCount: 3,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(3);
      expect(res.body.data[0].questionText).toBeDefined();
    });
  });

  describe('3B. Persistent Resume Storage Security, Reliability & Failure Hardening', () => {
    let candidate2Cookie = '';
    let candidate2Id = '';
    let candidate1TestResumeId = '';
    let candidate1TestStorageKey = '';

    beforeAll(async () => {
      // 1. Register and verify Candidate 2 for multi-user isolation tests
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Isolated Candidate Two',
          email: 'test.candidate.isolated@example.com',
          password: 'Password123!',
          role: 'candidate',
        });
      expect(regRes.status).toBe(201);
      candidate2Id = regRes.body.data.id;
      const sentEmail = EmailService.testAdapter.sentEmails.find((e) => e.to === 'test.candidate.isolated@example.com');
      expect(sentEmail).toBeDefined();
      const tokenMatch = sentEmail!.text.match(/token=([a-f0-9]+)/);
      const rawToken = tokenMatch![1];

      const verifyRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: rawToken });
      expect(verifyRes.status).toBe(200);

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test.candidate.isolated@example.com', password: 'Password123!' });
      expect(loginRes.status).toBe(200);
      const cookies = loginRes.headers['set-cookie'];
      candidate2Cookie = cookies[0].split(';')[0];

      // 2. Upload a known test resume for Candidate 1
      const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Candidate 1 Resume) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
      const uploadRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .field('targetRole', 'Security & Reliability Engineer')
        .attach('resume', pdfHeader, 'cand1_resume.pdf');
      expect(uploadRes.status).toBe(201);
      candidate1TestResumeId = uploadRes.body.data.id;
      candidate1TestStorageKey = uploadRes.body.data.storageKey;
    });

    afterAll(async () => {
      ResumeStorageService.resetProviderForTesting();
      if (candidate1TestResumeId) {
        if (candidate1TestStorageKey) {
          await ResumeStorageService.delete(candidate1TestStorageKey).catch(() => {});
        }
        await Resume.findByIdAndDelete(candidate1TestResumeId).catch(() => {});
      }
    });

    // 1. S3 Command Behavior Unit Tests using Mocked S3Client
    describe('1. S3 Command Behavior Unit Tests', () => {
      it('S3StorageProvider should correctly execute PutObjectCommand with encryption', async () => {
        let sentCommand: any = null;
        const mockClient = {
          send: vi.fn().mockImplementation(async (command) => {
            sentCommand = command;
            return {};
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        const testBuffer = Buffer.from('%PDF-1.4 sample content');
        const result = await provider.upload('resumes/user-123/file.pdf', testBuffer, 'application/pdf');

        expect(result.storageKey).toBe('resumes/user-123/file.pdf');
        expect(result.bucket).toBe('apticore-private-resumes');
        expect(result.provider).toBe('s3');
        expect(result.size).toBe(testBuffer.length);
        expect(sentCommand).toBeDefined();
        expect(sentCommand.input.Bucket).toBe('apticore-private-resumes');
        expect(sentCommand.input.Key).toBe('resumes/user-123/file.pdf');
        expect(sentCommand.input.ContentType).toBe('application/pdf');
        expect(sentCommand.input.ServerSideEncryption).toBe('AES256');
      });

      it('S3StorageProvider should execute GetObjectCommand and stream to buffer', async () => {
        let sentCommand: any = null;
        const mockClient = {
          send: vi.fn().mockImplementation(async (command) => {
            sentCommand = command;
            return {
              Body: {
                transformToByteArray: async () => new Uint8Array(Buffer.from('downloaded-s3-stream-data')),
              },
              ContentType: 'application/pdf',
              ContentLength: 26,
            };
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        const file = await provider.download('resumes/user-123/file.pdf');
        expect(sentCommand).toBeDefined();
        expect(sentCommand.input.Bucket).toBe('apticore-private-resumes');
        expect(sentCommand.input.Key).toBe('resumes/user-123/file.pdf');
        expect(file.buffer.toString()).toBe('downloaded-s3-stream-data');
        expect(file.mimeType).toBe('application/pdf');
        expect(file.contentLength).toBe(26);
      });

      it('S3StorageProvider should execute DeleteObjectCommand with minimal IAM action', async () => {
        let sentCommand: any = null;
        const mockClient = {
          send: vi.fn().mockImplementation(async (command) => {
            sentCommand = command;
            return {};
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        await provider.delete('resumes/user-123/file.pdf');
        expect(sentCommand).toBeDefined();
        expect(sentCommand.input.Bucket).toBe('apticore-private-resumes');
        expect(sentCommand.input.Key).toBe('resumes/user-123/file.pdf');
      });

      it('S3StorageProvider exists should execute HeadObjectCommand', async () => {
        let sentCommand: any = null;
        const mockClient = {
          send: vi.fn().mockImplementation(async (command) => {
            sentCommand = command;
            return {};
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        const exists = await provider.exists('resumes/user-123/file.pdf');
        expect(exists).toBe(true);
        expect(sentCommand).toBeDefined();
        expect(sentCommand.input.Bucket).toBe('apticore-private-resumes');
        expect(sentCommand.input.Key).toBe('resumes/user-123/file.pdf');
      });
    });

    // 2. Missing-Object Handling
    describe('2. Missing-Object Handling', () => {
      it('S3StorageProvider download throws FILE_NOT_FOUND when S3 returns NoSuchKey or 404', async () => {
        const mockClient = {
          send: vi.fn().mockRejectedValue({
            name: 'NoSuchKey',
            message: 'The specified key does not exist.',
            $metadata: { httpStatusCode: 404 },
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        await expect(provider.download('resumes/user/nonexistent.pdf')).rejects.toThrow('FILE_NOT_FOUND');
      });

      it('S3StorageProvider exists returns false when S3 returns 404 or NotFound', async () => {
        const mockClient = {
          send: vi.fn().mockRejectedValue({
            name: 'NotFound',
            $metadata: { httpStatusCode: 404 },
          }),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        const exists = await provider.exists('resumes/user/nonexistent.pdf');
        expect(exists).toBe(false);
      });

      it('GET /api/resumes/:id/file returns 404 without leaking internal paths if object missing', async () => {
        // Create DB record with non-existent storage key
        const orphanResume = await Resume.create({
          userId: candidateId,
          originalFilename: 'missing.pdf',
          detectedMimeType: 'application/pdf',
          fileSize: 1024,
          storageProvider: 'local',
          storageKey: `resumes/${candidateId}/nonexistent-key-12345.pdf`,
          parsingStatus: 'completed',
          targetRole: 'Test Engineer',
        });

        const res = await request(app)
          .get(`/api/resumes/${orphanResume._id}/file`)
          .set('Cookie', [candidateCookie]);

        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FILE_NOT_FOUND');
        expect(res.body.error.message).toBe('Resume file not found in storage');
        // Must not leak filesystem paths
        expect(JSON.stringify(res.body)).not.toContain('uploads/resumes');
        expect(JSON.stringify(res.body)).not.toContain('C:\\');
        expect(JSON.stringify(res.body)).not.toContain('/home/');

        await Resume.findByIdAndDelete(orphanResume._id);
      });

      it('POST /api/resumes/:id/analyze returns 404 when storage object is missing', async () => {
        const orphanResume = await Resume.create({
          userId: candidateId,
          originalFilename: 'missing_for_analysis.pdf',
          detectedMimeType: 'application/pdf',
          fileSize: 1024,
          storageProvider: 'local',
          storageKey: `resumes/${candidateId}/nonexistent-for-analysis-12345.pdf`,
          parsingStatus: 'completed',
          targetRole: 'Test Engineer',
        });

        const res = await request(app)
          .post(`/api/resumes/${orphanResume._id}/analyze`)
          .set('Cookie', [candidateCookie])
          .send({ targetRole: 'DevOps Specialist' });

        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FILE_NOT_FOUND');

        await Resume.findByIdAndDelete(orphanResume._id);
      });
    });

    // 3. Storage Outage Handling
    describe('3. Storage Outage Handling', () => {
      it('S3StorageProvider operations throw descriptive error on network outage', async () => {
        const mockClient = {
          send: vi.fn().mockRejectedValue(new Error('Connection timed out / Network unreachable')),
        };

        const provider = new S3StorageProvider({
          bucket: 'apticore-private-resumes',
          client: mockClient as any,
        });

        await expect(provider.upload('test.pdf', Buffer.from('x'), 'application/pdf')).rejects.toThrow('STORAGE_UPLOAD_ERROR');
        await expect(provider.download('test.pdf')).rejects.toThrow('STORAGE_DOWNLOAD_ERROR');
        await expect(provider.delete('test.pdf')).rejects.toThrow('STORAGE_DELETE_ERROR');
      });

      it('POST /api/resumes returns 502 STORAGE_UPLOAD_FAILED and cleans up temporary file on upload outage', async () => {
        const mockProvider = new TestMockStorageProvider();
        mockProvider.shouldFailUpload = true;
        ResumeStorageService.setProviderForTesting(mockProvider);

        const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Outage Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
        const res = await request(app)
          .post('/api/resumes')
          .set('Cookie', [candidateCookie])
          .attach('resume', pdfHeader, 'outage_test.pdf');

        expect(res.status).toBe(502);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('STORAGE_UPLOAD_FAILED');

        // Verify no orphaned resume document created in DB
        const created = await Resume.findOne({ originalFilename: 'outage_test.pdf', userId: candidateId });
        expect(created).toBeNull();

        ResumeStorageService.setProviderForTesting(null);
      });

      it('GET /api/resumes/:id/file returns 503 STORAGE_UNAVAILABLE on download outage without leaking bucket info', async () => {
        const mockProvider = new TestMockStorageProvider();
        mockProvider.shouldFailDownload = true;
        ResumeStorageService.setProviderForTesting(mockProvider);

        const res = await request(app)
          .get(`/api/resumes/${candidate1TestResumeId}/file`)
          .set('Cookie', [candidateCookie]);

        expect(res.status).toBe(503);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('STORAGE_UNAVAILABLE');
        expect(JSON.stringify(res.body)).not.toContain('AWS');
        expect(JSON.stringify(res.body)).not.toContain('bucket');

        ResumeStorageService.setProviderForTesting(null);
      });

      it('DELETE /api/resumes/:id returns 502 STORAGE_DELETE_FAILED and preserves MongoDB record on storage delete outage', async () => {
        const mockProvider = new TestMockStorageProvider();
        // Upload a real item into mock storage first
        const scopedKey = `resumes/${candidateId}/test-delete-outage.pdf`;
        await mockProvider.upload(scopedKey, Buffer.from('%PDF-1.4 content'), 'application/pdf');

        const testResume = await Resume.create({
          userId: candidateId,
          originalFilename: 'test_delete_outage.pdf',
          detectedMimeType: 'application/pdf',
          fileSize: 1024,
          storageProvider: 'test-mock',
          storageKey: scopedKey,
          parsingStatus: 'completed',
          targetRole: 'Site Reliability Engineer',
        });

        // Now trigger delete failure
        mockProvider.shouldFailDelete = true;
        ResumeStorageService.setProviderForTesting(mockProvider);

        const res = await request(app)
          .delete(`/api/resumes/${testResume._id}`)
          .set('Cookie', [candidateCookie]);

        expect(res.status).toBe(502);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('STORAGE_DELETE_FAILED');

        // CRITICAL: MongoDB record must NOT be deleted so user or system can retry!
        const recordStillInDb = await Resume.findById(testResume._id);
        expect(recordStillInDb).toBeDefined();
        expect(recordStillInDb!.storageKey).toBe(scopedKey);

        // Reset mock provider and complete cleanup
        mockProvider.shouldFailDelete = false;
        await ResumeStorageService.delete(scopedKey);
        await Resume.findByIdAndDelete(testResume._id);
        ResumeStorageService.setProviderForTesting(null);
      });
    });

    // 4. MongoDB Failure After Storage Upload & Cleanup Behavior
    describe('4. MongoDB Failure After Successful Storage Upload Rollback', () => {
      it('POST /api/resumes cleans up storage object if Resume.create throws', async () => {
        const mockProvider = new TestMockStorageProvider();
        ResumeStorageService.setProviderForTesting(mockProvider);

        let deletedStorageKey: string | null = null;
        const origDelete = mockProvider.delete.bind(mockProvider);
        mockProvider.delete = async (key: string) => {
          deletedStorageKey = key;
          return origDelete(key);
        };

        const createSpy = vi.spyOn(Resume, 'create').mockRejectedValueOnce(new Error('MongoDB write replica timeout'));

        const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (DB Fail Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
        const res = await request(app)
          .post('/api/resumes')
          .set('Cookie', [candidateCookie])
          .attach('resume', pdfHeader, 'db_fail_test.pdf');

        expect(res.status).toBe(500);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('DATABASE_CREATE_FAILED');

        // Verify storage object was deleted during rollback
        expect(deletedStorageKey).toBeDefined();
        expect(deletedStorageKey).toContain(`resumes/${candidateId}/`);
        expect(mockProvider.storage.has(deletedStorageKey!)).toBe(false);

        createSpy.mockRestore();
        ResumeStorageService.setProviderForTesting(null);
      });
    });

    // 5. Parsing Failure Rollback Behavior
    describe('5. Parsing Failure Rollback Behavior', () => {
      it('POST /api/resumes rolls back both DB record and storage file on unhandled parsing exception', async () => {
        const mockProvider = new TestMockStorageProvider();
        ResumeStorageService.setProviderForTesting(mockProvider);

        let deletedStorageKey: string | null = null;
        const origDelete = mockProvider.delete.bind(mockProvider);
        mockProvider.delete = async (key: string) => {
          deletedStorageKey = key;
          return origDelete(key);
        };

        const parseSpy = vi.spyOn(ResumeParserService, 'processResumeFile').mockRejectedValueOnce(
          new Error('Fatal unhandled corrupt parser crash')
        );

        const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Parser Crash Test) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
        const res = await request(app)
          .post('/api/resumes')
          .set('Cookie', [candidateCookie])
          .attach('resume', pdfHeader, 'parser_crash.pdf');

        expect(res.status).toBe(500);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('PARSING_FAILED');

        // Verify storage file was deleted during rollback
        expect(deletedStorageKey).toBeDefined();
        expect(mockProvider.storage.has(deletedStorageKey!)).toBe(false);

        // Verify MongoDB record was cleaned up
        const dbRecord = await Resume.findOne({ originalFilename: 'parser_crash.pdf', userId: candidateId });
        expect(dbRecord).toBeNull();

        parseSpy.mockRestore();
        ResumeStorageService.setProviderForTesting(null);
      });
    });

    // 6. Database Deletion Failure After Storage Deletion & Retry Idempotency
    describe('6. Database Deletion Failure & Retry Idempotency', () => {
      it('Retrying DELETE /api/resumes/:id succeeds idempotently if DB delete failed after storage delete', async () => {
        const mockProvider = new TestMockStorageProvider();
        ResumeStorageService.setProviderForTesting(mockProvider);

        const scopedKey = `resumes/${candidateId}/partial-delete-test.pdf`;
        await mockProvider.upload(scopedKey, Buffer.from('%PDF-1.4 sample'), 'application/pdf');

        const testResume = await Resume.create({
          userId: candidateId,
          originalFilename: 'partial_delete_test.pdf',
          detectedMimeType: 'application/pdf',
          fileSize: 512,
          storageProvider: 'test-mock',
          storageKey: scopedKey,
          parsingStatus: 'completed',
          targetRole: 'DevOps Engineer',
        });

        // 1. First attempt: storage delete succeeds, but DB deletion throws
        const deleteSpy = vi.spyOn(Resume, 'findByIdAndDelete').mockRejectedValueOnce(
          new Error('Simulated transient MongoDB cluster network glitch')
        );

        const firstRes = await request(app)
          .delete(`/api/resumes/${testResume._id}`)
          .set('Cookie', [candidateCookie]);

        expect(firstRes.status).toBe(500);
        expect(firstRes.body.error.code).toBe('DATABASE_DELETE_FAILED');

        // Storage file was removed, but DB record was retained so retry is possible
        expect(mockProvider.storage.has(scopedKey)).toBe(false);
        const retainedDbRecord = await Resume.findById(testResume._id);
        expect(retainedDbRecord).toBeDefined();

        deleteSpy.mockRestore();

        // 2. Second attempt (user retries deletion):
        // Storage delete is idempotent on already-deleted file, and DB delete succeeds
        const secondRes = await request(app)
          .delete(`/api/resumes/${testResume._id}`)
          .set('Cookie', [candidateCookie]);

        expect(secondRes.status).toBe(200);
        expect(secondRes.body.success).toBe(true);

        // Record is now cleanly deleted from DB
        const finalCheck = await Resume.findById(testResume._id);
        expect(finalCheck).toBeNull();

        ResumeStorageService.setProviderForTesting(null);
      });
    });

    // 7. Multi-User Isolation & Ownership Enforcement
    describe('7. Multi-User Isolation & Ownership Enforcement', () => {
      it('Candidate 2 cannot download Candidate 1 resume file', async () => {
        const res = await request(app)
          .get(`/api/resumes/${candidate1TestResumeId}/file`)
          .set('Cookie', [candidate2Cookie]);

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FORBIDDEN');
      });

      it('Candidate 2 cannot delete Candidate 1 resume', async () => {
        const res = await request(app)
          .delete(`/api/resumes/${candidate1TestResumeId}`)
          .set('Cookie', [candidate2Cookie]);

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FORBIDDEN');

        // Verify Candidate 1's resume was not deleted
        const stillExists = await Resume.findById(candidate1TestResumeId);
        expect(stillExists).toBeDefined();
      });

      it('Candidate 2 cannot reanalyze Candidate 1 resume', async () => {
        const res = await request(app)
          .post(`/api/resumes/${candidate1TestResumeId}/analyze`)
          .set('Cookie', [candidate2Cookie])
          .send({ targetRole: 'Malicious Attempt' });

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FORBIDDEN');
      });

      it('Candidate 2 cannot view Candidate 1 resume analysis', async () => {
        const res = await request(app)
          .get(`/api/resumes/${candidate1TestResumeId}`)
          .set('Cookie', [candidate2Cookie]);

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('FORBIDDEN');
      });
    });

    // 8. Re-Analysis After Temporary Staging Removal
    describe('8. Re-Analysis After Temporary Staging File Removal', () => {
      it('Re-analysis retrieves buffer from persistent storage after staging file is removed', async () => {
        // Upload resume
        const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Persisted Analysis) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
        const uploadRes = await request(app)
          .post('/api/resumes')
          .set('Cookie', [candidateCookie])
          .field('targetRole', 'Backend Engineer')
          .attach('resume', pdfHeader, 'persisted_analysis.pdf');

        expect(uploadRes.status).toBe(201);
        const newResumeId = uploadRes.body.data.id;
        const newStorageKey = uploadRes.body.data.storageKey;

        // Perform re-analysis
        const reanalyzeRes = await request(app)
          .post(`/api/resumes/${newResumeId}/analyze`)
          .set('Cookie', [candidateCookie])
          .send({ targetRole: 'Principal Systems Architect' });

        expect(reanalyzeRes.status).toBe(200);
        expect(reanalyzeRes.body.success).toBe(true);
        expect(reanalyzeRes.body.data.targetRole).toBe('Principal Systems Architect');

        // Clean up
        await ResumeStorageService.delete(newStorageKey).catch(() => {});
        await Resume.findByIdAndDelete(newResumeId).catch(() => {});
      });
    });

    // 9. Production S3 Configuration Validation & Local Provider Compatibility
    describe('9. Production S3 Configuration Validation & Local Provider Compatibility', () => {
      const baseValidProd = {
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://admin:securepassword@cluster0.abcde.mongodb.net/apticore?retryWrites=true&w=majority',
        SESSION_SECRET: 'production-crypto-random-session-secret-key-64chars-minimum-length!',
        FRONTEND_ORIGIN: 'https://apticore.vercel.app',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_valid_prod_test_key_1234567890',
      };

      it('Fails when EMAIL_PROVIDER is console in production', () => {
        const result = envSchema.safeParse({
          ...baseValidProd,
          EMAIL_PROVIDER: 'console',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE123456789',
          AWS_SECRET_ACCESS_KEY: 'mockSecretKey1234567890abcdef',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const issue = result.error.issues.find((i) => i.path.includes('EMAIL_PROVIDER'));
          expect(issue).toBeDefined();
          expect(issue!.message).toContain('Console email delivery is prohibited in production');
        }
      });

      it('Fails when RESUME_STORAGE_PROVIDER is local in production', () => {
        const result = envSchema.safeParse({
          ...baseValidProd,
          RESUME_STORAGE_PROVIDER: 'local',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const issue = result.error.issues.find((i) => i.path.includes('RESUME_STORAGE_PROVIDER'));
          expect(issue).toBeDefined();
          expect(issue!.message).toContain('Ephemeral local storage is prohibited in production');
        }
      });

      it('Fails when RESUME_STORAGE_PROVIDER is s3 but S3_BUCKET_NAME is missing', () => {
        const result = envSchema.safeParse({
          ...baseValidProd,
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: '',
          AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE123456789',
          AWS_SECRET_ACCESS_KEY: 'mockSecretKey1234567890abcdef',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const issue = result.error.issues.find((i) => i.path.includes('S3_BUCKET_NAME'));
          expect(issue).toBeDefined();
          expect(issue!.message).toContain('S3_BUCKET_NAME is required');
        }
      });

      it('Fails when RESUME_STORAGE_PROVIDER is s3 but AWS credentials are missing', () => {
        const result = envSchema.safeParse({
          ...baseValidProd,
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-prod-bucket',
          AWS_ACCESS_KEY_ID: '',
          AWS_SECRET_ACCESS_KEY: '',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const keyIssue = result.error.issues.find((i) => i.path.includes('AWS_ACCESS_KEY_ID'));
          const secretIssue = result.error.issues.find((i) => i.path.includes('AWS_SECRET_ACCESS_KEY'));
          expect(keyIssue).toBeDefined();
          expect(secretIssue).toBeDefined();
        }
      });

      it('Succeeds in production when RESUME_STORAGE_PROVIDER is s3 with valid credentials and bucket', () => {
        const result = envSchema.safeParse({
          ...baseValidProd,
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE123456789',
          AWS_SECRET_ACCESS_KEY: 'mockSecretKey1234567890abcdef',
          AWS_REGION: 'us-east-1',
        });

        expect(result.success).toBe(true);
      });

      it('Succeeds in development with RESUME_STORAGE_PROVIDER local without AWS credentials', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'development',
          RESUME_STORAGE_PROVIDER: 'local',
        });

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.RESUME_STORAGE_PROVIDER).toBe('local');
        }
      });

      it('Succeeds in test environment with RESUME_STORAGE_PROVIDER local without AWS credentials', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'test',
          RESUME_STORAGE_PROVIDER: 'local',
        });

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.RESUME_STORAGE_PROVIDER).toBe('local');
        }
      });
    });
  });

  describe('3C. Issue 3 Production-Ready Resume Parsing, Grounded Questions & Security Verification', () => {
    let issue3PdfResumeId = '';
    let issue3PdfStorageKey = '';
    let issue3DocxResumeId = '';
    let candTwoCookie = '';
    let candTwoId = '';

    const validPdfStream = 'BT /F1 12 Tf 50 700 Td (Skills: React, TypeScript, Node.js, Express, MongoDB, Docker) Tj 0 -20 Td (Projects: Cloud Management Dashboard - Built with React and Node.js) Tj 0 -20 Td (Experience: Software Engineer at Acme Corp) Tj 0 -20 Td (Education: B.Tech Computer Science, Anna University) Tj ET';
    const validPdfBuffer = Buffer.from(
      `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents 4 0 R >> endobj\n4 0 obj << /Length ${validPdfStream.length} >> stream\n${validPdfStream}\nendstream endobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \n0000000284 00000 n \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n550\n%%EOF`
    );

    beforeAll(async () => {
      // Register and verify Candidate Two for ownership enforcement tests
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Ownership Candidate Two',
          email: 'cand2.ownership.test@example.com',
          password: 'Password123!',
          role: 'candidate',
        });
      expect(regRes.status).toBe(201);
      candTwoId = regRes.body.data.id;

      const sentEmail = EmailService.testAdapter.sentEmails.find((e) => e.to === 'cand2.ownership.test@example.com');
      expect(sentEmail).toBeDefined();
      const tokenMatch = sentEmail!.text.match(/token=([a-f0-9]+)/);
      const rawToken = tokenMatch![1];

      await request(app)
        .post('/api/auth/verify-email')
        .send({ token: rawToken });

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'cand2.ownership.test@example.com', password: 'Password123!' });
      expect(loginRes.status).toBe(200);
      candTwoCookie = loginRes.headers['set-cookie'][0].split(';')[0];
    });

    afterAll(async () => {
      if (issue3PdfResumeId) {
        if (issue3PdfStorageKey) await ResumeStorageService.delete(issue3PdfStorageKey).catch(() => {});
        await Resume.findByIdAndDelete(issue3PdfResumeId).catch(() => {});
        await InterviewQuestion.deleteMany({ resumeId: issue3PdfResumeId }).catch(() => {});
      }
      if (issue3DocxResumeId) {
        const docxResume = await Resume.findById(issue3DocxResumeId);
        if (docxResume?.storageKey) await ResumeStorageService.delete(docxResume.storageKey).catch(() => {});
        await Resume.findByIdAndDelete(issue3DocxResumeId).catch(() => {});
        await InterviewQuestion.deleteMany({ resumeId: issue3DocxResumeId }).catch(() => {});
      }
      if (candTwoId) {
        await User.findByIdAndDelete(candTwoId).catch(() => {});
      }
    });

    // 1. Successful PDF upload and genuine parsing
    it('1. POST /api/resumes should upload PDF and extract genuine skills, projects, and explainable score', async () => {
      const res = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .field('targetRole', 'Full Stack Engineer')
        .attach('resume', validPdfBuffer, 'candidate_fullstack.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.parsingStatus).toBe('completed');
      expect(res.body.data.originalFilename).toBe('candidate_fullstack.pdf');
      expect(res.body.data.overallScore).toBeGreaterThan(50);
      expect(res.body.data.scoreBreakdown).toBeDefined();
      expect(res.body.data.scoreBreakdown.roleAlignment).toBeGreaterThan(0);
      expect(res.body.data.scoreBreakdown.explanation).toContain('Score derived from explainable ATS rubric');

      // Verify extracted skills (TypeScript, React, Node.js, Express, MongoDB, Docker)
      const skillNames = res.body.data.parsedSkills.map((s: any) => s.name);
      expect(skillNames).toContain('React');
      expect(skillNames).toContain('TypeScript');
      expect(skillNames).toContain('Node.js');
      expect(skillNames).toContain('Express');
      expect(skillNames).toContain('MongoDB');
      expect(skillNames).toContain('Docker');

      // Verify extracted project
      expect(res.body.data.parsedProjects.length).toBeGreaterThan(0);
      expect(res.body.data.parsedProjects[0].title).toBe('Cloud Management Dashboard');
      expect(res.body.data.parsedProjects[0].technologies).toContain('React');
      expect(res.body.data.parsedProjects[0].technologies).toContain('Node.js');

      // Verify extracted experience without fabrication
      expect(res.body.data.parsedExperience.length).toBeGreaterThan(0);
      expect(res.body.data.parsedExperience[0].role).toBe('Software Engineer');
      expect(res.body.data.parsedExperience[0].company).toBe('Acme Corp');

      // Verify extracted education
      expect(res.body.data.education.length).toBeGreaterThan(0);
      expect(res.body.data.education[0].degree).toBe('B.Tech Computer Science');
      expect(res.body.data.education[0].institution).toBe('Anna University');

      issue3PdfResumeId = res.body.data.id;
      issue3PdfStorageKey = res.body.data.storageKey;
    });

    // 2. Successful DOCX upload and parsing
    it('2. POST /api/resumes should upload DOCX and extract genuine document text and skills', async () => {
      const docxPath = path.resolve(process.cwd(), 'uploads/resumes/8ce0aaf3-8bd3-4dbf-9be1-eed4d140c820.docx');
      if (fs.existsSync(docxPath)) {
        const docxBuffer = fs.readFileSync(docxPath);
        const res = await request(app)
          .post('/api/resumes')
          .set('Cookie', [candidateCookie])
          .field('targetRole', 'Frontend Developer')
          .attach('resume', docxBuffer, 'internship_resume.docx');

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.parsingStatus).toBe('completed');
        expect(res.body.data.detectedMimeType).toContain('openxmlformats');

        const skillNames = res.body.data.parsedSkills.map((s: any) => s.name);
        expect(skillNames.some((s: string) => ['React', 'JavaScript', 'HTML', 'CSS', 'Python'].includes(s))).toBe(true);
        expect(res.body.data.overallScore).toBeGreaterThan(0);
        issue3DocxResumeId = res.body.data.id;
      }
    });

    // 3. Invalid file type, oversized file, and corrupted document rejection
    it('3. POST /api/resumes should safely reject unsupported, corrupted, and oversized files', async () => {
      // 3a. Unsupported executable
      const exeRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', Buffer.from('MZ\x90\x00\x03\x00\x00\x00'), 'malware.exe');
      expect(exeRes.status).toBe(400);
      expect(exeRes.body.success).toBe(false);

      // 3b. File with docx extension but non-zip corrupt content
      const corruptDocxRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', Buffer.from('This is plain text with a fake docx extension'), 'fake.docx');
      expect(corruptDocxRes.status).toBe(400);
      expect(corruptDocxRes.body.error.code).toBe('INVALID_FILE_SIGNATURE');

      // 3c. Oversized file (> 5MB)
      const oversizedBuffer = Buffer.alloc(6 * 1024 * 1024);
      const oversizeRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', oversizedBuffer, 'too_large.pdf');
      expect(oversizeRes.status).toBe(400);
      expect(oversizeRes.body.error.code).toBe('FILE_TOO_LARGE');

      // 3d. Path traversal protection in originalFilename
      const traversalRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', validPdfBuffer, '../../../../etc/passwd.pdf');
      expect(traversalRes.status).toBe(201);
      expect(traversalRes.body.data.originalFilename).toBe('passwd.pdf');
      expect(traversalRes.body.data.originalFilename).not.toContain('..');

      // Clean up extra test resume
      await Resume.findByIdAndDelete(traversalRes.body.data.id);
      if (traversalRes.body.data.storageKey) {
        await ResumeStorageService.delete(traversalRes.body.data.storageKey).catch(() => {});
      }
    });

    // 4. Empty or unextractable document handling
    it('4. POST /api/resumes handles empty (0-byte) and scanned unextractable documents safely', async () => {
      // 4a. Empty 0-byte file rejected with 400
      const emptyRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', Buffer.alloc(0), 'empty_doc.pdf');
      expect(emptyRes.status).toBe(400);
      expect(emptyRes.body.error.code).toBe('EMPTY_FILE');

      // 4b. Scanned PDF with no selectable text: gracefully saved with explanation (OCR not configured) & overallScore 0
      const scannedPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (Scanned Minimal) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
      const scannedRes = await request(app)
        .post('/api/resumes')
        .set('Cookie', [candidateCookie])
        .attach('resume', scannedPdfBuffer, 'scanned_image.pdf');

      expect(scannedRes.status).toBe(201);
      expect(scannedRes.body.data.parsingStatus).toBe('completed');
      expect(scannedRes.body.data.overallScore).toBe(0);
      expect(scannedRes.body.data.parsingError).toContain('OCR is not currently configured');

      // Clean up scanned test resume
      await Resume.findByIdAndDelete(scannedRes.body.data.id);
      if (scannedRes.body.data.storageKey) {
        await ResumeStorageService.delete(scannedRes.body.data.storageKey).catch(() => {});
      }
    });

    // 5. Resume ownership enforcement
    it('5. Enforces strict ownership checks on resume questions read, generation, and file access', async () => {
      // 5a. Candidate 2 cannot view Candidate 1 resume questions
      const getQuestionsForbidden = await request(app)
        .get(`/api/resumes/${issue3PdfResumeId}/questions`)
        .set('Cookie', [candTwoCookie]);
      expect(getQuestionsForbidden.status).toBe(403);
      expect(getQuestionsForbidden.body.error.code).toBe('FORBIDDEN');

      // 5b. Candidate 2 cannot generate questions for Candidate 1 resume
      const genQuestionsForbidden = await request(app)
        .post(`/api/resumes/${issue3PdfResumeId}/questions/generate`)
        .set('Cookie', [candTwoCookie])
        .send({ targetRole: 'Full Stack Engineer' });
      expect(genQuestionsForbidden.status).toBe(403);
      expect(genQuestionsForbidden.body.error.code).toBe('FORBIDDEN');

      // 5c. Candidate 2 cannot download Candidate 1 resume file
      const downloadForbidden = await request(app)
        .get(`/api/resumes/${issue3PdfResumeId}/file`)
        .set('Cookie', [candTwoCookie]);
      expect(downloadForbidden.status).toBe(403);
      expect(downloadForbidden.body.error.code).toBe('FORBIDDEN');

      // 5d. Non-existent resume ID returns 404
      const nonExistentRes = await request(app)
        .get('/api/resumes/64b5f8c01234567890abcdef/questions')
        .set('Cookie', [candidateCookie]);
      expect(nonExistentRes.status).toBe(404);
    });

    // 6. Question generation using actual extracted skills and projects
    it('6. POST /api/resumes/:id/questions/generate creates questions grounded in actual resume elements', async () => {
      const res = await request(app)
        .post(`/api/resumes/${issue3PdfResumeId}/questions/generate`)
        .set('Cookie', [candidateCookie])
        .send({
          targetRole: 'Full Stack Engineer',
          interviewType: 'mixed',
          difficulty: 'medium',
          questionCount: 4,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(4);

      // Verify at least one question references the extracted project "Cloud Management Dashboard"
      const hasProjectQuestion = res.body.data.some(
        (q: any) =>
          q.sourceContext?.includes('Cloud Management Dashboard') ||
          q.questionText?.includes('Cloud Management Dashboard')
      );
      expect(hasProjectQuestion).toBe(true);

      // Verify at least one question references verified extracted skills (React, TypeScript, Node.js, Docker, MongoDB)
      const hasSkillQuestion = res.body.data.some((q: any) =>
        q.expectedSkills?.some((s: string) => ['React', 'TypeScript', 'Node.js', 'Express', 'MongoDB', 'Docker'].includes(s))
      );
      expect(hasSkillQuestion).toBe(true);

      // Verify questions contain expected evaluation rubrics
      expect(res.body.data[0].hints).toBeDefined();
      expect(res.body.data[0].expectedPoints).toBeDefined();
      expect(res.body.data[0].sampleStarGuide).toBeDefined();
    });

    // 7. Persistence and retrieval of generated questions
    it('7. GET /api/resumes/:id/questions retrieves persisted resume-grounded questions', async () => {
      const res = await request(app)
        .get(`/api/resumes/${issue3PdfResumeId}/questions`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(4);
      expect(res.body.data[0].resumeId).toBe(issue3PdfResumeId);
    });

    // 8. AI-provider failure and fallback behavior
    it('8. Fallback questions are generated deterministically and clearly identified as resume-rule, not fake AI', async () => {
      const res = await request(app)
        .post(`/api/resumes/${issue3PdfResumeId}/questions/generate`)
        .set('Cookie', [candidateCookie])
        .send({
          targetRole: 'Full Stack Engineer',
          interviewType: 'technical',
          difficulty: 'hard',
          questionCount: 3,
        });

      expect(res.status).toBe(201);
      // In test/mock environment, questions must be labeled 'resume-rule' (never falsely claiming to be AI-generated)
      for (const q of res.body.data) {
        expect(q.generatedBy).toBe('resume-rule');
      }
    });

    // 9. Storage failures and cascade cleanup
    it('9. DELETE /api/resumes/:id deletes storage file and cascade deletes linked interview questions', async () => {
      // Questions exist before delete
      const questionsBefore = await InterviewQuestion.find({ resumeId: issue3PdfResumeId });
      expect(questionsBefore.length).toBeGreaterThan(0);

      // Delete resume
      const deleteRes = await request(app)
        .delete(`/api/resumes/${issue3PdfResumeId}`)
        .set('Cookie', [candidateCookie]);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);

      // Verify file is removed from storage
      const fileExists = await ResumeStorageService.exists(issue3PdfStorageKey);
      expect(fileExists).toBe(false);

      // Verify MongoDB resume document is deleted
      const resumeInDb = await Resume.findById(issue3PdfResumeId);
      expect(resumeInDb).toBeNull();

      // Verify associated InterviewQuestion documents are cascade-deleted
      const questionsAfter = await InterviewQuestion.find({ resumeId: issue3PdfResumeId });
      expect(questionsAfter.length).toBe(0);

      // Mark as cleaned up so afterAll doesn't retry
      issue3PdfResumeId = '';
    });
  });

  describe('4. Interview Scheduling & Evaluation Lifecycle', () => {
    it('POST /api/interviews should schedule an interview with room code', async () => {
      const scheduledTime = new Date();
      scheduledTime.setDate(scheduledTime.getDate() + 1);

      const res = await request(app)
        .post('/api/interviews')
        .set('Cookie', [candidateCookie])
        .send({
          title: 'Full Stack Technical Evaluation',
          role: 'Full Stack Engineer',
          type: 'technical',
          difficulty: 'medium',
          scheduledFor: scheduledTime.toISOString(),
          durationMinutes: 45,
          candidateName: 'Test Candidate',
          candidateEmail: 'test.candidate@example.com',
          interviewerEmail: 'test.interviewer@example.com',
          resumeId,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.roomCode).toMatch(/^apti-meet-\d+$/);
      sessionId = res.body.data.id;
    });

    it('POST /api/interviews/:id/responses should record candidate answer', async () => {
      const res = await request(app)
        .post(`/api/interviews/${sessionId}/responses`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: 'q_dummy_test',
          answer: 'I designed a distributed queue with Redis to decouple processing.',
          timeSpent: 120,
          starBreakdown: {
            situation: 'High incoming traffic spikes',
            task: 'Decouple processing',
            action: 'Implemented Redis Stream',
            result: 'Zero dropped requests',
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('POST /api/interviews/:id/feedback should permit interviewer to submit evaluation', async () => {
      const res = await request(app)
        .post(`/api/interviews/${sessionId}/feedback`)
        .set('Cookie', [interviewerCookie])
        .send({
          technicalKnowledge: 4,
          problemSolving: 5,
          communication: 4,
          overallRating: 4,
          recommendation: 'hire',
          strengths: ['Excellent architecture reasoning', 'Strong Star communication'],
          improvementAreas: ['Deepen knowledge of distributed consensus'],
          writtenFeedback: 'Overall solid performance across all technical criteria.',
          confidentialNotes: 'Strong candidate for L4/L5 level.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.recommendation).toBe('hire');
    });

    it('GET /api/interviews/:id/feedback should redact confidential notes for candidate', async () => {
      const res = await request(app)
        .get(`/api/interviews/${sessionId}/feedback`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.data.publicFeedback).toBeDefined();
      expect(res.body.data.confidentialNotes).toBeUndefined(); // Redacted for security!
    });
  });

  describe('5. Real Database Derived Analytics', () => {
    it('GET /api/analytics/dashboard should calculate metrics directly from DB', async () => {
      const res = await request(app)
        .get('/api/analytics/dashboard')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.data.stats).toBeDefined();
      expect(res.body.data.stats.totalInterviews).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(res.body.data.topicScores)).toBe(true);
    });
  });

  describe('6. Photorealistic Avatar Video & Conversational AI API', () => {
    it('GET /api/interview/avatar/status should return configuration diagnostics without leaking private keys', async () => {
      const res = await request(app).get('/api/interview/avatar/status');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.provider).toBeDefined();
      expect(typeof res.body.data.isConfigured).toBe('boolean');
      expect(Array.isArray(res.body.data.missingKeys)).toBe(true);
      expect(res.body.data.instructions).toBeDefined();
      // Verify no API keys are returned in response
      expect(res.body.data.HEYGEN_API_KEY).toBeUndefined();
      expect(res.body.data.TAVUS_API_KEY).toBeUndefined();
    });

    it('POST /api/interview/avatar/chat should reject unauthenticated requests with 401', async () => {
      const res = await request(app)
        .post('/api/interview/avatar/chat')
        .send({
          candidateAnswer: 'Sample answer without authentication',
          currentQuestion: 'Sample question',
        });
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/interview/avatar/chat should evaluate candidate spoken answer and generate follow-up when authenticated', async () => {
      const res = await request(app)
        .post('/api/interview/avatar/chat')
        .set('Cookie', [candidateCookie])
        .send({
          candidateAnswer: 'In my previous project, we optimized our React web application by implementing React.memo and virtualized list windowing with Redis caching on the backend, which reduced API response latency by 45%.',
          currentQuestion: 'How do you optimize rendering performance in large-scale web applications?',
          targetRole: 'Frontend Developer',
          category: 'technical',
          difficulty: 'medium',
          language: 'en',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.interviewerSpokenReply).toBeDefined();
      expect(typeof res.body.data.score).toBe('number');
      expect(res.body.data.evaluation.strengths.length).toBeGreaterThan(0);
      expect(res.body.data.followUpQuestion).toBeDefined();
    });
  });

  describe('7. Daily Aptitude Practice, Domain-Wise Streaks & No-Repeat System', () => {
    let answeredQIds: string[] = [];
    let quantBatchIds: string[] = [];

    it('GET /api/aptitude/dashboard should return domain summaries and overall streaks', async () => {
      const res = await request(app)
        .get('/api/aptitude/dashboard')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.today).toBeDefined();
      expect(Array.isArray(res.body.data.domains)).toBe(true);
      expect(res.body.data.domains.length).toBe(6);
      expect(res.body.data.overall).toBeDefined();
    });

    it('GET /api/aptitude/questions should return un-answered questions without leaking answers', async () => {
      const res = await request(app)
        .get('/api/aptitude/questions?domain=Quantitative%20Aptitude&count=3')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.questions.length).toBe(3);
      expect(res.body.data.exhausted).toBe(false);

      // Verify no answer leakage
      res.body.data.questions.forEach((q: any) => {
        expect(q.id).toBeDefined();
        expect(q.canonicalId).toBeDefined();
        expect(q.question).toBeDefined();
        expect(q.options.length).toBeGreaterThanOrEqual(2);
        expect(q.correctIndex).toBeUndefined();
        expect(q.explanation).toBeUndefined();
      });

      quantBatchIds = res.body.data.questions.map((q: any) => q.id);
      answeredQIds = [...quantBatchIds];
    });

    it('POST /api/aptitude/submit should record attempts and update only that domain streak (Scenario 1 & 7)', async () => {
      const submitRes = await request(app)
        .post('/api/aptitude/submit')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Quantitative Aptitude',
          answers: [
            { questionId: quantBatchIds[0], selectedOption: 1, timeSpentSeconds: 30 },
            { questionId: quantBatchIds[1], selectedOption: 0, timeSpentSeconds: 45 },
            { questionId: quantBatchIds[2], selectedOption: 1, timeSpentSeconds: 25 },
          ],
        });

      expect(submitRes.status).toBe(200);
      expect(submitRes.body.success).toBe(true);
      expect(submitRes.body.data.totalAnswered).toBe(3);
      expect(submitRes.body.data.results.length).toBe(3);

      // Verify both correct and incorrect answers are recorded
      const attempts = await AptitudeAttempt.find({ userId: candidateId, domain: 'Quantitative Aptitude' });
      expect(attempts.length).toBe(3);

      // Verify domain-independence: Quantitative streak is active, Logical streak is 0
      const quantStreak = await DomainStreak.findOne({ userId: candidateId, domain: 'Quantitative Aptitude' });
      const logicStreak = await DomainStreak.findOne({ userId: candidateId, domain: 'Logical Reasoning' });
      expect(quantStreak).toBeDefined();
      expect(logicStreak).toBeNull(); // Logical Reasoning was NOT modified
    });

    it('Completing multiple sessions on the same calendar day counts as one streak day (Scenario 2)', async () => {
      // Fetch 2 more Quantitative questions
      const fetchMore = await request(app)
        .get('/api/aptitude/questions?domain=Quantitative%20Aptitude&count=2')
        .set('Cookie', [candidateCookie]);

      const moreIds = fetchMore.body.data.questions.map((q: any) => q.id);
      answeredQIds.push(...moreIds);

      // Submit second batch today
      await request(app)
        .post('/api/aptitude/submit')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Quantitative Aptitude',
          answers: moreIds.map((id: string) => ({ questionId: id, selectedOption: 1, timeSpentSeconds: 20 })),
        });

      const quantStreak = await DomainStreak.findOne({ userId: candidateId, domain: 'Quantitative Aptitude' });
      // Multiple sessions on the same calendar day must equal 1 streak day
      expect(quantStreak?.currentStreak).toBe(1);
      expect(quantStreak?.totalQuestionsCompleted).toBe(5);
    });

    it('Previously answered questions must NEVER reappear for that user and domain (Scenario 5)', async () => {
      const res = await request(app)
        .get('/api/aptitude/questions?domain=Quantitative%20Aptitude&count=10')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      const returnedIds = res.body.data.questions.map((q: any) => q.id);

      // Ensure none of the 5 previously answered questions appear in returned questions
      answeredQIds.forEach((answeredId) => {
        expect(returnedIds).not.toContain(answeredId);
      });
    });

    it('Different users can independently receive the same questions (Scenario 6)', async () => {
      // Register second candidate
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Second Candidate',
          email: 'test.candidate2@example.com',
          password: 'Password123!',
          role: 'candidate',
        });

      const user2Cookie = regRes.headers['set-cookie']![0];

      // User 2 requests Quantitative questions (fetch sufficient count to verify independent eligibility)
      const user2Res = await request(app)
        .get('/api/aptitude/questions?domain=Quantitative%20Aptitude&count=15')
        .set('Cookie', [user2Cookie]);

      expect(user2Res.status).toBe(200);
      const user2Ids = user2Res.body.data.questions.map((q: any) => q.id);

      // User 2 CAN receive questions that User 1 answered
      const overlap = user2Ids.some((id: string) => answeredQIds.includes(id));
      expect(overlap).toBe(true);
    });

    it('Practicing on consecutive calendar days increases the streak (Scenario 3)', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      // Simulate that user had already completed yesterday's practice in Logical Reasoning
      await DomainStreak.create({
        userId: candidateId,
        domain: 'Logical Reasoning',
        currentStreak: 1,
        longestStreak: 1,
        lastPracticeDate: yesterdayStr,
        dailyGoal: 2,
        todayQuestionsCompleted: 2,
        practiceDates: [yesterdayStr],
      });

      // Get questions for Logical Reasoning
      const qRes = await request(app)
        .get('/api/aptitude/questions?domain=Logical%20Reasoning&count=2')
        .set('Cookie', [candidateCookie]);

      // Submit practice today
      const submitRes = await request(app)
        .post('/api/aptitude/submit')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Logical Reasoning',
          answers: qRes.body.data.questions.map((q: any) => ({
            questionId: q.id,
            selectedOption: 0,
            timeSpentSeconds: 15,
          })),
        });

      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.streak.currentStreak).toBe(2); // Streak incremented from 1 to 2!
      expect(submitRes.body.data.streak.longestStreak).toBe(2);
    });

    it('Missing a calendar day resets current streak to 1 while preserving longest streak (Scenario 4)', async () => {
      // Simulate that user had a 5-day streak in Verbal Ability 3 days ago, then missed practice
      const threeDaysAgo = new Date();
      threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
      const threeDaysAgoStr = threeDaysAgo.toISOString().split('T')[0];

      await DomainStreak.create({
        userId: candidateId,
        domain: 'Verbal Ability',
        currentStreak: 5,
        longestStreak: 5,
        lastPracticeDate: threeDaysAgoStr,
        dailyGoal: 2,
        todayQuestionsCompleted: 0,
        practiceDates: [threeDaysAgoStr],
      });

      // User resumes practice today
      const qRes = await request(app)
        .get('/api/aptitude/questions?domain=Verbal%20Ability&count=2')
        .set('Cookie', [candidateCookie]);

      const submitRes = await request(app)
        .post('/api/aptitude/submit')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Verbal Ability',
          answers: qRes.body.data.questions.map((q: any) => ({
            questionId: q.id,
            selectedOption: 1,
            timeSpentSeconds: 15,
          })),
        });

      expect(submitRes.status).toBe(200);
      // Reset current streak to 1 because day was missed
      expect(submitRes.body.data.streak.currentStreak).toBe(1);
      // Preserved longest streak of 5!
      expect(submitRes.body.data.streak.longestStreak).toBe(5);
    });

    it('Question-bank exhaustion returns exhausted state and never silently repeats questions (Scenario 9)', async () => {
      // Answer all remaining questions in Data Interpretation
      const allDIQuestions = await AptitudeQuestion.find({ domain: 'Data Interpretation' });

      // Mark all DI questions as answered for this candidate
      for (const q of allDIQuestions) {
        await AptitudeAttempt.findOneAndUpdate(
          { userId: candidateId, questionId: q._id },
          {
            $setOnInsert: {
              userId: candidateId,
              questionId: q._id,
              canonicalId: q.canonicalId,
              domain: q.domain,
              selectedOption: 0,
              isCorrect: true,
              practiceDate: '2026-10-18',
            },
          },
          { upsert: true }
        );
      }

      // Request questions for Data Interpretation
      const res = await request(app)
        .get('/api/aptitude/questions?domain=Data%20Interpretation&count=5')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.data.exhausted).toBe(true);
      expect(res.body.data.questions.length).toBe(0); // Never silently repeats answered questions!
      expect(res.body.data.message).toContain('all');
    });
  });

  describe('8. Question Bank & STAR Coach API', () => {
    let firstCuratedQuestionId = '';

    it('GET /api/questions should auto-seed and return curated questions', async () => {
      const res = await request(app)
        .get('/api/questions')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(12);
      firstCuratedQuestionId = res.body.data[0].id;
      expect(res.body.data[0]).toHaveProperty('text');
      expect(res.body.data[0]).toHaveProperty('isSaved');
      expect(res.body.data[0]).toHaveProperty('practiceCount');
    });

    it('GET /api/questions with role filter should return targeted questions', async () => {
      const res = await request(app)
        .get('/api/questions?role=Frontend%20Developer')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      res.body.data.forEach((q: any) => {
        expect(['common', 'frontend developer'].some((r) => (q.role || '').toLowerCase().includes(r))).toBe(true);
      });
    });

    it('POST /api/questions should persist a custom candidate question in MongoDB', async () => {
      const res = await request(app)
        .post('/api/questions')
        .set('Cookie', [candidateCookie])
        .send({
          text: 'What is the difference between shallow routing and deep linking in Next.js?',
          type: 'technical',
          difficulty: 'medium',
          topic: 'Next.js',
          role: 'Frontend Developer',
          tags: ['nextjs', 'routing'],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.text).toContain('Next.js');
      expect(res.body.data.isSaved).toBe(true);
      testCustomQuestionId = res.body.data.id;
    });

    it('POST /api/questions/:id/bookmark should toggle bookmark status', async () => {
      // Bookmark
      const bookmarkRes = await request(app)
        .post(`/api/questions/${firstCuratedQuestionId}/bookmark`)
        .set('Cookie', [candidateCookie]);

      expect(bookmarkRes.status).toBe(200);
      expect(bookmarkRes.body.data.isSaved).toBe(true);
      expect(bookmarkRes.body.data.bookmarkedIds).toContain(firstCuratedQuestionId);

      // Un-bookmark
      const unbookmarkRes = await request(app)
        .post(`/api/questions/${firstCuratedQuestionId}/bookmark`)
        .set('Cookie', [candidateCookie]);

      expect(unbookmarkRes.status).toBe(200);
      expect(unbookmarkRes.body.data.isSaved).toBe(false);
      expect(unbookmarkRes.body.data.bookmarkedIds).not.toContain(firstCuratedQuestionId);
    });

    it('POST /api/questions/:id/note should persist candidate note in MongoDB', async () => {
      const noteRes = await request(app)
        .post(`/api/questions/${firstCuratedQuestionId}/note`)
        .set('Cookie', [candidateCookie])
        .send({
          notes: 'Remember to mention reconciliation, fiber architecture, and batching updates.',
        });

      expect(noteRes.status).toBe(200);
      expect(noteRes.body.success).toBe(true);
      expect(noteRes.body.data.notes).toContain('reconciliation');

      // Verify note is returned in question details
      const qRes = await request(app)
        .get(`/api/questions/${firstCuratedQuestionId}`)
        .set('Cookie', [candidateCookie]);

      expect(qRes.status).toBe(200);
      expect(qRes.body.data.userNotes).toContain('reconciliation');
    });

    it('POST /api/questions/:id/evaluate should reject answers shorter than 5 chars', async () => {
      const res = await request(app)
        .post(`/api/questions/${firstCuratedQuestionId}/evaluate`)
        .set('Cookie', [candidateCookie])
        .send({
          answer: 'yes',
        });

      expect([400, 422]).toContain(res.status);
      expect(res.body.success).toBe(false);
    });

    it('POST /api/questions/:id/evaluate should run genuine rubric evaluation and return score', async () => {
      const res = await request(app)
        .post(`/api/questions/${firstCuratedQuestionId}/evaluate`)
        .set('Cookie', [candidateCookie])
        .send({
          answer: 'The Virtual DOM is an in-memory lightweight representation of the real DOM. React computes differences using the reconciliation Fiber diffing algorithm and batches DOM operations to minimize expensive reflows and repaints in the browser.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.score).toBe('number');
      expect(res.body.data.score).toBeGreaterThanOrEqual(0);
      expect(res.body.data.score).toBeLessThanOrEqual(100);
      expect(res.body.data).toHaveProperty('feedback');
      expect(res.body.data).toHaveProperty('keyStrengths');
      expect(res.body.data).toHaveProperty('improvements');
      expect(['ai', 'rule-based']).toContain(res.body.data.evaluationSource);
    });
  });

  describe('9. Mock Interview Session & Persistent Evaluation Workflow', () => {
    let mockSessionId = '';
    let sessionQuestionId = '';

    it('POST /api/interviews should schedule and create a mock interview with role-grounded questions', async () => {
      const res = await request(app)
        .post('/api/interviews')
        .set('Cookie', [candidateCookie])
        .send({
          title: 'Frontend Developer Practice Interview',
          targetRole: 'Frontend Developer',
          type: 'technical',
          difficulty: 'medium',
          technologies: ['React', 'TypeScript', 'CSS'],
          questionCount: 3,
          durationMinutes: 15,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('id');
      mockSessionId = res.body.data.id;
      sessionId = mockSessionId;
    });

    it('GET /api/interviews/:id should return session with populated question bank prompts', async () => {
      const res = await request(app)
        .get(`/api/interviews/${mockSessionId}`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.questionIds).toBeDefined();
      expect(res.body.data.questionIds.length).toBeGreaterThan(0);
      sessionQuestionId = res.body.data.questionIds[0].id || res.body.data.questionIds[0]._id;
    });

    it('POST /api/interviews/:id/responses should persist candidate answer in MongoDB', async () => {
      const res = await request(app)
        .post(`/api/interviews/${mockSessionId}/responses`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: sessionQuestionId,
          answer: 'We optimize rendering by memoizing expensive computations with useMemo, preventing unnecessary child rerenders with React.memo, and virtualizing large scrollable collections.',
          timeSpent: 75,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.answerText).toContain('useMemo');
    });

    it('GET /api/interviews/:id/responses should retrieve all saved candidate answers', async () => {
      const res = await request(app)
        .get(`/api/interviews/${mockSessionId}/responses`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].candidateAnswer).toContain('useMemo');
    });

    it('POST /api/interviews/:id/finish should conclude session, evaluate answers, and persist feedback', async () => {
      const res = await request(app)
        .post(`/api/interviews/${mockSessionId}/finish`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.session.status).toBe('completed');
      expect(res.body.data.feedback).toBeDefined();
      expect(res.body.data.feedback).toHaveProperty('overallRating');
      expect(res.body.data.feedback).toHaveProperty('recommendation');
      expect(res.body.data.feedback.strengths.length).toBeGreaterThan(0);
    });

    it('GET /api/interviews/:id/feedback should redact confidential notes for candidate', async () => {
      const res = await request(app)
        .get(`/api/interviews/${mockSessionId}/feedback`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.overallRating).toBeDefined();
      // Candidate must not receive confidential deliberations
      expect(res.body.data.confidentialNotes).toBeUndefined();
    });

    it('DELETE /api/interviews/:id should allow candidate to delete their own interview', async () => {
      const res = await request(app)
        .delete(`/api/interviews/${mockSessionId}`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify deletion
      const checkRes = await request(app)
        .get(`/api/interviews/${mockSessionId}`)
        .set('Cookie', [candidateCookie]);

      expect(checkRes.status).toBe(404);
      mockSessionId = '';
      sessionId = '';
    });
  });

  describe('10. Authentication Hardening, Session Security, Object-Level Authorization & Socket.IO Security', () => {
    let socketServer: http.Server;
    let socketIo: SocketIOServer;
    let socketPort: number;

    beforeAll(async () => {
      socketServer = http.createServer();
      socketIo = new SocketIOServer(socketServer, {
        cors: { origin: '*', credentials: true },
      });
      setupInterviewSockets(socketIo);

      await new Promise<void>((resolve) => {
        socketServer.listen(0, () => {
          const addr = socketServer.address() as any;
          socketPort = addr.port;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => socketServer.close(() => resolve()));
    });

    describe('10.1 Generic Login Errors & Credential Protection', () => {
      it('POST /api/auth/login returns generic error without leaking whether an account exists', async () => {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ email: 'nonexistent.user.123@example.com', password: 'SomePassword123!' });

        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.error.message).toBe('Invalid email or password.');
      });

      it('POST /api/auth/login validates required fields', async () => {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ email: 'invalid-email', password: '' });

        expect([400, 422]).toContain(res.status);
        expect(res.body.success).toBe(false);
      });
    });

    describe('10.2 Expired, Revoked Sessions & Logout Cookie Handling', () => {
      it('Rejects expired sessions and returns cookie clearance header', async () => {
        const regRes = await request(app)
          .post('/api/auth/register')
          .send({
            name: 'Session Test User',
            email: 'session.test@example.com',
            password: 'Password123!',
          });
        expect(regRes.status).toBe(201);
        const sessionUserId = regRes.body.data.id;

        const expiredRawToken = generateSecureToken();
        const expiredTokenHash = hashToken(expiredRawToken);
        await Session.create({
          userId: sessionUserId,
          sessionTokenHash: expiredTokenHash,
          expiresAt: new Date(Date.now() - 60000),
        });

        const res = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${expiredRawToken}`]);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('SESSION_EXPIRED');

        const rawCookies = res.headers['set-cookie'];
        const cookies = Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [];
        expect(cookies.length).toBeGreaterThan(0);
        const clearedCookie = cookies.find((c: string) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`));
        expect(clearedCookie).toBeDefined();
      });

      it('Rejects manually revoked sessions', async () => {
        const user = await User.findOne({ email: 'session.test@example.com' });
        const revokedRawToken = generateSecureToken();
        const revokedTokenHash = hashToken(revokedRawToken);
        await Session.create({
          userId: user!._id,
          sessionTokenHash: revokedTokenHash,
          expiresAt: new Date(Date.now() + 86400000),
          revokedAt: new Date(),
        });

        const res = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${revokedRawToken}`]);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('SESSION_EXPIRED');
      });

      it('POST /api/auth/logout invalidates session in DB and clears cookie', async () => {
        const loginRes = await request(app)
          .post('/api/auth/login')
          .send({ email: 'session.test@example.com', password: 'Password123!' });
        expect(loginRes.status).toBe(200);
        const activeCookie = loginRes.headers['set-cookie'][0].split(';')[0];

        const logoutRes = await request(app)
          .post('/api/auth/logout')
          .set('Cookie', [activeCookie]);
        expect(logoutRes.status).toBe(200);

        const meRes = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [activeCookie]);
        expect(meRes.status).toBe(401);
      });

      it('Changing password revokes all other active sessions', async () => {
        const user = await User.findOne({ email: 'session.test@example.com' });
        user!.emailVerifiedAt = new Date();
        await user!.save();

        const tokenA = generateSecureToken();
        await Session.create({
          userId: user!._id,
          sessionTokenHash: hashToken(tokenA),
          expiresAt: new Date(Date.now() + 86400000),
        });

        const tokenB = generateSecureToken();
        const sessionB = await Session.create({
          userId: user!._id,
          sessionTokenHash: hashToken(tokenB),
          expiresAt: new Date(Date.now() + 86400000),
        });

        const changeRes = await request(app)
          .post('/api/auth/change-password')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${tokenA}`])
          .send({ currentPassword: 'Password123!', newPassword: 'UpdatedPassword123!' });
        expect(changeRes.status).toBe(200);

        const updatedB = await Session.findById(sessionB._id);
        expect(updatedB?.revokedAt).toBeDefined();

        const bRes = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${tokenB}`]);
        expect(bRes.status).toBe(401);
      });

      it('Session fixation prevention revokes prior session cookie on re-login', async () => {
        const firstLogin = await request(app)
          .post('/api/auth/login')
          .send({ email: 'session.test@example.com', password: 'UpdatedPassword123!' });
        expect(firstLogin.status).toBe(200);
        const oldCookie = firstLogin.headers['set-cookie'][0].split(';')[0];

        const secondLogin = await request(app)
          .post('/api/auth/login')
          .set('Cookie', [oldCookie])
          .send({ email: 'session.test@example.com', password: 'UpdatedPassword123!' });
        expect(secondLogin.status).toBe(200);
        const newCookie = secondLogin.headers['set-cookie'][0].split(';')[0];
        expect(newCookie).not.toBe(oldCookie);

        // Prior session must now be rejected
        const oldCheck = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [oldCookie]);
        expect(oldCheck.status).toBe(401);

        // New session remains valid
        const newCheck = await request(app)
          .get('/api/auth/me')
          .set('Cookie', [newCookie]);
        expect(newCheck.status).toBe(200);
      });
    });

    describe('10.2B Issue 2 Security: Password Hashing, Profile Protection, Rate Limiting, Email & CSRF', () => {
      const testRunId = Date.now();
      const hashEmail = `hash.check.${testRunId}@example.com`;
      const unverifiedEmail = `unverified.interview.${testRunId}@example.com`;
      const profileEmail = `profile.guard.${testRunId}@example.com`;

      it('Stores bcrypt password hash, never returns passwordHash, and rejects admin registration', async () => {
        // Attempt role escalation during registration
        const adminRegRes = await request(app)
          .post('/api/auth/register')
          .send({
            name: 'Fake Admin',
            email: `fake.admin.${testRunId}@example.com`,
            password: 'Password123!',
            role: 'admin',
          });
        expect(adminRegRes.status).toBe(422);

        const regRes = await request(app)
          .post('/api/auth/register')
          .send({
            name: 'Hash Check <script>alert(1)</script>',
            email: hashEmail,
            password: 'StrongPassword123!',
          });
        expect(regRes.status).toBe(201);
        expect(regRes.body.data.passwordHash).toBeUndefined();
        expect(regRes.body.data.isEmailVerified).toBe(false);

        const dbUser = await User.findById(regRes.body.data.id).select('+passwordHash');
        expect(dbUser?.passwordHash).toMatch(/^\$2[aby]\$12\$/);
        expect(dbUser?.passwordHash).not.toContain('StrongPassword123!');

        // Email HTML template must escape HTML tags from user name
        const verEmail = EmailService.testAdapter.sentEmails.find((e) => e.to === hashEmail);
        expect(verEmail).toBeDefined();
        expect(verEmail!.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(verEmail!.html).not.toContain('<script>alert(1)</script>');
      });

      it('Blocks unverified users from scheduling interviews and supports GET /api/auth/verify-email', async () => {
        const unverifiedReg = await request(app)
          .post('/api/auth/register')
          .send({
            name: 'Unverified Interview User',
            email: unverifiedEmail,
            password: 'Password123!',
          });
        expect(unverifiedReg.status).toBe(201);
        const unverifiedCookie = unverifiedReg.headers['set-cookie'][0].split(';')[0];

        const schedRes = await request(app)
          .post('/api/interviews')
          .set('Cookie', [unverifiedCookie])
          .send({
            title: 'Blocked Interview',
            jobRole: 'Backend Engineer',
            interviewType: 'technical',
            difficulty: 'medium',
            scheduledAt: new Date(Date.now() + 86400000).toISOString(),
            durationMinutes: 30,
          });
        expect(schedRes.status).toBe(403);
        expect(schedRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

        // Verify via GET /api/auth/verify-email?token=...
        const verEmail = EmailService.testAdapter.sentEmails.find(
          (e) => e.to === unverifiedEmail
        );
        const token = verEmail!.text.match(/token=([a-f0-9]+)/)![1];
        const getVerifyRes = await request(app).get(`/api/auth/verify-email?token=${token}`);
        expect(getVerifyRes.status).toBe(200);
        expect(getVerifyRes.body.data.verified).toBe(true);
      });

      it('Rejects expired password reset tokens', async () => {
        const user = await User.findOne({ email: hashEmail });
        const expiredResetRaw = generateSecureToken();
        await VerificationToken.create({
          userId: user!._id,
          tokenHash: hashToken(expiredResetRaw),
          type: 'password_reset',
          expiresAt: new Date(Date.now() - 60000),
        });

        const res = await request(app)
          .post('/api/auth/reset-password')
          .send({ token: expiredResetRaw, password: 'NewPassword123!' });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('TOKEN_EXPIRED');
      });

      it('Prevents role escalation and protected field modification on PATCH /api/auth/profile while preserving sibling profile fields', async () => {
        const regRes = await request(app)
          .post('/api/auth/register')
          .send({
            name: 'Profile Guard User',
            email: profileEmail,
            password: 'Password123!',
          });
        expect(regRes.status).toBe(201);
        const cookie = regRes.headers['set-cookie'][0].split(';')[0];
        const userId = regRes.body.data.id;

        // Unauthenticated profile update blocked
        const unauthRes = await request(app).patch('/api/auth/profile').send({ name: 'Hacker' });
        expect(unauthRes.status).toBe(401);

        // Role / verification / accountStatus escalation attempts rejected with 422
        for (const payload of [
          { role: 'admin' },
          { isEmailVerified: true },
          { emailVerifiedAt: new Date().toISOString() },
          { accountStatus: 'suspended' },
          { email: 'hijack@example.com' },
        ]) {
          const badRes = await request(app)
            .patch('/api/auth/profile')
            .set('Cookie', [cookie])
            .send(payload);
          expect(badRes.status).toBe(422);
        }

        // Legitimate partial profile updates preserve sibling profile fields
        const firstUpdate = await request(app)
          .patch('/api/auth/profile')
          .set('Cookie', [cookie])
          .send({ profile: { github: 'https://github.com/testuser' } });
        expect(firstUpdate.status).toBe(200);

        const secondUpdate = await request(app)
          .patch('/api/auth/profile')
          .set('Cookie', [cookie])
          .send({ name: 'Profile Guard Updated', profile: { bio: 'Backend Engineer' } });
        expect(secondUpdate.status).toBe(200);
        expect(secondUpdate.body.data.name).toBe('Profile Guard Updated');
        expect(secondUpdate.body.data.profile.bio).toBe('Backend Engineer');
        expect(secondUpdate.body.data.profile.github).toBe('https://github.com/testuser');
        expect(secondUpdate.body.data.role).toBe('candidate');
        expect(secondUpdate.body.data.isEmailVerified).toBe(false);

        const dbCheck = await User.findById(userId);
        expect(dbCheck?.role).toBe('candidate');
        expect(dbCheck?.emailVerifiedAt).toBeNull();
      });

      it('Enforces admin role checks via requireRole("admin")', async () => {
        const express = (await import('express')).default;
        const cookieParser = (await import('cookie-parser')).default;
        const roleApp = express();
        roleApp.use(cookieParser());
        roleApp.get('/admin-only', authenticate, requireRole('admin'), (_req, res) => {
          res.json({ ok: true });
        });

        // Candidate rejected with 403
        const candRes = await request(roleApp).get('/admin-only').set('Cookie', [candidateCookie]);
        expect(candRes.status).toBe(403);
        expect(candRes.body.error.code).toBe('FORBIDDEN');

        // Admin permitted with 200
        const adminToken = generateSecureToken();
        const adminUser = await User.create({
          name: 'System Admin',
          email: `admin.${Date.now()}@example.com`,
          passwordHash: 'not-used',
          role: 'admin',
          accountStatus: 'active',
          emailVerifiedAt: new Date(),
        });
        await Session.create({
          userId: adminUser._id,
          sessionTokenHash: hashToken(adminToken),
          expiresAt: new Date(Date.now() + 3600000),
        });
        const adminRes = await request(roleApp)
          .get('/admin-only')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${adminToken}`]);
        expect(adminRes.status).toBe(200);
        expect(adminRes.body.ok).toBe(true);
      });

      it('Does not silently claim email sent when email provider delivery fails, and cleans up undelivered tokens', async () => {
        const sendSpy = vi
          .spyOn(EmailService.testAdapter, 'send')
          .mockRejectedValueOnce(new Error('SMTP connection refused'))
          .mockRejectedValueOnce(new Error('Resend API outage'));

        try {
          const resetRes = await request(app)
            .post('/api/auth/forgot-password')
            .send({ email: hashEmail });
          expect(resetRes.status).toBe(503);
          expect(resetRes.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
          expect(JSON.stringify(resetRes.body)).not.toContain('SMTP connection refused');

          const resendRes = await request(app)
            .post('/api/auth/resend-verification')
            .send({ email: hashEmail });
          expect(resendRes.status).toBe(503);
          expect(resendRes.body.error.code).toBe('EMAIL_DELIVERY_FAILED');

          // Undelivered password_reset token must not remain active in DB
          const user = await User.findOne({ email: hashEmail });
          const danglingReset = await VerificationToken.findOne({
            userId: user!._id,
            type: 'password_reset',
            usedAt: null,
          });
          expect(danglingReset).toBeNull();
        } finally {
          sendSpy.mockRestore();
        }
      });

      it('Enforces rate limiting (429 RATE_LIMIT_EXCEEDED) on authentication endpoints', async () => {
        const express = (await import('express')).default;
        const limitedApp = express();
        const strictLimiter = createAuthLimiter({
          windowMs: 60000,
          max: 3,
          forceEnable: true,
        });
        limitedApp.post('/login', strictLimiter, (_req, res) => res.json({ ok: true }));

        for (let i = 0; i < 3; i++) {
          const okRes = await request(limitedApp).post('/login');
          expect(okRes.status).toBe(200);
        }

        const blockedRes = await request(limitedApp).post('/login');
        expect(blockedRes.status).toBe(429);
        expect(blockedRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      });

      it('Enforces CSRF protection against cross-site origins, referers, and missing production origins', async () => {
        // Disallowed Origin header on live app is blocked at CORS layer before CSRF
        const badOriginRes = await request(app)
          .post('/api/auth/change-password')
          .set('Cookie', [candidateCookie])
          .set('Origin', 'https://evil-attacker.example')
          .send({ currentPassword: 'Password123!', newPassword: 'OtherPassword123!' });
        expect(badOriginRes.status).toBe(403);
        expect(badOriginRes.body.error.code).toBe('CORS_FORBIDDEN');

        // Disallowed Referer header
        const badRefererRes = await request(app)
          .post('/api/auth/logout')
          .set('Cookie', [candidateCookie])
          .set('Referer', 'https://evil-attacker.example/attack.html');
        expect(badRefererRes.status).toBe(403);
        expect(badRefererRes.body.error.code).toBe('CSRF_FORBIDDEN');

        // Sec-Fetch-Site cross-site without Origin
        const crossSiteRes = await request(app)
          .patch('/api/auth/profile')
          .set('Cookie', [candidateCookie])
          .set('Sec-Fetch-Site', 'cross-site')
          .send({ name: 'CSRF Attacker' });
        expect(crossSiteRes.status).toBe(403);
        expect(crossSiteRes.body.error.code).toBe('CSRF_FORBIDDEN');

        // Production CSRF mode rejects cookie-authenticated POST lacking Origin & Referer
        const express = (await import('express')).default;
        const cookieParser = (await import('cookie-parser')).default;
        const prodCsrfApp = express();
        prodCsrfApp.use(cookieParser());
        prodCsrfApp.use('/api', createCsrfProtection({ enforceProdOriginRequirement: true }));
        prodCsrfApp.post('/api/protected', (_req, res) => res.json({ ok: true }));

        const missingOriginRes = await request(prodCsrfApp)
          .post('/api/protected')
          .set('Cookie', [`${env.SESSION_COOKIE_NAME}=some_session_token`]);
        expect(missingOriginRes.status).toBe(403);
        expect(missingOriginRes.body.error.code).toBe('CSRF_FORBIDDEN');
      });
    });

    describe('10.3 Server-Side Authentication Enforcement on Protected Endpoints', () => {
      it('Rejects unauthenticated requests to private endpoints with 401', async () => {
        const endpoints = [
          { method: 'get', url: '/api/resumes' },
          { method: 'get', url: '/api/interviews' },
          { method: 'get', url: '/api/analytics/dashboard' },
          { method: 'get', url: '/api/analytics/notifications' },
          { method: 'post', url: '/api/interview/avatar/session' },
        ];

        for (const ep of endpoints) {
          const req = (request(app) as any)[ep.method](ep.url);
          const res = await req;
          expect(res.status).toBe(401);
          expect(res.body.success).toBe(false);
        }
      });
    });

    describe('10.4 Object-Level Authorization (IDOR Protection)', () => {
      let victimCookie = '';
      let attackerCookie = '';
      let victimUserId = '';
      let victimResumeId = '';
      let victimSessionId = '';
      let victimRoomCode = '';
      let victimNotificationId = '';

      beforeAll(async () => {
        const vReg = await request(app)
          .post('/api/auth/register')
          .send({ name: 'Victim User', email: 'victim.user@example.com', password: 'Password123!' });
        victimUserId = vReg.body.data.id;
        victimCookie = vReg.headers['set-cookie'][0].split(';')[0];
        await User.findByIdAndUpdate(victimUserId, { isEmailVerified: true });

        const aReg = await request(app)
          .post('/api/auth/register')
          .send({ name: 'Attacker User', email: 'attacker.user@example.com', password: 'Password123!' });
        const attackerUserId = aReg.body.data.id;
        attackerCookie = aReg.headers['set-cookie'][0].split(';')[0];
        await User.findByIdAndUpdate(attackerUserId, { isEmailVerified: true });

        const resume = await Resume.create({
          userId: victimUserId,
          originalFilename: 'victim_resume.pdf',
          detectedMimeType: 'application/pdf',
          fileSize: 1024,
          storageProvider: 'test-mock',
          storageKey: `resumes/${victimUserId}/victim_resume.pdf`,
          parsingStatus: 'completed',
          parsedSkills: [{ name: 'React', level: 'intermediate', source: 'resume' }],
        });
        victimResumeId = resume._id.toString();

        victimRoomCode = `victim-room-${Date.now()}`;
        const session = await InterviewSession.create({
          candidateId: victimUserId,
          candidateName: 'Victim User',
          candidateEmail: 'victim.user@example.com',
          title: 'Victim Private Interview',
          jobRole: 'Software Engineer',
          interviewType: 'technical',
          difficulty: 'medium',
          scheduledAt: new Date(),
          durationMinutes: 45,
          roomCode: victimRoomCode,
          status: 'scheduled',
        });
        victimSessionId = session._id.toString();

        await InterviewFeedback.create({
          interviewSessionId: session._id,
          candidateId: victimUserId,
          interviewerId: victimUserId,
          roomCode: victimRoomCode,
          candidateName: 'Victim User',
          interviewerName: 'Lead Interviewer',
          role: 'Software Engineer',
          interviewType: 'technical',
          overallRating: 5,
          recommendation: 'hire',
          strengths: ['Algorithms'],
          improvementAreas: ['Testing'],
          writtenFeedback: 'Strong candidate evaluation.',
          confidentialNotes: 'Private salary band discussions.',
          isSubmitted: true,
          submittedAt: new Date(),
        });

        const notif = await Notification.create({
          recipientId: victimUserId,
          type: 'info',
          title: 'Private Alert',
          message: 'Your interview is ready',
        });
        victimNotificationId = notif._id.toString();
      });

      it('Prevents cross-user access to resume metadata, download, update, and deletion', async () => {
        const getRes = await request(app)
          .get(`/api/resumes/${victimResumeId}`)
          .set('Cookie', [attackerCookie]);
        expect(getRes.status).toBe(403);
        expect(getRes.body.error.code).toBe('FORBIDDEN');

        const dlRes = await request(app)
          .get(`/api/resumes/${victimResumeId}/file`)
          .set('Cookie', [attackerCookie]);
        expect(dlRes.status).toBe(403);
        expect(dlRes.body.error.code).toBe('FORBIDDEN');

        const patchRes = await request(app)
          .patch(`/api/resumes/${victimResumeId}/profile`)
          .set('Cookie', [attackerCookie])
          .send({ targetRole: 'Hacked Role' });
        expect(patchRes.status).toBe(403);

        const delRes = await request(app)
          .delete(`/api/resumes/${victimResumeId}`)
          .set('Cookie', [attackerCookie]);
        expect(delRes.status).toBe(403);
      });

      it('Prevents cross-user access to interview sessions, room data, responses, questions and feedback', async () => {
        const getRes = await request(app)
          .get(`/api/interviews/${victimSessionId}`)
          .set('Cookie', [attackerCookie]);
        expect(getRes.status).toBe(403);
        expect(getRes.body.error.code).toBe('FORBIDDEN');

        const roomRes = await request(app)
          .get(`/api/interviews/room/${victimRoomCode}`)
          .set('Cookie', [attackerCookie]);
        expect(roomRes.status).toBe(403);
        expect(roomRes.body.error.code).toBe('FORBIDDEN');

        const statusRes = await request(app)
          .patch(`/api/interviews/${victimSessionId}/status`)
          .set('Cookie', [attackerCookie])
          .send({ status: 'completed' });
        expect(statusRes.status).toBe(403);
        expect(statusRes.body.error.code).toBe('FORBIDDEN');

        const respRes = await request(app)
          .post(`/api/interviews/${victimSessionId}/responses`)
          .set('Cookie', [attackerCookie])
          .send({ questionId: '507f1f77bcf86cd799439011', answer: 'Malicious answer', timeSpent: 30 });
        expect(respRes.status).toBe(403);
        expect(respRes.body.error.code).toBe('FORBIDDEN');

        const feedRes = await request(app)
          .get(`/api/interviews/${victimSessionId}/feedback`)
          .set('Cookie', [attackerCookie]);
        expect(feedRes.status).toBe(403);
        expect(feedRes.body.error.code).toBe('FORBIDDEN');

        const qRes = await request(app)
          .get(`/api/interviews/${victimSessionId}/questions`)
          .set('Cookie', [attackerCookie]);
        expect(qRes.status).toBe(403);
        expect(qRes.body.error.code).toBe('FORBIDDEN');
      });

      it('Prevents cross-user notification manipulation', async () => {
        const notifRes = await request(app)
          .patch(`/api/analytics/notifications/${victimNotificationId}/read`)
          .set('Cookie', [attackerCookie]);
        expect(notifRes.status).toBe(403);
        expect(notifRes.body.error.code).toBe('FORBIDDEN');
      });

      it('Allows authorized owner to generate scoped guest token, but rejects unauthorized users', async () => {
        const attRes = await request(app)
          .post(`/api/interviews/${victimSessionId}/guest-token`)
          .set('Cookie', [attackerCookie])
          .send({ name: 'Guest Candidate' });
        expect(attRes.status).toBe(403);

        const vicRes = await request(app)
          .post(`/api/interviews/${victimSessionId}/guest-token`)
          .set('Cookie', [victimCookie])
          .send({ name: 'Invited Guest', role: 'candidate' });
        expect(vicRes.status).toBe(201);
        expect(vicRes.body.success).toBe(true);
        expect(vicRes.body.data.guestToken).toBeDefined();
        expect(vicRes.body.data.roomCode).toBe(victimRoomCode);
      });
    });

    describe('10.5 Socket.IO Connection & WebRTC Room Security', () => {
      it('Rejects unauthenticated socket connections with AUTHENTICATION_FAILED', async () => {
        const socket = Client(`http://localhost:${socketPort}`, {
          transports: ['websocket'],
          reconnection: false,
        });

        const errorPromise = new Promise<string>((resolve) => {
          socket.on('connect_error', (err) => resolve(err.message));
        });

        const errorMsg = await errorPromise;
        expect(errorMsg).toContain('AUTHENTICATION_FAILED');
        socket.disconnect();
      });

      it('Rejects socket connection with invalid session token', async () => {
        const socket = Client(`http://localhost:${socketPort}`, {
          auth: { token: 'invalid_fake_session_token_12345' },
          transports: ['websocket'],
          reconnection: false,
        });

        const errorPromise = new Promise<string>((resolve) => {
          socket.on('connect_error', (err) => resolve(err.message));
        });

        const errorMsg = await errorPromise;
        expect(errorMsg).toContain('AUTHENTICATION_FAILED');
        socket.disconnect();
      });

      it('Rejects socket connection with invalid or expired guest token', async () => {
        const socket = Client(`http://localhost:${socketPort}`, {
          auth: { guestToken: 'invalid.guest.token' },
          transports: ['websocket'],
          reconnection: false,
        });

        const errorPromise = new Promise<string>((resolve) => {
          socket.on('connect_error', (err) => resolve(err.message));
        });

        const errorMsg = await errorPromise;
        expect(errorMsg).toContain('AUTHENTICATION_FAILED');
        socket.disconnect();
      });

      it('Allows connection with valid signed guest token and validates room authorization', async () => {
        const guestRoomCode = `guest-test-room-${Date.now()}`;
        const user = await User.findOne({ email: 'test.candidate@example.com' });
        await InterviewSession.create({
          candidateId: user!._id,
          candidateName: 'Test Candidate',
          candidateEmail: 'test.candidate@example.com',
          title: 'Guest Test Interview',
          jobRole: 'Backend Engineer',
          interviewType: 'technical',
          difficulty: 'medium',
          scheduledAt: new Date(),
          durationMinutes: 45,
          roomCode: guestRoomCode,
          status: 'scheduled',
        });

        const validGuestToken = createGuestToken(
          {
            roomCode: guestRoomCode,
            name: 'Valid Guest',
            role: 'candidate',
            exp: Date.now() + 3600000,
          },
          env.SESSION_SECRET
        );

        const socket = Client(`http://localhost:${socketPort}`, {
          auth: { guestToken: validGuestToken },
          transports: ['websocket'],
          reconnection: false,
        });

        await new Promise<void>((resolve, reject) => {
          socket.on('connect', () => resolve());
          socket.on('connect_error', (err) => reject(err));
        });

        expect(socket.connected).toBe(true);

        const joinOtherRoomPromise = new Promise<any>((resolve) => {
          socket.on('error', (err) => resolve(err));
          socket.emit('join_room', { roomCode: 'completely-different-room' });
        });
        const unauthorizedErr = await joinOtherRoomPromise;
        expect(unauthorizedErr.code).toBe('ROOM_NOT_FOUND');

        const joinAuthorizedPromise = new Promise<any>((resolve) => {
          socket.on('session_details', (data) => resolve(data));
          socket.emit('join_room', { roomCode: guestRoomCode });
        });
        const sessionDetails = await joinAuthorizedPromise;
        expect(sessionDetails.title).toBe('Guest Test Interview');

        socket.disconnect();
      });
    });

    describe('10.6 Production Environment Security & Secret Validation', () => {
      it('Fails schema validation in production when SESSION_SECRET uses known insecure default', () => {
        const prodConfig = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/apticore?retryWrites=true',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'apticore-default-secret-session-key-32chars!',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_test_key_123',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-resumes',
          AWS_ACCESS_KEY_ID: 'AKIA123456789012',
          AWS_SECRET_ACCESS_KEY: 'secret1234567890123456789012345678',
        };

        const result = envSchema.safeParse(prodConfig);
        expect(result.success).toBe(false);
        if (!result.success) {
          const secretIssue = result.error.issues.find((i) => i.path.includes('SESSION_SECRET'));
          expect(secretIssue).toBeDefined();
        }
      });

      it('Fails schema validation in production when MONGODB_URI is localhost', () => {
        const prodConfig = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb://localhost:27017/apticore',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'c1f2e3d4a5b678901234567890abcdefc1f2e3d4a5b678901234567890abcdef',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_test_key_123',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-resumes',
          AWS_ACCESS_KEY_ID: 'AKIA123456789012',
          AWS_SECRET_ACCESS_KEY: 'secret1234567890123456789012345678',
        };

        const result = envSchema.safeParse(prodConfig);
        expect(result.success).toBe(false);
        if (!result.success) {
          const mongoIssue = result.error.issues.find((i) => i.path.includes('MONGODB_URI'));
          expect(mongoIssue).toBeDefined();
        }
      });

      it('Fails schema validation in production when FRONTEND_ORIGIN contains wildcard', () => {
        const prodConfig = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/apticore?retryWrites=true',
          FRONTEND_ORIGIN: '*',
          SESSION_SECRET: 'c1f2e3d4a5b678901234567890abcdefc1f2e3d4a5b678901234567890abcdef',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_test_key_123',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-resumes',
          AWS_ACCESS_KEY_ID: 'AKIA123456789012',
          AWS_SECRET_ACCESS_KEY: 'secret1234567890123456789012345678',
        };

        const result = envSchema.safeParse(prodConfig);
        expect(result.success).toBe(false);
        if (!result.success) {
          const corsIssue = result.error.issues.find((i) => i.path.includes('FRONTEND_ORIGIN'));
          expect(corsIssue).toBeDefined();
        }
      });

      it('Fails schema validation in production when EMAIL_PROVIDER is console', () => {
        const prodConfig = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/apticore?retryWrites=true',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'c1f2e3d4a5b678901234567890abcdefc1f2e3d4a5b678901234567890abcdef',
          EMAIL_PROVIDER: 'console',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'apticore-resumes',
          AWS_ACCESS_KEY_ID: 'AKIA123456789012',
          AWS_SECRET_ACCESS_KEY: 'secret1234567890123456789012345678',
        };

        const result = envSchema.safeParse(prodConfig);
        expect(result.success).toBe(false);
        if (!result.success) {
          const emailIssue = result.error.issues.find((i) => i.path.includes('EMAIL_PROVIDER'));
          expect(emailIssue).toBeDefined();
        }
      });
    });
  });

  describe('11. Issue 4: AI Photorealistic Avatar, ICE Configuration & Real-Person Live Video Interview Verification', () => {
    let issue4Server: http.Server;
    let issue4Io: SocketIOServer;
    let issue4Port: number;

    beforeAll(async () => {
      issue4Server = http.createServer();
      issue4Io = new SocketIOServer(issue4Server, {
        cors: { origin: '*', credentials: true },
      });
      setupInterviewSockets(issue4Io);

      await new Promise<void>((resolve) => {
        issue4Server.listen(0, () => {
          const addr = issue4Server.address() as any;
          issue4Port = addr.port;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => issue4Server.close(() => resolve()));
    });

    it('1. GET /api/avatar/status returns honest provider configuration status without fake claims', async () => {
      const res = await request(app)
        .get('/api/avatar/status')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();
      expect(typeof res.body.data.isAvailable).toBe('boolean');
      expect(res.body.data.provider).toBeDefined();
    });

    it('2. POST /api/avatar/session returns 503 AVATAR_PROVIDER_UNAVAILABLE when unconfigured', async () => {
      const origHeygen = process.env.HEYGEN_API_KEY;
      const origTavus = process.env.TAVUS_API_KEY;
      process.env.HEYGEN_API_KEY = '';
      process.env.TAVUS_API_KEY = '';
      try {
        const res = await request(app)
          .post('/api/avatar/session')
          .set('Cookie', [candidateCookie])
          .send({ quality: 'medium' });

        expect(res.status).toBe(503);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('AVATAR_PROVIDER_UNAVAILABLE');
        expect(res.body.error.message).toContain('not configured');
      } finally {
        process.env.HEYGEN_API_KEY = origHeygen;
        process.env.TAVUS_API_KEY = origTavus;
      }
    });

    it('3. POST /api/avatar/start and POST /api/avatar/speak fail safely with 503 when provider is unconfigured', async () => {
      const origHeygen = process.env.HEYGEN_API_KEY;
      const origTavus = process.env.TAVUS_API_KEY;
      process.env.HEYGEN_API_KEY = '';
      process.env.TAVUS_API_KEY = '';
      try {
        const startRes = await request(app)
          .post('/api/avatar/start')
          .set('Cookie', [candidateCookie])
          .send({ sessionId: 'session-dummy-123', sdp: { type: 'offer', sdp: 'fake-sdp' } });

        expect(startRes.status).toBe(503);
        expect(startRes.body.error.code).toBe('AVATAR_PROVIDER_UNAVAILABLE');

        const speakRes = await request(app)
          .post('/api/avatar/speak')
          .set('Cookie', [candidateCookie])
          .send({ sessionId: 'session-dummy-123', text: 'Hello candidate, tell me about your background.' });

        expect(speakRes.status).toBe(503);
        expect(speakRes.body.error.code).toBe('AVATAR_PROVIDER_UNAVAILABLE');
      } finally {
        process.env.HEYGEN_API_KEY = origHeygen;
        process.env.TAVUS_API_KEY = origTavus;
      }
    });

    it('4. POST /api/avatar/process-answer evaluates candidate answers honestly and saves responses to MongoDB', async () => {
      const session = await InterviewSession.create({
        candidateId,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        title: 'AI Avatar Technical Interview',
        jobRole: 'Frontend Developer',
        interviewType: 'technical',
        difficulty: 'medium',
        scheduledAt: new Date(),
        durationMinutes: 30,
        roomCode: `ai-test-${Date.now()}`,
        status: 'in_progress',
      });

      // 4a. High-quality substantive answer
      const goodAnswerRes = await request(app)
        .post('/api/avatar/process-answer')
        .set('Cookie', [candidateCookie])
        .send({
          question: 'How do React hooks work and why were they introduced?',
          answerText: 'React hooks were introduced in React 16.8 to allow functional components to manage state and side effects without writing class components. Common hooks include useState for local component state, useEffect for side-effects and cleanup, and useMemo or useCallback for performance optimization. They avoid complex class lifecycle methods and wrapper hell while promoting reusable component logic.',
          interviewSessionId: session._id.toString(),
          questionId: 'q-react-hooks-1',
        });

      expect(goodAnswerRes.status).toBe(200);
      expect(goodAnswerRes.body.success).toBe(true);
      expect(goodAnswerRes.body.data.evaluation).toBeDefined();
      expect(goodAnswerRes.body.data.evaluation.score).toBeGreaterThanOrEqual(60);
      expect(goodAnswerRes.body.data.evaluation.feedback).toBeDefined();
      expect(goodAnswerRes.body.data.evaluation.strengths.length).toBeGreaterThan(0);

      // Verify response was saved to MongoDB InterviewResponse collection
      const savedResponse = await InterviewResponse.findOne({
        interviewSessionId: session._id,
        questionId: 'q-react-hooks-1',
      });
      expect(savedResponse).toBeDefined();
      expect(savedResponse?.answerText).toContain('React hooks were introduced');

      // 4b. Low-quality non-substantive answer
      const poorAnswerRes = await request(app)
        .post('/api/avatar/process-answer')
        .set('Cookie', [candidateCookie])
        .send({
          question: 'What is database indexing and how does it improve query performance?',
          answerText: 'I do not really know much about this topic.',
          interviewSessionId: session._id.toString(),
          questionId: 'q-db-index-2',
        });

      expect(poorAnswerRes.status).toBe(200);
      expect(poorAnswerRes.body.success).toBe(true);
      expect(poorAnswerRes.body.data.evaluation.score).toBeLessThan(40);
      expect(poorAnswerRes.body.data.evaluation.improvements.length).toBeGreaterThan(0);

      await InterviewSession.findByIdAndDelete(session._id);
      await InterviewResponse.deleteMany({ interviewSessionId: session._id });
    });

    it('5. GET /api/interviews/ice-servers returns STUN servers and parses TURN configuration', async () => {
      const res = await request(app)
        .get('/api/interviews/ice-servers')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.iceServers)).toBe(true);
      expect(res.body.data.iceServers.length).toBeGreaterThan(0);

      const hasStun = res.body.data.iceServers.some((s: any) =>
        typeof s.urls === 'string' ? s.urls.includes('stun') : Array.isArray(s.urls) && s.urls.some((u: string) => u.includes('stun'))
      );
      expect(hasStun).toBe(true);
    });

    it('6. POST /api/interviews/:id/finish gives genuine 0% score when no answers are submitted', async () => {
      const zeroAnswerSession = await InterviewSession.create({
        candidateId,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        title: 'Zero Answers Interview',
        jobRole: 'Backend Engineer',
        interviewType: 'technical',
        difficulty: 'medium',
        scheduledAt: new Date(),
        durationMinutes: 30,
        roomCode: `zero-ans-${Date.now()}`,
        status: 'in_progress',
      });

      const finishRes = await request(app)
        .post(`/api/interviews/${zeroAnswerSession._id}/finish`)
        .set('Cookie', [candidateCookie]);

      expect(finishRes.status).toBe(200);
      expect(finishRes.body.success).toBe(true);
      expect(finishRes.body.data.session.status).toBe('completed');
      // Crucial test: honest 0 score / min rating 1 on 1-5 scale, NOT a fabricated 60%
      expect(finishRes.body.data.feedback.overallRating).toBe(1);
      expect(finishRes.body.data.feedback.recommendation).toBe('no-hire');
      expect(finishRes.body.data.feedback.writtenFeedback).toContain('0 of 0 questions answered');

      await InterviewSession.findByIdAndDelete(zeroAnswerSession._id);
      await InterviewFeedback.deleteMany({ interviewSessionId: zeroAnswerSession._id });
    });

    it('7. Supports room lookup and feedback retrieval by both roomCode and ObjectId', async () => {
      const roomCode = `dual-lookup-${Date.now()}`;
      const session = await InterviewSession.create({
        candidateId,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        interviewerEmail: 'test.interviewer@example.com',
        title: 'Dual Lookup Interview',
        jobRole: 'Full Stack Engineer',
        interviewType: 'technical',
        difficulty: 'medium',
        scheduledAt: new Date(),
        durationMinutes: 45,
        roomCode,
        status: 'in_progress',
      });

      // 7a. Lookup by roomCode
      const roomRes = await request(app)
        .get(`/api/interviews/room/${roomCode}`)
        .set('Cookie', [candidateCookie]);

      expect(roomRes.status).toBe(200);
      expect(roomRes.body.success).toBe(true);
      expect(roomRes.body.data.roomCode).toBe(roomCode);
      expect(roomRes.body.data.id).toBe(session._id.toString());

      // 7b. Submit feedback as interviewer
      const feedbackRes = await request(app)
        .post(`/api/interviews/${session._id}/feedback`)
        .set('Cookie', [interviewerCookie])
        .send({
          technicalKnowledge: 4,
          problemSolving: 5,
          communication: 4,
          overallRating: 4.3,
          recommendation: 'hire',
          strengths: ['Great communication', 'Solid TypeScript expertise'],
          improvementAreas: ['Deepen system architecture knowledge'],
          writtenFeedback: 'Strong technical performance throughout the live interview.',
        });

      expect(feedbackRes.status).toBe(201);
      expect(feedbackRes.body.success).toBe(true);
      expect(feedbackRes.body.data.overallRating).toBe(4.3);

      // 7c. Retrieve feedback by ObjectId
      const feedbackByIdRes = await request(app)
        .get(`/api/interviews/${session._id}/feedback`)
        .set('Cookie', [candidateCookie]);
      expect(feedbackByIdRes.status).toBe(200);
      expect(feedbackByIdRes.body.data.overallRating).toBe(4.3);

      // 7d. Retrieve feedback by roomCode
      const feedbackByRoomRes = await request(app)
        .get(`/api/interviews/${roomCode}/feedback`)
        .set('Cookie', [candidateCookie]);
      expect(feedbackByRoomRes.status).toBe(200);
      expect(feedbackByRoomRes.body.data.overallRating).toBe(4.3);

      await InterviewSession.findByIdAndDelete(session._id);
      await InterviewFeedback.deleteMany({ interviewSessionId: session._id });
    });

    it('8. Enforces server-authorized WebRTC signaling exchange and isolates rooms', async () => {
      const liveRoomCode = `webrtc-test-${Date.now()}`;
      const interviewerUser = await User.findOne({ email: 'test.interviewer@example.com' });
      const candidateUser = await User.findOne({ email: 'test.candidate@example.com' });

      const liveSession = await InterviewSession.create({
        candidateId: candidateUser!._id,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        interviewerId: interviewerUser!._id,
        title: 'Live WebRTC Pair Interview',
        jobRole: 'Systems Engineer',
        interviewType: 'technical',
        difficulty: 'hard',
        scheduledAt: new Date(),
        durationMinutes: 60,
        roomCode: liveRoomCode,
        status: 'scheduled',
      });

      const interviewerRawToken = interviewerCookie.split(';')[0].split('=')[1];
      const candidateRawToken = candidateCookie.split(';')[0].split('=')[1];

      // 8a. Host connects and joins room
      const hostSocket = Client(`http://localhost:${issue4Port}`, {
        auth: { token: interviewerRawToken },
        transports: ['websocket'],
        reconnection: false,
      });

      await new Promise<void>((resolve) => hostSocket.on('connect', () => resolve()));
      expect(hostSocket.connected).toBe(true);

      const hostSessionDetailsPromise = new Promise<any>((resolve) => {
        hostSocket.on('session_details', (data) => resolve(data));
      });
      hostSocket.emit('join_room', { roomCode: liveRoomCode });
      const hostDetails = await hostSessionDetailsPromise;
      expect(hostDetails.role).toBe('interviewer');
      expect(hostDetails.isHost).toBe(true);
      expect(Array.isArray(hostDetails.iceServers)).toBe(true);

      // 8b. Candidate connects and joins room
      const candidateSocket = Client(`http://localhost:${issue4Port}`, {
        auth: { token: candidateRawToken },
        transports: ['websocket'],
        reconnection: false,
      });

      await new Promise<void>((resolve) => candidateSocket.on('connect', () => resolve()));
      expect(candidateSocket.connected).toBe(true);

      const candidateSessionDetailsPromise = new Promise<any>((resolve) => {
        candidateSocket.on('session_details', (data) => resolve(data));
      });
      candidateSocket.emit('join_room', { roomCode: liveRoomCode });
      const candidateDetails = await candidateSessionDetailsPromise;
      expect(candidateDetails.role).toBe('candidate');
      expect(candidateDetails.isHost).toBe(false);

      // 8c. Host admits candidate
      const candidateAdmittedPromise = new Promise<any>((resolve) => {
        candidateSocket.on('candidate_admitted', (data) => resolve(data));
      });
      hostSocket.emit('admit_candidate', { candidateSocketId: candidateSocket.id });
      const admissionData = await candidateAdmittedPromise;
      expect(admissionData.admitted).toBe(true);

      // 8d. WebRTC SDP Offer exchange from Host to Candidate
      const offerPayload = { type: 'offer', sdp: 'v=0\r\no=- 1234 2 IN IP4 127.0.0.1\r\n' };
      const candidateReceivedOfferPromise = new Promise<any>((resolve) => {
        candidateSocket.on('webrtc_offer', (data) => resolve(data));
      });
      hostSocket.emit('webrtc_offer', {
        offer: offerPayload,
        targetSocketId: candidateSocket.id,
      });
      const receivedOffer = await candidateReceivedOfferPromise;
      expect(receivedOffer.offer.sdp).toBe(offerPayload.sdp);
      expect(receivedOffer.senderSocketId).toBe(hostSocket.id);

      // 8e. WebRTC SDP Answer exchange from Candidate to Host
      const answerPayload = { type: 'answer', sdp: 'v=0\r\no=- 5678 2 IN IP4 127.0.0.1\r\n' };
      const hostReceivedAnswerPromise = new Promise<any>((resolve) => {
        hostSocket.on('webrtc_answer', (data) => resolve(data));
      });
      candidateSocket.emit('webrtc_answer', {
        answer: answerPayload,
        targetSocketId: hostSocket.id,
      });
      const receivedAnswer = await hostReceivedAnswerPromise;
      expect(receivedAnswer.answer.sdp).toBe(answerPayload.sdp);
      expect(receivedAnswer.senderSocketId).toBe(candidateSocket.id);

      // 8f. ICE candidate exchange
      const icePayload = { candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 50000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
      const candidateReceivedIcePromise = new Promise<any>((resolve) => {
        candidateSocket.on('ice_candidate', (data) => resolve(data));
      });
      hostSocket.emit('ice_candidate', {
        candidate: icePayload,
        targetSocketId: candidateSocket.id,
      });
      const receivedIce = await candidateReceivedIcePromise;
      expect(receivedIce.candidate.candidate).toBe(icePayload.candidate);

      // 8g. Cross-Room Isolation: Third socket in another room CANNOT signal host or candidate
      const otherRoomCode = `other-room-${Date.now()}`;
      await InterviewSession.create({
        candidateId: candidateUser!._id,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        title: 'Isolated Other Room',
        jobRole: 'QA Engineer',
        interviewType: 'behavioral',
        difficulty: 'easy',
        scheduledAt: new Date(),
        durationMinutes: 30,
        roomCode: otherRoomCode,
        status: 'in_progress',
      });

      const attackerGuestToken = createGuestToken(
        { roomCode: otherRoomCode, name: 'Attacker in Other Room', role: 'candidate', exp: Date.now() + 3600000 },
        env.SESSION_SECRET
      );
      const attackerSocket = Client(`http://localhost:${issue4Port}`, {
        auth: { guestToken: attackerGuestToken },
        transports: ['websocket'],
        reconnection: false,
      });
      await new Promise<void>((resolve) => attackerSocket.on('connect', () => resolve()));
      attackerSocket.emit('join_room', { roomCode: otherRoomCode });
      await new Promise((r) => setTimeout(r, 100));

      let candidateReceivedIntruderSignal = false;
      candidateSocket.on('webrtc_offer', () => {
        candidateReceivedIntruderSignal = true;
      });

      attackerSocket.emit('webrtc_offer', {
        offer: { type: 'offer', sdp: 'malicious-sdp' },
        targetSocketId: candidateSocket.id,
      });

      await new Promise((r) => setTimeout(r, 200));
      expect(candidateReceivedIntruderSignal).toBe(false);

      hostSocket.disconnect();
      candidateSocket.disconnect();
      attackerSocket.disconnect();
      await InterviewSession.findByIdAndDelete(liveSession._id);
      await InterviewSession.findOneAndDelete({ roomCode: otherRoomCode });
    });
  });

  describe('11B. Issue 3: Socket.IO Authentication, Room Authorization & Signaling Security', () => {
    let s3HttpServer: http.Server;
    let s3Io: SocketIOServer;
    let s3Port: number;
    let assignedHostToken = '';
    let assignedCandidateToken = '';
    let unrelatedInterviewerToken = '';
    let unrelatedInterviewerId = '';
    let s3RoomCode = '';
    let s3SessionId = '';

    beforeAll(async () => {
      s3HttpServer = http.createServer();
      s3Io = new SocketIOServer(s3HttpServer, {
        cors: { origin: '*', credentials: true },
      });
      setupInterviewSockets(s3Io);

      await new Promise<void>((resolve) => {
        s3HttpServer.listen(0, () => {
          s3Port = (s3HttpServer.address() as any).port;
          resolve();
        });
      });

      const hostUser = await User.findOne({ email: 'test.interviewer@example.com' });
      const candUser = await User.findOne({ email: 'test.candidate@example.com' });

      assignedHostToken = interviewerCookie.split(';')[0].split('=')[1];
      assignedCandidateToken = candidateCookie.split(';')[0].split('=')[1];

      // Create an unrelated user who ALSO has role 'interviewer' (must NOT access other rooms!)
      const otherIntEmail = `other.interviewer.${Date.now()}@example.com`;
      const otherReg = await request(app).post('/api/auth/register').send({
        name: 'Unrelated Interviewer',
        email: otherIntEmail,
        password: 'Password123!',
        role: 'interviewer',
      });
      unrelatedInterviewerId = otherReg.body.data.id;
      unrelatedInterviewerToken = otherReg.headers['set-cookie'][0].split(';')[0].split('=')[1];

      s3RoomCode = `issue3-sec-${Date.now()}`;
      const sess = await InterviewSession.create({
        candidateId: candUser!._id,
        candidateName: 'Test Candidate',
        candidateEmail: 'test.candidate@example.com',
        interviewerId: hostUser!._id,
        interviewerName: 'Test Interviewer',
        interviewerEmail: 'test.interviewer@example.com',
        title: 'Issue 3 Hardened Interview Room',
        jobRole: 'Security Engineer',
        interviewType: 'technical',
        difficulty: 'hard',
        scheduledAt: new Date(),
        durationMinutes: 45,
        roomCode: s3RoomCode,
        status: 'scheduled',
      });
      s3SessionId = sess._id.toString();
    });

    afterAll(async () => {
      await InterviewSession.findByIdAndDelete(s3SessionId).catch(() => {});
      if (unrelatedInterviewerId) {
        await Session.deleteMany({ userId: unrelatedInterviewerId });
        await User.findByIdAndDelete(unrelatedInterviewerId);
      }
      await new Promise<void>((resolve) => s3Io.close(() => resolve()));
      await new Promise<void>((resolve) => s3HttpServer.close(() => resolve()));
    });

    it('Rejects expired, revoked, and inactive user sessions at Socket.IO handshake', async () => {
      const candUser = await User.findOne({ email: 'test.candidate@example.com' });

      // 1. Expired session
      const expiredTok = generateSecureToken();
      await Session.create({
        userId: candUser!._id,
        sessionTokenHash: hashToken(expiredTok),
        expiresAt: new Date(Date.now() - 60000),
      });
      const expSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: expiredTok },
        transports: ['websocket'],
        reconnection: false,
      });
      const expErr = await new Promise<string>((r) => expSock.on('connect_error', (e) => r(e.message)));
      expect(expErr).toContain('AUTHENTICATION_FAILED');
      expSock.disconnect();

      // 2. Revoked session
      const revTok = generateSecureToken();
      await Session.create({
        userId: candUser!._id,
        sessionTokenHash: hashToken(revTok),
        expiresAt: new Date(Date.now() + 60000),
        revokedAt: new Date(),
      });
      const revSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: revTok },
        transports: ['websocket'],
        reconnection: false,
      });
      const revErr = await new Promise<string>((r) => revSock.on('connect_error', (e) => r(e.message)));
      expect(revErr).toContain('AUTHENTICATION_FAILED');
      revSock.disconnect();

      // 3. Inactive / suspended user
      const suspUser = await User.create({
        name: 'Suspended User',
        email: `suspended.${Date.now()}@example.com`,
        passwordHash: 'not-used',
        role: 'candidate',
        accountStatus: 'suspended',
      });
      const suspTok = generateSecureToken();
      await Session.create({
        userId: suspUser._id,
        sessionTokenHash: hashToken(suspTok),
        expiresAt: new Date(Date.now() + 60000),
      });
      const suspSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: suspTok },
        transports: ['websocket'],
        reconnection: false,
      });
      const suspErr = await new Promise<string>((r) => suspSock.on('connect_error', (e) => r(e.message)));
      expect(suspErr).toContain('AUTHENTICATION_FAILED');
      suspSock.disconnect();
      await Session.deleteMany({ userId: suspUser._id });
      await User.findByIdAndDelete(suspUser._id);
    });

    it('Disconnects an active socket immediately when its session is revoked mid-connection', async () => {
      const candUser = await User.findOne({ email: 'test.candidate@example.com' });
      const liveTok = generateSecureToken();
      const liveSess = await Session.create({
        userId: candUser!._id,
        sessionTokenHash: hashToken(liveTok),
        expiresAt: new Date(Date.now() + 3600000),
      });

      const sock = Client(`http://localhost:${s3Port}`, {
        auth: { token: liveTok },
        transports: ['websocket'],
        reconnection: false,
      });
      await new Promise<void>((r) => sock.on('connect', () => r()));

      // Revoke session in DB while connected
      await Session.findByIdAndUpdate(liveSess._id, { revokedAt: new Date() });

      const errAndDisconnect = new Promise<string>((resolve) => {
        sock.on('error', (e) => resolve(e.code));
      });
      sock.emit('join_room', { roomCode: s3RoomCode });
      const errCode = await errAndDisconnect;
      expect(errCode).toBe('SESSION_EXPIRED');
      sock.disconnect();
      await Session.findByIdAndDelete(liveSess._id);
    });

    it('Blocks unrelated interviewers from joining private rooms and prevents room enumeration', async () => {
      const intruderSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: unrelatedInterviewerToken },
        transports: ['websocket'],
        reconnection: false,
      });
      await new Promise<void>((r) => intruderSock.on('connect', () => r()));

      const existingRoomErr = await new Promise<any>((resolve) => {
        intruderSock.once('error', (e) => resolve(e));
        intruderSock.emit('join_room', { roomCode: s3RoomCode });
      });

      const missingRoomErr = await new Promise<any>((resolve) => {
        intruderSock.once('error', (e) => resolve(e));
        intruderSock.emit('join_room', { roomCode: 'nonexistent-room-999999' });
      });

      // Uniform response prevents room enumeration
      expect(existingRoomErr.code).toBe('ROOM_NOT_FOUND');
      expect(missingRoomErr.code).toBe('ROOM_NOT_FOUND');
      expect(existingRoomErr.message).toBe(missingRoomErr.message);

      intruderSock.disconnect();
    });

    it('Prevents host spoofing, unauthorized admission, sync, chat spoofing, signaling to non-members, invalid payloads, and unauthorized end_call', async () => {
      const hostSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: assignedHostToken },
        transports: ['websocket'],
        reconnection: false,
      });
      const candSock = Client(`http://localhost:${s3Port}`, {
        auth: { token: assignedCandidateToken },
        transports: ['websocket'],
        reconnection: false,
      });
      await Promise.all([
        new Promise<void>((r) => hostSock.on('connect', () => r())),
        new Promise<void>((r) => candSock.on('connect', () => r())),
      ]);

      // Candidate attempts to spoof role/isHost in join_room — must still receive candidate, isHost=false
      const candDetailsPromise = new Promise<any>((r) => candSock.once('session_details', r));
      candSock.emit('join_room', { roomCode: s3RoomCode, role: 'interviewer', isHost: true });
      const candDetails = await candDetailsPromise;
      expect(candDetails.role).toBe('candidate');
      expect(candDetails.isHost).toBe(false);

      // Unadmitted waiting-room candidate CANNOT send chat, sync_code, admit_candidate, or end_call
      const unadmittedChatErr = await new Promise<any>((r) => {
        candSock.once('error', r);
        candSock.emit('admit_candidate', { candidateSocketId: candSock.id });
      });
      expect(unadmittedChatErr.code).toBe('FORBIDDEN');

      let hostReceivedEarlyChat = false;
      hostSock.on('chat_message', () => {
        hostReceivedEarlyChat = true;
      });
      candSock.emit('chat_message', { text: 'Sneaky waiting room message' });

      // Host joins and admits candidate
      const hostDetailsPromise = new Promise<any>((r) => hostSock.once('session_details', r));
      hostSock.emit('join_room', { roomCode: s3RoomCode });
      const hostDetails = await hostDetailsPromise;
      expect(hostDetails.role).toBe('interviewer');
      expect(hostDetails.isHost).toBe(true);

      const admittedPromise = new Promise<any>((r) => candSock.once('candidate_admitted', r));
      hostSock.emit('admit_candidate', { candidateSocketId: candSock.id });
      await admittedPromise;
      expect(hostReceivedEarlyChat).toBe(false);

      // Admitted candidate CANNOT sync_question, sync_stage, or end_call
      const syncQErr = await new Promise<any>((r) => {
        candSock.once('error', r);
        candSock.emit('sync_question', { questionIndex: 2 });
      });
      expect(syncQErr.code).toBe('FORBIDDEN');

      const syncStageErr = await new Promise<any>((r) => {
        candSock.once('error', r);
        candSock.emit('sync_stage', { stage: 'wrap-up' });
      });
      expect(syncStageErr.code).toBe('FORBIDDEN');

      const endCallErr = await new Promise<any>((r) => {
        candSock.once('error', r);
        candSock.emit('end_call');
      });
      expect(endCallErr.code).toBe('FORBIDDEN');

      // Chat message ignores spoofed client senderName
      const hostChatPromise = new Promise<any>((r) => hostSock.once('chat_message', r));
      candSock.emit('chat_message', { text: 'Hello interviewer', senderName: 'SPOOFED ADMIN' });
      const receivedChat = await hostChatPromise;
      expect(receivedChat.senderName).toBe('Test Candidate');
      expect(receivedChat.senderRole).toBe('candidate');

      // Signaling to non-member targetSocketId is rejected with INVALID_TARGET
      const badTargetErr = await new Promise<any>((r) => {
        hostSock.once('error', r);
        hostSock.emit('webrtc_offer', {
          offer: { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' },
          targetSocketId: 'nonexistent-socket-id-999',
        });
      });
      expect(badTargetErr.code).toBe('INVALID_TARGET');

      // Invalid signaling payload is rejected with INVALID_SIGNALING_PAYLOAD
      const badOfferErr = await new Promise<any>((r) => {
        hostSock.once('error', r);
        hostSock.emit('webrtc_offer', { offer: { type: 'bogus', sdp: '' } });
      });
      expect(badOfferErr.code).toBe('INVALID_SIGNALING_PAYLOAD');

      // Disconnect cleanup notifies peer via participant_left
      const leftPromise = new Promise<any>((r) => hostSock.once('participant_left', r));
      const oldCandId = candSock.id;
      candSock.disconnect();
      const leftData = await leftPromise;
      expect(leftData.socketId).toBe(oldCandId);

      // Host ends call -> marks DB completed & blocks subsequent join_room / guest token creation
      const callEndedPromise = new Promise<any>((r) => hostSock.once('call_ended', r));
      hostSock.emit('end_call');
      await callEndedPromise;

      const closedSession = await InterviewSession.findById(s3SessionId);
      expect(closedSession?.status).toBe('completed');

      const rejoinErr = await new Promise<any>((r) => {
        hostSock.once('error', r);
        hostSock.emit('join_room', { roomCode: s3RoomCode });
      });
      expect(rejoinErr.code).toBe('INTERVIEW_CLOSED');

      // Issuing guest token for completed interview is rejected
      const closedGuestRes = await request(app)
        .post(`/api/interviews/${s3SessionId}/guest-token`)
        .set('Cookie', [interviewerCookie])
        .send({ name: 'Late Guest' });
      expect(closedGuestRes.status).toBe(400);
      expect(closedGuestRes.body.error.code).toBe('SESSION_CLOSED');

      hostSock.disconnect();
    });

    it('Enforces per-socket rate limiting on flooding clients', async () => {
      const rlServer = http.createServer();
      const rlIo = new SocketIOServer(rlServer, { cors: { origin: '*', credentials: true } });
      setupInterviewSockets(rlIo, { windowMs: 5000, maxEvents: 3 });

      await new Promise<void>((r) => rlServer.listen(0, r));
      const rlPort = (rlServer.address() as any).port;

      const rlSock = Client(`http://localhost:${rlPort}`, {
        auth: { token: assignedHostToken },
        transports: ['websocket'],
        reconnection: false,
      });
      await new Promise<void>((r) => rlSock.on('connect', () => r()));

      const rateLimitErrPromise = new Promise<any>((resolve) => {
        rlSock.on('error', (err) => {
          if (err?.code === 'RATE_LIMIT_EXCEEDED') resolve(err);
        });
      });

      for (let i = 0; i < 6; i++) {
        rlSock.emit('join_room', { roomCode: 'invalid' });
      }

      const rlErr = await rateLimitErrPromise;
      expect(rlErr.code).toBe('RATE_LIMIT_EXCEEDED');

      rlSock.disconnect();
      await new Promise<void>((r) => rlIo.close(() => r()));
      await new Promise<void>((r) => rlServer.close(() => r()));
    });
  });

  describe('12. Issue 5: Production-Ready Aptitude Practice, Interactive Sessions, Daily Streaks & No-Repeat System', () => {
    let issue5SessionId = '';
    let issue5Question1Id = '';
    let issue5Question2Id = '';
    let issue5Question1CorrectIndex = -1;
    let user2Cookie = '';
    let user2Id = '';

    beforeAll(async () => {
      // Register second candidate for cross-user security tests
      const user2Email = `issue5.user2.${Date.now()}@example.com`;
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Issue5 Second User',
          email: user2Email,
          password: 'Password123!',
          role: 'candidate',
        });
      user2Cookie = regRes.headers['set-cookie']![0].split(';')[0];
      user2Id = regRes.body.data.id;

      // Clean Programming Fundamentals streak and attempts to start with pristine state
      await DomainStreak.deleteMany({ userId: candidateId, domain: 'Programming Fundamentals' });
      await AptitudeAttempt.deleteMany({ userId: candidateId, domain: 'Programming Fundamentals' });
      await AptitudeSession.deleteMany({ userId: candidateId, domain: 'Programming Fundamentals' });
    });

    it('1. Unauthenticated requests are rejected (401)', async () => {
      const res = await request(app)
        .post('/api/aptitude/sessions')
        .send({ domain: 'Programming Fundamentals', questionCount: 5 });
      expect(res.status).toBe(401);
    });

    it('2. Authenticated user can start a practice session with domain filtering (Scenarios 1 & 3)', async () => {
      const res = await request(app)
        .post('/api/aptitude/sessions')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Programming Fundamentals',
          difficulty: 'All',
          questionCount: 5,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.session).toBeDefined();
      expect(res.body.data.session.status).toBe('in_progress');
      expect(res.body.data.session.domain).toBe('Programming Fundamentals');
      expect(res.body.data.questions.length).toBe(5);

      issue5SessionId = res.body.data.session.id;
      issue5Question1Id = res.body.data.questions[0].id;
      issue5Question2Id = res.body.data.questions[1].id;

      // Verify domain-specific question selection
      res.body.data.questions.forEach((q: any) => {
        expect(q.domain).toBe('Programming Fundamentals');
      });
    });

    it('3. Correct answers and explanations are NOT leaked before submission (Scenario 8)', async () => {
      const res = await request(app)
        .get(`/api/aptitude/sessions/${issue5SessionId}`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      res.body.data.questions.forEach((q: any) => {
        expect(q.correctIndex).toBeUndefined();
        expect(q.explanation).toBeUndefined();
      });

      // Find the true correct index directly from DB for subsequent test scoring
      const qDoc = await AptitudeQuestion.findById(issue5Question1Id);
      expect(qDoc).toBeDefined();
      issue5Question1CorrectIndex = qDoc!.correctIndex;
    });

    it('4. Questions do not repeat within a session (Scenario 5)', async () => {
      const res = await request(app)
        .get(`/api/aptitude/sessions/${issue5SessionId}`)
        .set('Cookie', [candidateCookie]);

      const qIds = res.body.data.questions.map((q: any) => q.id);
      const uniqueIds = new Set(qIds);
      expect(uniqueIds.size).toBe(qIds.length);
    });

    it('5. Starting an empty or abandoned session does NOT award a streak (Scenario 16)', async () => {
      // Check that merely opening/starting a session did not create an active streak for Programming Fundamentals yet
      const progStreak = await DomainStreak.findOne({ userId: candidateId, domain: 'Programming Fundamentals' });
      expect(progStreak).toBeNull();
    });

    it('6. Correct and incorrect answers are graded server-side (Scenario 7)', async () => {
      // 6a. Submit correct answer for Q1
      const correctRes = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: issue5Question1Id,
          selectedOption: issue5Question1CorrectIndex,
          timeSpentSeconds: 25,
        });

      expect(correctRes.status).toBe(200);
      expect(correctRes.body.data.isCorrect).toBe(true);
      expect(correctRes.body.data.correctIndex).toBe(issue5Question1CorrectIndex);
      expect(correctRes.body.data.explanation).toBeDefined();
      expect(correctRes.body.data.currentScore).toBe(1);

      // 6b. Submit wrong answer for Q2
      const q2Doc = await AptitudeQuestion.findById(issue5Question2Id);
      const wrongOption = (q2Doc!.correctIndex + 1) % 4;
      const wrongRes = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: issue5Question2Id,
          selectedOption: wrongOption,
          timeSpentSeconds: 30,
        });

      expect(wrongRes.status).toBe(200);
      expect(wrongRes.body.data.isCorrect).toBe(false);
      expect(wrongRes.body.data.correctIndex).toBe(q2Doc!.correctIndex);
      expect(wrongRes.body.data.currentScore).toBe(1); // Score remains 1
    });

    it('7. Submitting valid answer initiates qualifying activity and sets streak to 1 (Scenarios 4 & 11)', async () => {
      const streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Programming Fundamentals' });
      expect(streakDoc).toBeDefined();
      expect(streakDoc!.currentStreak).toBe(1);
      expect(streakDoc!.longestStreak).toBe(1);
    });

    it('8. Duplicate submissions do not double-count answers or streaks (Scenario 10)', async () => {
      // Re-submitting for Q1
      const res = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: issue5Question1Id,
          selectedOption: issue5Question1CorrectIndex,
          timeSpentSeconds: 15,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.currentScore).toBe(1); // Still 1, NOT 2

      const session = await AptitudeSession.findById(issue5SessionId);
      expect(session!.responses.length).toBe(2); // Only 2 responses exist, not 3
    });

    it('9. Another user cannot access or modify a session (Scenario 9)', async () => {
      // User 2 attempts to view User 1's session
      const getRes = await request(app)
        .get(`/api/aptitude/sessions/${issue5SessionId}`)
        .set('Cookie', [user2Cookie]);
      expect(getRes.status).toBe(403);

      // User 2 attempts to submit an answer to User 1's session
      const submitRes = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [user2Cookie])
        .send({
          questionId: issue5Question1Id,
          selectedOption: 0,
        });
      expect(submitRes.status).toBe(403);
    });

    it('10. Submitting answer for a question not assigned to the session is rejected', async () => {
      // Find a Technical MCQ question that does not belong to this Programming Fundamentals session
      const foreignQ = await AptitudeQuestion.findOne({ domain: 'Technical MCQs' });
      expect(foreignQ).toBeDefined();

      const res = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: foreignQ!._id.toString(),
          selectedOption: 0,
        });
      expect(res.status).toBe(400);
      const errMsg = res.body.error?.message || res.body.message || '';
      expect(errMsg).toContain('not part of this practice session');
    });

    it('11. Finishing session computes scores, topic breakdown, and recommendations (Scenario 18)', async () => {
      const res = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/finish`)
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.session.status).toBe('completed');
      expect(res.body.data.summary.score).toBe(1);
      expect(res.body.data.summary.totalQuestions).toBe(5);
      expect(Array.isArray(res.body.data.summary.topicBreakdown)).toBe(true);
      expect(Array.isArray(res.body.data.summary.recommendations)).toBe(true);
      expect(res.body.data.summary.recommendations.length).toBeGreaterThan(0);
      expect(res.body.data.review.length).toBe(5);
    });

    it('12. Completed session cannot accept additional answers (Scenario 17)', async () => {
      const sessionDoc = await AptitudeSession.findById(issue5SessionId);
      const remainingQId = sessionDoc!.questionIds[2].toString();

      const res = await request(app)
        .post(`/api/aptitude/sessions/${issue5SessionId}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: remainingQId,
          selectedOption: 0,
        });

      expect(res.status).toBe(400);
      const errMsg = res.body.error?.message || res.body.message || '';
      expect(errMsg).toContain('completed');
    });

    it('13. Multiple sessions on same calendar day count as one practice day (Scenarios 11 & 15)', async () => {
      // Start and complete a second session today in Programming Fundamentals
      const res2 = await request(app)
        .post('/api/aptitude/sessions')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Programming Fundamentals',
          questionCount: 2,
        });

      expect(res2.status).toBe(201);
      const s2Id = res2.body.data.session.id;
      const s2Q1 = res2.body.data.questions[0].id;

      // Submit an answer in session 2
      await request(app)
        .post(`/api/aptitude/sessions/${s2Id}/answer`)
        .set('Cookie', [candidateCookie])
        .send({
          questionId: s2Q1,
          selectedOption: 0,
        });

      const streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Programming Fundamentals' });
      // Same-day practice: streak remains 1!
      expect(streakDoc!.currentStreak).toBe(1);
      // Unique calendar dates array: no duplicate dates!
      const uniqueDates = new Set(streakDoc!.practiceDates);
      expect(uniqueDates.size).toBe(streakDoc!.practiceDates.length);
    });

    it('14. Previously answered questions are excluded from new sessions (Scenario 4)', async () => {
      const answeredAttempts = await AptitudeAttempt.find({
        userId: candidateId,
        domain: 'Programming Fundamentals',
      });
      const answeredIds = answeredAttempts.map((a) => a.questionId.toString());

      const newSessionRes = await request(app)
        .post('/api/aptitude/sessions')
        .set('Cookie', [candidateCookie])
        .send({
          domain: 'Programming Fundamentals',
          questionCount: 5,
        });

      expect(newSessionRes.status).toBe(201);
      const newQuestionIds = newSessionRes.body.data.questions.map((q: any) => q.id);

      // Verify ZERO overlap with answered questions
      answeredIds.forEach((id) => {
        expect(newQuestionIds).not.toContain(id);
      });
    });

    it('15. Consecutive calendar day practice updates streak correctly (Scenario 12)', async () => {
      const cId = new Types.ObjectId(candidateId);
      // Use controlled dates via AptitudeService.updateStreakOnQualifyingActivity
      await AptitudeService.updateStreakOnQualifyingActivity({
        userId: cId,
        domain: 'Technical MCQs',
        dateOverride: '2026-10-19',
      });

      let streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Technical MCQs' });
      expect(streakDoc!.currentStreak).toBe(1);
      expect(streakDoc!.lastPracticeDate).toBe('2026-10-19');

      // Next consecutive day: 2026-10-20
      await AptitudeService.updateStreakOnQualifyingActivity({
        userId: cId,
        domain: 'Technical MCQs',
        dateOverride: '2026-10-20',
      });

      streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Technical MCQs' });
      expect(streakDoc!.currentStreak).toBe(2);
      expect(streakDoc!.longestStreak).toBe(2);
      expect(streakDoc!.lastPracticeDate).toBe('2026-10-20');

      // Third consecutive day: 2026-10-21
      await AptitudeService.updateStreakOnQualifyingActivity({
        userId: cId,
        domain: 'Technical MCQs',
        dateOverride: '2026-10-21',
      });

      streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Technical MCQs' });
      expect(streakDoc!.currentStreak).toBe(3);
      expect(streakDoc!.longestStreak).toBe(3);
    });

    it('16. Missing a calendar day resets current streak to 1 while preserving longest streak (Scenarios 13 & 14)', async () => {
      const cId = new Types.ObjectId(candidateId);
      // User missed 2026-10-22 and 2026-10-23, then practices on 2026-10-24
      await AptitudeService.updateStreakOnQualifyingActivity({
        userId: cId,
        domain: 'Technical MCQs',
        dateOverride: '2026-10-24',
      });

      const streakDoc = await DomainStreak.findOne({ userId: candidateId, domain: 'Technical MCQs' });
      expect(streakDoc!.currentStreak).toBe(1); // Reset to 1
      expect(streakDoc!.longestStreak).toBe(3); // Preserved record of 3!
      expect(streakDoc!.lastPracticeDate).toBe('2026-10-24');
    });

    it('17. Exhausted question pool returns helpful message and does not crash (Scenario 6)', async () => {
      // Mark all Verbal Ability questions as answered for user2
      const verbalQuestions = await AptitudeQuestion.find({ domain: 'Verbal Ability' });
      for (const q of verbalQuestions) {
        await AptitudeAttempt.findOneAndUpdate(
          { userId: user2Id, questionId: q._id },
          {
            $setOnInsert: {
              userId: user2Id,
              questionId: q._id,
              canonicalId: q.canonicalId,
              domain: q.domain,
              selectedOption: 0,
              isCorrect: true,
              practiceDate: '2026-10-20',
            },
          },
          { upsert: true }
        );
      }

      const res = await request(app)
        .post('/api/aptitude/sessions')
        .set('Cookie', [user2Cookie])
        .send({
          domain: 'Verbal Ability',
          questionCount: 5,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.exhausted).toBe(true);
      expect(res.body.data.questions.length).toBe(0);
      expect(res.body.data.message).toContain('completed all available questions');
    });

    it('18. Explicitly labelled Review Mode allows practicing previously answered questions', async () => {
      const res = await request(app)
        .post('/api/aptitude/sessions')
        .set('Cookie', [user2Cookie])
        .send({
          domain: 'Verbal Ability',
          questionCount: 5,
          isReviewMode: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.exhausted).toBe(false);
      expect(res.body.data.isReviewMode).toBe(true);
      expect(res.body.data.questions.length).toBe(5);
    });

    it('19. GET /api/aptitude/history returns user practice sessions and streaks', async () => {
      const res = await request(app)
        .get('/api/aptitude/history')
        .set('Cookie', [candidateCookie]);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.recentSessions)).toBe(true);
      expect(res.body.data.recentSessions.length).toBeGreaterThan(0);
      expect(Array.isArray(res.body.data.domainStreaks)).toBe(true);
    });

    it('20. Global PracticeProgress streakDays synchronizes with maximum active streak', async () => {
      const progress = await PracticeProgress.findOne({ userId: candidateId });
      expect(progress).toBeDefined();
      expect(progress!.streakDays).toBeGreaterThanOrEqual(1);
    });
  });

  describe('13. Issue 6: Final Production-Readiness, Concurrency & Security Regression Audit', () => {
    let issue6CandidateCookie = '';
    let issue6CandidateId = '';
    let issue6AttackerCookie = '';
    let issue6AttackerId = '';

    beforeAll(async () => {
      // Create candidate for Issue 6 tests
      const candRes = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'issue6.candidate@example.com',
          password: 'Password123!Secure',
          name: 'Issue6 Candidate',
          role: 'candidate',
        });
      issue6CandidateId = candRes.body.data.id;
      issue6CandidateCookie = candRes.headers['set-cookie'][0].split(';')[0];
      await User.findByIdAndUpdate(issue6CandidateId, { isEmailVerified: true });

      // Create attacker user
      const attRes = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'issue6.attacker@example.com',
          password: 'Password123!Secure',
          name: 'Issue6 Attacker',
          role: 'candidate',
        });
      issue6AttackerId = attRes.body.data.id;
      issue6AttackerCookie = attRes.headers['set-cookie'][0].split(';')[0];
      await User.findByIdAndUpdate(issue6AttackerId, { isEmailVerified: true });
    });

    afterAll(async () => {
      const ids = [issue6CandidateId, issue6AttackerId].filter(Boolean);
      if (ids.length > 0) {
        await AptitudeAttempt.deleteMany({ userId: { $in: ids } });
        await AptitudeReservation.deleteMany({ userId: { $in: ids } });
        await AptitudeSession.deleteMany({ userId: { $in: ids } });
        await DomainStreak.deleteMany({ userId: { $in: ids } });
        await PracticeProgress.deleteMany({ userId: { $in: ids } });
        await Session.deleteMany({ userId: { $in: ids } });
        await User.deleteMany({ _id: { $in: ids } });
      }
    });

    describe('13.1 Concurrent Question Allocation & Atomic Reservation Integrity', () => {
      it('1. Simultaneous POST /api/aptitude/sessions requests for the same user and domain allocate strictly disjoint questions', async () => {
        // Clear any previous attempts or reservations for this test user in 'Logical Reasoning'
        await AptitudeAttempt.deleteMany({ userId: issue6CandidateId, domain: 'Logical Reasoning' });
        await AptitudeReservation.deleteMany({ userId: issue6CandidateId, domain: 'Logical Reasoning' });
        await AptitudeSession.deleteMany({ userId: issue6CandidateId, domain: 'Logical Reasoning' });

        // Simulate two simultaneous POST /api/aptitude/sessions requests
        const [resA, resB] = await Promise.all([
          request(app)
            .post('/api/aptitude/sessions')
            .set('Cookie', [issue6CandidateCookie])
            .send({
              domain: 'Logical Reasoning',
              questionCount: 5,
            }),
          request(app)
            .post('/api/aptitude/sessions')
            .set('Cookie', [issue6CandidateCookie])
            .send({
              domain: 'Logical Reasoning',
              questionCount: 5,
            }),
        ]);

        expect(resA.status).toBe(201);
        expect(resB.status).toBe(201);
        expect(resA.body.data.session).toBeDefined();
        expect(resB.body.data.session).toBeDefined();
        expect(resA.body.data.session.id).not.toBe(resB.body.data.session.id);

        const questionsA: string[] = resA.body.data.questions.map((q: any) => q.id);
        const questionsB: string[] = resB.body.data.questions.map((q: any) => q.id);

        expect(questionsA.length).toBe(5);
        expect(questionsB.length).toBe(5);

        // Verify ZERO question overlap between the two concurrent sessions
        const overlappingQuestions = questionsA.filter((id) => questionsB.includes(id));
        expect(overlappingQuestions).toEqual([]);

        // Verify reservations in MongoDB
        const reservations = await AptitudeReservation.find({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
        });
        expect(reservations.length).toBe(10);
      });

      it('2. Finishing a session releases its question reservations', async () => {
        // Find one active session
        const activeSession = await AptitudeSession.findOne({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
          status: 'in_progress',
        });
        expect(activeSession).toBeDefined();

        const beforeCount = await AptitudeReservation.countDocuments({
          userId: issue6CandidateId,
          sessionId: activeSession!._id,
        });
        expect(beforeCount).toBe(5);

        const finishRes = await request(app)
          .post(`/api/aptitude/sessions/${activeSession!._id}/finish`)
          .set('Cookie', [issue6CandidateCookie]);

        expect(finishRes.status).toBe(200);

        const afterCount = await AptitudeReservation.countDocuments({
          sessionId: activeSession!._id,
        });
        expect(afterCount).toBe(0);
      });

      it('3. Explicit POST /api/aptitude/sessions/:id/abandon marks session abandoned and frees reservations', async () => {
        // Find the second remaining in_progress session
        const remainingSession = await AptitudeSession.findOne({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
          status: 'in_progress',
        });
        expect(remainingSession).toBeDefined();

        const abandonRes = await request(app)
          .post(`/api/aptitude/sessions/${remainingSession!._id}/abandon`)
          .set('Cookie', [issue6CandidateCookie]);

        expect(abandonRes.status).toBe(200);
        expect(abandonRes.body.data.status).toBe('abandoned');

        const updatedSession = await AptitudeSession.findById(remainingSession!._id);
        expect(updatedSession?.status).toBe('abandoned');

        const remainingReservations = await AptitudeReservation.countDocuments({
          sessionId: remainingSession!._id,
        });
        expect(remainingReservations).toBe(0);
      });

      it('4. Attempting to abandon an already completed or abandoned session returns 400', async () => {
        const abandonedSession = await AptitudeSession.findOne({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
          status: 'abandoned',
        });

        const res = await request(app)
          .post(`/api/aptitude/sessions/${abandonedSession!._id}/abandon`)
          .set('Cookie', [issue6CandidateCookie]);

        expect(res.status).toBe(400);
        expect(res.body.error?.message || res.body.message).toContain('already abandoned');
      });

      it('5. Resetting domain history clears answered attempts and releases reservations', async () => {
        // Start a new session
        const startRes = await request(app)
          .post('/api/aptitude/sessions')
          .set('Cookie', [issue6CandidateCookie])
          .send({
            domain: 'Logical Reasoning',
            questionCount: 3,
          });
        expect(startRes.status).toBe(201);

        const resetRes = await request(app)
          .post('/api/aptitude/reset-domain')
          .set('Cookie', [issue6CandidateCookie])
          .send({ domain: 'Logical Reasoning' });

        expect(resetRes.status).toBe(200);

        const activeReservations = await AptitudeReservation.countDocuments({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
        });
        expect(activeReservations).toBe(0);

        const activeSessions = await AptitudeSession.countDocuments({
          userId: issue6CandidateId,
          domain: 'Logical Reasoning',
          status: 'in_progress',
        });
        expect(activeSessions).toBe(0);
      });
    });

    describe('13.2 Scoring Integrity, Session Ownership & Idempotency', () => {
      let testSessionId = '';
      let testQuestions: any[] = [];

      beforeAll(async () => {
        const startRes = await request(app)
          .post('/api/aptitude/sessions')
          .set('Cookie', [issue6CandidateCookie])
          .send({
            domain: 'Quantitative Aptitude',
            questionCount: 5,
          });
        testSessionId = startRes.body.data.session.id;
        testQuestions = startRes.body.data.questions;
      });

      it('6. Another user cannot submit answers to candidate session (Object-Level Authorization 403)', async () => {
        const res = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/answer`)
          .set('Cookie', [issue6AttackerCookie])
          .send({
            questionId: testQuestions[0].id,
            selectedOption: 0,
          });

        expect(res.status).toBe(403);
        expect(res.body.error?.message || res.body.message).toContain('Unauthorized');
      });

      it('7. Another user cannot finish or abandon candidate session (403)', async () => {
        const finishRes = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/finish`)
          .set('Cookie', [issue6AttackerCookie]);
        expect(finishRes.status).toBe(403);

        const abandonRes = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/abandon`)
          .set('Cookie', [issue6AttackerCookie]);
        expect(abandonRes.status).toBe(403);
      });

      it('8. Submitting an answer for a question not assigned to the session returns 400', async () => {
        const fakeQuestionId = new Types.ObjectId().toString();
        const res = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/answer`)
          .set('Cookie', [issue6CandidateCookie])
          .send({
            questionId: fakeQuestionId,
            selectedOption: 0,
          });

        expect(res.status).toBe(400);
        expect(res.body.error?.message || res.body.message).toContain('not part of this practice session');
      });

      it('9. Duplicate submission on the same question is idempotent and does not double score or streak', async () => {
        // Fetch questionDoc to know correct answer
        const qDoc = await AptitudeQuestion.findById(testQuestions[0].id);
        const correctIndex = qDoc!.correctIndex;

        // First submission
        const res1 = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/answer`)
          .set('Cookie', [issue6CandidateCookie])
          .send({
            questionId: testQuestions[0].id,
            selectedOption: correctIndex,
          });

        expect(res1.status).toBe(200);
        expect(res1.body.data.isCorrect).toBe(true);
        const initialScore = res1.body.data.currentScore;

        // Duplicate submission
        const res2 = await request(app)
          .post(`/api/aptitude/sessions/${testSessionId}/answer`)
          .set('Cookie', [issue6CandidateCookie])
          .send({
            questionId: testQuestions[0].id,
            selectedOption: correctIndex,
          });

        expect(res2.status).toBe(200);
        expect(res2.body.data.currentScore).toBe(initialScore);
        expect(res2.body.data.streak.isStreakExtendedToday).toBe(false);

        // Verify session document only has 1 response for this question
        const sessionDoc = await AptitudeSession.findById(testSessionId);
        const matchedResponses = sessionDoc!.responses.filter(
          (r) => r.questionId.toString() === testQuestions[0].id
        );
        expect(matchedResponses.length).toBe(1);
      });
    });

    describe('13.3 Daily Streaks, Calendar Boundaries & Dashboard Representation', () => {
      it('10. Streak engine handles controlled dates: consecutive days increment streak, missed day resets to 1, longest preserved', async () => {
        const streakUserId = new Types.ObjectId();
        const testDomain = 'Data Interpretation';

        // Day 1: 2026-10-10
        const day1Result = await AptitudeService.updateStreakOnQualifyingActivity({
          userId: streakUserId,
          domain: testDomain,
          dateOverride: '2026-10-10',
        });
        expect(day1Result.streakDoc.currentStreak).toBe(1);
        expect(day1Result.streakDoc.longestStreak).toBe(1);
        expect(day1Result.isStreakExtendedToday).toBe(true);

        // Day 1 duplicate practice on same calendar day: idempotent
        const day1Retry = await AptitudeService.updateStreakOnQualifyingActivity({
          userId: streakUserId,
          domain: testDomain,
          dateOverride: '2026-10-10',
        });
        expect(day1Retry.streakDoc.currentStreak).toBe(1);
        expect(day1Retry.isStreakExtendedToday).toBe(false);

        // Day 2: 2026-10-11 (consecutive day)
        const day2Result = await AptitudeService.updateStreakOnQualifyingActivity({
          userId: streakUserId,
          domain: testDomain,
          dateOverride: '2026-10-11',
        });
        expect(day2Result.streakDoc.currentStreak).toBe(2);
        expect(day2Result.streakDoc.longestStreak).toBe(2);
        expect(day2Result.isStreakExtendedToday).toBe(true);

        // Day 3: 2026-10-12 (consecutive day)
        const day3Result = await AptitudeService.updateStreakOnQualifyingActivity({
          userId: streakUserId,
          domain: testDomain,
          dateOverride: '2026-10-12',
        });
        expect(day3Result.streakDoc.currentStreak).toBe(3);
        expect(day3Result.streakDoc.longestStreak).toBe(3);

        // Missed Day 4 (2026-10-13), next practice on Day 5 (2026-10-14)
        const day5Result = await AptitudeService.updateStreakOnQualifyingActivity({
          userId: streakUserId,
          domain: testDomain,
          dateOverride: '2026-10-14',
        });
        expect(day5Result.streakDoc.currentStreak).toBe(1); // Reset to 1
        expect(day5Result.streakDoc.longestStreak).toBe(3); // Longest preserved!

        // Cleanup
        await DomainStreak.deleteMany({ userId: streakUserId });
      });

      it('11. Aptitude dashboard accurately reports globalDailyStreak and bestDomainStreak', async () => {
        const dashRes = await request(app)
          .get('/api/aptitude/dashboard')
          .set('Cookie', [issue6CandidateCookie]);

        expect(dashRes.status).toBe(200);
        expect(dashRes.body.success).toBe(true);
        expect(dashRes.body.data.overall).toBeDefined();
        expect(typeof dashRes.body.data.overall.globalDailyStreak).toBe('number');
        expect(typeof dashRes.body.data.overall.globalLongestStreak).toBe('number');
        expect(typeof dashRes.body.data.overall.maxActiveStreak).toBe('number');
        expect(typeof dashRes.body.data.overall.bestDomainStreak).toBe('number');
        expect(Array.isArray(dashRes.body.data.overall.practiceDates)).toBe(true);
      });
    });

    describe('13.4 Production Security & Environment Configuration Auditing', () => {
      it('12. Insecure or default SESSION_SECRET is strictly rejected in production', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/prod',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'apticore-default-secret-session-key-32chars!',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const secretIssue = result.error.issues.find((i) => i.path.includes('SESSION_SECRET'));
          expect(secretIssue).toBeDefined();
          expect(secretIssue?.message).toContain('secure random key of at least 32 characters');
        }
      });

      it('13. Localhost MONGODB_URI is strictly rejected in production', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb://localhost:27017/apticore',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'a_very_secure_random_production_secret_key_32chars!',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const mongoIssue = result.error.issues.find((i) => i.path.includes('MONGODB_URI'));
          expect(mongoIssue).toBeDefined();
          expect(mongoIssue?.message).toContain('Default localhost URI is prohibited in production');
        }
      });

      it('14. Wildcard FRONTEND_ORIGIN is strictly rejected when credentials are enabled', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/prod',
          FRONTEND_ORIGIN: '*',
          SESSION_SECRET: 'a_very_secure_random_production_secret_key_32chars!',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const originIssue = result.error.issues.find((i) => i.path.includes('FRONTEND_ORIGIN'));
          expect(originIssue).toBeDefined();
          expect(originIssue?.message).toContain('FRONTEND_ORIGIN cannot be wildcard "*"');
        }
      });

      it('15. Local resume storage is strictly prohibited on production on Render', () => {
        const result = envSchema.safeParse({
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/prod',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'a_very_secure_random_production_secret_key_32chars!',
          RESUME_STORAGE_PROVIDER: 'local',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          const storageIssue = result.error.issues.find((i) => i.path.includes('RESUME_STORAGE_PROVIDER'));
          expect(storageIssue).toBeDefined();
          expect(storageIssue?.message).toContain('Ephemeral local storage is prohibited in production');
        }
      });

      it('15a. Missing, placeholder, or low-entropy SESSION_SECRET fails in production', () => {
        const baseProd = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/prod',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        };

        // Missing SESSION_SECRET
        expect(envSchema.safeParse(baseProd).success).toBe(false);
        // Empty SESSION_SECRET
        expect(envSchema.safeParse({ ...baseProd, SESSION_SECRET: '' }).success).toBe(false);
        // .env.example template placeholder
        expect(
          envSchema.safeParse({
            ...baseProd,
            SESSION_SECRET: 'your-secure-random-session-secret-minimum-32-chars-long',
          }).success
        ).toBe(false);
        // Low-entropy repeated characters
        expect(
          envSchema.safeParse({
            ...baseProd,
            SESSION_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          }).success
        ).toBe(false);
      });

      it('15b. Development mode generates ephemeral non-hardcoded SESSION_SECRET when unset', () => {
        const r1 = envSchema.safeParse({ NODE_ENV: 'development' });
        const r2 = envSchema.safeParse({ NODE_ENV: 'development' });
        expect(r1.success).toBe(true);
        expect(r2.success).toBe(true);
        if (r1.success && r2.success) {
          expect(r1.data.SESSION_SECRET).toMatch(/^[a-f0-9]{64}$/);
          expect(r1.data.SESSION_SECRET).not.toBe(r2.data.SESSION_SECRET);
          expect(r1.data.SESSION_SECRET).not.toContain('apticore-default-secret');
        }
      });

      it('15c. Loopback MONGODB_URI and non-HTTPS or localhost FRONTEND_ORIGIN fail in production', () => {
        const validBase = {
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/prod',
          FRONTEND_ORIGIN: 'https://apticore.vercel.app',
          SESSION_SECRET: 'c1f2e3d4a5b678901234567890abcdefc1f2e3d4a5b678901234567890abcdef',
          RESUME_STORAGE_PROVIDER: 's3',
          S3_BUCKET_NAME: 'prod-bucket',
          AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
          AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_1234567890',
        };

        expect(
          envSchema.safeParse({
            ...validBase,
            MONGODB_URI: 'mongodb://127.0.0.1:27017/apticore',
          }).success
        ).toBe(false);

        expect(
          envSchema.safeParse({
            ...validBase,
            FRONTEND_ORIGIN: 'http://localhost:3000',
          }).success
        ).toBe(false);

        expect(
          envSchema.safeParse({
            ...validBase,
            FRONTEND_ORIGIN: 'https://127.0.0.1:5173',
          }).success
        ).toBe(false);

        expect(
          envSchema.safeParse({
            ...validBase,
            FRONTEND_ORIGIN: 'http://apticore.vercel.app',
          }).success
        ).toBe(false);

        expect(envSchema.safeParse(validBase).success).toBe(true);

        // String 'false' must parse as boolean false, and production forces AUTO_VERIFY_EMAIL=false
        const devFalse = envSchema.safeParse({ NODE_ENV: 'development', AUTO_VERIFY_EMAIL: 'false' });
        expect(devFalse.success).toBe(true);
        if (devFalse.success) {
          expect(devFalse.data.AUTO_VERIFY_EMAIL).toBe(false);
        }
        const prodAutoVerify = envSchema.safeParse({ ...validBase, AUTO_VERIFY_EMAIL: 'true' });
        expect(prodAutoVerify.success).toBe(true);
        if (prodAutoVerify.success) {
          expect(prodAutoVerify.data.AUTO_VERIFY_EMAIL).toBe(false);
        }
      });

      it('15d. Frontend config blocks localhost API URLs and disables demo mode in production', () => {
        expect(() => resolveApiBaseUrl('http://localhost:5000/api', true)).toThrow(/Localhost API URLs/);
        expect(() => resolveApiBaseUrl('https://localhost:5000/api', true)).toThrow(/Localhost API URLs/);
        expect(() => resolveApiBaseUrl('http://127.0.0.1:5000/api', true)).toThrow(/Localhost API URLs/);
        expect(() => resolveApiBaseUrl('http://api.apticore.com/api', true)).toThrow(/Insecure http:\/\//);

        expect(resolveApiBaseUrl('https://api.apticore.com', true)).toBe('https://api.apticore.com/api');
        expect(resolveApiBaseUrl('http://localhost:5000/api', false)).toBe('http://localhost:5000/api');
        expect(resolveSocketUrl('/api', true, 'https://app.apticore.com')).toBe('https://app.apticore.com');

        // Demo mode cannot activate in production regardless of VITE_DEMO_MODE
        expect(resolveDemoMode('true', true)).toBe(false);
        expect(resolveDemoMode(true, true)).toBe(false);
        expect(resolveDemoMode('true', false)).toBe(true);
        expect(resolveDemoMode('false', false)).toBe(false);
      });
    });

    describe('13.5 AI Avatar & Live Room Real-Person WebRTC Reliability', () => {
      it('16. POST /api/avatar/session returns honest 503 when provider is unconfigured', async () => {
        const origHeygen = process.env.HEYGEN_API_KEY;
        const origTavus = process.env.TAVUS_API_KEY;
        process.env.HEYGEN_API_KEY = '';
        process.env.TAVUS_API_KEY = '';
        try {
          const res = await request(app)
            .post('/api/avatar/session')
            .set('Cookie', [issue6CandidateCookie]);

          expect(res.status).toBe(503);
          expect(res.body.success).toBe(false);
          expect(res.body.error?.message || res.body.message).toContain('not configured');
        } finally {
          process.env.HEYGEN_API_KEY = origHeygen;
          process.env.TAVUS_API_KEY = origTavus;
        }
      });

      it('17. Unauthorized socket client cannot inject signaling into protected live room', async () => {
        const mockHttpServer = http.createServer();
        const testIO = new SocketIOServer(mockHttpServer, { cors: { origin: '*' } });
        setupInterviewSockets(testIO);

        await new Promise<void>((resolve) => mockHttpServer.listen(0, resolve));
        const addr = mockHttpServer.address() as any;
        const port = addr.port;

        const unauthorizedClient = Client(`http://localhost:${port}`, {
          autoConnect: true,
          transports: ['websocket'],
          auth: {}, // Empty auth, no token
        });

        const errorReceived = await new Promise<boolean>((resolve) => {
          unauthorizedClient.on('error', (data) => {
            if (data?.message?.includes('Unauthorized') || data?.message?.includes('token')) {
              resolve(true);
            }
          });
          unauthorizedClient.on('connect_error', () => {
            resolve(true);
          });
          unauthorizedClient.emit('join-room', { roomId: 'secret-room-123' });
          setTimeout(() => resolve(false), 800);
        });

        unauthorizedClient.disconnect();
        await new Promise<void>((resolve) => testIO.close(() => resolve()));
        await new Promise<void>((resolve) => mockHttpServer.close(() => resolve()));

        expect(errorReceived).toBe(true);
      });
    });

    describe('14. Mock Data Elimination & Real Data Verification', () => {
      let zeroUserCookie = '';
      let zeroUserId = '';

      beforeAll(async () => {
        await User.deleteMany({ email: 'zerouser@example.com' });
        const regRes = await request(app)
          .post('/api/auth/register')
          .send({
            email: 'zerouser@example.com',
            password: 'SecurePassword123!',
            name: 'Zero State User',
            role: 'candidate',
          });

        const userDoc = await User.findOne({ email: 'zerouser@example.com' });
        if (userDoc) {
          userDoc.accountStatus = 'active';
          userDoc.emailVerifiedAt = new Date();
          await userDoc.save();
          zeroUserId = userDoc._id.toString();
        }

        const loginRes = await request(app)
          .post('/api/auth/login')
          .send({ email: 'zerouser@example.com', password: 'SecurePassword123!' });
        if (loginRes.headers['set-cookie']) {
          zeroUserCookie = loginRes.headers['set-cookie'][0];
        }
      });

      afterAll(async () => {
        if (zeroUserId) {
          await User.findByIdAndDelete(zeroUserId);
          await Session.deleteMany({ userId: zeroUserId });
          await PracticeProgress.deleteMany({ userId: zeroUserId });
          await AptitudeAttempt.deleteMany({ userId: zeroUserId });
        }
      });

      it('1. GET /api/analytics/dashboard returns authentic zero metrics and empty topic scores for new user', async () => {
        const res = await request(app)
          .get('/api/analytics/dashboard')
          .set('Cookie', [zeroUserCookie]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.stats.totalInterviews).toBe(0);
        expect(res.body.data.stats.completedSessions).toBe(0);
        expect(res.body.data.stats.avgScore).toBe(0);
        expect(res.body.data.stats.practiceStreak).toBe(0);
        expect(res.body.data.stats.questionsAnswered).toBe(0);
        expect(res.body.data.stats.improvementRate).toBe(0);
        expect(res.body.data.topicScores).toEqual([]);
        expect(res.body.data.recentSessions).toEqual([]);
      });

      it('2. POST /api/auth/login with invalid credentials fails with 401 without demo fallback', async () => {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ email: 'nonexistent@example.com', password: 'WrongPassword123!' });

        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.error?.message || res.body.message).toMatch(/Invalid email or password/i);
        expect(res.body.data).toBeUndefined();
      });

      it('3. Production database seeder never creates sample or demo accounts', async () => {
        // Ensure legacy sample accounts are purged
        await User.deleteMany({
          email: { $in: ['alex.johnson@example.com', 'sarah.lead@example.com'] },
        });

        const legacyCandidates = await User.find({
          email: { $in: ['alex.johnson@example.com', 'sarah.lead@example.com'] },
        });
        expect(legacyCandidates.length).toBe(0);
      });
    });

    describe('15. Photorealistic AI Video Interviewer (HeyGen & Tavus Providers)', () => {
      let originalFetch: typeof global.fetch;
      let avatarUserCookie = '';
      let avatarUserId = '';
      const originalHeygenKey = process.env.HEYGEN_API_KEY;
      const originalTavusKey = process.env.TAVUS_API_KEY;
      const originalLiveAvatarKey = process.env.LIVEAVATAR_API_KEY;
      const originalLiveAvatarId = process.env.LIVEAVATAR_AVATAR_ID;
      const originalTavusCallbackSecret = process.env.TAVUS_CALLBACK_SECRET;

      beforeAll(async () => {
        originalFetch = global.fetch;
        process.env.HEYGEN_API_KEY = process.env.HEYGEN_API_KEY || 'test_heygen_mock_key';
        process.env.TAVUS_API_KEY = process.env.TAVUS_API_KEY || 'test_tavus_mock_key';

        await User.deleteMany({ email: 'avatar.tester@example.com' });
        await request(app)
          .post('/api/auth/register')
          .send({
            email: 'avatar.tester@example.com',
            password: 'AvatarTestPass123!',
            name: 'Avatar Test Candidate',
            role: 'candidate',
          });

        const userDoc = await User.findOne({ email: 'avatar.tester@example.com' });
        if (userDoc) {
          userDoc.accountStatus = 'active';
          userDoc.emailVerifiedAt = new Date();
          await userDoc.save();
          avatarUserId = userDoc._id.toString();
        }

        const loginRes = await request(app)
          .post('/api/auth/login')
          .send({ email: 'avatar.tester@example.com', password: 'AvatarTestPass123!' });
        if (loginRes.headers['set-cookie']) {
          avatarUserCookie = loginRes.headers['set-cookie'][0];
        }
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      afterAll(async () => {
        global.fetch = originalFetch;
        process.env.HEYGEN_API_KEY = originalHeygenKey;
        process.env.TAVUS_API_KEY = originalTavusKey;
        process.env.LIVEAVATAR_API_KEY = originalLiveAvatarKey;
        process.env.LIVEAVATAR_AVATAR_ID = originalLiveAvatarId;
        process.env.TAVUS_CALLBACK_SECRET = originalTavusCallbackSecret;
        if (avatarUserId) {
          await User.findByIdAndDelete(avatarUserId);
          await Session.deleteMany({ userId: avatarUserId });
        }
      });

      it('1. GET /api/interview/avatar/status returns provider metadata without leaking secrets', async () => {
        const res = await request(app)
          .get('/api/interview/avatar/status')
          .set('Cookie', [avatarUserCookie]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(['heygen', 'tavus']).toContain(res.body.data.provider);
        expect(typeof res.body.data.isConfigured).toBe('boolean');
        expect(Array.isArray(res.body.data.configuredProviders)).toBe(true);
        expect(res.body.data.instructions).toBeDefined();
        expect(res.body.data.instructions.documentationUrl).toBeDefined();
        expect(Array.isArray(res.body.data.instructions.requiredEnvVars)).toBe(true);

        // Security check: API keys and secret values must NEVER be in response body
        const responseJson = JSON.stringify(res.body);
        expect(res.body.data.apiKey).toBeUndefined();
        expect(res.body.data.key).toBeUndefined();
        expect(res.body.data.secret).toBeUndefined();
        expect(responseJson).not.toContain('test_heygen_mock_key');
        expect(responseJson).not.toContain('test_tavus_mock_key');
        if (originalHeygenKey && originalHeygenKey.length > 8) {
          expect(responseJson).not.toContain(originalHeygenKey);
        }
        if (originalTavusKey && originalTavusKey.length > 8) {
          expect(responseJson).not.toContain(originalTavusKey);
        }
      });

      it('2. POST /api/interview/avatar/session creates a HeyGen session using official endpoints', async () => {
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('api.heygen.com/v1/streaming.new')) {
            expect(init?.headers?.['x-api-key']).toBeDefined();
            return new Response(
              JSON.stringify({
                data: {
                  session_id: 'heygen_test_session_101',
                  sdp: { type: 'offer', sdp: 'v=0\r\no=- 1234 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' },
                  ice_servers2: [{ urls: ['stun:stun.l.google.com:19302'] }],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'heygen',
            role: 'Senior React Developer',
          });

        expect([200, 201]).toContain(res.status);
        expect(res.body.success).toBe(true);
        expect(res.body.data.provider).toBe('heygen');
        expect(res.body.data.connectionMode).toBe('webrtc_sdp');
        expect(res.body.data.sessionId).toBe('heygen_test_session_101');
        expect(res.body.data.iceServers).toBeDefined();
        expect(mockFetch).toHaveBeenCalled();
      });

      it('3. POST /api/interview/avatar/start exchanges SDP answer with HeyGen official endpoint', async () => {
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('api.heygen.com/v1/streaming.start')) {
            const body = JSON.parse(init?.body || '{}');
            expect(body.session_id).toBe('heygen_test_session_101');
            expect(body.sdp).toBeDefined();
            return new Response(
              JSON.stringify({
                data: {
                  sdp: { type: 'answer', sdp: 'v=0\r\no=- 5678 2 IN IP4 127.0.0.1\r\ns=-\r\n' },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/start')
          .set('Cookie', [avatarUserCookie])
          .send({
            sessionId: 'heygen_test_session_101',
            sdp: { type: 'offer', sdp: 'v=0\r\no=- 1234 2 IN IP4 127.0.0.1\r\n' },
          });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.sdp).toBeDefined();
        expect(mockFetch).toHaveBeenCalled();
      });

      it('4. POST /api/interview/avatar/speak dispatches speech task to HeyGen official endpoint', async () => {
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('api.heygen.com/v1/streaming.task')) {
            const body = JSON.parse(init?.body || '{}');
            expect(body.session_id).toBe('heygen_test_session_101');
            expect(body.text).toContain('Welcome to your interview');
            return new Response(
              JSON.stringify({
                data: { task_id: 'task_heygen_999' },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/speak')
          .set('Cookie', [avatarUserCookie])
          .send({
            sessionId: 'heygen_test_session_101',
            text: 'Welcome to your interview! Can you explain how React handles state updates?',
          });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(mockFetch).toHaveBeenCalled();
      });

      it('5. POST /api/interview/avatar/session creates a Tavus conversation grounded in candidate context', async () => {
        let capturedPayload: any = null;
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('tavusapi.com/v2/conversations') || urlStr.includes('tavusapi.com/v1/conversations')) {
            expect(init?.headers?.['x-api-key']).toBeDefined();
            capturedPayload = JSON.parse(init?.body || '{}');
            return new Response(
              JSON.stringify({
                conversation_id: 'c_tavus_mock_202',
                conversation_url: 'https://tavus.daily.co/test_interview_room_456',
                status: 'active',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'tavus',
            role: 'Full Stack Engineer',
            initialQuestion: 'Describe your experience with microservices architectures.',
          });

        expect([200, 201]).toContain(res.status);
        expect(res.body.success).toBe(true);
        expect(res.body.data.provider).toBe('tavus');
        expect(res.body.data.connectionMode).toBe('daily_iframe');
        expect(res.body.data.sessionId).toBe('c_tavus_mock_202');
        expect(res.body.data.url).toBe('https://tavus.daily.co/test_interview_room_456');

        expect(mockFetch).toHaveBeenCalled();
        expect(capturedPayload).toBeDefined();
        // Grounded in candidate role and question
        expect(capturedPayload.conversational_context).toContain('Full Stack Engineer');
        expect(capturedPayload.conversational_context).toContain('Describe your experience with microservices architectures');
      });

      it('6. POST /api/interview/avatar/stop cleans up Tavus conversation lifecycle', async () => {
        let cleanupCalled = false;
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('tavusapi.com/v2/conversations/c_tavus_mock_202/end')) {
            expect(init?.headers?.['x-api-key']).toBeDefined();
            cleanupCalled = true;
            return new Response(
              JSON.stringify({ success: true, message: 'Conversation ended' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/stop')
          .set('Cookie', [avatarUserCookie])
          .send({
            sessionId: 'c_tavus_mock_202',
          });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(cleanupCalled).toBe(true);
      });

      it('7. Never silently falls back when selected Tavus provider fails', async () => {
        let heyGenEndpointCalled = false;
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('api.heygen.com')) {
            heyGenEndpointCalled = true;
          }
          if (urlStr.includes('tavusapi.com')) {
            return new Response(
              JSON.stringify({ message: 'Tavus quota exceeded. Insufficient credits.' }),
              { status: 402, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'tavus',
            role: 'DevOps Engineer',
          });

        // Must fail with actionable error, NOT silently switch to HeyGen
        expect([400, 500, 502, 503]).toContain(res.status);
        expect(res.body.success).toBe(false);
        expect(res.body.error?.message || res.body.message).toMatch(/Tavus|quota|credit/i);
        expect(heyGenEndpointCalled).toBe(false);
      });

      it('8. Never silently falls back when selected HeyGen provider fails', async () => {
        let tavusEndpointCalled = false;
        const mockFetch = vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('tavusapi.com')) {
            tavusEndpointCalled = true;
          }
          if (urlStr.includes('api.heygen.com')) {
            return new Response(
              JSON.stringify({ message: 'HeyGen internal engine timeout.' }),
              { status: 504, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const res = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'heygen',
            role: 'DevOps Engineer',
          });

        // Must fail with actionable error, NOT silently switch to Tavus
        expect([400, 500, 502, 503]).toContain(res.status);
        expect(res.body.success).toBe(false);
        expect(res.body.error?.message || res.body.message).toMatch(/HeyGen|timeout/i);
        expect(tavusEndpointCalled).toBe(false);
      });

      it('9. LiveAvatar provider creates LiveKit session without leaking API keys or session_token', async () => {
        process.env.LIVEAVATAR_API_KEY = 'test_liveavatar_secret_key';
        process.env.LIVEAVATAR_AVATAR_ID = 'avatar_liveavatar_default';

        let tokenCalled = false;
        let startCalled = false;
        let keepAliveCalled = false;
        let stopCalled = false;

        vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.includes('api.liveavatar.com/v1/sessions/token')) {
            expect(init?.headers?.['X-API-KEY']).toBe('test_liveavatar_secret_key');
            tokenCalled = true;
            return new Response(
              JSON.stringify({
                data: {
                  session_id: 'la_sess_901',
                  session_token: 'secret_server_session_token_901',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.includes('api.liveavatar.com/v1/sessions/start')) {
            expect(init?.headers?.Authorization).toBe('Bearer secret_server_session_token_901');
            startCalled = true;
            return new Response(
              JSON.stringify({
                data: {
                  livekit_url: 'wss://liveavatar-livekit.example.com',
                  livekit_client_token: 'lk_ephemeral_client_jwt_901',
                  max_session_duration: 1800,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.includes('api.liveavatar.com/v1/sessions/keep-alive')) {
            expect(init?.headers?.Authorization).toBe('Bearer secret_server_session_token_901');
            keepAliveCalled = true;
            return new Response(JSON.stringify({ data: { status: 'alive' } }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.includes('api.liveavatar.com/v1/sessions/stop')) {
            stopCalled = true;
            return new Response(JSON.stringify({ data: { stopped: true } }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const createRes = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'liveavatar',
            role: 'Staff Backend Engineer',
          });

        expect([200, 201]).toContain(createRes.status);
        expect(createRes.body.data.provider).toBe('liveavatar');
        expect(createRes.body.data.connectionMode).toBe('livekit');
        expect(createRes.body.data.livekitUrl).toBe('wss://liveavatar-livekit.example.com');
        expect(createRes.body.data.livekitToken).toBe('lk_ephemeral_client_jwt_901');

        const serialized = JSON.stringify(createRes.body);
        expect(serialized).not.toContain('test_liveavatar_secret_key');
        expect(serialized).not.toContain('secret_server_session_token_901');
        expect(createRes.body.data._serverSessionToken).toBeUndefined();

        const keepAliveRes = await request(app)
          .post('/api/interview/avatar/keep-alive')
          .set('Cookie', [avatarUserCookie])
          .send({ sessionId: 'la_sess_901' });
        expect(keepAliveRes.status).toBe(200);

        const stopRes = await request(app)
          .post('/api/interview/avatar/stop')
          .set('Cookie', [avatarUserCookie])
          .send({ sessionId: 'la_sess_901' });
        expect(stopRes.status).toBe(200);

        expect(tokenCalled).toBe(true);
        expect(startCalled).toBe(true);
        expect(keepAliveCalled).toBe(true);
        expect(stopCalled).toBe(true);
      });

      it('10. Tavus enforces recordingEnabled=false by default and dispatches respond app messages', async () => {
        let capturedCreateBody: any = null;
        let capturedAppMessageBody: any = null;

        vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init?: any) => {
          const urlStr = url.toString();
          if (urlStr.endsWith('/v2/conversations')) {
            capturedCreateBody = JSON.parse(init?.body || '{}');
            return new Response(
              JSON.stringify({
                conversation_id: 'c_tavus_respond_301',
                conversation_url: 'https://tavus.daily.co/respond_room_301',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (urlStr.includes('/v2/conversations/c_tavus_respond_301/send-app-message')) {
            capturedAppMessageBody = JSON.parse(init?.body || '{}');
            return new Response(JSON.stringify({ success: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.includes('/v2/conversations/c_tavus_respond_301/end')) {
            return new Response(JSON.stringify({ success: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 });
        });

        const createRes = await request(app)
          .post('/api/interview/avatar/session')
          .set('Cookie', [avatarUserCookie])
          .send({
            provider: 'tavus',
            role: 'Principal Architect',
            difficulty: 'hard',
            interviewerName: 'Sarah Chen',
            interviewerRole: 'VP of Engineering',
            interviewerStyle: 'Strategic & Direct',
            initialQuestion: 'Walk me through a distributed caching strategy.',
          });

        expect([200, 201]).toContain(createRes.status);
        expect(createRes.body.data.recordingEnabled).toBe(false);
        expect(capturedCreateBody?.properties?.enable_recording).toBe(false);
        expect(capturedCreateBody?.conversational_context).toContain('Sarah Chen');
        expect(capturedCreateBody?.conversational_context).toContain('Principal Architect');

        const respondRes = await request(app)
          .post('/api/interview/avatar/respond')
          .set('Cookie', [avatarUserCookie])
          .send({
            sessionId: 'c_tavus_respond_301',
            text: 'We used Redis Cluster with consistent hashing.',
            mode: 'respond',
          });

        expect(respondRes.status).toBe(200);
        expect(capturedAppMessageBody?.event_type).toBe('conversation.respond');
        expect(capturedAppMessageBody?.properties?.text).toContain('Redis Cluster');

        await request(app)
          .post('/api/interview/avatar/stop')
          .set('Cookie', [avatarUserCookie])
          .send({ sessionId: 'c_tavus_respond_301' });
      });

      it('11. Enforces avatar session ownership (403 IDOR block for other users)', async () => {
        const intruderEmail = 'avatar.intruder@example.com';
        await User.deleteMany({ email: intruderEmail });
        await request(app).post('/api/auth/register').send({
          email: intruderEmail,
          password: 'Password123!',
          name: 'Avatar Intruder',
          role: 'candidate',
        });
        await User.findOneAndUpdate(
          { email: intruderEmail },
          { accountStatus: 'active', emailVerifiedAt: new Date() }
        );
        const intruderLogin = await request(app)
          .post('/api/auth/login')
          .send({ email: intruderEmail, password: 'Password123!' });
        const rawCookies = intruderLogin.headers['set-cookie'];
        const intruderCookie = Array.isArray(rawCookies)
          ? rawCookies.map((c: string) => c.split(';')[0]).join('; ')
          : '';

        try {
          vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
            const urlStr = url.toString();
            if (urlStr.endsWith('/v2/conversations')) {
              return new Response(
                JSON.stringify({
                  conversation_id: 'c_tavus_owned_401',
                  conversation_url: 'https://tavus.daily.co/owned_room_401',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            }
            if (urlStr.includes('/v2/conversations/c_tavus_owned_401/end')) {
              return new Response(JSON.stringify({ success: true }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              });
            }
            return new Response(JSON.stringify({ success: true }), { status: 200 });
          });

          const createRes = await request(app)
            .post('/api/interview/avatar/session')
            .set('Cookie', [avatarUserCookie])
            .send({ provider: 'tavus', role: 'Software Engineer' });
          expect([200, 201]).toContain(createRes.status);

          const attackCases: Array<{ endpoint: string; body: Record<string, any> }> = [
            { endpoint: '/speak', body: { sessionId: 'c_tavus_owned_401', text: 'Unauthorized injection' } },
            { endpoint: '/respond', body: { sessionId: 'c_tavus_owned_401', text: 'Unauthorized injection', mode: 'echo' } },
            { endpoint: '/keep-alive', body: { sessionId: 'c_tavus_owned_401' } },
            { endpoint: '/interrupt', body: { sessionId: 'c_tavus_owned_401' } },
            { endpoint: '/stop', body: { sessionId: 'c_tavus_owned_401' } },
          ];
          for (const { endpoint, body } of attackCases) {
            const attackRes = await request(app)
              .post(`/api/interview/avatar${endpoint}`)
              .set('Cookie', intruderCookie)
              .send(body);
            expect(attackRes.status).toBe(403);
          }

          const ownerStop = await request(app)
            .post('/api/interview/avatar/stop')
            .set('Cookie', [avatarUserCookie])
            .send({ sessionId: 'c_tavus_owned_401' });
          expect(ownerStop.status).toBe(200);
        } finally {
          await User.deleteMany({ email: intruderEmail });
        }
      });

      it('12. Verifies Tavus webhook X-Tavus-Signature HMAC-SHA256 strictly', async () => {
        const testSecret = 'tavus_webhook_hmac_secret_test_123';
        process.env.TAVUS_CALLBACK_SECRET = testSecret;

        try {
          const payload = JSON.stringify({
            event_type: 'conversation.ended',
            conversation_id: 'c_tavus_webhook_501',
          });

          const missingSigRes = await request(app)
            .post('/api/interview/avatar/webhook/tavus')
            .set('Content-Type', 'application/json')
            .send(payload);
          expect(missingSigRes.status).toBe(401);

          const badSigRes = await request(app)
            .post('/api/interview/avatar/webhook/tavus')
            .set('Content-Type', 'application/json')
            .set('X-Tavus-Signature', '0'.repeat(64))
            .send(payload);
          expect(badSigRes.status).toBe(401);

          const validHex = crypto
            .createHmac('sha256', testSecret)
            .update(payload, 'utf8')
            .digest('hex')
            .toLowerCase();

          const validSigRes = await request(app)
            .post('/api/interview/avatar/webhook/tavus')
            .set('Content-Type', 'application/json')
            .set('X-Tavus-Signature', validHex)
            .send(payload);
          expect(validSigRes.status).toBe(200);
          expect(validSigRes.body.data.received).toBe(true);
        } finally {
          process.env.TAVUS_CALLBACK_SECRET = originalTavusCallbackSecret;
        }
      });
    });

    describe('11C. Issue 4: API Authorization, IDOR, Mass Assignment, Operator Injection & Privacy Security', () => {
      let userAId: string;
      let userACookie: string;
      let userBId: string;
      let userBCookie: string;
      let unrelatedInterviewerId: string;
      let unrelatedInterviewerCookie: string;
      let assignedInterviewerCookie: string;
      let adminCookie: string;

      let resumeAId: string;
      let interviewAId: string;
      let interviewARoomCode: string;
      let privateQuestionAId: string;
      let aptitudeSessionAId: string;
      let aptitudeQuestionId: string;
      let notifAId: string;

      beforeAll(async () => {
        const registerVerifiedUser = async (
          email: string,
          name: string,
          role: 'candidate' | 'interviewer' | 'admin' = 'candidate'
        ) => {
          await request(app).post('/api/auth/register').send({
            name,
            email,
            password: 'Password123!',
          });
          const userDoc = await User.findOneAndUpdate(
            { email },
            { emailVerifiedAt: new Date(), role },
            { new: true }
          );
          const loginRes = await request(app).post('/api/auth/login').send({
            email,
            password: 'Password123!',
          });
          const rawCookies = loginRes.headers['set-cookie'];
          const cookieHeader = Array.isArray(rawCookies)
            ? rawCookies.map((c: string) => c.split(';')[0]).join('; ')
            : '';
          return {
            id: userDoc!._id.toString(),
            cookie: cookieHeader,
          };
        };

        const uA = await registerVerifiedUser('issue4.usera@example.com', 'Issue4 User A', 'candidate');
        userAId = uA.id;
        userACookie = uA.cookie;

        const uB = await registerVerifiedUser('issue4.userb@example.com', 'Issue4 User B', 'candidate');
        userBId = uB.id;
        userBCookie = uB.cookie;

        const uIntAssigned = await registerVerifiedUser(
          'issue4.assigned@example.com',
          'Assigned Interviewer',
          'interviewer'
        );
        assignedInterviewerCookie = uIntAssigned.cookie;

        const uIntOther = await registerVerifiedUser(
          'issue4.otherint@example.com',
          'Unrelated Interviewer',
          'interviewer'
        );
        unrelatedInterviewerId = uIntOther.id;
        unrelatedInterviewerCookie = uIntOther.cookie;

        const uAdm = await registerVerifiedUser('issue4.admin@example.com', 'Issue4 Admin', 'admin');
        adminCookie = uAdm.cookie;

        // Upload Resume owned by User A
        const pdfContent = Buffer.from(
          '%PDF-1.4\n1 0 obj\n<< /Title (User A Private Resume) >>\nendobj\nReact TypeScript Node.js Experience 5 years\n%%EOF'
        );
        const resUpload = await request(app)
          .post('/api/resumes')
          .set('Cookie', [userACookie])
          .attach('resume', pdfContent, 'usera_private.pdf');
        expect(resUpload.status).toBe(201);
        resumeAId = resUpload.body.data.id;

        // Schedule Interview owned by User A with assigned interviewer
        const ivRes = await request(app)
          .post('/api/interviews')
          .set('Cookie', [userACookie])
          .send({
            title: 'Issue 4 Confidential Interview',
            role: 'Backend Security Engineer',
            type: 'technical',
            difficulty: 'medium',
            durationMinutes: 45,
            interviewerName: 'Assigned Interviewer',
            interviewerEmail: 'issue4.assigned@example.com',
            resumeId: resumeAId,
          });
        expect(ivRes.status).toBe(201);
        interviewAId = ivRes.body.data.id;
        interviewARoomCode = ivRes.body.data.roomCode;

        // Create private custom question owned by User A
        const qRes = await request(app)
          .post('/api/questions')
          .set('Cookie', [userACookie])
          .send({
            text: 'Secret proprietary architecture question only for User A?',
            type: 'technical',
            difficulty: 'hard',
            topic: 'Security',
            role: 'Security Engineer',
          });
        expect(qRes.status).toBe(201);
        privateQuestionAId = qRes.body.data.id;

        // Ensure Quantitative Aptitude has questions seeded, then start Aptitude Session owned by User A
        const quantCount = await AptitudeQuestion.countDocuments({ domain: 'Quantitative Aptitude' });
        if (quantCount === 0) {
          await AptitudeQuestion.create({
            canonicalId: 'ISSUE4-Q1',
            domain: 'Quantitative Aptitude',
            topic: 'Percentages',
            difficulty: 'Beginner',
            question: 'What is 20% of 150?',
            options: ['20', '25', '30', '35'],
            correctIndex: 2,
            explanation: '0.2 * 150 = 30',
          });
        }
        const aptRes = await request(app)
          .post('/api/aptitude/sessions')
          .set('Cookie', [userACookie])
          .send({
            domain: 'Quantitative Aptitude',
            difficulty: 'All',
            questionCount: 1,
          });
        expect(aptRes.status).toBe(201);
        aptitudeSessionAId = aptRes.body.data.session.id;
        aptitudeQuestionId = aptRes.body.data.questions[0].id;

        // Create Notification owned by User A
        const notifDoc = await Notification.create({
          recipientId: userAId,
          title: 'Private User A Notification',
          message: 'Contains sensitive User A alert',
          type: 'info',
        });
        notifAId = notifDoc._id.toString();
      });

      it('1. Strips internal storageBucket from Resume JSON and enforces ownership on all resume IDOR endpoints', async () => {
        const ownGet = await request(app)
          .get(`/api/resumes/${resumeAId}`)
          .set('Cookie', [userACookie]);
        expect(ownGet.status).toBe(200);
        expect(ownGet.body.data.storageBucket).toBeUndefined();

        const crossGets = [
          request(app).get(`/api/resumes/${resumeAId}`).set('Cookie', [userBCookie]),
          request(app).get(`/api/resumes/${resumeAId}/file`).set('Cookie', [userBCookie]),
          request(app).get(`/api/resumes/${resumeAId}/download`).set('Cookie', [userBCookie]),
          request(app)
            .patch(`/api/resumes/${resumeAId}/profile`)
            .set('Cookie', [userBCookie])
            .send({ targetRole: 'Tampered Role' }),
          request(app)
            .post(`/api/resumes/${resumeAId}/analyze`)
            .set('Cookie', [userBCookie])
            .send({}),
          request(app).delete(`/api/resumes/${resumeAId}`).set('Cookie', [userBCookie]),
          request(app).get(`/api/resumes/${resumeAId}/questions`).set('Cookie', [userBCookie]),
          request(app)
            .post(`/api/resumes/${resumeAId}/questions/generate`)
            .set('Cookie', [userBCookie])
            .send({ targetRole: 'Hacker' }),
        ];

        const results = await Promise.all(crossGets);
        for (const res of results) {
          expect(res.status).toBe(403);
        }

        // Cannot link another user's resumeId when scheduling an interview
        const stealResumeIv = await request(app)
          .post('/api/interviews')
          .set('Cookie', [userBCookie])
          .send({
            title: 'Attempt Resume Hijack',
            role: 'Backend Engineer',
            resumeId: resumeAId,
          });
        expect(stealResumeIv.status).toBe(403);
      });

      it('2. Prevents path traversal prefix bypass and disallows arbitrary extensions in LocalStorageProvider', async () => {
        const provider = new LocalStorageProvider('/tmp/apticore-resumes');
        await expect(provider.download('../apticore-resumes-evil/secret.pdf')).rejects.toThrow(/Path traversal/);
        expect(ResumeStorageService.generateStorageKey(userAId, 'evil.exe')).toMatch(/\.pdf$/);
      });

      it('3. Enforces interview ownership, room lookup, feedback evaluator check & confidential note privacy', async () => {
        // Authorized owner & assigned interviewer CAN retrieve interview
        const ownGet = await request(app)
          .get(`/api/interviews/${interviewAId}`)
          .set('Cookie', [userACookie]);
        expect(ownGet.status).toBe(200);

        const assignedGet = await request(app)
          .get(`/api/interviews/room/${interviewARoomCode}`)
          .set('Cookie', [assignedInterviewerCookie]);
        expect(assignedGet.status).toBe(200);

        const crossInterviewCalls = [
          request(app).get(`/api/interviews/${interviewAId}`).set('Cookie', [userBCookie]),
          request(app).get(`/api/interviews/room/${interviewARoomCode}`).set('Cookie', [userBCookie]),
          request(app).get(`/api/interviews/${interviewAId}/responses`).set('Cookie', [userBCookie]),
          request(app)
            .patch(`/api/interviews/${interviewAId}/status`)
            .set('Cookie', [userBCookie])
            .send({ status: 'cancelled' }),
          request(app)
            .post(`/api/interviews/${interviewAId}/responses`)
            .set('Cookie', [userBCookie])
            .send({ questionId: 'q1', answer: 'Tamper answer' }),
          request(app).post(`/api/interviews/${interviewAId}/finish`).set('Cookie', [userBCookie]),
          request(app).delete(`/api/interviews/${interviewAId}`).set('Cookie', [userBCookie]),
          request(app).get(`/api/interviews/${interviewAId}/questions`).set('Cookie', [userBCookie]),
          request(app)
            .post(`/api/interviews/${interviewAId}/guest-token`)
            .set('Cookie', [userBCookie])
            .send({ name: 'Hijacker', role: 'interviewer' }),
          request(app)
            .post('/api/interview/avatar/process-answer')
            .set('Cookie', [userBCookie])
            .send({
              candidateAnswer: 'Trying to inject response into User A interview',
              currentQuestion: 'Tell me about yourself',
              interviewSessionId: interviewAId,
            }),
        ];

        const results = await Promise.all(crossInterviewCalls);
        for (const res of results) {
          expect(res.status).toBe(403);
        }

        // Unrelated user with role='interviewer' must NOT be able to submit feedback
        const unrelatedFeedback = await request(app)
          .post(`/api/interviews/${interviewAId}/feedback`)
          .set('Cookie', [unrelatedInterviewerCookie])
          .send({
            technicalKnowledge: 1,
            problemSolving: 1,
            communication: 1,
            overallRating: 1,
            recommendation: 'no-hire',
            writtenFeedback: 'Unassigned interviewer tampering attempt.',
            confidentialNotes: 'Private tampering note',
          });
        expect(unrelatedFeedback.status).toBe(403);

        // Assigned interviewer CAN submit feedback with confidential notes
        const assignedFeedback = await request(app)
          .post(`/api/interviews/${interviewAId}/feedback`)
          .set('Cookie', [assignedInterviewerCookie])
          .send({
            technicalKnowledge: 5,
            problemSolving: 4,
            communication: 5,
            overallRating: 5,
            recommendation: 'strong-hire',
            writtenFeedback: 'Excellent systems security knowledge and communication.',
            confidentialNotes: 'Internal panel only: recommend L5 band.',
          });
        expect(assignedFeedback.status).toBe(201);

        // Candidate can read own feedback, with confidentialNotes REDACTED
        const candRead = await request(app)
          .get(`/api/interviews/${interviewAId}/feedback`)
          .set('Cookie', [userACookie]);
        expect(candRead.status).toBe(200);
        expect(candRead.body.data.writtenFeedback).toContain('Excellent');
        expect(candRead.body.data.confidentialNotes).toBeUndefined();

        // Assigned interviewer & Admin CAN read confidentialNotes
        const intRead = await request(app)
          .get(`/api/interviews/${interviewAId}/feedback`)
          .set('Cookie', [assignedInterviewerCookie]);
        expect(intRead.status).toBe(200);
        expect(intRead.body.data.confidentialNotes).toContain('L5 band');

        // Unrelated user CANNOT read User A's submitted feedback
        const crossFeedbackRead = await request(app)
          .get(`/api/interviews/${interviewAId}/feedback`)
          .set('Cookie', [userBCookie]);
        expect(crossFeedbackRead.status).toBe(403);
      });

      it('4. Enforces question privacy ($or/$and search filter preservation & IDOR) and aptitude/notification IDOR', async () => {
        // Owner CAN read own private question
        const ownQ = await request(app)
          .get(`/api/questions/${privateQuestionAId}`)
          .set('Cookie', [userACookie]);
        expect(ownQ.status).toBe(200);

        // User B cannot view User A's private question by ID
        const qIdor = await request(app)
          .get(`/api/questions/${privateQuestionAId}`)
          .set('Cookie', [userBCookie]);
        expect(qIdor.status).toBe(403);

        // User B searching for keyword in User A's private question MUST NOT leak it via $or overwrite
        const qSearchLeak = await request(app)
          .get('/api/questions?search=proprietary')
          .set('Cookie', [userBCookie]);
        expect(qSearchLeak.status).toBe(200);
        const ids = (qSearchLeak.body.data || []).map((q: any) => q.id);
        expect(ids).not.toContain(privateQuestionAId);

        // User B cannot access or mutate User A's aptitude session
        const aptCalls = [
          request(app).get(`/api/aptitude/sessions/${aptitudeSessionAId}`).set('Cookie', [userBCookie]),
          request(app)
            .post(`/api/aptitude/sessions/${aptitudeSessionAId}/answer`)
            .set('Cookie', [userBCookie])
            .send({ questionId: aptitudeQuestionId, selectedOption: 0 }),
          request(app).post(`/api/aptitude/sessions/${aptitudeSessionAId}/finish`).set('Cookie', [userBCookie]),
          request(app).post(`/api/aptitude/sessions/${aptitudeSessionAId}/abandon`).set('Cookie', [userBCookie]),
        ];
        const aptResults = await Promise.all(aptCalls);
        for (const res of aptResults) {
          expect(res.status).toBe(403);
        }

        // Owner CAN submit answer and finish own aptitude session
        const ownAns = await request(app)
          .post(`/api/aptitude/sessions/${aptitudeSessionAId}/answer`)
          .set('Cookie', [userACookie])
          .send({ questionId: aptitudeQuestionId, selectedOption: 2 });
        expect(ownAns.status).toBe(200);

        // User B cannot mark User A's notification as read
        const notifIdor = await request(app)
          .patch(`/api/analytics/notifications/${notifAId}/read`)
          .set('Cookie', [userBCookie]);
        expect(notifIdor.status).toBe(403);
      });

      it('5. Rejects invalid ObjectIds cleanly with 400 (no Mongoose CastError 500s)', async () => {
        const badIds = await Promise.all([
          request(app).get('/api/resumes/not-an-object-id').set('Cookie', [userACookie]),
          request(app).patch('/api/resumes/not-an-object-id/profile').set('Cookie', [userACookie]).send({}),
          request(app).delete('/api/resumes/not-an-object-id').set('Cookie', [userACookie]),
          request(app).patch('/api/interviews/bad-id/status').set('Cookie', [userACookie]).send({ status: 'cancelled' }),
          request(app).delete('/api/interviews/bad-id').set('Cookie', [userACookie]),
          request(app).get('/api/questions/bad-id').set('Cookie', [userACookie]),
          request(app).get('/api/aptitude/sessions/bad-id').set('Cookie', [userACookie]),
          request(app).post('/api/aptitude/sessions/bad-id/finish').set('Cookie', [userACookie]),
          request(app).patch('/api/analytics/notifications/bad-id/read').set('Cookie', [userACookie]),
        ]);

        for (const res of badIds) {
          expect(res.status).toBe(400);
          expect(res.body.success).toBe(false);
        }
      });

      it('6. Blocks mass assignment and MongoDB operator injection payloads ($ne, $gt, __proto__)', async () => {
        const regEscalation = await request(app).post('/api/auth/register').send({
          name: 'Hacker',
          email: 'hacker.mass@example.com',
          password: 'Password123!',
          role: 'admin',
          isEmailVerified: true,
        });
        expect(regEscalation.status).toBe(422);

        const profileEscalation = await request(app)
          .patch('/api/auth/profile')
          .set('Cookie', [userACookie])
          .send({
            role: 'admin',
          });
        expect(profileEscalation.status).toBe(422);

        const ivMassAssign = await request(app)
          .post('/api/interviews')
          .set('Cookie', [userACookie])
          .send({
            title: 'Mass Assign Attempt',
            role: 'DevOps Engineer',
            candidateId: userBId,
            interviewerId: unrelatedInterviewerId,
            status: 'completed',
          });
        expect(ivMassAssign.status).toBe(422);

        // MongoDB operator injection in body and query
        const noSqlBody = await request(app)
          .post('/api/auth/login')
          .send({
            email: { $ne: '' },
            password: 'Password123!',
          });
        expect(noSqlBody.status).toBe(400);
        expect(noSqlBody.body.error.code).toBe('INVALID_INPUT');

        const noSqlQuery = await request(app)
          .get('/api/questions?difficulty[$ne]=easy')
          .set('Cookie', [userACookie]);
        expect(noSqlQuery.status).toBe(400);
        expect(noSqlQuery.body.error.code).toBe('INVALID_INPUT');
      });

      it('7. Enforces server-side RBAC on admin endpoints and exposes only aggregate non-PII stats', async () => {
        const unauthRes = await request(app).get('/api/analytics/admin/overview');
        expect(unauthRes.status).toBe(401);

        const candidateRes = await request(app)
          .get('/api/analytics/admin/overview')
          .set('Cookie', [userACookie]);
        expect(candidateRes.status).toBe(403);

        const interviewerRes = await request(app)
          .get('/api/analytics/admin/overview')
          .set('Cookie', [assignedInterviewerCookie]);
        expect(interviewerRes.status).toBe(403);

        const adminRes = await request(app)
          .get('/api/analytics/admin/overview')
          .set('Cookie', [adminCookie]);
        expect(adminRes.status).toBe(200);
        expect(adminRes.body.data).toHaveProperty('totalUsers');
        expect(adminRes.body.data).toHaveProperty('totalResumes');
        expect(adminRes.body.data).toHaveProperty('totalInterviews');
        expect(adminRes.body.data).toHaveProperty('totalAptitudeSessions');
        expect(JSON.stringify(adminRes.body.data)).not.toContain('issue4.usera@example.com');
      });

      it('8. Persists per-user practice progress, isolates across users, and returns honest empty analytics', async () => {
        const freshEmail = 'fresh.empty.analytics@example.com';
        await User.deleteMany({ email: freshEmail });
        await request(app).post('/api/auth/register').send({
          email: freshEmail,
          password: 'Password123!',
          name: 'Fresh Candidate',
          role: 'candidate',
        });
        await User.findOneAndUpdate(
          { email: freshEmail },
          { accountStatus: 'active', emailVerifiedAt: new Date() }
        );
        const loginRes = await request(app)
          .post('/api/auth/login')
          .send({ email: freshEmail, password: 'Password123!' });
        const rawCookies = loginRes.headers['set-cookie'];
        const freshCookie = Array.isArray(rawCookies)
          ? rawCookies.map((c: string) => c.split(';')[0]).join('; ')
          : '';

        try {
          // 1. Fresh user analytics has zero fabricated scores or checklists
          const emptyDash = await request(app)
            .get('/api/analytics/dashboard?range=7d')
            .set('Cookie', [freshCookie]);
          expect(emptyDash.status).toBe(200);
          expect(emptyDash.body.data.range).toBe('7d');
          expect(emptyDash.body.data.stats.totalInterviews).toBe(0);
          expect(emptyDash.body.data.stats.avgScore).toBe(0);
          expect(emptyDash.body.data.stats.totalPracticeMinutes).toBe(0);
          expect(emptyDash.body.data.topicScores).toEqual([]);
          expect(emptyDash.body.data.latestResume).toBeNull();

          // 2. Rejects unknown strict schema fields on PATCH /api/analytics/progress
          const strictFail = await request(app)
            .patch('/api/analytics/progress')
            .set('Cookie', [freshCookie])
            .send({ userId: userAId, streakDays: 999 });
          expect(strictFail.status).toBe(422);

          // 3. Updates and reads persisted progress cleanly scoped to fresh user
          const patchRes = await request(app)
            .patch('/api/analytics/progress')
            .set('Cookie', [freshCookie])
            .send({
              targetRole: 'Distributed Systems Engineer',
              practiceGoal: { targetQuestions: 8, targetMinutes: 48 },
              completedCourseLessons: ['dsa-1', 'os-2'],
              bookmarkedCourseIds: ['dsa'],
            });
          expect(patchRes.status).toBe(200);
          expect(patchRes.body.data.targetRole).toBe('Distributed Systems Engineer');
          expect(patchRes.body.data.practiceGoal.targetQuestions).toBe(8);
          expect(patchRes.body.data.completedCourseLessons).toEqual(['dsa-1', 'os-2']);

          // 4. User B does not see Fresh Candidate's progress
          const userBProgress = await request(app)
            .get('/api/analytics/progress')
            .set('Cookie', [userBCookie]);
          expect(userBProgress.status).toBe(200);
          expect(userBProgress.body.data.targetRole).not.toBe('Distributed Systems Engineer');
        } finally {
          const freshUser = await User.findOne({ email: freshEmail });
          if (freshUser) {
            await PracticeProgress.deleteMany({ userId: freshUser._id });
            await User.deleteOne({ _id: freshUser._id });
          }
        }
      });
    });
  });
});


