import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware';
import { validateBody, validateQuery } from '../middleware/validate.middleware';
import { authLimiter, sensitiveAuthLimiter } from '../middleware/rate-limit.middleware';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateProfileSchema,
  changePasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../validators/auth.schema';

const router = Router();

router.post('/register', authLimiter, validateBody(registerSchema), AuthController.register);
router.post('/login', authLimiter, validateBody(loginSchema), AuthController.login);
router.post('/logout', AuthController.logout);
router.get('/me', authenticate, AuthController.getMe);
router.patch('/profile', authenticate, validateBody(updateProfileSchema), AuthController.updateProfile);
router.post('/forgot-password', sensitiveAuthLimiter, validateBody(forgotPasswordSchema), AuthController.forgotPassword);
router.post('/reset-password', sensitiveAuthLimiter, validateBody(resetPasswordSchema), AuthController.resetPassword);
router.post('/change-password', authenticate, sensitiveAuthLimiter, validateBody(changePasswordSchema), AuthController.changePassword);

// Email verification endpoints
router.post('/verify-email', sensitiveAuthLimiter, validateBody(verifyEmailSchema), AuthController.verifyEmail);
router.get('/verify-email', sensitiveAuthLimiter, validateQuery(verifyEmailSchema), AuthController.verifyEmail);
router.post('/resend-verification', sensitiveAuthLimiter, optionalAuthenticate, validateBody(resendVerificationSchema), AuthController.resendVerification);

export default router;
