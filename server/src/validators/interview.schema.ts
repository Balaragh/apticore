import { z } from 'zod';

export const scheduleInterviewSchema = z
  .object({
    title: z.string().min(3).max(150).optional().default('Mock Technical Interview'),
    role: z.string().min(2).max(100).optional(),
    targetRole: z.string().min(2).max(100).optional(),
    type: z.enum(['technical', 'behavioral', 'system-design', 'mixed', 'hr']).default('technical'),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    scheduledFor: z.string().datetime().or(z.string().min(10)).optional(),
    durationMinutes: z.number().int().min(5).max(180).default(45),
    questionCount: z.number().int().min(1).max(15).default(5),
    technologies: z.array(z.string()).default([]),
    interviewerName: z.string().min(2).optional(),
    interviewerEmail: z.string().email().optional(),
    candidateName: z.string().min(2).optional(),
    candidateEmail: z.string().email().optional(),
    meetingNotes: z.string().max(1000).optional(),
    resumeId: z.string().optional(),
  })
  .strict()
  .transform((data) => {
    const effectiveRole = data.role || data.targetRole || 'Software Engineer';
    return {
      ...data,
      role: effectiveRole,
      targetRole: effectiveRole,
    };
  });

export const updateInterviewStatusSchema = z
  .object({
    status: z.enum(['scheduled', 'waiting', 'in_progress', 'completed', 'cancelled', 'expired']),
  })
  .strict();

export const createGuestTokenSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    role: z.enum(['candidate', 'interviewer']).optional(),
  })
  .strict();

export const submitResponseSchema = z
  .object({
    questionId: z.string().min(1),
    answer: z.string().optional().default(''),
    timeSpent: z.number().int().nonnegative().default(0),
    starBreakdown: z
      .object({
        situation: z.string().optional().default(''),
        task: z.string().optional().default(''),
        action: z.string().optional().default(''),
        result: z.string().optional().default(''),
        reflection: z.string().optional(),
      })
      .strict()
      .optional(),
    interviewerNotes: z.string().max(2000).optional(),
  })
  .strict();

export const submitFeedbackSchema = z
  .object({
    technicalKnowledge: z.number().min(1).max(5),
    problemSolving: z.number().min(1).max(5),
    communication: z.number().min(1).max(5),
    overallRating: z.number().min(1).max(5),
    recommendation: z.enum(['strong-hire', 'hire', 'weak-hire', 'no-hire']),
    strengths: z.array(z.string()).default([]),
    improvementAreas: z.array(z.string()).default([]),
    writtenFeedback: z.string().min(5, 'Feedback must be at least 5 characters'),
    confidentialNotes: z.string().optional().default(''),
  })
  .strict();
