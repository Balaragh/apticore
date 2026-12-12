import crypto from 'crypto';
import { Types } from 'mongoose';
import { InterviewSession, IInterviewSession } from '../models/InterviewSession';
import { InterviewQuestion } from '../models/InterviewQuestion';
import { InterviewResponse } from '../models/InterviewResponse';
import { InterviewFeedback } from '../models/InterviewFeedback';
import { Resume } from '../models/Resume';
import { Notification } from '../models/Notification';
import { PracticeProgress } from '../models/PracticeProgress';
import { QuestionGeneratorService } from './question-generator.service';
import { ConversationalAIService } from './conversational-ai.service';
import { hashToken } from '../utils/crypto';
import { InterviewType, Difficulty, AuthenticatedUser } from '../types';

export class InterviewService {
  /**
   * Schedules a new live or practice interview session.
   */
  static async scheduleInterview(data: {
    candidateId: string;
    interviewerId?: string;
    title: string;
    role: string;
    type: InterviewType;
    difficulty: Difficulty;
    scheduledFor: Date;
    durationMinutes: number;
    interviewerName?: string;
    interviewerEmail?: string;
    candidateName: string;
    candidateEmail: string;
    meetingNotes?: string;
    resumeId?: string;
    language?: 'en' | 'ta' | 'hi';
    questionCount?: number;
    technologies?: string[];
  }): Promise<IInterviewSession> {
    // Generate distinct, human-friendly room code and cryptographic invitation token
    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const roomCode = `apti-meet-${randomDigits}`;
    const rawInvitationToken = crypto.randomBytes(24).toString('hex');
    const invitationTokenHash = hashToken(rawInvitationToken);

    // Find candidate's resume to ground questions; if explicitly supplied, enforce ownership
    let resume = null;
    if (data.resumeId) {
      if (!Types.ObjectId.isValid(data.resumeId)) {
        throw new Error('INVALID_RESUME_ID');
      }
      const explicitResume = await Resume.findById(data.resumeId);
      if (!explicitResume) {
        throw new Error('RESUME_NOT_FOUND');
      }
      if (explicitResume.userId.toString() !== data.candidateId) {
        throw new Error('ACCESS_DENIED');
      }
      resume = explicitResume;
    }
    if (!resume) {
      resume = await Resume.findOne({ userId: data.candidateId, parsingStatus: 'completed' }).sort({ createdAt: -1 });
    }

    // Generate grounded questions for this interview (using real resume if available, or role/technologies)
    const generated = await QuestionGeneratorService.generateQuestions({
      userId: data.candidateId,
      resume,
      targetRole: data.role,
      interviewType: data.type,
      difficulty: data.difficulty,
      questionCount: data.questionCount || 5,
      language: data.language || 'en',
      technologies: data.technologies || [],
    });
    const questionIds = generated.map((q) => q._id);

    const session = await InterviewSession.create({
      candidateId: data.candidateId,
      interviewerId: data.interviewerId || undefined,
      resumeId: resume?._id || undefined,
      title: data.title,
      jobRole: data.role,
      interviewType: data.type,
      difficulty: data.difficulty,
      scheduledAt: data.scheduledFor,
      durationMinutes: data.durationMinutes || 45,
      status: 'scheduled',
      roomCode,
      invitationTokenHash,
      questionIds,
      interviewerName: data.interviewerName || 'Lead Interviewer',
      interviewerEmail: data.interviewerEmail || '',
      candidateName: data.candidateName,
      candidateEmail: data.candidateEmail,
      meetingNotes: data.meetingNotes || '',
    });

    // Create in-app notification for candidate
    await Notification.create({
      recipientId: data.candidateId,
      type: 'interview_invite',
      title: 'Interview Scheduled',
      message: `Your interview "${data.title}" has been confirmed for ${new Date(data.scheduledFor).toLocaleString()}. Room code: ${roomCode}`,
      relatedResourceId: session._id.toString(),
    });

    return session;
  }

  /**
   * Retrieves an interview session by ID with ownership verification.
   */
  static async getById(sessionId: string, userId?: string, userRole?: string) {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(sessionId);
    const session = isObjectId
      ? await InterviewSession.findById(sessionId).populate('questionIds')
      : await InterviewSession.findOne({ roomCode: sessionId }).populate('questionIds');
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    if (userId) {
      const isCandidate = session.candidateId.toString() === userId;
      const isInterviewer = session.interviewerId?.toString() === userId;
      const isAdmin = userRole === 'admin';
      if (!isCandidate && !isInterviewer && !isAdmin) {
        throw new Error('ACCESS_DENIED');
      }
    }

    return session;
  }

  /**
   * Retrieves an interview by its roomCode with authorization checks.
   */
  static async getByRoomCode(roomCode: string, user?: AuthenticatedUser) {
    const session = await InterviewSession.findOne({ roomCode }).populate('questionIds');
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    if (user) {
      const isCandidate =
        session.candidateId.toString() === user.id ||
        (Boolean(session.candidateEmail) &&
          session.candidateEmail.toLowerCase() === user.email?.toLowerCase());
      const isInterviewer =
        (session.interviewerId && session.interviewerId.toString() === user.id) ||
        (Boolean(session.interviewerEmail) &&
          session.interviewerEmail.toLowerCase() === user.email?.toLowerCase());
      const isAdmin = user.role === 'admin';

      if (!isCandidate && !isInterviewer && !isAdmin) {
        throw new Error('ACCESS_DENIED');
      }
    }

    return session;
  }

  /**
   * Lists upcoming/past interviews for a user (either as candidate or interviewer).
   */
  static async listUserInterviews(userId: string) {
    return InterviewSession.find({
      $or: [{ candidateId: userId }, { interviewerId: userId }],
    })
      .sort({ scheduledAt: -1 })
      .populate('questionIds');
  }

  /**
   * Retrieves saved responses for an interview session with ownership verification.
   */
  static async getSessionResponses(sessionId: string, userId: string, userRole?: string) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new Error('INVALID_ID');
    }
    const session = await InterviewSession.findById(sessionId);
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    const isCandidate = session.candidateId.toString() === userId;
    const isInterviewer = session.interviewerId?.toString() === userId;
    const isAdmin = userRole === 'admin';
    if (!isCandidate && !isInterviewer && !isAdmin) {
      throw new Error('ACCESS_DENIED');
    }

    return InterviewResponse.find({ interviewSessionId: session._id }).sort({ submittedAt: 1 });
  }

  /**
   * Concludes an interview session, evaluates responses, and creates real persisted feedback.
   */
  static async finishInterview(sessionId: string, user: AuthenticatedUser) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new Error('INVALID_ID');
    }
    const session = await InterviewSession.findById(sessionId).populate('questionIds');
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    const isCandidate = session.candidateId.toString() === user.id;
    const isInterviewer = session.interviewerId?.toString() === user.id;
    const isAdmin = user.role === 'admin';
    if (!isCandidate && !isInterviewer && !isAdmin) {
      throw new Error('ACCESS_DENIED');
    }

    // Mark session completed
    session.status = 'completed';
    session.endedAt = new Date();
    await session.save();

    // Check if feedback already exists
    let feedback = await InterviewFeedback.findOne({ interviewSessionId: session._id });
    if (!feedback) {
      // Evaluate actual responses submitted by candidate
      const responses = await InterviewResponse.find({ interviewSessionId: session._id });
      const questions = (session.questionIds as any[]) || [];

      const strengths: string[] = [];
      const improvements: string[] = [];
      let totalScore = 0;
      let evaluatedCount = 0;

      for (const resp of responses) {
        if (resp.answerText && resp.answerText.trim().length >= 5) {
          const matchedQ = questions.find(
            (q) => (q._id ? q._id.toString() : q.id) === resp.questionId || q.questionText === resp.questionId
          );
          const qText = matchedQ ? matchedQ.questionText || matchedQ.text : 'Interview Question';

          try {
            const evalResult = await ConversationalAIService.evaluateAndRespond({
              candidateAnswer: resp.answerText,
              currentQuestion: qText,
              category: session.interviewType,
              difficulty: session.difficulty,
              targetRole: session.jobRole,
            });

            totalScore += evalResult.score;
            evaluatedCount++;
            if (evalResult.evaluation.strengths.length) {
              strengths.push(...evalResult.evaluation.strengths.slice(0, 2));
            }
            if (evalResult.evaluation.improvements.length) {
              improvements.push(...evalResult.evaluation.improvements.slice(0, 2));
            }
          } catch (e) {
            console.warn('Evaluation turn error during finish:', e);
          }
        }
      }

      const avgPercent = evaluatedCount > 0 ? Math.round(totalScore / evaluatedCount) : 0;
      // Convert to 1-5 rating scale
      const rating = evaluatedCount > 0 ? Math.max(1, Math.min(5, Math.round(avgPercent / 20))) : 1;
      const techScore = evaluatedCount > 0 ? Math.max(1, Math.min(5, Math.round((avgPercent + 5) / 20))) : 1;
      const psScore = evaluatedCount > 0 ? Math.max(1, Math.min(5, Math.round((avgPercent - 5) / 20))) : 1;
      const commScore = evaluatedCount > 0 ? Math.max(1, Math.min(5, rating)) : 1;

      const recommendation: 'strong-hire' | 'hire' | 'weak-hire' | 'no-hire' =
        evaluatedCount === 0
          ? 'no-hire'
          : avgPercent >= 85
          ? 'strong-hire'
          : avgPercent >= 70
          ? 'hire'
          : avgPercent >= 50
          ? 'weak-hire'
          : 'no-hire';

      const uniqueStrengths = Array.from(new Set(strengths)).slice(0, 4);
      if (uniqueStrengths.length === 0 && evaluatedCount > 0) {
        uniqueStrengths.push('Completed interview responses within time limits', 'Demonstrated familiarity with target role requirements');
      }

      const uniqueImprovements = Array.from(new Set(improvements)).slice(0, 4);
      if (uniqueImprovements.length === 0) {
        if (evaluatedCount === 0) {
          uniqueImprovements.push('Complete answers to interview questions to receive technical competency scoring');
        } else {
          uniqueImprovements.push('Elaborate with deeper architectural details', 'Provide quantifiable metrics using the STAR method');
        }
      }

      const writtenFeedback =
        evaluatedCount === 0
          ? `Interview session was concluded with 0 of ${questions.length} questions answered. No technical evaluation score could be derived.`
          : `Candidate completed ${evaluatedCount} of ${questions.length} questions for the ${session.jobRole} (${session.interviewType}) mock session. Overall assessment score is ${avgPercent}%.`;

      feedback = await InterviewFeedback.create({
        interviewSessionId: session._id,
        candidateId: session.candidateId,
        interviewerId: session.interviewerId || user._id,
        roomCode: session.roomCode,
        candidateName: session.candidateName,
        interviewerName: session.interviewerName || 'AI Evaluator',
        role: session.jobRole,
        interviewType: session.interviewType,
        technicalKnowledge: techScore,
        problemSolving: psScore,
        communication: commScore,
        overallRating: rating,
        recommendation,
        strengths: uniqueStrengths,
        improvementAreas: uniqueImprovements,
        writtenFeedback,
        confidentialNotes: `Internal record: candidate answered ${evaluatedCount} questions. Session evaluated automatically.`,
        isSubmitted: true,
        submittedAt: new Date(),
      });

      // Increment completed sessions on candidate progress
      await PracticeProgress.findOneAndUpdate(
        { userId: session.candidateId },
        {
          $inc: { completedSessions: 1 },
          $set: { updatedAt: new Date() },
        },
        { upsert: true }
      );
    }

    return { session, feedback };
  }

  /**
   * Deletes an interview session and associated responses & feedback with ownership verification.
   */
  static async deleteInterview(sessionId: string, userId: string, userRole?: string) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new Error('INVALID_ID');
    }
    const session = await InterviewSession.findById(sessionId);
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    const isCandidate = session.candidateId.toString() === userId;
    const isInterviewer = session.interviewerId?.toString() === userId;
    const isAdmin = userRole === 'admin';
    if (!isCandidate && !isInterviewer && !isAdmin) {
      throw new Error('ACCESS_DENIED');
    }

    await InterviewResponse.deleteMany({ interviewSessionId: session._id });
    await InterviewFeedback.deleteMany({ interviewSessionId: session._id });
    await InterviewSession.findByIdAndDelete(session._id);

    return true;
  }

  /**
   * Saves or updates a candidate's answer to an interview question.
   */
  static async saveResponse(data: {
    interviewSessionId: string;
    questionId: string;
    candidateId: string;
    answerText: string;
    timeSpent: number;
    starBreakdown?: any;
    userRole?: string;
  }) {
    if (!Types.ObjectId.isValid(data.interviewSessionId)) {
      throw new Error('INVALID_ID');
    }
    const session = await InterviewSession.findById(data.interviewSessionId);
    if (!session) {
      throw new Error('INTERVIEW_NOT_FOUND');
    }

    const isCandidate = session.candidateId.toString() === data.candidateId;
    const isAdmin = data.userRole === 'admin';
    if (!isCandidate && !isAdmin) {
      throw new Error('ACCESS_DENIED');
    }

    const response = await InterviewResponse.findOneAndUpdate(
      {
        interviewSessionId: data.interviewSessionId,
        questionId: data.questionId,
        candidateId: data.candidateId,
      },
      {
        answerText: data.answerText,
        timeSpentSeconds: data.timeSpent,
        starBreakdown: data.starBreakdown,
        submittedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Update practice progress stats
    await PracticeProgress.findOneAndUpdate(
      { userId: data.candidateId },
      {
        $inc: { 'practiceGoal.completedQuestionsToday': 1 },
        $set: { updatedAt: new Date() },
      },
      { upsert: true }
    );

    return response;
  }
}
