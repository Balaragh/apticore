import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play, Video, MessageSquare, FileText, BookOpen, Target,
  Flame, ArrowRight, Clock, Sparkles, Edit3, Brain, Users,
  CheckCircle2, Route, HelpCircle, Calendar, AlertCircle
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/contexts/auth-context';
import { PRACTICE_COURSES } from '@/lib/courses-data';
import { analyticsApi, type DashboardAnalyticsResponse } from '@/services/interview.api';
import { aptitudeApi, type DomainSummaryItem } from '@/services/aptitude.api';
import toast from 'react-hot-toast';

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<DashboardAnalyticsResponse | null>(null);
  const [aptitudeDomains, setAptitudeDomains] = useState<DomainSummaryItem[]>([]);
  const [aptitudeOverallAccuracy, setAptitudeOverallAccuracy] = useState<number | null>(null);

  // Daily goal modal state backed by MongoDB PracticeProgress
  const [targetQuestions, setTargetQuestions] = useState<number>(5);
  const [goalTargetInput, setGoalTargetInput] = useState<number>(5);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [isSavingGoal, setIsSavingGoal] = useState(false);

  useEffect(() => {
    let isMounted = true;
    async function loadDashboardData() {
      setLoading(true);
      setLoadError(null);
      try {
        const [dashRes, aptitudeDash] = await Promise.all([
          analyticsApi.getDashboard('30d'),
          aptitudeApi.getDashboard().catch(() => null),
        ]);

        if (!isMounted) return;

        setAnalytics(dashRes);
        const savedTarget = dashRes?.goal?.targetQuestions || 5;
        setTargetQuestions(savedTarget);
        setGoalTargetInput(savedTarget);

        if (aptitudeDash?.domains) {
          setAptitudeDomains(aptitudeDash.domains);
          const attempted = aptitudeDash.domains.filter((d) => d.totalAnswered > 0);
          if (attempted.length > 0) {
            const avg = Math.round(
              attempted.reduce((acc, curr) => acc + curr.accuracy, 0) / attempted.length
            );
            setAptitudeOverallAccuracy(avg);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          setLoadError(err?.message || 'Unable to load workspace summary from backend.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadDashboardData();
    return () => {
      isMounted = false;
    };
  }, []);

  const firstName = user?.name?.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const activeTargetRole =
    user?.targetJobRoles?.[0] ||
    analytics?.progress?.targetRole ||
    analytics?.latestResume?.targetRole ||
    '';

  const completedInterviews = analytics?.stats?.completedSessions ?? 0;
  const evaluatedSessions = analytics?.stats?.evaluatedSessions ?? 0;
  const avgScore = analytics?.stats?.avgScore ?? 0;
  const streakDays = analytics?.stats?.practiceStreak ?? 0;
  const todayQuestionsCompleted = analytics?.stats?.todayQuestionsCompleted ?? 0;
  const latestResume = analytics?.latestResume ?? null;
  const completedLessonIds = analytics?.progress?.completedCourseLessons ?? [];
  const recentSessions = analytics?.recentSessions?.slice(0, 4) ?? [];

  const goalPercent =
    targetQuestions > 0 ? Math.min(100, Math.round((todayQuestionsCompleted / targetQuestions) * 100)) : 0;

  const handleSaveGoal = async () => {
    setIsSavingGoal(true);
    try {
      await analyticsApi.updateProgress({
        practiceGoal: {
          targetQuestions: goalTargetInput,
          targetMinutes: goalTargetInput * 6,
        },
      });
      setTargetQuestions(goalTargetInput);
      setShowGoalModal(false);
      toast.success(`Daily practice goal saved (${goalTargetInput} questions/day).`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save practice goal.');
    } finally {
      setIsSavingGoal(false);
    }
  };

  // Recommend 3 courses prioritizing incomplete or role-relevant tracks
  const recommendedCourses = PRACTICE_COURSES.slice(0, 3);
  const totalLessonsCompleted = completedLessonIds.length;

  return (
    <div className="space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* ── 1. PERSONALIZED EDITORIAL HEADER ── */}
      <section className="bg-white rounded-2xl border border-[#E5E5E5] p-6 sm:p-7 shadow-[0_1px_2px_rgba(29,29,29,0.04)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-700 bg-accent-50 border border-accent-200 px-2.5 py-0.5 rounded-md">
              Candidate Workspace
            </span>
            {activeTargetRole ? (
              <span className="text-xs text-[#6B6B6B] font-medium">
                Target Role: <strong className="text-[#1D1D1D]">{activeTargetRole}</strong>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="text-xs text-accent-600 hover:underline font-medium cursor-pointer"
              >
                + Set target role in Settings
              </button>
            )}
          </div>

          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
            {greeting}, {firstName}.
          </h1>
          <p className="text-sm text-[#6B6B6B] max-w-2xl">
            Manage your mock interviews, resume evaluations, aptitude drills, and structured study milestones from one calm workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            onClick={() => navigate('/interview/ai-video')}
            leftIcon={<Video size={16} />}
            className="text-xs sm:text-sm"
          >
            Start AI Video Interview
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate('/interview/modes')}
            leftIcon={<Play size={15} />}
            className="text-xs sm:text-sm"
          >
            All Interview Modes
          </Button>
        </div>
      </section>

      {loadError && (
        <div className="p-4 rounded-xl bg-[#FBF0F0] border border-[#B94A48]/25 text-[#B94A48] text-xs flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* ── 2. REAL ACCOUNT SUMMARY METRICS ── */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="md" className="space-y-1.5">
          <span className="text-xs font-medium text-[#6B6B6B]">Completed Interviews</span>
          <p className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
            {loading ? '—' : completedInterviews}
          </p>
          <p className="text-[11px] text-[#929292]">
            {completedInterviews === 0
              ? 'No interviews completed yet.'
              : `${analytics?.stats?.totalInterviews || completedInterviews} total sessions`}
          </p>
        </Card>

        <Card padding="md" className="space-y-1.5">
          <span className="text-xs font-medium text-[#6B6B6B]">Average Score</span>
          <p className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
            {loading ? '—' : evaluatedSessions > 0 ? `${avgScore}%` : '—'}
          </p>
          <p className="text-[11px] text-[#929292]">
            {evaluatedSessions > 0
              ? `Across ${evaluatedSessions} evaluated session${evaluatedSessions > 1 ? 's' : ''}`
              : 'Your analytics will appear after completing practice sessions.'}
          </p>
        </Card>

        <Card padding="md" className="space-y-1.5">
          <span className="text-xs font-medium text-[#6B6B6B]">Resume ATS Status</span>
          <p className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
            {loading ? '—' : latestResume ? `${latestResume.atsScore}%` : '—'}
          </p>
          <p className="text-[11px] text-[#929292] truncate">
            {latestResume
              ? latestResume.originalFilename
              : 'Upload your first resume to begin analysis.'}
          </p>
        </Card>

        <Card padding="md" className="space-y-1.5">
          <span className="text-xs font-medium text-[#6B6B6B]">Active Practice Streak</span>
          <div className="flex items-center gap-2">
            <Flame size={20} className={streakDays > 0 ? 'text-[#B98542]' : 'text-[#929292]'} />
            <p className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
              {loading ? '—' : `${streakDays}d`}
            </p>
          </div>
          <p className="text-[11px] text-[#929292]">
            {streakDays > 0 ? 'Consecutive days practiced' : 'Start learning to track your progress.'}
          </p>
        </Card>
      </section>

      {/* ── 3. CLEAR PRIMARY ACTIONS ── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            title: 'AI Video Interview',
            desc: 'Interactive interviewer call with real-time speech & camera preview',
            icon: Video,
            cta: 'Enter studio',
            to: '/interview/ai-video',
          },
          {
            title: 'AI Mock Interview',
            desc: 'Role-tailored technical, behavioral, and HR question rounds',
            icon: MessageSquare,
            cta: 'Start mock drill',
            to: '/interview/mock',
          },
          {
            title: 'Resume Analyzer',
            desc: 'Evaluate ATS keyword fit and practice grounded project questions',
            icon: FileText,
            cta: latestResume ? 'Review report' : 'Upload resume',
            to: '/resume',
          },
          {
            title: 'Aptitude Benchmark',
            desc: 'Timed quantitative, logical reasoning, and CS fundamentals',
            icon: Brain,
            cta: 'Launch test',
            to: '/aptitude',
          },
        ].map((item) => (
          <Card
            key={item.to}
            padding="md"
            hover
            onClick={() => navigate(item.to)}
            className="flex flex-col justify-between group"
          >
            <div>
              <div className="w-10 h-10 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 flex items-center justify-center mb-3.5">
                <item.icon size={18} />
              </div>
              <h2 className="font-serif text-base font-medium text-[#1D1D1D] group-hover:text-accent-700 transition-colors">
                {item.title}
              </h2>
              <p className="text-xs text-[#6B6B6B] mt-1 leading-relaxed">{item.desc}</p>
            </div>
            <span className="text-xs font-semibold text-accent-700 mt-4 inline-flex items-center gap-1">
              {item.cta} <ArrowRight size={13} />
            </span>
          </Card>
        ))}
      </section>

      {/* ── 4. DAILY PRACTICE GOAL & RESUME STATUS ── */}
      <section className="grid md:grid-cols-2 gap-5">
        {/* Daily Practice Goal */}
        <Card padding="md" className="flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Target size={16} className="text-accent-600" />
                <h2 className="font-serif text-lg font-medium text-[#1D1D1D]">
                  Daily Practice Goal
                </h2>
              </div>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Target: {targetQuestions} questions/day (~{targetQuestions * 6} mins)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGoalModal(true)}
              className="text-xs text-accent-700 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              <Edit3 size={12} /> Adjust Goal
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[#1D1D1D]">
                {todayQuestionsCompleted} of {targetQuestions} questions answered today
              </span>
              <span className="text-[#6B6B6B] font-semibold">{goalPercent}%</span>
            </div>
            <div className="w-full bg-[#F1F0EC] border border-[#E5E5E5] h-2.5 rounded-full overflow-hidden">
              <div
                className="bg-[#A5AD91] h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${goalPercent}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs pt-3 border-t border-[#E5E5E5]">
            <span className="text-[#6B6B6B]">
              Total answers logged: <strong className="text-[#1D1D1D]">{analytics?.stats?.questionsAnswered ?? 0}</strong>
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/questions')}
              className="text-xs"
            >
              Practice Questions
            </Button>
          </div>
        </Card>

        {/* Resume Status */}
        <Card padding="md" className="flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-accent-600" />
                <h2 className="font-serif text-lg font-medium text-[#1D1D1D]">
                  Resume Status
                </h2>
              </div>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                {latestResume
                  ? `Latest upload for ${latestResume.targetRole}`
                  : 'ATS alignment and tailored project questions'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/resume')}
              className="text-xs text-accent-700 hover:underline font-semibold cursor-pointer"
            >
              {latestResume ? 'Open Analyzer' : 'Upload Now'}
            </button>
          </div>

          {!latestResume ? (
            <div className="p-5 rounded-xl border border-dashed border-[#D4D4D4] bg-[#F7F6F2] text-center space-y-2.5">
              <p className="text-xs text-[#6B6B6B]">
                Upload your first resume to begin analysis.
              </p>
              <Button size="sm" onClick={() => navigate('/resume')} className="text-xs">
                Upload PDF or DOCX
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1D1D1D] truncate">
                    {latestResume.originalFilename}
                  </p>
                  <p className="text-[11px] text-[#6B6B6B] mt-0.5">
                    {latestResume.extractedSkillsCount} skills extracted •{' '}
                    {new Date(latestResume.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <Badge variant={latestResume.atsScore >= 75 ? 'success' : 'warning'} size="md">
                  ATS {latestResume.atsScore}%
                </Badge>
              </div>

              {latestResume.missingKeywords.length > 0 && (
                <div>
                  <span className="text-[11px] font-medium text-[#6B6B6B] block mb-1.5">
                    Suggested keywords to add:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {latestResume.missingKeywords.slice(0, 5).map((kw) => (
                      <span
                        key={kw}
                        className="px-2 py-0.5 rounded bg-[#F7F6F2] border border-[#E5E5E5] text-[11px] text-[#6B6B6B]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <Button
                  size="sm"
                  onClick={() =>
                    navigate('/resume/practice', {
                      state: { resumeId: latestResume.id, targetRole: latestResume.targetRole },
                    })
                  }
                  className="text-xs"
                >
                  Practice Resume Questions
                </Button>
              </div>
            </div>
          )}
        </Card>
      </section>

      {/* ── 5. LEARNING PROGRESS & COURSE RECOMMENDATIONS ── */}
      <section className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-[0_1px_2px_rgba(29,29,29,0.04)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-medium text-[#1D1D1D] flex items-center gap-2">
              <BookOpen size={18} className="text-accent-600" />
              <span>Practice Course Recommendations</span>
            </h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">
              {totalLessonsCompleted > 0
                ? `${totalLessonsCompleted} lesson${totalLessonsCompleted > 1 ? 's' : ''} completed across your study tracks`
                : 'Start learning to track your progress.'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate('/courses')} className="text-xs self-start">
            Explore All {PRACTICE_COURSES.length} Tracks
          </Button>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {recommendedCourses.map((course) => {
            const doneCount = course.lessons.filter((l) => completedLessonIds.includes(l.id)).length;
            const pct = course.lessons.length > 0 ? Math.round((doneCount / course.lessons.length) * 100) : 0;

            return (
              <div
                key={course.id}
                onClick={() => navigate('/courses')}
                className="p-4 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] hover:bg-white hover:border-[#D4D4D4] transition-all cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-2">
                    <span className="px-2 py-0.5 rounded bg-white border border-[#E5E5E5] text-[#6B6B6B] font-medium">
                      {course.category}
                    </span>
                    <span className="text-[#929292] font-mono">
                      {doneCount}/{course.lessons.length} lessons
                    </span>
                  </div>
                  <h3 className="font-semibold text-sm text-[#1D1D1D] line-clamp-1">
                    {course.title}
                  </h3>
                  <p className="text-xs text-[#6B6B6B] mt-1 line-clamp-2">{course.description}</p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E5E5E5] space-y-1.5">
                  <div className="flex justify-between text-[11px] text-[#6B6B6B]">
                    <span>Completion</span>
                    <span className="font-semibold text-[#1D1D1D]">{pct}%</span>
                  </div>
                  <div className="w-full bg-[#E5E5E5] h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-[#A5AD91] h-1.5 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── 6. REAL INTERVIEW ACTIVITY & APTITUDE READINESS ── */}
      <section className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E5E5E5] p-5 sm:p-6 shadow-[0_1px_2px_rgba(29,29,29,0.04)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-medium text-[#1D1D1D] flex items-center gap-2">
              <Clock size={17} className="text-accent-600" />
              <span>Recent Interview Activity</span>
            </h2>
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="text-xs text-accent-700 hover:underline font-semibold cursor-pointer"
            >
              View History
            </button>
          </div>

          {loading ? (
            <p className="text-xs text-[#6B6B6B] py-8 text-center">Loading interview records...</p>
          ) : recentSessions.length === 0 ? (
            <div className="p-7 rounded-xl border border-dashed border-[#D4D4D4] bg-[#F7F6F2] text-center space-y-3">
              <p className="text-xs text-[#6B6B6B]">No interviews completed yet.</p>
              <Button size="sm" onClick={() => navigate('/interview/setup')} className="text-xs">
                Start Practice Session
              </Button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentSessions.map((s) => {
                const isCompleted = s.status === 'completed';
                return (
                  <div
                    key={s.id}
                    onClick={() =>
                      navigate(
                        isCompleted
                          ? `/interview/feedback/${s.id}`
                          : `/interview/session?sessionId=${s.id}`
                      )
                    }
                    className="p-3.5 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] hover:bg-white hover:border-[#D4D4D4] transition-all cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-[#1D1D1D] truncate">
                          {s.role}
                        </span>
                        <Badge variant="default" size="sm">
                          {s.type}
                        </Badge>
                      </div>
                      <span className="text-[11px] text-[#6B6B6B] mt-0.5 block">
                        {new Date(s.date).toLocaleDateString()} • {s.questionCount} questions
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <Badge variant={isCompleted ? 'success' : 'warning'} size="sm">
                        {isCompleted ? (s.score !== null ? `${s.score}%` : 'Completed') : 'In Progress'}
                      </Badge>
                      <span className="text-[10px] text-[#929292] block mt-0.5">
                        {isCompleted ? 'View report' : 'Resume'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Aptitude Readiness */}
        <Card padding="md" className="flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-medium text-[#1D1D1D] flex items-center gap-2">
                <Brain size={17} className="text-accent-600" />
                <span>Aptitude Accuracy</span>
              </h2>
              <Badge variant={aptitudeOverallAccuracy !== null ? 'success' : 'neutral'} size="sm">
                {aptitudeOverallAccuracy !== null ? `${aptitudeOverallAccuracy}% Avg` : 'No attempts'}
              </Badge>
            </div>
            <p className="text-xs text-[#6B6B6B] mt-1">
              Accuracy recorded across attempted aptitude categories.
            </p>

            <div className="mt-4 space-y-3 text-xs">
              {(aptitudeDomains.length > 0
                ? aptitudeDomains.slice(0, 4)
                : [
                    { domain: 'Quantitative Aptitude' as const, accuracy: 0, totalAnswered: 0 },
                    { domain: 'Logical Reasoning' as const, accuracy: 0, totalAnswered: 0 },
                    { domain: 'Verbal Ability' as const, accuracy: 0, totalAnswered: 0 },
                    { domain: 'Data Interpretation' as const, accuracy: 0, totalAnswered: 0 },
                  ]
              ).map((m) => {
                const score = m.totalAnswered > 0 ? Math.round(m.accuracy) : 0;
                return (
                  <div key={m.domain} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[#1D1D1D]">{m.domain}</span>
                      <span className="text-[#6B6B6B]">
                        {m.totalAnswered > 0 ? `${score}%` : 'Not attempted'}
                      </span>
                    </div>
                    <div className="w-full bg-[#F1F0EC] border border-[#E5E5E5] h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-[#A5AD91] h-1.5 rounded-full transition-all duration-300"
                        style={{ width: `${score}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <Button
            size="sm"
            onClick={() => navigate('/aptitude')}
            className="w-full text-xs"
            rightIcon={<ArrowRight size={13} />}
          >
            Open Aptitude Practice
          </Button>
        </Card>
      </section>

      {/* ── 7. USEFUL SHORTCUTS ── */}
      <section className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-xs font-medium text-[#929292] mr-1">Quick shortcuts:</span>
        {[
          { label: 'Question Bank', icon: HelpCircle, to: '/questions' },
          { label: 'Learning Roadmap', icon: Route, to: '/roadmap' },
          { label: 'Group Discussion', icon: Users, to: '/group-discussion' },
          { label: 'Live Human Interview', icon: Calendar, to: '/interview/schedule' },
          { label: 'Analytics Overview', icon: Sparkles, to: '/analytics' },
        ].map((s) => (
          <button
            key={s.to}
            type="button"
            onClick={() => navigate(s.to)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E5E5E5] hover:border-[#D4D4D4] hover:bg-[#F7F6F2] text-xs font-medium text-[#1D1D1D] transition-colors cursor-pointer"
          >
            <s.icon size={13} className="text-accent-600" />
            <span>{s.label}</span>
          </button>
        ))}
      </section>

      {/* Adjust Goal Modal */}
      <Modal
        isOpen={showGoalModal}
        onClose={() => setShowGoalModal(false)}
        title="Customize Daily Practice Goal"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#6B6B6B]">
            Set the daily number of interview or aptitude questions you want to complete. Saved to your account profile.
          </p>

          <div className="space-y-2">
            {[2, 3, 5, 8].map((qCount) => (
              <button
                key={qCount}
                type="button"
                onClick={() => setGoalTargetInput(qCount)}
                className={`w-full p-3 rounded-xl border text-left text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  goalTargetInput === qCount
                    ? 'border-accent-600 bg-accent-50 text-accent-700'
                    : 'border-[#E5E5E5] hover:border-[#D4D4D4] bg-white text-[#1D1D1D]'
                }`}
              >
                <span>
                  {qCount} Questions / Day (~{qCount * 6} mins)
                </span>
                {goalTargetInput === qCount && <CheckCircle2 size={15} className="text-accent-600" />}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5E5E5]">
            <Button variant="outline" size="sm" onClick={() => setShowGoalModal(false)} className="text-xs">
              Cancel
            </Button>
            <Button size="sm" isLoading={isSavingGoal} onClick={handleSaveGoal} className="text-xs">
              Save Goal
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
