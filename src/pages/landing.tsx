import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, Video, FileText, MessageSquare, BookOpen, Brain,
  Sparkles, Users, Bot, Check
} from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import { Button } from '@/components/ui/button';
import { LanguageSelector } from '@/components/ui/language-selector';
import { useLanguage } from '@/contexts/language-context';

const corePillars = [
  {
    icon: BookOpen,
    title: '11 Structured Practice Courses',
    desc: 'Curriculum spanning Programming Fundamentals, Python, Java, DSA, DBMS & SQL, OS, Networks, OOP, Web Dev, and Behavioral Prep.',
    badge: 'Curriculum',
  },
  {
    icon: Video,
    title: 'Dual Live Interview Modes',
    desc: 'Practice face-to-face with an interactive AI interviewer with synchronized speech or schedule invite-only WebRTC sessions with real peers.',
    badge: 'AI + WebRTC',
  },
  {
    icon: MessageSquare,
    title: 'Multilingual AI Mock Interview',
    desc: 'Practice role-specific technical and behavioral interviews in English, Tamil (தமிழ்), or Hindi (हिन्दी) with rubric scoring.',
    badge: '3 Languages',
  },
  {
    icon: FileText,
    title: 'Explainable Resume & ATS Analyzer',
    desc: 'Parse PDF or DOCX resumes cleanly, inspect keyword alignment breakdowns, and review structured improvement recommendations.',
    badge: 'ATS Engine',
  },
  {
    icon: Sparkles,
    title: 'Resume-Grounded Question Practice',
    desc: 'Answer technical and architectural questions derived directly from your uploaded resume projects and technologies.',
    badge: 'Grounded',
  },
  {
    icon: Brain,
    title: 'Timed Aptitude Benchmarks',
    desc: 'Curated question banks across Quantitative Aptitude, Logical Reasoning, Verbal Ability, and Core CS fundamentals.',
    badge: 'Timed Drills',
  },
  {
    icon: Users,
    title: 'Group Discussion Simulator',
    desc: 'Practice turn-taking, structured framing, and balanced counter-arguments with moderated AI discussion participants.',
    badge: 'Simulation',
  },
  {
    icon: Bot,
    title: 'Always-Available AI Mentor',
    desc: 'Clarify concepts, refine STAR responses, and check strategy guidance in English, Tamil, or Hindi across every page.',
    badge: 'Mentor',
  },
];

export default function LandingPage() {
  const { t } = useLanguage();

  return (
    <div className="min-h-screen bg-[#F7F6F2] font-sans text-[#1D1D1D] selection:bg-accent-600 selection:text-white">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xs border-b border-[#E5E5E5]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Logo size="md" showTagline={true} />

          <div className="flex items-center gap-3">
            <LanguageSelector variant="header" />

            <Link to="/login">
              <Button variant="ghost" size="sm">
                {t('auth.signInHere', 'Sign In')}
              </Button>
            </Link>
            <Link to="/register">
              <Button size="sm">{t('auth.registerHere', 'Create Account')}</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative pt-16 pb-20 lg:pt-24 lg:pb-28">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 bg-accent-50 text-accent-700 border border-accent-200 px-3.5 py-1.5 rounded-full text-xs font-semibold mb-6"
          >
            <Sparkles size={13} className="text-accent-600" />
            <span>Multilingual Interview Preparation Platform</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="font-serif text-4xl sm:text-5xl lg:text-6xl font-medium text-[#1D1D1D] leading-[1.08] tracking-tight max-w-4xl mx-auto"
          >
            Prepare Smarter.
            <br />
            <span className="text-accent-600">Interview Better.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="mt-6 text-base sm:text-lg text-[#6B6B6B] max-w-2xl mx-auto leading-relaxed"
          >
            AptiCore helps engineers prepare with structured mock interviews, interactive AI video coaching, explainable ATS resume analysis, and timed aptitude drills in English, Tamil, and Hindi.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5"
          >
            <Link to="/register" className="w-full sm:w-auto">
              <Button size="lg" rightIcon={<ArrowRight size={17} />} className="w-full sm:w-auto">
                Start Preparing Free
              </Button>
            </Link>
            <Link to="/login" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto">
                Sign In to Workspace
              </Button>
            </Link>
          </motion.div>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-6 text-xs text-[#6B6B6B] font-medium">
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-accent-600" />
              11 Study Tracks
            </span>
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-accent-600" />
              Live AI & Peer Video Modes
            </span>
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-accent-600" />
              English, Tamil & Hindi Support
            </span>
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-accent-600" />
              Explainable ATS Scoring
            </span>
          </div>
        </div>
      </section>

      {/* 8 Core Pillars Section */}
      <section className="py-16 bg-white border-y border-[#E5E5E5]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-700">
              Platform Capabilities
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] mt-1">
              Everything Required for Technical & Placement Readiness
            </h2>
            <p className="text-[#6B6B6B] text-sm mt-2">
              From foundational computer science courses to realistic technical interviews and verified score tracking.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
            {corePillars.map((pillar) => (
              <div
                key={pillar.title}
                className="bg-[#F7F6F2] rounded-2xl p-5 border border-[#E5E5E5] hover:border-[#D4D4D4] hover:bg-white transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3.5">
                    <div className="w-10 h-10 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 flex items-center justify-center">
                      <pillar.icon size={19} />
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white text-[#6B6B6B] border border-[#E5E5E5]">
                      {pillar.badge}
                    </span>
                  </div>

                  <h3 className="font-serif font-medium text-base text-[#1D1D1D] leading-snug">
                    {pillar.title}
                  </h3>
                  <p className="text-xs text-[#6B6B6B] mt-2 leading-relaxed">
                    {pillar.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 bg-[#F7F6F2] border-t border-[#E5E5E5] text-xs text-[#6B6B6B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <Logo size="sm" showTagline={true} />
          <p>© {new Date().getFullYear()} AptiCore. Prepare Smarter. Interview Better.</p>
        </div>
      </footer>
    </div>
  );
}
