import { apiClient } from '@/lib/api-client';

export type AptitudeDomain =
  | 'Quantitative Aptitude'
  | 'Logical Reasoning'
  | 'Verbal Ability'
  | 'Data Interpretation'
  | 'Programming Fundamentals'
  | 'Technical MCQs';

export type AptitudeDifficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'All';

export interface DomainSummaryItem {
  domain: AptitudeDomain;
  currentStreak: number;
  storedStreak: number;
  longestStreak: number;
  lastPracticeDate: string | null;
  dailyGoal: number;
  todayQuestionsCompleted: number;
  isCompletedToday: boolean;
  isStreakAtRisk: boolean;
  totalAvailable: number;
  totalAnswered: number;
  remainingQuestions: number;
  accuracy: number;
  practiceDates: string[];
}

export interface AptitudeDashboardResponse {
  today: string;
  timezone: string;
  overall: {
    totalAnswered: number;
    totalAvailable: number;
    todayQuestionsCompleted: number;
    overallDailyGoal: number;
    maxActiveStreak: number;
    maxLongestStreak: number;
    practiceDates: string[];
  };
  domains: DomainSummaryItem[];
}

export interface PracticeQuestionItem {
  id: string;
  canonicalId: string;
  domain: AptitudeDomain;
  topic: string;
  difficulty: string;
  question: string;
  options: string[];
  userAnswer?: number | null;
  isCorrect?: boolean | null;
  correctIndex?: number;
  explanation?: string;
}

export interface FetchQuestionsResponse {
  domain: AptitudeDomain;
  difficulty: string;
  questions: PracticeQuestionItem[];
  totalRemainingInDomain: number;
  exhausted: boolean;
  message?: string;
}

export interface SubmitAnswerPayload {
  questionId: string;
  selectedOption: number;
  timeSpentSeconds?: number;
}

export interface QuestionEvaluationResult {
  questionId: string;
  canonicalId: string;
  question: string;
  options: string[];
  selectedOption: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  topic: string;
  difficulty: string;
}

export interface SubmitPracticeResponse {
  domain: AptitudeDomain;
  totalAnswered: number;
  correctCount: number;
  percentage: number;
  dailyGoalAchieved: boolean;
  streak: {
    currentStreak: number;
    longestStreak: number;
    todayQuestionsCompleted: number;
    dailyGoal: number;
    lastPracticeDate: string | null;
    isStreakExtendedToday: boolean;
  };
  results: QuestionEvaluationResult[];
}

export interface StartSessionPayload {
  domain: AptitudeDomain;
  difficulty?: AptitudeDifficulty;
  questionCount?: number;
  isReviewMode?: boolean;
  timezone?: string;
}

export interface StartSessionResponse {
  session: {
    id: string;
    domain: AptitudeDomain;
    difficulty: string;
    questionCount: number;
    status: 'in_progress' | 'completed' | 'abandoned';
    currentQuestionIndex: number;
    score: number;
    accuracy: number;
    isReviewMode: boolean;
    startedAt: string;
    practiceDate: string;
  } | null;
  questions: PracticeQuestionItem[];
  totalRemainingInDomain: number;
  exhausted: boolean;
  isReviewMode: boolean;
  message?: string;
}

export interface AnswerFeedbackResponse {
  sessionId: string;
  questionId: string;
  canonicalId: string;
  selectedOption: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  currentScore: number;
  accuracy: number;
  currentQuestionIndex: number;
  totalQuestions: number;
  isCompleted: boolean;
  streak: {
    currentStreak: number;
    longestStreak: number;
    isStreakExtendedToday: boolean;
  };
}

export interface SessionFinishResponse {
  session: any;
  summary: {
    totalQuestions: number;
    attemptedCount: number;
    correctCount: number;
    incorrectCount: number;
    accuracy: number;
    score: number;
    totalTimeSeconds: number;
    domain: string;
    difficulty: string;
    topicBreakdown: Array<{
      topic: string;
      total: number;
      correct: number;
      accuracy: number;
    }>;
    recommendations: string[];
  };
  review: QuestionEvaluationResult[];
}

export interface PracticeHistoryResponse {
  recentSessions: Array<{
    id: string;
    domain: string;
    difficulty: string;
    questionCount: number;
    score: number;
    accuracy: number;
    status: string;
    startedAt: string;
    completedAt?: string;
    practiceDate: string;
  }>;
  domainStreaks: Array<{
    domain: string;
    currentStreak: number;
    longestStreak: number;
    totalQuestionsCompleted: number;
    totalCorrectAnswers: number;
    practiceDates: string[];
  }>;
}

export const aptitudeApi = {
  /**
   * Fetch complete dashboard with domain streaks, overall progress, and calendar history
   */
  async getDashboard(timezone?: string): Promise<AptitudeDashboardResponse> {
    const tz = timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    return apiClient.get<AptitudeDashboardResponse>(`/aptitude/dashboard?timezone=${encodeURIComponent(tz)}`);
  },

  /**
   * Fetch domain summary cards
   */
  async getDomains(timezone?: string): Promise<{ today: string; timezone: string; domains: DomainSummaryItem[] }> {
    const tz = timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    return apiClient.get(`/aptitude/domains?timezone=${encodeURIComponent(tz)}`);
  },

  /**
   * Start an interactive practice session (guaranteed unseen questions, server-side grading)
   */
  async startSession(payload: StartSessionPayload): Promise<StartSessionResponse> {
    const tz = payload.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    return apiClient.post<StartSessionResponse>('/aptitude/sessions', {
      ...payload,
      timezone: tz,
    });
  },

  /**
   * Get an existing session's current state and questions
   */
  async getSession(sessionId: string): Promise<{ session: any; questions: PracticeQuestionItem[] }> {
    return apiClient.get(`/aptitude/sessions/${sessionId}`);
  },

  /**
   * Submit an answer to a single question in an active session
   */
  async submitAnswer(sessionId: string, payload: SubmitAnswerPayload): Promise<AnswerFeedbackResponse> {
    return apiClient.post<AnswerFeedbackResponse>(`/aptitude/sessions/${sessionId}/answer`, payload);
  },

  /**
   * Finish practice session and obtain comprehensive score, topic breakdown & explanation review
   */
  async finishSession(sessionId: string): Promise<SessionFinishResponse> {
    return apiClient.post<SessionFinishResponse>(`/aptitude/sessions/${sessionId}/finish`, {});
  },

  /**
   * Fetch user's practice history and streaks
   */
  async getHistory(domain?: AptitudeDomain): Promise<PracticeHistoryResponse> {
    const query = domain ? `?domain=${encodeURIComponent(domain)}` : '';
    return apiClient.get<PracticeHistoryResponse>(`/aptitude/history${query}`);
  },

  /**
   * Fetch un-answered questions strictly excluding any answered questions for this user & domain (legacy)
   */
  async getQuestions(params: {
    domain: AptitudeDomain;
    difficulty?: string;
    count?: number;
  }): Promise<FetchQuestionsResponse> {
    const query = new URLSearchParams({
      domain: params.domain,
      difficulty: params.difficulty || 'All',
      count: String(params.count || 5),
    });
    return apiClient.get<FetchQuestionsResponse>(`/aptitude/questions?${query.toString()}`);
  },

  /**
   * Submit practice session answers in batch (legacy)
   */
  async submitPractice(payload: {
    domain: AptitudeDomain;
    answers: SubmitAnswerPayload[];
    timezone?: string;
  }): Promise<SubmitPracticeResponse> {
    const tz = payload.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    return apiClient.post<SubmitPracticeResponse>('/aptitude/submit', {
      ...payload,
      timezone: tz,
    });
  },

  /**
   * Reset user's answered history for a specific domain
   */
  async resetDomain(domain: AptitudeDomain): Promise<{ deletedAttempts: number; domain: string }> {
    return apiClient.post('/aptitude/reset-domain', { domain });
  },
};
