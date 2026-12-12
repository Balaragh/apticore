import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { updateProgressSchema } from '../validators/analytics.schema';

const router = Router();

router.use(authenticate);

router.get('/dashboard', AnalyticsController.getDashboardAnalytics);
router.get('/progress', AnalyticsController.getProgress);
router.patch('/progress', validateBody(updateProgressSchema), AnalyticsController.updateProgress);
router.get('/notifications', AnalyticsController.getNotifications);
router.patch('/notifications/:id/read', AnalyticsController.markNotificationRead);
router.get('/admin/overview', requireRole('admin'), AnalyticsController.getAdminOverview);

export default router;
