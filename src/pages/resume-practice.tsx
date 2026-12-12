import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Sparkles, Volume2, Mic, MicOff, CheckCircle2,
  AlertCircle, ArrowRight, RefreshCw, HelpCircle, FileText,
  Briefcase, Code2, Award, ChevronRight
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/language-context';
import { useVoice } from '@/contexts/voice-context';
import { createSpeechRecognizer, isSpeechRecognitionSupported, type SpeechRecognitionController } from '@/lib/speech';
import { resumeApi, type ResumeAnalysis, type ResumeQuestion } from '@/services/resume.api';
import { questionsApi, type EvaluateAnswerResult } from '@/services/questions.api';
import toast from 'react-hot-toast';

interface ProjectQuestion {
  id: string;
  type: string;
  question: string;
  modelAnswer: string;
  followUp: string;
  sourceContext?: string;
  generatedBy?: 'ai' | 'resume-rule' | 'curated';
  hints?: string[];
  expectedPoints?: string[];
}

interface ResumeProjectGroup {
  id: string;
  title: string;
  techStack: string[];
  description: string;
  sampleQuestions: ProjectQuestion[];
}

export default function ResumePracticePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, language } = useLanguage();
  const { speak, stop, isSpeaking } = useVoice();

  const [activeResume, setActiveResume] = useState<ResumeAnalysis | null>(null);
  const [projectGroups, setProjectGroups] = useState<ResumeProjectGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0);
  const [userAnswer, setUserAnswer] = useState<string>('');
  const [isMicListening, setIsMicListening] = useState<boolean>(false);
  const [showModelAnswer, setShowModelAnswer] = useState<boolean>(false);
  const [activeFollowUp, setActiveFollowUp] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isGeneratingMore, setIsGeneratingMore] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evaluationResult, setEvaluationResult] = useState<EvaluateAnswerResult | null>(null);

  const recognizerRef = useRef<SpeechRecognitionController | null>(null);

  // Load resume and questions on mount
  useEffect(() => {
    let isMounted = true;

    async function loadResumeAndQuestions() {
      setIsLoading(true);
      try {
        const stateResumeId = (location.state as any)?.resumeId;
        const searchParams = new URLSearchParams(location.search);
        const queryResumeId = searchParams.get('resumeId');
        const resumeIdToFetch = stateResumeId || queryResumeId;

        let resume: ResumeAnalysis | null = null;

        if (resumeIdToFetch) {
          try {
            resume = await resumeApi.getResume(resumeIdToFetch);
          } catch {
            // Resume not found or forbidden
          }
        }

        if (!resume) {
          const allResumes = await resumeApi.listResumes().catch(() => []);
          if (allResumes.length > 0) {
            resume = allResumes[0];
          }
        }

        if (!isMounted) return;

        if (resume) {
          setActiveResume(resume);

          // Fetch previously saved questions or generate fresh grounded questions
          let questions: ResumeQuestion[] = await resumeApi.getQuestions(resume.id).catch(() => []);
          if (questions.length === 0) {
            questions = await resumeApi.generateQuestions(resume.id, {
              targetRole: resume.targetRole,
              language: language === 'ta' ? 'ta' : language === 'hi' ? 'hi' : 'en',
              questionCount: 6,
            }).catch(() => []);
          }

          // Build grounded project & skill question groups
          const groups: ResumeProjectGroup[] = [];

          // 1. Projects group if extracted
          if (resume.parsedProjects && resume.parsedProjects.length > 0) {
            resume.parsedProjects.forEach((proj, idx) => {
              // Find questions specifically referencing this project title or category
              const matchingQuestions = questions.filter(
                (q) =>
                  q.sourceContext?.toLowerCase().includes(proj.title.toLowerCase()) ||
                  q.questionText.toLowerCase().includes(proj.title.toLowerCase())
              );

              const projQuestions: ProjectQuestion[] = (
                matchingQuestions.length > 0 ? matchingQuestions : questions.slice(idx * 2, idx * 2 + 2)
              ).map((q) => ({
                id: q.id,
                type: q.category === 'system-design' ? 'Architectural' : q.category === 'behavioral' ? 'Behavioral' : 'Technical',
                question: q.questionText,
                modelAnswer:
                  q.expectedPoints && q.expectedPoints.length > 0
                    ? q.expectedPoints.join(' ')
                    : q.hints?.join(' ') || 'Address architectural decisions and trade-offs.',
                followUp: q.hints?.[0] || 'How would you measure the performance and scale of this implementation?',
                sourceContext: q.sourceContext || `Grounded in Project: ${proj.title}`,
                generatedBy: q.generatedBy,
                hints: q.hints,
                expectedPoints: q.expectedPoints,
              }));

              if (projQuestions.length > 0) {
                groups.push({
                  id: `proj-${idx}`,
                  title: proj.title,
                  techStack: proj.technologies && proj.technologies.length > 0 ? proj.technologies : ['Architecture'],
                  description: proj.description || `Technical project extracted from ${resume!.originalFilename}.`,
                  sampleQuestions: projQuestions,
                });
              }
            });
          }

          // 2. Extracted Skills & Behavioral group
          const nonProjectQuestions = questions.filter(
            (q) => !groups.some((g) => g.sampleQuestions.some((sq) => sq.id === q.id))
          );

          if (nonProjectQuestions.length > 0 || groups.length === 0) {
            const mappedGeneral: ProjectQuestion[] = (
              nonProjectQuestions.length > 0 ? nonProjectQuestions : questions
            ).map((q) => ({
              id: q.id,
              type: q.category === 'system-design' ? 'Architectural' : q.category === 'behavioral' ? 'Behavioral' : 'Technical',
              question: q.questionText,
              modelAnswer:
                q.expectedPoints && q.expectedPoints.length > 0
                  ? q.expectedPoints.join(' ')
                  : 'Articulate technical mechanics and operational trade-offs.',
              followUp: q.hints?.[0] || 'What was the toughest bug or trade-off you solved here?',
              sourceContext: q.sourceContext || `Grounded in ${resume!.targetRole}`,
              generatedBy: q.generatedBy,
              hints: q.hints,
              expectedPoints: q.expectedPoints,
            }));

            groups.push({
              id: 'skills-grill',
              title: `${resume.targetRole || 'Technical'} Skill & Experience Defense`,
              techStack: resume.parsedSkills?.map((s) => s.name).slice(0, 8) || ['Engineering'],
              description: `Interview questions grounded directly in the verified skills and achievements from ${resume.originalFilename}.`,
              sampleQuestions: mappedGeneral,
            });
          }

          setProjectGroups(groups);
          if (groups.length > 0) {
            setSelectedGroupId(groups[0].id);
          }
        } else {
          setProjectGroups([]);
          setSelectedGroupId('');
        }
      } catch (err) {
        console.warn('Could not load resume practice questions:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadResumeAndQuestions();

    return () => {
      isMounted = false;
      stop();
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }
    };
  }, [location.state, location.search, language, stop]);

  const selectedGroup =
    projectGroups.find((p) => p.id === selectedGroupId) ||
    projectGroups[0] ||
    null;

  const activeQuestion =
    selectedGroup?.sampleQuestions?.[activeQuestionIdx] ||
    selectedGroup?.sampleQuestions?.[0] ||
    null;

  const handleReadAloud = (text: string) => {
    if (isSpeaking) {
      stop();
    } else {
      speak(text, language);
      toast.success(
        language === 'ta'
          ? 'கேள்வி வாசிக்கப்படுகிறது...'
          : language === 'hi'
          ? 'प्रश्न बोला जा रहा है...'
          : 'Reading question aloud...'
      );
    }
  };

  const toggleMic = () => {
    if (!isMicListening) {
      if (!isSpeechRecognitionSupported()) {
        toast.error('Speech recognition is not supported in this browser. Please type your response.');
        return;
      }

      setIsMicListening(true);
      toast.success('Microphone listening... Speak your technical answer.');

      recognizerRef.current = createSpeechRecognizer(
        (chunk, isFinal) => {
          if (isFinal) {
            setUserAnswer((prev) => (prev ? `${prev} ${chunk.trim()}` : chunk.trim()));
          }
        },
        () => {
          setIsMicListening(false);
        },
        language
      );

      recognizerRef.current.start();
    } else {
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }
      setIsMicListening(false);
      toast('Microphone stopped.', { icon: '🛑' });
    }
  };

  const handleSubmitAnswer = async () => {
    if (!userAnswer.trim()) {
      toast.error('Please enter or dictate an answer before submitting for evaluation.');
      return;
    }

    if (!activeQuestion) return;

    setIsEvaluating(true);
    const toastId = toast.loading('Evaluating your answer against technical criteria...');

    try {
      const result = await questionsApi.evaluateAnswer(activeQuestion.id, {
        answer: userAnswer.trim(),
        questionText: activeQuestion.question,
        targetRole: activeResume?.targetRole,
        language: language === 'ta' ? 'ta' : language === 'hi' ? 'hi' : 'en',
      });

      toast.dismiss(toastId);
      setEvaluationResult(result);
      setShowModelAnswer(true);
      if (activeQuestion.followUp) {
        setActiveFollowUp(activeQuestion.followUp);
      }
      toast.success(`Answer evaluated! Score: ${result.score}/100`);
    } catch (err: any) {
      toast.dismiss(toastId);
      setShowModelAnswer(true);
      toast.error(err.message || 'Evaluation service temporarily unavailable.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleNextQuestion = () => {
    setShowModelAnswer(false);
    setActiveFollowUp(null);
    setUserAnswer('');
    setEvaluationResult(null);
    stop();

    if (selectedGroup && activeQuestionIdx < selectedGroup.sampleQuestions.length - 1) {
      setActiveQuestionIdx((prev) => prev + 1);
    } else {
      toast.success('Completed all practice questions for this section!');
    }
  };

  const handleGenerateMoreQuestions = async () => {
    if (!activeResume || isGeneratingMore) return;
    setIsGeneratingMore(true);
    const toastId = toast.loading('Generating more role-grounded questions...');

    try {
      const newQuestions = await resumeApi.generateQuestions(activeResume.id, {
        targetRole: activeResume.targetRole,
        questionCount: 4,
        difficulty: 'hard',
        language: language === 'ta' ? 'ta' : language === 'hi' ? 'hi' : 'en',
      });

      toast.dismiss(toastId);
      toast.success(`Generated ${newQuestions.length} new practice questions!`);

      // Refresh question list
      const mappedNew: ProjectQuestion[] = newQuestions.map((q) => ({
        id: q.id,
        type: q.category === 'system-design' ? 'Architectural' : q.category === 'behavioral' ? 'Behavioral' : 'Technical',
        question: q.questionText,
        modelAnswer: q.expectedPoints?.join(' ') || 'Address architectural design patterns and failure modes.',
        followUp: q.hints?.[0] || 'How would you optimize this under high latency?',
        sourceContext: q.sourceContext || 'Resume Grounded',
        generatedBy: q.generatedBy,
        hints: q.hints,
        expectedPoints: q.expectedPoints,
      }));

      setProjectGroups((prev) => [
        ...prev,
        {
          id: `fresh-questions-${Date.now()}`,
          title: `Advanced Deep-Dive (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
          techStack: activeResume.parsedSkills?.map((s) => s.name).slice(0, 6) || ['Full Stack'],
          description: `Fresh technical questions generated for ${activeResume.targetRole}.`,
          sampleQuestions: mappedNew,
        },
      ]);
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err.message || 'Failed to generate questions.');
    } finally {
      setIsGeneratingMore(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* 1. Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
              {t('resumePractice.title', 'Resume-Grounded Question Practice')}
            </h1>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-accent-50 text-accent-700 border border-accent-200">
              {activeResume ? 'Document-Grounded' : 'Practice Studio'}
            </span>
          </div>
          <p className="text-[#6B6B6B] text-sm mt-1">
            {activeResume
              ? `Practicing technical and behavioral questions grounded strictly in "${activeResume.originalFilename}" (${activeResume.targetRole}).`
              : t('resumePractice.subtitle', 'Drill into technical questions specifically tailored to the projects, frameworks, and achievements listed on your resume.')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeResume && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleGenerateMoreQuestions}
              disabled={isGeneratingMore}
              leftIcon={<Sparkles size={14} className={isGeneratingMore ? 'animate-spin' : ''} />}
              className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
            >
              {isGeneratingMore ? 'Generating...' : 'Generate More Questions'}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/resume')}
            className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
          >
            {t('resume.title', 'View Resume Report')}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Card padding="lg" className="bg-white border-[#E5E5E5] text-center py-12">
          <RefreshCw size={24} className="animate-spin text-accent-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#1D1D1D]">Loading resume-grounded questions...</p>
        </Card>
      ) : projectGroups.length === 0 ? (
        /* Empty State */
        <Card padding="lg" className="bg-white border-[#E5E5E5] text-center py-12 space-y-3 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-[#F7F6F2] border border-[#E5E5E5] flex items-center justify-center mx-auto text-[#6B6B6B]">
            <FileText size={26} />
          </div>
          <h3 className="text-base font-bold text-[#1D1D1D]">No Resume Uploaded for Practice</h3>
          <p className="text-xs text-[#6B6B6B] max-w-md mx-auto">
            Upload your resume document in PDF or DOCX format to extract your real technical skills, projects, and work experience, and practice tailored interview questions.
          </p>
          <div className="pt-2">
            <Button
              onClick={() => navigate('/resume')}
              className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
            >
              Go to Resume Upload
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* 2. Select Project / Topic Group */}
          <div className="bg-white p-5 rounded-2xl border border-[#E5E5E5] shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                Select Section to Defend:
              </label>
              <span className="text-[11px] text-[#6B6B6B]">
                {projectGroups.length} topic {projectGroups.length === 1 ? 'group' : 'groups'} available
              </span>
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {projectGroups.map((group) => {
                const isSelected = selectedGroupId === group.id;
                return (
                  <div
                    key={group.id}
                    onClick={() => {
                      setSelectedGroupId(group.id);
                      setActiveQuestionIdx(0);
                      setShowModelAnswer(false);
                      setActiveFollowUp(null);
                      setUserAnswer('');
                      setEvaluationResult(null);
                    }}
                    className={`p-4 rounded-xl border text-left cursor-pointer transition-all ${
                      isSelected
                        ? 'border-accent-600 bg-accent-600/5 ring-1 ring-accent-600 shadow-xs'
                        : 'border-[#E5E5E5] hover:border-[#D4D4D4] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <h4 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-1.5 truncate">
                        <Code2 size={15} className="text-accent-600 shrink-0" />
                        <span className="truncate">{group.title}</span>
                      </h4>
                      {isSelected && (
                        <span className="text-[10px] font-bold text-accent-600 bg-accent-600/10 px-2 py-0.5 rounded-full border border-accent-600/20 shrink-0">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B6B6B] line-clamp-2 leading-relaxed">
                      {group.description}
                    </p>
                    <div className="flex flex-wrap gap-1 mt-2.5">
                      {group.techStack.map((tech) => (
                        <span
                          key={tech}
                          className="text-[10px] px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5] font-medium"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Question Defense Studio */}
          {activeQuestion && selectedGroup && (
            <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E5E5E5] pb-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="accent" size="sm">
                    {activeQuestion.type} Question
                  </Badge>

                  {activeQuestion.sourceContext && (
                    <Badge variant="neutral" size="sm" className="text-[#6B6B6B] bg-[#F7F6F2]">
                      {activeQuestion.sourceContext}
                    </Badge>
                  )}

                  <span className="text-[11px] font-semibold text-[#6B6B6B]">
                    {activeQuestion.generatedBy === 'ai'
                      ? 'AI-Grounded'
                      : activeQuestion.generatedBy === 'resume-rule'
                      ? 'Verified Resume Grounding'
                      : 'Curated'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#6B6B6B]">
                    Question {activeQuestionIdx + 1} of {selectedGroup.sampleQuestions.length}
                  </span>

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleReadAloud(activeQuestion.question)}
                    leftIcon={<Volume2 size={14} className={isSpeaking ? 'text-accent-600 animate-pulse' : ''} />}
                    className="text-xs text-[#6B6B6B] hover:text-[#1D1D1D]"
                  >
                    {isSpeaking ? 'Mute' : 'Listen'}
                  </Button>
                </div>
              </div>

              {/* Question Text */}
              <div className="p-4 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                <h3 className="text-base font-bold text-[#1D1D1D] leading-relaxed">
                  "{activeQuestion.question}"
                </h3>
              </div>

              {/* Expected Skills & Hints (if available) */}
              {activeQuestion.hints && activeQuestion.hints.length > 0 && (
                <div className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-xs text-[#6B6B6B] space-y-1">
                  <p className="font-semibold text-[#1D1D1D] flex items-center gap-1">
                    <HelpCircle size={13} className="text-accent-600" />
                    Preparation Hints:
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-[#6B6B6B]">
                    {activeQuestion.hints.map((h, hIdx) => (
                      <li key={hIdx}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Candidate Answer Workspace */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                    Your Technical Defense:
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={toggleMic}
                    leftIcon={isMicListening ? <MicOff size={14} className="text-error-600 animate-bounce" /> : <Mic size={14} />}
                    className={`text-xs ${isMicListening ? 'text-error-600 bg-error-600/10' : 'text-[#6B6B6B] hover:text-[#1D1D1D]'}`}
                  >
                    {isMicListening ? 'Listening (Click to Stop)' : 'Dictate with Voice'}
                  </Button>
                </div>

                <textarea
                  rows={4}
                  value={userAnswer}
                  onChange={(e) => setUserAnswer(e.target.value)}
                  placeholder="Articulate your architecture rationale, state tradeoffs, performance profiling, or testing strategy..."
                  className="w-full p-4 rounded-xl border border-[#D4D4D4] bg-white text-[#1D1D1D] text-sm focus:outline-none focus:ring-2 focus:ring-accent-600 focus:border-transparent placeholder-[#929292]"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowModelAnswer(!showModelAnswer)}
                  className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
                >
                  {showModelAnswer ? 'Hide Exemplar' : 'Peek Model Answer'}
                </Button>

                <Button
                  onClick={handleSubmitAnswer}
                  disabled={isEvaluating}
                  size="md"
                  rightIcon={<ArrowRight size={15} />}
                  className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold shadow-xs disabled:opacity-60"
                >
                  {isEvaluating ? 'Evaluating Answer...' : t('resumePractice.gradeAnswer', 'Evaluate Answer')}
                </Button>
              </div>

              {/* 4. Real Answer Evaluation Feedback */}
              {evaluationResult && (
                <div className="p-4 rounded-xl bg-accent-600/5 border border-accent-600/20 space-y-3 mt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-accent-600 uppercase tracking-wider">
                      Evaluation Assessment
                    </span>
                    <Badge variant={evaluationResult.isSatisfactory ? 'success' : 'warning'} size="sm">
                      Score: {evaluationResult.score}/100
                    </Badge>
                  </div>

                  {evaluationResult.interviewerSpokenReply && (
                    <div className="p-3 rounded-lg bg-white border border-[#E5E5E5] text-xs text-[#1D1D1D] leading-relaxed">
                      <p className="font-semibold text-[#1D1D1D] mb-1">Interviewer Feedback:</p>
                      "{evaluationResult.interviewerSpokenReply}"
                    </div>
                  )}

                  {evaluationResult.keyStrengths && evaluationResult.keyStrengths.length > 0 && (
                    <div>
                      <p className="text-[11px] font-bold text-success-600 mb-1 flex items-center gap-1">
                        <CheckCircle2 size={13} />
                        Key Strengths Identified:
                      </p>
                      <ul className="list-disc list-inside text-xs text-[#6B6B6B] space-y-0.5">
                        {evaluationResult.keyStrengths.map((str, sIdx) => (
                          <li key={sIdx}>{str}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {evaluationResult.improvements && evaluationResult.improvements.length > 0 && (
                    <div>
                      <p className="text-[11px] font-bold text-warning-600 mb-1 flex items-center gap-1">
                        <AlertCircle size={13} />
                        Recommended Refinements:
                      </p>
                      <ul className="list-disc list-inside text-xs text-[#6B6B6B] space-y-0.5">
                        {evaluationResult.improvements.map((imp, iIdx) => (
                          <li key={iIdx}>{imp}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* 5. Model Answer & Follow-up Breakdown */}
              {showModelAnswer && (
                <div className="p-4 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-3 mt-4">
                  <div>
                    <p className="text-xs font-bold text-success-600 flex items-center gap-1 mb-1">
                      <CheckCircle2 size={14} />
                      {t('resumePractice.exemplarAnswer', 'Recommended Exemplar Answer')}:
                    </p>
                    <p className="text-xs text-[#1D1D1D] leading-relaxed">
                      {activeQuestion.modelAnswer}
                    </p>
                  </div>

                  {activeFollowUp && (
                    <div className="pt-2 border-t border-[#E5E5E5] text-xs">
                      <p className="font-bold text-accent-600 mb-0.5">
                        Probable Follow-Up Scrutiny:
                      </p>
                      <p className="text-[#6B6B6B]">
                        "{activeFollowUp}"
                      </p>
                    </div>
                  )}

                  <div className="pt-2 flex justify-end">
                    <Button size="sm" onClick={handleNextQuestion} className="bg-accent-600 hover:bg-accent-700 text-white text-xs">
                      {t('interviewSession.nextQuestion', 'Next Question')} →
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
