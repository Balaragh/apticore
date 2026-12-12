import { env } from '../../config/env';
import {
  IAvatarProvider,
  AvatarSessionOptions,
  AvatarSessionResponse,
  TavusAppMessagePayload,
} from './avatar.types';

export class TavusProvider implements IAvatarProvider {
  readonly name = 'tavus' as const;

  private getApiKey(): string {
    if (process.env.TAVUS_API_KEY !== undefined) {
      return process.env.TAVUS_API_KEY.trim();
    }
    return (env.TAVUS_API_KEY || '').trim();
  }

  private getCallbackUrl(): string {
    return (process.env.TAVUS_CALLBACK_URL ?? env.TAVUS_CALLBACK_URL ?? '').trim();
  }

  private getCallbackSecret(): string {
    return (process.env.TAVUS_CALLBACK_SECRET ?? env.TAVUS_CALLBACK_SECRET ?? '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  getMissingKeys(): string[] {
    const missing: string[] = [];
    if (!this.isConfigured()) {
      missing.push('TAVUS_API_KEY');
    }
    return missing;
  }

  async createSession(options?: AvatarSessionOptions): Promise<AvatarSessionResponse> {
    if (!this.isConfigured()) {
      throw new Error(
        'Tavus provider is not configured. TAVUS_API_KEY is missing in server/.env.'
      );
    }

    const replicaId = options?.avatarId || process.env.TAVUS_REPLICA_ID || env.TAVUS_REPLICA_ID || 'r79e1c033f';
    const personaId = process.env.TAVUS_PERSONA_ID || env.TAVUS_PERSONA_ID || 'p0b46deb';
    const role = options?.targetRole || 'Software Engineer';
    const difficulty = options?.difficulty || 'medium';
    const candidateName = options?.candidateName || 'Candidate';
    const interviewerName = options?.interviewerName || 'Corporate Interviewer';
    const interviewerRole = options?.interviewerRole || 'Staff Technical Interviewer';
    const interviewerStyle = options?.interviewerStyle || 'Rigorous & Professional';
    const maxCallDurationSeconds = Math.min(
      3600,
      Math.max(300, (options?.durationMinutes || 30) * 60)
    );
    const enableRecording = Boolean(
      (process.env.TAVUS_ENABLE_RECORDING === 'true' || env.TAVUS_ENABLE_RECORDING) &&
        options?.recordingConsent === true
    );

    let conversationalContext = `You are ${interviewerName}, a ${interviewerRole} (${interviewerStyle}) at AptiCore conducting a real-time face-to-face interview for a ${role} position (${difficulty} difficulty). Listen attentively to the candidate's spoken responses, ask relevant context-aware follow-up questions, probe real-world trade-offs, and keep each reply concise and natural like a real Google Meet company interviewer.`;
    if (options?.resumeSummary) {
      conversationalContext += ` Candidate background: ${options.resumeSummary}. Reference their projects and skills naturally.`;
    }
    if (options?.initialQuestion) {
      conversationalContext += ` Start by asking this opening technical question: "${options.initialQuestion}".`;
    }

    let customGreeting = `Hello ${candidateName}! I'm ${interviewerName}, ${interviewerRole}. Thanks for joining this ${role} interview.`;
    if (options?.initialQuestion) {
      customGreeting += ` Let's get started: ${options.initialQuestion}`;
    } else {
      customGreeting += ` Whenever you're ready, tell me briefly about your recent engineering work and we'll dive in.`;
    }

    const payload: Record<string, any> = {
      replica_id: replicaId,
      persona_id: personaId,
      conversation_name: `AptiCore ${role} Interview ${Date.now()}`,
      conversational_context: conversationalContext,
      custom_greeting: customGreeting,
      properties: {
        max_call_duration: maxCallDurationSeconds,
        participant_left_timeout: 30,
        enable_recording: enableRecording,
        enable_closed_captions: true,
      },
    };

    const callbackUrl = this.getCallbackUrl();
    const callbackSecret = this.getCallbackSecret();
    if (callbackUrl) {
      payload.callback_url = callbackUrl;
      if (callbackSecret) {
        payload.callback_secret = callbackSecret;
      }
    }

    try {
      // Primary: Tavus CVI v2 conversations endpoint
      let response = await fetch('https://tavusapi.com/v2/conversations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
        },
        body: JSON.stringify(payload),
      });

      // Backward-compatible fallback to v1 if v2 returns 404
      if (response.status === 404) {
        response = await fetch('https://tavusapi.com/v1/conversations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.getApiKey(),
          },
          body: JSON.stringify(payload),
        });
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Tavus conversation creation failed (${response.status}): ${errText}`);
      }

      const data = await response.json();
      const conversationId = data.conversation_id || data.id;
      const rawUrl = data.conversation_url || data.url;
      const conversationUrl =
        rawUrl && data.meeting_token && !String(rawUrl).includes('?t=')
          ? `${rawUrl}?t=${encodeURIComponent(data.meeting_token)}`
          : rawUrl;

      if (!conversationId) {
        throw new Error('Tavus API response did not contain a valid conversation_id');
      }

      return {
        sessionId: conversationId,
        provider: 'tavus',
        connectionMode: 'daily_iframe',
        transportMode: 'daily_webrtc',
        url: conversationUrl,
        avatarId: replicaId,
        maxCallDurationSeconds,
        recordingEnabled: enableRecording,
      };
    } catch (err: any) {
      console.error('Tavus createSession error:', err.message);
      throw err;
    }
  }

  async sendAppMessage(
    sessionId: string,
    payload: TavusAppMessagePayload
  ): Promise<{ success: boolean; message?: string }> {
    if (!this.isConfigured()) {
      throw new Error('Tavus provider is not configured. TAVUS_API_KEY is missing in server/.env.');
    }
    if (!sessionId) {
      throw new Error('Session ID is required for Tavus interaction events.');
    }

    const response = await fetch(
      `https://tavusapi.com/v2/conversations/${encodeURIComponent(sessionId)}/send-app-message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.getApiKey(),
        },
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Tavus app message failed (${response.status}): ${errText}`);
    }

    return { success: true };
  }

  async startSession(_sessionId: string, _sdp: any): Promise<{ sdp: any }> {
    // Tavus CVI manages WebRTC transport via Daily.co room URL
    return { sdp: null };
  }

  async speak(sessionId: string, text: string): Promise<{ success: boolean; message?: string }> {
    if (!this.isConfigured()) {
      throw new Error('Cannot dispatch speech: Tavus provider is not configured.');
    }
    // Uses Tavus official conversation.echo event when explicitly delivering structured text
    return this.sendAppMessage(sessionId, {
      message_type: 'conversation',
      event_type: 'conversation.echo',
      conversation_id: sessionId,
      properties: {
        modality: 'text',
        text,
        done: true,
      },
    });
  }

  async respond(
    sessionId: string,
    text: string,
    mode: 'respond' | 'echo' = 'respond'
  ): Promise<{ success: boolean; message?: string }> {
    if (mode === 'echo') {
      return this.speak(sessionId, text);
    }
    return this.sendAppMessage(sessionId, {
      message_type: 'conversation',
      event_type: 'conversation.respond',
      conversation_id: sessionId,
      properties: {
        text,
      },
    });
  }

  async interrupt(sessionId: string): Promise<{ success: boolean }> {
    if (!this.isConfigured() || !sessionId) return { success: true };
    try {
      await this.sendAppMessage(sessionId, {
        message_type: 'conversation',
        event_type: 'conversation.interrupt',
        conversation_id: sessionId,
      });
      return { success: true };
    } catch (err: any) {
      console.warn('Tavus interrupt notice:', err.message);
      return { success: false };
    }
  }

  async closeSession(sessionId: string): Promise<{ success: boolean }> {
    if (!this.isConfigured() || !sessionId) return { success: true };

    try {
      // Tavus official end conversation endpoint
      const response = await fetch(
        `https://tavusapi.com/v2/conversations/${encodeURIComponent(sessionId)}/end`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.getApiKey(),
          },
        }
      );

      if (!response.ok && response.status === 404) {
        await fetch(`https://tavusapi.com/v1/conversations/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.getApiKey(),
          },
        }).catch(() => {});
      }

      return { success: true };
    } catch (err: any) {
      console.warn('Tavus session close notice:', err.message);
      return { success: false };
    }
  }
}
