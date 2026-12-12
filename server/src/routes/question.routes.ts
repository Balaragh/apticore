import { Router } from 'express';
import { QuestionController } from '../controllers/question.controller';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware';
import { aiLimiter } from '../middleware/rate-limit.middleware';
import { validateBody, validateQuery } from '../middleware/validate.middleware';
import { generateQuestionsSchema } from '../validators/resume.schema';
import {
  createQuestionSchema,
  evaluateAnswerSchema,
  saveNoteSchema,
  listQuestionsQuerySchema,
} from '../validators/question.schema';

const router = Router();

// Question Bank Discovery & Practice (publicly browseable or enriched with user progress)
router.get('/questions', optionalAuthenticate, validateQuery(listQuestionsQuerySchema), QuestionController.getQuestions);
router.get('/questions/:id', optionalAuthenticate, QuestionController.getQuestionById);

// Question Bank Operations (requires authentication)
router.post('/questions', authenticate, validateBody(createQuestionSchema), QuestionController.createCustomQuestion);
router.post('/questions/:id/bookmark', authenticate, QuestionController.toggleBookmark);
router.post('/questions/:id/note', authenticate, validateBody(saveNoteSchema), QuestionController.saveQuestionNote);
router.post(
  '/questions/:id/evaluate',
  authenticate,
  aiLimiter,
  validateBody(evaluateAnswerSchema),
  QuestionController.evaluateQuestionAnswer
);

// Resume Grounded Questions
router.post(
  '/resumes/:id/questions/generate',
  authenticate,
  aiLimiter,
  validateBody(generateQuestionsSchema),
  QuestionController.generateResumeQuestions
);

router.get('/resumes/:id/questions', authenticate, QuestionController.getResumeQuestions);
router.get('/interviews/:id/questions', authenticate, QuestionController.getSessionQuestions);

export default router;
