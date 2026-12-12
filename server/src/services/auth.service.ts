import { Response } from 'express';
import { Types } from 'mongoose';
import { User, Session, VerificationToken } from '../models';
import {
  hashPassword,
  verifyPassword,
  generateSecureToken,
  hashToken,
} from '../utils/crypto';
import { env, isProd } from '../config/env';
import { EmailService } from './email.service';

export interface CookieConfig {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  maxAge: number;
  path: string;
  domain?: string;
}

export function getSessionCookieOptions(): CookieConfig {
  const sameSite: 'lax' | 'strict' | 'none' = env.SESSION_COOKIE_SAME_SITE ?? (isProd ? 'none' : 'lax');
  const config: CookieConfig = {
    httpOnly: true,
    secure: isProd || sameSite === 'none',
    sameSite,
    maxAge: env.SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  };
  if (env.SESSION_COOKIE_DOMAIN) {
    config.domain = env.SESSION_COOKIE_DOMAIN;
  }
  return config;
}

export function getClearCookieOptions(): Omit<CookieConfig, 'maxAge'> {
  const { maxAge: _maxAge, ...clearOpts } = getSessionCookieOptions();
  return clearOpts;
}

export class AuthService {
  /**
   * Creates a secure server-managed session in MongoDB and sets the HttpOnly cookie.
   */
  static async createSession(
    userId: string,
    res: Response,
    userAgent = '',
    ipAddress = ''
  ): Promise<string> {
    const rawToken = generateSecureToken();
    const tokenHash = hashToken(rawToken);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + env.SESSION_MAX_AGE_DAYS);

    await Session.create({
      userId,
      sessionTokenHash: tokenHash,
      userAgent,
      ipAddress,
      expiresAt,
    });

    res.cookie(env.SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());

    return rawToken;
  }

  /**
   * Revokes the current session and clears the cookie.
   */
  static async revokeSession(token: string, res: Response): Promise<void> {
    if (token) {
      const tokenHash = hashToken(token);
      await Session.findOneAndUpdate(
        { sessionTokenHash: tokenHash },
        { revokedAt: new Date() }
      );
    }
    res.clearCookie(env.SESSION_COOKIE_NAME, getClearCookieOptions());
  }

  /**
   * Registers a new user. In production, accounts are unverified until email confirmation.
   */
  static async registerUser(
    name: string,
    email: string,
    password: string,
    role: 'candidate' | 'interviewer',
    res: Response,
    userAgent?: string,
    ipAddress?: string,
    priorSessionToken?: string
  ): Promise<Record<string, any>> {
    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      throw new Error('EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await hashPassword(password);

    // In production, accounts MUST be unverified upon registration.
    // Explicit AUTO_VERIFY_EMAIL bypass only allowed in non-production environments.
    const shouldAutoVerify = !isProd && Boolean(env.AUTO_VERIFY_EMAIL);
    const emailVerifiedAt = shouldAutoVerify ? new Date() : null;

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: role || 'candidate',
      accountStatus: 'active',
      emailVerifiedAt,
    });

    let verificationEmailSent = Boolean(emailVerifiedAt);

    // If account requires verification, generate token and dispatch verification email
    if (!emailVerifiedAt) {
      const rawToken = generateSecureToken();
      const tokenHash = hashToken(rawToken);

      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + 24); // 24 hours expiry

      const tokenDoc = await VerificationToken.create({
        userId: user._id,
        tokenHash,
        type: 'email_verification',
        expiresAt,
      });

      try {
        await EmailService.sendVerificationEmail(user.email, user.name, rawToken);
        verificationEmailSent = true;
      } catch (emailErr: any) {
        // Remove undelivered token and log safely without exposing raw tokens
        await VerificationToken.findByIdAndDelete(tokenDoc._id).catch(() => {});
        console.error('Failed to send verification email during registration:', emailErr?.message || 'Unknown error');
        verificationEmailSent = false;
      }
    }

    if (priorSessionToken) {
      await Session.findOneAndUpdate(
        { sessionTokenHash: hashToken(priorSessionToken), revokedAt: null },
        { revokedAt: new Date() }
      ).catch(() => {});
    }

    await this.createSession(user._id.toString(), res, userAgent, ipAddress);

    return {
      ...user.toJSON(),
      verificationEmailSent,
    };
  }

  /**
   * Authenticates user credentials and starts a session.
   */
  static async loginUser(
    email: string,
    password: string,
    res: Response,
    userAgent?: string,
    ipAddress?: string,
    priorSessionToken?: string
  ) {
    const normalizedEmail = email.toLowerCase().trim();

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      // Return generic error to prevent account enumeration
      throw new Error('INVALID_CREDENTIALS');
    }

    const isMatch = await verifyPassword(password, user.passwordHash);
    if (!isMatch) {
      throw new Error('INVALID_CREDENTIALS');
    }

    if (user.accountStatus !== 'active') {
      throw new Error('ACCOUNT_SUSPENDED');
    }

    if (priorSessionToken) {
      await Session.findOneAndUpdate(
        { sessionTokenHash: hashToken(priorSessionToken), revokedAt: null },
        { revokedAt: new Date() }
      ).catch(() => {});
    }

    await this.createSession(user._id.toString(), res, userAgent, ipAddress);

    return user.toJSON();
  }

  /**
   * Verifies user email using the secure token hash from the verification link.
   */
  static async verifyEmail(token: string) {
    if (!token || typeof token !== 'string') {
      throw new Error('INVALID_TOKEN');
    }

    const tokenHash = hashToken(token.trim());

    const record = await VerificationToken.findOne({
      tokenHash,
      type: 'email_verification',
    });

    if (!record) {
      throw new Error('INVALID_TOKEN');
    }

    if (record.usedAt) {
      throw new Error('TOKEN_ALREADY_USED');
    }

    if (new Date() > record.expiresAt) {
      throw new Error('TOKEN_EXPIRED');
    }

    // Atomically mark token as consumed to prevent concurrent double-consumption
    const consumed = await VerificationToken.findOneAndUpdate(
      { _id: record._id, usedAt: null },
      { usedAt: new Date() },
      { new: true }
    );

    if (!consumed) {
      throw new Error('TOKEN_ALREADY_USED');
    }

    // Invalidate any other active email_verification tokens for this user
    await VerificationToken.updateMany(
      { userId: record.userId, type: 'email_verification', usedAt: null },
      { usedAt: new Date() }
    );

    // Update user record
    const user = await User.findByIdAndUpdate(
      record.userId,
      { emailVerifiedAt: new Date() },
      { new: true }
    );

    if (!user || user.accountStatus !== 'active') {
      throw new Error('INVALID_TOKEN');
    }

    return {
      verified: true,
      user: user.toJSON(),
    };
  }

  /**
   * Resends email verification link to user.
   */
  static async resendVerificationEmail(userIdOrEmail: string): Promise<void> {
    let user = null;
    if (Types.ObjectId.isValid(userIdOrEmail)) {
      user = await User.findById(userIdOrEmail);
    }
    if (!user && userIdOrEmail.includes('@')) {
      user = await User.findOne({ email: userIdOrEmail.toLowerCase().trim() });
    }

    // If user does not exist or already verified, return silently without disclosing account existence
    if (!user || user.emailVerifiedAt) {
      return;
    }

    // Invalidate prior unused email verification tokens
    await VerificationToken.updateMany(
      { userId: user._id, type: 'email_verification', usedAt: null },
      { usedAt: new Date() }
    );

    const rawToken = generateSecureToken();
    const tokenHash = hashToken(rawToken);

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24); // 24 hours expiry

    const tokenDoc = await VerificationToken.create({
      userId: user._id,
      tokenHash,
      type: 'email_verification',
      expiresAt,
    });

    try {
      await EmailService.sendVerificationEmail(user.email, user.name, rawToken);
    } catch (err: any) {
      await VerificationToken.findByIdAndDelete(tokenDoc._id).catch(() => {});
      console.error('Failed to dispatch verification email:', err?.message || 'Unknown error');
      throw new Error('EMAIL_DELIVERY_FAILED');
    }
  }

  /**
   * Dispatches password reset link to user's email without leaking account existence.
   */
  static async requestPasswordReset(email: string): Promise<void> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Do not reveal if email does not exist
    if (!user) {
      return;
    }

    // Invalidate prior active password reset tokens
    await VerificationToken.updateMany(
      { userId: user._id, type: 'password_reset', usedAt: null },
      { usedAt: new Date() }
    );

    const rawToken = generateSecureToken();
    const tokenHash = hashToken(rawToken);

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 1); // 1 hour expiry

    const tokenDoc = await VerificationToken.create({
      userId: user._id,
      tokenHash,
      type: 'password_reset',
      expiresAt,
    });

    try {
      await EmailService.sendPasswordResetEmail(user.email, user.name, rawToken);
    } catch (err: any) {
      await VerificationToken.findByIdAndDelete(tokenDoc._id).catch(() => {});
      console.error('Failed to dispatch password reset email:', err?.message || 'Unknown error');
      throw new Error('EMAIL_DELIVERY_FAILED');
    }
  }

  /**
   * Resets password using valid token and revokes all active sessions for security.
   */
  static async resetPasswordWithToken(token: string, newPassword: string): Promise<void> {
    if (!token || typeof token !== 'string') {
      throw new Error('INVALID_OR_EXPIRED_TOKEN');
    }

    const tokenHash = hashToken(token.trim());

    const record = await VerificationToken.findOne({
      tokenHash,
      type: 'password_reset',
    });

    if (!record) {
      throw new Error('INVALID_OR_EXPIRED_TOKEN');
    }

    if (record.usedAt) {
      throw new Error('TOKEN_ALREADY_USED');
    }

    if (new Date() > record.expiresAt) {
      throw new Error('TOKEN_EXPIRED');
    }

    // Atomically mark token as consumed to prevent concurrent race conditions
    const consumed = await VerificationToken.findOneAndUpdate(
      { _id: record._id, usedAt: null },
      { usedAt: new Date() },
      { new: true }
    );

    if (!consumed) {
      throw new Error('TOKEN_ALREADY_USED');
    }

    // Invalidate any other outstanding password_reset tokens
    await VerificationToken.updateMany(
      { userId: record.userId, type: 'password_reset', usedAt: null },
      { usedAt: new Date() }
    );

    const passwordHash = await hashPassword(newPassword);

    await User.findByIdAndUpdate(record.userId, { passwordHash });

    // Revoke all existing sessions for this user across all devices
    await Session.updateMany(
      { userId: record.userId, revokedAt: null },
      { revokedAt: new Date() }
    );
  }
}
