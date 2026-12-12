import request from 'supertest';
import nodemailer from 'nodemailer';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { app } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { env } from '../src/config/env';
import { User, Session, VerificationToken } from '../src/models';
import {
  EmailService,
  ResendEmailAdapter,
  SmtpEmailAdapter,
} from '../src/services/email.service';
import { hashToken } from '../src/utils/crypto';
import { authFetchJson } from '../../src/contexts/auth-context';

describe('Email Verification Delivery & Provider Failure Regression Suite', () => {
  const emailUser = 'email.delivery.test@example.com';
  const password = 'Password123!';
  let createdUserId = '';
  let userCookie = '';

  const origResendKey = env.RESEND_API_KEY;
  const origAppPublicUrl = env.APP_PUBLIC_URL;
  const origFrontendOrigin = env.FRONTEND_ORIGIN;
  const origEmailFrom = env.EMAIL_FROM;
  const origSmtpHost = env.SMTP_HOST;
  const origSmtpPort = env.SMTP_PORT;
  const origSmtpUser = env.SMTP_USER;
  const origSmtpPass = env.SMTP_PASS;

  beforeAll(async () => {
    await connectDB();
    const existing = await User.findOne({ email: emailUser });
    if (existing) {
      await VerificationToken.deleteMany({ userId: existing._id });
      await Session.deleteMany({ userId: existing._id });
      await User.deleteOne({ _id: existing._id });
    }
  });

  afterEach(() => {
    env.RESEND_API_KEY = origResendKey;
    env.APP_PUBLIC_URL = origAppPublicUrl;
    env.FRONTEND_ORIGIN = origFrontendOrigin;
    env.EMAIL_FROM = origEmailFrom;
    env.SMTP_HOST = origSmtpHost;
    env.SMTP_PORT = origSmtpPort;
    env.SMTP_USER = origSmtpUser;
    env.SMTP_PASS = origSmtpPass;
    EmailService.testAdapter.clear();
    EmailService.initialize();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdUserId) {
      await VerificationToken.deleteMany({ userId: createdUserId });
      await Session.deleteMany({ userId: createdUserId });
      await User.deleteOne({ _id: createdUserId });
    }
    await disconnectDB();
  });

  it('1. SmtpEmailAdapter & ResendEmailAdapter accept valid delivery and reject provider failures/rejections', async () => {
    // 1a. SMTP provider acceptance
    const mockVerify = vi.fn().mockResolvedValue(true);
    const mockSendMail = vi.fn().mockResolvedValue({
      messageId: '<smtp-ok-123@yourdomain.com>',
      accepted: ['user@gmail.com'],
      rejected: [],
    });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      verify: mockVerify,
      sendMail: mockSendMail,
    } as any);

    env.SMTP_HOST = 'smtp.example.com';
    env.SMTP_PORT = 587;
    env.SMTP_USER = 'smtp-user';
    env.SMTP_PASS = 'smtp-pass';

    const smtp = new SmtpEmailAdapter();
    expect(await smtp.verifyConfiguration()).toBe(true);
    const okResult = await smtp.send({
      to: 'user@gmail.com',
      subject: 'Test',
      text: 'Hello',
      html: '<p>Hello</p>',
    });
    expect(okResult).toEqual({ success: true, messageId: '<smtp-ok-123@yourdomain.com>' });

    // 1b. SMTP silent recipient rejection must throw (not report fake success)
    mockSendMail.mockResolvedValueOnce({
      messageId: '<smtp-rej-456@yourdomain.com>',
      accepted: [],
      rejected: ['user@gmail.com'],
    });
    await expect(
      smtp.send({ to: 'user@gmail.com', subject: 'Test', text: 'Hello', html: '<p>Hello</p>' })
    ).rejects.toThrow(/SMTP_RECIPIENT_REJECTED/);

    // 1c. SMTP connection failure
    mockVerify.mockRejectedValueOnce(new Error('ECONNREFUSED 127.0.0.1:587'));
    await expect(smtp.verifyConfiguration()).rejects.toThrow(/ECONNREFUSED/);

    // 1d. Invalid recipient rejected locally before provider call
    await expect(
      smtp.send({ to: 'not-an-email', subject: 'Test', text: 'Hello', html: '<p>Hello</p>' })
    ).rejects.toThrow(/INVALID_RECIPIENT/);

    // 1e. Resend provider acceptance vs rejection (e.g., unverified domain 403)
    env.RESEND_API_KEY = 're_test_mock_key';
    const resend = new ResendEmailAdapter();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 're_msg_999' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Domain apticore.com is not verified.' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const resendOk = await resend.send({
      to: 'user@gmail.com',
      subject: 'Verify',
      text: 'Link',
      html: '<p>Link</p>',
    });
    expect(resendOk).toEqual({ success: true, messageId: 're_msg_999' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await expect(
      resend.send({ to: 'user@gmail.com', subject: 'Verify', text: 'Link', html: '<p>Link</p>' })
    ).rejects.toThrow(/Resend API error \(403\)/);
  });

  it('2. Registration generates secure link pointing to canonical frontend URL and keeps user unverified', async () => {
    env.APP_PUBLIC_URL = 'https://app.apticore-prod.example.com/';
    env.FRONTEND_ORIGIN = 'https://preview.apticore-prod.example.com';

    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Alice <Script>',
      email: emailUser,
      password,
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.verificationEmailSent).toBe(true);
    expect(regRes.body.data.isEmailVerified).toBe(false);
    createdUserId = regRes.body.data.id;
    userCookie = regRes.headers['set-cookie'][0].split(';')[0];

    const lastEmail = EmailService.testAdapter.getLastSentEmail();
    expect(lastEmail).toBeDefined();
    expect(lastEmail.to).toBe(emailUser);
    expect(lastEmail.subject).toContain('Verify your email');
    expect(lastEmail.text).toContain('https://app.apticore-prod.example.com/verify-email?token=');
    expect(lastEmail.html).toContain('Alice &lt;Script&gt;');

    const match = lastEmail.text.match(/token=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const rawToken = match![1];

    const tokenDoc = await VerificationToken.findOne({
      userId: createdUserId,
      type: 'email_verification',
      usedAt: null,
    });
    expect(tokenDoc).not.toBeNull();
    expect(tokenDoc!.tokenHash).toBe(hashToken(rawToken));
    expect(tokenDoc!.tokenHash).not.toBe(rawToken);
  });

  it('3. Resend verification returns 503 EMAIL_DELIVERY_FAILED when provider fails and succeeds when accepted', async () => {
    // 3a. Simulate provider rejection on resend
    vi.spyOn(EmailService, 'sendVerificationEmail').mockRejectedValueOnce(
      new Error('SMTP_RECIPIENT_REJECTED: Mailbox unavailable')
    );

    const failRes = await request(app)
      .post('/api/auth/resend-verification')
      .set('Cookie', [userCookie])
      .send({ email: emailUser });

    expect(failRes.status).toBe(503);
    expect(failRes.body.error.code).toBe('EMAIL_DELIVERY_FAILED');

    // Frontend authFetchJson rejects with actionable server error instead of showing fake success
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(failRes.body), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(
      authFetchJson('/auth/resend-verification', { method: 'POST' }, 'Failed to resend verification email')
    ).rejects.toThrow('Unable to send verification email right now. Please try again shortly.');

    // 3b. Restore and verify working resend dispatches fresh token
    vi.restoreAllMocks();
    const okRes = await request(app)
      .post('/api/auth/resend-verification')
      .set('Cookie', [userCookie])
      .send({ email: emailUser });
    expect(okRes.status).toBe(200);

    const resentEmail = EmailService.testAdapter.getLastSentEmail();
    expect(resentEmail).toBeDefined();
    expect(resentEmail.to).toBe(emailUser);
    const freshToken = resentEmail.text.match(/token=([a-f0-9]+)/)![1];

    // Invalid and expired tokens rejected cleanly
    const invalidRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: 'bogus_invalid_token_xyz' });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('INVALID_TOKEN');

    const expiredRaw = 'expired_token_test_' + Date.now();
    await VerificationToken.create({
      userId: createdUserId,
      tokenHash: hashToken(expiredRaw),
      type: 'email_verification',
      expiresAt: new Date(Date.now() - 5000),
    });
    const expiredRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: expiredRaw });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');

    // Verify fresh token works once and blocks reuse
    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: freshToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verified).toBe(true);

    const reuseRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: freshToken });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.error.code).toBe('TOKEN_ALREADY_USED');
  });

  it('4. Password reset email dispatch and single-use reset continue to work properly', async () => {
    env.APP_PUBLIC_URL = 'https://app.apticore-prod.example.com';

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: emailUser });
    expect(forgotRes.status).toBe(200);

    const resetEmail = EmailService.testAdapter.getLastSentEmail();
    expect(resetEmail.subject).toContain('Reset your AptiCore password');
    expect(resetEmail.text).toContain('https://app.apticore-prod.example.com/reset-password?token=');

    const resetToken = resetEmail.text.match(/token=([a-f0-9]+)/)![1];
    const resetRes = await request(app).post('/api/auth/reset-password').send({
      token: resetToken,
      password: 'NewPassword456!',
    });
    expect(resetRes.status).toBe(200);
  });
});
