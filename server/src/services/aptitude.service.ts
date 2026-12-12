import { Types } from 'mongoose';
import {
  AptitudeQuestion,
  IAptitudeQuestion,
  AptitudeDomain,
  AptitudeDifficulty,
} from '../models/AptitudeQuestion';
import { AptitudeAttempt } from '../models/AptitudeAttempt';
import { DomainStreak, IDomainStreak } from '../models/DomainStreak';
import { AptitudeSession, IAptitudeSession } from '../models/AptitudeSession';
import { AptitudeReservation } from '../models/AptitudeReservation';
import { PracticeProgress } from '../models/PracticeProgress';
import { VERIFIED_APTITUDE_SEED_BANK } from './aptitude-bank.data';

export const ALL_APTITUDE_DOMAINS: AptitudeDomain[] = [
  'Quantitative Aptitude',
  'Logical Reasoning',
  'Verbal Ability',
  'Data Interpretation',
  'Programming Fundamentals',
  'Technical MCQs',
];

export interface QuestionSubmissionItem {
  questionId: string;
  selectedOption: number;
  timeSpentSeconds?: number;
}

export interface PracticeSessionResult {
  domain: string;
  totalAnswered: number;
  correctCount: number;
  percentage: number;
  dailyGoalAchieved: boolean;
  streak: {
    currentStreak: number;
    longestStreak: number;
    todayQuestionsCompleted: number;
    dailyGoal: number;
    lastPracticeDate: string | null;
    isStreakExtendedToday: boolean;
  };
  results: Array<{
    questionId: string;
    canonicalId: string;
    question: string;
    options: string[];
    selectedOption: number;
    correctIndex: number;
    isCorrect: boolean;
    explanation: string;
    topic: string;
    difficulty: string;
  }>;
}

export class AptitudeService {
  /**
   * Helper: Get YYYY-MM-DD for a Date in a specific timezone
   */
  public static getDateInTimezone(
    date: Date = new Date(),
    timezone: string = 'Asia/Kolkata'
  ): string {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      return formatter.format(date); // e.g. "2026-10-21"
    } catch {
      return date.toISOString().split('T')[0];
    }
  }

  /**
   * Helper: Get previous calendar day YYYY-MM-DD from given date string
   */
  public static getYesterdayDateString(dateStr: string): string {
    const [year, month, day] = dateStr.split('-').map(Number);
    const d = new Date(Date.UTC(year, month - 1, day));
    d.setUTCDate(d.getUTCDate() - 1);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dt = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${dt}`;
  }

  /**
   * Helper: Get next calendar day YYYY-MM-DD from given date string
   */
  public static getNextDateString(dateStr: string): string {
    const [year, month, day] = dateStr.split('-').map(Number);
    const d = new Date(Date.UTC(year, month - 1, day));
    d.setUTCDate(d.getUTCDate() + 1);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dt = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${dt}`;
  }

  /**
   * Ensures verified question bank is seeded in MongoDB
   */
  public static async seedVerifiedQuestions(): Promise<number> {
    const count = await AptitudeQuestion.countDocuments();
    if (count >= VERIFIED_APTITUDE_SEED_BANK.length) {
      return count;
    }

    const operations = VERIFIED_APTITUDE_SEED_BANK.map((item) => ({
      updateOne: {
        filter: { canonicalId: item.canonicalId },
        update: {
          $setOnInsert: {
            canonicalId: item.canonicalId,
            domain: item.domain,
            topic: item.topic,
            difficulty: item.difficulty,
            question: item.question,
            options: item.options,
            correctIndex: item.correctIndex,
            explanation: item.explanation,
            verified: true,
            source: 'curated' as const,
          },
        },
        upsert: true,
      },
    }));

    if (operations.length > 0) {
      await AptitudeQuestion.bulkWrite(operations as any, { ordered: false });
    }

    return await AptitudeQuestion.countDocuments();
  }

  /**
   * Retrieve domain summary cards and streak tracking for user
   */
  public static async getDomainSummary(
    userId: Types.ObjectId,
    timezone: string = 'Asia/Kolkata'
  ) {
    await this.seedVerifiedQuestions();
    const today = this.getDateInTimezone(new Date(), timezone);
    const yesterday = this.getYesterdayDateString(today);

    // Fetch all domain streaks for user
    const streaks = await DomainStreak.find({ userId });
    const streakMap = new Map<string, IDomainStreak>();
    streaks.forEach((s) => streakMap.set(s.domain, s));

    // Also count total verified questions available per domain
    const domainCounts = await AptitudeQuestion.aggregate([
      { $group: { _id: '$domain', total: { $sum: 1 } } },
    ]);
    const totalMap = new Map<string, number>();
    domainCounts.forEach((d) => totalMap.set(d._id, d.total));

    // Also count answered questions per domain for this user
    const answeredCounts = await AptitudeAttempt.aggregate([
      { $match: { userId } },
      { $group: { _id: '$domain', answered: { $sum: 1 } } },
    ]);
    const userAnsMap = new Map<string, number>();
    answeredCounts.forEach((a) => userAnsMap.set(a._id, a.answered));

    const domainSummaries = ALL_APTITUDE_DOMAINS.map((domain) => {
      const streakDoc = streakMap.get(domain);
      const totalAvailable = totalMap.get(domain) || 0;
      const totalAnswered = userAnsMap.get(domain) || 0;
      const remainingQuestions = Math.max(0, totalAvailable - totalAnswered);

      // Streak status check
      const currentStreak = streakDoc?.currentStreak || 0;
      const longestStreak = streakDoc?.longestStreak || 0;
      const lastPracticeDate = streakDoc?.lastPracticeDate || null;
      const dailyGoal = streakDoc?.dailyGoal || 5;
      const todayQuestions = streakDoc?.todayQuestionsCompleted || 0;
      const isCompletedToday = lastPracticeDate === today && todayQuestions >= 1;

      // If user missed yesterday and didn't practice today, active streak for display is 0
      const isStreakAtRisk = lastPracticeDate !== null && lastPracticeDate < yesterday;

      const accuracy =
        streakDoc && streakDoc.totalQuestionsCompleted > 0
          ? Math.round((streakDoc.totalCorrectAnswers / streakDoc.totalQuestionsCompleted) * 100)
          : 0;

      return {
        domain,
        currentStreak: isStreakAtRisk && !isCompletedToday ? 0 : currentStreak,
        storedStreak: currentStreak,
        longestStreak,
        lastPracticeDate,
        dailyGoal,
        todayQuestionsCompleted: todayQuestions,
        isCompletedToday,
        isStreakAtRisk,
        totalAvailable,
        totalAnswered,
        remainingQuestions,
        accuracy,
        practiceDates: streakDoc?.practiceDates || [],
      };
    });

    return {
      today,
      timezone,
      domains: domainSummaries,
    };
  }

  /**
   * Update or initialize streak upon a qualifying activity (e.g. submitting an answer).
   * Rules:
   * 1. Submitting at least one answer in a day counts as a practice day.
   * 2. Practising again on the same calendar day is idempotent (does NOT increment streak).
   * 3. Practising on consecutive calendar days increments streak by 1.
   * 4. Missing a day resets the current streak to 1 on the next qualifying activity.
   * 5. Longest streak is preserved and never decreases.
   */
  public static async updateStreakOnQualifyingActivity(params: {
    userId: Types.ObjectId;
    domain: AptitudeDomain;
    timezone?: string;
    dateOverride?: string;
  }): Promise<{
    streakDoc: IDomainStreak;
    isStreakExtendedToday: boolean;
  }> {
    const { userId, domain } = params;
    const timezone = params.timezone || 'Asia/Kolkata';
    const today = params.dateOverride || this.getDateInTimezone(new Date(), timezone);
    const yesterday = this.getYesterdayDateString(today);

    let streakDoc = await DomainStreak.findOne({ userId, domain });
    if (!streakDoc) {
      streakDoc = new DomainStreak({
        userId,
        domain,
        currentStreak: 0,
        longestStreak: 0,
        lastPracticeDate: null,
        dailyGoal: 5,
        todayQuestionsCompleted: 0,
        todayCorrectAnswers: 0,
        totalQuestionsCompleted: 0,
        totalCorrectAnswers: 0,
        practiceDates: [],
        timezone,
      });
    }

    const previousLastDate = streakDoc.lastPracticeDate;
    let isStreakExtendedToday = false;

    if (previousLastDate === today) {
      // Same day practice: idempotent, streak count does not change
      isStreakExtendedToday = false;
    } else if (previousLastDate === yesterday) {
      // Consecutive calendar day!
      streakDoc.currentStreak += 1;
      if (streakDoc.currentStreak > streakDoc.longestStreak) {
        streakDoc.longestStreak = streakDoc.currentStreak;
      }
      streakDoc.lastPracticeDate = today;
      if (!streakDoc.practiceDates.includes(today)) {
        streakDoc.practiceDates.push(today);
      }
      isStreakExtendedToday = true;
    } else {
      // Missed a day or first time practicing ever
      streakDoc.currentStreak = 1;
      if (streakDoc.longestStreak === 0) {
        streakDoc.longestStreak = 1;
      }
      streakDoc.lastPracticeDate = today;
      if (!streakDoc.practiceDates.includes(today)) {
        streakDoc.practiceDates.push(today);
      }
      isStreakExtendedToday = true;
    }

    // Update practice stats
    const todayAttempts = await AptitudeAttempt.countDocuments({
      userId,
      domain,
      practiceDate: today,
    });
    const todayCorrect = await AptitudeAttempt.countDocuments({
      userId,
      domain,
      practiceDate: today,
      isCorrect: true,
    });
    const totalAttempts = await AptitudeAttempt.countDocuments({ userId, domain });
    const totalCorrect = await AptitudeAttempt.countDocuments({ userId, domain, isCorrect: true });

    streakDoc.todayQuestionsCompleted = todayAttempts;
    streakDoc.todayCorrectAnswers = todayCorrect;
    streakDoc.totalQuestionsCompleted = totalAttempts;
    streakDoc.totalCorrectAnswers = totalCorrect;
    streakDoc.timezone = timezone;

    await streakDoc.save();

    // Also synchronize global PracticeProgress streakDays for dashboard
    try {
      const allUserStreaks = await DomainStreak.find({ userId });
      const maxStreak = Math.max(0, ...allUserStreaks.map((s) => s.currentStreak));
      await PracticeProgress.findOneAndUpdate(
        { userId },
        { $set: { streakDays: maxStreak } },
        { upsert: true }
      );
    } catch {
      // Non-fatal
    }

    return { streakDoc, isStreakExtendedToday };
  }

  /**
   * Get un-answered questions for a specific domain, difficulty, and count (standalone legacy support)
   */
  public static async getQuestionsForPractice(params: {
    userId: Types.ObjectId;
    domain: AptitudeDomain;
    difficulty?: string;
    count?: number;
  }): Promise<{
    domain: AptitudeDomain;
    difficulty: string;
    questions: Array<{
      id: string;
      canonicalId: string;
      domain: string;
      topic: string;
      difficulty: string;
      question: string;
      options: string[];
    }>;
    totalRemainingInDomain: number;
    exhausted: boolean;
    message?: string;
  }> {
    const res = await this.startPracticeSession({
      userId: params.userId,
      domain: params.domain,
      difficulty: params.difficulty,
      questionCount: params.count,
    });
    return {
      domain: params.domain,
      difficulty: params.difficulty || 'All',
      questions: res.questions,
      totalRemainingInDomain: res.totalRemainingInDomain,
      exhausted: res.exhausted,
      message: res.message,
    };
  }

  /**
   * Start a new practice session:
   * - Strictly excludes questions previously answered by user in domain (unless isReviewMode is true)
   * - Prevents race conditions with other in_progress sessions
   * - Returns sanitized questions (no correctIndex or explanation leaked)
   * - Saves AptitudeSession with status 'in_progress'
   */
  public static async startPracticeSession(params: {
    userId: Types.ObjectId;
    domain: AptitudeDomain;
    difficulty?: string;
    questionCount?: number;
    isReviewMode?: boolean;
    timezone?: string;
    dateOverride?: string;
  }): Promise<{
    session: IAptitudeSession | null;
    questions: Array<{
      id: string;
      canonicalId: string;
      domain: string;
      topic: string;
      difficulty: string;
      question: string;
      options: string[];
    }>;
    totalRemainingInDomain: number;
    exhausted: boolean;
    isReviewMode: boolean;
    message?: string;
  }> {
    await this.seedVerifiedQuestions();

    const { userId, domain } = params;
    const count = Math.min(Math.max(params.questionCount || 5, 1), 30);
    const difficulty: string = params.difficulty || 'All';
    const isReviewMode = !!params.isReviewMode;
    const timezone = params.timezone || 'Asia/Kolkata';
    const practiceDate = params.dateOverride || this.getDateInTimezone(new Date(), timezone);

    // 1. Housekeeping: clean up expired reservations and recover stale sessions
    const now = new Date();
    const staleThreshold = new Date(Date.now() - 2 * 60 * 60 * 1000); // 2 hours
    await AptitudeReservation.deleteMany({
      userId,
      $or: [{ expiresAt: { $lt: now } }, { reservedAt: { $lt: staleThreshold } }],
    });

    const staleSessions = await AptitudeSession.find({
      userId,
      status: 'in_progress',
      startedAt: { $lt: staleThreshold },
    }).lean();
    if (staleSessions.length > 0) {
      const staleIds = staleSessions.map((s) => s._id);
      await AptitudeSession.updateMany(
        { _id: { $in: staleIds } },
        { $set: { status: 'abandoned' } }
      );
      await AptitudeReservation.deleteMany({ sessionId: { $in: staleIds } });
    }

    // 2. Fetch answered question IDs for this user & domain
    const answeredAttempts = await AptitudeAttempt.find(
      { userId, domain },
      { questionId: 1, _id: 0 }
    ).lean();
    const answeredQuestionIds = answeredAttempts.map((a) => a.questionId.toString());

    // 3. Fetch active reservations & active session questions
    const activeReservations = await AptitudeReservation.find(
      { userId, domain },
      { questionId: 1, _id: 0 }
    ).lean();
    const activeReservedQuestionIds = activeReservations.map((r) => r.questionId.toString());

    const activeSessions = await AptitudeSession.find(
      { userId, domain, status: 'in_progress' },
      { questionIds: 1 }
    ).lean();
    const activeSessionQuestionIds = activeSessions.flatMap((s) =>
      s.questionIds.map((id) => id.toString())
    );

    const excludedIds = Array.from(
      new Set([
        ...answeredQuestionIds,
        ...activeReservedQuestionIds,
        ...activeSessionQuestionIds,
      ])
    ).map((id) => new Types.ObjectId(id));

    let candidates: any[] = [];

    if (!isReviewMode) {
      // Normal practice: MUST exclude all answered and reserved/in-progress questions
      const baseFilter: any = {
        domain,
        _id: { $nin: excludedIds },
      };

      let query = { ...baseFilter };
      if (difficulty !== 'All') {
        query.difficulty = difficulty;
      }

      candidates = await AptitudeQuestion.find(query).lean();

      // Fallback if specific difficulty has fewer questions than requested
      if (candidates.length < count && difficulty !== 'All') {
        candidates = await AptitudeQuestion.find(baseFilter).lean();
      }

      const totalRemaining = await AptitudeQuestion.countDocuments({
        domain,
        _id: { $nin: answeredQuestionIds.map((id) => new Types.ObjectId(id)) },
      });

      if (candidates.length === 0) {
        return {
          session: null,
          questions: [],
          totalRemainingInDomain: totalRemaining,
          exhausted: true,
          isReviewMode: false,
          message: `You have completed all available questions in ${domain}! You can review previously answered questions or reset your domain history to practice again.`,
        };
      }
    } else {
      // Review Mode: User explicitly requested review of previously answered / existing questions
      const reviewFilter: any = { domain };
      if (difficulty !== 'All') {
        reviewFilter.difficulty = difficulty;
      }
      candidates = await AptitudeQuestion.find(reviewFilter).lean();
      if (candidates.length === 0) {
        candidates = await AptitudeQuestion.find({ domain }).lean();
      }
    }

    // 4. Shuffle candidate questions and perform atomic reservation
    const shuffled = [...candidates].sort(() => 0.5 - Math.random());
    const newSessionId = new Types.ObjectId();
    const allocatedQuestions: any[] = [];
    const reservationExpiry = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours

    if (!isReviewMode) {
      // Concurrency protection: Try to reserve unseen candidate questions atomically in MongoDB.
      // Unique compound index on { userId: 1, questionId: 1 } ensures that even if two requests
      // arrive at the exact same millisecond across multiple processes, only one can reserve
      // each question. Any collision throws duplicate key error (code 11000), which is caught
      // to seamlessly proceed to the next available unseen candidate.
      for (const candidate of shuffled) {
        if (allocatedQuestions.length >= count) break;
        try {
          await AptitudeReservation.create({
            userId,
            domain,
            questionId: candidate._id,
            sessionId: newSessionId,
            reservedAt: new Date(),
            expiresAt: reservationExpiry,
          });
          allocatedQuestions.push(candidate);
        } catch (err: any) {
          if (err.code === 11000 || (err.message && err.message.includes('E11000'))) {
            // Collision with concurrent request: question already reserved, pick next candidate
            continue;
          }
          await AptitudeReservation.deleteMany({ sessionId: newSessionId });
          throw err;
        }
      }

      if (allocatedQuestions.length === 0) {
        const totalRemaining = await AptitudeQuestion.countDocuments({
          domain,
          _id: { $nin: answeredQuestionIds.map((id) => new Types.ObjectId(id)) },
        });
        return {
          session: null,
          questions: [],
          totalRemainingInDomain: totalRemaining,
          exhausted: true,
          isReviewMode: false,
          message: `You have completed all available questions in ${domain}! You can review previously answered questions or reset your domain history to practice again.`,
        };
      }
    } else {
      allocatedQuestions.push(...shuffled.slice(0, count));
    }

    const selectedIds = allocatedQuestions.map((q) => q._id);

    // 5. Create in-progress session in MongoDB
    const session = new AptitudeSession({
      _id: newSessionId,
      userId,
      domain,
      difficulty,
      questionCount: allocatedQuestions.length,
      questionIds: selectedIds,
      status: 'in_progress',
      currentQuestionIndex: 0,
      responses: [],
      score: 0,
      accuracy: 0,
      isReviewMode,
      startedAt: new Date(),
      timezone,
      practiceDate,
    });

    try {
      await session.save();
    } catch (saveErr) {
      if (!isReviewMode) {
        await AptitudeReservation.deleteMany({ sessionId: newSessionId });
      }
      throw saveErr;
    }

    // 6. Sanitize questions: strip correctIndex and explanation
    const sanitizedQuestions = allocatedQuestions.map((q) => ({
      id: q._id.toString(),
      canonicalId: q.canonicalId,
      domain: q.domain,
      topic: q.topic,
      difficulty: q.difficulty,
      question: q.question,
      options: q.options,
    }));

    const totalRemaining = isReviewMode
      ? 0
      : await AptitudeQuestion.countDocuments({
          domain,
          _id: { $nin: answeredQuestionIds.map((id) => new Types.ObjectId(id)) },
        });

    return {
      session,
      questions: sanitizedQuestions,
      totalRemainingInDomain: totalRemaining,
      exhausted: false,
      isReviewMode,
    };
  }

  /**
   * Submit an answer for a specific question within an active session
   * - Enforces object-level authorization (rejects cross-user access)
   * - Rejects submissions on completed or abandoned sessions
   * - Validates that question belongs to the session
   * - Idempotent for duplicate submissions (does not double score or double count)
   * - Grades server-side
   * - Updates daily streak upon qualifying activity
   */
  public static async submitSessionAnswer(params: {
    userId: Types.ObjectId;
    sessionId: string;
    questionId: string;
    selectedOption: number;
    timeSpentSeconds?: number;
    timezone?: string;
    dateOverride?: string;
  }): Promise<{
    sessionId: string;
    questionId: string;
    canonicalId: string;
    selectedOption: number;
    correctIndex: number;
    isCorrect: boolean;
    explanation: string;
    currentScore: number;
    accuracy: number;
    currentQuestionIndex: number;
    totalQuestions: number;
    isCompleted: boolean;
    streak: {
      currentStreak: number;
      longestStreak: number;
      isStreakExtendedToday: boolean;
    };
  }> {
    if (!Types.ObjectId.isValid(params.sessionId)) {
      const err: any = new Error('Invalid session ID format.');
      err.statusCode = 400;
      throw err;
    }

    const session = await AptitudeSession.findById(params.sessionId);
    if (!session) {
      const err: any = new Error('Practice session not found.');
      err.statusCode = 404;
      throw err;
    }

    // Enforce object-level authorization
    if (session.userId.toString() !== params.userId.toString()) {
      const err: any = new Error('Unauthorized to submit answers for this session.');
      err.statusCode = 403;
      throw err;
    }

    // Enforce session status
    if (session.status !== 'in_progress') {
      const err: any = new Error(`Cannot submit answers: session is already ${session.status}.`);
      err.statusCode = 400;
      throw err;
    }

    // Verify question is assigned to this session
    const qObjectId = new Types.ObjectId(params.questionId);
    const isQuestionInSession = session.questionIds.some((id) => id.toString() === params.questionId);
    if (!isQuestionInSession) {
      const err: any = new Error('Question is not part of this practice session.');
      err.statusCode = 400;
      throw err;
    }

    // Fetch the question to get the correct answer and explanation
    const questionDoc = await AptitudeQuestion.findById(qObjectId);
    if (!questionDoc) {
      throw new Error('Question not found in question bank.');
    }

    const isCorrect = params.selectedOption === questionDoc.correctIndex;
    const timezone = params.timezone || session.timezone || 'Asia/Kolkata';
    const today = params.dateOverride || session.practiceDate || this.getDateInTimezone(new Date(), timezone);

    // Check for duplicate submission (idempotency)
    const existingResponseIndex = session.responses.findIndex(
      (r) => r.questionId.toString() === params.questionId
    );

    if (existingResponseIndex !== -1) {
      // Already answered this question in this session: return existing result idempotently
      const existingResp = session.responses[existingResponseIndex];
      const streakRecord = await DomainStreak.findOne({ userId: params.userId, domain: session.domain });
      return {
        sessionId: session._id.toString(),
        questionId: questionDoc._id.toString(),
        canonicalId: questionDoc.canonicalId,
        selectedOption: existingResp.selectedOption,
        correctIndex: questionDoc.correctIndex,
        isCorrect: existingResp.isCorrect,
        explanation: questionDoc.explanation,
        currentScore: session.score,
        accuracy: session.accuracy,
        currentQuestionIndex: session.currentQuestionIndex,
        totalQuestions: session.questionIds.length,
        isCompleted: (session.status as string) === 'completed',
        streak: {
          currentStreak: streakRecord?.currentStreak || 0,
          longestStreak: streakRecord?.longestStreak || 0,
          isStreakExtendedToday: false,
        },
      };
    }

    // Record response on session
    session.responses.push({
      questionId: qObjectId,
      canonicalId: questionDoc.canonicalId,
      selectedOption: params.selectedOption,
      isCorrect,
      timeSpentSeconds: params.timeSpentSeconds || 0,
      submittedAt: new Date(),
    });

    if (isCorrect) {
      session.score += 1;
    }
    session.accuracy = Math.round((session.score / session.responses.length) * 100);
    session.currentQuestionIndex = session.responses.length;

    // Check if all questions have been answered
    const isCompleted = session.responses.length >= session.questionIds.length;
    if (isCompleted) {
      session.status = 'completed';
      session.completedAt = new Date();
      // Release active reservations since all questions have been recorded as attempts
      await AptitudeReservation.deleteMany({ sessionId: session._id });
    }

    // Persist attempt in AptitudeAttempt (guarantees question is marked as answered)
    await AptitudeAttempt.findOneAndUpdate(
      { userId: params.userId, questionId: qObjectId },
      {
        $set: {
          selectedOption: params.selectedOption,
          isCorrect,
          timeSpentSeconds: params.timeSpentSeconds || 0,
          practiceDate: today,
        },
        $setOnInsert: {
          userId: params.userId,
          questionId: qObjectId,
          canonicalId: questionDoc.canonicalId,
          domain: session.domain,
        },
      },
      { upsert: true, new: true }
    );

    // Qualifying activity: update streak in MongoDB
    const { streakDoc, isStreakExtendedToday } = await this.updateStreakOnQualifyingActivity({
      userId: params.userId,
      domain: session.domain,
      timezone,
      dateOverride: today,
    });

    await session.save();

    return {
      sessionId: session._id.toString(),
      questionId: questionDoc._id.toString(),
      canonicalId: questionDoc.canonicalId,
      selectedOption: params.selectedOption,
      correctIndex: questionDoc.correctIndex,
      isCorrect,
      explanation: questionDoc.explanation,
      currentScore: session.score,
      accuracy: session.accuracy,
      currentQuestionIndex: session.currentQuestionIndex,
      totalQuestions: session.questionIds.length,
      isCompleted,
      streak: {
        currentStreak: streakDoc.currentStreak,
        longestStreak: streakDoc.longestStreak,
        isStreakExtendedToday,
      },
    };
  }

  /**
   * Finish or retrieve completed session results:
   * - Marks session as 'completed'
   * - Aggregates topics, score, accuracy, and next recommended topics
   * - Returns complete review of questions and explanations
   */
  public static async finishPracticeSession(params: {
    userId: Types.ObjectId;
    sessionId: string;
  }): Promise<{
    session: IAptitudeSession;
    summary: {
      totalQuestions: number;
      attemptedCount: number;
      correctCount: number;
      incorrectCount: number;
      accuracy: number;
      score: number;
      totalTimeSeconds: number;
      domain: string;
      difficulty: string;
      topicBreakdown: Array<{
        topic: string;
        total: number;
        correct: number;
        accuracy: number;
      }>;
      recommendations: string[];
    };
    review: Array<{
      questionId: string;
      canonicalId: string;
      question: string;
      options: string[];
      selectedOption: number;
      correctIndex: number;
      isCorrect: boolean;
      explanation: string;
      topic: string;
      difficulty: string;
    }>;
  }> {
    if (!Types.ObjectId.isValid(params.sessionId)) {
      const err: any = new Error('Invalid session ID format.');
      err.statusCode = 400;
      throw err;
    }

    const session = await AptitudeSession.findById(params.sessionId);
    if (!session) {
      const err: any = new Error('Practice session not found.');
      err.statusCode = 404;
      throw err;
    }

    // Enforce object-level authorization
    if (session.userId.toString() !== params.userId.toString()) {
      const err: any = new Error('Unauthorized to access this session.');
      err.statusCode = 403;
      throw err;
    }

    if (session.status === 'in_progress') {
      session.status = 'completed';
      session.completedAt = new Date();
      await session.save();
      // Release active reservations for this session
      await AptitudeReservation.deleteMany({ sessionId: session._id });
    }

    // Fetch questions to assemble review payload
    const questionDocs = await AptitudeQuestion.find({
      _id: { $in: session.questionIds },
    });
    const questionMap = new Map<string, IAptitudeQuestion>();
    questionDocs.forEach((q) => questionMap.set(q._id.toString(), q));

    const responseMap = new Map<string, any>();
    session.responses.forEach((r) => responseMap.set(r.questionId.toString(), r));

    const review: any[] = [];
    const topicStats: Record<string, { total: number; correct: number }> = {};
    let totalTime = 0;

    for (const qId of session.questionIds) {
      const q = questionMap.get(qId.toString());
      if (!q) continue;

      const resp = responseMap.get(qId.toString());
      const selectedOption = resp !== undefined ? resp.selectedOption : -1;
      const isCorrect = resp !== undefined ? resp.isCorrect : false;
      if (resp?.timeSpentSeconds) {
        totalTime += resp.timeSpentSeconds;
      }

      if (!topicStats[q.topic]) {
        topicStats[q.topic] = { total: 0, correct: 0 };
      }
      topicStats[q.topic].total += 1;
      if (isCorrect) {
        topicStats[q.topic].correct += 1;
      }

      review.push({
        questionId: q._id.toString(),
        canonicalId: q.canonicalId,
        question: q.question,
        options: q.options,
        selectedOption,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation,
        topic: q.topic,
        difficulty: q.difficulty,
      });
    }

    const topicBreakdown = Object.entries(topicStats).map(([topic, stats]) => ({
      topic,
      total: stats.total,
      correct: stats.correct,
      accuracy: Math.round((stats.correct / stats.total) * 100),
    }));

    // Generate intelligent recommendations based on real topic performance
    const weakTopics = topicBreakdown.filter((t) => t.accuracy < 60);
    const recommendations: string[] = [];
    if (weakTopics.length > 0) {
      weakTopics.forEach((t) => {
        recommendations.push(`Revise ${t.topic} concepts (${t.accuracy}% accuracy in this session).`);
      });
    } else {
      recommendations.push(
        `Great mastery in ${session.domain}! Consider testing higher difficulty or practicing Technical MCQs.`
      );
    }

    const summary = {
      totalQuestions: session.questionIds.length,
      attemptedCount: session.responses.length,
      correctCount: session.score,
      incorrectCount: session.responses.length - session.score,
      accuracy: session.responses.length > 0 ? Math.round((session.score / session.responses.length) * 100) : 0,
      score: session.score,
      totalTimeSeconds: totalTime,
      domain: session.domain,
      difficulty: session.difficulty,
      topicBreakdown,
      recommendations,
    };

    return {
      session,
      summary,
      review,
    };
  }

  /**
   * Abandon an active in-progress practice session:
   * - Marks status as 'abandoned'
   * - Immediately releases all question reservations back to available pool
   */
  public static async abandonPracticeSession(params: {
    userId: Types.ObjectId;
    sessionId: string;
  }): Promise<{ sessionId: string; status: string; message: string }> {
    if (!Types.ObjectId.isValid(params.sessionId)) {
      const err: any = new Error('Invalid session ID format.');
      err.statusCode = 400;
      throw err;
    }

    const session = await AptitudeSession.findById(params.sessionId);
    if (!session) {
      const err: any = new Error('Practice session not found.');
      err.statusCode = 404;
      throw err;
    }

    if (session.userId.toString() !== params.userId.toString()) {
      const err: any = new Error('Unauthorized to abandon this session.');
      err.statusCode = 403;
      throw err;
    }

    if (session.status !== 'in_progress') {
      const err: any = new Error(`Cannot abandon session: session is already ${session.status}.`);
      err.statusCode = 400;
      throw err;
    }

    session.status = 'abandoned';
    await session.save();

    // Release any active question reservations for this session
    await AptitudeReservation.deleteMany({ sessionId: session._id });

    return {
      sessionId: session._id.toString(),
      status: 'abandoned',
      message: 'Practice session abandoned and reserved questions returned to pool.',
    };
  }

  /**
   * Retrieve session by ID with authorization check
   */
  public static async getSessionById(userId: Types.ObjectId, sessionId: string) {
    if (!Types.ObjectId.isValid(sessionId)) {
      const err: any = new Error('Invalid session ID format.');
      err.statusCode = 400;
      throw err;
    }

    const session = await AptitudeSession.findById(sessionId);
    if (!session) {
      const err: any = new Error('Practice session not found.');
      err.statusCode = 404;
      throw err;
    }

    if (session.userId.toString() !== userId.toString()) {
      const err: any = new Error('Unauthorized to view this session.');
      err.statusCode = 403;
      throw err;
    }

    // Fetch questions
    const questionDocs = await AptitudeQuestion.find({
      _id: { $in: session.questionIds },
    });
    const questionMap = new Map<string, IAptitudeQuestion>();
    questionDocs.forEach((q) => questionMap.set(q._id.toString(), q));

    const responseMap = new Map<string, any>();
    session.responses.forEach((r) => responseMap.set(r.questionId.toString(), r));

    // Sanitize questions: only reveal correct answers if session is completed OR if question has been answered
    const questions = session.questionIds.map((qId) => {
      const q = questionMap.get(qId.toString());
      const resp = responseMap.get(qId.toString());
      const isAnswered = resp !== undefined;
      const canReveal = session.status === 'completed' || isAnswered;

      return {
        id: q?._id.toString() || qId.toString(),
        canonicalId: q?.canonicalId || '',
        domain: q?.domain || session.domain,
        topic: q?.topic || '',
        difficulty: q?.difficulty || 'Intermediate',
        question: q?.question || '',
        options: q?.options || [],
        userAnswer: isAnswered ? resp.selectedOption : null,
        isCorrect: isAnswered ? resp.isCorrect : null,
        correctIndex: canReveal ? q?.correctIndex : undefined,
        explanation: canReveal ? q?.explanation : undefined,
      };
    });

    return {
      session,
      questions,
    };
  }

  /**
   * Get user practice history across sessions
   */
  public static async getUserPracticeHistory(userId: Types.ObjectId, domain?: AptitudeDomain) {
    const filter: any = { userId };
    if (domain) {
      filter.domain = domain;
    }

    const recentSessions = await AptitudeSession.find(filter)
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const domainStreaks = await DomainStreak.find({ userId }).lean();

    return {
      recentSessions: recentSessions.map((s) => ({
        id: s._id.toString(),
        domain: s.domain,
        difficulty: s.difficulty,
        questionCount: s.questionCount,
        score: s.score,
        accuracy: s.accuracy,
        status: s.status,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        practiceDate: s.practiceDate,
      })),
      domainStreaks,
    };
  }

  /**
   * Submit practice session answers in batch (Backward Compatibility for existing API):
   */
  public static async submitPracticeSession(params: {
    userId: Types.ObjectId;
    domain: AptitudeDomain;
    answers: QuestionSubmissionItem[];
    timezone?: string;
    dateOverride?: string;
  }): Promise<PracticeSessionResult> {
    const { userId, domain, answers } = params;
    const timezone = params.timezone || 'Asia/Kolkata';
    const today = params.dateOverride || this.getDateInTimezone(new Date(), timezone);

    if (!Array.isArray(answers) || answers.length === 0) {
      throw new Error('At least one question answer must be provided.');
    }

    // 1. Fetch matching AptitudeQuestions from DB
    const questionIds = answers
      .map((a) => (Types.ObjectId.isValid(a.questionId) ? new Types.ObjectId(a.questionId) : null))
      .filter(Boolean) as Types.ObjectId[];

    const questionDocs = await AptitudeQuestion.find({
      _id: { $in: questionIds },
      domain,
    });
    const questionMap = new Map<string, IAptitudeQuestion>();
    questionDocs.forEach((q) => questionMap.set(q._id.toString(), q));

    // 2. Evaluate answers and persist each attempt
    const results: PracticeSessionResult['results'] = [];
    let batchCorrectCount = 0;

    for (const ans of answers) {
      const q = questionMap.get(ans.questionId);
      if (!q) continue;

      const isCorrect = ans.selectedOption === q.correctIndex;
      if (isCorrect) batchCorrectCount++;

      await AptitudeAttempt.findOneAndUpdate(
        { userId, questionId: q._id },
        {
          $set: {
            selectedOption: ans.selectedOption,
            isCorrect,
            timeSpentSeconds: ans.timeSpentSeconds || 0,
            practiceDate: today,
          },
          $setOnInsert: {
            userId,
            questionId: q._id,
            canonicalId: q.canonicalId,
            domain: q.domain,
          },
        },
        { upsert: true, new: true }
      );

      results.push({
        questionId: q._id.toString(),
        canonicalId: q.canonicalId,
        question: q.question,
        options: q.options,
        selectedOption: ans.selectedOption,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation,
        topic: q.topic,
        difficulty: q.difficulty,
      });
    }

    // Update streak on qualifying activity
    const { streakDoc, isStreakExtendedToday } = await this.updateStreakOnQualifyingActivity({
      userId,
      domain,
      timezone,
      dateOverride: today,
    });

    const percentage = results.length > 0 ? Math.round((batchCorrectCount / results.length) * 100) : 0;

    return {
      domain,
      totalAnswered: results.length,
      correctCount: batchCorrectCount,
      percentage,
      dailyGoalAchieved: streakDoc.todayQuestionsCompleted >= streakDoc.dailyGoal,
      streak: {
        currentStreak: streakDoc.currentStreak,
        longestStreak: streakDoc.longestStreak,
        todayQuestionsCompleted: streakDoc.todayQuestionsCompleted,
        dailyGoal: streakDoc.dailyGoal,
        lastPracticeDate: streakDoc.lastPracticeDate,
        isStreakExtendedToday,
      },
      results,
    };
  }

  /**
   * Reset user's answered question history for a domain
   * (Allows candidate to re-practice exhausted question sets)
   */
  public static async resetDomainHistory(userId: Types.ObjectId, domain: AptitudeDomain) {
    const deleteResult = await AptitudeAttempt.deleteMany({ userId, domain });
    // Also mark in_progress sessions in that domain as abandoned
    await AptitudeSession.updateMany(
      { userId, domain, status: 'in_progress' },
      { $set: { status: 'abandoned' } }
    );
    // Release active reservations for this domain
    await AptitudeReservation.deleteMany({ userId, domain });

    // Reset progress counters on DomainStreak, but preserve historical streak records
    await DomainStreak.findOneAndUpdate(
      { userId, domain },
      {
        $set: {
          todayQuestionsCompleted: 0,
          todayCorrectAnswers: 0,
          totalQuestionsCompleted: 0,
          totalCorrectAnswers: 0,
        },
      }
    );

    return {
      deletedAttempts: deleteResult.deletedCount,
      domain,
    };
  }

  /**
   * Comprehensive Aptitude Dashboard Payload
   */
  public static async getAptitudeDashboard(
    userId: Types.ObjectId,
    timezone: string = 'Asia/Kolkata'
  ) {
    const summary = await this.getDomainSummary(userId, timezone);
    const today = summary.today;

    // Aggregate overall statistics
    const totalAnsweredOverall = summary.domains.reduce((acc, d) => acc + d.totalAnswered, 0);
    const totalAvailableOverall = summary.domains.reduce((acc, d) => acc + d.totalAvailable, 0);
    const todayQuestionsOverall = summary.domains.reduce(
      (acc, d) => acc + d.todayQuestionsCompleted,
      0
    );
    const overallDailyGoal = summary.domains.reduce((acc, d) => acc + d.dailyGoal, 0);

    // Collect all unique practice dates across domains for calendar heatmap
    const allPracticeDates = Array.from(
      new Set(summary.domains.flatMap((d) => d.practiceDates))
    ).sort();

    // Calculate global calendar streaks across all qualifying practice dates
    let globalDailyStreak = 0;
    let globalLongestStreak = 0;

    if (allPracticeDates.length > 0) {
      let tempStreak = 0;
      let prevDateStr: string | null = null;
      for (const dStr of allPracticeDates) {
        if (!prevDateStr) {
          tempStreak = 1;
        } else {
          const expected = this.getNextDateString(prevDateStr);
          if (dStr === expected) {
            tempStreak += 1;
          } else {
            tempStreak = 1;
          }
        }
        if (tempStreak > globalLongestStreak) {
          globalLongestStreak = tempStreak;
        }
        prevDateStr = dStr;
      }

      const yesterday = this.getYesterdayDateString(today);
      const dateSet = new Set(allPracticeDates);

      if (dateSet.has(today)) {
        let check = today;
        while (dateSet.has(check)) {
          globalDailyStreak += 1;
          check = this.getYesterdayDateString(check);
        }
      } else if (dateSet.has(yesterday)) {
        let check = yesterday;
        while (dateSet.has(check)) {
          globalDailyStreak += 1;
          check = this.getYesterdayDateString(check);
        }
      } else {
        globalDailyStreak = 0;
      }
    }

    // Calculate maximum active streak across domains
    const maxActiveStreak = Math.max(0, ...summary.domains.map((d) => d.currentStreak));
    const maxLongestStreak = Math.max(0, ...summary.domains.map((d) => d.longestStreak));

    return {
      today,
      timezone,
      overall: {
        totalAnswered: totalAnsweredOverall,
        totalAvailable: totalAvailableOverall,
        todayQuestionsCompleted: todayQuestionsOverall,
        overallDailyGoal,
        globalDailyStreak,
        globalLongestStreak,
        maxActiveStreak,
        bestDomainStreak: maxActiveStreak,
        maxLongestStreak,
        practiceDates: allPracticeDates,
      },
      domains: summary.domains,
    };
  }
}
