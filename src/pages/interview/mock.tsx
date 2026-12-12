import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles, Mic, MicOff, Volume2, PhoneOff, ArrowRight,
  RotateCcw, Award, ChevronRight, User, AlertCircle, CheckCircle2
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useMediaDevices } from '@/hooks/useMediaDevices';
import { AIInterviewerAvatar } from '@/components/interview/ai-interviewer-avatar';
import { InterviewerSelector } from '@/components/interview/interviewer-selector';
import { getPersonaById } from '@/lib/personas';
import {
  speakQuestion,
  stopSpeaking,
  createSpeechRecognizer,
  isSpeechRecognitionSupported,
  type VoiceLanguage,
} from '@/lib/speech';
import { useLanguage } from '@/contexts/language-context';
import { interviewApi } from '@/services/interview.api';
import { questionsApi } from '@/services/questions.api';
import { avatarApi, type ConversationalChatResponse } from '@/services/avatar.api';
import type { InterviewQuestion, InterviewType, Difficulty } from '@/types';
import toast from 'react-hot-toast';

interface EvaluatedTurn {
  questionId: string;
  questionText: string;
  candidateAnswer: string;
  score: number;
  strengths: string[];
  improvements: string[];
}

export default function AIMockInterviewPage() {
  const navigate = useNavigate();
  const { language: appLanguage } = useLanguage();

  const [phase, setPhase] = useState<'config' | 'live' | 'results'>('config');

  // Configuration
  const [role, setRole] = useState('Frontend Developer');
  const [customRole, setCustomRole] = useState('');
  const [interviewType, setInterviewType] = useState<'Technical' | 'HR' | 'Behavioral' | 'Mixed'>('Mixed');
  const [difficulty, setDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Intermediate');
  const [langPreference, setLangPreference] = useState<VoiceLanguage>(appLanguage);
  const [questionCount, setQuestionCount] = useState<number>(3);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(() => {
    try {
      return sessionStorage.getItem('apticore_interviewer_persona') || 'sarah';
    } catch {
      return 'sarah';
    }
  });
  const activePersona = getPersonaById(selectedPersonaId);

  // Active backend-connected session state
  const [backendSessionId, setBackendSessionId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [speechTranscript, setSpeechTranscript] = useState('');
  const [isMicListening, setIsMicListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [activeFollowUpText, setActiveFollowUpText] = useState<string | null>(null);
  const [evaluatedTurns, setEvaluatedTurns] = useState<EvaluatedTurn[]>([]);
  const [questionStartMs, setQuestionStartMs] = useState<number>(Date.now());

  const { stream, isCameraActive, startMedia, stopMedia, toggleCamera } = useMediaDevices();
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const recognizerRef = useRef<any>(null);

  useEffect(() => {
    setLangPreference(appLanguage);
  }, [appLanguage]);

  useEffect(() => {
    if (videoPreviewRef.current && stream) {
      videoPreviewRef.current.srcObject = stream;
      videoPreviewRef.current.play().catch(() => {});
    }
  }, [stream, phase, isCameraActive]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopMedia();
      recognizerRef.current?.stop();
    };
  }, [stopMedia]);

  const effectiveRole = customRole.trim() || role;

  const mapTypeToBackend = (t: typeof interviewType): InterviewType => {
    if (t === 'Technical') return 'technical';
    if (t === 'Behavioral') return 'behavioral';
    if (t === 'HR') return 'hr';
    return 'mixed';
  };

  const mapDifficultyToBackend = (d: typeof difficulty): Difficulty => {
    if (d === 'Beginner') return 'easy';
    if (d === 'Advanced') return 'hard';
    return 'medium';
  };

  const readCurrentPrompt = (text: string) => {
    if (!text) return;
    stopSpeaking();
    setIsSpeaking(true);
    speakQuestion(
      text,
      () => setIsSpeaking(false),
      langPreference,
      activePersona.voiceProfile.rate,
      activePersona.voiceProfile.gender,
      activePersona.voiceProfile.pitch
    );
  };

  const handleStart = async () => {
    setIsStarting(true);
    const mappedType = mapTypeToBackend(interviewType);
    const mappedDifficulty = mapDifficultyToBackend(difficulty);

    try {
      let loadedQuestions: InterviewQuestion[] = [];
      let createdId: string | null = null;

      try {
        const created = await interviewApi.createSession({
          title: `${effectiveRole} AI Mock Simulation`,
          role: effectiveRole,
          type: mappedType,
          difficulty: mappedDifficulty,
          durationMinutes: questionCount * 6,
          questionCount,
        });
        createdId = created?.id || (created as any)?._id || null;
        setBackendSessionId(createdId);

        let rawQs: any[] = created?.questionIds || [];
        const hasText = rawQs.some((q) => typeof q === 'object' && q && (q.text || q.questionText));
        if (!hasText && createdId) {
          const full = await interviewApi.getSession(createdId).catch(() => null);
          if (full?.questionIds?.length) rawQs = full.questionIds;
        }
        loadedQuestions = rawQs
          .filter((q) => typeof q === 'object' && q && (q.text || q.questionText))
          .map((q, idx) => ({
            id: q.id || q._id || `q-${idx + 1}`,
            text: q.text || q.questionText,
            type: q.type || mappedType,
            difficulty: q.difficulty || mappedDifficulty,
            role: q.role || effectiveRole,
            topic: q.topic || 'Engineering',
            hints: q.hints || [],
            expectedPoints: q.expectedPoints || [],
          }));
      } catch (err: any) {
        console.warn('Session creation fallback notice:', err?.message);
      }

      if (loadedQuestions.length === 0) {
        const dbQs = await questionsApi
          .listQuestions({ role: effectiveRole, difficulty: mappedDifficulty })
          .catch(() => []);
        if (dbQs.length > 0) {
          loadedQuestions = dbQs.slice(0, questionCount);
        } else {
          const allDb = await questionsApi.listQuestions().catch(() => []);
          loadedQuestions = allDb.slice(0, questionCount);
        }
      }

      if (loadedQuestions.length === 0) {
        toast.error('No interview questions could be loaded from the backend question bank.');
        return;
      }

      setQuestions(loadedQuestions.slice(0, questionCount));
      setCurrentIdx(0);
      setEvaluatedTurns([]);
      setTypedAnswer('');
      setSpeechTranscript('');
      setActiveFollowUpText(null);
      setQuestionStartMs(Date.now());

      await startMedia();
      setPhase('live');

      setTimeout(() => {
        if (loadedQuestions[0]) {
          readCurrentPrompt(loadedQuestions[0].text);
        }
      }, 600);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to start mock interview session.');
    } finally {
      setIsStarting(false);
    }
  };

  const toggleMicListening = () => {
    if (isMicListening) {
      recognizerRef.current?.stop();
      setIsMicListening(false);
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      toast.error('Voice dictation is not supported in this browser. Please type your answer below.');
      return;
    }

    const rec = createSpeechRecognizer(
      (chunk, isFinal) => {
        setSpeechTranscript(chunk);
        if (isFinal) {
          setTypedAnswer((prev) => (prev ? `${prev} ${chunk}` : chunk));
        }
      },
      () => setIsMicListening(false),
      langPreference
    );

    rec.start();
    recognizerRef.current = rec;
    setIsMicListening(true);
    toast.success('Listening for spoken answer...');
  };

  const concludeMockSession = async () => {
    stopSpeaking();
    stopMedia();
    recognizerRef.current?.stop();
    if (backendSessionId) {
      await interviewApi.finishSession(backendSessionId).catch(() => {});
    }
    setPhase('results');
  };

  const handleNextStep = async () => {
    const q = questions[currentIdx];
    if (!q) return;

    const answerContent = (typedAnswer.trim() || speechTranscript.trim()).trim();
    if (answerContent.length < 5) {
      toast.error('Please speak or type your answer before submitting.');
      return;
    }

    stopSpeaking();
    recognizerRef.current?.stop();
    setIsMicListening(false);
    setIsEvaluating(true);

    const timeSpent = Math.max(5, Math.round((Date.now() - questionStartMs) / 1000));
    const promptAsked = activeFollowUpText || q.text;

    try {
      if (backendSessionId) {
        await interviewApi
          .saveResponse(backendSessionId, {
            questionId: q.id,
            answer: answerContent,
            timeSpent,
          })
          .catch(() => {});
      }

      const evalRes: ConversationalChatResponse | null = await avatarApi
        .processCandidateAnswer({
          candidateAnswer: answerContent,
          currentQuestion: promptAsked,
          targetRole: effectiveRole,
          difficulty: mapDifficultyToBackend(difficulty),
          language: langPreference,
          interviewSessionId: backendSessionId || undefined,
          questionId: q.id,
          interviewerName: activePersona.name,
          interviewerRole: activePersona.role,
          interviewerStyle: activePersona.style,
        })
        .catch(() => null);

      setEvaluatedTurns((prev) => [
        ...prev,
        {
          questionId: q.id,
          questionText: promptAsked,
          candidateAnswer: answerContent,
          score: evalRes?.score ?? 0,
          strengths: evalRes?.evaluation?.strengths || [],
          improvements: evalRes?.evaluation?.improvements || [],
        },
      ]);

      setTypedAnswer('');
      setSpeechTranscript('');
      setQuestionStartMs(Date.now());

      if (!activeFollowUpText && evalRes?.followUpQuestion) {
        setActiveFollowUpText(evalRes.followUpQuestion);
        readCurrentPrompt(evalRes.interviewerSpokenReply || evalRes.followUpQuestion);
        return;
      }

      setActiveFollowUpText(null);
      if (currentIdx + 1 < questions.length) {
        const nextIdx = currentIdx + 1;
        setCurrentIdx(nextIdx);
        const nextQ = questions[nextIdx];
        setTimeout(() => {
          if (nextQ) readCurrentPrompt(nextQ.text);
        }, 400);
      } else {
        await concludeMockSession();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to evaluate answer.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const activeQuestion = questions[currentIdx];
  const validScoredTurns = evaluatedTurns.filter((t) => t.score > 0);
  const averageMockScore =
    validScoredTurns.length > 0
      ? Math.round(validScoredTurns.reduce((sum, t) => sum + t.score, 0) / validScoredTurns.length)
      : null;

  return (
    <div className="space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* ── STAGE 1: CONFIGURATION ── */}
      {phase === 'config' && (
        <div className="max-w-4xl mx-auto space-y-6">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
              Practice Simulation
            </span>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] mt-1 tracking-tight">
              AI Mock Interview
            </h1>
            <p className="text-[#6B6B6B] text-sm mt-1">
              Curated role-specific drills connected to the backend evaluation engine with optional speech dictation.
            </p>
          </div>

          <Card padding="lg" className="space-y-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-2">
                1. Target Job Role
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  'Frontend Developer',
                  'Backend Developer',
                  'Full Stack Developer',
                  'Python Developer',
                  'Java Developer',
                  'Custom Role',
                ].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`p-3 rounded-xl border text-left text-xs font-semibold transition-all cursor-pointer ${
                      role === r
                        ? 'border-accent-600 bg-accent-50 text-accent-700'
                        : 'border-[#E5E5E5] hover:border-[#D4D4D4] text-[#1D1D1D] bg-[#F7F6F2]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              {role === 'Custom Role' && (
                <input
                  type="text"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="Enter custom role title (e.g. Cloud Engineer)..."
                  className="w-full mt-2.5 px-3.5 py-2 text-xs rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D]"
                />
              )}
            </div>

            <div className="grid sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-2">
                  2. Type
                </label>
                <select
                  value={interviewType}
                  onChange={(e) => setInterviewType(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D] text-xs font-medium focus:outline-none"
                >
                  <option value="Mixed">Mixed (Technical & HR)</option>
                  <option value="Technical">Technical Only</option>
                  <option value="Behavioral">Behavioral (STAR)</option>
                  <option value="HR">HR Fundamentals</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-2">
                  3. Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D] text-xs font-medium focus:outline-none"
                >
                  <option value="Beginner">Easy / Junior</option>
                  <option value="Intermediate">Medium / Mid-Level</option>
                  <option value="Advanced">Hard / Senior</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-2">
                  4. Questions
                </label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D] text-xs font-medium focus:outline-none"
                >
                  <option value={3}>3 Questions</option>
                  <option value={5}>5 Questions</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B6B6B] mb-2">
                  5. Language
                </label>
                <select
                  value={langPreference}
                  onChange={(e) => setLangPreference(e.target.value as VoiceLanguage)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D] text-xs font-medium focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-[#E5E5E5]">
              <InterviewerSelector
                selectedId={selectedPersonaId}
                onSelect={(p) => {
                  setSelectedPersonaId(p.id);
                  try {
                    sessionStorage.setItem('apticore_interviewer_persona', p.id);
                  } catch {}
                }}
                title="6. Choose Your Interviewer Profile"
                subtitle="Select an interviewer portrait for this Practice Simulation session."
                compact
              />
            </div>

            <Button
              onClick={handleStart}
              isLoading={isStarting}
              size="lg"
              className="w-full"
              rightIcon={<ArrowRight size={16} />}
            >
              Start AI Mock Interview Session
            </Button>
          </Card>
        </div>
      )}

      {/* ── STAGE 2: LIVE MOCK INTERVIEW ── */}
      {phase === 'live' && (
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex items-center justify-between p-4 rounded-2xl bg-white border border-[#E5E5E5]">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-accent-600 animate-pulse" />
              <div>
                <h3 className="font-serif font-medium text-base text-[#1D1D1D]">
                  Practice Simulation — {effectiveRole}
                </h3>
                <p className="text-[11px] text-[#6B6B6B]">
                  Question {currentIdx + 1} of {questions.length} •{' '}
                  {activeFollowUpText ? 'Follow-up Inquiry' : 'Primary Prompt'}
                </p>
              </div>
            </div>

            <Button
              variant="danger"
              size="sm"
              onClick={concludeMockSession}
              leftIcon={<PhoneOff size={14} />}
            >
              End Session
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:h-96">
            <div className="h-[360px] md:h-full">
              <AIInterviewerAvatar
                persona={{
                  ...activePersona,
                  role: `${effectiveRole} • ${activePersona.role}`,
                }}
                isSpeaking={isSpeaking}
                modeLabel="Practice Simulation"
                onToggleVoice={() => {
                  if (isSpeaking) {
                    stopSpeaking();
                    setIsSpeaking(false);
                  } else {
                    readCurrentPrompt(activeFollowUpText || activeQuestion?.text || '');
                  }
                }}
                topic={`${interviewType} • ${difficulty}`}
                className="h-full"
              />
            </div>

            <div className="h-[240px] md:h-full rounded-2xl bg-[#1D1D1D] border border-[#E5E5E5] p-4 relative overflow-hidden flex flex-col justify-between text-white">
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  (e.target as HTMLVideoElement).play().catch(() => {});
                }}
                className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${
                  !isCameraActive ? 'hidden' : ''
                }`}
              />

              {!isCameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-[#929292]">
                  <User size={36} />
                  <p className="text-xs mt-1">Camera preview off</p>
                </div>
              )}

              <div className="z-10 flex justify-between">
                <span className="px-2.5 py-1 rounded-full bg-black/50 text-[11px]">You</span>
              </div>

              <div className="z-10 p-3 rounded-xl bg-black/70 border border-white/10 text-xs">
                <p className="text-[10px] uppercase font-bold text-[#929292] mb-0.5">
                  Voice Transcription:
                </p>
                <p className="text-[#F1F0EC] italic line-clamp-2">
                  {speechTranscript || typedAnswer || 'Click "Speak Answer" or type below...'}
                </p>
              </div>
            </div>
          </div>

          <Card padding="md" className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-accent-700">
                  {activeFollowUpText ? 'Follow-up Question' : `${activeQuestion?.type || 'Technical'} Question`}
                </span>
                <h3 className="font-serif text-lg font-medium text-[#1D1D1D] mt-0.5">
                  {activeFollowUpText || activeQuestion?.text}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => readCurrentPrompt(activeFollowUpText || activeQuestion?.text || '')}
                className="p-2 rounded-xl text-[#6B6B6B] hover:text-accent-700 hover:bg-[#F7F6F2] transition-colors shrink-0"
                title="Read question aloud"
              >
                <Volume2 size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Button
                  variant={isMicListening ? 'danger' : 'outline'}
                  size="sm"
                  onClick={toggleMicListening}
                  leftIcon={isMicListening ? <MicOff size={14} /> : <Mic size={14} />}
                >
                  {isMicListening ? 'Stop Listening' : 'Speak Answer'}
                </Button>

                <Button variant="outline" size="sm" onClick={toggleCamera}>
                  {isCameraActive ? 'Disable Cam' : 'Enable Cam'}
                </Button>
              </div>

              <textarea
                rows={3}
                value={typedAnswer}
                onChange={(e) => setTypedAnswer(e.target.value)}
                placeholder="Speak via microphone or type your structured response here..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D4D4] bg-[#F7F6F2] focus:bg-white text-[#1D1D1D] text-xs sm:text-sm focus:ring-2 focus:ring-accent-600/20 focus:border-accent-600 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <Button
                onClick={handleNextStep}
                isLoading={isEvaluating}
                size="md"
                rightIcon={<ChevronRight size={16} />}
              >
                {activeFollowUpText
                  ? 'Submit Follow-Up'
                  : currentIdx + 1 === questions.length
                  ? 'Submit & Finish'
                  : 'Submit & Evaluate'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* ── STAGE 3: GENUINE RESULTS ── */}
      {phase === 'results' && (
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-accent-50 border border-accent-200 text-accent-700 flex items-center justify-center mx-auto">
              <Award size={28} />
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D]">
              Mock Interview Summary
            </h1>
            <p className="text-xs sm:text-sm text-[#6B6B6B]">
              Role: {effectiveRole} • Format: {interviewType}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card padding="md" className="text-center">
              <p className="text-xs text-[#6B6B6B]">Evaluated Turns</p>
              <p className="font-serif text-2xl font-medium text-[#1D1D1D] mt-1">
                {evaluatedTurns.length}
              </p>
            </Card>
            <Card padding="md" className="text-center">
              <p className="text-xs text-[#6B6B6B]">Average Turn Score</p>
              <p className="font-serif text-2xl font-medium text-accent-700 mt-1">
                {averageMockScore !== null ? `${averageMockScore}%` : 'No answers scored'}
              </p>
            </Card>
            <Card padding="md" className="text-center">
              <p className="text-xs text-[#6B6B6B]">Persistence</p>
              <p className="font-serif text-xl font-medium text-[#1D1D1D] mt-1">
                {backendSessionId ? 'Saved to History' : 'Local Session'}
              </p>
            </Card>
          </div>

          <Card padding="lg" className="space-y-4">
            <h3 className="font-serif font-medium text-base text-[#1D1D1D]">
              Submitted Answers & Evaluations
            </h3>

            {evaluatedTurns.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-[#D4D4D4] bg-[#F7F6F2] text-xs text-[#6B6B6B] space-y-2">
                <AlertCircle size={24} className="mx-auto text-[#929292]" />
                <p>No answers were submitted before ending this session.</p>
              </div>
            ) : (
              evaluatedTurns.map((turn, idx) => (
                <div
                  key={`${turn.questionId}-${idx}`}
                  className="p-4 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-accent-700">Turn {idx + 1}</span>
                    {turn.score > 0 && (
                      <Badge variant={turn.score >= 70 ? 'success' : 'warning'} size="sm">
                        {turn.score}/100
                      </Badge>
                    )}
                  </div>
                  <p className="font-semibold text-sm text-[#1D1D1D]">{turn.questionText}</p>
                  <p className="text-xs text-[#6B6B6B] italic bg-white p-3 rounded-lg border border-[#E5E5E5]">
                    "{turn.candidateAnswer}"
                  </p>
                  {turn.strengths.length > 0 && (
                    <div className="text-xs space-y-1">
                      {turn.strengths.map((s, sIdx) => (
                        <div key={sIdx} className="flex items-start gap-1.5 text-[#1D1D1D]">
                          <CheckCircle2 size={13} className="text-accent-600 shrink-0 mt-0.5" />
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </Card>

          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="outline" onClick={() => navigate('/dashboard')}>
              Dashboard
            </Button>
            <div className="flex gap-2">
              {backendSessionId && (
                <Button
                  variant="outline"
                  onClick={() => navigate(`/interview/feedback/${backendSessionId}`)}
                >
                  View Saved Report
                </Button>
              )}
              <Button onClick={() => setPhase('config')} rightIcon={<RotateCcw size={14} />}>
                Take Another Mock
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
