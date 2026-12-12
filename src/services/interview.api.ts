import { apiClient } from '@/lib/api-client';
import type { InterviewType, Difficulty } from '@/types';

export interface CreateInterviewInput {
  title?: string;
  role: string;
  targetRole?: string;
  type: InterviewType;
  difficulty: Difficulty;
  durationMinutes?: number;
  questionCount?: number;
  technologies?: string[];
  resumeId?: string;
  candidateName?: string;
  candidateEmail?: string;
  interviewerName?: string;
  interviewerEmail?: string;
  roomCode?: string;
  meetingNotes?: string;
  scheduledFor?: string;
}

export interface SaveResponseInput {
  questionId: string;
  answer: string;
  timeSpent?: number;
  starBreakdown?: {
    situation?: string;
    task?: string;
    action?: string;
    result?: string;
    reflection?: string;
  };
}

export interface BackendSessionQuestion {
  id: string;
  _id?: string;
  text: string;
  questionText?: string;
  type: InterviewType;
  category?: InterviewType;
  difficulty: Difficulty;
  topic?: string;
  role?: string;
  hints?: string[];
  expectedPoints?: string[];
  sampleStarGuide?: {
    situation: string;
    task: string;
    action: string;
    result: string;
  };
}

export interface BackendInterviewSession {
  id: string;
  title: string;
  jobRole?: string;
  role: string;
  targetRole?: string;
  interviewType?: InterviewType;
  type: InterviewType;
  difficulty: Difficulty;
  scheduledFor?: string;
  scheduledAt?: string;
  durationMinutes: number;
  status: 'scheduled' | 'waiting' | 'in_progress' | 'completed' | 'cancelled' | 'expired';
  roomCode: string;
  questionIds: BackendSessionQuestion[];
  candidateId?: string;
  candidateName: string;
  candidateEmail: string;
  interviewerId?: string;
  interviewerName: string;
  interviewerEmail?: string;
  createdAt: string;
  meetingNotes?: string;
}

export interface BackendInterviewResponse {
  id: string;
  interviewSessionId: string;
  questionId: string;
  answer: string;
  answerText?: string;
  candidateAnswer?: string;
  timeSpent: number;
  timeSpentSeconds?: number;
  starBreakdown?: {
    situation?: string;
    task?: string;
    action?: string;
    result?: string;
    reflection?: string;
  };
  submittedAt: string;
}

export interface BackendInterviewFeedback {
  id: string;
  sessionId: string;
  interviewSessionId?: string;
  role: string;
  interviewType: InterviewType;
  technicalScore: number;
  problemSolvingScore: number;
  communicationScore: number;
  overallRating: number;
  recommendation: 'strong-hire' | 'hire' | 'weak-hire' | 'no-hire';
  strengths: string[];
  improvements: string[];
  publicFeedback: string;
  writtenFeedback?: string;
  candidateName: string;
  interviewerName: string;
  submittedAt: string;
  confidentialNotes?: string;
}

export interface PersistedUserProgress {
  targetRole: string;
  preferredInterviewType: InterviewType;
  practiceGoal: {
    targetQuestions: number;
    targetMinutes: number;
    streakDays?: number;
  };
  completedCourseLessons: string[];
  bookmarkedCourseIds: string[];
  resumeChecklistDoneIds: string[];
  learningRoadmap: Array<{
    id: string;
    title: string;
    description: string;
    status: 'completed' | 'in-progress' | 'available' | 'locked';
    category: string;
    estimatedHours: number;
  }>;
  streakDays?: number;
}

export interface DashboardAnalyticsResponse {
  range?: '7d' | '30d' | '6m';
  stats: {
    totalInterviews: number;
    completedSessions: number;
    evaluatedSessions?: number;
    avgScore: number;
    practiceStreak: number;
    questionsAnswered: number;
    todayQuestionsCompleted?: number;
    totalPracticeMinutes?: number;
    improvementRate: number;
    hasEnoughForTrend?: boolean;
  };
  topicScores: Array<{ topic: string; score: number; sessions: number }>;
  recentSessions: Array<{
    id: string;
    role: string;
    type: string;
    score: number | null;
    date: string;
    questionCount: number;
    status: string;
  }>;
  rangedSessions?: Array<{
    id: string;
    role: string;
    type: string;
    score: number | null;
    date: string;
    questionCount: number;
    status: string;
  }>;
  sessionScores?: Record<string, number>;
  goal?: {
    targetQuestions: number;
    targetMinutes: number;
    streakDays?: number;
  };
  latestResume?: {
    id: string;
    originalFilename: string;
    targetRole: string;
    atsScore: number;
    parsingStatus: string;
    extractedSkillsCount: number;
    missingKeywords: string[];
    createdAt: string;
  } | null;
  progress?: Omit<PersistedUserProgress, 'practiceGoal'>;
}

export const interviewApi = {
  /**
   * Initializes or schedules a real interview session backed by MongoDB.
   */
  async createSession(data: CreateInterviewInput): Promise<BackendInterviewSession> {
    return apiClient.post<BackendInterviewSession>('/interviews', data);
  },

  /**
   * Retrieves an interview session by ID.
   */
  async getSession(id: string): Promise<BackendInterviewSession> {
    return apiClient.get<BackendInterviewSession>(`/interviews/${id}`);
  },

  /**
   * Lists the authenticated user's real saved interviews.
   */
  async listSessions(): Promise<BackendInterviewSession[]> {
    const res = await apiClient.get<BackendInterviewSession[]>('/interviews');
    return res || [];
  },

  /**
   * Saves candidate response for a specific question in this session.
   */
  async saveResponse(
    sessionId: string,
    dataOrQuestionId: SaveResponseInput | string,
    answerText?: string,
    timeSpent?: number
  ): Promise<BackendInterviewResponse> {
    let payload: SaveResponseInput;
    if (typeof dataOrQuestionId === 'string') {
      payload = {
        questionId: dataOrQuestionId,
        answer: answerText || '',
        timeSpent: timeSpent || 60,
      };
    } else {
      payload = dataOrQuestionId;
    }
    return apiClient.post<BackendInterviewResponse>(`/interviews/${sessionId}/responses`, payload);
  },

  /**
   * Retrieves all candidate responses for an interview session.
   */
  async getSessionResponses(sessionId: string): Promise<BackendInterviewResponse[]> {
    const res = await apiClient.get<BackendInterviewResponse[]>(`/interviews/${sessionId}/responses`);
    return res || [];
  },

  /**
   * Concludes the interview session, triggering real rubric/AI evaluation and persistence.
   */
  async finishSession(
    sessionId: string
  ): Promise<{ session: BackendInterviewSession; feedback: BackendInterviewFeedback }> {
    return apiClient.post<{ session: BackendInterviewSession; feedback: BackendInterviewFeedback }>(
      `/interviews/${sessionId}/finish`,
      {}
    );
  },

  /**
   * Retrieves persisted feedback for a session.
   */
  async getFeedback(sessionId: string): Promise<BackendInterviewFeedback> {
    return apiClient.get<BackendInterviewFeedback>(`/interviews/${sessionId}/feedback`);
  },

  /**
   * Retrieves an interview session by unique roomCode.
   */
  async getInterviewByRoom(roomCode: string): Promise<BackendInterviewSession> {
    return apiClient.get<BackendInterviewSession>(`/interviews/room/${encodeURIComponent(roomCode)}`);
  },

  /**
   * Updates the meeting status of an interview session.
   */
  async updateStatus(id: string, status: string): Promise<BackendInterviewSession> {
    return apiClient.patch<BackendInterviewSession>(`/interviews/${id}/status`, { status });
  },

  /**
   * Submits structured evaluator rubric feedback for an interview session.
   */
  async submitFeedback(
    sessionId: string,
    data: {
      technicalKnowledge: number;
      problemSolving: number;
      communication: number;
      overallRating: number;
      recommendation: 'strong-hire' | 'hire' | 'weak-hire' | 'no-hire';
      strengths?: string[];
      improvementAreas?: string[];
      writtenFeedback: string;
      confidentialNotes?: string;
    }
  ): Promise<BackendInterviewFeedback> {
    return apiClient.post<BackendInterviewFeedback>(`/interviews/${sessionId}/feedback`, data);
  },

  /**
   * Deletes an interview session with ownership verification.
   */
  async deleteSession(sessionId: string): Promise<void> {
    return apiClient.delete(`/interviews/${sessionId}`);
  },

  /**
   * Fetches real database-derived analytics for the candidate dashboard.
   */
  async getDashboardAnalytics(): Promise<DashboardAnalyticsResponse> {
    return apiClient.get<DashboardAnalyticsResponse>('/analytics/dashboard');
  },

  /**
   * Generates a short-lived, room-scoped guest token for invited participants.
   */
  async createGuestToken(
    sessionId: string,
    data: { name?: string; role?: 'candidate' | 'interviewer' } = {}
  ): Promise<{ guestToken: string; roomCode: string; expiresAt: string }> {
    return apiClient.post<{ guestToken: string; roomCode: string; expiresAt: string }>(
      `/interviews/${sessionId}/guest-token`,
      data
    );
  },

  /**
   * Retrieves configured ICE (STUN/TURN) servers from backend
   */
  async getIceServers(): Promise<{ iceServers: RTCIceServer[] }> {
    return apiClient.get<{ iceServers: RTCIceServer[] }>('/interviews/ice-servers').catch(() => ({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    }));
  },
};

export interface AppNotification {
  id: string;
  recipientId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'alert';
  readAt?: string | null;
  createdAt: string;
  actionUrl?: string;
}

export const analyticsApi = {
  async getDashboard(range: '7d' | '30d' | '6m' = '30d'): Promise<DashboardAnalyticsResponse> {
    return apiClient.get<DashboardAnalyticsResponse>(`/analytics/dashboard?range=${range}`);
  },

  async getProgress(): Promise<PersistedUserProgress> {
    return apiClient.get<PersistedUserProgress>('/analytics/progress');
  },

  async updateProgress(updates: Partial<PersistedUserProgress>): Promise<PersistedUserProgress> {
    return apiClient.patch<PersistedUserProgress>('/analytics/progress', updates);
  },

  async getNotifications(): Promise<AppNotification[]> {
    const res = await apiClient.get<AppNotification[]>('/analytics/notifications');
    return res || [];
  },

  async markNotificationRead(id: string): Promise<void> {
    return apiClient.patch<void>(`/analytics/notifications/${id}/read`);
  },
};
