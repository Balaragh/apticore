import { env } from '../../config/env';
import { IAvatarProvider, AvatarSessionOptions, AvatarSessionResponse } from './avatar.types';

export class HeyGenProvider implements IAvatarProvider {
  readonly name = 'heygen' as const;

  private getApiKey(): string {
    if (process.env.HEYGEN_API_KEY !== undefined) {
      return process.env.HEYGEN_API_KEY.trim();
    }
    return (env.HEYGEN_API_KEY || '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  getMissingKeys(): string[] {
    const missing: string[] = [];
    if (!this.isConfigured()) {
      missing.push('HEYGEN_API_KEY');
    }
    return missing;
  }

  async createSession(options?: AvatarSessionOptions): Promise<AvatarSessionResponse> {
    if (!this.isConfigured()) {
      throw new Error(
        'HeyGen provider is not configured. HEYGEN_API_KEY is missing in server/.env.'
      );
    }

    const avatarId = options?.avatarId || env.HEYGEN_AVATAR_ID || 'Wayne_20240711';
    const voiceId = options?.voiceId || env.HEYGEN_VOICE_ID;
    const quality = options?.quality || 'medium';

    try {
      const response = await fetch('https://api.heygen.com/v1/streaming.new', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
        },
        body: JSON.stringify({
          quality,
          avatar_name: avatarId,
          voice: voiceId ? { voice_id: voiceId } : undefined,
          version: 'v2',
          video_encoding: 'H264',
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HeyGen session creation failed (${response.status}): ${errText}`);
      }

      const data = await response.json();
      const payload = data.data || data;

      const sessionId = payload.session_id || payload.id;
      if (!sessionId) {
        throw new Error('HeyGen API response did not contain a valid session_id');
      }

      const iceServers =
        payload.ice_servers2 ||
        payload.ice_servers || [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ];

      return {
        sessionId,
        provider: 'heygen',
        connectionMode: 'webrtc_sdp',
        token: payload.token || payload.access_token,
        url: payload.url,
        iceServers,
        avatarId,
        voiceId,
      };
    } catch (err: any) {
      console.error('HeyGen createSession error:', err.message);
      throw err;
    }
  }

  async startSession(sessionId: string, sdp: any): Promise<{ sdp: any }> {
    if (!this.isConfigured()) {
      throw new Error('Cannot start stream: HeyGen provider is not configured.');
    }
    if (!sessionId) {
      throw new Error('Session ID is required to start HeyGen avatar stream.');
    }

    const sdpPayload = sdp?.sdp ? sdp : { type: 'offer', sdp };

    const response = await fetch('https://api.heygen.com/v1/streaming.start', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.getApiKey(),
      },
      body: JSON.stringify({
        session_id: sessionId,
        sdp: sdpPayload,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`HeyGen stream start failed (${response.status}): ${errText}`);
    }

    const data = await response.json();
    return { sdp: data.data?.sdp || data.sdp };
  }

  async speak(sessionId: string, text: string): Promise<{ success: boolean; message?: string }> {
    if (!this.isConfigured()) {
      throw new Error('Cannot dispatch speech: HeyGen provider is not configured.');
    }
    if (!sessionId) {
      throw new Error('Session ID is required to dispatch speech to HeyGen avatar.');
    }

    const response = await fetch('https://api.heygen.com/v1/streaming.task', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.getApiKey(),
      },
      body: JSON.stringify({
        session_id: sessionId,
        text,
        task_type: 'repeat',
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`HeyGen speech dispatch failed (${response.status}): ${errText}`);
    }

    return { success: true };
  }

  async interrupt(sessionId: string): Promise<{ success: boolean }> {
    if (!this.isConfigured() || !sessionId) return { success: false };

    try {
      await fetch('https://api.heygen.com/v1/streaming.interrupt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
        },
        body: JSON.stringify({ session_id: sessionId }),
      });
      return { success: true };
    } catch (err: any) {
      console.warn('HeyGen interrupt notice:', err.message);
      return { success: false };
    }
  }

  async closeSession(sessionId: string): Promise<{ success: boolean }> {
    if (!this.isConfigured() || !sessionId) return { success: true };

    try {
      await fetch('https://api.heygen.com/v1/streaming.stop', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
        },
        body: JSON.stringify({ session_id: sessionId }),
      });
      return { success: true };
    } catch (err: any) {
      console.warn('HeyGen session stop notice:', err.message);
      return { success: false };
    }
  }
}
