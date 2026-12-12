import { z } from 'zod';

export const roadmapNodeSchema = z
  .object({
    id: z.string().min(1).max(80),
    title: z.string().min(1).max(200),
    description: z.string().max(1000).default(''),
    status: z.enum(['completed', 'in-progress', 'available', 'locked']),
    category: z.string().min(1).max(80),
    estimatedHours: z.number().min(0).max(500),
  })
  .strict();

export const updateProgressSchema = z
  .object({
    targetRole: z.string().max(120).optional(),
    preferredInterviewType: z
      .enum(['technical', 'behavioral', 'system-design', 'mixed', 'hr'])
      .optional(),
    practiceGoal: z
      .object({
        targetQuestions: z.number().int().min(1).max(50),
        targetMinutes: z.number().int().min(5).max(600),
      })
      .strict()
      .optional(),
    completedCourseLessons: z.array(z.string().min(1).max(100)).max(500).optional(),
    bookmarkedCourseIds: z.array(z.string().min(1).max(100)).max(200).optional(),
    resumeChecklistDoneIds: z.array(z.string().min(1).max(100)).max(100).optional(),
    learningRoadmap: z.array(roadmapNodeSchema).max(100).optional(),
  })
  .strict();
