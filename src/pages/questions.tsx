import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, BookOpen, Bookmark, BookmarkCheck, Filter, Play, Plus,
  Sparkles, CheckCircle2, ChevronRight, X, Clock, HelpCircle, Video,
  Briefcase, Save, Check, Loader2, AlertCircle
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { STARCoach } from '@/components/interview/star-coach';
import { questionsApi } from '@/services/questions.api';
import type { BankQuestion, InterviewType, Difficulty } from '@/types';
import toast from 'react-hot-toast';

const ROLES = [
  'All Roles',
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Python Developer',
  'Java Developer',
];

interface PracticeEvaluationState {
  score: number;
  feedback: string;
  keyStrengths: string[];
  improvements: string[];
  isAiEvaluated: boolean;
  evaluationSource: 'ai' | 'rule-based';
}

export default function QuestionBankPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRole, setSelectedRole] = useState(() => {
    const roleParam = searchParams.get('role');
    return roleParam && ROLES.includes(roleParam) ? roleParam : 'All Roles';
  });
  const [selectedType, setSelectedType] = useState<string>(() => {
    const typeParam = searchParams.get('type');
    return typeParam && ['technical', 'behavioral', 'system-design', 'hr'].includes(typeParam)
      ? typeParam
      : 'all';
  });
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>(() => {
    const diffParam = searchParams.get('difficulty');
    return diffParam && ['easy', 'medium', 'hard'].includes(diffParam) ? diffParam : 'all';
  });
  const [selectedTopic, setSelectedTopic] = useState<string>('all');

  // Modal states
  const [practiceQuestion, setPracticeQuestion] = useState<BankQuestion | null>(null);
  const [practiceAnswer, setPracticeAnswer] = useState('');
  const [showStarCoach, setShowStarCoach] = useState(false);
  const [isGrading, setIsGrading] = useState(false);
  const [practiceResult, setPracticeResult] = useState<PracticeEvaluationState | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newQuestionTopic, setNewQuestionTopic] = useState('React');
  const [newQuestionRole, setNewQuestionRole] = useState('Frontend Developer');
  const [newQuestionType, setNewQuestionType] = useState<InterviewType>('technical');
  const [newQuestionDifficulty, setNewQuestionDifficulty] = useState<Difficulty>('medium');

  // Load questions from MongoDB backend
  useEffect(() => {
    let isMounted = true;
    async function loadQuestions() {
      try {
        setLoading(true);
        const data = await questionsApi.listQuestions();
        if (isMounted) {
          setQuestions(data);
          const savedIds = data.filter((q) => q.isSaved).map((q) => q.id);
          setBookmarkedIds(savedIds);
        }
      } catch (err: any) {
        toast.error(err.message || 'Failed to load questions from database');
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadQuestions();
    return () => {
      isMounted = false;
    };
  }, []);

  // Unique topics
  const topics = useMemo(() => {
    const set = new Set(questions.map((q) => q.topic));
    return ['all', ...Array.from(set)];
  }, [questions]);

  // Filtered questions
  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      // Role filter
      if (selectedRole !== 'All Roles') {
        const qRole = (q.role || '').toLowerCase();
        const filterRole = selectedRole.toLowerCase();
        if (qRole !== 'common' && !qRole.includes(filterRole.split(' ')[0])) {
          return false;
        }
      }

      // Type / Saved filter
      if (selectedType === 'saved') {
        if (!bookmarkedIds.includes(q.id) && !q.isSaved) return false;
      } else if (selectedType !== 'all') {
        if (q.type !== selectedType) return false;
      }

      // Difficulty filter
      if (selectedDifficulty !== 'all' && q.difficulty !== selectedDifficulty) {
        return false;
      }

      // Topic filter
      if (selectedTopic !== 'all' && q.topic !== selectedTopic) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesText = q.text.toLowerCase().includes(query);
        const matchesTopic = q.topic.toLowerCase().includes(query);
        const matchesTags = (q.tags || []).some((t) => t.toLowerCase().includes(query));
        return matchesText || matchesTopic || matchesTags;
      }

      return true;
    });
  }, [questions, searchQuery, selectedRole, selectedType, selectedDifficulty, selectedTopic, bookmarkedIds]);

  const toggleSave = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await questionsApi.toggleBookmark(id);
      setBookmarkedIds(res.bookmarkedIds);
      setQuestions((prev) =>
        prev.map((q) => (q.id === id ? { ...q, isSaved: res.isSaved } : q))
      );
      toast.success(res.isSaved ? 'Question bookmarked' : 'Bookmark removed');
    } catch {
      toast.error('Failed to update bookmark');
    }
  };

  const handleStartPractice = (q: BankQuestion) => {
    setPracticeQuestion(q);
    setPracticeAnswer(q.userNotes || '');
    setPracticeResult(null);
    setShowStarCoach(q.type === 'behavioral');
  };

  const handleLaunchInVideo = (q: BankQuestion, e?: React.MouseEvent) => {
    e?.stopPropagation();
    sessionStorage.setItem(
      'apticore_active_config',
      JSON.stringify({
        role: q.role || 'Frontend Developer',
        difficulty: q.difficulty,
        type: q.type,
        questionCount: 3,
        durationMinutes: 10,
      })
    );
    navigate(`/interview/video?role=${encodeURIComponent(q.role || 'Frontend Developer')}`);
  };

  const handleGradePracticeAnswer = async () => {
    if (!practiceAnswer.trim() || practiceAnswer.trim().length < 5) {
      toast.error('Please write an answer with at least 5 characters before submitting for evaluation');
      return;
    }
    if (!practiceQuestion) return;

    try {
      setIsGrading(true);
      const evalData = await questionsApi.evaluateAnswer(practiceQuestion.id, practiceAnswer.trim());
      setPracticeResult({
        score: evalData.score,
        feedback: evalData.feedback,
        keyStrengths: evalData.keyStrengths || evalData.evaluation?.strengths || [],
        improvements: evalData.improvements || evalData.evaluation?.improvements || [],
        isAiEvaluated: Boolean(evalData.isAiEvaluated || evalData.evaluationType === 'ai'),
        evaluationSource: (evalData.evaluationSource || evalData.evaluationType || 'rule-based') as 'ai' | 'rule-based',
      });

      // Persist locally in question state
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === practiceQuestion.id
            ? {
                ...q,
                practiceCount: (q.practiceCount || 0) + 1,
                lastPracticed: new Date().toISOString().split('T')[0],
                userNotes: practiceAnswer.trim(),
              }
            : q
        )
      );
      toast.success('Practice answer evaluated and saved to your profile!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to evaluate answer');
    } finally {
      setIsGrading(false);
    }
  };

  const handleCreateCustomQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestionText.trim()) return;

    try {
      const created = await questionsApi.createQuestion({
        text: newQuestionText.trim(),
        type: newQuestionType,
        difficulty: newQuestionDifficulty,
        topic: newQuestionTopic.trim(),
        role: newQuestionRole,
        tags: [newQuestionTopic.toLowerCase(), 'custom'],
      });

      setQuestions((prev) => [created, ...prev]);
      setShowAddModal(false);
      setNewQuestionText('');
      toast.success('Custom question saved to your question bank!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save question to bank');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-accent-50 text-accent-700">
              Curated Library
            </span>
            <span className="text-xs text-surface-400">{filteredQuestions.length} questions available</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] mt-1 tracking-tight">
            Question Bank & STAR Coach
          </h1>
          <p className="text-[#6B6B6B] text-sm mt-0.5">
            Filter by engineering role, category, and difficulty. Practice individually with the STAR coach or launch directly into video mode.
          </p>
        </div>

        <Button
          size="sm"
          leftIcon={<Plus size={16} />}
          onClick={() => setShowAddModal(true)}
        >
          Add Custom Question
        </Button>
      </div>

      {/* Role Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        {ROLES.map((role) => (
          <button
            key={role}
            onClick={() => setSelectedRole(role)}
            className={`px-3 py-1.5 rounded-xl font-medium whitespace-nowrap transition-all ${
              selectedRole === role
                ? 'bg-accent-600 text-white font-semibold shadow-xs'
                : 'bg-white border border-surface-200 text-surface-600 hover:bg-surface-50'
            }`}
          >
            {role}
          </button>
        ))}
      </div>

      {/* Search and Filters */}
      <Card padding="md" className="space-y-4">
        {/* Search Input */}
        <div className="relative">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
          <input
            type="text"
            placeholder="Search by keywords, tags, or concepts (e.g. Virtual DOM, closures, rate limiter, Spring Boot, event loop)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#D4D4D4] bg-[#F7F6F2] focus:bg-white text-xs sm:text-sm text-[#1D1D1D] placeholder-[#929292] focus:outline-none focus:ring-2 focus:ring-accent-600/20 focus:border-accent-600"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-surface-400 hover:text-navy-800"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Filter Row 1: Types & Saved */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-200">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'All Types' },
              { id: 'technical', label: 'Technical' },
              { id: 'behavioral', label: 'Behavioral' },
              { id: 'system-design', label: 'System Design' },
              { id: 'saved', label: 'Bookmarked ⭐' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSelectedType(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  selectedType === tab.id
                    ? 'bg-accent-50 text-accent-700 font-semibold border border-accent-200'
                    : 'text-surface-600 hover:bg-surface-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Filter Row 2: Difficulty & Topic Selectors */}
          <div className="flex items-center gap-2">
            <select
              value={selectedDifficulty}
              onChange={(e) => setSelectedDifficulty(e.target.value)}
              className="text-xs p-1.5 rounded-lg border border-surface-200 bg-surface-50 text-navy-800"
            >
              <option value="all">All Difficulties</option>
              <option value="easy">Beginner / Easy</option>
              <option value="medium">Intermediate / Medium</option>
              <option value="hard">Advanced / Hard</option>
            </select>

            <select
              value={selectedTopic}
              onChange={(e) => setSelectedTopic(e.target.value)}
              className="text-xs p-1.5 rounded-lg border border-surface-200 bg-surface-50 text-navy-800"
            >
              {topics.map((t) => (
                <option key={t} value={t}>
                  {t === 'all' ? 'All Topics' : t}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Question List */}
      {loading ? (
        <Card padding="lg" className="text-center py-12 bg-white border-surface-200">
          <Loader2 size={32} className="mx-auto text-accent-600 animate-spin mb-3" />
          <h3 className="text-sm font-bold text-navy-800">Loading Question Bank...</h3>
          <p className="text-xs text-surface-500 mt-1">Retrieving curated and custom questions from database</p>
        </Card>
      ) : filteredQuestions.length === 0 ? (
        <Card padding="lg" className="text-center py-12">
          <BookOpen size={40} className="mx-auto text-surface-300 mb-3" />
          <h3 className="text-base font-bold text-navy-800">No questions matched your filters</h3>
          <p className="text-xs text-surface-500 mt-1 max-w-sm mx-auto">
            Try adjusting your search keywords, role selection, or difficulty filters.
          </p>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {filteredQuestions.map((q) => {
            const isBookmarked = bookmarkedIds.includes(q.id);
            return (
              <Card
                key={q.id}
                padding="md"
                className="flex flex-col justify-between hover:border-accent-300 transition-all group"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-surface-100 text-surface-600">
                        {q.topic}
                      </span>
                      <Badge
                        variant={
                          q.difficulty === 'hard' ? 'error' : q.difficulty === 'medium' ? 'warning' : 'success'
                        }
                        size="sm"
                      >
                        {q.difficulty}
                      </Badge>
                      {q.role && (
                        <span className="text-[10px] text-surface-400">
                          • {q.role}
                        </span>
                      )}
                    </div>

                    <button
                      onClick={(e) => toggleSave(q.id, e)}
                      className="p-1.5 rounded-lg text-surface-400 hover:text-[#B98542] transition-colors"
                      title={isBookmarked ? 'Remove bookmark' : 'Bookmark question'}
                    >
                      {isBookmarked ? (
                        <BookmarkCheck size={18} className="text-[#B98542] fill-amber-500" />
                      ) : (
                        <Bookmark size={18} />
                      )}
                    </button>
                  </div>

                  <h3 className="text-xs sm:text-sm font-semibold text-navy-900 mt-2.5 leading-relaxed">
                    {q.text}
                  </h3>
                </div>

                <div className="mt-4 pt-3 border-t border-surface-100 flex items-center justify-between text-xs">
                  <span className="text-[11px] text-surface-400">
                    Practiced {q.practiceCount} {q.practiceCount === 1 ? 'time' : 'times'}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => handleLaunchInVideo(q, e)}
                      className="px-2.5 py-1 rounded-lg border border-accent-300 text-accent-700 hover:bg-accent-50 text-[11px] font-medium flex items-center gap-1 transition-colors"
                      title="Practice this question in Video mode"
                    >
                      <Video size={12} /> Video Mode
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      rightIcon={<ChevronRight size={14} />}
                      onClick={() => handleStartPractice(q)}
                      className="text-xs"
                    >
                      Practice
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Practice Modal with STAR Coach & Notes */}
      {practiceQuestion && (
        <Modal
          isOpen={!!practiceQuestion}
          onClose={() => setPracticeQuestion(null)}
          title={`Practice: ${practiceQuestion.topic} (${practiceQuestion.difficulty})`}
        >
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
            <div className="p-4 rounded-xl bg-surface-50 border border-surface-200 space-y-1.5">
              <span className="text-[10px] font-semibold text-accent-600 uppercase tracking-wide">
                {practiceQuestion.type} prompt
              </span>
              <p className="text-sm font-semibold text-navy-800 leading-relaxed">
                "{practiceQuestion.text}"
              </p>
            </div>

            {/* Toggle STAR Coach */}
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-navy-800">
                Your Answer & Delivery Notes
              </label>
              <button
                type="button"
                onClick={() => setShowStarCoach(!showStarCoach)}
                className="text-xs text-accent-600 hover:underline flex items-center gap-1 font-medium"
              >
                <Sparkles size={13} />
                {showStarCoach ? 'Hide STAR Coach' : 'Use STAR Coach Framework'}
              </button>
            </div>

            {showStarCoach && (
              <STARCoach
                compact
                onApplyStar={(text) => setPracticeAnswer(text)}
              />
            )}

            <div>
              <textarea
                value={practiceAnswer}
                onChange={(e) => setPracticeAnswer(e.target.value)}
                placeholder="Write your explanation, approach, or STAR structured response here..."
                rows={6}
                className="w-full p-3 rounded-xl border border-surface-200 bg-white text-xs sm:text-sm text-navy-800 placeholder-surface-400 focus:outline-none focus:ring-2 focus:ring-accent-500 leading-relaxed resize-none font-sans"
              />
              <p className="text-[10px] text-surface-400 mt-1">
                Your answer is evaluated against interview rubrics and persisted to your profile.
              </p>
            </div>

            {/* AI / Rubric Grading result */}
            {practiceResult && (
              <motion.div
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-4 rounded-xl bg-surface-50 border border-surface-200 space-y-3"
              >
                <div className="flex items-center justify-between pb-2 border-b border-surface-200">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-navy-800">
                      Practice Evaluation
                    </span>
                    <Badge variant={practiceResult.evaluationSource === 'ai' ? 'accent' : 'neutral'} size="sm">
                      {practiceResult.evaluationSource === 'ai' ? 'Gemini AI Evaluated' : 'Rubric NLP Evaluated'}
                    </Badge>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className={`text-xl font-serif font-medium ${
                      practiceResult.score >= 80 ? 'text-[#477A55]' : practiceResult.score >= 60 ? 'text-[#B98542]' : 'text-[#B94A48]'
                    }`}>
                      {practiceResult.score}
                    </span>
                    <span className="text-xs text-surface-400">/ 100</span>
                  </div>
                </div>

                <p className="text-xs text-navy-800 leading-relaxed">
                  {practiceResult.feedback}
                </p>

                {practiceResult.keyStrengths && practiceResult.keyStrengths.length > 0 && (
                  <div>
                    <span className="text-[11px] font-bold text-[#477A55] flex items-center gap-1 mb-1">
                      <CheckCircle2 size={13} /> Key Strengths
                    </span>
                    <ul className="text-xs text-surface-600 space-y-1 list-disc list-inside">
                      {practiceResult.keyStrengths.map((str, idx) => (
                        <li key={idx}>{str}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {practiceResult.improvements && practiceResult.improvements.length > 0 && (
                  <div>
                    <span className="text-[11px] font-bold text-[#B98542] flex items-center gap-1 mb-1">
                      <AlertCircle size={13} /> Improvement Areas
                    </span>
                    <ul className="text-xs text-surface-600 space-y-1 list-disc list-inside">
                      {practiceResult.improvements.map((imp, idx) => (
                        <li key={idx}>{imp}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </motion.div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-surface-100">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleLaunchInVideo(practiceQuestion)}
                leftIcon={<Video size={14} />}
              >
                Launch in Video Mode
              </Button>

              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setPracticeQuestion(null)}>
                  Close
                </Button>
                <Button
                  size="sm"
                  onClick={handleGradePracticeAnswer}
                  disabled={isGrading}
                  leftIcon={isGrading ? undefined : <Sparkles size={14} />}
                >
                  {isGrading ? 'Evaluating...' : 'Save & Evaluate'}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Add Custom Question Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Custom Question to Bank"
      >
        <form onSubmit={handleCreateCustomQuestion} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-surface-600 block mb-1">
              Question Text
            </label>
            <textarea
              required
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
              placeholder="e.g. How does the browser determine CSS specificity?"
              rows={3}
              className="w-full p-3 rounded-xl border border-surface-200 bg-white text-xs text-navy-800 focus:outline-none focus:ring-2 focus:ring-accent-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-surface-600 block mb-1">
                Target Role
              </label>
              <select
                value={newQuestionRole}
                onChange={(e) => setNewQuestionRole(e.target.value)}
                className="w-full p-2 rounded-lg border border-surface-200 bg-white text-xs text-navy-800"
              >
                {ROLES.filter((r) => r !== 'All Roles').map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-surface-600 block mb-1">
                Topic
              </label>
              <input
                type="text"
                required
                value={newQuestionTopic}
                onChange={(e) => setNewQuestionTopic(e.target.value)}
                className="w-full p-2 rounded-lg border border-surface-200 bg-white text-xs text-navy-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-surface-600 block mb-1">
                Type
              </label>
              <select
                value={newQuestionType}
                onChange={(e) => setNewQuestionType(e.target.value as InterviewType)}
                className="w-full p-2 rounded-lg border border-surface-200 bg-white text-xs text-navy-800"
              >
                <option value="technical">Technical</option>
                <option value="behavioral">Behavioral</option>
                <option value="system-design">System Design</option>
                <option value="hr">HR</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-surface-600 block mb-1">
                Difficulty
              </label>
              <select
                value={newQuestionDifficulty}
                onChange={(e) => setNewQuestionDifficulty(e.target.value as Difficulty)}
                className="w-full p-2 rounded-lg border border-surface-200 bg-white text-xs text-navy-800"
              >
                <option value="easy">Beginner / Easy</option>
                <option value="medium">Intermediate / Medium</option>
                <option value="hard">Advanced / Hard</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" type="button" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button size="sm" type="submit">
              Save to Question Bank
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
