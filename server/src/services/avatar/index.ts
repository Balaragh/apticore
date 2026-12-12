import { env } from '../../config/env';
import { AvatarSession, IAvatarSession } from '../../models/AvatarSession';
import {
  AvatarProviderName,
  AvatarProviderStatus,
  AvatarSessionOptions,
  AvatarSessionResponse,
  IAvatarProvider,
} from './avatar.types';
import { HeyGenProvider } from './heygen.provider';
import { LiveAvatarProvider } from './liveavatar.provider';
import { TavusProvider } from './tavus.provider';

export * from './avatar.types';
export * from './heygen.provider';
export * from './liveavatar.provider';
export * from './tavus.provider';

const SESSION_REGISTRY_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export interface OwnershipCheckOptions {
  requireSessionEvenIfUnconfigured?: boolean;
}

export class AvatarService {
  private static providers: Map<AvatarProviderName, IAvatarProvider> = new Map<
    AvatarProviderName,
    IAvatarProvider
  >([
    ['tavus', new TavusProvider()],
    ['liveavatar', new LiveAvatarProvider()],
    ['heygen', new HeyGenProvider()],
  ]);

  private static async pruneExpiredSessions(): Promise<void> {
    const now = new Date();
    await AvatarSession.updateMany(
      { status: 'active', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } }
    ).catch(() => {});
  }

  /**
   * Verifies that the authenticated user owns the persisted, active, unexpired avatar session.
   * Fails closed with 403/404 when the session is unknown, closed, expired, or owned by another user.
   */
  static async assertSessionOwnership(
    sessionId: string,
    userId?: string,
    userRole?: string,
    options: OwnershipCheckOptions = {}
  ): Promise<IAvatarSession> {
    if (!userId) {
      const err: any = new Error('Authentication required for avatar session access.');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!normalizedSessionId) {
      const err: any = new Error('Avatar session ID is required.');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const sessionDoc = await AvatarSession.findOne({
      providerSessionId: normalizedSessionId,
    }).select('+serverSessionToken');

    if (!sessionDoc) {
      if (!options.requireSessionEvenIfUnconfigured && !this.getProviderStatus().isConfigured) {
        throw new Error(
          'Real-time talking AI video provider is not configured. Set AVATAR_PROVIDER=tavus and TAVUS_API_KEY (or AVATAR_PROVIDER=liveavatar and LIVEAVATAR_API_KEY) in server/.env.'
        );
      }
      const err: any = new Error('Avatar streaming session not found.');
      err.statusCode = 404;
      err.code = 'AVATAR_SESSION_NOT_FOUND';
      throw err;
    }

    if (userRole !== 'admin' && sessionDoc.userId.toString() !== userId) {
      const err: any = new Error('Access denied. You do not own this avatar streaming session.');
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    if (sessionDoc.status !== 'active' || sessionDoc.expiresAt.getTime() <= Date.now()) {
      if (sessionDoc.status === 'active' && sessionDoc.expiresAt.getTime() <= Date.now()) {
        sessionDoc.status = 'expired';
        await sessionDoc.save().catch(() => {});
      }
      const err: any = new Error('Avatar streaming session has expired or is no longer active.');
      err.statusCode = 404;
      err.code =
        sessionDoc.status === 'closed' ? 'AVATAR_SESSION_CLOSED' : 'AVATAR_SESSION_EXPIRED';
      throw err;
    }

    return sessionDoc;
  }

  /**
   * Resolves the target provider adapter based on optional user selection
   * and backend AVATAR_PROVIDER configuration.
   *
   * NEVER silently falls back to another provider if the requested/active one fails.
   */
  static getActiveProvider(requestedName?: AvatarProviderName): IAvatarProvider {
    let targetName: AvatarProviderName | undefined = undefined;

    if (
      requestedName &&
      (requestedName === 'tavus' || requestedName === 'liveavatar' || requestedName === 'heygen')
    ) {
      targetName = requestedName;
    } else {
      const configuredEnv = (process.env.AVATAR_PROVIDER || env.AVATAR_PROVIDER) as AvatarProviderName;
      const tavusConfigured = this.providers.get('tavus')?.isConfigured();
      const liveavatarConfigured = this.providers.get('liveavatar')?.isConfigured();
      const heygenConfigured = this.providers.get('heygen')?.isConfigured();

      if (configuredEnv === 'tavus' && tavusConfigured) {
        targetName = 'tavus';
      } else if (configuredEnv === 'liveavatar' && liveavatarConfigured) {
        targetName = 'liveavatar';
      } else if (configuredEnv === 'heygen' && heygenConfigured) {
        targetName = 'heygen';
      } else {
        if (tavusConfigured) {
          targetName = 'tavus';
        } else if (liveavatarConfigured) {
          targetName = 'liveavatar';
        } else if (heygenConfigured) {
          targetName = 'heygen';
        }
      }
    }

    if (!targetName) {
      throw new Error(
        'Real-time talking AI video provider is not configured. Set AVATAR_PROVIDER=tavus and TAVUS_API_KEY (or AVATAR_PROVIDER=liveavatar and LIVEAVATAR_API_KEY) in server/.env.'
      );
    }

    const provider = this.providers.get(targetName);
    if (!provider) {
      throw new Error(`Unsupported avatar provider: "${targetName}".`);
    }

    return provider;
  }

  /**
   * Returns current backend avatar provider configuration status.
   * Never leaks secret keys or credentials to the client.
   */
  static getProviderStatus(): AvatarProviderStatus {
    const configured: AvatarProviderName[] = [];
    const missing: string[] = [];

    const tavus = this.providers.get('tavus');
    if (tavus?.isConfigured()) {
      configured.push('tavus');
    } else {
      missing.push('TAVUS_API_KEY');
    }

    const liveavatar = this.providers.get('liveavatar');
    if (liveavatar?.isConfigured()) {
      configured.push('liveavatar');
    } else {
      missing.push('LIVEAVATAR_API_KEY');
    }

    const heygen = this.providers.get('heygen');
    if (heygen?.isConfigured()) {
      configured.push('heygen');
    }

    let activeProvider: AvatarProviderName = (process.env.AVATAR_PROVIDER ||
      env.AVATAR_PROVIDER) as AvatarProviderName;
    if (
      activeProvider !== 'tavus' &&
      activeProvider !== 'liveavatar' &&
      activeProvider !== 'heygen'
    ) {
      if (configured.length > 0) {
        activeProvider = configured[0];
      } else {
        activeProvider = 'none';
      }
    }

    const isConfigured =
      configured.length > 0 &&
      activeProvider !== 'none' &&
      configured.includes(activeProvider);

    return {
      isConfigured,
      isAvailable: isConfigured,
      provider: activeProvider,
      recommendedProvider: 'tavus',
      configuredProviders: configured,
      missingKeys: isConfigured ? [] : missing,
      defaultAvatarId:
        activeProvider === 'liveavatar'
          ? process.env.LIVEAVATAR_AVATAR_ID || env.LIVEAVATAR_AVATAR_ID || ''
          : activeProvider === 'heygen'
          ? process.env.HEYGEN_AVATAR_ID || env.HEYGEN_AVATAR_ID || 'Wayne_20240711'
          : process.env.TAVUS_REPLICA_ID || env.TAVUS_REPLICA_ID || 'r79e1c033f',
      defaultVoiceId:
        activeProvider === 'liveavatar'
          ? process.env.LIVEAVATAR_VOICE_ID || env.LIVEAVATAR_VOICE_ID || ''
          : env.HEYGEN_VOICE_ID || 'en-US-JennyNeural',
      instructions: {
        title: 'Real-Time Talking AI Video Interview Setup (Tavus CVI v2 / LiveAvatar)',
        requiredEnvVars:
          activeProvider === 'liveavatar'
            ? ['AVATAR_PROVIDER', 'LIVEAVATAR_API_KEY', 'LIVEAVATAR_AVATAR_ID']
            : activeProvider === 'heygen'
            ? ['AVATAR_PROVIDER', 'HEYGEN_API_KEY']
            : ['AVATAR_PROVIDER', 'TAVUS_API_KEY'],
        optionalEnvVars:
          activeProvider === 'liveavatar'
            ? ['LIVEAVATAR_VOICE_ID', 'LIVEAVATAR_CONTEXT_ID']
            : activeProvider === 'heygen'
            ? ['HEYGEN_AVATAR_ID', 'HEYGEN_VOICE_ID']
            : ['TAVUS_REPLICA_ID', 'TAVUS_PERSONA_ID', 'TAVUS_CALLBACK_URL', 'TAVUS_CALLBACK_SECRET'],
        steps: [
          'Recommended: Create a Tavus account at https://platform.tavus.io and generate an API key (optionally create a Replica & Persona).',
          'Alternative: Create a LiveAvatar account at https://app.liveavatar.com (HeyGen real-time successor) and obtain LIVEAVATAR_API_KEY + LIVEAVATAR_AVATAR_ID.',
          'Add credentials to server/.env (e.g. AVATAR_PROVIDER=tavus and TAVUS_API_KEY=...).',
          'Restart the backend server. AptiCore will automatically connect live two-way talking video.',
        ],
        documentationUrl:
          activeProvider === 'liveavatar'
            ? 'https://docs.liveavatar.com'
            : activeProvider === 'heygen'
            ? 'https://docs.liveavatar.com'
            : 'https://docs.tavus.io/sections/conversational-video-interface/cvi-overview',
      },
    };
  }

  /**
   * Initializes a real-time streaming session and persists ownership in MongoDB.
   */
  static async createSession(
    options?: AvatarSessionOptions,
    ownerUserId?: string
  ): Promise<AvatarSessionResponse> {
    if (!ownerUserId) {
      const err: any = new Error('Authentication required to initialize an avatar session.');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    await this.pruneExpiredSessions();
    const provider = this.getActiveProvider(options?.provider);

    if (!provider.isConfigured()) {
      const missing = provider.getMissingKeys();
      throw new Error(
        `Avatar provider "${provider.name}" is not configured. Missing environment variable(s): ${missing.join(', ')}.`
      );
    }

    try {
      const session = await provider.createSession(options);
      const ttlMs = session.maxCallDurationSeconds
        ? Math.max(SESSION_REGISTRY_TTL_MS, session.maxCallDurationSeconds * 1000)
        : SESSION_REGISTRY_TTL_MS;

      await AvatarSession.findOneAndUpdate(
        { providerSessionId: session.sessionId },
        {
          $set: {
            userId: ownerUserId,
            provider: provider.name,
            interviewSessionId: options?.interviewSessionId || undefined,
            serverSessionToken: session._serverSessionToken || undefined,
            status: 'active',
            expiresAt: new Date(Date.now() + ttlMs),
            closedAt: null,
          },
        },
        { upsert: true, new: true }
      );

      // Never expose server-only tokens in client response
      const { _serverSessionToken, ...safeResponse } = session;
      return safeResponse;
    } catch (err: any) {
      console.error(`Avatar provider [${provider.name}] session creation failed:`, err.message);
      throw err;
    }
  }

  static async startSession(
    sessionId: string,
    sdp: any,
    sessionDoc?: IAvatarSession
  ): Promise<{ sdp: any }> {
    const doc =
      sessionDoc || (await AvatarSession.findOne({ providerSessionId: sessionId }));
    const provider = this.getActiveProvider(doc?.provider);

    if (!provider.startSession) {
      return { sdp: null };
    }

    return await provider.startSession(sessionId, sdp);
  }

  static async speak(
    sessionId: string,
    text: string,
    sessionDoc?: IAvatarSession
  ): Promise<{ success: boolean; message?: string }> {
    const doc =
      sessionDoc || (await AvatarSession.findOne({ providerSessionId: sessionId }));
    const provider = this.getActiveProvider(doc?.provider);

    if (!provider.speak) {
      return { success: true };
    }

    return await provider.speak(sessionId, text);
  }

  static async respond(
    sessionId: string,
    text: string,
    mode: 'respond' | 'echo' = 'respond',
    sessionDoc?: IAvatarSession
  ): Promise<{ success: boolean; message?: string }> {
    const doc =
      sessionDoc || (await AvatarSession.findOne({ providerSessionId: sessionId }));
    const provider = this.getActiveProvider(doc?.provider);

    if (provider.respond) {
      return await provider.respond(sessionId, text, mode);
    }
    if (provider.speak) {
      return await provider.speak(sessionId, text);
    }
    return { success: true };
  }

  static async interrupt(
    sessionId: string,
    sessionDoc?: IAvatarSession
  ): Promise<{ success: boolean }> {
    const doc =
      sessionDoc || (await AvatarSession.findOne({ providerSessionId: sessionId }));
    const provider = this.getActiveProvider(doc?.provider);

    if (!provider.interrupt) {
      return { success: true };
    }

    return await provider.interrupt(sessionId);
  }

  static async keepAlive(
    sessionId: string,
    sessionDoc?: IAvatarSession
  ): Promise<{ success: boolean }> {
    const doc =
      sessionDoc ||
      (await AvatarSession.findOne({ providerSessionId: sessionId }).select('+serverSessionToken'));
    const provider = this.getActiveProvider(doc?.provider);

    if (!provider.keepAlive) {
      return { success: true };
    }

    return await provider.keepAlive(sessionId, doc?.serverSessionToken);
  }

  static async closeSession(
    sessionId: string,
    sessionDoc?: IAvatarSession
  ): Promise<{ success: boolean }> {
    const doc =
      sessionDoc ||
      (await AvatarSession.findOne({ providerSessionId: sessionId }).select('+serverSessionToken'));

    let provider: IAvatarProvider;
    try {
      provider = this.getActiveProvider(doc?.provider);
    } catch {
      if (doc) {
        doc.status = 'closed';
        doc.closedAt = new Date();
        await doc.save().catch(() => {});
      }
      return { success: false };
    }

    try {
      const result = await provider.closeSession(sessionId, doc?.serverSessionToken);
      if (doc) {
        doc.status = 'closed';
        doc.closedAt = new Date();
        await doc.save().catch(() => {});
      }
      return result;
    } catch (err: any) {
      console.warn(`Error closing session on [${provider.name}]:`, err.message);
      if (doc) {
        doc.status = 'closed';
        doc.closedAt = new Date();
        await doc.save().catch(() => {});
      }
      return { success: false };
    }
  }
}
