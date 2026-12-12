import { apiClient } from '@/lib/api-client';
import type { BankQuestion, InterviewType, Difficulty } from '@/types';

export interface QuestionFilters {
  role?: string;
  type?: string;
  category?: string;
  difficulty?: string;
  topic?: string;
  search?: string;
  saved?: boolean;
}

export interface CreateQuestionInput {
  text: string;
  type: InterviewType;
  difficulty: Difficulty;
  topic: string;
  role?: string;
  tags?: string[];
}

export interface EvaluateAnswerInput {
  answer: string;
  questionText?: string;
  targetRole?: string;
  language?: 'en' | 'ta' | 'hi';
}

export interface EvaluateAnswerResult {
  score: number;
  evaluationType: 'ai' | 'rule-based';
  evaluationSource?: 'ai' | 'rule-based';
  isAiEvaluated?: boolean;
  isSatisfactory: boolean;
  keyStrengths?: string[];
  improvements?: string[];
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
  interviewerSpokenReply: string;
  feedback: string;
}

export const questionsApi = {
  /**
   * Retrieves questions from the Question Bank with real backend filtering and search.
   */
  async listQuestions(filters?: QuestionFilters): Promise<BankQuestion[]> {
    const params = new URLSearchParams();
    if (filters?.role && filters.role !== 'All Roles') params.append('role', filters.role);
    if (filters?.type && filters.type !== 'all') params.append('type', filters.type);
    if (filters?.category && filters.category !== 'all') params.append('category', filters.category);
    if (filters?.difficulty && filters.difficulty !== 'all') params.append('difficulty', filters.difficulty);
    if (filters?.topic && filters.topic !== 'all') params.append('topic', filters.topic);
    if (filters?.search && filters.search.trim()) params.append('search', filters.search.trim());
    if (filters?.saved) params.append('saved', 'true');

    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await apiClient.get<BankQuestion[]>(`/questions${query}`);
    return res || [];
  },

  /**
   * Retrieves single question details.
   */
  async getQuestion(id: string): Promise<BankQuestion> {
    return apiClient.get<BankQuestion>(`/questions/${id}`);
  },

  /**
   * Saves a custom question into the backend Question Bank for the authenticated user.
   */
  async createQuestion(data: CreateQuestionInput): Promise<BankQuestion> {
    return apiClient.post<BankQuestion>('/questions', data);
  },

  /**
   * Toggles bookmark state for the question in MongoDB.
   */
  async toggleBookmark(id: string): Promise<{ bookmarked: boolean; isSaved: boolean; bookmarkedIds: string[] }> {
    return apiClient.post<{ bookmarked: boolean; isSaved: boolean; bookmarkedIds: string[] }>(`/questions/${id}/bookmark`, {});
  },

  /**
   * Persists personal study note for this question in MongoDB.
   */
  async saveNote(id: string, note: string): Promise<{ questionId: string; note: string; notes?: string }> {
    return apiClient.post<{ questionId: string; note: string; notes?: string }>(`/questions/${id}/note`, { note });
  },

  /**
   * Submits candidate answer to real backend evaluation service.
   * Never fabricates scores or timers.
   */
  async evaluateAnswer(id: string, data: EvaluateAnswerInput | string): Promise<EvaluateAnswerResult> {
    const payload = typeof data === 'string' ? { answer: data } : data;
    return apiClient.post<EvaluateAnswerResult>(`/questions/${id}/evaluate`, payload);
  },
};
