import nodemailer, { type Transporter } from 'nodemailer';
import { env, isProd, isTest } from '../config/env';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmailAddress(email: unknown): email is string {
  return typeof email === 'string' && BASIC_EMAIL_REGEX.test(email.trim());
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProviderAdapter {
  readonly name: string;
  send(options: SendEmailOptions): Promise<{ success: boolean; messageId?: string }>;
  verifyConfiguration?(): Promise<boolean>;
}

// ─── 1. Mock / Test Adapter (In-Memory for Automated Tests) ─────────────────
export class TestEmailAdapter implements EmailProviderAdapter {
  readonly name = 'test-mock';
  public sentEmails: Array<SendEmailOptions & { timestamp: Date; messageId: string }> = [];

  async send(options: SendEmailOptions): Promise<{ success: boolean; messageId: string }> {
    const messageId = `test_msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.sentEmails.push({
      ...options,
      timestamp: new Date(),
      messageId,
    });
    return { success: true, messageId };
  }

  getLastSentEmail() {
    return this.sentEmails[this.sentEmails.length - 1];
  }

  clear() {
    this.sentEmails = [];
  }

  async verifyConfiguration(): Promise<boolean> {
    return true;
  }
}

// ─── 2. Console Adapter (Development Only) ──────────────────────────────────
export class ConsoleEmailAdapter implements EmailProviderAdapter {
  readonly name = 'console';

  async send(options: SendEmailOptions): Promise<{ success: boolean; messageId: string }> {
    const messageId = `console_${Date.now()}`;
    if (!isProd) {
      console.log(`\n========================================`);
      console.log(`[EMAIL DISPATCH] To: ${options.to}`);
      console.log(`Subject: ${options.subject}`);
      console.log(`Content:\n${options.text}`);
      console.log(`========================================\n`);
    } else {
      // In production, never dump tokens to stdout
      console.log(`[EMAIL DISPATCH] Notification sent to recipient.`);
    }
    return { success: true, messageId };
  }

  async verifyConfiguration(): Promise<boolean> {
    return !isProd;
  }
}

// ─── 3. Resend REST Adapter ────────────────────────────────────────────────
export class ResendEmailAdapter implements EmailProviderAdapter {
  readonly name = 'resend';

  async send(options: SendEmailOptions): Promise<{ success: boolean; messageId?: string }> {
    if (!env.RESEND_API_KEY) {
      throw new Error('RESEND_API_KEY is not configured on the backend.');
    }
    if (!isValidEmailAddress(options.to)) {
      throw new Error('INVALID_RECIPIENT: Invalid recipient email address.');
    }

    const payload = {
      from: env.EMAIL_FROM,
      to: [options.to.trim()],
      subject: options.subject,
      html: options.html,
      text: options.text,
    };

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Resend API error (${response.status}): ${errBody || response.statusText}`);
    }

    const data = (await response.json()) as { id?: string };
    if (!data?.id) {
      throw new Error('Resend API did not return a message ID confirming acceptance.');
    }
    return { success: true, messageId: data.id };
  }

  async verifyConfiguration(): Promise<boolean> {
    return Boolean(
      env.RESEND_API_KEY &&
        env.RESEND_API_KEY.trim().length > 0 &&
        /[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/.test(env.EMAIL_FROM || '')
    );
  }
}

// ─── 4. SMTP / Nodemailer Adapter ──────────────────────────────────────────
export class SmtpEmailAdapter implements EmailProviderAdapter {
  readonly name = 'smtp';
  private transporter: Transporter | null = null;

  private getTransporter(): Transporter {
    if (!this.transporter) {
      const port = env.SMTP_PORT || 587;
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        tls: {
          minVersion: 'TLSv1.2',
        },
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });
    }
    return this.transporter;
  }

  public resetTransporter(): void {
    this.transporter = null;
  }

  async send(options: SendEmailOptions): Promise<{ success: boolean; messageId?: string }> {
    if (!isValidEmailAddress(options.to)) {
      throw new Error('INVALID_RECIPIENT: Invalid recipient email address.');
    }

    const transporter = this.getTransporter();
    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: options.to.trim(),
      subject: options.subject,
      text: options.text,
      html: options.html,
    });

    const rejectedCount = Array.isArray((info as any)?.rejected) ? (info as any).rejected.length : 0;
    const acceptedCount = Array.isArray((info as any)?.accepted) ? (info as any).accepted.length : 1;

    if (rejectedCount > 0 || acceptedCount === 0) {
      throw new Error('SMTP_RECIPIENT_REJECTED: SMTP server rejected recipient delivery.');
    }

    return { success: true, messageId: info.messageId };
  }

  async verifyConfiguration(): Promise<boolean> {
    const transporter = this.getTransporter();
    try {
      await transporter.verify();
      return true;
    } catch (err) {
      this.resetTransporter();
      throw err;
    }
  }
}

// ─── 5. Unified Email Service ──────────────────────────────────────────────
export class EmailService {
  private static adapter: EmailProviderAdapter;
  public static testAdapter: TestEmailAdapter = new TestEmailAdapter();

  static initialize(): void {
    if (isTest) {
      this.adapter = this.testAdapter;
      return;
    }

    switch (env.EMAIL_PROVIDER) {
      case 'resend':
        this.adapter = new ResendEmailAdapter();
        break;
      case 'smtp':
        this.adapter = new SmtpEmailAdapter();
        break;
      case 'console':
      default:
        this.adapter = new ConsoleEmailAdapter();
        break;
    }
  }

  static getAdapter(): EmailProviderAdapter {
    if (!this.adapter) {
      this.initialize();
    }
    return this.adapter;
  }

  /**
   * Sends an email through the configured provider adapter.
   */
  static async send(options: SendEmailOptions): Promise<{ success: boolean; messageId?: string }> {
    if (!isValidEmailAddress(options.to)) {
      throw new Error('INVALID_RECIPIENT: Invalid recipient email address.');
    }
    const adapter = this.getAdapter();
    return adapter.send({ ...options, to: options.to.trim() });
  }

  static getPrimaryFrontendOrigin(): string {
    if (env.APP_PUBLIC_URL && env.APP_PUBLIC_URL.trim() !== '') {
      return env.APP_PUBLIC_URL.trim().replace(/\/+$/, '');
    }
    return env.FRONTEND_ORIGIN.split(',')[0].trim().replace(/\/+$/, '');
  }

  /**
   * Verifies that the active email provider adapter is safely configured.
   */
  static async verifyConfiguration(): Promise<boolean> {
    const adapter = this.getAdapter();
    if (adapter.verifyConfiguration) {
      return adapter.verifyConfiguration();
    }
    return true;
  }

  /**
   * Sends candidate email verification instructions with secure link.
   */
  static async sendVerificationEmail(
    to: string,
    name: string,
    rawToken: string
  ): Promise<{ success: boolean; messageId?: string }> {
    const safeName = escapeHtml(name || 'Candidate');
    const primaryOrigin = this.getPrimaryFrontendOrigin();
    const verificationUrl = `${primaryOrigin}/verify-email?token=${encodeURIComponent(rawToken)}`;

    const subject = 'Verify your email address - AptiCore';

    const text = `Hello ${name},\n\nThank you for signing up for AptiCore. Please verify your email address by visiting the following link:\n\n${verificationUrl}\n\nThis verification link expires in 24 hours. If you did not create this account, no action is required.\n\nBest regards,\nThe AptiCore Team`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Verify your email address</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F8FAFC; margin: 0; padding: 24px; color: #172033; }
    .card { background-color: #FFFFFF; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #E2E8F0; padding: 36px 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .logo { font-size: 20px; font-weight: 800; color: #0284C7; letter-spacing: -0.5px; margin-bottom: 24px; }
    h1 { font-size: 20px; font-weight: 700; color: #172033; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; line-height: 1.6; color: #64748B; margin: 0 0 18px 0; }
    .btn { display: inline-block; background-color: #0284C7; color: #FFFFFF !important; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 28px; border-radius: 10px; margin: 12px 0 24px 0; }
    .footer { margin-top: 24px; padding-top: 18px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #94A3B8; }
    .code-box { background-color: #F1F5F9; padding: 10px 14px; border-radius: 8px; font-family: monospace; font-size: 12px; color: #334155; word-break: break-all; margin: 12px 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">AptiCore</div>
    <h1>Verify your email address</h1>
    <p>Hi ${safeName},</p>
    <p>Welcome to AptiCore! Please confirm your email address to activate your candidate profile and access our interview preparation platform.</p>
    <div>
      <a href="${verificationUrl}" class="btn" target="_blank">Verify Email Address</a>
    </div>
    <p>Or paste this link into your browser:</p>
    <div class="code-box">${verificationUrl}</div>
    <div class="footer">
      <p>This verification link will expire in 24 hours. If you did not create an account on AptiCore, you can safely ignore this email.</p>
      <p>&copy; ${new Date().getFullYear()} AptiCore. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;

    return this.send({ to, subject, html, text });
  }

  /**
   * Sends secure password reset instructions with one-time link.
   */
  static async sendPasswordResetEmail(
    to: string,
    name: string,
    rawToken: string
  ): Promise<{ success: boolean; messageId?: string }> {
    const safeName = escapeHtml(name || 'User');
    const primaryOrigin = this.getPrimaryFrontendOrigin();
    const resetUrl = `${primaryOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const subject = 'Reset your AptiCore password';

    const text = `Hello ${name},\n\nWe received a request to reset your AptiCore account password. You can reset your password using the following link:\n\n${resetUrl}\n\nThis link will expire in 1 hour. If you did not request this password reset, please ignore this email. Your current password will remain unchanged.\n\nBest regards,\nThe AptiCore Team`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Reset your password</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F8FAFC; margin: 0; padding: 24px; color: #172033; }
    .card { background-color: #FFFFFF; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #E2E8F0; padding: 36px 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .logo { font-size: 20px; font-weight: 800; color: #0284C7; letter-spacing: -0.5px; margin-bottom: 24px; }
    h1 { font-size: 20px; font-weight: 700; color: #172033; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; line-height: 1.6; color: #64748B; margin: 0 0 18px 0; }
    .btn { display: inline-block; background-color: #0284C7; color: #FFFFFF !important; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 28px; border-radius: 10px; margin: 12px 0 24px 0; }
    .footer { margin-top: 24px; padding-top: 18px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #94A3B8; }
    .code-box { background-color: #F1F5F9; padding: 10px 14px; border-radius: 8px; font-family: monospace; font-size: 12px; color: #334155; word-break: break-all; margin: 12px 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">AptiCore</div>
    <h1>Password Reset Request</h1>
    <p>Hi ${safeName},</p>
    <p>We received a request to reset the password for your AptiCore account. Click the button below to choose a new password:</p>
    <div>
      <a href="${resetUrl}" class="btn" target="_blank">Reset Password</a>
    </div>
    <p>Or paste this link into your browser:</p>
    <div class="code-box">${resetUrl}</div>
    <div class="footer">
      <p>This password reset link is valid for 1 hour. If you did not make this request, your account remains secure and you can safely disregard this message.</p>
      <p>&copy; ${new Date().getFullYear()} AptiCore. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;

    return this.send({ to, subject, html, text });
  }
}

EmailService.initialize();
