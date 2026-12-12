import crypto from 'crypto';
import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { env, isProd } from '../config/env';
import { AuthenticatedRequest } from '../types';
import { AvatarService } from '../services/avatar.service';
import { ConversationalAIService } from '../services/conversational-ai.service';
import { Resume } from '../models/Resume';
import { InterviewSession } from '../models/InterviewSession';
import { InterviewResponse } from '../models/InterviewResponse';
import { sendSuccess, sendError } from '../utils/response';

export class AvatarController {
  private static handleProviderError(
    res: Response,
    err: any,
    fallbackMsg: string,
    fallbackCode: string
  ): void {
    if (err?.statusCode === 401 || err?.code === 'UNAUTHORIZED') {
      sendError(res, err.message || 'Authentication required.', 401, 'UNAUTHORIZED');
      return;
    }
    if (err?.statusCode === 403 || err?.code === 'FORBIDDEN') {
      sendError(res, err.message || 'Access denied.', 403, 'FORBIDDEN');
      return;
    }
    if (err?.statusCode === 404) {
      sendError(
        res,
        err.message || 'Avatar streaming session not found.',
        404,
        err.code || 'AVATAR_SESSION_NOT_FOUND'
      );
      return;
    }
    const msg = String(err?.message || '');
    const isUnavailable =
      msg.includes('not configured') || msg.includes('Missing');
    const isProviderMsg =
      isUnavailable ||
      msg.includes('Tavus') ||
      msg.includes('LiveAvatar') ||
      msg.includes('HeyGen');
    sendError(
      res,
      isProviderMsg ? msg : fallbackMsg,
      isUnavailable ? 503 : 400,
      isUnavailable ? 'AVATAR_PROVIDER_UNAVAILABLE' : fallbackCode
    );
  }

  /**
   * GET /api/interview/avatar/status
   */
  static async getStatus(_req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const status = AvatarService.getProviderStatus();
      sendSuccess(res, status, 'Avatar provider status retrieved');
    } catch (err: any) {
      sendError(res, 'Failed to retrieve avatar status', 500, 'AVATAR_STATUS_ERROR');
    }
  }

  /**
   * POST /api/interview/avatar/session
   */
  static async createSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const {
        avatarId,
        voiceId,
        quality,
        provider,
        role,
        difficulty,
        interviewerName,
        interviewerRole,
        interviewerStyle,
        durationMinutes,
        interviewSessionId,
        recordingConsent,
        language,
        initialQuestion,
      } = req.body;

      // Verify ownership if an interviewSessionId is attached
      if (interviewSessionId && req.user) {
        if (!Types.ObjectId.isValid(interviewSessionId)) {
          sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
          return;
        }
        const sessionDoc = await InterviewSession.findById(interviewSessionId);
        if (!sessionDoc) {
          sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
          return;
        }
        if (sessionDoc.candidateId.toString() !== req.user.id && req.user.role !== 'admin') {
          sendError(res, 'Access denied. You do not own this interview session.', 403, 'FORBIDDEN');
          return;
        }
      }

      let resumeSummary: string | undefined = undefined;
      const candidateName = req.user?.name || 'Candidate';
      if (req.user) {
        const resumeDoc = await Resume.findOne({ userId: req.user.id }).sort({ createdAt: -1 });
        if (resumeDoc) {
          const skills = resumeDoc.parsedSkills?.map((s) => s.name).slice(0, 10).join(', ') || '';
          const projects = resumeDoc.parsedProjects?.map((p) => p.title).slice(0, 3).join(', ') || '';
          resumeSummary = `Target Role: ${resumeDoc.targetRole || role || 'Software Engineer'}. Skills: ${skills}. Projects: ${projects}.`;
        }
      }

      const session = await AvatarService.createSession(
        {
          provider,
          avatarId,
          voiceId,
          quality,
          targetRole: role,
          difficulty,
          interviewerName,
          interviewerRole,
          interviewerStyle,
          durationMinutes,
          interviewSessionId,
          recordingConsent,
          language,
          candidateName,
          resumeSummary,
          initialQuestion,
        },
        req.user?.id
      );
      sendSuccess(res, session, 'Avatar streaming session initialized', 201);
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to create avatar session',
        'AVATAR_SESSION_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/start
   */
  static async startSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId, sdp } = req.body;
      if (!sessionId || !sdp) {
        sendError(res, 'Session ID and SDP offer are required', 400, 'VALIDATION_ERROR');
        return;
      }

      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.startSession(sessionId, sdp, sessionDoc);
      sendSuccess(res, result, 'Avatar streaming started successfully');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to start avatar stream',
        'AVATAR_START_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/speak
   */
  static async speak(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId, text } = req.body;
      if (!sessionId || !text) {
        sendError(res, 'Session ID and speech text are required', 400, 'VALIDATION_ERROR');
        return;
      }

      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.speak(sessionId, text, sessionDoc);
      sendSuccess(res, result, 'Speech dispatched to avatar');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to dispatch speech to avatar',
        'AVATAR_SPEAK_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/respond
   * Dispatches candidate typed response or interviewer echo text to live conversational avatar.
   */
  static async respond(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId, text, mode } = req.body;
      if (!sessionId || !text) {
        sendError(res, 'Session ID and text are required', 400, 'VALIDATION_ERROR');
        return;
      }

      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.respond(sessionId, text, mode, sessionDoc);
      sendSuccess(res, result, 'Interaction event dispatched to live avatar');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to send interaction to live avatar',
        'AVATAR_RESPOND_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/keep-alive
   */
  static async keepAlive(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId } = req.body;
      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.keepAlive(sessionId, sessionDoc);
      sendSuccess(res, result, 'Avatar session refreshed');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to keep avatar session alive',
        'AVATAR_KEEPALIVE_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/interrupt
   */
  static async interrupt(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId } = req.body;
      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.interrupt(sessionId, sessionDoc);
      sendSuccess(res, result, 'Avatar speech interrupted');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to interrupt avatar',
        'AVATAR_INTERRUPT_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/stop
   */
  static async stopSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { sessionId } = req.body;
      const sessionDoc = await AvatarService.assertSessionOwnership(
        sessionId,
        req.user?.id,
        req.user?.role
      );
      const result = await AvatarService.closeSession(sessionId, sessionDoc);
      sendSuccess(res, result, 'Avatar session concluded');
    } catch (err: any) {
      AvatarController.handleProviderError(
        res,
        err,
        'Failed to stop avatar session',
        'AVATAR_STOP_ERROR'
      );
    }
  }

  /**
   * POST /api/interview/avatar/webhook/tavus
   * Verifies X-Tavus-Signature lowercase hex HMAC-SHA256 digest over raw body bytes.
   */
  static async handleTavusWebhook(req: Request, res: Response): Promise<void> {
    const secret = (process.env.TAVUS_CALLBACK_SECRET ?? env.TAVUS_CALLBACK_SECRET ?? '').trim();
    if (!secret) {
      sendError(
        res,
        'Tavus webhook secret is not configured on the server.',
        isProd ? 503 : 400,
        'WEBHOOK_SECRET_NOT_CONFIGURED'
      );
      return;
    }

    const signatureHeader = String(req.headers['x-tavus-signature'] || '').trim().toLowerCase();
    const rawBody: Buffer =
      (req as any).rawBody instanceof Buffer
        ? (req as any).rawBody
        : Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex')
      .toLowerCase();

    const sigBuf = Buffer.from(signatureHeader, 'utf8');
    const expBuf = Buffer.from(expectedHex, 'utf8');
    if (
      !signatureHeader ||
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      sendError(res, 'Invalid Tavus webhook signature.', 401, 'INVALID_WEBHOOK_SIGNATURE');
      return;
    }

    const eventType = String(req.body?.event_type || 'unknown');
    const conversationId = String(req.body?.conversation_id || '');
    if (eventType === 'system.shutdown' || eventType === 'conversation.ended') {
      if (conversationId) {
        await AvatarService.closeSession(conversationId).catch(() => {});
      }
    }

    sendSuccess(
      res,
      { received: true, eventType, conversationId },
      'Tavus webhook verified and processed'
    );
  }

  /**
   * POST /api/interview/avatar/chat
   * Evaluates candidate spoken answer, generates conversational response,
   * stores response in DB if interview session exists, and returns evaluation.
   */
  static async processCandidateAnswer(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const candidateAnswer = req.body.candidateAnswer || req.body.answerText || req.body.answer;
      const currentQuestion = req.body.currentQuestion || req.body.question;
      const {
        category,
        difficulty,
        targetRole,
        experienceLevel,
        interviewSessionId,
        questionId,
        avatarSessionId,
        interviewerName,
        interviewerRole,
        interviewerStyle,
        conversationHistory,
        language = 'en',
      } = req.body;

      if (!candidateAnswer || !currentQuestion) {
        sendError(res, 'candidateAnswer and currentQuestion are required', 400, 'VALIDATION_ERROR');
        return;
      }

      let avatarSessionDoc: any = undefined;
      if (avatarSessionId) {
        avatarSessionDoc = await AvatarService.assertSessionOwnership(
          avatarSessionId,
          req.user?.id,
          req.user?.role,
          { requireSessionEvenIfUnconfigured: true }
        );
      }

      // Optionally pull resume details if user is logged in
      let resumeDetails: any = undefined;
      if (req.user) {
        const resumeDoc = await Resume.findOne({ userId: req.user.id }).sort({ createdAt: -1 });
        if (resumeDoc) {
          resumeDetails = {
            skills: resumeDoc.parsedSkills.map((s) => s.name),
            projects: resumeDoc.parsedProjects,
            extractedText: resumeDoc.extractedText,
          };
        }
      }

      const turnOutput = await ConversationalAIService.evaluateAndRespond({
        candidateAnswer,
        currentQuestion,
        category,
        difficulty,
        targetRole,
        experienceLevel,
        interviewerName,
        interviewerRole,
        interviewerStyle,
        resumeDetails,
        conversationHistory,
        language,
      });

      // Dispatch spoken reply only when using an explicit echo-based provider (legacy HeyGen)
      if (avatarSessionId) {
        try {
          await AvatarService.speak(avatarSessionId, turnOutput.interviewerSpokenReply, avatarSessionDoc);
        } catch (avatarErr) {
          console.warn('Avatar speech dispatch notice:', avatarErr);
        }
      }

      // Save response in MongoDB only after verifying session ownership
      if (interviewSessionId && req.user) {
        if (!Types.ObjectId.isValid(interviewSessionId)) {
          sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
          return;
        }
        const sessionDoc = await InterviewSession.findById(interviewSessionId);
        if (!sessionDoc) {
          sendError(res, 'Interview session not found', 404, 'NOT_FOUND');
          return;
        }
        if (sessionDoc.candidateId.toString() !== req.user.id && req.user.role !== 'admin') {
          sendError(res, 'Access denied. You do not own this interview session.', 403, 'FORBIDDEN');
          return;
        }

        const resolvedQuestionId = questionId || `q_${Date.now()}`;
        await InterviewResponse.findOneAndUpdate(
          {
            interviewSessionId: sessionDoc._id,
            questionId: resolvedQuestionId,
          },
          {
            $set: {
              candidateId: req.user.id,
              answerText: candidateAnswer,
              timeSpentSeconds: 60,
              starBreakdown: turnOutput.evaluation.starAssessment
                ? {
                    situation: turnOutput.evaluation.starAssessment.situationPresent ? 'Addressed' : '',
                    task: turnOutput.evaluation.starAssessment.taskPresent ? 'Addressed' : '',
                    action: turnOutput.evaluation.starAssessment.actionPresent ? 'Addressed' : '',
                    result: turnOutput.evaluation.starAssessment.resultPresent ? 'Addressed' : '',
                    reflection: turnOutput.evaluation.starAssessment.critique,
                  }
                : undefined,
              interviewerNotes: turnOutput.evaluation.improvements.join('; '),
              submittedAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );
      }

      sendSuccess(
        res,
        {
          ...turnOutput,
          evaluation: {
            ...turnOutput.evaluation,
            score: turnOutput.score,
            feedback: turnOutput.interviewerSpokenReply,
          },
        },
        'Candidate response evaluated and conversational reply generated'
      );
    } catch (err: any) {
      if (err?.statusCode === 401 || err?.code === 'UNAUTHORIZED') {
        sendError(res, err.message, 401, 'UNAUTHORIZED');
        return;
      }
      if (err?.statusCode === 403 || err?.code === 'FORBIDDEN') {
        sendError(res, err.message, 403, 'FORBIDDEN');
        return;
      }
      if (err?.statusCode === 404) {
        sendError(res, err.message, 404, err.code || 'AVATAR_SESSION_NOT_FOUND');
        return;
      }
      console.error('Process candidate answer error:', err);
      sendError(res, 'Failed to process candidate response', 500, 'EVALUATION_ERROR');
    }
  }
}
