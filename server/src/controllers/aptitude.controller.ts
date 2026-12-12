import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { AptitudeService, ALL_APTITUDE_DOMAINS } from '../services/aptitude.service';
import { AptitudeDomain } from '../models/AptitudeQuestion';
import { sendSuccess, sendError } from '../utils/response';
import {
  startAptitudeSessionSchema,
  submitSessionAnswerSchema,
  resetDomainHistorySchema,
} from '../validators/aptitude.schema';

export class AptitudeController {
  /**
   * GET /api/aptitude/dashboard
   * Returns domain summaries, active streaks, today's practice progress, and calendar history
   */
  static async getDashboard(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const timezone = (req.query.timezone as string) || 'Asia/Kolkata';
      const dashboard = await AptitudeService.getAptitudeDashboard(req.user._id, timezone);

      sendSuccess(res, dashboard, 'Aptitude dashboard retrieved successfully');
    } catch (error: any) {
      console.error('Aptitude dashboard error:', error);
      sendError(res, 'Failed to retrieve aptitude dashboard', 500, 'DASHBOARD_ERROR');
    }
  }

  /**
   * GET /api/aptitude/domains
   * Returns list of domains with user streak status and remaining questions
   */
  static async getDomains(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const timezone = (req.query.timezone as string) || 'Asia/Kolkata';
      const summary = await AptitudeService.getDomainSummary(req.user._id, timezone);

      sendSuccess(res, summary, 'Domains list retrieved successfully');
    } catch (error: any) {
      console.error('Aptitude domains error:', error);
      sendError(res, 'Failed to retrieve aptitude domains', 500, 'DOMAINS_ERROR');
    }
  }

  /**
   * POST /api/aptitude/sessions
   * Creates a new practice session with eligible unseen questions
   */
  static async startSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const parseResult = startAptitudeSessionSchema.safeParse(req.body);
      if (!parseResult.success) {
        sendError(res, parseResult.error.errors[0]?.message || 'Invalid session parameters', 400, 'VALIDATION_ERROR');
        return;
      }

      const { domain, difficulty, questionCount, isReviewMode, timezone } = parseResult.data;

      const result = await AptitudeService.startPracticeSession({
        userId: req.user._id,
        domain,
        difficulty,
        questionCount,
        isReviewMode,
        timezone,
      });

      if (result.exhausted) {
        sendSuccess(res, result, result.message || 'Question bank exhausted for this domain', 200);
        return;
      }

      sendSuccess(res, result, 'Practice session initialized successfully', 201);
    } catch (error: any) {
      console.error('Aptitude startSession error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to start practice session',
        error.statusCode || 500,
        'SESSION_START_ERROR'
      );
    }
  }

  /**
   * GET /api/aptitude/sessions/:id
   * Retrieves session state and questions
   */
  static async getSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
      const result = await AptitudeService.getSessionById(req.user._id, sessionId);

      sendSuccess(res, result, 'Practice session retrieved successfully');
    } catch (error: any) {
      console.error('Aptitude getSession error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to retrieve practice session',
        error.statusCode || 500,
        'SESSION_FETCH_ERROR'
      );
    }
  }

  /**
   * POST /api/aptitude/sessions/:id/answer
   * Submits an answer for a single question within an active session
   */
  static async submitAnswer(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
      const parseResult = submitSessionAnswerSchema.safeParse(req.body);
      if (!parseResult.success) {
        sendError(res, parseResult.error.errors[0]?.message || 'Invalid answer payload', 400, 'VALIDATION_ERROR');
        return;
      }

      const { questionId, selectedOption, timeSpentSeconds } = parseResult.data;

      const result = await AptitudeService.submitSessionAnswer({
        userId: req.user._id,
        sessionId,
        questionId,
        selectedOption,
        timeSpentSeconds,
      });

      sendSuccess(res, result, 'Answer evaluated successfully');
    } catch (error: any) {
      console.error('Aptitude submitAnswer error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to submit answer',
        error.statusCode || 500,
        'ANSWER_SUBMIT_ERROR'
      );
    }
  }

  /**
   * POST /api/aptitude/sessions/:id/finish
   * Concludes a practice session and provides complete analytics & review
   */
  static async finishSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
      const result = await AptitudeService.finishPracticeSession({
        userId: req.user._id,
        sessionId,
      });

      sendSuccess(res, result, 'Practice session completed successfully');
    } catch (error: any) {
      console.error('Aptitude finishSession error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to finish practice session',
        error.statusCode || 500,
        'SESSION_FINISH_ERROR'
      );
    }
  }

  /**
   * POST /api/aptitude/sessions/:id/abandon
   * Explicitly abandons an in-progress practice session and releases reserved questions
   */
  static async abandonSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
      const result = await AptitudeService.abandonPracticeSession({
        userId: req.user._id,
        sessionId,
      });

      sendSuccess(res, result, 'Practice session abandoned successfully');
    } catch (error: any) {
      console.error('Aptitude abandonSession error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to abandon practice session',
        error.statusCode || 500,
        'SESSION_ABANDON_ERROR'
      );
    }
  }

  /**
   * GET /api/aptitude/history
   * Retrieves past sessions and streak stats for authenticated user
   */
  static async getHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const domain = req.query.domain as AptitudeDomain | undefined;
      const result = await AptitudeService.getUserPracticeHistory(req.user._id, domain);

      sendSuccess(res, result, 'Practice history retrieved successfully');
    } catch (error: any) {
      console.error('Aptitude getHistory error:', error);
      sendError(res, 'Failed to retrieve practice history', 500, 'HISTORY_ERROR');
    }
  }

  /**
   * GET /api/aptitude/questions
   * Fetches un-answered questions for the selected domain (standalone/legacy)
   */
  static async getQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const domain = req.query.domain as AptitudeDomain;
      if (!domain || !ALL_APTITUDE_DOMAINS.includes(domain)) {
        sendError(
          res,
          `Invalid domain. Must be one of: ${ALL_APTITUDE_DOMAINS.join(', ')}`,
          400,
          'INVALID_DOMAIN'
        );
        return;
      }

      const difficulty = (req.query.difficulty as string) || 'All';
      const count = Number(req.query.count) || 5;

      const result = await AptitudeService.getQuestionsForPractice({
        userId: req.user._id,
        domain,
        difficulty,
        count,
      });

      sendSuccess(res, result, 'Practice questions retrieved successfully');
    } catch (error: any) {
      console.error('Aptitude getQuestions error:', error);
      sendError(res, 'Failed to retrieve practice questions', 500, 'QUESTIONS_ERROR');
    }
  }

  /**
   * POST /api/aptitude/submit
   * Submits practice session answers, updates streaks, and provides explanations (batch)
   */
  static async submitPractice(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const { domain, answers, timezone } = req.body;
      if (!domain || !ALL_APTITUDE_DOMAINS.includes(domain)) {
        sendError(
          res,
          `Invalid domain. Must be one of: ${ALL_APTITUDE_DOMAINS.join(', ')}`,
          400,
          'INVALID_DOMAIN'
        );
        return;
      }

      if (!Array.isArray(answers) || answers.length === 0) {
        sendError(res, 'Answers array must contain at least one question response', 400, 'EMPTY_ANSWERS');
        return;
      }

      const result = await AptitudeService.submitPracticeSession({
        userId: req.user._id,
        domain,
        answers,
        timezone: timezone || 'Asia/Kolkata',
      });

      sendSuccess(res, result, 'Practice session evaluated and streak updated successfully', 200);
    } catch (error: any) {
      console.error('Aptitude submitPractice error:', error);
      sendError(
        res,
        error.statusCode ? error.message : 'Failed to submit practice session',
        error.statusCode || 500,
        'SUBMIT_ERROR'
      );
    }
  }

  /**
   * POST /api/aptitude/reset-domain
   * Resets answered question history for a domain if user has exhausted questions
   */
  static async resetDomainHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
        return;
      }

      const parseResult = resetDomainHistorySchema.safeParse(req.body);
      if (!parseResult.success) {
        sendError(res, parseResult.error.errors[0]?.message || 'Invalid domain', 400, 'INVALID_DOMAIN');
        return;
      }

      const result = await AptitudeService.resetDomainHistory(req.user._id, parseResult.data.domain);
      sendSuccess(res, result, `Question history for ${parseResult.data.domain} reset successfully`);
    } catch (error: any) {
      console.error('Aptitude resetDomainHistory error:', error);
      sendError(res, 'Failed to reset domain history', 500, 'RESET_ERROR');
    }
  }
}
