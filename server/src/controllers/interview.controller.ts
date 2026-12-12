import { Response } from 'express';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../types';
import { InterviewService } from '../services/interview.service';
import { FeedbackService } from '../services/feedback.service';
import { InterviewSession } from '../models/InterviewSession';
import { User } from '../models/User';
import { sendSuccess, sendError } from '../utils/response';
import { createGuestToken } from '../utils/crypto';
import { env } from '../config/env';

export class InterviewController {
  static async scheduleInterview(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const {
        title,
        role,
        type,
        difficulty,
        scheduledFor,
        durationMinutes,
        interviewerName,
        interviewerEmail,
        candidateName,
        candidateEmail,
        meetingNotes,
        resumeId,
        questionCount,
        technologies,
      } = req.body;

      let resolvedCandidateId = req.user.id;
      let resolvedCandidateName = candidateName || req.user.name;
      let resolvedCandidateEmail = req.user.email;
      let resolvedInterviewerId: string | undefined = undefined;
      let resolvedInterviewerName = interviewerName || 'Lead Interviewer';
      let resolvedInterviewerEmail = interviewerEmail || '';

      if (req.user.role === 'interviewer' || req.user.role === 'admin') {
        const normalizedCandidateEmail =
          typeof candidateEmail === 'string' ? candidateEmail.trim().toLowerCase() : '';
        if (!normalizedCandidateEmail) {
          sendError(
            res,
            'A registered candidate email is required when scheduling an interview.',
            400,
            'CANDIDATE_EMAIL_REQUIRED'
          );
          return;
        }

        const candidateUser = await User.findOne({ email: normalizedCandidateEmail });
        if (!candidateUser) {
          sendError(
            res,
            'No registered candidate account found for the provided candidate email.',
            404,
            'CANDIDATE_NOT_FOUND'
          );
          return;
        }

        if (candidateUser._id.toString() === req.user.id) {
          sendError(
            res,
            'Interviewer cannot be assigned as the candidate for the same interview.',
            400,
            'INVALID_CANDIDATE'
          );
          return;
        }

        if (candidateUser.role !== 'candidate') {
          sendError(
            res,
            'The specified email must belong to a candidate account.',
            400,
            'INVALID_CANDIDATE_ROLE'
          );
          return;
        }

        if (candidateUser.accountStatus !== 'active') {
          sendError(
            res,
            'The target candidate account is not active.',
            400,
            'INACTIVE_CANDIDATE'
          );
          return;
        }

        resolvedCandidateId = candidateUser._id.toString();
        resolvedCandidateName = candidateName?.trim() || candidateUser.name;
        resolvedCandidateEmail = candidateUser.email;
        resolvedInterviewerId = req.user.role === 'interviewer' ? req.user.id : undefined;
        resolvedInterviewerName = interviewerName || req.user.name;
        resolvedInterviewerEmail = interviewerEmail || req.user.email;

        if (req.user.role === 'admin' && interviewerEmail) {
          const interviewerUser = await User.findOne({
            email: interviewerEmail.trim().toLowerCase(),
          });
          if (
            interviewerUser &&
            (interviewerUser.role === 'interviewer' || interviewerUser.role === 'admin')
          ) {
            resolvedInterviewerId = interviewerUser._id.toString();
            resolvedInterviewerName = interviewerName || interviewerUser.name;
            resolvedInterviewerEmail = interviewerUser.email;
          }
        }
      }

      const session = await InterviewService.scheduleInterview({
        candidateId: resolvedCandidateId,
        interviewerId: resolvedInterviewerId,
        title: title || `${role} Mock Technical Interview`,
        role,
        type,
        difficulty,
        scheduledFor: new Date(scheduledFor || Date.now()),
        durationMinutes,
        interviewerName: resolvedInterviewerName,
        interviewerEmail: resolvedInterviewerEmail,
        candidateName: resolvedCandidateName,
        candidateEmail: resolvedCandidateEmail,
        meetingNotes,
        resumeId,
        questionCount: questionCount || 5,
        technologies: technologies || [],
      });

      sendSuccess(res, session.toJSON(), 'Interview scheduled successfully', 201);
    } catch (error: any) {
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied. You do not own the specified resume.', 403, 'FORBIDDEN');
        return;
      }
      if (error.message === 'INVALID_RESUME_ID' || error.message === 'RESUME_NOT_FOUND') {
        sendError(res, 'Referenced resume could not be found.', 400, 'INVALID_RESUME');
        return;
      }
      console.error('Schedule interview error:', error?.message || error);
      sendError(res, 'Failed to schedule interview', 400, 'SCHEDULE_FAILED');
    }
  }

  static async getInterviewById(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const sessionId = String(req.params.id);
      const session = await InterviewService.getById(sessionId, req.user?.id, req.user?.role);
      sendSuccess(res, session.toJSON(), 'Interview session retrieved');
    } catch (error: any) {
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to fetch interview details', 500, 'FETCH_ERROR');
    }
  }

  static async getSessionResponses(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }
      const sessionId = String(req.params.id);
      const responses = await InterviewService.getSessionResponses(sessionId, req.user.id, req.user.role);
      sendSuccess(res, responses.map((r) => r.toJSON()), 'Session responses retrieved');
    } catch (error: any) {
      if (error.message === 'INVALID_ID') {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to fetch session responses', 500, 'FETCH_ERROR');
    }
  }

  static async listUserInterviews(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const interviews = await InterviewService.listUserInterviews(req.user.id);
      sendSuccess(
        res,
        interviews.map((i) => i.toJSON()),
        'User interviews retrieved'
      );
    } catch (error: any) {
      sendError(res, 'Failed to fetch interviews', 500, 'FETCH_ERROR');
    }
  }

  static async getInterviewByRoom(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const roomCode = String(req.params.roomCode);
      const session = await InterviewService.getByRoomCode(roomCode, req.user);
      sendSuccess(res, session.toJSON(), 'Interview room session retrieved');
    } catch (error: any) {
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview room not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to get interview details', 500, 'FETCH_ERROR');
    }
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      const { status } = req.body;

      const session = await InterviewSession.findById(id);
      if (!session) {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }

      const isCandidate = session.candidateId.toString() === req.user.id;
      const isInterviewer = session.interviewerId?.toString() === req.user.id;
      const isAdmin = req.user.role === 'admin';

      if (!isCandidate && !isInterviewer && !isAdmin) {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }

      if (['completed', 'cancelled', 'expired'].includes(session.status) && !['completed', 'cancelled', 'expired'].includes(status)) {
        sendError(res, 'Cannot reopen a completed or cancelled interview session.', 400, 'SESSION_CLOSED');
        return;
      }

      session.status = status;
      if (status === 'in_progress' && !session.startedAt) {
        session.startedAt = new Date();
      }
      if (status === 'completed' || status === 'cancelled') {
        session.endedAt = new Date();
      }

      await session.save();
      sendSuccess(res, session.toJSON(), 'Session status updated successfully');
    } catch (error: any) {
      sendError(res, 'Failed to update session status', 400, 'UPDATE_FAILED');
    }
  }

  static async saveResponse(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const interviewSessionId = String(req.params.id);
      const { questionId, answer, timeSpent, starBreakdown } = req.body;

      const response = await InterviewService.saveResponse({
        interviewSessionId,
        questionId,
        candidateId: req.user.id,
        userRole: req.user.role,
        answerText: answer,
        timeSpent,
        starBreakdown,
      });

      sendSuccess(res, response.toJSON(), 'Response saved successfully');
    } catch (error: any) {
      if (error.message === 'INVALID_ID') {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to save response', 500, 'SAVE_FAILED');
    }
  }

  static async finishInterview(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = String(req.params.id);
      const result = await InterviewService.finishInterview(sessionId, req.user);
      sendSuccess(
        res,
        {
          session: result.session.toJSON(),
          feedback: result.feedback.toJSON(),
        },
        'Interview session concluded and evaluation completed'
      );
    } catch (error: any) {
      if (error.message === 'INVALID_ID') {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to finish interview', 500, 'FINISH_ERROR');
    }
  }

  static async deleteInterview(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = String(req.params.id);
      await InterviewService.deleteInterview(sessionId, req.user.id, req.user.role);
      sendSuccess(res, null, 'Interview session deleted successfully');
    } catch (error: any) {
      if (error.message === 'INVALID_ID') {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to delete interview', 500, 'DELETE_ERROR');
    }
  }

  static async submitFeedback(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = String(req.params.id);
      const feedback = await FeedbackService.submitEvaluation(sessionId, req.user, req.body);

      sendSuccess(res, feedback.toJSON(), 'Interview evaluation submitted successfully', 201);
    } catch (error: any) {
      if (error.message === 'INVALID_ID') {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      if (error.message === 'INTERVIEW_NOT_FOUND') {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }
      if (error.message === 'UNAUTHORIZED_EVALUATION') {
        sendError(res, 'Only the assigned interviewer can submit evaluations.', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to submit feedback', 400, 'FEEDBACK_FAILED');
    }
  }

  static async getFeedback(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = String(req.params.id);
      const feedback = await FeedbackService.getFeedbackBySessionId(sessionId, req.user);

      if (!feedback) {
        sendError(res, 'Feedback not found for this session', 404, 'NOT_FOUND');
        return;
      }

      sendSuccess(res, feedback, 'Feedback retrieved successfully');
    } catch (error: any) {
      if (error.message === 'ACCESS_DENIED') {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }
      sendError(res, 'Failed to fetch feedback', 500, 'FETCH_ERROR');
    }
  }

  static async createGuestToken(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }
      const session = await InterviewSession.findById(id);
      if (!session) {
        sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
        return;
      }

      const isCandidate = session.candidateId.toString() === req.user.id;
      const isInterviewer = session.interviewerId?.toString() === req.user.id;
      const isAdmin = req.user.role === 'admin';

      if (!isCandidate && !isInterviewer && !isAdmin) {
        sendError(res, 'Access denied', 403, 'FORBIDDEN');
        return;
      }

      if (['completed', 'cancelled', 'expired'].includes(session.status)) {
        sendError(res, 'Cannot issue guest token for a closed interview session.', 400, 'SESSION_CLOSED');
        return;
      }

      const { name, role } = req.body || {};
      const guestName =
        typeof name === 'string' && name.trim()
          ? name.trim().slice(0, 100)
          : 'Guest Participant';
      const guestRole = role === 'interviewer' && (isInterviewer || isAdmin) ? 'interviewer' : 'candidate';
      const exp = Date.now() + 2 * 60 * 60 * 1000; // 2 hours

      const token = createGuestToken(
        {
          roomCode: session.roomCode,
          name: guestName,
          role: guestRole,
          exp,
        },
        env.SESSION_SECRET
      );

      sendSuccess(
        res,
        {
          guestToken: token,
          roomCode: session.roomCode,
          expiresAt: new Date(exp).toISOString(),
        },
        'Guest room token generated successfully',
        201
      );
    } catch (error: any) {
      sendError(res, 'Failed to create guest token', 500, 'GUEST_TOKEN_FAILED');
    }
  }

  static async getIceServers(_req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      let iceServers = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ];
      if (env.ICE_SERVERS_JSON) {
        try {
          const parsed = JSON.parse(env.ICE_SERVERS_JSON);
          if (Array.isArray(parsed) && parsed.length > 0) {
            iceServers = parsed;
          }
        } catch (e) {
          console.warn('Failed to parse ICE_SERVERS_JSON:', e);
        }
      }
      sendSuccess(res, { iceServers }, 'ICE servers retrieved successfully');
    } catch (err: any) {
      sendError(res, err.message || 'Failed to retrieve ICE servers', 500, 'ICE_SERVERS_ERROR');
    }
  }
}
