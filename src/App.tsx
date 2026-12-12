import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/contexts/auth-context';
import { ThemeProvider } from '@/contexts/theme-context';
import { LanguageProvider } from '@/contexts/language-context';
import { VoiceProvider } from '@/contexts/voice-context';
import { VoiceCaptionsOverlay } from '@/components/ui/voice-captions';
import { ProtectedRoute, PublicRoute } from '@/components/layout/route-guards';
import { DashboardLayout } from '@/components/layout/dashboard-layout';

// Lazy-loaded Pages for Route Code-Splitting
const LandingPage = lazy(() => import('@/pages/landing'));
const LoginPage = lazy(() => import('@/pages/auth/login'));
const RegisterPage = lazy(() => import('@/pages/auth/register'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/forgot-password'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/reset-password'));
const EmailVerificationPage = lazy(() => import('@/pages/auth/email-verification'));

// 8 Primary Navigation Sections
const DashboardPage = lazy(() => import('@/pages/dashboard'));
const CoursesPage = lazy(() => import('@/pages/courses'));
const CourseVideoInterviewPage = lazy(() => import('@/pages/interview/course-video'));
const AIMockInterviewPage = lazy(() => import('@/pages/interview/mock'));
const ResumePage = lazy(() => import('@/pages/resume'));
const ResumePracticePage = lazy(() => import('@/pages/resume-practice'));
const AptitudePage = lazy(() => import('@/pages/aptitude'));
const GroupDiscussionPage = lazy(() => import('@/pages/group-discussion'));

// Secondary & Ancillary Pages
const VideoInterviewPage = lazy(() => import('@/pages/interview/video'));
const InterviewSetupPage = lazy(() => import('@/pages/interview/setup'));
const InterviewSessionPage = lazy(() => import('@/pages/interview/session'));
const InterviewFeedbackPage = lazy(() => import('@/pages/interview/feedback'));
const InterviewSchedulePage = lazy(() => import('@/pages/interview/schedule'));
const LiveInterviewRoomPage = lazy(() => import('@/pages/interview/live-room'));
const InterviewModesPage = lazy(() => import('@/pages/interview/modes'));
const AIVideoInterviewPage = lazy(() => import('@/pages/interview/ai-video'));
const QuestionBankPage = lazy(() => import('@/pages/questions'));
const RoadmapPage = lazy(() => import('@/pages/roadmap'));
const AnalyticsPage = lazy(() => import('@/pages/analytics'));
const HistoryPage = lazy(() => import('@/pages/history'));
const SettingsPage = lazy(() => import('@/pages/settings'));
const NotFoundPage = lazy(() => import('@/pages/not-found'));

function RouteLoadingFallback() {
  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 text-center" role="status" aria-label="Loading page">
      <div className="w-8 h-8 border-3 border-[#E5E5E5] border-t-[#1D1D1D] rounded-full animate-spin mb-3" />
      <span className="text-xs font-medium text-[#6B6B6B]">Loading AptiCore...</span>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <LanguageProvider>
          <VoiceProvider>
            <AuthProvider>
              <BrowserRouter>
                <VoiceCaptionsOverlay />
                <Toaster
                position="top-right"
                toastOptions={{
                  duration: 3500,
                  style: {
                    background: '#FFFFFF',
                    color: '#1D1D1D',
                    fontSize: '13px',
                    borderRadius: '12px',
                    padding: '12px 16px',
                    border: '1px solid #E5E5E5',
                    boxShadow: '0 4px 12px -2px rgba(29, 29, 29, 0.08)',
                  },
                  success: {
                    iconTheme: {
                      primary: '#477A55',
                      secondary: '#fff',
                    },
                  },
                  error: {
                    iconTheme: {
                      primary: '#B94A48',
                      secondary: '#fff',
                    },
                  },
                }}
              />

              <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
                  {/* Public Landing */}
                  <Route path="/" element={<LandingPage />} />

                  {/* Public Auth Routes */}
                  <Route
                    path="/login"
                    element={
                      <PublicRoute>
                        <LoginPage />
                      </PublicRoute>
                    }
                  />
                  <Route
                    path="/register"
                    element={
                      <PublicRoute>
                        <RegisterPage />
                      </PublicRoute>
                    }
                  />
                  <Route
                    path="/forgot-password"
                    element={
                      <PublicRoute>
                        <ForgotPasswordPage />
                      </PublicRoute>
                    }
                  />
                  <Route
                    path="/reset-password"
                    element={
                      <PublicRoute>
                        <ResetPasswordPage />
                      </PublicRoute>
                    }
                  />
                  <Route
                    path="/verify-email"
                    element={<EmailVerificationPage />}
                  />

                  {/* Compatibility aliases for legacy/prefixed auth paths */}
                  <Route
                    path="/auth/verify-email"
                    element={<EmailVerificationPage />}
                  />
                  <Route
                    path="/auth/reset-password"
                    element={
                      <PublicRoute>
                        <ResetPasswordPage />
                      </PublicRoute>
                    }
                  />
                  <Route
                    path="/auth/login"
                    element={<Navigate to="/login" replace />}
                  />
                  <Route
                    path="/auth/register"
                    element={<Navigate to="/register" replace />}
                  />
                  <Route
                    path="/auth/forgot-password"
                    element={<Navigate to="/forgot-password" replace />}
                  />

                  {/* Protected App Routes wrapped in Corporate DashboardLayout */}
                  <Route
                    element={
                      <ProtectedRoute>
                        <DashboardLayout />
                      </ProtectedRoute>
                    }
                  >
                    {/* The 8 Primary Required Sections */}
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/courses" element={<CoursesPage />} />
                    <Route path="/interview/course-video" element={<CourseVideoInterviewPage />} />
                    <Route path="/interview/mock" element={<AIMockInterviewPage />} />
                    <Route path="/resume" element={<ResumePage />} />
                    <Route path="/resume/practice" element={<ResumePracticePage />} />
                    <Route path="/aptitude" element={<AptitudePage />} />
                    <Route path="/group-discussion" element={<GroupDiscussionPage />} />

                    {/* Secondary & Ancillary Workspaces */}
                    <Route path="/interview" element={<InterviewModesPage />} />
                    <Route path="/interview/modes" element={<InterviewModesPage />} />
                    <Route path="/interview/ai-video" element={<AIVideoInterviewPage />} />
                    <Route path="/interview/video" element={<VideoInterviewPage />} />
                    <Route path="/interview/setup" element={<InterviewSetupPage />} />
                    <Route path="/interview/session" element={<InterviewSessionPage />} />
                    <Route path="/interview/feedback/:id" element={<InterviewFeedbackPage />} />
                    <Route path="/interview/schedule" element={<InterviewSchedulePage />} />
                    <Route path="/interview/live" element={<Navigate to="/interview/schedule" replace />} />
                    <Route path="/questions" element={<QuestionBankPage />} />
                    <Route path="/roadmap" element={<RoadmapPage />} />
                    <Route path="/analytics" element={<AnalyticsPage />} />
                    <Route path="/history" element={<HistoryPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                  </Route>

                  {/* Dedicated Live Peer Interview Room (Supports both authenticated users and invited guests) */}
                  <Route
                    path="/interview/live/:roomId"
                    element={<LiveInterviewRoomPage />}
                  />

                  {/* 404 Catch-All */}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </AuthProvider>
        </VoiceProvider>
      </LanguageProvider>
    </ThemeProvider>
  </QueryClientProvider>
);
}
