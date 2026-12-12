export type AvatarProviderName = 'heygen' | 'liveavatar' | 'tavus' | 'simli' | 'none';

export interface AvatarProviderStatus {
  isConfigured: boolean;
  isAvailable: boolean;
  provider: AvatarProviderName;
  recommendedProvider: 'tavus';
  configuredProviders: AvatarProviderName[];
  missingKeys: string[];
  defaultAvatarId: string;
  defaultVoiceId: string;
  instructions: {
    title: string;
    steps: string[];
    requiredEnvVars: string[];
    optionalEnvVars: string[];
    documentationUrl: string;
  };
}

export interface AvatarSessionOptions {
  provider?: AvatarProviderName;
  avatarId?: string;
  voiceId?: string;
  quality?: 'low' | 'medium' | 'high';
  targetRole?: string;
  difficulty?: string;
  candidateName?: string;
  interviewerName?: string;
  interviewerRole?: string;
  interviewerStyle?: string;
  durationMinutes?: number;
  interviewSessionId?: string;
  recordingConsent?: boolean;
  resumeSummary?: string;
  initialQuestion?: string;
  language?: string;
}

export interface AvatarSessionResponse {
  sessionId: string;
  provider: AvatarProviderName;
  connectionMode: 'webrtc_sdp' | 'daily_iframe' | 'livekit' | 'direct_url';
  transportMode?: 'daily_webrtc' | 'livekit' | 'webrtc_sdp' | 'iframe';
  token?: string;
  url?: string;
  livekitUrl?: string;
  livekitToken?: string;
  iceServers?: any[];
  avatarId?: string;
  voiceId?: string;
  maxCallDurationSeconds?: number;
  recordingEnabled?: boolean;
  /** Internal server-side token (stripped before returning HTTP response to client) */
  _serverSessionToken?: string;
}

export interface TavusAppMessagePayload {
  message_type: 'conversation';
  event_type: 'conversation.respond' | 'conversation.echo' | 'conversation.interrupt';
  conversation_id?: string;
  properties?: Record<string, any>;
}

export interface IAvatarProvider {
  readonly name: AvatarProviderName;
  isConfigured(): boolean;
  getMissingKeys(): string[];
  createSession(options?: AvatarSessionOptions): Promise<AvatarSessionResponse>;
  startSession?(sessionId: string, sdp: any): Promise<{ sdp: any }>;
  speak?(sessionId: string, text: string): Promise<{ success: boolean; message?: string }>;
  respond?(sessionId: string, text: string, mode?: 'respond' | 'echo'): Promise<{ success: boolean; message?: string }>;
  interrupt?(sessionId: string): Promise<{ success: boolean }>;
  keepAlive?(sessionId: string, serverSessionToken?: string): Promise<{ success: boolean }>;
  closeSession(sessionId: string, serverSessionToken?: string): Promise<{ success: boolean }>;
}
