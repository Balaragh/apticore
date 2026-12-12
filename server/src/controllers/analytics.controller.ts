import { Response } from 'express';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../types';
import { AnalyticsService, type AnalyticsRange } from '../services/analytics.service';
import { Notification } from '../models/Notification';
import { User } from '../models/User';
import { InterviewSession } from '../models/InterviewSession';
import { Resume } from '../models/Resume';
import { AptitudeSession } from '../models/AptitudeSession';
import { sendSuccess, sendError } from '../utils/response';

export class AnalyticsController {
  static async getDashboardAnalytics(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const rawRange = String(req.query.range || '30d');
      const range: AnalyticsRange =
        rawRange === '7d' || rawRange === '6m' ? rawRange : '30d';

      const analytics = await AnalyticsService.getUserAnalytics(req.user.id, range);
      sendSuccess(res, analytics, 'Dashboard analytics retrieved');
    } catch (error: any) {
      sendError(res, 'Failed to fetch analytics', 500, 'ANALYTICS_ERROR');
    }
  }

  static async getProgress(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const progress = await AnalyticsService.getUserProgress(req.user.id);
      sendSuccess(res, progress, 'User progress retrieved');
    } catch {
      sendError(res, 'Failed to fetch user progress', 500, 'PROGRESS_ERROR');
    }
  }

  static async updateProgress(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const updated = await AnalyticsService.updateUserProgress(req.user.id, req.body);
      sendSuccess(res, updated, 'User progress saved');
    } catch {
      sendError(res, 'Failed to update user progress', 500, 'PROGRESS_UPDATE_ERROR');
    }
  }

  static async getNotifications(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const notifications = await Notification.find({ recipientId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(20);

      sendSuccess(res, notifications.map((n) => n.toJSON()), 'Notifications retrieved');
    } catch (error: any) {
      sendError(res, 'Failed to fetch notifications', 500, 'NOTIFICATION_ERROR');
    }
  }

  static async markNotificationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const notifId = String(req.params.id);
      if (!Types.ObjectId.isValid(notifId)) {
        sendError(res, 'Invalid notification ID format', 400, 'INVALID_ID');
        return;
      }

      const notification = await Notification.findById(notifId);
      if (!notification) {
        sendError(res, 'Notification not found', 404, 'NOT_FOUND');
        return;
      }

      if (notification.recipientId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }

      notification.readAt = new Date();
      await notification.save();

      sendSuccess(res, null, 'Notification marked as read');
    } catch (error: any) {
      sendError(res, 'Failed to mark notification read', 400, 'UPDATE_ERROR');
    }
  }

  /**
   * GET /api/analytics/admin/overview
   * Admin-only system aggregate metrics (zero PII, zero tokens/secrets).
   */
  static async getAdminOverview(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'admin') {
        sendError(res, 'Access denied. Admin privileges required.', 403, 'FORBIDDEN');
        return;
      }

      const [totalUsers, totalInterviews, totalResumes, totalAptitudeSessions] = await Promise.all([
        User.countDocuments({}),
        InterviewSession.countDocuments({}),
        Resume.countDocuments({}),
        AptitudeSession.countDocuments({}),
      ]);

      sendSuccess(
        res,
        {
          totalUsers,
          totalInterviews,
          totalResumes,
          totalAptitudeSessions,
        },
        'Admin overview metrics retrieved'
      );
    } catch {
      sendError(res, 'Failed to fetch admin overview', 500, 'ADMIN_OVERVIEW_ERROR');
    }
  }
}
