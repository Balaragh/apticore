import { Router } from 'express';
import { AvatarController } from '../controllers/avatar.controller';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware';
import { aiLimiter, avatarLimiter } from '../middleware/rate-limit.middleware';
import { validateBody } from '../middleware/validate.middleware';
import {
  avatarProcessAnswerSchema,
  avatarSessionControlSchema,
  createAvatarSessionSchema,
  respondAvatarSchema,
  speakAvatarSchema,
  startAvatarStreamSchema,
} from '../validators/avatar.schema';

const router = Router();

// Retrieve provider configuration status and diagnostics
router.get('/status', optionalAuthenticate, AvatarController.getStatus);

// Process candidate spoken answer with Conversational AI
router.post(
  '/chat',
  authenticate,
  aiLimiter,
  validateBody(avatarProcessAnswerSchema),
  AvatarController.processCandidateAnswer
);
router.post(
  '/process-answer',
  authenticate,
  aiLimiter,
  validateBody(avatarProcessAnswerSchema),
  AvatarController.processCandidateAnswer
);

// Real-time talking AI video streaming control endpoints
router.post(
  '/session',
  authenticate,
  avatarLimiter,
  validateBody(createAvatarSessionSchema),
  AvatarController.createSession
);
router.post(
  '/start',
  authenticate,
  avatarLimiter,
  validateBody(startAvatarStreamSchema),
  AvatarController.startSession
);
router.post(
  '/speak',
  authenticate,
  avatarLimiter,
  validateBody(speakAvatarSchema),
  AvatarController.speak
);
router.post(
  '/respond',
  authenticate,
  avatarLimiter,
  validateBody(respondAvatarSchema),
  AvatarController.respond
);
router.post(
  '/keep-alive',
  authenticate,
  avatarLimiter,
  validateBody(avatarSessionControlSchema),
  AvatarController.keepAlive
);
router.post(
  '/interrupt',
  authenticate,
  avatarLimiter,
  validateBody(avatarSessionControlSchema),
  AvatarController.interrupt
);
router.post(
  '/stop',
  authenticate,
  avatarLimiter,
  validateBody(avatarSessionControlSchema),
  AvatarController.stopSession
);

// Signed provider webhooks (HMAC-SHA256 verified)
router.post('/webhook/tavus', AvatarController.handleTavusWebhook);

export default router;
