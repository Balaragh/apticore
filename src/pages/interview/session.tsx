import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Clock, Mic, MicOff, AlertCircle, ChevronRight, ChevronLeft, Sparkles,
  HelpCircle, CheckCircle2, Flag, Send, RefreshCw, Volume2, ShieldAlert, Loader2
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ProgressBar } from '@/components/ui/progress-bar';
import { STARCoach } from '@/components/interview/star-coach';
import { SelfReviewModal } from '@/components/interview/self-review-modal';
import { interviewApi } from '@/services/interview.api';
import { useLanguage } from '@/contexts/language-context';
import { useVoice } from '@/contexts/voice-context';
import { createSpeechRecognizer, isSpeechRecognitionSupported, type SpeechRecognitionController } from '@/lib/speech';
import type { InterviewConfig, InterviewQuestion } from '@/types';
import toast from 'react-hot-toast';

export default function InterviewSessionPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlSessionId = searchParams.get('sessionId');

  const { t, language } = useLanguage();
  const { speak, stop, isSpeaking, voiceState } = useVoice();

  // Load config or fallback
  const [config, setConfig] = useState<InterviewConfig>(() => {
    const saved = sessionStorage.getItem('apticore_active_config');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return {
      role: 'Frontend Developer',
      technologies: ['React', 'TypeScript', 'JavaScript'],
      difficulty: 'medium',
      type: 'technical',
      questionCount: 5,
      timePerQuestion: 180,
    };
  });

  const [sessionId, setSessionId] = useState<string | null>(urlSessionId);
  const [isLoadingSession, setIsLoadingSession] = useState<boolean>(true);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeLeft, setTimeLeft] = useState(config.timePerQuestion);
  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<number, boolean>>({});
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showSelfReviewModal, setShowSelfReviewModal] = useState(false);
  const [showStarCoach, setShowStarCoach] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);

  const currentQuestion = questions[currentIndex] || questions[0];
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const recognizerRef = useRef<SpeechRecognitionController | null>(null);

  // Initialize or fetch session from backend
  useEffect(() => {
    let isMounted = true;
    async function initSession() {
      try {
        setIsLoadingSession(true);
        let activeSessionId = urlSessionId;

        // If no sessionId in URL, initialize real session in backend
        if (!activeSessionId) {
          const created = await interviewApi.createSession({
            title: `${config.role} Practice Session`,
            role: config.role,
            targetRole: config.role,
            type: config.type,
            difficulty: config.difficulty,
            technologies: config.technologies,
            questionCount: config.questionCount,
          });
          activeSessionId = created.id;
          if (isMounted) setSessionId(created.id);
        }

        if (activeSessionId) {
          const session = await interviewApi.getSession(activeSessionId);
          if (isMounted && session) {
            const sessionQuestions = session.questionIds || [];
            const mappedQuestions: InterviewQuestion[] = sessionQuestions.map((q: any, i: number) => ({
              id: q.id || q._id || `q-${i + 1}`,
              text: q.text || q.questionText || 'Interview question prompt',
              type: q.type || session.type || 'technical',
              difficulty: q.difficulty || session.difficulty || 'medium',
              topic: q.topic || 'Core Engineering',
              role: q.role || session.targetRole || session.role || config.role,
              hints: q.hints || [],
              expectedPoints: q.expectedPoints || [],
              sampleStarGuide: q.sampleStarGuide || q.starFramework,
            }));
            setQuestions(mappedQuestions);

            if (urlSessionId) {
              const resolvedRole = session.role || session.jobRole || session.targetRole || config.role;
              const qCount = mappedQuestions.length || config.questionCount || 5;
              const perQ = session.durationMinutes
                ? Math.max(60, Math.round((session.durationMinutes * 60) / qCount))
                : config.timePerQuestion;
              setConfig((prev) => ({
                ...prev,
                role: resolvedRole,
                type: session.type || session.interviewType || prev.type,
                difficulty: session.difficulty || prev.difficulty,
                questionCount: qCount,
                timePerQuestion: perQ,
                durationMinutes: session.durationMinutes || prev.durationMinutes,
              }));
              setTimeLeft(perQ);
            }

            // Fetch any existing candidate responses using BackendInterviewResponse DTO fields
            try {
              const existingResponses = await interviewApi.getSessionResponses(activeSessionId);
              const mappedAnswers: Record<string, string> = {};
              existingResponses.forEach((r) => {
                const hydratedAnswer = r.answer ?? r.answerText ?? r.candidateAnswer ?? '';
                if (r.questionId && hydratedAnswer) {
                  mappedAnswers[r.questionId] = hydratedAnswer;
                }
              });
              if (isMounted) setAnswers(mappedAnswers);
            } catch {}
          }
        }
      } catch (err: any) {
        toast.error(err.message || 'Failed to initialize interview session');
      } finally {
        if (isMounted) setIsLoadingSession(false);
      }
    }

    initSession();
    return () => {
      isMounted = false;
    };
  }, [urlSessionId]);

  // Stop any active speech synthesis when leaving or changing question
  useEffect(() => {
    return () => {
      stop();
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }
    };
  }, []);

  // Timer countdown
  useEffect(() => {
    if (isTimerPaused || isEvaluating) return;

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          toast(language === 'ta' ? 'இந்தக் கேள்விக்கான நேரம் முடிவடைந்தது!' : language === 'hi' ? 'इस प्रश्न के लिए समय समाप्त!' : 'Time up for this question! Proceeding or wrap up your answer.', { icon: '⏳' });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [currentIndex, isTimerPaused, isEvaluating, language]);

  const saveCurrentAnswerToBackend = (targetIndex: number = currentIndex) => {
    const q = questions[targetIndex];
    if (sessionId && q) {
      const answerText = (answers[q.id] || '').trim();
      if (answerText.length >= 2) {
        interviewApi.saveResponse(sessionId, q.id, answerText).catch(() => {});
      }
    }
  };

  // Reset timer on question change
  const handleSelectQuestion = (index: number) => {
    stop();
    saveCurrentAnswerToBackend(currentIndex);
    setCurrentIndex(index);
    setTimeLeft(config.timePerQuestion);
    setShowHint(false);
  };

  const handleTextChange = (text: string) => {
    if (!currentQuestion) return;
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: text,
    }));
  };

  const toggleRecording = () => {
    if (!isRecording) {
      if (!isSpeechRecognitionSupported()) {
        toast.error(
          language === 'ta'
            ? 'உங்கள் உலாவியில் பேச்சு அறிதல் வசதி கிடைக்கவில்லை. தட்டச்சு செய்யலாம்.'
            : language === 'hi'
            ? 'आपके ब्राउज़र में स्पीच रिकग्निशन समर्थित नहीं है। कृपया टाइप करें।'
            : 'Speech recognition is not supported in this browser. Please type your response.'
        );
        return;
      }

      setIsRecording(true);
      toast.success(
        language === 'ta'
          ? 'மைக்ரோஃபோன் கேட்கிறது... (பேசுங்கள்)'
          : language === 'hi'
          ? 'माइक्रोफ़ोन सुन रहा है... (बोलें)'
          : 'Microphone listening... (Voice dictation active)'
      );

      recognizerRef.current = createSpeechRecognizer(
        (chunk, isFinal) => {
          if (isFinal) {
            setAnswers((prev) => {
              const existing = prev[currentQuestion.id] || '';
              return {
                ...prev,
                [currentQuestion.id]: existing ? `${existing} ${chunk.trim()}` : chunk.trim(),
              };
            });
          }
        },
        (err) => {
          setIsRecording(false);
          toast.error(err);
        },
        language
      );

      recognizerRef.current.start();
    } else {
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }
      setIsRecording(false);
      toast(language === 'ta' ? 'மைக்ரோஃபோன் நிறுத்தப்பட்டது.' : language === 'hi' ? 'माइक्रोफ़ोन रुका।' : 'Microphone paused.', { icon: '🛑' });
    }
  };

  const handleSpeakQuestion = () => {
    if (isSpeaking) {
      stop();
    } else {
      const qPrefix =
        language === 'ta'
          ? `கேள்வி ${currentIndex + 1}. `
          : language === 'hi'
          ? `प्रश्न ${currentIndex + 1}. `
          : `Question ${currentIndex + 1}. `;
      speak(`${qPrefix}${currentQuestion.text}`, language);
    }
  };

  const toggleFlag = () => {
    setFlaggedQuestions((prev) => ({
      ...prev,
      [currentIndex]: !prev[currentIndex],
    }));
  };

  const handleNext = () => {
    stop();
    saveCurrentAnswerToBackend(currentIndex);
    if (currentIndex < questions.length - 1) {
      handleSelectQuestion(currentIndex + 1);
    } else {
      setShowFinishModal(true);
    }
  };

  const handlePrev = () => {
    stop();
    saveCurrentAnswerToBackend(currentIndex);
    if (currentIndex > 0) {
      handleSelectQuestion(currentIndex - 1);
    }
  };

  const handleFinish = async () => {
    setShowFinishModal(false);
    setIsEvaluating(true);
    stop();

    if (sessionId) {
      try {
        if (currentQuestion && (answers[currentQuestion.id] || '').trim()) {
          await interviewApi.saveResponse(
            sessionId,
            currentQuestion.id,
            answers[currentQuestion.id].trim()
          );
        }

        toast.loading(
          language === 'ta'
            ? 'பதில்கள் மதிப்பீடு செய்யப்படுகின்றன...'
            : language === 'hi'
            ? 'उत्तरों का मूल्यांकन किया जा रहा है...'
            : 'Analyzing responses against rubric criteria...',
          { id: 'evaluating-toast' }
        );

        await interviewApi.finishSession(sessionId);
        toast.dismiss('evaluating-toast');
        toast.success(
          language === 'ta'
            ? 'நேர்காணல் வெற்றிகரமாக முடிக்கப்பட்டது!'
            : language === 'hi'
            ? 'साक्षात्कार सफलतापूर्वक पूरा हुआ!'
            : 'Interview completed and evaluated!'
        );
        navigate(`/interview/feedback/${sessionId}`);
      } catch (err: any) {
        toast.dismiss('evaluating-toast');
        toast.error(err.message || 'Failed to complete interview evaluation');
        setIsEvaluating(false);
      }
    } else {
      setIsEvaluating(false);
      navigate('/history');
    }
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  if (isLoadingSession) {
    return (
      <div className="max-w-md mx-auto py-24 text-center space-y-3 font-sans">
        <Loader2 size={36} className="mx-auto text-accent-600 animate-spin" />
        <h3 className="text-base font-bold text-[#1D1D1D]">Setting Up Interview Session...</h3>
        <p className="text-xs text-[#6B6B6B]">Preparing your questions and configuring the evaluation workspace</p>
      </div>
    );
  }

  if (!questions || questions.length === 0) {
    return (
      <div className="max-w-md mx-auto py-24 text-center space-y-4 font-sans">
        <AlertCircle size={36} className="mx-auto text-warning-600" />
        <h3 className="text-base font-bold text-[#1D1D1D]">No Questions Found in Session</h3>
        <p className="text-xs text-[#6B6B6B]">Please configure and start a new interview session.</p>
        <Button onClick={() => navigate('/interview/setup')}>Configure Interview</Button>
      </div>
    );
  }

  const currentAnswer = currentQuestion ? (answers[currentQuestion.id] || '') : '';
  const wordCount = currentAnswer.trim() ? currentAnswer.trim().split(/\s+/).length : 0;
  const answeredCount = Object.keys(answers).filter((k) => (answers[k] || '').trim().length > 0).length;

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-16 font-sans text-[#1D1D1D]">
      {/* Top Bar with Timer and Progress */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-[#E5E5E5] shadow-xs">
        <div className="flex items-center gap-3">
          <Badge variant="accent" size="md">{config.role}</Badge>
          <span className="text-xs text-[#6B6B6B]">
            {t('interviewSession.questionNum', 'Question')} <strong className="text-[#1D1D1D]">{currentIndex + 1}</strong> / {questions.length}
          </span>
          <span className="text-xs text-[#6B6B6B]">({answeredCount} {t('interviewSession.answeredCount', 'Answered')})</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Timer Display */}
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
              timeLeft < 30
                ? 'bg-error-600/10 text-error-600 border-error-600/30 animate-pulse'
                : 'bg-[#F7F6F2] text-[#1D1D1D] border-[#E5E5E5]'
            }`}
          >
            <Clock size={14} className={timeLeft < 30 ? 'text-error-600' : 'text-accent-600'} />
            <span>{formatTimer(timeLeft)}</span>
            <button
              onClick={() => setIsTimerPaused(!isTimerPaused)}
              className="ml-1 text-[10px] text-[#6B6B6B] hover:text-[#1D1D1D] underline"
            >
              {isTimerPaused ? t('voice.resume', 'Resume') : t('voice.pause', 'Pause')}
            </button>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={toggleFlag}
            leftIcon={<Flag size={14} className={flaggedQuestions[currentIndex] ? 'fill-warning-600 text-warning-600' : 'text-[#6B6B6B]'} />}
            className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
          >
            {flaggedQuestions[currentIndex] ? t('interviewSession.flagged', 'Flagged') : t('interviewSession.flagQuestion', 'Flag')}
          </Button>

          <Button
            size="sm"
            onClick={() => setShowFinishModal(true)}
            className="bg-success-600 hover:bg-[#3B6647] text-white text-xs shadow-xs"
          >
            {t('interviewSession.finishEarly', 'Finish Early')}
          </Button>
        </div>
      </div>

      {/* Question Selector Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {questions.map((q, idx) => {
          const isAnswered = (answers[q.id] || '').trim().length > 0;
          const isFlagged = flaggedQuestions[idx];
          const isCurrent = idx === currentIndex;

          return (
            <button
              key={q.id}
              onClick={() => handleSelectQuestion(idx)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 border ${
                isCurrent
                  ? 'bg-accent-600 text-white border-accent-600 shadow-xs'
                  : isAnswered
                  ? 'bg-success-600/10 text-success-600 border-success-600/30'
                  : 'bg-white text-[#6B6B6B] border-[#E5E5E5] hover:bg-[#F7F6F2]'
              }`}
            >
              <span>Q{idx + 1}</span>
              {isFlagged && <Flag size={10} className="fill-warning-600 text-warning-600" />}
              {isAnswered && !isCurrent && <CheckCircle2 size={12} className="text-success-600" />}
            </button>
          );
        })}
      </div>

      {/* Main Workspace Split: Question & Answer Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column: Question Prompt & Hints */}
        <div className="lg:col-span-12 space-y-4">
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Badge variant="accent" size="sm">{currentQuestion.topic}</Badge>
                <Badge variant={currentQuestion.difficulty === 'hard' ? 'error' : 'warning'} size="sm">
                  {currentQuestion.difficulty}
                </Badge>
              </div>

              <div className="flex items-center gap-2">
                {/* Sweet Friendly AI Voice Question Reader Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleSpeakQuestion}
                  leftIcon={
                    <Volume2
                      size={14}
                      className={isSpeaking ? 'text-accent-600 animate-pulse' : 'text-[#6B6B6B]'}
                    />
                  }
                  className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
                >
                  {isSpeaking ? t('voice.stop', 'Stop Speaking') : (language === 'ta' ? 'கேள்வியைக் கேளுங்கள்' : language === 'hi' ? 'प्रश्न सुनें' : 'Listen to Question')}
                </Button>

                <button
                  onClick={() => setShowHint(!showHint)}
                  className="text-xs font-medium text-accent-600 hover:underline flex items-center gap-1"
                >
                  <HelpCircle size={14} />
                  {showHint ? t('interviewSession.hideHint', 'Hide Guidance') : t('interviewSession.viewHint', 'View Question Hint')}
                </button>
              </div>
            </div>

            <h2 className="text-lg sm:text-xl font-bold text-[#1D1D1D] leading-snug">
              {currentQuestion.text}
            </h2>

            {/* Hint Box */}
            {showHint && currentQuestion.hints && (
              <div className="mt-4 p-3.5 rounded-xl bg-accent-600/5 border border-accent-600/20 text-xs text-[#1D1D1D] space-y-1">
                <p className="font-bold text-accent-600">{t('interviewSession.hintTitle', 'Interviewer Coaching Hint:')}</p>
                <ul className="list-disc list-inside space-y-0.5 text-[#6B6B6B]">
                  {currentQuestion.hints.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {/* Answer Editor Area */}
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#1D1D1D]">
                  {t('interviewSession.candidateResponse', 'Candidate Response')}
                </span>
                <span className="text-xs text-[#6B6B6B]">
                  ({wordCount} {t('interviewSession.words', 'words')})
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleRecording}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    isRecording
                      ? 'bg-error-600 text-white animate-pulse shadow-xs'
                      : 'bg-[#F7F6F2] border border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#E5E5E5]'
                  }`}
                >
                  {isRecording ? <MicOff size={14} /> : <Mic size={14} className="text-accent-600" />}
                  <span>{isRecording ? t('interviewSession.listening', 'Listening...') : t('interviewSession.voiceDictation', 'Voice Dictation')}</span>
                </button>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowStarCoach(!showStarCoach)}
                  leftIcon={<Sparkles size={13} className="text-accent-600" />}
                  className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
                >
                  {showStarCoach ? t('interviewSession.hideStarHelper', 'Hide STAR Helper') : t('interviewSession.showStarHelper', 'STAR Answer Guide')}
                </Button>
              </div>
            </div>

            {/* STAR Answer Framework Helper Drawer */}
            {showStarCoach && (
              <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-xs space-y-2">
                <h4 className="font-bold text-[#1D1D1D]">{t('interviewSession.showStarHelper', 'Recommended STAR Structure:')}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="p-2 rounded-lg bg-white border border-[#E5E5E5]">
                    <span className="font-bold text-accent-600 block">S - Situation</span>
                    <span className="text-[11px] text-[#6B6B6B]">{t('interviewSession.starSituation', 'Context, team size, challenge.')}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-[#E5E5E5]">
                    <span className="font-bold text-accent-600 block">T - Task</span>
                    <span className="text-[11px] text-[#6B6B6B]">{t('interviewSession.starTask', 'Goal you personally owned.')}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-[#E5E5E5]">
                    <span className="font-bold text-accent-600 block">A - Action</span>
                    <span className="text-[11px] text-[#6B6B6B]">{t('interviewSession.starAction', 'Tools, code, architectural decisions.')}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-[#E5E5E5]">
                    <span className="font-bold text-accent-600 block">R - Result</span>
                    <span className="text-[11px] text-[#6B6B6B]">{t('interviewSession.starResult', 'Metrics, outcomes, lessons learned.')}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Textarea */}
            <textarea
              value={currentAnswer}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={t('interviewSession.answerPlaceholder', "Type your structured answer here, or click 'Voice Dictation' to speak aloud...")}
              rows={8}
              className="w-full p-3.5 rounded-xl border border-[#E5E5E5] bg-white text-xs sm:text-sm text-[#1D1D1D] placeholder-[#6B6B6B] focus:outline-none focus:ring-2 focus:ring-accent-600 leading-relaxed resize-none transition-all"
            />

            {/* Bottom Nav Buttons */}
            <div className="flex items-center justify-between pt-2 border-t border-[#E5E5E5]">
              <Button
                size="sm"
                variant="outline"
                onClick={handlePrev}
                disabled={currentIndex === 0}
                leftIcon={<ChevronLeft size={16} />}
                className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
              >
                {t('interviewSession.prevQuestion', 'Previous Question')}
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={handleNext}
                  rightIcon={<ChevronRight size={16} />}
                  className="bg-accent-600 hover:bg-accent-700 text-white text-xs shadow-xs"
                >
                  {currentIndex === questions.length - 1 ? t('interviewSession.reviewSubmit', 'Review & Submit') : t('interviewSession.nextQuestion', 'Next Question')}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Confirmation Finish Modal */}
      <Modal
        isOpen={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        title={t('interviewSession.confirmFinishTitle', 'Complete Mock Interview Session?')}
      >
        <div className="space-y-4">
          <p className="text-xs text-[#6B6B6B] leading-relaxed">
            {t('interviewSession.confirmFinishDesc', 'Your answers will be evaluated against real corporate scoring rubrics.')}
          </p>

          <div className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-[#6B6B6B]">{t('interviewSession.answeredCount', 'Answered Questions')}:</span>
              <span className="font-bold text-success-600">{answeredCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B6B6B]">{t('interviewSession.unansweredCount', 'Unanswered Questions')}:</span>
              <span className="font-bold text-warning-600">{questions.length - answeredCount}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFinishModal(false)}
              className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
            >
              {t('interviewSession.continueAnswering', 'Continue Answering')}
            </Button>
            <Button
              size="sm"
              onClick={handleFinish}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs shadow-xs"
            >
              {t('interviewSession.submitAndGrade', 'Submit & Grade')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
