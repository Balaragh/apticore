import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Brain, Clock, AlertTriangle, CheckCircle2, ChevronRight, ChevronLeft,
  RotateCcw, Award, Check, Bookmark, Flag, Filter, ArrowRight,
  Flame, Calendar, Sparkles, Target, Zap, BarChart3, Code2, BookOpen,
  Layers, RefreshCw, AlertCircle, HelpCircle, Play, ShieldCheck, Compass,
  TrendingUp, Lightbulb
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ProgressBar } from '@/components/ui/progress-bar';
import { useLanguage } from '@/contexts/language-context';
import { useAuth } from '@/contexts/auth-context';
import {
  aptitudeApi,
  type AptitudeDomain,
  type AptitudeDifficulty,
  type DomainSummaryItem,
  type AptitudeDashboardResponse,
  type PracticeQuestionItem,
  type SubmitPracticeResponse,
  type AnswerFeedbackResponse,
  type SessionFinishResponse,
} from '@/services/aptitude.api';
import toast from 'react-hot-toast';

export type AptitudeView = 'dashboard' | 'practice' | 'results';

// Domain metadata for iconography and color palettes
const DOMAIN_META: Record<
  AptitudeDomain,
  { icon: any; color: string; bgColor: string; borderColor: string; shortDesc: string }
> = {
  'Quantitative Aptitude': {
    icon: Target,
    color: 'text-[#1D1D1D]',
    bgColor: 'bg-[#F5F6F1]',
    borderColor: 'border-[#D9DEC9]',
    shortDesc: 'Arithmetic, Speed & Distance, Work, Percentages, Profit & Loss',
  },
  'Logical Reasoning': {
    icon: Brain,
    color: 'text-[#1D1D1D]',
    bgColor: 'bg-[#F1F0EC]',
    borderColor: 'border-[#E5E5E5]',
    shortDesc: 'Syllogisms, Blood Relations, Number Series, Critical Logic, Clocks',
  },
  'Verbal Ability': {
    icon: BookOpen,
    color: 'text-[#477A55]',
    bgColor: 'bg-[#EEF5F0]',
    borderColor: 'border-[#477A55]/25',
    shortDesc: 'Reading Comprehension, Grammar, Antonyms, Voice, Conjunctions',
  },
  'Data Interpretation': {
    icon: BarChart3,
    color: 'text-[#B98542]',
    bgColor: 'bg-[#FBF5EC]',
    borderColor: 'border-[#B98542]/25',
    shortDesc: 'Pie Charts, Stacked Bars, Histograms, Latency Percentiles, Caselets',
  },
  'Programming Fundamentals': {
    icon: Code2,
    color: 'text-[#1D1D1D]',
    bgColor: 'bg-[#F1F0EC]',
    borderColor: 'border-[#E5E5E5]',
    shortDesc: 'DSA, Big-O Complexity, BST Inorder, Memory GC, Concurrency Mutex',
  },
  'Technical MCQs': {
    icon: Layers,
    color: 'text-[#6B6B6B]',
    bgColor: 'bg-[#F7F6F2]',
    borderColor: 'border-[#D4D4D4]',
    shortDesc: 'OS Deadlocks, ACID, TCP/UDP, B+ Trees, HTTP Status Codes, Raft',
  },
};

export default function AptitudePage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user } = useAuth();

  // ─── Main View Controller ──────────────────────────────────────────────────
  const [view, setView] = useState<AptitudeView>('dashboard');

  // ─── Dashboard State ───────────────────────────────────────────────────────
  const [dashboardData, setDashboardData] = useState<AptitudeDashboardResponse | null>(null);
  const [isLoadingDashboard, setIsLoadingDashboard] = useState<boolean>(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  // ─── Practice Launch Config Modal ──────────────────────────────────────────
  const [selectedDomain, setSelectedDomain] = useState<AptitudeDomain>('Quantitative Aptitude');
  const [selectedDifficulty, setSelectedDifficulty] = useState<AptitudeDifficulty>('All');
  const [selectedCount, setSelectedCount] = useState<number>(5);
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [isTimed, setIsTimed] = useState<boolean>(true);
  const [isReviewMode, setIsReviewMode] = useState<boolean>(false);
  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [isLaunchingPractice, setIsLaunchingPractice] = useState<boolean>(false);

  // ─── Active Practice Runner State ──────────────────────────────────────────
  const [sessionId, setSessionId] = useState<string>('');
  const [practiceQuestions, setPracticeQuestions] = useState<PracticeQuestionItem[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [evaluatedAnswers, setEvaluatedAnswers] = useState<Record<string, AnswerFeedbackResponse>>({});
  const [flaggedForReview, setFlaggedForReview] = useState<Record<string, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(15 * 60);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isEvaluatingQuestion, setIsEvaluatingQuestion] = useState<boolean>(false);
  const [isExhausted, setIsExhausted] = useState<boolean>(false);
  const [exhaustedMessage, setExhaustedMessage] = useState<string>('');
  const [showConfirmSubmit, setShowConfirmSubmit] = useState<boolean>(false);
  const [showAbandonModal, setShowAbandonModal] = useState<boolean>(false);

  // ─── Results State ─────────────────────────────────────────────────────────
  const [resultsData, setResultsData] = useState<SessionFinishResponse | null>(null);
  const [liveStreak, setLiveStreak] = useState<{ currentStreak: number; longestStreak: number } | null>(null);

  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // ─── Load Dashboard Data ───────────────────────────────────────────────────
  const loadDashboard = useCallback(async () => {
    setIsLoadingDashboard(true);
    setDashboardError(null);
    try {
      const data = await aptitudeApi.getDashboard();
      setDashboardData(data);
    } catch (err: any) {
      console.error('Failed to load aptitude dashboard:', err);
      setDashboardError(err.message || 'Could not load aptitude data. Please check connection.');
    } finally {
      setIsLoadingDashboard(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // ─── Start Practice Session ────────────────────────────────────────────────
  const handleOpenConfig = (domain: AptitudeDomain) => {
    setSelectedDomain(domain);
    setSelectedDifficulty('All');
    setSelectedCount(5);
    setDurationMinutes(15);
    setIsTimed(true);
    setIsReviewMode(false);
    setShowConfigModal(true);
  };

  const handleStartPractice = async (overrideReviewMode?: boolean) => {
    setIsLaunchingPractice(true);
    const reviewModeActive = overrideReviewMode !== undefined ? overrideReviewMode : isReviewMode;

    try {
      const res = await aptitudeApi.startSession({
        domain: selectedDomain,
        difficulty: selectedDifficulty,
        questionCount: selectedCount,
        isReviewMode: reviewModeActive,
      });

      if (res.exhausted || res.questions.length === 0) {
        setIsExhausted(true);
        setExhaustedMessage(
          res.message ||
            `You have answered all available questions in ${selectedDomain}.`
        );
        setShowConfigModal(false);
        setView('practice');
        return;
      }

      setIsExhausted(false);
      setSessionId(res.session?.id || '');
      setPracticeQuestions(res.questions);
      setCurrentIdx(0);
      setSelectedAnswers({});
      setEvaluatedAnswers({});
      setFlaggedForReview({});
      setIsReviewMode(res.isReviewMode);
      setSecondsLeft(durationMinutes * 60);
      setShowConfigModal(false);
      setView('practice');

      toast.success(
        reviewModeActive
          ? `Started Review Mode in ${selectedDomain} (${res.questions.length} questions)`
          : `Started ${selectedDomain} daily practice! (${res.questions.length} unseen questions)`
      );
    } catch (err: any) {
      console.error('Error starting practice:', err);
      toast.error(err.message || 'Failed to retrieve practice questions.');
    } finally {
      setIsLaunchingPractice(false);
    }
  };

  // ─── Timer Countdown ───────────────────────────────────────────────────────
  useEffect(() => {
    if (view === 'practice' && isTimed && !isExhausted) {
      timerRef.current = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev === 180) {
            toast('⚠️ 3 minutes remaining in this practice session!');
          }
          if (prev <= 1) {
            handleFinalSubmit();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [view, isTimed, isExhausted]);

  // ─── Answer Selection ──────────────────────────────────────────────────────
  const handleSelectOption = (optionIdx: number) => {
    const q = practiceQuestions[currentIdx];
    if (!q) return;
    // If already evaluated for this question, allow change only before submission
    setSelectedAnswers((prev) => ({ ...prev, [q.id]: optionIdx }));
  };

  const handleToggleFlag = () => {
    const q = practiceQuestions[currentIdx];
    if (!q) return;
    setFlaggedForReview((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
  };

  const handleClearResponse = () => {
    const q = practiceQuestions[currentIdx];
    if (!q) return;
    if (evaluatedAnswers[q.id]) {
      toast('Answer has already been submitted for grading.');
      return;
    }
    setSelectedAnswers((prev) => {
      const copy = { ...prev };
      delete copy[q.id];
      return copy;
    });
  };

  // ─── Check / Submit Individual Answer Live ─────────────────────────────────
  const handleSubmitSingleAnswer = async () => {
    const q = practiceQuestions[currentIdx];
    if (!q || !sessionId) return;
    const selectedOption = selectedAnswers[q.id];
    if (selectedOption === undefined) {
      toast.error('Please select an option before checking.');
      return;
    }

    setIsEvaluatingQuestion(true);
    try {
      const feedback = await aptitudeApi.submitAnswer(sessionId, {
        questionId: q.id,
        selectedOption,
        timeSpentSeconds: 30,
      });

      setEvaluatedAnswers((prev) => ({ ...prev, [q.id]: feedback }));
      setLiveStreak(feedback.streak);

      if (feedback.isCorrect) {
        toast.success('Correct answer! +1 point');
      } else {
        toast.error('Incorrect. Check the explanation below.');
      }
    } catch (err: any) {
      console.error('Error grading answer:', err);
      toast.error(err.message || 'Failed to grade answer.');
    } finally {
      setIsEvaluatingQuestion(false);
    }
  };

  // ─── Finish Practice Session and Fetch Report ──────────────────────────────
  const handleFinalSubmit = async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setShowConfirmSubmit(false);
    setIsSubmitting(true);

    try {
      if (!sessionId) {
        // Fallback to legacy batch submit if sessionId is missing
        const answersPayload = practiceQuestions.map((q) => ({
          questionId: q.id,
          selectedOption: selectedAnswers[q.id] !== undefined ? selectedAnswers[q.id] : -1,
          timeSpentSeconds: 30,
        }));

        const legacyResp = await aptitudeApi.submitPractice({
          domain: selectedDomain,
          answers: answersPayload,
        });

        // Adapt legacy response to SessionFinishResponse
        setResultsData({
          session: null,
          summary: {
            totalQuestions: legacyResp.totalAnswered,
            attemptedCount: legacyResp.totalAnswered,
            correctCount: legacyResp.correctCount,
            incorrectCount: legacyResp.totalAnswered - legacyResp.correctCount,
            accuracy: legacyResp.percentage,
            score: legacyResp.correctCount,
            totalTimeSeconds: 150,
            domain: legacyResp.domain,
            difficulty: selectedDifficulty,
            topicBreakdown: [],
            recommendations: ['Great effort! Review the detailed solutions below.'],
          },
          review: legacyResp.results,
        });
        setLiveStreak(legacyResp.streak);
        setView('results');
        loadDashboard();
        return;
      }

      // Submit any remaining un-evaluated answers first
      for (const q of practiceQuestions) {
        if (!evaluatedAnswers[q.id] && selectedAnswers[q.id] !== undefined) {
          try {
            await aptitudeApi.submitAnswer(sessionId, {
              questionId: q.id,
              selectedOption: selectedAnswers[q.id],
              timeSpentSeconds: 20,
            });
          } catch {
            // Non-fatal, finish session will grade unattempted questions
          }
        }
      }

      // Finish session on server
      const finishResp = await aptitudeApi.finishSession(sessionId);
      setResultsData(finishResp);
      setView('results');

      toast.success('Practice session finished! Your results and streaks are saved.');
      loadDashboard();
    } catch (err: any) {
      console.error('Submission error:', err);
      toast.error(err.message || 'Failed to submit practice session.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Reset Domain History (if exhausted) ───────────────────────────────────
  const handleResetHistory = async (domain: AptitudeDomain) => {
    const confirm = window.confirm(
      `Resetting question history for ${domain} will allow you to practice all ${domain} questions again as unseen.\n\nYour streak and historical stats will remain preserved. Continue?`
    );
    if (!confirm) return;

    try {
      await aptitudeApi.resetDomain(domain);
      toast.success(`Question history for ${domain} reset. You can now re-practice questions!`);
      loadDashboard();
      if (view === 'practice') {
        setView('dashboard');
      }
    } catch (err: any) {
      toast.error('Failed to reset history.');
    }
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const currentQ = practiceQuestions[currentIdx];
  const currentFeedback = currentQ ? evaluatedAnswers[currentQ.id] : undefined;
  const answeredCount = Object.keys(selectedAnswers).length;

  // ───────────────────────────────────────────────────────────────────────────
  // RENDER VIEW 1: APTITUDE HUB & DASHBOARD
  // ───────────────────────────────────────────────────────────────────────────
  if (view === 'dashboard') {
    return (
      <div className="space-y-6 pb-12 font-sans text-[#1D1D1D] max-w-7xl mx-auto">
        {/* ── 1. HEADER BAR ── */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-accent-600 text-white flex items-center justify-center shadow-xs">
                <Brain size={22} />
              </span>
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-[#1D1D1D]">
                  Aptitude Practice & Daily Streaks
                </h1>
                <p className="text-xs sm:text-sm text-[#6B6B6B] mt-0.5">
                  Six domain question banks, guaranteed no repeated questions, and independent daily streaks.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => loadDashboard()}
              disabled={isLoadingDashboard}
              className="p-2.5 rounded-xl border border-[#E5E5E5] bg-white text-[#6B6B6B] hover:text-[#1D1D1D] hover:border-accent-300 transition-all shadow-xs flex items-center gap-1.5 text-xs font-semibold"
              title="Refresh Streak Data"
            >
              <RefreshCw size={14} className={isLoadingDashboard ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <Button
              onClick={() => handleOpenConfig('Quantitative Aptitude')}
              className="bg-accent-600 hover:bg-accent-700 text-white shadow-xs text-xs font-semibold px-4 py-2"
              leftIcon={<Play size={15} />}
            >
              Quick Practice
            </Button>
          </div>
        </div>

        {/* ── 2. HERO STREAK & GOAL SUMMARY CARD ── */}
        {dashboardData && (
          <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              {/* Left Column: Streaks */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#FBF5EC]0/10 text-[#B98542] border border-amber-500/20 flex items-center gap-1">
                    <Flame size={13} className="text-[#B98542] fill-amber-500" />
                    Daily Streak Engine
                  </span>
                  <span className="text-xs text-[#6B6B6B]">
                    Timezone: <strong className="text-[#1D1D1D]">{dashboardData.timezone}</strong>
                  </span>
                </div>
                <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#1D1D1D] flex items-center gap-3">
                  <span>
                    Highest Active Streak:{' '}
                    <span className="text-accent-600 font-serif font-medium">
                      {dashboardData.overall.maxActiveStreak} Days
                    </span>
                  </span>
                  {dashboardData.overall.maxActiveStreak > 0 && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-accent-600 text-white">
                      🔥 ON FIRE
                    </span>
                  )}
                </h2>
                <p className="text-xs text-[#6B6B6B] max-w-xl">
                  Each aptitude domain tracks its daily streak independently. Submitting at least one answer in a day extends your streak on consecutive calendar days.
                </p>
              </div>

              {/* Right Column: Today’s Progress Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
                <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-center min-w-30">
                  <span className="text-[10px] uppercase font-bold text-[#6B6B6B]">Today's Questions</span>
                  <p className="text-lg font-serif font-medium text-[#1D1D1D] mt-0.5">
                    {dashboardData.overall.todayQuestionsCompleted}
                  </p>
                  <span className="text-[10px] text-accent-600 font-semibold">Answered Today</span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-center min-w-30">
                  <span className="text-[10px] uppercase font-bold text-[#6B6B6B]">Total Solved</span>
                  <p className="text-lg font-serif font-medium text-[#477A55] mt-0.5">
                    {dashboardData.overall.totalAnswered}
                  </p>
                  <span className="text-[10px] text-[#6B6B6B]">No-Repeat Unique</span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-center min-w-30 col-span-2 sm:col-span-1">
                  <span className="text-[10px] uppercase font-bold text-[#6B6B6B]">All-Time Record</span>
                  <p className="text-lg font-serif font-medium text-[#B98542] mt-0.5">
                    {dashboardData.overall.maxLongestStreak} Days
                  </p>
                  <span className="text-[10px] text-[#6B6B6B]">Longest Streak</span>
                </div>
              </div>
            </div>

            {/* Overall Practice Days Heatmap Bar */}
            <div className="pt-4 border-t border-[#E5E5E5] space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[#6B6B6B] flex items-center gap-1.5">
                  <Calendar size={14} className="text-accent-600" />
                  Practice Activity Calendar (Last 14 Days)
                </span>
                <span className="text-accent-600 font-bold">
                  {dashboardData.overall.practiceDates.length} Practice Days Logged
                </span>
              </div>

              {/* 14-Day Calendar Heatmap Tiles */}
              <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 pt-1">
                {Array.from({ length: 14 }).map((_, idx) => {
                  const d = new Date();
                  d.setDate(d.getDate() - (13 - idx));
                  const dateStr = d.toISOString().split('T')[0];
                  const hasPracticed = dashboardData.overall.practiceDates.includes(dateStr);
                  const isToday = dateStr === dashboardData.today;
                  const dayNum = d.getDate();
                  const monthName = d.toLocaleString('en-US', { month: 'short' });

                  return (
                    <div
                      key={dateStr}
                      className={`p-2 rounded-xl border text-center transition-all ${
                        hasPracticed
                          ? 'bg-accent-600 text-white border-accent-600 font-bold shadow-xs'
                          : isToday
                          ? 'bg-[#FBF5EC] text-[#B98542] border-[#B98542]/35 font-semibold ring-1 ring-amber-400'
                          : 'bg-[#F7F6F2] text-[#6B6B6B] border-[#E5E5E5]'
                      }`}
                      title={`${dateStr}: ${hasPracticed ? 'Practiced' : 'No activity'}`}
                    >
                      <div className="text-[9px] uppercase tracking-wider opacity-80">{monthName}</div>
                      <div className="text-sm font-serif font-medium mt-0.5">{dayNum}</div>
                      <div className="text-[8px] mt-0.5 truncate font-medium">
                        {isToday ? (hasPracticed ? 'Done' : 'Today') : hasPracticed ? 'Active' : '-'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── 3. DOMAIN-WISE STREAK CARDS (The 6 Primary Aptitude Modules) ── */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-serif font-medium text-lg text-[#1D1D1D]">
                Aptitude Domains & Modules
              </h3>
              <p className="text-xs text-[#6B6B6B]">
                Independent progress, question history, and daily streaks across each subject area.
              </p>
            </div>
          </div>

          {isLoadingDashboard ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-64 rounded-2xl bg-white border border-[#E5E5E5] animate-pulse p-5"
                />
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {dashboardData?.domains.map((dom) => {
                const meta = DOMAIN_META[dom.domain];
                const Icon = meta.icon;

                return (
                  <motion.div
                    key={dom.domain}
                    whileHover={{ y: -2 }}
                    className="bg-white rounded-2xl border border-[#E5E5E5] hover:border-accent-600 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
                  >
                    <div className="p-5 space-y-4">
                      {/* Top Bar: Icon, Name & Streak */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${meta.bgColor} ${meta.color} border ${meta.borderColor}`}
                          >
                            <Icon size={22} />
                          </div>
                          <div>
                            <h4 className="font-bold text-sm text-[#1D1D1D] group-hover:text-accent-600 transition-colors">
                              {dom.domain}
                            </h4>
                            <p className="text-[11px] text-[#6B6B6B] line-clamp-1 mt-0.5">
                              {meta.shortDesc}
                            </p>
                          </div>
                        </div>

                        {/* Domain Streak Pill */}
                        <div
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-serif font-medium shrink-0 ${
                            dom.currentStreak > 0
                              ? 'bg-[#FBF5EC]0/10 text-[#B98542] border border-amber-500/20'
                              : 'bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]'
                          }`}
                          title={`Current Streak: ${dom.currentStreak} Days | Best: ${dom.longestStreak} Days`}
                        >
                          <Flame
                            size={14}
                            className={dom.currentStreak > 0 ? 'fill-amber-500 text-[#B98542]' : 'text-[#6B6B6B]'}
                          />
                          <span>{dom.currentStreak}d</span>
                        </div>
                      </div>

                      {/* Domain Stats Grid */}
                      <div className="grid grid-cols-2 gap-2 text-center pt-1">
                        <div className="p-2.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                          <span className="text-[10px] text-[#6B6B6B] uppercase font-bold block">Answered</span>
                          <span className="text-sm font-serif font-medium text-[#1D1D1D]">
                            {dom.totalAnswered}{' '}
                            <span className="text-[10px] font-normal text-[#6B6B6B]">
                              / {dom.totalAvailable}
                            </span>
                          </span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                          <span className="text-[10px] text-[#6B6B6B] uppercase font-bold block">Accuracy</span>
                          <span className="text-sm font-serif font-medium text-[#477A55]">
                            {dom.accuracy}%
                          </span>
                        </div>
                      </div>

                      {/* Un-answered Questions Tag */}
                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="text-[11px] text-[#6B6B6B]">
                          {dom.remainingQuestions > 0 ? (
                            <span className="text-accent-600 font-semibold">
                              • {dom.remainingQuestions} un-answered questions
                            </span>
                          ) : (
                            <span className="text-[#477A55] font-semibold">
                              ✓ Bank completed!
                            </span>
                          )}
                        </span>

                        {dom.remainingQuestions === 0 && (
                          <button
                            onClick={() => handleResetHistory(dom.domain)}
                            className="text-[10px] font-semibold text-accent-600 hover:underline flex items-center gap-1"
                          >
                            <RotateCcw size={10} /> Reset
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Card Footer Action */}
                    <div className="p-4 bg-[#F7F6F2] border-t border-[#E5E5E5]">
                      <Button
                        onClick={() => handleOpenConfig(dom.domain)}
                        className={`w-full text-xs font-semibold py-2 shadow-xs justify-center ${
                          dom.isCompletedToday
                            ? 'bg-[#477A55] hover:bg-emerald-700 text-white'
                            : 'bg-accent-600 hover:bg-accent-700 text-white'
                        }`}
                        rightIcon={<ArrowRight size={14} />}
                      >
                        {dom.isCompletedToday ? 'Practice Extra Sets' : 'Start Practice'}
                      </Button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── 4. PRACTICE LAUNCH MODAL ── */}
        <Modal
          isOpen={showConfigModal}
          onClose={() => setShowConfigModal(false)}
          title={`Practice: ${selectedDomain}`}
          size="md"
        >
          <div className="space-y-5 p-1 font-sans text-[#1D1D1D]">
            <p className="text-xs text-[#6B6B6B]">
              Configure your daily practice session. Every question is guaranteed to be unseen for your account in this domain.
            </p>

            {/* Difficulty Selector */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#6B6B6B] mb-2">
                1. Select Difficulty Level
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['All', 'Beginner', 'Intermediate', 'Advanced'] as const).map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      selectedDifficulty === diff
                        ? 'bg-accent-600 text-white border-accent-600 shadow-xs'
                        : 'bg-white border-[#E5E5E5] text-[#1D1D1D] hover:border-accent-300'
                    }`}
                  >
                    {diff}
                  </button>
                ))}
              </div>
            </div>

            {/* Question Count Selector */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#6B6B6B] mb-2">
                2. Number of Questions
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[5, 10, 15, 20].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setSelectedCount(num)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      selectedCount === num
                        ? 'bg-accent-600 text-white border-accent-600 shadow-xs'
                        : 'bg-white border-[#E5E5E5] text-[#1D1D1D] hover:border-accent-300'
                    }`}
                  >
                    {num} Qs
                  </button>
                ))}
              </div>
            </div>

            {/* Timer Options */}
            <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#1D1D1D] flex items-center gap-1.5">
                  <Clock size={15} className="text-accent-600" />
                  Timed Exam Mode
                </span>
                <input
                  type="checkbox"
                  checked={isTimed}
                  onChange={(e) => setIsTimed(e.target.checked)}
                  className="rounded border-[#E5E5E5] text-accent-600 focus:ring-accent-500 h-4 w-4"
                />
              </div>

              {isTimed && (
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-xs text-[#6B6B6B] shrink-0">Duration:</span>
                  <select
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#E5E5E5] bg-white text-xs font-semibold focus:outline-none"
                  >
                    <option value={10}>10 Minutes (Rapid Drill)</option>
                    <option value={15}>15 Minutes (Standard Speed)</option>
                    <option value={30}>30 Minutes (Comprehensive Exam)</option>
                  </select>
                </div>
              )}
            </div>

            {/* Launch Action */}
            <div className="pt-2">
              <Button
                onClick={() => handleStartPractice(false)}
                disabled={isLaunchingPractice}
                className="w-full bg-accent-600 hover:bg-accent-700 text-white shadow-xs py-2.5 font-bold text-xs"
                rightIcon={isLaunchingPractice ? <RefreshCw size={15} className="animate-spin" /> : <Play size={15} />}
              >
                {isLaunchingPractice ? 'Fetching Eligible Questions...' : `Start ${selectedDomain} Practice`}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // RENDER VIEW 2: ACTIVE PRACTICE RUNNER (No-Repeat Guaranteed)
  // ───────────────────────────────────────────────────────────────────────────
  if (view === 'practice') {
    // Question Bank Exhaustion State
    if (isExhausted) {
      return (
        <div className="max-w-2xl mx-auto py-12 px-4 font-sans text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-[#EEF5F0] text-[#477A55] border border-[#477A55]/25 flex items-center justify-center mx-auto shadow-xs">
            <Award size={36} />
          </div>

          <div className="space-y-2">
            <h2 className="font-serif text-2xl font-medium text-[#1D1D1D] tracking-tight">
              Aptitude Bank Mastered!
            </h2>
            <p className="text-sm text-[#6B6B6B] max-w-lg mx-auto">
              {exhaustedMessage}
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[#F7F6F2] border border-[#E5E5E5] max-w-md mx-auto text-left space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-accent-700">
              <ShieldCheck size={16} />
              Strict No-Repeat Guarantee
            </div>
            <p className="text-xs text-[#6B6B6B]">
              AptiCore never silently repeats answered questions. All previously answered question IDs remain recorded in your profile. You can practice in Review Mode or reset your domain history.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button
              onClick={() => handleStartPractice(true)}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
              leftIcon={<Sparkles size={15} />}
            >
              Practice in Review Mode
            </Button>
            <Button
              onClick={() => handleResetHistory(selectedDomain)}
              variant="outline"
              leftIcon={<RotateCcw size={15} />}
              className="text-xs font-semibold"
            >
              Reset {selectedDomain} History
            </Button>
            <Button
              onClick={() => setView('dashboard')}
              variant="outline"
              className="text-xs font-semibold"
              leftIcon={<Compass size={15} />}
            >
              Back to Dashboard
            </Button>
          </div>
        </div>
      );
    }

    if (!currentQ) {
      return (
        <div className="max-w-md mx-auto py-12 text-center space-y-4 font-sans">
          <div className="w-10 h-10 border-2 border-accent-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-[#6B6B6B]">Loading your practice set...</p>
        </div>
      );
    }

    return (
      <div className="max-w-5xl mx-auto space-y-4 pb-12 font-sans text-[#1D1D1D]">
        {/* Top Control Bar */}
        <div className="flex items-center justify-between p-4 rounded-2xl bg-white border border-[#E5E5E5] shadow-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowAbandonModal(true)}
              className="p-1.5 rounded-lg hover:bg-[#F7F6F2] text-[#6B6B6B] transition-colors"
              title="Leave practice"
            >
              <ChevronLeft size={20} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-accent-600">
                  {selectedDomain}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]">
                  {selectedDifficulty}
                </span>
                {isReviewMode && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
                    Review Mode
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Question {currentIdx + 1} of {practiceQuestions.length} • {currentQ.topic}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {isTimed && (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold ${
                  secondsLeft < 180
                    ? 'bg-[#FBF0F0] border-[#B94A48]/35 text-[#B94A48] animate-pulse'
                    : 'bg-[#F7F6F2] border-[#E5E5E5] text-[#1D1D1D]'
                }`}
              >
                <Clock size={14} className={secondsLeft < 180 ? 'text-[#B94A48]' : 'text-accent-600'} />
                <span>{formatTimer(secondsLeft)}</span>
              </div>
            )}

            <Button
              onClick={() => setShowConfirmSubmit(true)}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold px-4 py-2"
            >
              Finish Session
            </Button>
          </div>
        </div>

        {/* Main Grid: Question Content & Navigator Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          {/* Question Card (Col 1-3) */}
          <div className="lg:col-span-3 bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-xs space-y-6 flex flex-col justify-between min-h-115">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]">
                  {currentQ.difficulty} Difficulty
                </span>
                <button
                  onClick={handleToggleFlag}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md transition-colors ${
                    flaggedForReview[currentQ.id]
                      ? 'bg-[#FBF5EC] text-[#8F652D] border border-[#B98542]/35'
                      : 'text-[#6B6B6B] hover:bg-[#F7F6F2]'
                  }`}
                >
                  <Flag size={13} className={flaggedForReview[currentQ.id] ? 'fill-amber-600 text-[#B98542]' : ''} />
                  <span>{flaggedForReview[currentQ.id] ? 'Flagged' : 'Flag for Review'}</span>
                </button>
              </div>

              {/* Question Text */}
              <h2 className="text-base sm:text-lg font-bold text-[#1D1D1D] leading-relaxed whitespace-pre-line">
                {currentQ.question}
              </h2>

              {/* Options List */}
              <div className="space-y-2.5 pt-2">
                {currentQ.options.map((opt, optIdx) => {
                  const isSelected = selectedAnswers[currentQ.id] === optIdx;
                  const isEvaluated = currentFeedback !== undefined;
                  const isCorrect = isEvaluated && currentFeedback.correctIndex === optIdx;
                  const isWrongSelection = isEvaluated && isSelected && !currentFeedback.isCorrect;

                  let optionStyle = 'border-[#E5E5E5] hover:border-[#D4D4D4] bg-white text-[#1D1D1D]';
                  if (isEvaluated) {
                    if (isCorrect) {
                      optionStyle = 'border-[#477A55]/35 bg-[#EEF5F0] text-emerald-950 font-semibold ring-1 ring-emerald-500';
                    } else if (isWrongSelection) {
                      optionStyle = 'border-[#B94A48]/35 bg-[#FBF0F0] text-rose-950 font-semibold ring-1 ring-rose-500';
                    }
                  } else if (isSelected) {
                    optionStyle = 'border-accent-600 bg-accent-50/50 text-accent-900 font-semibold ring-1 ring-accent-600 shadow-xs';
                  }

                  return (
                    <button
                      key={optIdx}
                      disabled={isEvaluated}
                      onClick={() => handleSelectOption(optIdx)}
                      className={`w-full p-4 rounded-xl border text-left text-xs sm:text-sm transition-all flex items-center justify-between ${optionStyle}`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                            isEvaluated && isCorrect
                              ? 'bg-[#477A55] text-white'
                              : isEvaluated && isWrongSelection
                              ? 'bg-[#B94A48] text-white'
                              : isSelected
                              ? 'bg-accent-600 text-white'
                              : 'bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span>{opt}</span>
                      </div>
                      {isEvaluated && isCorrect && <Check size={16} className="text-[#477A55] shrink-0" />}
                      {isEvaluated && isWrongSelection && <AlertCircle size={16} className="text-[#B94A48] shrink-0" />}
                      {!isEvaluated && isSelected && <Check size={16} className="text-accent-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {/* Instant Solution Feedback (Shown after Check Answer) */}
              {currentFeedback && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`p-4 rounded-xl border text-xs space-y-2 ${
                    currentFeedback.isCorrect
                      ? 'bg-[#EEF5F0] border-[#477A55]/25 text-emerald-950'
                      : 'bg-[#FBF0F0] border-[#B94A48]/25 text-rose-950'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="flex items-center gap-1.5">
                      <Sparkles size={14} className={currentFeedback.isCorrect ? 'text-[#477A55]' : 'text-[#B94A48]'} />
                      {currentFeedback.isCorrect ? 'Correct Answer' : 'Incorrect Answer'}
                    </span>
                    <span className="font-mono text-[11px]">
                      Session Score: {currentFeedback.currentScore} / {currentFeedback.totalQuestions}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-navy-700">{currentFeedback.explanation}</p>
                </motion.div>
              )}
            </div>

            {/* Bottom Question Controls */}
            <div className="pt-6 border-t border-[#E5E5E5] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={handleClearResponse}
                  disabled={selectedAnswers[currentQ.id] === undefined || currentFeedback !== undefined}
                  className="text-xs font-semibold text-[#6B6B6B] hover:text-[#1D1D1D] disabled:opacity-30 disabled:pointer-events-none"
                >
                  Clear Response
                </button>

                {!currentFeedback && selectedAnswers[currentQ.id] !== undefined && (
                  <Button
                    onClick={handleSubmitSingleAnswer}
                    disabled={isEvaluatingQuestion}
                    size="sm"
                    variant="outline"
                    className="text-xs font-bold text-accent-700 border-accent-300 hover:bg-accent-50"
                  >
                    {isEvaluatingQuestion ? 'Grading...' : 'Check & Confirm Answer'}
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  onClick={() => setCurrentIdx((p) => Math.max(0, p - 1))}
                  disabled={currentIdx === 0}
                  variant="outline"
                  size="sm"
                  leftIcon={<ChevronLeft size={16} />}
                  className="text-xs font-semibold"
                >
                  Previous
                </Button>
                {currentIdx < practiceQuestions.length - 1 ? (
                  <Button
                    onClick={() => setCurrentIdx((p) => Math.min(practiceQuestions.length - 1, p + 1))}
                    size="sm"
                    className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
                    rightIcon={<ChevronRight size={16} />}
                  >
                    Next Question
                  </Button>
                ) : (
                  <Button
                    onClick={() => setShowConfirmSubmit(true)}
                    size="sm"
                    className="bg-[#477A55] hover:bg-emerald-700 text-white text-xs font-semibold"
                    rightIcon={<Check size={16} />}
                  >
                    Finish Session
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Palette Sidebar (Col 4) */}
          <div className="bg-white p-5 rounded-2xl border border-[#E5E5E5] shadow-xs space-y-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                Question Palette
              </h3>
              <p className="text-[11px] text-[#6B6B6B] mt-0.5">
                {answeredCount} of {practiceQuestions.length} answered
              </p>
            </div>

            {/* Grid of Numbered Tiles */}
            <div className="grid grid-cols-5 gap-2">
              {practiceQuestions.map((q, idx) => {
                const isAnswered = selectedAnswers[q.id] !== undefined;
                const isEvaluated = evaluatedAnswers[q.id] !== undefined;
                const isFlagged = flaggedForReview[q.id];
                const isCurrent = idx === currentIdx;

                return (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-9 rounded-lg font-bold text-xs flex items-center justify-center transition-all ${
                      isCurrent ? 'ring-2 ring-accent-600 ring-offset-1' : ''
                    } ${
                      isFlagged
                        ? 'bg-[#FBF5EC] text-[#8F652D] border border-[#B98542]/35'
                        : isEvaluated
                        ? evaluatedAnswers[q.id].isCorrect
                          ? 'bg-[#477A55] text-white'
                          : 'bg-[#FBF0F0]0 text-white'
                        : isAnswered
                        ? 'bg-accent-600 text-white'
                        : 'bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Palette Legend */}
            <div className="pt-4 border-t border-[#E5E5E5] space-y-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-accent-600" />
                <span className="text-[#6B6B6B]">Answered</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-[#477A55]" />
                <span className="text-[#6B6B6B]">Verified Correct</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-amber-200 border border-[#B98542]/35" />
                <span className="text-[#6B6B6B]">Flagged for review</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-[#F7F6F2] border border-[#E5E5E5]" />
                <span className="text-[#6B6B6B]">Not answered</span>
              </div>
            </div>
          </div>
        </div>

        {/* Abandon Session Confirmation Modal */}
        <Modal
          isOpen={showAbandonModal}
          onClose={() => setShowAbandonModal(false)}
          title="Exit Practice Session?"
          size="sm"
        >
          <div className="space-y-4 p-1 font-sans text-[#1D1D1D]">
            <p className="text-xs text-[#6B6B6B]">
              Are you sure you want to exit? Your answered questions have been recorded server-side, but exiting now will conclude the current session.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAbandonModal(false)}
                className="text-xs font-semibold"
              >
                Stay in Session
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setShowAbandonModal(false);
                  setView('dashboard');
                }}
                className="bg-[#B94A48] hover:bg-rose-700 text-white text-xs font-semibold"
              >
                Exit to Dashboard
              </Button>
            </div>
          </div>
        </Modal>

        {/* Submit Confirmation Modal */}
        <Modal
          isOpen={showConfirmSubmit}
          onClose={() => setShowConfirmSubmit(false)}
          title="Finish Practice Session?"
          size="sm"
        >
          <div className="space-y-4 p-1 font-sans text-[#1D1D1D]">
            <p className="text-xs text-[#6B6B6B]">
              You have selected <strong className="text-[#1D1D1D]">{answeredCount}</strong> of{' '}
              <strong className="text-[#1D1D1D]">{practiceQuestions.length}</strong> questions.
              {answeredCount < practiceQuestions.length && (
                <span className="block mt-1 text-[#B98542] font-semibold">
                  ⚠️ Unanswered questions will be scored as 0.
                </span>
              )}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowConfirmSubmit(false)}
                className="text-xs font-semibold"
              >
                Keep Practicing
              </Button>
              <Button
                size="sm"
                disabled={isSubmitting}
                onClick={handleFinalSubmit}
                className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
              >
                {isSubmitting ? 'Evaluating Session...' : 'Confirm & View Results'}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // RENDER VIEW 3: PRACTICE RESULTS & EXPLANATIONS
  // ───────────────────────────────────────────────────────────────────────────
  if (view === 'results' && resultsData) {
    const isPassed = resultsData.summary.accuracy >= 60;

    return (
      <div className="max-w-4xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
        {/* Score Card Banner */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-accent-600">
                  {resultsData.summary.domain} Evaluation
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]">
                  {resultsData.summary.difficulty}
                </span>
              </div>
              <h2 className="font-serif text-2xl font-medium text-[#1D1D1D] tracking-tight">
                Practice Session Completed
              </h2>
              <p className="text-xs text-[#6B6B6B]">
                Your answers have been verified and permanently recorded to ensure these questions do not repeat.
              </p>
            </div>

            {/* Score Pill */}
            <div className="p-4 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-center min-w-35">
              <span className="text-[10px] uppercase font-bold text-[#6B6B6B]">Final Score</span>
              <p className={`text-2xl font-serif font-medium mt-0.5 ${isPassed ? 'text-[#477A55]' : 'text-[#B98542]'}`}>
                {resultsData.summary.correctCount} / {resultsData.summary.totalQuestions}
              </p>
              <span className="text-xs font-bold text-[#6B6B6B]">{resultsData.summary.accuracy}% Accuracy</span>
            </div>
          </div>

          {/* Streak Update Notification */}
          {liveStreak && (
            <div className="p-4 rounded-xl bg-[#FBF5EC]0/10 border border-amber-500/20 text-[#1D1D1D] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#FBF5EC]0 text-white flex items-center justify-center shrink-0">
                  <Flame size={20} className="fill-white" />
                </span>
                <div>
                  <h4 className="text-xs font-semibold text-[#1D1D1D]">
                    Active Practice Streak: {liveStreak.currentStreak} Days
                  </h4>
                  <p className="text-[11px] text-[#8F652D]">
                    Practicing on consecutive calendar days advances your streak. Multiple sessions on the same calendar day count as one qualifying day.
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] uppercase font-bold text-[#B98542] block">Longest Record</span>
                <span className="text-xs font-serif font-medium text-[#1D1D1D]">{liveStreak.longestStreak} Days</span>
              </div>
            </div>
          )}

          {/* Topic Performance Breakdown */}
          {resultsData.summary.topicBreakdown && resultsData.summary.topicBreakdown.length > 0 && (
            <div className="space-y-3 pt-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                Topic Performance Breakdown
              </h4>
              <div className="grid sm:grid-cols-2 gap-3">
                {resultsData.summary.topicBreakdown.map((topicItem) => (
                  <div
                    key={topicItem.topic}
                    className="p-3 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] flex items-center justify-between"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#1D1D1D]">{topicItem.topic}</p>
                      <span className="text-[11px] text-[#6B6B6B]">
                        {topicItem.correct} of {topicItem.total} correct
                      </span>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-md ${
                        topicItem.accuracy >= 70
                          ? 'bg-[#EEF5F0] text-[#477A55]'
                          : topicItem.accuracy >= 50
                          ? 'bg-[#FBF5EC] text-[#8F652D]'
                          : 'bg-[#FBF0F0] text-[#B94A48]'
                      }`}
                    >
                      {topicItem.accuracy}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Practice Recommendations */}
          {resultsData.summary.recommendations && resultsData.summary.recommendations.length > 0 && (
            <div className="p-4 rounded-xl bg-accent-50/60 border border-accent-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-accent-900">
                <Lightbulb size={16} className="text-accent-600" />
                Recommended Next Steps
              </div>
              <ul className="text-xs text-accent-950 space-y-1 list-disc list-inside">
                {resultsData.summary.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Action Row */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <Button
              onClick={() => setView('dashboard')}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
              leftIcon={<Compass size={15} />}
            >
              Back to Aptitude Hub
            </Button>
            <Button
              onClick={() => handleOpenConfig(resultsData.summary.domain as AptitudeDomain)}
              variant="outline"
              className="text-xs font-semibold"
              rightIcon={<ArrowRight size={14} />}
            >
              Practice Another Set
            </Button>
          </div>
        </div>

        {/* Detailed Solutions Breakdown */}
        <div className="space-y-4">
          <h3 className="text-base font-bold text-[#1D1D1D]">
            Question Review & In-Depth Explanations
          </h3>

          <div className="space-y-4">
            {resultsData.review.map((res, idx) => (
              <div
                key={res.questionId}
                className={`p-5 rounded-2xl bg-white border shadow-xs space-y-4 ${
                  res.isCorrect ? 'border-[#477A55]/25' : 'border-[#B94A48]/25'
                }`}
              >
                {/* Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]">
                      Question {idx + 1} • {res.topic}
                    </span>
                    <span className="text-xs font-semibold text-[#6B6B6B]">({res.difficulty})</span>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      res.isCorrect
                        ? 'bg-[#EEF5F0] text-[#477A55] border border-[#477A55]/25'
                        : 'bg-[#FBF0F0] text-[#B94A48] border border-[#B94A48]/25'
                    }`}
                  >
                    {res.isCorrect ? (
                      <>
                        <Check size={13} /> Correct (+1)
                      </>
                    ) : (
                      <>
                        <AlertCircle size={13} /> Incorrect (0)
                      </>
                    )}
                  </span>
                </div>

                {/* Question */}
                <p className="text-sm font-bold text-[#1D1D1D] leading-relaxed whitespace-pre-line">
                  {res.question}
                </p>

                {/* Options Review */}
                <div className="space-y-1.5 pt-1">
                  {res.options.map((opt, optIdx) => {
                    const isUserSelection = res.selectedOption === optIdx;
                    const isCorrectAnswer = res.correctIndex === optIdx;

                    let optionStyle = 'border-[#E5E5E5] bg-white text-[#6B6B6B]';
                    if (isCorrectAnswer) {
                      optionStyle = 'border-[#477A55]/35 bg-[#EEF5F0] text-emerald-900 font-semibold';
                    } else if (isUserSelection && !res.isCorrect) {
                      optionStyle = 'border-[#B94A48]/35 bg-[#FBF0F0] text-rose-900 font-semibold';
                    }

                    return (
                      <div
                        key={optIdx}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${optionStyle}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{String.fromCharCode(65 + optIdx)}.</span>
                          <span>{opt}</span>
                        </div>
                        {isCorrectAnswer && (
                          <span className="text-[10px] font-bold uppercase text-[#477A55]">Correct Answer</span>
                        )}
                        {isUserSelection && !res.isCorrect && (
                          <span className="text-[10px] font-bold uppercase text-[#B94A48]">Your Selection</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Explanation Box */}
                {res.explanation && (
                  <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-1 text-xs">
                    <span className="font-bold text-[#1D1D1D] flex items-center gap-1.5">
                      <Sparkles size={13} className="text-accent-600" />
                      Step-by-Step Solution
                    </span>
                    <p className="text-[#6B6B6B] leading-relaxed">{res.explanation}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
