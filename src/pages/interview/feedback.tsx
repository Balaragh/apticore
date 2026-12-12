import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ResponsiveContainer,
} from 'recharts';
import {
  Trophy, CheckCircle2, AlertTriangle, ArrowRight, RefreshCw, Download,
  BookOpen, ChevronDown, ChevronUp, Share2, Sparkles, MessageSquare,
  Shield, Star, Users, Calendar, Video, ArrowLeft, Loader2
} from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/progress-bar';
import { ApiError } from '@/lib/api-client';
import { interviewApi } from '@/services/interview.api';
import { useAuth } from '@/contexts/auth-context';
import { useLanguage } from '@/contexts/language-context';
import toast from 'react-hot-toast';

export default function InterviewFeedbackPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);

  // Feedback & Session Data
  const [liveEvaluation] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [realFeedback, setRealFeedback] = useState<any | null>(null);
  const [sessionData, setSessionData] = useState<any | null>(null);
  const [sessionResponses, setSessionResponses] = useState<any[]>([]);

  useEffect(() => {
    if (!id) return;
    let isMounted = true;

    async function fetchFeedbackData() {
      try {
        setLoading(true);
        setAccessError(null);
        const sessionId = String(id);
        let deniedMsg: string | null = null;

        const handleAuthError = (err: unknown) => {
          if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
            deniedMsg = err.message || 'You do not have permission to view this evaluation.';
          }
          return null;
        };

        const [fb, session, responses] = await Promise.all([
          interviewApi.getFeedback(sessionId).catch(handleAuthError),
          interviewApi.getSession(sessionId).catch(handleAuthError),
          interviewApi.getSessionResponses(sessionId).catch(() => []),
        ]);

        if (isMounted) {
          if (deniedMsg && !fb && !session) {
            setAccessError(deniedMsg);
            toast.error(deniedMsg);
          }
          if (fb) {
            setRealFeedback(fb);
          }
          setSessionData(session);
          setSessionResponses(responses || []);
        }
      } catch (err: any) {
        if (isMounted && err instanceof ApiError && (err.status === 403 || err.status === 401)) {
          setAccessError(err.message);
        }
        console.warn('Feedback data retrieval notice:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchFeedbackData();
    return () => {
      isMounted = false;
    };
  }, [id]);

  const toggleExpand = (qId: string) => {
    setExpandedQuestion(expandedQuestion === qId ? null : qId);
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-success-600';
    if (score >= 65) return 'text-warning-600';
    return 'text-error-600';
  };

  // ─── Case 1: Real Live Interview Evaluation ──────────────────────────────
  if (liveEvaluation) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
        {/* Top Navigation & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-xs">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-accent-600/10 text-accent-600 border border-accent-600/20">
                {language === 'ta' ? 'அதிகாரப்பூர்வ மதிப்பீடு' : language === 'hi' ? 'आधिकारिक मूल्यांकन' : 'Official Interview Assessment'}
              </span>
              <span className="text-xs text-[#6B6B6B] font-mono">Room: {liveEvaluation.roomCode}</span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
              {language === 'ta' ? 'விண்ணப்பதாரர் மதிப்பீட்டு அறிக்கை' : language === 'hi' ? 'उम्मीदवार मूल्यांकन रिपोर्ट' : 'Candidate Evaluation Report'}
            </h1>
            <p className="text-xs sm:text-sm text-[#6B6B6B] mt-0.5">
              Candidate: <strong className="text-[#1D1D1D]">{liveEvaluation.candidateName}</strong> • Role:{' '}
              <strong className="text-[#1D1D1D]">{liveEvaluation.role}</strong> • Evaluated by{' '}
              <strong className="text-[#1D1D1D]">{liveEvaluation.interviewerName}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/interview/schedule')}
              className="text-xs flex items-center gap-1.5 bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
            >
              <ArrowLeft size={14} />
              {language === 'ta' ? 'அனைத்து நேர்காணல்கள்' : language === 'hi' ? 'सभी इंटरव्यू' : 'All Interviews'}
            </Button>
            <Button
              size="sm"
              onClick={() => navigate(`/interview/live/${liveEvaluation.roomCode}?role=interviewer`)}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs flex items-center gap-1.5 shadow-xs"
            >
              <Video size={14} />
              {language === 'ta' ? 'அறைக்கு மீண்டும் செல்' : language === 'hi' ? 'रूम में वापस जाएं' : 'Re-enter Room'}
            </Button>
          </div>
        </div>

        {/* Executive Summary Card with Recommendation */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs grid sm:grid-cols-12 gap-6 items-center">
          <div className="sm:col-span-8 space-y-2">
            <div className="flex items-center gap-3">
              <span
                className={`text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider ${
                  liveEvaluation.recommendation === 'strong-hire'
                    ? 'bg-success-600/10 text-success-600 border border-success-600/30'
                    : liveEvaluation.recommendation === 'hire'
                    ? 'bg-accent-600/10 text-accent-600 border border-accent-600/30'
                    : liveEvaluation.recommendation === 'weak-hire'
                    ? 'bg-warning-600/10 text-warning-600 border border-warning-600/30'
                    : 'bg-error-600/10 text-error-600 border border-error-600/30'
                }`}
              >
                Recommendation: {liveEvaluation.recommendation.replace('-', ' ')}
              </span>
              <span className="text-xs text-[#6B6B6B]">
                Submitted on {new Date(liveEvaluation.submittedAt).toLocaleDateString()}
              </span>
            </div>

            <h2 className="text-lg font-bold text-[#1D1D1D]">
              {language === 'ta' ? 'மதிப்பீட்டாளர் சுருக்கம்' : language === 'hi' ? 'साक्षात्कारकर्ता सारांश' : 'Interviewer Executive Narrative'}
            </h2>
            <p className="text-xs sm:text-sm text-[#6B6B6B] leading-relaxed">
              {liveEvaluation.publicFeedback}
            </p>
          </div>

          {/* Overall Composite Score */}
          <div className="sm:col-span-4 bg-[#F7F6F2] rounded-xl p-5 border border-[#E5E5E5] text-center space-y-1">
            <span className="text-[11px] font-semibold text-[#6B6B6B] uppercase tracking-wider">
              {t('feedback.compositeRating', 'Composite Rating')}
            </span>
            <div className="text-4xl font-serif font-medium text-[#1D1D1D] flex items-center justify-center gap-1">
              <span>{liveEvaluation.overallRating}</span>
              <span className="text-lg font-bold text-[#6B6B6B]">/ 5.0</span>
            </div>
            <div className="flex justify-center gap-1 pt-1 text-warning-600">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  size={15}
                  fill={s <= Math.round(liveEvaluation.overallRating) ? 'currentColor' : 'none'}
                />
              ))}
            </div>
          </div>
        </div>

        {/* 3 Core Competency Scorecards */}
        <div className="grid sm:grid-cols-3 gap-4">
          <Card padding="md" className="space-y-2 bg-white border-[#E5E5E5] shadow-xs">
            <span className="text-xs font-bold text-[#6B6B6B] uppercase tracking-wider">
              {t('feedback.techAccuracy', 'Technical Knowledge')}
            </span>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-serif font-medium text-[#1D1D1D]">
                {liveEvaluation.technicalScore} / 5
              </span>
              <div className="flex text-warning-600">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={14}
                    fill={s <= liveEvaluation.technicalScore ? 'currentColor' : 'none'}
                  />
                ))}
              </div>
            </div>
            <ProgressBar value={(liveEvaluation.technicalScore / 5) * 100} variant="accent" size="sm" />
            <p className="text-[11px] text-[#6B6B6B]">Architecture foundations, framework internals & trade-offs.</p>
          </Card>

          <Card padding="md" className="space-y-2 bg-white border-[#E5E5E5] shadow-xs">
            <span className="text-xs font-bold text-[#6B6B6B] uppercase tracking-wider">
              {language === 'ta' ? 'சிக்கல் தீர்க்கும் திறன் & நிரலாக்கம்' : language === 'hi' ? 'समस्या निवारण एवं कोडिंग' : 'Problem Solving & Live Code'}
            </span>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-serif font-medium text-[#1D1D1D]">
                {liveEvaluation.problemSolvingScore} / 5
              </span>
              <div className="flex text-warning-600">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={14}
                    fill={s <= liveEvaluation.problemSolvingScore ? 'currentColor' : 'none'}
                  />
                ))}
              </div>
            </div>
            <ProgressBar value={(liveEvaluation.problemSolvingScore / 5) * 100} variant="success" size="sm" />
            <p className="text-[11px] text-[#6B6B6B]">Algorithm clarity, code hygiene, and edge-case handling.</p>
          </Card>

          <Card padding="md" className="space-y-2 bg-white border-[#E5E5E5] shadow-xs">
            <span className="text-xs font-bold text-[#6B6B6B] uppercase tracking-wider">
              {t('feedback.communication', 'Communication & Articulation')}
            </span>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-serif font-medium text-[#1D1D1D]">
                {liveEvaluation.communicationScore} / 5
              </span>
              <div className="flex text-warning-600">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={14}
                    fill={s <= liveEvaluation.communicationScore ? 'currentColor' : 'none'}
                  />
                ))}
              </div>
            </div>
            <ProgressBar value={(liveEvaluation.communicationScore / 5) * 100} variant="accent" size="sm" />
            <p className="text-[11px] text-[#6B6B6B]">Active listening, structured thinking, and collaborative demeanor.</p>
          </Card>
        </div>

        {/* Strengths & Growth Areas */}
        <div className="grid md:grid-cols-2 gap-6">
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
            <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2 mb-3">
              <CheckCircle2 size={16} className="text-success-600" />
              {t('feedback.strengthsTitle', 'Key Demonstrated Strengths')}
            </h3>
            <ul className="space-y-2.5">
              {liveEvaluation.strengths.map((str: string, idx: number) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-[#1D1D1D]">
                  <span className="w-4 h-4 rounded-full bg-success-600/10 text-success-600 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 border border-success-600/20">
                    ✓
                  </span>
                  <span>{str}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
            <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2 mb-3">
              <AlertTriangle size={16} className="text-warning-600" />
              {t('feedback.improvementsTitle', 'Targeted Growth Areas')}
            </h3>
            <ul className="space-y-2.5">
              {liveEvaluation.improvements.map((imp: string, idx: number) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-[#1D1D1D]">
                  <span className="w-4 h-4 rounded-full bg-warning-600/10 text-warning-600 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 border border-warning-600/20">
                    !
                  </span>
                  <span>{imp}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        {/* Confidential Internal Hiring Notes */}
        {liveEvaluation.confidentialNotes && (
          <div className="bg-[#F7F6F2] border border-[#E5E5E5] rounded-2xl p-5 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#1D1D1D] flex items-center gap-2">
                <Shield size={14} className="text-[#6B6B6B]" />
                Confidential Interviewer Deliberations
              </h4>
              <span className="text-[10px] text-[#6B6B6B] font-semibold uppercase tracking-wider">
                Internal Hiring Team Record
              </span>
            </div>
            <p className="text-xs text-[#6B6B6B] italic leading-relaxed">
              "{liveEvaluation.confidentialNotes}"
            </p>
          </div>
        )}
      </div>
    );
  }

  // ─── Case 2: Standard Practice Simulation Performance Report ─────────────
  if (loading) {
    return (
      <div className="max-w-md mx-auto py-24 text-center space-y-3 font-sans">
        <Loader2 size={36} className="mx-auto text-accent-600 animate-spin" />
        <h3 className="text-base font-bold text-[#1D1D1D]">Loading Interview Feedback...</h3>
        <p className="text-xs text-[#6B6B6B]">Retrieving official assessment report from database</p>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="max-w-md mx-auto py-24 text-center space-y-4 font-sans">
        <Shield size={36} className="mx-auto text-error-600" />
        <h3 className="text-base font-bold text-[#1D1D1D]">Access Denied</h3>
        <p className="text-xs text-[#6B6B6B]">{accessError}</p>
        <div className="flex justify-center gap-2">
          <Button variant="outline" onClick={() => navigate('/history')}>
            View History
          </Button>
          <Button onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
        </div>
      </div>
    );
  }

  if (!realFeedback) {
    return (
      <div className="max-w-md mx-auto py-24 text-center space-y-4 font-sans">
        <AlertTriangle size={36} className="mx-auto text-warning-600" />
        <h3 className="text-base font-bold text-[#1D1D1D]">Evaluation Report Not Found</h3>
        <p className="text-xs text-[#6B6B6B]">
          No completed evaluation report was found for session "{id}". Complete your interview to generate an assessment.
        </p>
        <div className="flex justify-center gap-2">
          <Button variant="outline" onClick={() => navigate('/history')}>
            View History
          </Button>
          <Button onClick={() => navigate('/interview/setup')}>
            Start Practice Interview
          </Button>
        </div>
      </div>
    );
  }

  const overallRating = realFeedback.overallRating ?? 0;
  const overallScore = Math.round((overallRating / 5) * 100);
  const technicalAccuracy = Math.round(((realFeedback.technicalKnowledge ?? 0) / 5) * 100);
  const problemSolving = Math.round(((realFeedback.problemSolving ?? 0) / 5) * 100);
  const communication = Math.round(((realFeedback.communication ?? 0) / 5) * 100);
  const completeness = Math.round((technicalAccuracy + problemSolving) / 2);

  const radarData = [
    { subject: t('feedback.techAccuracy', 'Technical Accuracy'), score: technicalAccuracy, fullMark: 100 },
    { subject: t('feedback.relevance', 'Problem Solving'), score: problemSolving, fullMark: 100 },
    { subject: t('feedback.communication', 'Communication & Clarity'), score: communication, fullMark: 100 },
    { subject: t('feedback.completeness', 'Completeness & Depth'), score: completeness, fullMark: 100 },
  ];

  const targetRole = realFeedback.role || sessionData?.jobRole || sessionData?.targetRole || 'Full Stack Developer';
  const recommendation = realFeedback.recommendation || (overallScore >= 80 ? 'hire' : overallScore >= 50 ? 'weak-hire' : 'no-hire');
  const strengths: string[] = realFeedback.strengths && realFeedback.strengths.length > 0
    ? realFeedback.strengths
    : [];
  const improvements: string[] = (realFeedback.improvementAreas && realFeedback.improvementAreas.length > 0)
    ? realFeedback.improvementAreas
    : ((realFeedback.improvements && realFeedback.improvements.length > 0) ? realFeedback.improvements : []);

  const sessionQuestions: any[] = (sessionData?.questionIds || []).map((q: any, i: number) => ({
    id: q.id || q._id || `q-${i + 1}`,
    text: q.text || 'Question prompt',
    topic: q.topic || 'Engineering',
    difficulty: q.difficulty || 'medium',
    hints: q.hints || [],
    expectedPoints: q.expectedPoints || [],
  }));

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-[#E5E5E5] shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-accent-600/10 text-accent-600 border border-accent-600/20">
              {t('feedback.sessionReport', 'Practice Simulation Report')}
            </span>
            <span className="text-xs text-[#6B6B6B]">Session ID: {id}</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
            {t('feedback.reportTitle', 'Interview Performance Report')}
          </h1>
          <p className="text-[#6B6B6B] text-xs sm:text-sm mt-0.5">
            Role: <strong className="text-[#1D1D1D]">{targetRole}</strong> • Evaluated on{' '}
            {realFeedback.submittedAt ? new Date(realFeedback.submittedAt).toLocaleDateString() : new Date().toLocaleDateString()}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/interview/schedule')}
            className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
          >
            {t('feedback.liveRooms', 'Live Interview Rooms')}
          </Button>
          <Button
            size="sm"
            className="text-xs bg-accent-600 hover:bg-accent-700 text-white shadow-xs"
            leftIcon={<RefreshCw size={14} />}
            onClick={() => navigate('/interview/setup')}
          >
            {t('feedback.retakeButton', 'Retake Practice')}
          </Button>
        </div>
      </div>

      {/* Hero Score & Competency Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Overall Score Card */}
        <Card padding="lg" className="lg:col-span-5 flex flex-col justify-between bg-white border-[#E5E5E5] shadow-xs">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                {t('feedback.scoreLabel', 'Evaluation Score')}
              </span>
              <Badge
                variant={
                  recommendation === 'strong-hire' || recommendation === 'hire' ? 'success' : recommendation === 'weak-hire' ? 'warning' : 'error'
                }
                size="md"
              >
                {recommendation === 'strong-hire'
                  ? 'Strong Hire'
                  : recommendation === 'hire'
                  ? 'Hire Recommended'
                  : recommendation === 'weak-hire'
                  ? 'Conditional Pass'
                  : 'Needs Practice'}
              </Badge>
            </div>

            <div className="mt-4 flex items-baseline gap-3">
              <span className={`text-6xl font-serif font-medium tracking-tight ${getScoreColor(overallScore)}`}>
                {overallScore}
              </span>
              <span className="text-xl font-bold text-[#6B6B6B]">/ 100</span>
            </div>

            <p className="text-xs text-[#6B6B6B] mt-2 leading-relaxed">
              {realFeedback.writtenFeedback || `Candidate completed evaluation for the ${targetRole} position.`}
            </p>
          </div>

          <div className="mt-6 pt-5 border-t border-[#E5E5E5] space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#6B6B6B]">{t('feedback.techAccuracy', 'Technical Accuracy')}</span>
                <span className="font-bold text-[#1D1D1D]">{technicalAccuracy}%</span>
              </div>
              <ProgressBar value={technicalAccuracy} variant="accent" size="sm" />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#6B6B6B]">Problem Solving</span>
                <span className="font-bold text-[#1D1D1D]">{problemSolving}%</span>
              </div>
              <ProgressBar value={problemSolving} variant="success" size="sm" />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#6B6B6B]">{t('feedback.communication', 'Communication & Clarity')}</span>
                <span className="font-bold text-[#1D1D1D]">{communication}%</span>
              </div>
              <ProgressBar value={communication} variant="accent" size="sm" />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#6B6B6B]">{t('feedback.completeness', 'Completeness & Depth')}</span>
                <span className="font-bold text-[#1D1D1D]">{completeness}%</span>
              </div>
              <ProgressBar value={completeness} variant="warning" size="sm" />
            </div>
          </div>
        </Card>

        {/* Competency Radar Chart */}
        <Card padding="lg" className="lg:col-span-7 flex flex-col justify-between bg-white border-[#E5E5E5] shadow-xs">
          <CardHeader className="p-0 pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between text-[#1D1D1D]">
              <span>{t('feedback.radarTitle', 'Competency Radar Breakdown')}</span>
              <span className="text-xs font-normal text-[#6B6B6B]">Evaluated Criteria</span>
            </CardTitle>
          </CardHeader>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData}>
                <PolarGrid stroke="#E5E5E5" />
                <PolarAngleAxis dataKey="subject" tick={{ fill: '#6B6B6B', fontSize: 11 }} />
                <PolarRadiusAxis angle={30} domain={[0, 100]} stroke="#E5E5E5" />
                <Radar
                  name="Score"
                  dataKey="score"
                  stroke="#1D1D1D"
                  fill="#A5AD91"
                  fillOpacity={0.35}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[#E5E5E5] text-center">
            {radarData.map((d) => (
              <div key={d.subject} className="p-2 rounded-lg bg-[#F7F6F2] border border-[#E5E5E5]">
                <p className="text-[10px] text-[#6B6B6B] truncate">{d.subject}</p>
                <p className="text-sm font-bold text-[#1D1D1D] mt-0.5">{d.score}%</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Strengths & Improvement Areas */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
          <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2 mb-3">
            <CheckCircle2 size={16} className="text-success-600" />
            {t('feedback.strengthsTitle', 'Demonstrated Strengths')}
          </h3>
          {strengths.length === 0 ? (
            <p className="text-xs text-[#6B6B6B] italic">No specific strengths recorded for this session.</p>
          ) : (
            <ul className="space-y-2.5">
              {strengths.map((str, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-[#1D1D1D]">
                  <span className="w-5 h-5 rounded-md bg-success-600/10 text-success-600 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 border border-success-600/20">
                    ✓
                  </span>
                  <span>{str}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
          <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2 mb-3">
            <AlertTriangle size={16} className="text-warning-600" />
            {t('feedback.improvementsTitle', 'High-Impact Growth Areas')}
          </h3>
          {improvements.length === 0 ? (
            <p className="text-xs text-[#6B6B6B] italic">No specific improvement areas recorded for this session.</p>
          ) : (
            <ul className="space-y-2.5">
              {improvements.map((imp, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-[#1D1D1D]">
                  <span className="w-5 h-5 rounded-md bg-warning-600/10 text-warning-600 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5 border border-warning-600/20">
                    !
                  </span>
                  <span>{imp}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Question Breakdown & Candidate Answers */}
      {sessionQuestions.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[#1D1D1D] flex items-center gap-2">
            <MessageSquare size={18} className="text-accent-600" />
            {t('feedback.rubricBreakdown', 'Question Breakdown & Candidate Responses')}
          </h3>

          {sessionQuestions.map((q, index) => {
            const qId = q.id;
            const resp = sessionResponses.find((r: any) => r.questionId === qId || r.questionId === q._id);
            const isExpanded = expandedQuestion === qId;

            return (
              <Card key={qId} padding="md" className="overflow-hidden bg-white border-[#E5E5E5] shadow-xs">
                <button
                  onClick={() => toggleExpand(qId)}
                  className="w-full flex items-center justify-between text-left gap-4"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] font-bold text-xs flex items-center justify-center text-[#1D1D1D] shrink-0">
                      Q{index + 1}
                    </span>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-[#1D1D1D] line-clamp-1">
                        {q.text}
                      </h4>
                      <div className="flex items-center gap-2 mt-0.5 text-xs text-[#6B6B6B]">
                        <span>{q.topic}</span>
                        <span>•</span>
                        <Badge variant={q.difficulty === 'hard' ? 'error' : 'warning'} size="sm">
                          {q.difficulty}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-[#6B6B6B]">
                      {resp?.answerText ? 'Answer Submitted' : 'Unanswered'}
                    </span>
                    {isExpanded ? <ChevronUp size={16} className="text-[#6B6B6B]" /> : <ChevronDown size={16} className="text-[#6B6B6B]" />}
                  </div>
                </button>

                {isExpanded && (
                  <div className="mt-4 pt-4 border-t border-[#E5E5E5] space-y-4">
                    <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-xs">
                      <p className="font-bold text-[#1D1D1D] mb-1">
                        Candidate Submitted Response:
                      </p>
                      <p className="text-[#1D1D1D] italic leading-relaxed whitespace-pre-wrap">
                        {resp?.answerText ? `"${resp.answerText}"` : 'No written or transcribed response was recorded for this question.'}
                      </p>
                    </div>

                    {q.hints && q.hints.length > 0 && (
                      <div className="p-3 rounded-xl bg-white border border-[#E5E5E5] text-xs">
                        <p className="font-bold text-[#6B6B6B] mb-1">Rubric Key Concepts:</p>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {q.hints.map((hint: string, hIdx: number) => (
                            <span key={hIdx} className="px-2 py-0.5 rounded-md bg-[#F7F6F2] border border-[#E5E5E5] text-[#6B6B6B] text-[11px]">
                              {hint}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Confidential Internal Hiring Notes (Visible only to interviewers & admins) */}
      {realFeedback.confidentialNotes && (user?.role === 'interviewer' || user?.role === 'admin') && (
        <div className="bg-[#F7F6F2] border border-[#E5E5E5] rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#1D1D1D] flex items-center gap-2">
              <Shield size={14} className="text-[#6B6B6B]" />
              Confidential Interviewer Deliberations
            </h4>
            <span className="text-[10px] text-[#6B6B6B] font-semibold uppercase tracking-wider">
              Internal Hiring Team Record
            </span>
          </div>
          <p className="text-xs text-[#6B6B6B] italic leading-relaxed">
            "{realFeedback.confidentialNotes}"
          </p>
        </div>
      )}
    </div>
  );
}
