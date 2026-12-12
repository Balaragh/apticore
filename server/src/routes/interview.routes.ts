import { Router } from 'express';
import { InterviewController } from '../controllers/interview.controller';
import { authenticate, optionalAuthenticate, requireEmailVerified } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import {
  scheduleInterviewSchema,
  submitResponseSchema,
  submitFeedbackSchema,
  updateInterviewStatusSchema,
  createGuestTokenSchema,
} from '../validators/interview.schema';

const router = Router();

// ICE server configuration for WebRTC (STUN/TURN)
router.get('/ice-servers', optionalAuthenticate, InterviewController.getIceServers);

// Get session details by roomCode (can be accessed by authenticated candidate/interviewer)
router.get('/room/:roomCode', authenticate, InterviewController.getInterviewByRoom);

// Protected routes
router.use(authenticate);

router.post('/', requireEmailVerified, validateBody(scheduleInterviewSchema), InterviewController.scheduleInterview);
router.get('/', InterviewController.listUserInterviews);
router.get('/:id', InterviewController.getInterviewById);
router.get('/:id/responses', InterviewController.getSessionResponses);
router.patch('/:id/status', validateBody(updateInterviewStatusSchema), InterviewController.updateStatus);
router.post('/:id/responses', validateBody(submitResponseSchema), InterviewController.saveResponse);
router.post('/:id/finish', InterviewController.finishInterview);
router.delete('/:id', InterviewController.deleteInterview);
router.post('/:id/feedback', validateBody(submitFeedbackSchema), InterviewController.submitFeedback);
router.get('/:id/feedback', InterviewController.getFeedback);
router.post('/:id/guest-token', validateBody(createGuestTokenSchema), InterviewController.createGuestToken);

export default router;
