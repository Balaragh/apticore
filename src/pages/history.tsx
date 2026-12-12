import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History, Search, Calendar, Clock, ArrowRight,
  Trash2, HelpCircle, CheckCircle2, Plus, Loader2, AlertCircle
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { interviewApi, analyticsApi } from '@/services/interview.api';
import { useLanguage } from '@/contexts/language-context';
import type { InterviewSession } from '@/types';
import toast from 'react-hot-toast';

interface HistoryItem extends InterviewSession {
  score: number | null;
}

export default function HistoryPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [sessions, setSessions] = useState<HistoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function fetchHistory() {
      try {
        setLoading(true);
        setErrorMsg(null);
        const [data, dash] = await Promise.all([
          interviewApi.listSessions(),
          analyticsApi.getDashboard('6m').catch(() => null),
        ]);

        const scoreMap = dash?.sessionScores || {};

        if (isMounted && Array.isArray(data)) {
          const mapped: HistoryItem[] = data.map((item: any) => {
            const sid = item.id || item._id;
            return {
              id: sid,
              startedAt: item.scheduledAt || item.createdAt || new Date().toISOString(),
              completedAt: item.status === 'completed' ? item.endedAt || item.updatedAt : undefined,
              status: item.status === 'completed' ? 'completed' : 'in-progress',
              score: typeof scoreMap[sid] === 'number' ? scoreMap[sid] : null,
              config: {
                role: item.jobRole || item.targetRole || item.role || 'Software Engineer',
                type: item.interviewType || item.type || 'technical',
                difficulty: item.difficulty || 'medium',
                questionCount: item.questionIds?.length || 0,
                timePerQuestion: 180,
                technologies: Array.isArray(item.technologies) ? item.technologies : [],
              },
              questions: [],
              currentQuestionIndex: 0,
              answers: [],
            };
          });
          setSessions(mapped);
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMsg(err?.message || 'Failed to load interview history.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchHistory();
    return () => {
      isMounted = false;
    };
  }, []);

  const filteredSessions = sessions.filter((s) => {
    if (selectedType !== 'all' && s.config.type !== selectedType) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchRole = s.config.role.toLowerCase().includes(q);
      const matchTech = (s.config.technologies || []).some((tech) =>
        tech.toLowerCase().includes(q)
      );
      return matchRole || matchTech;
    }
    return true;
  });

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await interviewApi.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      toast.success('Interview session deleted.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete session.');
    }
  };

  const handleRetake = (session: HistoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    sessionStorage.setItem('apticore_active_config', JSON.stringify(session.config));
    toast.success(`Loaded configuration for ${session.config.role}`);
    navigate('/interview/setup');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
              Session Archive
            </span>
            {sessions.length > 0 && (
              <span className="text-xs font-medium text-accent-700 flex items-center gap-1">
                <CheckCircle2 size={13} /> {sessions.length} Saved Record{sessions.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] mt-1 tracking-tight">
            {t('history.title', 'Interview History')}
          </h1>
          <p className="text-[#6B6B6B] text-sm mt-0.5">
            {t('history.subtitle', 'Review your completed sessions, revisit rubric evaluations, or resume unfinished interviews.')}
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => navigate('/interview/setup')}
          leftIcon={<Plus size={15} />}
          className="text-xs self-start"
        >
          New Interview
        </Button>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-[#FBF0F0] border border-[#B94A48]/25 text-[#B94A48] text-xs flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <Card padding="md">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#929292]" />
            <input
              type="text"
              placeholder="Search by job role or technology..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#D4D4D4] bg-[#F7F6F2] text-xs text-[#1D1D1D] placeholder-[#929292] focus:outline-none focus:ring-2 focus:ring-accent-600/20 focus:border-accent-600 focus:bg-white transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {[
              { id: 'all', label: 'All Formats' },
              { id: 'technical', label: 'Technical' },
              { id: 'behavioral', label: 'Behavioral' },
              { id: 'system-design', label: 'System Design' },
              { id: 'mixed', label: 'Mixed' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedType(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedType === item.id
                    ? 'bg-accent-600 text-white'
                    : 'bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5] hover:text-[#1D1D1D]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Session List */}
      {loading ? (
        <Card padding="lg" className="text-center py-16">
          <Loader2 size={32} className="mx-auto text-accent-600 animate-spin mb-3" />
          <h3 className="font-serif text-base font-medium text-[#1D1D1D]">Loading Interview History...</h3>
          <p className="text-xs text-[#6B6B6B] mt-1">Retrieving your saved interview sessions</p>
        </Card>
      ) : filteredSessions.length === 0 ? (
        <Card padding="lg" className="text-center py-16">
          <HelpCircle size={36} className="mx-auto text-[#929292] mb-3" />
          <h3 className="font-serif text-lg font-medium text-[#1D1D1D]">
            {sessions.length === 0 ? 'No interviews completed yet.' : 'No matching interview records found'}
          </h3>
          <p className="text-xs text-[#6B6B6B] mt-1 max-w-sm mx-auto">
            {sessions.length === 0
              ? 'Start an AI mock or structured technical interview to save your session transcript and rubric report.'
              : 'Try adjusting your search query or interview format filter.'}
          </p>
          <Button
            size="sm"
            onClick={() => navigate('/interview/setup')}
            className="mt-4 text-xs"
          >
            Start Practice Session
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredSessions.map((session) => {
            const isCompleted = session.status === 'completed';

            return (
              <Card
                key={session.id}
                padding="md"
                hover
                onClick={() =>
                  navigate(
                    isCompleted
                      ? `/interview/feedback/${session.id}`
                      : `/interview/session?sessionId=${session.id}`
                  )
                }
                className="group"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 flex items-center justify-center shrink-0 mt-0.5">
                      <History size={17} />
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif font-medium text-base text-[#1D1D1D] group-hover:text-accent-700 transition-colors">
                          {session.config.role}
                        </h3>
                        <Badge variant="default" size="sm">
                          {session.config.type}
                        </Badge>
                        <Badge
                          variant={
                            session.config.difficulty === 'hard'
                              ? 'error'
                              : session.config.difficulty === 'medium'
                              ? 'warning'
                              : 'success'
                          }
                          size="sm"
                        >
                          {session.config.difficulty}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-[#6B6B6B]">
                        <span className="flex items-center gap-1">
                          <Calendar size={13} />
                          {new Date(session.startedAt).toLocaleDateString()}
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          <Clock size={13} />
                          {session.config.questionCount} Questions
                        </span>
                        {session.config.technologies && session.config.technologies.length > 0 && (
                          <>
                            <span>•</span>
                            <span>{session.config.technologies.slice(0, 3).join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-3 sm:pt-0 border-[#E5E5E5]">
                    <div className="text-left sm:text-right">
                      <Badge variant={isCompleted ? 'success' : 'warning'} size="md">
                        {isCompleted
                          ? session.score !== null
                            ? `${session.score}% Score`
                            : 'Completed'
                          : 'In Progress'}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={(e) => handleRetake(session, e)}
                      >
                        Retake
                      </Button>

                      <button
                        type="button"
                        onClick={(e) => handleDelete(session.id, e)}
                        className="p-2 rounded-lg text-[#929292] hover:text-error-600 hover:bg-[#FBF0F0] transition-colors cursor-pointer"
                        title="Delete session"
                        aria-label="Delete session"
                      >
                        <Trash2 size={16} />
                      </button>

                      <Button
                        size="sm"
                        rightIcon={<ArrowRight size={14} />}
                        className="text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(
                            isCompleted
                              ? `/interview/feedback/${session.id}`
                              : `/interview/session?sessionId=${session.id}`
                          );
                        }}
                      >
                        {isCompleted ? 'View Report' : 'Resume'}
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
