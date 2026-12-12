import { env } from '../../config/env';
import { IAvatarProvider, AvatarSessionOptions, AvatarSessionResponse } from './avatar.types';

/**
 * LiveAvatar Provider (official 2026 HeyGen real-time streaming successor)
 * Uses https://api.liveavatar.com/v1/sessions/* with ephemeral LiveKit WebRTC tokens.
 */
export class LiveAvatarProvider implements IAvatarProvider {
  readonly name = 'liveavatar' as const;

  private getApiKey(): string {
    if (process.env.LIVEAVATAR_API_KEY !== undefined) {
      return process.env.LIVEAVATAR_API_KEY.trim();
    }
    return (env.LIVEAVATAR_API_KEY || '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  getMissingKeys(): string[] {
    const missing: string[] = [];
    if (!this.isConfigured()) {
      missing.push('LIVEAVATAR_API_KEY');
    }
    return missing;
  }

  async createSession(options?: AvatarSessionOptions): Promise<AvatarSessionResponse> {
    if (!this.isConfigured()) {
      throw new Error(
        'LiveAvatar provider is not configured. LIVEAVATAR_API_KEY is missing in server/.env.'
      );
    }

    const avatarId =
      options?.avatarId || process.env.LIVEAVATAR_AVATAR_ID || env.LIVEAVATAR_AVATAR_ID;
    const voiceId =
      options?.voiceId || process.env.LIVEAVATAR_VOICE_ID || env.LIVEAVATAR_VOICE_ID;
    const contextId = process.env.LIVEAVATAR_CONTEXT_ID || env.LIVEAVATAR_CONTEXT_ID;

    if (!avatarId) {
      throw new Error(
        'LiveAvatar requires an avatar_id. Set LIVEAVATAR_AVATAR_ID in server/.env.'
      );
    }

    const tokenBody: Record<string, any> = {
      mode: 'FULL',
      avatar_id: avatarId,
      avatar_persona: {
        ...(voiceId ? { voice_id: voiceId } : {}),
        ...(contextId ? { context_id: contextId } : {}),
        language: options?.language || 'en',
      },
    };

    const tokenRes = await fetch('https://api.liveavatar.com/v1/sessions/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-KEY': this.getApiKey(),
      },
      body: JSON.stringify(tokenBody),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      throw new Error(`LiveAvatar token creation failed (${tokenRes.status}): ${errText}`);
    }

    const tokenJson = await tokenRes.json();
    const tokenData = tokenJson.data || tokenJson;
    const sessionId = tokenData.session_id;
    const sessionToken = tokenData.session_token;

    if (!sessionId || !sessionToken) {
      throw new Error('LiveAvatar response did not include session_id and session_token.');
    }

    // Start session on backend using ephemeral session_token to obtain LiveKit client join parameters
    const startRes = await fetch('https://api.liveavatar.com/v1/sessions/start', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
    });

    if (!startRes.ok) {
      const errText = await startRes.text();
      throw new Error(`LiveAvatar session start failed (${startRes.status}): ${errText}`);
    }

    const startJson = await startRes.json();
    const startData = startJson.data || startJson;

    return {
      sessionId,
      provider: 'liveavatar',
      connectionMode: 'livekit',
      transportMode: 'livekit',
      livekitUrl: startData.livekit_url,
      livekitToken: startData.livekit_client_token,
      avatarId,
      voiceId,
      maxCallDurationSeconds: startData.max_session_duration || 1800,
      recordingEnabled: false,
      _serverSessionToken: sessionToken,
    };
  }

  async keepAlive(sessionId: string, serverSessionToken?: string): Promise<{ success: boolean }> {
    if (!serverSessionToken || !sessionId) {
      return { success: false };
    }

    const response = await fetch('https://api.liveavatar.com/v1/sessions/keep-alive', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${serverSessionToken}`,
      },
      body: JSON.stringify({ session_id: sessionId }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`LiveAvatar keep-alive failed (${response.status}): ${errText}`);
    }

    return { success: true };
  }

  async closeSession(sessionId: string, serverSessionToken?: string): Promise<{ success: boolean }> {
    if (!sessionId || !serverSessionToken) return { success: true };

    try {
      await fetch('https://api.liveavatar.com/v1/sessions/stop', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${serverSessionToken}`,
        },
        body: JSON.stringify({ session_id: sessionId }),
      });
      return { success: true };
    } catch (err: any) {
      console.warn('LiveAvatar closeSession notice:', err.message);
      return { success: false };
    }
  }
}
