import { z } from 'zod';

export const createQuestionSchema = z
  .object({
    text: z.string().min(5, 'Question text must be at least 5 characters').max(1000),
    type: z.enum(['technical', 'behavioral', 'system-design', 'mixed', 'hr']).optional(),
    category: z.enum(['technical', 'behavioral', 'system-design', 'mixed', 'hr']).optional(),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    topic: z.string().min(1, 'Topic is required').max(100),
    role: z.string().max(100).optional(),
    tags: z.array(z.string()).default([]),
  })
  .strict();

export const listQuestionsQuerySchema = z
  .object({
    category: z.string().max(50).optional(),
    type: z.string().max(50).optional(),
    difficulty: z.string().max(50).optional(),
    role: z.string().max(100).optional(),
    topic: z.string().max(100).optional(),
    search: z.string().max(100).optional(),
    saved: z.string().max(10).optional(),
    page: z.coerce.number().int().min(1).max(1000).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const evaluateAnswerSchema = z
  .object({
    answer: z.string().min(5, 'Answer must be at least 5 characters').max(10000),
    questionText: z.string().max(2000).optional(),
    targetRole: z.string().max(100).optional(),
    language: z.enum(['en', 'ta', 'hi']).default('en'),
  })
  .strict();

export const saveNoteSchema = z
  .object({
    note: z.string().max(5000).optional(),
    notes: z.string().max(5000).optional(),
  })
  .strict();
