import { useState, useEffect, useRef } from 'react';
import { Outlet, NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, BookOpen, Video, MessageSquare, FileText, Sparkles,
  Brain, Users, BarChart3, History, Settings, LogOut, Menu, X, Bell,
  ChevronDown, ChevronRight, Bot, Route, HelpCircle, Calendar
} from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import { useAuth } from '@/contexts/auth-context';
import { useLanguage } from '@/contexts/language-context';
import { AIAssistantModal } from '@/components/assistant/ai-assistant';
import { LanguageSelector } from '@/components/ui/language-selector';
import { analyticsApi } from '@/services/interview.api';

interface NavItem {
  to: string;
  labelKey: string;
  defaultLabel: string;
  icon: any;
  tag?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; message: string; read?: boolean }>
  >([]);

  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let isMounted = true;
    async function loadNotifications() {
      try {
        const notifs = await analyticsApi.getNotifications();
        if (isMounted && Array.isArray(notifs)) {
          setNotifications(
            notifs.map((n) => ({
              id: n.id,
              title: n.title,
              message: n.message,
              read: Boolean(n.readAt),
            }))
          );
        }
      } catch {
        if (isMounted) {
          setNotifications([]);
        }
      }
    }
    loadNotifications();
    return () => {
      isMounted = false;
    };
  }, []);

  // Accessible outside-click and Escape handler for header dropdowns
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setSidebarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const navGroups: NavGroup[] = [
    {
      title: 'Workspace',
      items: [
        { to: '/dashboard', labelKey: 'nav.overview', defaultLabel: 'Overview', icon: LayoutDashboard },
        { to: '/analytics', labelKey: 'nav.analytics', defaultLabel: 'Performance Analytics', icon: BarChart3 },
        { to: '/history', labelKey: 'nav.history', defaultLabel: 'Interview History', icon: History },
      ],
    },
    {
      title: 'Interview Studio',
      items: [
        { to: '/interview/ai-video', labelKey: 'nav.aiVideoInterview', defaultLabel: 'AI Video Interview', icon: Video, tag: 'Live AI' },
        { to: '/interview/mock', labelKey: 'nav.mockInterview', defaultLabel: 'AI Mock Interview', icon: MessageSquare },
        { to: '/interview/course-video', labelKey: 'nav.courseVideo', defaultLabel: 'Course Video Interview', icon: BookOpen },
        { to: '/interview/modes', labelKey: 'nav.interviewModes', defaultLabel: 'Interview Modes Hub', icon: Sparkles },
        { to: '/interview/schedule', labelKey: 'nav.livePeerInterview', defaultLabel: 'Real Human Room', icon: Calendar },
      ],
    },
    {
      title: 'Preparation & Drills',
      items: [
        { to: '/courses', labelKey: 'nav.courses', defaultLabel: 'Practice Courses', icon: BookOpen },
        { to: '/resume', labelKey: 'nav.resumeAnalyzer', defaultLabel: 'Resume Analyzer', icon: FileText },
        { to: '/resume/practice', labelKey: 'nav.resumeQuestions', defaultLabel: 'Resume Practice', icon: Sparkles },
        { to: '/aptitude', labelKey: 'nav.aptitude', defaultLabel: 'Aptitude Tests', icon: Brain },
        { to: '/questions', labelKey: 'nav.questionBank', defaultLabel: 'Question Bank', icon: HelpCircle },
        { to: '/roadmap', labelKey: 'nav.roadmap', defaultLabel: 'Learning Roadmap', icon: Route },
        { to: '/group-discussion', labelKey: 'nav.groupDiscussion', defaultLabel: 'Group Discussion', icon: Users },
      ],
    },
    {
      title: 'Account',
      items: [
        { to: '/settings', labelKey: 'nav.settings', defaultLabel: 'Settings', icon: Settings },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);

  const resolveLabel = (item: NavItem) => {
    const translated = t(item.labelKey);
    return translated && translated !== item.labelKey ? translated : item.defaultLabel;
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const markAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await Promise.all(unread.map((n) => analyticsApi.markNotificationRead(n.id).catch(() => {})));
    } catch {
      // Best-effort backend synchronization
    }
  };

  const currentNav =
    allNavItems
      .slice()
      .sort((a, b) => b.to.length - a.to.length)
      .find((item) =>
        item.to === '/dashboard'
          ? location.pathname === '/dashboard'
          : location.pathname.startsWith(item.to)
      );

  const pageBreadcrumb = (() => {
    if (currentNav) return resolveLabel(currentNav);
    if (location.pathname.startsWith('/interview/setup')) return 'Configure Interview';
    if (location.pathname.startsWith('/interview/session')) return 'Practice Session';
    if (location.pathname.startsWith('/interview/feedback')) return 'Evaluation Report';
    if (location.pathname.startsWith('/interview/live')) return 'Live Interview Room';
    if (location.pathname.startsWith('/interview/video')) return 'Video Session';
    return 'Workspace';
  })();

  const renderSidebarNav = (closeMobile?: () => void) => (
    <div className="flex-1 py-4 px-3 space-y-5 overflow-y-auto">
      {navGroups.map((group) => (
        <div key={group.title} className="space-y-1">
          <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-[0.08em] text-[#929292]">
            {group.title}
          </div>
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/resume' || item.to === '/dashboard'}
              onClick={closeMobile}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[#F1F0EC] text-[#1D1D1D] border border-[#E5E5E5]'
                    : 'text-[#6B6B6B] hover:bg-[#F1F0EC]/70 hover:text-[#1D1D1D] border border-transparent'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <item.icon
                      size={16}
                      className={`shrink-0 ${isActive ? 'text-[#1D1D1D]' : 'text-[#929292]'}`}
                    />
                    <span className="truncate">{resolveLabel(item)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#A5AD91]" aria-hidden="true" />
                    )}
                    {item.tag && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F1F0EC] text-[#6B6B6B] border border-[#E5E5E5]">
                        {item.tag}
                      </span>
                    )}
                  </div>
                </>
              )}
            </NavLink>
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F6F2] flex font-sans text-[#1D1D1D]">
      {/* ── Desktop Sidebar ── */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-white border-r border-[#E5E5E5] fixed inset-y-0 left-0 z-30">
        <div className="h-16 flex items-center px-5 border-b border-[#E5E5E5] bg-white">
          <Link to="/dashboard" aria-label="AptiCore Overview">
            <Logo size="md" showTagline={false} />
          </Link>
        </div>

        {renderSidebarNav()}

        <div className="p-3.5 border-t border-[#E5E5E5] bg-[#F7F6F2]">
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-white hover:bg-[#F1F0EC] text-[#1D1D1D] border border-[#D4D4D4] rounded-lg font-medium text-xs transition-colors cursor-pointer"
          >
            <Bot size={15} className="text-accent-600" />
            <span>AI Practice Mentor</span>
          </button>
        </div>
      </aside>

      {/* ── Mobile Sidebar Drawer ── */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[#1D1D1D]/40 backdrop-blur-[2px] z-40 lg:hidden"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="fixed inset-y-0 left-0 w-72 bg-white border-r border-[#E5E5E5] z-50 lg:hidden flex flex-col shadow-xl"
              aria-label="Mobile navigation"
            >
              <div className="h-16 flex items-center justify-between px-5 border-b border-[#E5E5E5]">
                <Logo size="md" />
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-1.5 rounded-lg text-[#6B6B6B] hover:bg-[#F1F0EC]"
                  aria-label="Close navigation menu"
                >
                  <X size={20} />
                </button>
              </div>

              {renderSidebarNav(() => setSidebarOpen(false))}

              <div className="p-4 border-t border-[#E5E5E5] bg-[#F7F6F2]">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarOpen(false);
                    setAssistantOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-accent-600 text-white rounded-lg font-medium text-xs"
                >
                  <Bot size={15} />
                  <span>Open AI Mentor</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* ── Main Content Container ── */}
      <div className="flex-1 lg:ml-64 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 bg-white/95 backdrop-blur-xs border-b border-[#E5E5E5] flex items-center justify-between px-4 lg:px-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-[#F1F0EC] text-[#6B6B6B]"
              aria-label="Open navigation menu"
            >
              <Menu size={20} />
            </button>

            {/* Breadcrumb Navigation */}
            <div className="flex items-center gap-2 text-xs sm:text-sm text-[#6B6B6B] min-w-0">
              <span className="hidden sm:inline font-medium text-[#929292]">AptiCore</span>
              <ChevronRight size={14} className="hidden sm:inline text-[#D4D4D4] shrink-0" />
              <span className="font-semibold text-[#1D1D1D] truncate">{pageBreadcrumb}</span>
            </div>
          </div>

          {/* Right Header Bar Actions */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageSelector variant="header" />

            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-50 text-accent-700 border border-accent-200 font-medium text-xs hover:bg-accent-100 transition-colors cursor-pointer"
              title={t('header.aiAssistant', 'AI Assistant')}
            >
              <Bot size={15} />
              <span className="hidden md:inline">AI Mentor</span>
            </button>

            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setProfileOpen(false);
                }}
                aria-expanded={notifOpen}
                aria-haspopup="menu"
                aria-label="Notifications"
                className="p-2 rounded-lg hover:bg-[#F7F6F2] text-[#6B6B6B] transition-colors relative border border-[#E5E5E5] bg-white cursor-pointer"
              >
                <Bell size={16} />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-accent-600 rounded-full" />
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-lg border border-[#E5E5E5] overflow-hidden z-50"
                  >
                    <div className="p-3.5 border-b border-[#E5E5E5] flex items-center justify-between bg-[#F7F6F2]">
                      <h4 className="font-semibold text-xs text-[#1D1D1D]">
                        {t('header.notifications', 'Notifications')}
                      </h4>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="text-[11px] text-accent-600 hover:underline font-medium"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-[#E5E5E5]">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[#6B6B6B]">
                          No notifications available.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`p-3 text-xs space-y-0.5 ${n.read ? 'bg-white' : 'bg-accent-50/40'}`}
                          >
                            <p className="font-semibold text-[#1D1D1D]">{n.title}</p>
                            <p className="text-[#6B6B6B] text-[11px] leading-relaxed">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profile Dropdown */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(!profileOpen);
                  setNotifOpen(false);
                }}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-lg hover:bg-[#F7F6F2] transition-colors border border-[#E5E5E5] bg-white cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-accent-600 text-white flex items-center justify-center font-semibold text-xs">
                  {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <span className="hidden md:block text-xs font-medium text-[#1D1D1D] max-w-[140px] truncate">
                  {user?.name || 'Account'}
                </span>
                <ChevronDown size={13} className="text-[#929292]" />
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-[#E5E5E5] overflow-hidden z-50 p-1.5 space-y-0.5"
                  >
                    <div className="p-2.5 border-b border-[#E5E5E5] mb-1">
                      <p className="text-xs font-semibold text-[#1D1D1D] truncate">
                        {user?.name || 'Signed-in User'}
                      </p>
                      <p className="text-[11px] text-[#6B6B6B] truncate">
                        {user?.email || ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigate('/settings');
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#6B6B6B] hover:text-[#1D1D1D] hover:bg-[#F7F6F2] rounded-md font-medium"
                    >
                      <Settings size={14} /> {t('nav.settings', 'Settings')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/history');
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#6B6B6B] hover:text-[#1D1D1D] hover:bg-[#F7F6F2] rounded-md font-medium"
                    >
                      <History size={14} /> {t('nav.history', 'Interview History')}
                    </button>
                    <div className="h-px bg-[#E5E5E5] my-1" />
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-error-600 hover:bg-[#FBF0F0] rounded-md font-semibold"
                    >
                      <LogOut size={14} /> {t('nav.logout', 'Sign Out')}
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Content Outlet */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          {user && user.isEmailVerified === false && (
            <div className="mb-6 p-3.5 rounded-xl bg-[#FBF5EC] border border-[#B98542]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#1D1D1D]">
              <span>
                Your email address (<strong>{user.email}</strong>) is not verified yet. Verify your email to unlock resume uploads and live interview scheduling.
              </span>
              <Link
                to="/verify-email?status=pending"
                className="shrink-0 font-semibold text-[#1D1D1D] hover:text-[#333333] underline"
              >
                Verify Email
              </Link>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Multilingual AI Assistant Modal / Drawer */}
      <AIAssistantModal isOpen={assistantOpen} onClose={() => setAssistantOpen(false)} />
    </div>
  );
}
