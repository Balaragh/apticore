import { z } from 'zod';

export const aptitudeDomainEnum = z.enum([
  'Quantitative Aptitude',
  'Logical Reasoning',
  'Verbal Ability',
  'Data Interpretation',
  'Programming Fundamentals',
  'Technical MCQs',
]);

export const aptitudeDifficultyEnum = z.enum([
  'Beginner',
  'Intermediate',
  'Advanced',
  'All',
]);

export const startAptitudeSessionSchema = z
  .object({
    domain: aptitudeDomainEnum,
    difficulty: aptitudeDifficultyEnum.default('All'),
    questionCount: z.number().int().min(1).max(30).default(5),
    isReviewMode: z.boolean().optional().default(false),
    timezone: z.string().max(100).optional().default('Asia/Kolkata'),
  })
  .strict();

export const submitSessionAnswerSchema = z
  .object({
    questionId: z.string().min(1, 'Question ID is required'),
    selectedOption: z.number().int().min(0).max(10, 'Selected option must be a valid index'),
    timeSpentSeconds: z.number().int().nonnegative().max(7200).optional().default(0),
  })
  .strict();

export const submitBatchAnswersSchema = z
  .object({
    domain: aptitudeDomainEnum,
    responses: z
      .array(
        z
          .object({
            questionId: z.string().min(1),
            canonicalId: z.string().min(1),
            selectedOption: z.number().int().min(0).max(10),
            timeSpentSeconds: z.number().int().nonnegative().max(7200).optional().default(0),
          })
          .strict()
      )
      .min(1, 'At least one response is required'),
    timezone: z.string().max(100).optional().default('Asia/Kolkata'),
  })
  .strict();

export const submitPracticeLegacySchema = z
  .object({
    domain: aptitudeDomainEnum,
    answers: z
      .array(
        z
          .object({
            questionId: z.string().min(1),
            canonicalId: z.string().optional(),
            selectedOption: z.number().int().min(0).max(10),
            timeSpentSeconds: z.number().int().nonnegative().max(7200).optional().default(0),
          })
          .strict()
      )
      .min(1, 'Answers array must contain at least one question response'),
    timezone: z.string().max(100).optional().default('Asia/Kolkata'),
  })
  .strict();

export const aptitudeQuestionsQuerySchema = z
  .object({
    domain: aptitudeDomainEnum,
    difficulty: aptitudeDifficultyEnum.optional().default('All'),
    count: z.coerce.number().int().min(1).max(30).optional().default(5),
  })
  .strict();

export const aptitudeHistoryQuerySchema = z
  .object({
    domain: aptitudeDomainEnum.optional(),
  })
  .strict();

export const aptitudeTimezoneQuerySchema = z
  .object({
    timezone: z.string().max(100).optional(),
  })
  .strict();

export const resetDomainHistorySchema = z
  .object({
    domain: aptitudeDomainEnum,
  })
  .strict();
