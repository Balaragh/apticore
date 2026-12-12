import { z } from 'zod';

export const createAvatarSessionSchema = z
  .object({
    avatarId: z.string().max(150).optional(),
    voiceId: z.string().max(150).optional(),
    quality: z.enum(['low', 'medium', 'high']).optional(),
    provider: z.enum(['heygen', 'liveavatar', 'tavus', 'did', 'mock']).optional(),
    role: z.string().max(100).optional(),
    difficulty: z.string().max(50).optional(),
    interviewerName: z.string().max(100).optional(),
    interviewerRole: z.string().max(120).optional(),
    interviewerStyle: z.string().max(120).optional(),
    durationMinutes: z.number().int().min(5).max(90).optional(),
    interviewSessionId: z.string().max(100).optional(),
    recordingConsent: z.boolean().optional(),
    language: z.enum(['en', 'ta', 'hi']).optional(),
    initialQuestion: z.string().max(2000).optional(),
  })
  .strict();

export const startAvatarStreamSchema = z
  .object({
    sessionId: z.string().min(1, 'Session ID is required').max(200),
    sdp: z.union([z.string().min(1), z.record(z.unknown())]),
  })
  .strict();

export const speakAvatarSchema = z
  .object({
    sessionId: z.string().min(1, 'Session ID is required').max(200),
    text: z.string().min(1, 'Speech text is required').max(5000),
  })
  .strict();

export const respondAvatarSchema = z
  .object({
    sessionId: z.string().min(1, 'Session ID is required').max(200),
    text: z.string().min(1, 'Message text is required').max(5000),
    mode: z.enum(['respond', 'echo']).optional().default('respond'),
  })
  .strict();

export const avatarSessionControlSchema = z
  .object({
    sessionId: z.string().min(1, 'Session ID is required').max(200),
  })
  .strict();

export const avatarProcessAnswerSchema = z
  .object({
    candidateAnswer: z.string().max(10000).optional(),
    answerText: z.string().max(10000).optional(),
    answer: z.string().max(10000).optional(),
    currentQuestion: z.string().max(2000).optional(),
    question: z.string().max(2000).optional(),
    category: z.string().max(50).optional(),
    difficulty: z.string().max(50).optional(),
    targetRole: z.string().max(100).optional(),
    experienceLevel: z.string().max(50).optional(),
    interviewSessionId: z.string().max(100).optional(),
    questionId: z.string().max(100).optional(),
    avatarSessionId: z.string().max(200).optional(),
    interviewerName: z.string().max(100).optional(),
    interviewerRole: z.string().max(120).optional(),
    interviewerStyle: z.string().max(120).optional(),
    conversationHistory: z
      .array(
        z
          .object({
            role: z.string().max(30),
            text: z.string().max(5000),
          })
          .strict()
      )
      .max(50)
      .optional(),
    language: z.enum(['en', 'ta', 'hi']).optional().default('en'),
  })
  .strict();
