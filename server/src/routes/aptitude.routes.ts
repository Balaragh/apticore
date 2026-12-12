import { Router } from 'express';
import { AptitudeController } from '../controllers/aptitude.controller';
import { authenticate } from '../middleware/auth.middleware';
import { validateBody, validateQuery } from '../middleware/validate.middleware';
import {
  aptitudeHistoryQuerySchema,
  aptitudeQuestionsQuerySchema,
  aptitudeTimezoneQuerySchema,
  resetDomainHistorySchema,
  startAptitudeSessionSchema,
  submitPracticeLegacySchema,
  submitSessionAnswerSchema,
} from '../validators/aptitude.schema';

const router = Router();

// All aptitude endpoints require authentication
router.use(authenticate);

// Dashboard & domain summary
router.get('/dashboard', validateQuery(aptitudeTimezoneQuerySchema), AptitudeController.getDashboard);
router.get('/domains', validateQuery(aptitudeTimezoneQuerySchema), AptitudeController.getDomains);
router.get('/history', validateQuery(aptitudeHistoryQuerySchema), AptitudeController.getHistory);

// Interactive Session endpoints
router.post('/sessions', validateBody(startAptitudeSessionSchema), AptitudeController.startSession);
router.get('/sessions/:id', AptitudeController.getSession);
router.post('/sessions/:id/answer', validateBody(submitSessionAnswerSchema), AptitudeController.submitAnswer);
router.post('/sessions/:id/finish', AptitudeController.finishSession);
router.post('/sessions/:id/abandon', AptitudeController.abandonSession);

// Standalone & Batch endpoints (backward compatibility)
router.get('/questions', validateQuery(aptitudeQuestionsQuerySchema), AptitudeController.getQuestions);
router.post('/submit', validateBody(submitPracticeLegacySchema), AptitudeController.submitPractice);
router.post('/reset-domain', validateBody(resetDomainHistorySchema), AptitudeController.resetDomainHistory);

export default router;
