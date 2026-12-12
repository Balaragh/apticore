import { Types } from 'mongoose';
import { InterviewSession } from '../models/InterviewSession';
import { InterviewFeedback } from '../models/InterviewFeedback';
import { InterviewResponse } from '../models/InterviewResponse';
import { PracticeProgress } from '../models/PracticeProgress';
import { AptitudeAttempt } from '../models/AptitudeAttempt';
import { DomainStreak } from '../models/DomainStreak';
import { Resume } from '../models/Resume';

export type AnalyticsRange = '7d' | '30d' | '6m';

function getRangeCutoffDate(range: AnalyticsRange): Date {
  const now = new Date();
  const cutoff = new Date(now);
  if (range === '7d') {
    cutoff.setDate(now.getDate() - 7);
  } else if (range === '6m') {
    cutoff.setMonth(now.getMonth() - 6);
  } else {
    cutoff.setDate(now.getDate() - 30);
  }
  return cutoff;
}

export class AnalyticsService {
  /**
   * Derives real candidate analytics directly from database documents.
   * Never returns mock, fallback, or fabricated statistics.
   */
  static async getUserAnalytics(userId: string, range: AnalyticsRange = '30d') {
    const userObjectId = new Types.ObjectId(userId);
    const rangeCutoff = getRangeCutoffDate(range);

    const [
      sessions,
      feedbacks,
      interviewResponses,
      aptitudeAttempts,
      progress,
      domainStreaks,
      latestResumeDoc,
    ] = await Promise.all([
      InterviewSession.find({ candidateId: userObjectId }),
      InterviewFeedback.find({ candidateId: userObjectId }),
      InterviewResponse.find({ candidateId: userObjectId }).select(
        'interviewSessionId timeSpentSeconds submittedAt createdAt'
      ),
      AptitudeAttempt.find({ userId: userObjectId }).select(
        'timeSpentSeconds practiceDate isCorrect createdAt'
      ),
      PracticeProgress.findOne({ userId: userObjectId }),
      DomainStreak.find({ userId: userObjectId }),
      Resume.findOne({ userId: userObjectId }).sort({ createdAt: -1 }),
    ]);

    const filteredFeedbacks = feedbacks.filter((f) => {
      const d = new Date(f.submittedAt || f.createdAt);
      return d >= rangeCutoff;
    });
    const activeFeedbacks = filteredFeedbacks.length > 0 ? filteredFeedbacks : [];

    // Calculate real averages on overall evaluated sessions
    const computeAverages = (items: typeof feedbacks) => {
      if (items.length === 0) {
        return {
          avgScore: 0,
          avgTech: 0,
          avgProblemSolving: 0,
          avgCommunication: 0,
          improvementRate: null as number | null,
        };
      }
      const sumRating = items.reduce((acc, f) => acc + (f.overallRating || 0), 0);
      const sumTech = items.reduce((acc, f) => acc + (f.technicalKnowledge || 0), 0);
      const sumPS = items.reduce((acc, f) => acc + (f.problemSolving || 0), 0);
      const sumComm = items.reduce((acc, f) => acc + (f.communication || 0), 0);

      let improvementRate: number | null = null;
      if (items.length >= 2) {
        const sorted = [...items].sort(
          (a, b) =>
            new Date(a.submittedAt || a.createdAt).getTime() -
            new Date(b.submittedAt || b.createdAt).getTime()
        );
        const firstScore = Math.round((sorted[0].overallRating || 0) * 20);
        const latestScore = Math.round((sorted[sorted.length - 1].overallRating || 0) * 20);
        if (firstScore > 0) {
          improvementRate = Math.round(((latestScore - firstScore) / firstScore) * 100);
        }
      }

      return {
        avgScore: Math.round((sumRating / items.length) * 20),
        avgTech: Math.round((sumTech / items.length) * 20),
        avgProblemSolving: Math.round((sumPS / items.length) * 20),
        avgCommunication: Math.round((sumComm / items.length) * 20),
        improvementRate,
      };
    };

    const overallMetrics = computeAverages(feedbacks);
    const rangedMetrics = computeAverages(activeFeedbacks);

    const totalInterviews = sessions.length;
    const completedSessions = sessions.filter((s) => s.status === 'completed').length;

    // Genuine tracked practice duration in minutes from actual responses & aptitude attempts
    const interviewSeconds = interviewResponses.reduce(
      (acc, r) => acc + (Number(r.timeSpentSeconds) || 0),
      0
    );
    const aptitudeSeconds = aptitudeAttempts.reduce(
      (acc, a) => acc + (Number(a.timeSpentSeconds) || 0),
      0
    );
    const totalPracticeMinutes = Math.round((interviewSeconds + aptitudeSeconds) / 60);

    const questionsAnswered = interviewResponses.length + aptitudeAttempts.length;

    const maxDomainStreak = domainStreaks.reduce(
      (max, s) => Math.max(max, s.currentStreak || 0),
      0
    );
    const streakDays = Math.max(progress?.streakDays || 0, maxDomainStreak);
    const goal = {
      targetQuestions: progress?.practiceGoal?.targetQuestions ?? 5,
      targetMinutes: progress?.practiceGoal?.targetMinutes ?? 30,
    };

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayAptitudeCount = aptitudeAttempts.filter((a) => a.practiceDate === todayStr).length;
    const todayInterviewRespCount = interviewResponses.filter(
      (r) => new Date(r.submittedAt || r.createdAt).toISOString().slice(0, 10) === todayStr
    ).length;

    const feedbackMap = new Map<string, number>();
    feedbacks.forEach((f) => {
      if (f.interviewSessionId) {
        feedbackMap.set(f.interviewSessionId.toString(), Math.round((f.overallRating || 0) * 20));
      }
    });

    const sortedSessions = [...sessions].sort(
      (a, b) =>
        new Date(b.scheduledAt || b.createdAt).getTime() -
        new Date(a.scheduledAt || a.createdAt).getTime()
    );

    const rangedSessions = sortedSessions.filter(
      (s) => new Date(s.scheduledAt || s.createdAt) >= rangeCutoff
    );

    const mapSessionSummary = (s: (typeof sessions)[number]) => ({
      id: s._id.toString(),
      role: s.jobRole,
      type: s.interviewType,
      score: feedbackMap.get(s._id.toString()) ?? null,
      date: (s.scheduledAt || s.createdAt).toISOString(),
      questionCount: s.questionIds?.length || 0,
      status: s.status,
    });

    const recentSessions = sortedSessions.slice(0, 8).map(mapSessionSummary);
    const rangedRecentSessions = rangedSessions.map(mapSessionSummary);

    const topicSource = activeFeedbacks.length > 0 ? rangedMetrics : overallMetrics;
    const topicSessionCount =
      activeFeedbacks.length > 0 ? activeFeedbacks.length : feedbacks.length;

    const topicScores =
      topicSessionCount > 0
        ? [
            { topic: 'Technical Accuracy', score: topicSource.avgTech, sessions: topicSessionCount },
            { topic: 'Problem Solving', score: topicSource.avgProblemSolving, sessions: topicSessionCount },
            { topic: 'Communication', score: topicSource.avgCommunication, sessions: topicSessionCount },
          ]
        : [];

    const latestResume = latestResumeDoc
      ? {
          id: latestResumeDoc._id.toString(),
          originalFilename: latestResumeDoc.originalFilename,
          targetRole: latestResumeDoc.targetRole,
          atsScore: latestResumeDoc.overallScore || 0,
          parsingStatus: latestResumeDoc.parsingStatus,
          extractedSkillsCount: latestResumeDoc.parsedSkills?.length || 0,
          missingKeywords: [] as string[],
          createdAt: latestResumeDoc.createdAt.toISOString(),
        }
      : null;

    return {
      range,
      stats: {
        totalInterviews,
        completedSessions,
        evaluatedSessions: feedbacks.length,
        avgScore: overallMetrics.avgScore,
        practiceStreak: streakDays,
        questionsAnswered,
        todayQuestionsCompleted: todayAptitudeCount + todayInterviewRespCount,
        totalPracticeMinutes,
        improvementRate: overallMetrics.improvementRate ?? 0,
        hasEnoughForTrend: feedbacks.length >= 2,
      },
      topicScores,
      recentSessions,
      rangedSessions: rangedRecentSessions,
      sessionScores: Object.fromEntries(feedbackMap),
      goal,
      latestResume,
      progress: {
        targetRole: progress?.targetRole || '',
        preferredInterviewType: progress?.preferredInterviewType || 'technical',
        completedCourseLessons: progress?.completedCourseLessons || [],
        bookmarkedCourseIds: progress?.bookmarkedCourseIds || [],
        resumeChecklistDoneIds: progress?.resumeChecklistDoneIds || [],
        learningRoadmap: progress?.learningRoadmap || [],
      },
    };
  }

  /**
   * Returns authenticated user's persisted practice progress & preferences.
   */
  static async getUserProgress(userId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const doc = await PracticeProgress.findOne({ userId: userObjectId });

    if (!doc) {
      return {
        targetRole: '',
        preferredInterviewType: 'technical' as const,
        practiceGoal: { targetQuestions: 5, targetMinutes: 30, streakDays: 0 },
        completedSessions: 0,
        completedCourseLessons: [] as string[],
        bookmarkedCourseIds: [] as string[],
        resumeChecklistDoneIds: [] as string[],
        learningRoadmap: [] as Array<{
          id: string;
          title: string;
          description: string;
          status: 'completed' | 'in-progress' | 'available' | 'locked';
          category: string;
          estimatedHours: number;
        }>,
        streakDays: 0,
      };
    }

    return doc.toJSON();
  }

  /**
   * Updates authenticated user's persisted practice goal, courses, roadmap, or checklist.
   */
  static async updateUserProgress(
    userId: string,
    updates: {
      targetRole?: string;
      preferredInterviewType?: 'technical' | 'behavioral' | 'system-design' | 'mixed' | 'hr';
      practiceGoal?: { targetQuestions: number; targetMinutes: number };
      completedCourseLessons?: string[];
      bookmarkedCourseIds?: string[];
      resumeChecklistDoneIds?: string[];
      learningRoadmap?: Array<{
        id: string;
        title: string;
        description: string;
        status: 'completed' | 'in-progress' | 'available' | 'locked';
        category: string;
        estimatedHours: number;
      }>;
    }
  ) {
    const userObjectId = new Types.ObjectId(userId);
    const setFields: Record<string, any> = { updatedAt: new Date() };

    if (updates.targetRole !== undefined) {
      setFields.targetRole = updates.targetRole.trim();
    }
    if (updates.preferredInterviewType !== undefined) {
      setFields.preferredInterviewType = updates.preferredInterviewType;
    }
    if (updates.practiceGoal !== undefined) {
      setFields['practiceGoal.targetQuestions'] = updates.practiceGoal.targetQuestions;
      setFields['practiceGoal.targetMinutes'] = updates.practiceGoal.targetMinutes;
    }
    if (updates.completedCourseLessons !== undefined) {
      setFields.completedCourseLessons = updates.completedCourseLessons;
    }
    if (updates.bookmarkedCourseIds !== undefined) {
      setFields.bookmarkedCourseIds = updates.bookmarkedCourseIds;
    }
    if (updates.resumeChecklistDoneIds !== undefined) {
      setFields.resumeChecklistDoneIds = updates.resumeChecklistDoneIds;
    }
    if (updates.learningRoadmap !== undefined) {
      setFields.learningRoadmap = updates.learningRoadmap;
    }

    const updated = await PracticeProgress.findOneAndUpdate(
      { userId: userObjectId },
      { $set: setFields },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return updated.toJSON();
  }
}
