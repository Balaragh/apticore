import { Response } from 'express';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../types';
import { Resume } from '../models/Resume';
import { InterviewQuestion } from '../models/InterviewQuestion';
import { InterviewSession } from '../models/InterviewSession';
import { InterviewResponse } from '../models/InterviewResponse';
import { PracticeProgress } from '../models/PracticeProgress';
import { QuestionGeneratorService } from '../services/question-generator.service';
import { ConversationalAIService } from '../services/conversational-ai.service';
import { CURATED_INTERVIEW_SEED_BANK } from '../services/question-bank.data';
import { env } from '../config/env';
import { sendSuccess, sendError } from '../utils/response';

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class QuestionController {
  /**
   * Helper: Ensure curated questions are populated in DB on first query
   */
  private static async ensureCuratedQuestions(): Promise<void> {
    const curatedCount = await InterviewQuestion.countDocuments({ generatedBy: 'curated' });
    if (curatedCount === 0) {
      for (const item of CURATED_INTERVIEW_SEED_BANK) {
        await InterviewQuestion.create({
          questionText: item.questionText,
          category: item.category,
          difficulty: item.difficulty,
          topic: item.topic,
          role: item.role,
          tags: item.tags,
          expectedSkills: item.expectedSkills,
          hints: item.hints,
          expectedPoints: item.expectedPoints,
          sampleStarGuide: item.sampleStarGuide,
          generatedBy: 'curated',
          sourceContext: item.topic,
        });
      }
    }
  }

  /**
   * GET /api/questions
   * Lists questions from the Question Bank with filtering and search.
   */
  static async getQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      await QuestionController.ensureCuratedQuestions();

      const { role, type, category, difficulty, topic, search, saved, page, limit } = req.query;
      const andClauses: any[] = [];

      // Strict tenant/ownership isolation: public curated questions have no userId; private questions require matching userId
      if (req.user) {
        andClauses.push({
          $or: [
            { generatedBy: 'curated', userId: { $exists: false } },
            { generatedBy: 'curated', userId: null },
            { userId: req.user.id },
          ],
        });
      } else {
        andClauses.push({
          generatedBy: 'curated',
          $or: [{ userId: { $exists: false } }, { userId: null }],
        });
      }

      if (role && role !== 'All Roles' && role !== 'all') {
        const firstToken = escapeRegExp(String(role).trim().split(' ')[0] || '');
        if (firstToken) {
          andClauses.push({ role: { $regex: new RegExp(firstToken, 'i') } });
        }
      }

      const typeFilter = type || category;
      if (typeFilter && typeFilter !== 'all' && typeFilter !== 'saved') {
        andClauses.push({ category: String(typeFilter) });
      }

      if (difficulty && difficulty !== 'all') {
        andClauses.push({ difficulty: String(difficulty) });
      }

      if (topic && topic !== 'all') {
        const safeTopic = escapeRegExp(String(topic).trim());
        if (safeTopic) {
          andClauses.push({ topic: { $regex: new RegExp(safeTopic, 'i') } });
        }
      }

      if (search && String(search).trim()) {
        const s = escapeRegExp(String(search).trim().slice(0, 100));
        andClauses.push({
          $or: [
            { questionText: { $regex: s, $options: 'i' } },
            { topic: { $regex: s, $options: 'i' } },
            { tags: { $in: [new RegExp(s, 'i')] } },
            { expectedSkills: { $in: [new RegExp(s, 'i')] } },
          ],
        });
      }

      const query = andClauses.length > 1 ? { $and: andClauses } : andClauses[0] || {};
      const parsedLimit = Math.min(Math.max(Number(limit) || 200, 1), 200);
      const parsedPage = Math.max(Number(page) || 1, 1);

      const questions = await InterviewQuestion.find(query)
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit);

      let bookmarkedIds = new Set<string>();
      let questionNotesMap: Record<string, string> = {};
      let practiceCountMap: Record<string, number> = {};
      let lastPracticedMap: Record<string, string> = {};

      if (req.user) {
        const progress = await PracticeProgress.findOne({ userId: req.user.id });
        if (progress) {
          (progress.bookmarkedQuestionIds || []).forEach((id) => bookmarkedIds.add(id.toString()));
          if (progress.questionNotes) {
            questionNotesMap = Object.fromEntries(progress.questionNotes);
          }
        }

        const responses = await InterviewResponse.find({ candidateId: req.user.id });
        for (const r of responses) {
          practiceCountMap[r.questionId] = (practiceCountMap[r.questionId] || 0) + 1;
          if (!lastPracticedMap[r.questionId] || new Date(r.submittedAt) > new Date(lastPracticedMap[r.questionId])) {
            lastPracticedMap[r.questionId] = r.submittedAt.toISOString().split('T')[0];
          }
        }
      }

      let results = questions.map((q) => {
        const json: any = q.toJSON();
        const qId = q._id.toString();
        json.isSaved = bookmarkedIds.has(qId);
        json.userNotes = questionNotesMap[qId] || '';
        json.practiceCount = practiceCountMap[qId] || 0;
        if (lastPracticedMap[qId]) {
          json.lastPracticed = lastPracticedMap[qId];
        }
        return json;
      });

      if (saved === 'true' || typeFilter === 'saved') {
        results = results.filter((q) => q.isSaved);
      }

      sendSuccess(res, results, 'Questions retrieved successfully');
    } catch (error: any) {
      console.error('Fetch questions error:', error);
      sendError(res, 'Failed to fetch questions', 500, 'FETCH_ERROR');
    }
  }

  /**
   * GET /api/questions/:id
   * Retrieves single question details.
   */
  static async getQuestionById(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const qId = String(req.params.id);
      if (!Types.ObjectId.isValid(qId)) {
        sendError(res, 'Invalid question ID format', 400, 'INVALID_ID');
        return;
      }

      const question = await InterviewQuestion.findById(qId);
      if (!question) {
        sendError(res, 'Question not found', 404, 'NOT_FOUND');
        return;
      }

      // Private user-owned questions (custom or resume-grounded) must enforce ownership
      if (question.userId) {
        if (!req.user) {
          sendError(res, 'Authentication required', 401, 'UNAUTHORIZED');
          return;
        }
        if (question.userId.toString() !== req.user.id && req.user.role !== 'admin') {
          sendError(res, 'Access denied. You do not own this question.', 403, 'FORBIDDEN');
          return;
        }
      }

      const json: any = question.toJSON();
      if (req.user) {
        const progress = await PracticeProgress.findOne({ userId: req.user.id });
        if (progress) {
          const bookmarked = (progress.bookmarkedQuestionIds || []).some(
            (id) => id.toString() === question!._id.toString()
          );
          json.isSaved = bookmarked;
          if (progress.questionNotes) {
            const noteText = progress.questionNotes.get(question._id.toString()) || '';
            json.userNotes = noteText;
            json.notes = noteText;
            json.note = noteText;
          }
        }
      }

      sendSuccess(res, json, 'Question retrieved successfully');
    } catch (error: any) {
      sendError(res, 'Failed to fetch question', 500, 'FETCH_ERROR');
    }
  }

  /**
   * POST /api/questions
   * Creates a custom question in the bank for the authenticated user.
   */
  static async createCustomQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const { text, type, category, difficulty, topic, role, tags } = req.body;
      const cat = type || category || 'technical';

      const question = await InterviewQuestion.create({
        userId: req.user.id,
        questionText: text,
        category: cat,
        difficulty: difficulty || 'medium',
        topic: topic || 'Custom',
        role: role || 'General',
        tags: tags && tags.length ? tags : [topic?.toLowerCase() || 'custom'],
        expectedSkills: [topic || 'Engineering'],
        generatedBy: 'curated',
        sourceContext: `Custom Question created by ${req.user.name}`,
      });

      // Automatically bookmark the user's custom question in their PracticeProgress
      await PracticeProgress.findOneAndUpdate(
        { userId: req.user.id },
        { $addToSet: { bookmarkedQuestionIds: question._id } },
        { upsert: true }
      );

      const json: any = question.toJSON();
      json.isSaved = true;

      sendSuccess(res, json, 'Custom question created successfully', 201);
    } catch (error: any) {
      sendError(res, 'Failed to create question', 400, 'CREATE_ERROR');
    }
  }

  /**
   * POST /api/questions/:id/bookmark
   * Toggles bookmark state for the question in PracticeProgress.
   */
  static async toggleBookmark(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const qId = String(req.params.id);
      let progress = await PracticeProgress.findOne({ userId: req.user.id });
      if (!progress) {
        progress = await PracticeProgress.create({
          userId: req.user.id,
          bookmarkedQuestionIds: [],
        });
      }

      const existingIdx = progress.bookmarkedQuestionIds.findIndex((id) => id.toString() === qId);
      let bookmarked = false;

      if (existingIdx >= 0) {
        progress.bookmarkedQuestionIds.splice(existingIdx, 1);
        bookmarked = false;
      } else {
        if (Types.ObjectId.isValid(qId)) {
          progress.bookmarkedQuestionIds.push(new Types.ObjectId(qId) as any);
        }
        bookmarked = true;
      }

      await progress.save();
      sendSuccess(
        res,
        {
          bookmarked,
          isSaved: bookmarked,
          bookmarkedIds: progress.bookmarkedQuestionIds.map((id) => id.toString()),
        },
        bookmarked ? 'Question bookmarked' : 'Bookmark removed'
      );
    } catch (error: any) {
      sendError(res, 'Failed to toggle bookmark', 500, 'BOOKMARK_ERROR');
    }
  }

  /**
   * POST /api/questions/:id/note
   * Saves personal candidate note for a question.
   */
  static async saveQuestionNote(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const qId = String(req.params.id);
      const noteContent = req.body.notes ?? req.body.note ?? '';

      let progress = await PracticeProgress.findOne({ userId: req.user.id });
      if (!progress) {
        progress = await PracticeProgress.create({
          userId: req.user.id,
          questionNotes: new Map(),
        });
      }

      if (!progress.questionNotes) {
        progress.questionNotes = new Map();
      }

      progress.questionNotes.set(qId, noteContent);
      await progress.save();

      sendSuccess(
        res,
        {
          questionId: qId,
          note: noteContent,
          notes: noteContent,
        },
        'Note saved successfully'
      );
    } catch (error: any) {
      sendError(res, 'Failed to save note', 500, 'NOTE_ERROR');
    }
  }

  /**
   * POST /api/questions/:id/evaluate
   * Evaluates practice answer using ConversationalAIService with genuine scoring.
   */
  static async evaluateQuestionAnswer(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const { answer, questionText, targetRole, language } = req.body;
      if (!answer || typeof answer !== 'string' || answer.trim().length < 5) {
        sendError(res, 'Please provide an answer of at least 5 characters for evaluation', 400, 'VALIDATION_ERROR');
        return;
      }

      let qText = questionText || '';
      let category: any = 'technical';
      let difficulty: any = 'medium';
      const qId = String(req.params.id);

      if (Types.ObjectId.isValid(qId)) {
        const question = await InterviewQuestion.findById(qId);
        if (!question) {
          sendError(res, 'Question not found', 404, 'NOT_FOUND');
          return;
        }

        const isPublicCurated = question.generatedBy === 'curated' && !question.userId;
        const isOwner = Boolean(question.userId && question.userId.toString() === req.user.id);
        const isAdmin = req.user.role === 'admin';
        if (!isPublicCurated && !isOwner && !isAdmin) {
          sendError(res, 'Access denied. You do not own this question.', 403, 'FORBIDDEN');
          return;
        }

        qText = question.questionText;
        category = question.category;
        difficulty = question.difficulty;
      } else if (!qText || typeof qText !== 'string' || !qText.trim()) {
        sendError(res, 'Invalid question ID format', 400, 'INVALID_ID');
        return;
      }

      const hasAI = Boolean(env.AI_API_KEY && env.AI_PROVIDER !== 'mock');
      const turnOutput = await ConversationalAIService.evaluateAndRespond({
        candidateAnswer: answer.trim(),
        currentQuestion: qText,
        category,
        difficulty,
        targetRole: targetRole || 'Software Engineer',
        language: language || 'en',
      });

      // Save practice response to MongoDB
      await InterviewResponse.create({
        questionId: qId || `q_${Date.now()}`,
        candidateId: req.user.id,
        answerText: answer.trim(),
        timeSpentSeconds: 60,
        interviewerNotes: turnOutput.evaluation.improvements.join('; '),
        submittedAt: new Date(),
      });

      // Increment today questions in PracticeProgress
      await PracticeProgress.findOneAndUpdate(
        { userId: req.user.id },
        {
          $inc: { 'practiceGoal.completedQuestionsToday': 1 },
          $set: { updatedAt: new Date() },
        },
        { upsert: true }
      );

      const evaluationSource = hasAI ? 'ai' : 'rule-based';
      const keyStrengths = turnOutput.evaluation?.strengths || [];
      const improvements = turnOutput.evaluation?.improvements || [];
      const feedback = `${hasAI ? 'AI Evaluation' : 'Rule-Based Rubric'}: Score ${turnOutput.score}/100. ${turnOutput.interviewerSpokenReply}`;

      sendSuccess(
        res,
        {
          score: turnOutput.score,
          evaluationSource,
          evaluationType: evaluationSource,
          isAiEvaluated: hasAI,
          isSatisfactory: turnOutput.isSatisfactory,
          keyStrengths,
          improvements,
          feedback,
          evaluation: turnOutput.evaluation,
          interviewerSpokenReply: turnOutput.interviewerSpokenReply,
        },
        'Answer evaluated successfully'
      );
    } catch (error: any) {
      console.error('Answer evaluation error:', error);
      sendError(res, 'Failed to evaluate answer', 500, 'EVALUATION_ERROR');
    }
  }

  static async generateResumeQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const resumeIdStr = String(req.params.id);
      if (!Types.ObjectId.isValid(resumeIdStr)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(resumeIdStr);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied.', 403, 'FORBIDDEN');
        return;
      }

      const { targetRole, interviewType, difficulty, questionCount, language } = req.body;

      const questions = await QuestionGeneratorService.generateQuestions({
        userId: req.user.id,
        resume,
        targetRole: targetRole || resume.targetRole,
        interviewType: interviewType || 'technical',
        difficulty: difficulty || 'medium',
        questionCount: questionCount || 5,
        language: language || 'en',
      });

      sendSuccess(
        res,
        questions.map((q) => q.toJSON()),
        'Resume-grounded interview questions generated successfully',
        201
      );
    } catch (error: any) {
      console.error('Question generation error:', error);
      sendError(res, 'Failed to generate questions', 500, 'GENERATION_ERROR');
    }
  }

  static async getResumeQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const resumeIdStr = String(req.params.id);
      if (!Types.ObjectId.isValid(resumeIdStr)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(resumeIdStr);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Strict ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied. You do not own this resume.', 403, 'FORBIDDEN');
        return;
      }

      const questions = await InterviewQuestion.find({
        resumeId: resume._id,
      }).sort({ questionOrder: 1, createdAt: -1 });

      sendSuccess(res, questions.map((q) => q.toJSON()), 'Questions retrieved successfully');
    } catch (error: any) {
      sendError(res, 'Failed to fetch questions', 500, 'RETRIEVE_ERROR');
    }
  }

  static async getSessionQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const sessionIdStr = String(req.params.id);
      if (!Types.ObjectId.isValid(sessionIdStr)) {
        sendError(res, 'Invalid interview session ID format', 400, 'INVALID_ID');
        return;
      }

      const session = await InterviewSession.findById(sessionIdStr).populate('questionIds');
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

      sendSuccess(res, (session.questionIds as any[]).map((q) => (q.toJSON ? q.toJSON() : q)), 'Session questions retrieved');
    } catch (error: any) {
      sendError(res, 'Failed to retrieve session questions', 500, 'RETRIEVE_ERROR');
    }
  }
}
