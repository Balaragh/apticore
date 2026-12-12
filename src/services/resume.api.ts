import { apiClient } from '@/lib/api-client';
import { getApiUrl } from '@/lib/config';

export interface ParsedSkill {
  name: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  source?: 'resume' | 'inferred';
}

export interface ParsedProject {
  title: string;
  description: string;
  technologies: string[];
}

export interface ParsedExperience {
  role: string;
  company: string;
  duration?: string;
  highlights?: string[];
}

export interface EducationItem {
  degree: string;
  institution: string;
  year?: string;
}

export interface ResumeAnalysis {
  id: string;
  userId: string;
  originalFilename: string;
  detectedMimeType: string;
  fileSize: number;
  storageKey: string;
  targetRole: string;
  overallScore: number;
  scoreBreakdown?: {
    roleAlignment: number;
    skillBreadth: number;
    projectDepth: number;
    experience: number;
    explanation: string;
  };
  parsingStatus: 'processing' | 'completed' | 'failed';
  parsingError?: string;
  parsedSkills: ParsedSkill[];
  parsedProjects: ParsedProject[];
  parsedExperience: ParsedExperience[];
  education: EducationItem[];
  certifications: string[];
  createdAt: string;
  updatedAt: string;
}

export interface UpdateResumeProfileInput {
  targetRole?: string;
  parsedSkills?: ParsedSkill[];
  parsedProjects?: ParsedProject[];
  parsedExperience?: ParsedExperience[];
}

export interface GenerateQuestionsInput {
  targetRole?: string;
  interviewType?: 'technical' | 'behavioral' | 'system-design' | 'mixed' | 'hr';
  difficulty?: 'easy' | 'medium' | 'hard';
  questionCount?: number;
  language?: 'en' | 'ta' | 'hi';
}

export interface ResumeQuestion {
  id: string;
  userId: string;
  resumeId?: string;
  questionText: string;
  category: 'technical' | 'behavioral' | 'system-design' | 'mixed' | 'hr';
  difficulty: 'easy' | 'medium' | 'hard';
  sourceContext?: string;
  expectedSkills: string[];
  hints: string[];
  expectedPoints: string[];
  sampleStarGuide?: {
    situation: string;
    task: string;
    action: string;
    result: string;
  };
  generatedBy: 'ai' | 'resume-rule' | 'curated';
  createdAt: string;
}

export const resumeApi = {
  /**
   * Uploads a resume document (PDF or DOCX, max 5MB) with optional target role.
   * Sends multipart FormData with field name 'resume'.
   */
  async uploadResume(file: File, targetRole?: string): Promise<ResumeAnalysis> {
    const formData = new FormData();
    formData.append('resume', file);
    if (targetRole && targetRole.trim()) {
      formData.append('targetRole', targetRole.trim());
    }

    return apiClient.upload<ResumeAnalysis>('/resumes', formData);
  },

  /**
   * Fetches all resumes for the authenticated user.
   */
  async listResumes(): Promise<ResumeAnalysis[]> {
    return apiClient.get<ResumeAnalysis[]>('/resumes');
  },

  /**
   * Fetches an individual resume analysis by ID.
   */
  async getResume(id: string): Promise<ResumeAnalysis> {
    return apiClient.get<ResumeAnalysis>(`/resumes/${id}`);
  },

  /**
   * Triggers re-analysis of an existing uploaded resume.
   */
  async reanalyzeResume(id: string, targetRole?: string): Promise<ResumeAnalysis> {
    return apiClient.post<ResumeAnalysis>(`/resumes/${id}/analyze`, {
      targetRole,
    });
  },

  /**
   * Updates target role or parsed profile details of a resume.
   */
  async updateResumeProfile(id: string, data: UpdateResumeProfileInput): Promise<ResumeAnalysis> {
    return apiClient.patch<ResumeAnalysis>(`/resumes/${id}/profile`, data);
  },

  /**
   * Deletes a resume document and its database record.
   */
  async deleteResume(id: string): Promise<void> {
    return apiClient.delete<void>(`/resumes/${id}`);
  },

  /**
   * Generates resume-grounded interview questions based on parsed skills & projects.
   */
  async generateQuestions(id: string, options?: GenerateQuestionsInput): Promise<ResumeQuestion[]> {
    return apiClient.post<ResumeQuestion[]>(`/resumes/${id}/questions/generate`, options || {});
  },

  /**
   * Retrieves previously generated interview questions for a resume.
   */
  async getQuestions(id: string): Promise<ResumeQuestion[]> {
    return apiClient.get<ResumeQuestion[]>(`/resumes/${id}/questions`);
  },

  /**
   * Returns authenticated API URL for viewing/downloading the persistent resume file.
   */
  getResumeFileUrl(id: string, download = false): string {
    return getApiUrl(`/resumes/${id}/file${download ? '?download=true' : ''}`);
  },
};
