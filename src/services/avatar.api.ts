export type AvatarProviderName = 'tavus' | 'liveavatar' | 'heygen' | 'simli' | 'none';
export type ActiveAvatarProviderName = 'tavus' | 'liveavatar' | 'heygen';

export interface AvatarStatusResponse {
  isConfigured: boolean;
  provider: AvatarProviderName;
  recommendedProvider?: 'tavus' | 'liveavatar';
  configuredProviders: string[];
  missingKeys: string[];
  defaultAvatarId: string;
  defaultVoiceId: string;
  instructions: {
    title: string;
    steps: string[];
    documentationUrl: string;
  };
}

export interface AvatarSessionResponse {
  sessionId: string;
  provider: ActiveAvatarProviderName | 'simli';
  connectionMode?: 'webrtc_sdp' | 'daily_iframe' | 'livekit' | 'direct_url';
  transportMode?: 'daily_webrtc' | 'livekit_webrtc' | 'webrtc_sdp';
  token?: string;
  url?: string;
  livekitUrl?: string;
  livekitToken?: string;
  iceServers?: any[];
  avatarId?: string;
  maxCallDurationSeconds?: number;
  recordingEnabled?: boolean;
}

export interface ConversationalChatInput {
  candidateAnswer: string;
  currentQuestion: string;
  category?: string;
  difficulty?: string;
  targetRole?: string;
  experienceLevel?: string;
  interviewSessionId?: string;
  questionId?: string;
  avatarSessionId?: string;
  interviewerName?: string;
  interviewerRole?: string;
  interviewerStyle?: string;
  conversationHistory?: Array<{ role: 'interviewer' | 'candidate'; text: string }>;
  language?: 'en' | 'ta' | 'hi';
}

export interface ConversationalChatResponse {
  interviewerSpokenReply: string;
  followUpQuestion?: string;
  isSatisfactory: boolean;
  score: number;
  evaluation: {
    strengths: string[];
    improvements: string[];
    keyPointsHit: string[];
    keyPointsMissed: string[];
    starAssessment?: {
      situationPresent: boolean;
      taskPresent: boolean;
      actionPresent: boolean;
      resultPresent: boolean;
      critique: string;
    };
  };
}

import { apiClient } from '@/lib/api-client';

export const avatarApi = {
  /**
   * Fetch backend avatar provider status & diagnostic configuration
   */
  async getStatus(): Promise<AvatarStatusResponse> {
    return apiClient.get<AvatarStatusResponse>('/interview/avatar/status');
  },

  /**
   * Request backend to start real-time photorealistic avatar streaming session
   */
  async createSession(options?: {
    provider?: ActiveAvatarProviderName;
    avatarId?: string;
    voiceId?: string;
    quality?: 'low' | 'medium' | 'high';
    role?: string;
    difficulty?: 'easy' | 'medium' | 'hard';
    initialQuestion?: string;
    interviewerName?: string;
    interviewerRole?: string;
    interviewerStyle?: string;
    durationMinutes?: number;
    interviewSessionId?: string;
    recordingConsent?: boolean;
    language?: 'en' | 'ta' | 'hi';
  }): Promise<AvatarSessionResponse> {
    return apiClient.post<AvatarSessionResponse>('/interview/avatar/session', options || {});
  },

  /**
   * Complete WebRTC SDP exchange to start streaming avatar video
   */
  async startSession(sessionId: string, sdp: any): Promise<{ sdp: any }> {
    return apiClient.post<{ sdp: any }>('/interview/avatar/start', { sessionId, sdp });
  },

  /**
   * Instruct active photorealistic avatar to speak text with lip sync
   */
  async speak(sessionId: string, text: string): Promise<void> {
    await apiClient.post<void>('/interview/avatar/speak', { sessionId, text });
  },

  /**
   * Send conversational response or verbatim echo prompt to active avatar session
   */
  async respond(sessionId: string, text: string, mode: 'respond' | 'echo' = 'respond'): Promise<void> {
    await apiClient.post<void>('/interview/avatar/respond', { sessionId, text, mode });
  },

  /**
   * Keep an active real-time avatar session alive
   */
  async keepAlive(sessionId: string): Promise<void> {
    await apiClient.post<void>('/interview/avatar/keep-alive', { sessionId }).catch(() => {});
  },

  /**
   * Interrupt active avatar speech when candidate speaks
   */
  async interrupt(sessionId: string): Promise<void> {
    await apiClient.post<void>('/interview/avatar/interrupt', { sessionId }).catch(() => {});
  },

  /**
   * Stop active streaming session
   */
  async stopSession(sessionId: string): Promise<void> {
    await apiClient.post<void>('/interview/avatar/stop', { sessionId }).catch(() => {});
  },

  /**
   * Send candidate spoken answer to Conversational AI backend
   */
  async processCandidateAnswer(input: ConversationalChatInput): Promise<ConversationalChatResponse> {
    return apiClient.post<ConversationalChatResponse>('/interview/avatar/chat', input);
  },
};
