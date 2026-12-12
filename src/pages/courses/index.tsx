import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BookOpen, Search, Filter, Clock, CheckCircle2, Play, Sparkles,
  Bookmark, ChevronRight, Video, Award, ArrowRight, Layers, Star
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ProgressBar } from '@/components/ui/progress-bar';
import { PRACTICE_COURSES, type PracticeCourse, type CourseLesson } from '@/lib/courses-data';
import { analyticsApi } from '@/services/interview.api';
import { useLanguage } from '@/contexts/language-context';
import toast from 'react-hot-toast';

const CATEGORIES = ['All', 'Fundamentals', 'Languages', 'Core CS', 'Web & Systems', 'Interview Prep'] as const;

export default function CoursesPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedCourse, setSelectedCourse] = useState<PracticeCourse | null>(null);
  const [activeLesson, setActiveLesson] = useState<CourseLesson | null>(null);
  const [completedLessonIds, setCompletedLessonIds] = useState<string[]>([]);
  const [bookmarkedCourseIds, setBookmarkedCourseIds] = useState<string[]>([]);

  useEffect(() => {
    let isMounted = true;
    async function loadCourseProgress() {
      try {
        const progress = await analyticsApi.getProgress();
        if (!isMounted || !progress) return;
        setCompletedLessonIds(progress.completedCourseLessons || []);
        setBookmarkedCourseIds(progress.bookmarkedCourseIds || []);
      } catch {
        // Fresh user starts with empty progress
      }
    }
    loadCourseProgress();
    return () => {
      isMounted = false;
    };
  }, []);

  const toggleBookmark = async (courseId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const wasBookmarked = bookmarkedCourseIds.includes(courseId);
    const updated = wasBookmarked
      ? bookmarkedCourseIds.filter((id) => id !== courseId)
      : [...bookmarkedCourseIds, courseId];
    setBookmarkedCourseIds(updated);
    try {
      await analyticsApi.updateProgress({ bookmarkedCourseIds: updated });
      toast.success(wasBookmarked ? 'Course removed from bookmarks' : 'Course bookmarked');
    } catch {
      toast.error('Failed to save bookmark.');
    }
  };

  const toggleLessonCompleted = async (lessonId: string) => {
    const isCompleted = completedLessonIds.includes(lessonId);
    const updated = isCompleted
      ? completedLessonIds.filter((id) => id !== lessonId)
      : [...completedLessonIds, lessonId];
    setCompletedLessonIds(updated);
    try {
      await analyticsApi.updateProgress({ completedCourseLessons: updated });
      toast.success(isCompleted ? 'Marked as uncompleted' : 'Lesson marked as completed');
    } catch {
      toast.error('Failed to save lesson progress.');
    }
  };

  // Filtered courses
  const filteredCourses = PRACTICE_COURSES.filter((course) => {
    const matchesCategory = selectedCategory === 'All' || course.category === selectedCategory;
    const matchesSearch =
      course.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      course.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      course.tags.some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const getCourseProgress = (course: PracticeCourse) => {
    if (course.lessons.length === 0) return 0;
    const completedCount = course.lessons.filter((l) => completedLessonIds.includes(l.id)).length;
    return Math.round((completedCount / course.lessons.length) * 100);
  };

  const totalCompletedLessons = completedLessonIds.length;
  const totalCourses = PRACTICE_COURSES.length;

  return (
    <div className="space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* 1. Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
              {t('nav.courses')}
            </h1>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-accent-50 text-accent-700 border border-accent-200">
              {PRACTICE_COURSES.length} Curated Tracks
            </span>
          </div>
          <p className="text-[#6B6B6B] text-sm mt-1">
            Structured curriculum covering CS fundamentals, programming languages, systems design, and behavioral frameworks.
          </p>
        </div>

        <Button
          onClick={() => navigate('/interview/course-video')}
          leftIcon={<Video size={16} />}
        >
          {t('nav.courseVideo')}
        </Button>
      </div>

      {/* 2. Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#929292]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search topics, algorithms, languages..."
            className="w-full pl-10 pr-4 py-2 rounded-xl text-xs sm:text-sm border border-[#D4D4D4] bg-white text-[#1D1D1D] placeholder:text-[#929292] focus:outline-none focus:ring-2 focus:ring-accent-600/20 focus:border-accent-600 transition-all"
          />
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 no-scrollbar">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-accent-600 text-white'
                  : 'bg-white text-[#6B6B6B] border border-[#E5E5E5] hover:border-[#D4D4D4] hover:text-[#1D1D1D]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Course Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredCourses.map((course) => {
          const progress = getCourseProgress(course);
          const isBookmarked = bookmarkedCourseIds.includes(course.id);

          return (
            <div
              key={course.id}
              onClick={() => setSelectedCourse(course)}
              className="bg-white rounded-2xl border border-[#E5E5E5] p-5 hover:border-[#D4D4D4] shadow-[0_1px_2px_rgba(29,29,29,0.04)] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]">
                      {course.category}
                    </span>
                    <Badge
                      variant={
                        course.difficulty === 'Advanced'
                          ? 'error'
                          : course.difficulty === 'Intermediate'
                          ? 'warning'
                          : 'success'
                      }
                      size="sm"
                    >
                      {course.difficulty}
                    </Badge>
                  </div>

                  <button
                    onClick={(e) => toggleBookmark(course.id, e)}
                    className="p-1.5 rounded-lg text-[#929292] hover:text-[#B98542] hover:bg-[#F7F6F2] transition-colors"
                    title={isBookmarked ? 'Remove bookmark' : 'Bookmark course'}
                  >
                    <Bookmark
                      size={16}
                      className={isBookmarked ? 'fill-[#B98542] text-[#B98542]' : ''}
                    />
                  </button>
                </div>

                <h3 className="font-serif font-medium text-base text-[#1D1D1D] group-hover:text-accent-700 transition-colors line-clamp-1">
                  {course.title}
                </h3>
                <p className="text-xs text-[#6B6B6B] mt-1.5 line-clamp-3 leading-relaxed">
                  {course.description}
                </p>

                <div className="flex flex-wrap gap-1 mt-3">
                  {course.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="text-[10px] px-2 py-0.5 rounded-md bg-[#F7F6F2] text-[#6B6B6B] border border-[#E5E5E5]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-4 mt-4 border-t border-[#E5E5E5]">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-[#929292] flex items-center gap-1 text-[11px]">
                    <Clock size={12} /> ~{course.estimatedHours} hrs • {course.lessons.length} lessons
                  </span>
                  <span className="font-semibold text-[#1D1D1D] text-[11px]">
                    {progress}%
                  </span>
                </div>

                <div className="w-full bg-[#F1F0EC] h-1.5 rounded-full overflow-hidden mb-3.5">
                  <div
                    className="bg-[#A5AD91] h-1.5 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 text-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCourse(course);
                    }}
                  >
                    View Syllabus
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1 text-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/interview/course-video?courseId=${course.id}`);
                    }}
                    rightIcon={<Play size={12} />}
                  >
                    AI Interview
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4. Course Detail & Syllabus Modal */}
      <Modal
        isOpen={!!selectedCourse}
        onClose={() => {
          setSelectedCourse(null);
          setActiveLesson(null);
        }}
        size="lg"
        title={selectedCourse?.title}
      >
        {selectedCourse && (
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-accent-50 text-accent-700 font-semibold">
                  {selectedCourse.category}
                </span>
                <span className="text-surface-400">
                  {selectedCourse.lessons.length} Lessons • {selectedCourse.practiceQuestionCount} Practice Questions
                </span>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  const id = selectedCourse.id;
                  setSelectedCourse(null);
                  navigate(`/interview/course-video?courseId=${id}`);
                }}
                leftIcon={<Video size={14} />}
              >
                Start AI Interview on this Course
              </Button>
            </div>

            <p className="text-xs text-surface-600 leading-relaxed">
              {selectedCourse.description}
            </p>

            {/* Lesson List */}
            <div className="space-y-3">
              <h4 className="font-bold text-xs uppercase tracking-wider text-surface-400">
                Course Syllabus & Interactive Lessons
              </h4>

              {selectedCourse.lessons.map((lesson, idx) => {
                const isCompleted = completedLessonIds.includes(lesson.id);
                return (
                  <div
                    key={lesson.id}
                    className="p-3.5 rounded-xl border border-surface-200 bg-surface-50/50 hover:bg-white transition-all flex items-start justify-between gap-3"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-accent-600">
                          Lesson {idx + 1}:
                        </span>
                        <h5 className="font-bold text-sm text-navy-900">
                          {lesson.title}
                        </h5>
                      </div>
                      <p className="text-xs text-surface-500 mt-1 leading-relaxed">
                        {lesson.summary}
                      </p>

                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {lesson.keyConcepts.map((kc) => (
                          <span
                            key={kc}
                            className="text-[10px] px-2 py-0.5 rounded-md bg-surface-100 text-surface-600"
                          >
                            ✓ {kc}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <span className="text-[11px] text-surface-400 flex items-center gap-1">
                        <Clock size={11} /> {lesson.durationMinutes}m
                      </span>

                      <button
                        onClick={() => toggleLessonCompleted(lesson.id)}
                        className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all flex items-center gap-1.5 ${
                          isCompleted
                            ? 'bg-[#EEF5F0] text-[#477A55] border border-[#477A55]/25'
                            : 'bg-white text-surface-600 border border-surface-200 hover:text-navy-900'
                        }`}
                      >
                        <CheckCircle2 size={13} className={isCompleted ? 'text-[#477A55]' : 'text-surface-400'} />
                        {isCompleted ? 'Completed' : 'Mark Done'}
                      </button>

                      <button
                        onClick={() => setActiveLesson(lesson)}
                        className="text-xs text-accent-600 font-semibold hover:underline"
                      >
                        Read Notes →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      {/* 5. Lesson Reader Modal */}
      <Modal
        isOpen={!!activeLesson}
        onClose={() => setActiveLesson(null)}
        size="lg"
        title={activeLesson?.title}
      >
        {activeLesson && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-surface-400 border-b border-surface-100 pb-2">
              <span>Estimated Reading Time: {activeLesson.durationMinutes} mins</span>
              <button
                onClick={() => toggleLessonCompleted(activeLesson.id)}
                className="text-accent-600 hover:underline font-semibold flex items-center gap-1"
              >
                <CheckCircle2 size={13} />
                {completedLessonIds.includes(activeLesson.id) ? 'Lesson Completed' : 'Mark as Completed'}
              </button>
            </div>

            <div className="prose max-w-none text-xs sm:text-sm leading-relaxed space-y-3 font-sans">
              <div className="p-3 bg-surface-50 rounded-xl border border-surface-200">
                <p className="font-semibold text-navy-800 text-xs mb-1">
                  Core Takeaways:
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-xs text-surface-600">
                  {activeLesson.keyConcepts.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>

              <div className="whitespace-pre-line text-surface-700">
                {activeLesson.contentMarkdown}
              </div>

              <div className="p-3.5 bg-accent-50/50 rounded-xl border border-accent-200/50 mt-4">
                <p className="font-bold text-accent-800 text-xs mb-1.5 flex items-center gap-1.5">
                  <Star size={13} className="text-[#B98542] fill-[#B98542]" />
                  Actual Interview Questions from this Lesson:
                </p>
                <ul className="space-y-1 text-xs text-navy-800">
                  {activeLesson.interviewQuestions.map((iq) => (
                    <li key={iq} className="flex items-start gap-2">
                      <span className="text-accent-600 font-bold">•</span>
                      <span>{iq}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-surface-100">
              <Button size="sm" onClick={() => setActiveLesson(null)}>
                Done Reading
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
