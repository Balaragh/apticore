import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, AreaChart, Area, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid
} from 'recharts';
import {
  BarChart3, TrendingUp, Clock, Flame, Target, ArrowUpRight,
  Download, CheckCircle2, AlertTriangle, Sparkles, Calendar, AlertCircle
} from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/progress-bar';
import { analyticsApi, type DashboardAnalyticsResponse } from '@/services/interview.api';
import { useLanguage } from '@/contexts/language-context';
import toast from 'react-hot-toast';

export default function AnalyticsPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [timeRange, setTimeRange] = useState<'7d' | '30d' | '6m'>('30d');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analyticsData, setAnalyticsData] = useState<DashboardAnalyticsResponse | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function fetchAnalytics() {
      try {
        setLoading(true);
        setErrorMsg(null);
        const data = await analyticsApi.getDashboard(timeRange);
        if (isMounted) {
          setAnalyticsData(data);
        }
      } catch (err: any) {
        if (isMounted) {
          setAnalyticsData(null);
          setErrorMsg(err?.message || 'Unable to load analytics from backend.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }
    fetchAnalytics();
    return () => {
      isMounted = false;
    };
  }, [timeRange]);

  const userStats = analyticsData?.stats;
  const hasRealInterviews = Boolean(userStats && userStats.totalInterviews > 0);
  const hasEvaluated = Boolean(userStats && (userStats.evaluatedSessions ?? 0) > 0);
  const hasEnoughForTrend = Boolean(userStats?.hasEnoughForTrend);

  const avgScore = hasEvaluated ? userStats!.avgScore : 0;
  const completedSessions = userStats?.completedSessions || 0;
  const totalSessions = userStats?.totalInterviews || 0;
  const streak = userStats?.practiceStreak || 0;
  const totalMinutes = userStats?.totalPracticeMinutes ?? 0;

  const formattedPracticeDuration =
    totalMinutes >= 60
      ? `${(totalMinutes / 60).toFixed(1)} hrs`
      : `${totalMinutes} mins`;

  const summaryStats = [
    {
      label: t('analytics.overallProficiency', 'Average Interview Score'),
      value: hasEvaluated ? `${avgScore}%` : '—',
      change: hasEnoughForTrend
        ? `${userStats!.improvementRate >= 0 ? '+' : ''}${userStats!.improvementRate}% trend across sessions`
        : hasEvaluated
        ? 'Complete 2+ evaluated sessions for trend'
        : 'No evaluated sessions yet',
      icon: TrendingUp,
    },
    {
      label: t('analytics.hoursSpent', 'Tracked Practice Time'),
      value: formattedPracticeDuration,
      change: `${userStats?.questionsAnswered || 0} answers recorded`,
      icon: Clock,
    },
    {
      label: t('analytics.sessionsDone', 'Interviews Completed'),
      value: completedSessions,
      change:
        totalSessions > 0
          ? `${totalSessions} total session${totalSessions > 1 ? 's' : ''} started`
          : 'No interviews completed yet.',
      icon: Target,
    },
    {
      label: t('analytics.streak', 'Practice Streak'),
      value: `${streak} days`,
      change: streak > 0 ? 'Active daily habit' : 'Start learning to track your progress.',
      icon: Flame,
    },
  ];

  const topicScores = Array.isArray(analyticsData?.topicScores) ? analyticsData.topicScores : [];
  const rangedSessionsList =
    analyticsData?.rangedSessions ?? analyticsData?.recentSessions ?? [];

  const evaluatedInRange = rangedSessionsList.filter((s) => s.score !== null && s.score > 0);

  const trajectoryData = evaluatedInRange
    .slice()
    .reverse()
    .map((s, idx) => ({
      date: s.date
        ? new Date(s.date).toLocaleDateString([], { month: 'short', day: 'numeric' })
        : `S${idx + 1}`,
      score: s.score || 0,
    }));

  const weeklyActivityData = rangedSessionsList
    .slice(0, 7)
    .reverse()
    .map((s) => ({
      day: s.date ? new Date(s.date).toLocaleDateString([], { weekday: 'short' }) : 'Session',
      questions: s.questionCount || 0,
      score: s.score || 0,
    }));

  const topTopics = topicScores.filter((t) => t.score >= 75);
  const focusTopics = topicScores.filter((t) => t.score < 75);

  const handleExport = () => {
    if (!analyticsData) {
      toast.error('No analytics available to export yet.');
      return;
    }
    const report = {
      generatedAt: new Date().toISOString(),
      timeRange,
      summary: {
        avgScore: hasEvaluated ? avgScore : null,
        completedSessions,
        totalSessions,
        streak,
        totalPracticeMinutes: totalMinutes,
      },
      topicScores,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `apticore_performance_report_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Performance report exported.');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
              Account Metrics
            </span>
            {hasRealInterviews && (
              <span className="text-xs font-medium text-accent-700 flex items-center gap-1">
                <CheckCircle2 size={13} /> Synced with backend records
              </span>
            )}
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] mt-1 tracking-tight">
            {t('analytics.title', 'Performance Analytics')}
          </h1>
          <p className="text-[#6B6B6B] text-sm mt-0.5">
            {t('analytics.subtitle', 'Track your interview scores, practice time, and rubric competencies over time.')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="p-1 rounded-xl bg-white border border-[#E5E5E5] flex items-center gap-1">
            {([
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: '6m', label: '6 Months' },
            ] as const).map((range) => (
              <button
                key={range.id}
                type="button"
                onClick={() => setTimeRange(range.id)}
                className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  timeRange === range.id
                    ? 'bg-accent-600 text-white'
                    : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={handleExport}
            className="text-xs"
          >
            Export JSON
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-[#FBF0F0] border border-[#B94A48]/25 text-[#B94A48] text-xs flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryStats.map((stat) => (
          <Card key={stat.label} padding="md">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#6B6B6B] font-medium">{stat.label}</span>
              <div className="w-9 h-9 rounded-xl bg-accent-50 border border-accent-200 flex items-center justify-center">
                <stat.icon size={17} className="text-accent-700" />
              </div>
            </div>
            <div className="mt-2.5">
              <p className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
                {loading ? '—' : stat.value}
              </p>
              <p className="text-[11px] text-[#929292] mt-1 flex items-center gap-1">
                {hasEnoughForTrend && stat.label.includes('Score') && (
                  <ArrowUpRight size={12} className="text-accent-600" />
                )}
                <span>{stat.change}</span>
              </p>
            </div>
          </Card>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Progression Over Time */}
        <Card padding="lg">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="flex items-center justify-between w-full text-base">
              <span>Score Trajectory ({timeRange.toUpperCase()})</span>
              <Badge variant={hasEnoughForTrend ? 'success' : 'neutral'} size="sm">
                {hasEnoughForTrend
                  ? `${userStats!.improvementRate >= 0 ? '+' : ''}${userStats!.improvementRate}% overall`
                  : 'Baseline'}
              </Badge>
            </CardTitle>
          </CardHeader>

          {trajectoryData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center border border-dashed border-[#D4D4D4] bg-[#F7F6F2] rounded-xl p-6 text-center">
              <BarChart3 className="text-[#929292] mb-2" size={30} />
              <p className="text-xs font-semibold text-[#1D1D1D]">
                Your analytics will appear after completing practice sessions.
              </p>
              <p className="text-[11px] text-[#6B6B6B] mt-1 max-w-xs">
                Finish an evaluated interview inside this time range to see your score progression chart.
              </p>
              <Button
                size="sm"
                onClick={() => navigate('/interview/mock')}
                className="mt-3 text-xs"
              >
                Start First Interview
              </Button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trajectoryData}>
                  <defs>
                    <linearGradient id="sageScoreGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#A5AD91" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#A5AD91" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                  <XAxis dataKey="date" stroke="#6B6B6B" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#6B6B6B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E5E5',
                      borderRadius: '8px',
                      color: '#1D1D1D',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [`${val}%`, 'Score']}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#1D1D1D"
                    strokeWidth={2.25}
                    fillOpacity={1}
                    fill="url(#sageScoreGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Chart 2: Session Activity */}
        <Card padding="lg">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="flex items-center justify-between w-full text-base">
              <span>Session Distribution ({timeRange.toUpperCase()})</span>
              <span className="text-xs font-sans font-normal text-[#6B6B6B]">
                {rangedSessionsList.length} session{rangedSessionsList.length === 1 ? '' : 's'}
              </span>
            </CardTitle>
          </CardHeader>

          {weeklyActivityData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center border border-dashed border-[#D4D4D4] bg-[#F7F6F2] rounded-xl p-6 text-center">
              <Calendar className="text-[#929292] mb-2" size={30} />
              <p className="text-xs font-semibold text-[#1D1D1D]">No interviews completed yet.</p>
              <p className="text-[11px] text-[#6B6B6B] mt-1 max-w-xs">
                Your session history and aptitude assessments will appear here once recorded.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate('/aptitude')}
                className="mt-3 text-xs"
              >
                Open Aptitude Tests
              </Button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyActivityData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                  <XAxis dataKey="day" stroke="#6B6B6B" fontSize={11} />
                  <YAxis stroke="#6B6B6B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E5E5',
                      borderRadius: '8px',
                      color: '#1D1D1D',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="questions" fill="#A5AD91" radius={[4, 4, 0, 0]} name="Questions" />
                  <Bar dataKey="score" fill="#1D1D1D" radius={[4, 4, 0, 0]} name="Score %" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Competency Breakdown */}
      <Card padding="lg">
        <CardHeader className="p-0 pb-4">
          <CardTitle className="flex items-center justify-between w-full text-base">
            <span>Evaluated Rubric Competencies</span>
            <span className="text-xs font-sans font-normal text-[#6B6B6B]">Target: 75%+</span>
          </CardTitle>
        </CardHeader>

        {topicScores.length === 0 ? (
          <div className="p-6 text-center border border-dashed border-[#D4D4D4] bg-[#F7F6F2] rounded-xl space-y-2.5">
            <p className="text-xs text-[#6B6B6B]">
              Your analytics will appear after completing practice sessions.
            </p>
            <Button size="sm" onClick={() => navigate('/interview/setup')} className="text-xs">
              Start Practice Session
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {topicScores.map((item) => (
              <div key={item.topic} className="space-y-2 p-4 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1D1D1D]">{item.topic}</span>
                  <span className="font-bold text-accent-700">{item.score}%</span>
                </div>
                <ProgressBar
                  value={item.score}
                  variant={item.score >= 80 ? 'success' : item.score >= 70 ? 'accent' : 'warning'}
                  size="sm"
                />
                <p className="text-[11px] text-[#929292]">
                  Evaluated across {item.sessions} session{item.sessions > 1 ? 's' : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Strengths & Focus Areas */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card padding="lg">
          <h3 className="font-serif text-base font-medium text-[#1D1D1D] flex items-center gap-2 mb-3">
            <CheckCircle2 size={16} className="text-accent-600" />
            Strongest Evaluated Areas
          </h3>
          {topTopics.length === 0 ? (
            <p className="text-xs text-[#6B6B6B]">
              Areas scoring 75% or above in real evaluations will be listed here.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {topTopics.map((item) => (
                <div
                  key={item.topic}
                  className="p-3 rounded-xl bg-accent-50 border border-accent-200 flex items-center justify-between"
                >
                  <span className="font-medium text-[#1D1D1D]">{item.topic}</span>
                  <Badge variant="success" size="sm">
                    {item.score}%
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="lg">
          <h3 className="font-serif text-base font-medium text-[#1D1D1D] flex items-center gap-2 mb-3">
            <AlertTriangle size={16} className="text-[#B98542]" />
            Recommended Practice Focus
          </h3>
          {focusTopics.length === 0 ? (
            <p className="text-xs text-[#6B6B6B]">
              No low-scoring rubric areas flagged yet. Complete evaluated interviews to surface focus areas.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {focusTopics.map((item) => (
                <div
                  key={item.topic}
                  className="p-3 rounded-xl bg-[#FBF5EC] border border-[#B98542]/25 flex items-center justify-between"
                >
                  <span className="font-medium text-[#1D1D1D]">{item.topic}</span>
                  <Badge variant="warning" size="sm">
                    {item.score}%
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom CTA */}
      <Card padding="lg" className="border-accent-200 bg-accent-50/40">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-accent-200 text-accent-700 flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div>
              <h4 className="font-serif text-base font-medium text-[#1D1D1D]">
                Continue Building Evidence
              </h4>
              <p className="text-xs text-[#6B6B6B]">
                Every completed mock session updates your rubric breakdown automatically.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" onClick={() => navigate('/interview/mock')} className="text-xs">
              Start Mock Interview
            </Button>
            <Button size="sm" variant="outline" onClick={() => navigate('/courses')} className="text-xs">
              Explore Courses
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
