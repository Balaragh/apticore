import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic, MicOff, Video, VideoOff, ScreenShare, PhoneOff, Settings,
  MessageSquare, FileText, Code2, Users, ChevronRight, ChevronLeft,
  CheckCircle2, AlertCircle, Copy, ExternalLink, Shield, Star,
  Volume2, Maximize2, Minimize2, Send, Clock, Sparkles, RefreshCw
} from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/contexts/auth-context';
import { useLiveWebRTC } from '@/hooks/useLiveWebRTC';
import { ApiError } from '@/lib/api-client';
import { interviewApi } from '@/services/interview.api';
import { questionsApi } from '@/services/questions.api';
import type {
  InterviewUserRole,
  InterviewStage,
  InterviewQuestion,
  LiveInterviewEvaluation,
  ScheduledInterview,
} from '@/types';
import toast from 'react-hot-toast';

const INTERVIEW_STAGES: { id: InterviewStage; label: string }[] = [
  { id: 'intro', label: '1. Introduction & Overview' },
  { id: 'technical', label: '2. Technical Concepts' },
  { id: 'coding', label: '3. Live Problem Solving' },
  { id: 'system-design', label: '4. System Architecture' },
  { id: 'behavioral', label: '5. Behavioral & Culture' },
  { id: 'qa', label: '6. Candidate Q&A' },
  { id: 'wrap-up', label: '7. Wrap Up' },
];

export default function LiveInterviewRoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const roomCode = (roomId || searchParams.get('room') || '').trim();
  const urlGuestToken = searchParams.get('guestToken') || '';

  // Initial role hint; overridden authoritatively by backend session & Socket.IO session_details
  const urlRole = searchParams.get('role') as InterviewUserRole | null;
  const [role, setRole] = useState<InterviewUserRole>(urlRole === 'interviewer' ? 'interviewer' : 'candidate');

  // Load scheduled session details
  const [session, setSession] = useState<ScheduledInterview | null>(null);

  // Active Stage & Question index
  const [currentStage, setCurrentStage] = useState<InterviewStage>('technical');
  const [questionList, setQuestionList] = useState<InterviewQuestion[]>([]);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);

  // Live Shared Code state
  const [codeContent, setCodeContent] = useState<string>(
    `// Live Technical Workspace\n// Language: TypeScript\n\nfunction findLongestSubarray(nums: number[], k: number): number {\n  // Candidate live coding area\n  let maxLength = 0;\n  let currentSum = 0;\n  // Write your solution here...\n  return maxLength;\n}\n`
  );

  // Private Interviewer Evaluation Rubric State
  const [technicalRating, setTechnicalRating] = useState<number>(4);
  const [problemSolvingRating, setProblemSolvingRating] = useState<number>(4);
  const [communicationRating, setCommunicationRating] = useState<number>(4);
  const [interviewerRecommendation, setInterviewerRecommendation] = useState<
    'strong-hire' | 'hire' | 'weak-hire' | 'no-hire'
  >('hire');
  const [interviewerNotes, setInterviewerNotes] = useState<string>('');
  const [publicCandidateFeedback, setPublicCandidateFeedback] = useState<string>('');
  const [candidateNotes, setCandidateNotes] = useState<string>('');

  // UI Panels
  const [activeTab, setActiveTab] = useState<'questions' | 'coding' | 'chat' | 'participants'>('questions');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [showDeviceSettings, setShowDeviceSettings] = useState<boolean>(false);
  const [showEndCallModal, setShowEndCallModal] = useState<boolean>(false);
  const [showEvaluationModal, setShowEvaluationModal] = useState<boolean>(false);
  const [chatInputText, setChatInputText] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [speakerVolume, setSpeakerVolume] = useState<number>(1);
  const [guestName, setGuestName] = useState<string>('');
  const [guestTokenInput, setGuestTokenInput] = useState<string>(urlGuestToken);
  const [hasEnteredGuest, setHasEnteredGuest] = useState<boolean>(Boolean(user || urlGuestToken));
  const [guestConsent, setGuestConsent] = useState<boolean>(true);
  const [guestExited, setGuestExited] = useState<boolean>(false);

  // Video Element Refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveRoleStateRef = useRef<{
    isHost: boolean;
    effectiveRole: InterviewUserRole;
    sessionId: string | null;
    isAuthenticated: boolean;
  }>({
    isHost: false,
    effectiveRole: role,
    sessionId: null,
    isAuthenticated: Boolean(user),
  });

  const handleQuestionSync = useCallback((idx: number) => setCurrentQuestionIdx(idx), []);
  const handleStageSync = useCallback((stage: InterviewStage) => setCurrentStage(stage), []);
  const handleCodeSync = useCallback((code: string) => setCodeContent(code), []);
  const handleCallEnded = useCallback(() => {
    if (liveRoleStateRef.current.isHost || liveRoleStateRef.current.effectiveRole === 'interviewer') {
      setShowEvaluationModal(true);
    } else if (!liveRoleStateRef.current.isAuthenticated) {
      setGuestExited(true);
      toast.success('The live interview session has ended.');
    } else if (liveRoleStateRef.current.sessionId) {
      navigate(`/interview/feedback/${liveRoleStateRef.current.sessionId}`);
    } else {
      navigate('/interview/schedule');
    }
  }, [navigate]);

  const userName =
    user?.name ||
    guestName ||
    (role === 'interviewer'
      ? session?.interviewerName || 'Lead Interviewer'
      : session?.candidateName || 'Candidate');

  // Test speaker chime via Web Audio API
  const testSpeakerChime = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.2 * speakerVolume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
      toast.success('Speaker test tone played');
    } catch {
      toast('Speaker test tone');
    }
  }, [speakerVolume]);

  // ─── Initialize WebRTC Hook ──────────────────────────────────────────────
  const activeGuestToken = !user && hasEnteredGuest ? guestTokenInput.trim() || undefined : undefined;
  const socketEnabled = Boolean(roomCode && !guestExited && (user || activeGuestToken));

  const {
    localStream,
    remoteStream,
    isCameraOn,
    isMicMuted,
    isScreenSharing,
    callState,
    effectiveRole,
    isHost,
    connectionError,
    waitingParticipants,
    remoteParticipant,
    connectionQuality,
    chatMessages,
    audioInputDevices,
    videoInputDevices,
    selectedAudioDeviceId,
    selectedVideoDeviceId,
    startLocalMedia,
    toggleCamera,
    toggleMic,
    toggleScreenShare,
    switchCamera,
    switchMicrophone,
    admitCandidate,
    denyCandidate,
    sendChatMessage,
    syncQuestion,
    syncStage,
    syncCode,
    leaveCall,
    endCallForEveryone,
    reconnectPeer,
  } = useLiveWebRTC({
    roomCode,
    role,
    userName,
    userEmail: user?.email,
    guestToken: activeGuestToken,
    enabled: socketEnabled,
    onQuestionSync: handleQuestionSync,
    onStageSync: handleStageSync,
    onCodeSync: handleCodeSync,
    onCallEnded: handleCallEnded,
  });

  liveRoleStateRef.current = {
    isHost,
    effectiveRole,
    sessionId: session?.id || null,
    isAuthenticated: Boolean(user),
  };

  // Sync UI role strictly to server-authoritative role from session_details
  useEffect(() => {
    setRole(effectiveRole);
  }, [effectiveRole]);

  // Load session metadata on mount
  useEffect(() => {
    if (!roomCode) return;
    let isMounted = true;
    async function loadRoomDetails() {
      try {
        const backendSession = await interviewApi.getInterviewByRoom(roomCode);
        if (isMounted && backendSession) {
          const mapped: ScheduledInterview = {
            id: backendSession.id,
            roomCode: backendSession.roomCode,
            title: backendSession.title,
            role: backendSession.role || backendSession.jobRole || 'Full Stack Developer',
            type: backendSession.type || backendSession.interviewType || 'technical',
            scheduledFor: backendSession.scheduledFor || backendSession.scheduledAt || new Date().toISOString(),
            durationMinutes: backendSession.durationMinutes || 45,
            interviewerName: backendSession.interviewerName || 'Lead Interviewer',
            interviewerEmail: backendSession.interviewerEmail || '',
            candidateName: backendSession.candidateName || 'Candidate',
            candidateEmail: backendSession.candidateEmail || '',
            status: backendSession.status === 'completed' ? 'completed' : 'scheduled',
            createdAt: backendSession.createdAt || new Date().toISOString(),
            meetingNotes: backendSession.meetingNotes || '',
          };
          setSession(mapped);

          // Authoritatively derive role based on session records
          if (user) {
            const interviewerEmail = backendSession.interviewerEmail?.trim().toLowerCase();
            const isSessionInterviewer =
              (backendSession.interviewerId && String(backendSession.interviewerId) === String(user.id)) ||
              (interviewerEmail ? interviewerEmail === user.email?.toLowerCase() : false) ||
              user.role === 'admin';
            setRole(isSessionInterviewer ? 'interviewer' : 'candidate');
          }

          // If questions exist from backend session, use them
          if (backendSession.questionIds && backendSession.questionIds.length > 0) {
            const mappedQuestions: InterviewQuestion[] = backendSession.questionIds.map((q: any, i: number) => ({
              id: q.id || q._id || `q-${i + 1}`,
              text: q.text || q.questionText || 'Interview question prompt',
              type: q.type || backendSession.type || 'technical',
              difficulty: q.difficulty || 'medium',
              topic: q.topic || 'Core Engineering',
              role: q.role || mapped.role,
              hints: q.hints || [],
              expectedPoints: q.expectedPoints || [],
            }));
            setQuestionList(mappedQuestions);
            return;
          }

          try {
            const realQuestions = await questionsApi.listQuestions({ role: mapped.role, difficulty: 'medium' });
            if (isMounted) {
              setQuestionList(
                (realQuestions || []).slice(0, 6).map((q: any, i: number) => ({
                  id: q.id || q._id || `q-${i + 1}`,
                  text: q.questionText || q.text || 'Technical question prompt',
                  type: q.category || q.type || 'technical',
                  difficulty: q.difficulty || 'medium',
                  topic: q.topic || 'Engineering',
                  role: q.role || mapped.role,
                  hints: q.hints || [],
                  expectedPoints: q.expectedPoints || [],
                }))
              );
            }
          } catch {
            if (isMounted) setQuestionList([]);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          setSession(null);
          setQuestionList([]);
          if (!activeGuestToken && err instanceof ApiError && (err.status === 403 || err.status === 401 || err.status === 404)) {
            toast.error(err.message || 'You do not have permission to access this interview room.');
          }
        }
      }
    }

    loadRoomDetails();
    return () => {
      isMounted = false;
    };
  }, [roomCode, activeGuestToken]);

  // Request initial local camera & mic upon joining
  useEffect(() => {
    startLocalMedia();
  }, [startLocalMedia]);

  // Bind local stream to local video element with autoplay safeguard
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch((err) => {
        console.warn('Local preview autoplay notice:', err);
      });
    }
  }, [localStream, callState, role, isCameraOn]);

  // Bind remote stream to remote video element with autoplay safeguard
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
      remoteVideoRef.current.play().catch((err) => {
        console.warn('Remote video playback auto-play notice:', err);
      });
    }
  }, [remoteStream, callState]);

  // Timer counter
  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Handlers for Question & Stage Sync
  const handleNextQuestion = () => {
    if (currentQuestionIdx < questionList.length - 1) {
      const nextIdx = currentQuestionIdx + 1;
      setCurrentQuestionIdx(nextIdx);
      syncQuestion(nextIdx);
    }
  };

  const handlePrevQuestion = () => {
    if (currentQuestionIdx > 0) {
      const prevIdx = currentQuestionIdx - 1;
      setCurrentQuestionIdx(prevIdx);
      syncQuestion(prevIdx);
    }
  };

  const handleStageChange = (newStage: InterviewStage) => {
    setCurrentStage(newStage);
    syncStage(newStage);
  };

  const handleCodeChange = (newCode: string) => {
    setCodeContent(newCode);
    syncCode(newCode);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatInputText.trim()) {
      sendChatMessage(chatInputText);
      setChatInputText('');
    }
  };

  const copyCandidateLink = () => {
    const url = `${window.location.origin}/interview/live/${roomCode}?role=candidate`;
    navigator.clipboard.writeText(url);
    toast.success('Candidate invitation link copied to clipboard!');
  };

  const openCandidateTab = () => {
    const url = `/interview/live/${roomCode}?role=candidate`;
    window.open(url, '_blank');
  };

  const currentQuestion = questionList[currentQuestionIdx];

  // Submit Final Evaluation
  const handleSubmitEvaluation = async () => {
    if (!session?.id) {
      toast.error('Cannot submit evaluation: interview session ID could not be resolved.');
      return;
    }

    const parsedStrengths: string[] = [];
    if (publicCandidateFeedback.trim()) {
      parsedStrengths.push(publicCandidateFeedback.trim());
    } else {
      parsedStrengths.push(
        `Demonstrated proficiency in ${session?.role || 'engineering'} concepts`,
        'Engaged constructively throughout technical evaluation'
      );
    }

    const parsedImprovements: string[] = [];
    if (interviewerNotes.trim()) {
      parsedImprovements.push(interviewerNotes.trim());
    } else {
      parsedImprovements.push(
        'Continue practicing deep architectural trade-off explanations',
        'Elaborate edge-case handling before concluding problem solving'
      );
    }

    const writtenFeedback =
      publicCandidateFeedback.trim() ||
      `Interviewer completed live evaluation for candidate ${session?.candidateName || 'Candidate'} on role ${session?.role || 'Full Stack Developer'}.`;

    try {
      await interviewApi.submitFeedback(session.id, {
        technicalKnowledge: technicalRating,
        problemSolving: problemSolvingRating,
        communication: communicationRating,
        overallRating: Math.round(((technicalRating + problemSolvingRating + communicationRating) / 3) * 10) / 10,
        recommendation: interviewerRecommendation,
        strengths: parsedStrengths,
        improvementAreas: parsedImprovements,
        writtenFeedback,
        confidentialNotes: interviewerNotes || '',
      });
      toast.success('Candidate evaluation successfully recorded in database!');
    } catch (err: any) {
      console.error('Backend feedback submission error:', err);
      toast.error(err.message || 'Failed to submit evaluation to database. Please check connection and try again.');
      return;
    }

    navigate(`/interview/feedback/${session.id}`);
  };

  if (!roomCode) {
    return (
      <div className="min-h-screen bg-[#F7F6F2] flex flex-col items-center justify-center p-4 font-sans text-[#1D1D1D]">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E5E5] p-6 sm:p-8 shadow-sm text-center space-y-4">
          <AlertCircle size={32} className="mx-auto text-[#B94A48]" />
          <h2 className="text-lg font-bold text-[#1D1D1D]">No Interview Room Specified</h2>
          <p className="text-xs text-[#6B6B6B]">
            Please join using a valid room link or select a scheduled interview from your dashboard.
          </p>
          <Button onClick={() => navigate(user ? '/interview/schedule' : '/')} className="w-full text-xs">
            {user ? 'Go to Scheduled Interviews' : 'Return Home'}
          </Button>
        </div>
      </div>
    );
  }

  if (guestExited) {
    return (
      <div className="min-h-screen bg-[#F7F6F2] flex flex-col items-center justify-center p-4 font-sans text-[#1D1D1D]">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E5E5] p-6 sm:p-8 shadow-sm text-center space-y-4">
          <CheckCircle2 size={36} className="mx-auto text-[#477A55]" />
          <h2 className="text-xl font-bold text-[#1D1D1D]">You Left the Interview Room</h2>
          <p className="text-xs text-[#6B6B6B] leading-relaxed">
            Thank you for participating in the live interview session for room{' '}
            <span className="font-mono font-semibold text-[#1D1D1D]">{roomCode}</span>. Your interviewer will review your session evaluation.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <Button variant="outline" onClick={() => navigate('/login')} className="flex-1 text-xs">
              Sign In to AptiCore
            </Button>
            <Button onClick={() => navigate('/')} className="flex-1 text-xs">
              Return Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ─── Guest Onboarding Check for Invited Users ────────────────────────────
  if (!user && !hasEnteredGuest) {
    return (
      <div className="min-h-screen bg-[#F7F6F2] flex flex-col items-center justify-center p-4 font-sans text-[#1D1D1D]">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E5E5] p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-2.5">
            <Logo size="md" showTagline={false} />
          </div>
          <div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-accent-50 text-accent-700 border border-accent-200">
              Live Human Interview Room
            </span>
            <h2 className="text-xl font-bold text-[#1D1D1D] mt-2">
              Join Interview Room
            </h2>
            <p className="text-xs text-[#6B6B6B] mt-1">
              Room Code: <span className="font-mono text-[#1D1D1D] font-semibold">{roomCode}</span>
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!guestName.trim()) {
                toast.error('Please enter your name to enter the room');
                return;
              }
              if (!guestTokenInput.trim()) {
                toast.error('A valid guest invitation token is required, or please sign in.');
                return;
              }
              setHasEnteredGuest(true);
              startLocalMedia();
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-[#1D1D1D] mb-1">
                Your Full Name
              </label>
              <input
                type="text"
                required
                placeholder="Enter candidate full name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#F7F6F2] border border-[#E5E5E5] rounded-xl text-xs text-[#1D1D1D] focus:outline-none focus:border-accent-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1D1D1D] mb-1">
                Invitation Guest Token
              </label>
              <input
                type="password"
                required
                placeholder="Paste the invitation token from your invite link"
                value={guestTokenInput}
                onChange={(e) => setGuestTokenInput(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#F7F6F2] border border-[#E5E5E5] rounded-xl text-xs text-[#1D1D1D] focus:outline-none focus:border-accent-600"
              />
              <p className="text-[11px] text-[#6B6B6B] mt-1">
                Or{' '}
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="text-accent-600 hover:underline font-semibold"
                >
                  sign in with your AptiCore account
                </button>
                .
              </p>
            </div>

            <div className="flex items-start gap-2 pt-1 text-xs text-[#6B6B6B]">
              <input
                type="checkbox"
                id="guest-consent"
                checked={guestConsent}
                onChange={(e) => setGuestConsent(e.target.checked)}
                className="mt-0.5 rounded text-accent-600 focus:ring-accent-500"
                required
              />
              <label htmlFor="guest-consent" className="text-[11px] leading-tight">
                I consent to share my camera and microphone for live peer-to-peer interview communication.
              </label>
            </div>

            <Button
              type="submit"
              className="w-full h-11 bg-accent-600 hover:bg-accent-700 text-white font-semibold text-xs shadow-xs"
            >
              Enter Interview Room
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full bg-[#F7F6F2] flex flex-col font-sans select-none overflow-hidden">
      {/* ─── Top Enterprise Header Bar ──────────────────────────────────── */}
      <header className="h-14 bg-white border-b border-[#E5E5E5] px-4 sm:px-6 flex items-center justify-between z-20 shrink-0">
        <div className="flex items-center gap-4">
          <Logo size="sm" showTagline={false} />
          <div className="h-4 w-px bg-[#E5E5E5] hidden sm:block" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xs sm:text-sm font-semibold text-[#1D1D1D] tracking-tight">
                {session?.title || `${roomCode.toUpperCase()} • Live Interview`}
              </h1>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  role === 'interviewer'
                    ? 'bg-[#F1F0EC] text-[#1D1D1D] border border-surface-200'
                    : 'bg-success-500/10 text-success-500 border border-success-500/30'
                }`}
              >
                {role === 'interviewer' ? 'Host / Interviewer' : 'Candidate'}
              </span>
            </div>
            <p className="text-[11px] text-[#6B6B6B] hidden sm:block">
              Room: <span className="font-mono text-[#1D1D1D] font-medium">{roomCode}</span> • Role:{' '}
              {session?.role || 'Frontend Developer'}
            </p>
          </div>
        </div>

        {/* Center: Stage & Timer indicator */}
        <div className="hidden md:flex items-center gap-2 bg-[#F1F0EC] border border-[#E5E5E5] rounded-full px-3 py-1">
          <span className="w-2 h-2 rounded-full bg-[#477A55] animate-pulse" />
          <span className="text-xs font-medium text-[#1D1D1D]">
            {INTERVIEW_STAGES.find((s) => s.id === currentStage)?.label || 'Live Session'}
          </span>
          <span className="text-[#D4D4D4]">|</span>
          <div className="flex items-center gap-1 text-xs text-[#6B6B6B] font-mono font-medium">
            <Clock size={12} className="text-[#929292]" />
            <span>{formatTimer(elapsedSeconds)}</span>
          </div>
        </div>

        {/* Right actions: Invite Links & Role Indicator */}
        <div className="flex items-center gap-2">
          {(isHost || role === 'interviewer') && (
            <>
              <button
                onClick={copyCandidateLink}
                className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E5E5E5] bg-white hover:bg-[#F7F6F2] text-[#1D1D1D] text-xs font-medium transition-colors"
                title="Copy candidate invitation link"
              >
                <Copy size={13} className="text-[#6B6B6B]" />
                <span>Copy Invite Link</span>
              </button>
              <button
                onClick={openCandidateTab}
                className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F1F0EC] hover:bg-accent-100 border border-surface-200 text-[#1D1D1D] text-xs font-medium transition-colors"
                title="Open Candidate tab to test WebRTC live audio/video peer connection"
              >
                <ExternalLink size={13} />
                <span>Test 2nd Tab as Candidate</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* ─── Connection / Authorization Error Banner ─────────────────────── */}
      {connectionError && (
        <div className="bg-[#FBF0F0] border-b border-[#B94A48]/25 px-4 py-2.5 flex items-center justify-between text-xs text-[#B94A48] z-10">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="text-[#B94A48] shrink-0" />
            <span className="font-medium">{connectionError}</span>
          </div>
          <button
            onClick={() => navigate('/interview/schedule')}
            className="font-semibold underline hover:text-rose-950 shrink-0"
          >
            Back to Schedule
          </button>
        </div>
      )}

      {/* ─── Host Admission Banner (When candidate is in waiting room) ─── */}
      <AnimatePresence>
        {role === 'interviewer' && waitingParticipants.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="bg-[#FBF5EC] border-b border-[#B98542]/25 px-4 py-2.5 flex items-center justify-between text-xs text-[#1D1D1D] z-10"
          >
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FBF5EC]0 animate-ping" />
              <span className="font-semibold">Candidate in Waiting Room:</span>
              <span>
                {waitingParticipants[0].name} ({waitingParticipants[0].email || 'Candidate'}) requested to join.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => admitCandidate(waitingParticipants[0].id)}
                className="px-3 py-1 rounded-md bg-[#1D1D1D] hover:bg-accent-700 text-white font-medium text-xs shadow-xs"
              >
                Admit to Interview
              </button>
              <button
                onClick={() => denyCandidate(waitingParticipants[0].id)}
                className="px-3 py-1 rounded-md bg-white hover:bg-[#F1F0EC] text-[#1D1D1D] border border-[#D4D4D4] font-medium text-xs"
              >
                Decline
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Candidate Waiting Room View ───────────────────────────────── */}
      {role === 'candidate' && callState === 'waiting_room' && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 bg-[#F7F6F2]">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E5E5] shadow-sm p-6 text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-[#F1F0EC] text-[#1D1D1D] border border-surface-200 mx-auto flex items-center justify-center">
              <Users size={28} />
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#F1F0EC] text-[#1D1D1D] border border-surface-200">
                Waiting for Host Admission
              </span>
              <h2 className="text-lg font-bold text-[#1D1D1D] pt-2">
                You are in the Waiting Room
              </h2>
              <p className="text-xs text-[#6B6B6B]">
                The interviewer ({session?.interviewerName || 'Lead Host'}) will admit you shortly. Please keep this tab open.
              </p>
            </div>

            {/* Self Camera Diagnostic Preview */}
            <div className="aspect-video bg-[#1D1D1D] rounded-xl overflow-hidden relative shadow-inner">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  (e.target as HTMLVideoElement).play().catch(() => {});
                }}
                className={`w-full h-full object-cover -scale-x-100 ${!isCameraOn ? 'hidden' : ''}`}
              />
              {!isCameraOn && (
                <div className="w-full h-full flex flex-col items-center justify-center text-[#929292]">
                  <VideoOff size={32} />
                  <p className="text-xs mt-2">Camera is Off</p>
                </div>
              )}
              <div className="absolute bottom-2 left-2 px-2 py-1 bg-black/60 backdrop-blur-xs rounded-md text-[11px] text-white font-medium">
                {userName} (You)
              </div>
            </div>

            {/* Hardware Controls */}
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={toggleMic}
                className={`p-3 rounded-full border transition-colors ${
                  isMicMuted
                    ? 'bg-[#FBF0F0] border-[#B94A48]/25 text-[#B94A48]'
                    : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] border-[#E5E5E5] text-[#1D1D1D]'
                }`}
                title={isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              >
                {isMicMuted ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <button
                onClick={toggleCamera}
                className={`p-3 rounded-full border transition-colors ${
                  !isCameraOn
                    ? 'bg-[#FBF0F0] border-[#B94A48]/25 text-[#B94A48]'
                    : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] border-[#E5E5E5] text-[#1D1D1D]'
                }`}
                title={isCameraOn ? 'Turn Off Camera' : 'Turn On Camera'}
              >
                {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
              </button>
            </div>

            <div className="pt-2 text-left bg-[#F7F6F2] p-3 rounded-xl border border-[#E5E5E5] text-[11px] text-[#6B6B6B] space-y-1">
              <p className="font-semibold text-[#1D1D1D] flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-500" />
                Candidate Checklist:
              </p>
              <ul className="list-disc pl-4 space-y-0.5 text-[#6B6B6B]">
                <li>Verify your microphone and lighting are clear.</li>
                <li>Keep a notepad or water bottle handy.</li>
                <li>Your interview will connect immediately when admitted.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ─── Main Video Call Workspace (When Admitted / Host) ───────────── */}
      {(role === 'interviewer' || callState !== 'waiting_room') && (
        <div className="flex-1 flex overflow-hidden relative">
          {/* Main Stage: Video Viewport & Controls */}
          <div className="flex-1 flex flex-col p-4 overflow-hidden relative">
            {/* Primary Remote Video Area */}
            <div className="flex-1 bg-[#1D1D1D] rounded-2xl relative overflow-hidden flex items-center justify-center shadow-md border border-[#E5E5E5]">
              {/* Remote Stream Video */}
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                onLoadedMetadata={(e) => {
                  (e.target as HTMLVideoElement).play().catch(() => {});
                }}
                className={`w-full h-full object-cover ${!remoteStream ? 'hidden' : ''}`}
              />

              {/* Fallback Display if Remote Participant is Waiting / Ringing / Connecting / Reconnecting */}
              {!remoteStream && (
                <div className="flex flex-col items-center justify-center text-center p-6 space-y-4 max-w-md z-10">
                  {/* State 1: Ringing / Participant Knocking */}
                  {(callState === 'ringing' || waitingParticipants.length > 0) ? (
                    <>
                      <div className="relative">
                        <div className="w-20 h-20 rounded-full bg-[#FBF5EC]0/20 border-2 border-amber-500 flex items-center justify-center text-amber-400 text-3xl font-bold shadow-lg animate-bounce">
                          🔔
                        </div>
                        <span className="absolute -inset-1 rounded-full border-2 border-amber-400 animate-ping opacity-60" />
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FBF5EC]0/20 border border-amber-500/30 text-[10px] text-amber-300 mb-2">
                          <span>Incoming Knock</span>
                        </div>
                        <h3 className="text-white text-base font-semibold">
                          {waitingParticipants[0]?.name || 'Participant'} is in the Waiting Room
                        </h3>
                        <p className="text-[#929292] text-xs mt-1 leading-relaxed">
                          Admit the candidate to establish the live peer-to-peer WebRTC connection.
                        </p>
                      </div>
                      {waitingParticipants.length > 0 && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            onClick={() => admitCandidate(waitingParticipants[0].id)}
                            className="px-4 py-2 bg-[#477A55] hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                          >
                            <CheckCircle2 size={14} />
                            Admit to Call
                          </button>
                          <button
                            onClick={() => denyCandidate(waitingParticipants[0].id)}
                            className="px-3.5 py-2 bg-[#2C2C2C] hover:bg-[#333333] border border-[#6B6B6B] text-[#D4D4D4] rounded-lg text-xs font-semibold shadow-xs transition-colors"
                          >
                            Deny
                          </button>
                        </div>
                      )}
                    </>
                  ) : callState === 'connecting' ? (
                    /* State 2: Connecting */
                    <>
                      <div className="relative">
                        <div className="w-20 h-20 rounded-full bg-[#2C2C2C] border-2 border-accent-400 flex items-center justify-center text-white shadow-lg">
                          <RefreshCw size={32} className="text-accent-400 animate-spin" />
                        </div>
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent-600/20 border border-accent-400/30 text-[10px] text-accent-300 mb-2">
                          <span>Connecting WebRTC Stream</span>
                        </div>
                        <h3 className="text-white text-base font-semibold">
                          Negotiating Real-Time P2P Media...
                        </h3>
                        <p className="text-[#929292] text-xs mt-1 leading-relaxed">
                          Exchanging ICE candidates and establishing low-latency encrypted camera and microphone feeds.
                        </p>
                      </div>
                    </>
                  ) : callState === 'reconnecting' ? (
                    /* State 3: Reconnecting */
                    <>
                      <div className="relative">
                        <div className="w-20 h-20 rounded-full bg-[#FBF5EC]0/20 border-2 border-amber-500 flex items-center justify-center text-amber-400 shadow-lg">
                          <RefreshCw size={32} className="text-amber-400 animate-spin" />
                        </div>
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FBF5EC]0/20 border border-amber-400/30 text-[10px] text-amber-300 mb-2">
                          <span>Network Reconnecting</span>
                        </div>
                        <h3 className="text-white text-base font-semibold">
                          Connection Interrupted
                        </h3>
                        <p className="text-[#929292] text-xs mt-1 leading-relaxed">
                          Media stream temporarily interrupted. Attempting automatic ICE restart.
                        </p>
                      </div>
                      <div className="pt-1">
                        <button
                          onClick={reconnectPeer}
                          className="px-4 py-2 bg-[#B98542] hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                        >
                          <RefreshCw size={13} />
                          Reconnect Now
                        </button>
                      </div>
                    </>
                  ) : callState === 'disconnected' ? (
                    /* State 4: Disconnected */
                    <>
                      <div className="relative">
                        <div className="w-20 h-20 rounded-full bg-[#2C2C2C] border-2 border-[#333333] flex items-center justify-center text-rose-400 shadow-lg">
                          <AlertCircle size={32} />
                        </div>
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#B94A48]/20 border border-rose-500/30 text-[10px] text-rose-300 mb-2">
                          <span>Participant Disconnected</span>
                        </div>
                        <h3 className="text-white text-base font-semibold">
                          Remote Participant Left the Call
                        </h3>
                        <p className="text-[#929292] text-xs mt-1 leading-relaxed">
                          The other participant has disconnected. Waiting for them to rejoin or click below to share the room link.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 pt-1 flex-wrap justify-center">
                        <button
                          onClick={copyCandidateLink}
                          className="px-3.5 py-2 bg-[#2C2C2C] hover:bg-[#333333] border border-[#6B6B6B] text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                        >
                          <Copy size={13} />
                          Copy Invite Link
                        </button>
                        <button
                          onClick={reconnectPeer}
                          className="px-3.5 py-2 bg-accent-600 hover:bg-accent-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                        >
                          <RefreshCw size={13} />
                          Check Connection
                        </button>
                      </div>
                    </>
                  ) : (
                    /* State 5: Waiting for 2nd participant */
                    <>
                      <div className="relative">
                        <div className="w-20 h-20 rounded-full bg-[#2C2C2C] border-2 border-[#333333] flex items-center justify-center text-white text-2xl font-bold shadow-lg">
                          {remoteParticipant?.name?.slice(0, 2).toUpperCase() || (role === 'interviewer' ? 'CD' : 'IN')}
                        </div>
                        <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-amber-400 border-2 border-[#1D1D1D] animate-pulse" />
                      </div>
                      <div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#2C2C2C] border border-[#333333] text-[10px] text-[#D4D4D4] mb-2">
                          <Shield size={12} className="text-accent-400" />
                          <span>Encrypted WebRTC P2P Room</span>
                        </div>
                        <h3 className="text-white text-base font-semibold">
                          {role === 'interviewer'
                            ? 'Waiting for Candidate to Join'
                            : 'Waiting for Interviewer to Connect...'}
                        </h3>
                        <p className="text-[#929292] text-xs mt-1.5 leading-relaxed">
                          {role === 'interviewer'
                            ? 'Share the candidate invitation link or open a second browser window to test the 2-way live camera feed.'
                            : 'Your camera is live in the preview. Waiting for the interviewer to join or admit you to the room.'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 pt-1 flex-wrap justify-center">
                        <button
                          onClick={copyCandidateLink}
                          className="px-3.5 py-2 bg-[#2C2C2C] hover:bg-[#333333] border border-[#6B6B6B] text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                          title="Copy invite link to clipboard"
                        >
                          <Copy size={13} />
                          Copy Invite Link
                        </button>
                        {role === 'interviewer' && !remoteParticipant && (
                          <button
                            onClick={openCandidateTab}
                            className="px-4 py-2 bg-accent-600 hover:bg-accent-700 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                          >
                            <ExternalLink size={13} />
                            Open Candidate Test Tab
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-[#6B6B6B]">
                        Room: <span className="font-mono text-[#929292]">{roomCode}</span> • No simulated peer. Real video streams when connected.
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Remote Participant Badges */}
              <div className="absolute top-4 left-4 flex items-center gap-2">
                <div className="px-3 py-1 rounded-md bg-black/60 backdrop-blur-xs text-white text-xs font-medium flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>
                    {remoteParticipant?.name ||
                      (role === 'interviewer'
                        ? session?.candidateName || 'Candidate'
                        : session?.interviewerName || 'Lead Interviewer')}
                  </span>
                  <span className="text-[10px] text-[#D4D4D4]">
                    ({role === 'interviewer' ? 'Candidate' : 'Interviewer'})
                  </span>
                </div>
                {remoteParticipant?.isMuted && (
                  <div className="p-1.5 rounded-md bg-[#B94A48]/90 text-white" title="Microphone muted">
                    <MicOff size={14} />
                  </div>
                )}
              </div>

              {/* Network Connection Quality Badge */}
              <div className="absolute top-4 right-4 px-2 py-1 rounded-md bg-black/50 backdrop-blur-xs text-[11px] text-[#D4D4D4] flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connectionQuality === 'good'
                      ? 'bg-emerald-400'
                      : connectionQuality === 'fair'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                  }`}
                />
                <span className="capitalize">{connectionQuality} Connection</span>
              </div>

              {/* ─── Self Video Picture-in-Picture (PiP) ────────────────── */}
              <div className="absolute bottom-4 right-4 w-44 sm:w-56 aspect-video bg-[#2C2C2C] rounded-xl overflow-hidden shadow-2xl border-2 border-white/20 z-10">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(e) => {
                    (e.target as HTMLVideoElement).play().catch(() => {});
                  }}
                  className={`w-full h-full object-cover -scale-x-100 ${!isCameraOn ? 'hidden' : ''}`}
                />
                {!isCameraOn && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[#929292] bg-[#2C2C2C]">
                    <VideoOff size={20} />
                    <span className="text-[10px] mt-1">Camera Off</span>
                  </div>
                )}
                <div className="absolute bottom-1.5 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white font-medium flex items-center gap-1">
                  <span>{userName} (You)</span>
                  {isMicMuted && <MicOff size={10} className="text-rose-400" />}
                </div>
              </div>
            </div>

            {/* ─── Bottom Call Controls Dock (Google Meet / Enterprise style) ─── */}
            <div className="h-16 flex items-center justify-between px-4 mt-3 bg-white rounded-2xl border border-[#E5E5E5] shadow-sm shrink-0">
              {/* Left: Current Meeting Status */}
              <div className="flex items-center gap-3">
                <div className="text-xs font-semibold text-[#1D1D1D] hidden sm:block">
                  {session?.role || 'Technical Interview'}
                </div>
                <span className="text-[#D4D4D4] hidden sm:block">|</span>
                <span className="text-xs text-[#6B6B6B] font-mono">
                  {formatTimer(elapsedSeconds)}
                </span>
              </div>

              {/* Center: Main Media Action Buttons */}
              <div className="flex items-center gap-2 sm:gap-3">
                {/* Microphone Toggle */}
                <button
                  onClick={toggleMic}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                    isMicMuted
                      ? 'bg-[#B94A48] hover:bg-rose-700 text-white shadow-xs'
                      : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D]'
                  }`}
                  title={isMicMuted ? 'Unmute (Ctrl+D)' : 'Mute (Ctrl+D)'}
                >
                  {isMicMuted ? <MicOff size={18} /> : <Mic size={18} />}
                </button>

                {/* Camera Toggle */}
                <button
                  onClick={toggleCamera}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                    !isCameraOn
                      ? 'bg-[#B94A48] hover:bg-rose-700 text-white shadow-xs'
                      : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D]'
                  }`}
                  title={isCameraOn ? 'Turn off camera (Ctrl+E)' : 'Turn on camera (Ctrl+E)'}
                >
                  {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
                </button>

                {/* Screen Share */}
                <button
                  onClick={toggleScreenShare}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                    isScreenSharing
                      ? 'bg-[#1D1D1D] text-white shadow-xs'
                      : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D]'
                  }`}
                  title={isScreenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
                >
                  <ScreenShare size={18} />
                </button>

                {/* Device Settings Modal */}
                <button
                  onClick={() => setShowDeviceSettings(true)}
                  className="w-10 h-10 rounded-full bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D] flex items-center justify-center transition-all"
                  title="Audio & Video Settings"
                >
                  <Settings size={18} />
                </button>

                {/* Leave / End Call Button */}
                <button
                  onClick={() => setShowEndCallModal(true)}
                  className="px-4 h-10 rounded-full bg-[#B94A48] hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-2 shadow-xs transition-colors"
                >
                  <PhoneOff size={16} />
                  <span>{role === 'interviewer' ? 'End Interview' : 'Leave Call'}</span>
                </button>
              </div>

              {/* Right: Toggle Sidebar Panels */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setActiveTab('questions');
                    setIsSidebarOpen(true);
                  }}
                  className={`p-2.5 rounded-xl text-xs font-medium transition-colors ${
                    isSidebarOpen && activeTab === 'questions'
                      ? 'bg-[#1D1D1D] text-white border border-[#1D1D1D]'
                      : 'text-[#6B6B6B] hover:bg-[#F1F0EC]'
                  }`}
                  title="Interview Questions"
                >
                  <FileText size={17} />
                </button>

                <button
                  onClick={() => {
                    setActiveTab('coding');
                    setIsSidebarOpen(true);
                  }}
                  className={`p-2.5 rounded-xl text-xs font-medium transition-colors ${
                    isSidebarOpen && activeTab === 'coding'
                      ? 'bg-[#1D1D1D] text-white border border-[#1D1D1D]'
                      : 'text-[#6B6B6B] hover:bg-[#F1F0EC]'
                  }`}
                  title="Shared Coding Workspace"
                >
                  <Code2 size={17} />
                </button>

                <button
                  onClick={() => {
                    setActiveTab('chat');
                    setIsSidebarOpen(true);
                  }}
                  className={`p-2.5 rounded-xl text-xs font-medium transition-colors relative ${
                    isSidebarOpen && activeTab === 'chat'
                      ? 'bg-[#1D1D1D] text-white border border-[#1D1D1D]'
                      : 'text-[#6B6B6B] hover:bg-[#F1F0EC]'
                  }`}
                  title="In-Call Chat"
                >
                  <MessageSquare size={17} />
                  {chatMessages.length > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#1D1D1D]" />
                  )}
                </button>

                <button
                  onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                  className="p-2.5 rounded-xl text-[#6B6B6B] hover:bg-[#F1F0EC] text-xs"
                >
                  {isSidebarOpen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                </button>
              </div>
            </div>
          </div>

          {/* ─── Collapsible Enterprise Side Panel ───────────────────────── */}
          <AnimatePresence>
            {isSidebarOpen && (
              <motion.aside
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 380, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                className="w-96 bg-white border-l border-[#E5E5E5] flex flex-col shrink-0 z-10"
              >
                {/* Panel Header Tabs */}
                <div className="h-12 border-b border-[#E5E5E5] px-3 flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setActiveTab('questions')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === 'questions'
                          ? 'bg-[#F1F0EC] text-[#1D1D1D]'
                          : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                      }`}
                    >
                      Questions
                    </button>
                    <button
                      onClick={() => setActiveTab('coding')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === 'coding'
                          ? 'bg-[#F1F0EC] text-[#1D1D1D]'
                          : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                      }`}
                    >
                      Live Code
                    </button>
                    <button
                      onClick={() => setActiveTab('chat')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === 'chat'
                          ? 'bg-[#F1F0EC] text-[#1D1D1D]'
                          : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                      }`}
                    >
                      Chat ({chatMessages.length})
                    </button>
                  </div>
                  <button
                    onClick={() => setIsSidebarOpen(false)}
                    className="p-1 rounded text-[#929292] hover:text-[#6B6B6B]"
                  >
                    <Minimize2 size={15} />
                  </button>
                </div>

                {/* ─── TAB 1: Questions & Interviewer Rubric ─────────────── */}
                {activeTab === 'questions' && (
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {/* Stage Selector for Interviewer */}
                    {role === 'interviewer' && (
                      <div className="bg-[#F7F6F2] p-2.5 rounded-xl border border-[#E5E5E5] space-y-1.5">
                        <label className="text-[11px] font-semibold text-[#6B6B6B] block">
                          Current Interview Stage:
                        </label>
                        <select
                          value={currentStage}
                          onChange={(e) => handleStageChange(e.target.value as InterviewStage)}
                          className="w-full text-xs font-medium bg-white border border-[#D4D4D4] rounded-lg p-2 text-[#1D1D1D] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
                        >
                          {INTERVIEW_STAGES.map((stg) => (
                            <option key={stg.id} value={stg.id}>
                              {stg.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Active Question Card */}
                    <div className="bg-white rounded-xl border border-[#E5E5E5] p-4 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F1F0EC] text-[#1D1D1D] border border-surface-200 uppercase tracking-wider">
                          Question {currentQuestionIdx + 1} of {questionList.length}
                        </span>
                        <span className="text-[11px] font-medium text-[#6B6B6B]">
                          {currentQuestion?.topic || 'Core Engineering'}
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold text-[#1D1D1D] leading-snug">
                        {currentQuestion?.text || 'Explain the key principles of scalable web applications.'}
                      </h3>

                      {currentQuestion?.expectedPoints && (
                        <div className="bg-[#F7F6F2] p-3 rounded-lg border border-[#E5E5E5] text-[11px] space-y-1.5">
                          <p className="font-semibold text-[#1D1D1D]">Expected Evaluation Anchors:</p>
                          <ul className="list-disc pl-4 space-y-1 text-[#6B6B6B]">
                            {currentQuestion.expectedPoints.slice(0, 3).map((pt, idx) => (
                              <li key={idx}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Question Navigation Controls (Host Controls Sync) */}
                      {role === 'interviewer' ? (
                        <div className="flex items-center justify-between pt-2 border-t border-[#E5E5E5]">
                          <button
                            onClick={handlePrevQuestion}
                            disabled={currentQuestionIdx === 0}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E5E5E5] text-xs font-medium text-[#1D1D1D] hover:bg-[#F7F6F2] disabled:opacity-40 flex items-center gap-1"
                          >
                            <ChevronLeft size={14} /> Previous
                          </button>
                          <span className="text-xs text-[#6B6B6B] font-medium">
                            {currentQuestionIdx + 1} / {questionList.length}
                          </span>
                          <button
                            onClick={handleNextQuestion}
                            disabled={currentQuestionIdx >= questionList.length - 1}
                            className="px-3 py-1.5 rounded-lg bg-[#1D1D1D] hover:bg-accent-700 text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
                          >
                            Next Question <ChevronRight size={14} />
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#929292] text-center pt-1 italic">
                          Questions are synchronized in real time by your interviewer.
                        </p>
                      )}
                    </div>

                    {/* Interviewer Private Scoring & Notes (Confidential) */}
                    {role === 'interviewer' ? (
                      <div className="bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-[#1D1D1D] flex items-center gap-1.5">
                            <Shield size={14} className="text-[#929292]" />
                            Private Interviewer Notes (Internal)
                          </h4>
                          <span className="text-[10px] text-[#929292]">Not shared with candidate</span>
                        </div>

                        {/* Quick 1-5 Star Question Rating */}
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#6B6B6B] font-medium">Answer Rating:</span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                onClick={() => setTechnicalRating(star)}
                                className={`p-1 rounded ${
                                  star <= technicalRating ? 'text-[#B98542]' : 'text-[#D4D4D4]'
                                }`}
                              >
                                <Star size={16} fill={star <= technicalRating ? 'currentColor' : 'none'} />
                              </button>
                            ))}
                          </div>
                        </div>

                        <textarea
                          value={interviewerNotes}
                          onChange={(e) => setInterviewerNotes(e.target.value)}
                          placeholder="Record live candidate observations, technical accuracy, code hygiene, and trade-off insights..."
                          rows={4}
                          className="w-full text-xs p-2.5 rounded-lg bg-white border border-[#D4D4D4] text-[#1D1D1D] placeholder:text-[#929292] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
                        />
                      </div>
                    ) : (
                      /* Candidate Scratchpad */
                      <div className="bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] p-4 space-y-2">
                        <h4 className="text-xs font-bold text-[#1D1D1D]">
                          Candidate Personal Notes (Private)
                        </h4>
                        <textarea
                          value={candidateNotes}
                          onChange={(e) => setCandidateNotes(e.target.value)}
                          placeholder="Jot down quick thoughts, algorithm pseudo-code, or questions you want to ask the interviewer..."
                          rows={6}
                          className="w-full text-xs p-2.5 rounded-lg bg-white border border-[#D4D4D4] text-[#1D1D1D] placeholder:text-[#929292] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* ─── TAB 2: Live Shared Coding Workspace ────────────────── */}
                {activeTab === 'coding' && (
                  <div className="flex-1 flex flex-col p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1D1D1D]">Live Code Editor</span>
                      <span className="text-[11px] text-[#477A55] font-medium flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#477A55]" /> Synchronized
                      </span>
                    </div>
                    <textarea
                      value={codeContent}
                      onChange={(e) => handleCodeChange(e.target.value)}
                      rows={18}
                      className="flex-1 font-mono text-xs p-3 rounded-xl bg-[#1D1D1D] text-[#A5AD91] border border-[#333333] focus:outline-hidden resize-none leading-relaxed"
                    />
                    <p className="text-[10px] text-[#929292]">
                      Code is shared and updated in real time between interviewer and candidate.
                    </p>
                  </div>
                )}

                {/* ─── TAB 3: In-Call Chat ────────────────────────────────── */}
                {activeTab === 'chat' && (
                  <div className="flex-1 flex flex-col overflow-hidden">
                    {/* Chat Messages */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3">
                      {chatMessages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center text-[#929292] p-4">
                          <MessageSquare size={24} className="mb-1" />
                          <p className="text-xs">No chat messages yet.</p>
                          <p className="text-[11px] text-[#929292]">
                            Send notes, code links, or clarifications here.
                          </p>
                        </div>
                      ) : (
                        chatMessages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${
                              msg.senderName === userName ? 'items-end' : 'items-start'
                            }`}
                          >
                            <span className="text-[10px] text-[#929292] mb-0.5">
                              {msg.senderName} ({msg.senderRole}) • {msg.timestamp}
                            </span>
                            <div
                              className={`px-3 py-2 rounded-xl text-xs max-w-[85%] ${
                                msg.senderName === userName
                                  ? 'bg-[#1D1D1D] text-white rounded-br-none'
                                  : 'bg-[#F1F0EC] text-[#1D1D1D] rounded-bl-none'
                              }`}
                            >
                              {msg.text}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Chat Form */}
                    <form onSubmit={handleSendChat} className="p-3 border-t border-[#E5E5E5] flex gap-2">
                      <input
                        type="text"
                        value={chatInputText}
                        onChange={(e) => setChatInputText(e.target.value)}
                        placeholder="Type a message to participants..."
                        className="flex-1 text-xs px-3 py-2 rounded-lg border border-[#D4D4D4] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 bg-[#1D1D1D] hover:bg-accent-700 text-white rounded-lg text-xs font-semibold"
                      >
                        <Send size={14} />
                      </button>
                    </form>
                  </div>
                )}
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* ─── Device Settings Modal ─────────────────────────────────────── */}
      <Modal
        isOpen={showDeviceSettings}
        onClose={() => setShowDeviceSettings(false)}
        title="Audio & Video Settings"
        size="md"
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1.5">
              Camera Input:
            </label>
            <select
              value={selectedVideoDeviceId}
              onChange={(e) => switchCamera(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg border border-[#D4D4D4] bg-white text-[#1D1D1D]"
            >
              {videoInputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1.5">
              Microphone Input:
            </label>
            <select
              value={selectedAudioDeviceId}
              onChange={(e) => switchMicrophone(e.target.value)}
              className="w-full text-xs p-2.5 rounded-lg border border-[#D4D4D4] bg-white text-[#1D1D1D]"
            >
              {audioInputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1.5">
              Speaker / Output Volume:
            </label>
            <div className="flex items-center gap-3 p-2 bg-[#F7F6F2] rounded-lg border border-[#E5E5E5]">
              <Volume2 size={16} className="text-[#6B6B6B] shrink-0" />
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={speakerVolume}
                onChange={(e) => {
                  const vol = parseFloat(e.target.value);
                  setSpeakerVolume(vol);
                  if (remoteVideoRef.current) remoteVideoRef.current.volume = vol;
                }}
                className="flex-1 accent-[#1D1D1D] cursor-pointer"
              />
              <span className="text-xs font-mono font-semibold text-[#1D1D1D] w-9 text-right">
                {Math.round(speakerVolume * 100)}%
              </span>
              <button
                type="button"
                onClick={testSpeakerChime}
                className="px-2.5 py-1 rounded-md bg-white border border-[#D4D4D4] hover:bg-[#F1F0EC] text-[11px] font-semibold text-[#1D1D1D] transition-colors shadow-2xs"
              >
                Test Sound
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button variant="primary" size="sm" onClick={() => setShowDeviceSettings(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* ─── End Call Confirmation Modal ───────────────────────────────── */}
      <Modal
        isOpen={showEndCallModal}
        onClose={() => setShowEndCallModal(false)}
        title={role === 'interviewer' ? 'Conclude Interview?' : 'Leave Interview Room?'}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#6B6B6B] leading-relaxed">
            {role === 'interviewer'
              ? 'Conclude this interview session for all participants and proceed to the post-interview evaluation rubric?'
              : 'Are you sure you want to exit this live interview room? You can rejoin if the meeting is still active.'}
          </p>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setShowEndCallModal(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setShowEndCallModal(false);
                if (role === 'interviewer') {
                  endCallForEveryone();
                  setShowEvaluationModal(true);
                } else {
                  leaveCall();
                  if (!user) {
                    setGuestExited(true);
                    toast.success('You have left the live interview room.');
                  } else if (session?.id) {
                    navigate(`/interview/feedback/${session.id}`);
                  } else {
                    navigate('/interview/schedule');
                  }
                }
              }}
            >
              {role === 'interviewer' ? 'Conclude & Evaluate' : 'Leave Call'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ─── Post-Interview Evaluation & Feedback Modal (Interviewer) ──── */}
      <Modal
        isOpen={showEvaluationModal}
        onClose={() => setShowEvaluationModal(false)}
        title="Candidate Assessment & Evaluation"
        size="lg"
      >
        <div className="space-y-5">
          <div className="bg-[#F1F0EC] p-3 rounded-xl border border-surface-200 flex items-center justify-between text-xs">
            <div>
              <p className="font-semibold text-[#1D1D1D]">
                Candidate: {session?.candidateName || 'Candidate'}
              </p>
              <p className="text-surface-600">Role: {session?.role || 'Frontend Developer'}</p>
            </div>
            <span className="text-[11px] text-[#929292] font-mono">
              Session Duration: {formatTimer(elapsedSeconds)}
            </span>
          </div>

          {/* Scoring Rubric */}
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="bg-[#F7F6F2] p-3 rounded-xl border border-[#E5E5E5]">
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Technical Knowledge
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    onClick={() => setTechnicalRating(s)}
                    className={`p-1 ${s <= technicalRating ? 'text-[#B98542]' : 'text-[#D4D4D4]'}`}
                  >
                    <Star size={18} fill={s <= technicalRating ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#F7F6F2] p-3 rounded-xl border border-[#E5E5E5]">
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Problem Solving
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    onClick={() => setProblemSolvingRating(s)}
                    className={`p-1 ${s <= problemSolvingRating ? 'text-[#B98542]' : 'text-[#D4D4D4]'}`}
                  >
                    <Star size={18} fill={s <= problemSolvingRating ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#F7F6F2] p-3 rounded-xl border border-[#E5E5E5]">
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Communication
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    onClick={() => setCommunicationRating(s)}
                    className={`p-1 ${s <= communicationRating ? 'text-[#B98542]' : 'text-[#D4D4D4]'}`}
                  >
                    <Star size={18} fill={s <= communicationRating ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hiring Recommendation */}
          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1.5">
              Final Hiring Recommendation:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'strong-hire', label: 'Strong Hire', color: 'bg-[#EEF5F0] text-[#477A55] border-[#477A55]/35' },
                { id: 'hire', label: 'Hire', color: 'bg-[#F1F0EC] text-[#1D1D1D] border-[#E5E5E5]' },
                { id: 'weak-hire', label: 'Weak Hire', color: 'bg-[#FBF5EC] text-[#B98542] border-[#B98542]/35' },
                { id: 'no-hire', label: 'No Hire', color: 'bg-[#FBF0F0] text-[#B94A48] border-[#B94A48]/35' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setInterviewerRecommendation(opt.id as any)}
                  className={`p-2 rounded-xl text-xs font-semibold border text-center transition-all ${
                    interviewerRecommendation === opt.id
                      ? `${opt.color} ring-2 ring-[#1D1D1D]`
                      : 'bg-white text-[#6B6B6B] border-[#E5E5E5] hover:bg-[#F7F6F2]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Public Feedback (Shared with candidate) */}
          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
              Feedback to Share with Candidate:
            </label>
            <textarea
              value={publicCandidateFeedback}
              onChange={(e) => setPublicCandidateFeedback(e.target.value)}
              placeholder="Constructive feedback, technical strengths, and growth areas shared directly with candidate..."
              rows={3}
              className="w-full text-xs p-2.5 rounded-lg border border-[#D4D4D4] text-[#1D1D1D] placeholder:text-[#929292] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
            />
          </div>

          {/* Confidential Notes (Internal Only) */}
          <div>
            <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
              Confidential Internal Notes (Hiring Team Only):
            </label>
            <textarea
              value={interviewerNotes}
              onChange={(e) => setInterviewerNotes(e.target.value)}
              placeholder="Internal considerations, leveling recommendation, team match preferences..."
              rows={3}
              className="w-full text-xs p-2.5 rounded-lg border border-[#D4D4D4] text-[#1D1D1D] placeholder:text-[#929292] focus:outline-hidden focus:ring-1 focus:ring-[#1D1D1D]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E5E5]">
            <Button variant="secondary" size="sm" onClick={() => setShowEvaluationModal(false)}>
              Save Draft
            </Button>
            <Button variant="primary" size="sm" onClick={handleSubmitEvaluation}>
              Submit Evaluation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
