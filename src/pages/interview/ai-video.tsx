import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Video, VideoOff, Mic, MicOff, Settings, Volume2, VolumeX,
  PhoneOff, Sparkles, HelpCircle, Shield, CheckCircle2, AlertCircle,
  FileText, Lightbulb, MessageSquare, Clock, ArrowRight, Play, Pause,
  Maximize2, Minimize2, Send, Award, RefreshCw, UserCheck, User,
  Subtitles, AlertTriangle, Key, ExternalLink, Copy, Check, Loader2
} from 'lucide-react';
import DailyIframe, { type DailyCall } from '@daily-co/daily-js';
import { Room, RoomEvent, Track } from 'livekit-client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { ProgressBar } from '@/components/ui/progress-bar';
import { AIInterviewerAvatar } from '@/components/interview/ai-interviewer-avatar';
import { InterviewerSelector } from '@/components/interview/interviewer-selector';
import { getPersonaById, type InterviewerPersona } from '@/lib/personas';
import { useAuth } from '@/contexts/auth-context';
import { useLanguage } from '@/contexts/language-context';
import { useMediaDevices } from '@/hooks/useMediaDevices';
import {
  avatarApi,
  type ActiveAvatarProviderName,
  type AvatarStatusResponse,
  type AvatarSessionResponse,
  type ConversationalChatResponse
} from '@/services/avatar.api';
import {
  speakQuestion,
  stopSpeaking,
  createSpeechRecognizer,
  isSpeechRecognitionSupported
} from '@/lib/speech';
import { questionsApi } from '@/services/questions.api';
import { interviewApi } from '@/services/interview.api';
import type { InterviewQuestion, Difficulty } from '@/types';
import toast from 'react-hot-toast';

type TurnState = 'listening' | 'thinking' | 'speaking' | 'idle';

export default function AIVideoInterviewPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { language: appLanguage } = useLanguage();

  // ─── Step 1: Consent & Setup State ─────────────────────────────────────────
  const [hasConsented, setHasConsented] = useState<boolean>(false);
  const [targetRole, setTargetRole] = useState<string>('Frontend Developer');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'ta' | 'hi'>('en');
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(() => {
    try {
      return sessionStorage.getItem('apticore_interviewer_persona') || 'sarah';
    } catch {
      return 'sarah';
    }
  });
  const selectedPersona: InterviewerPersona = getPersonaById(selectedPersonaId);

  // ─── Step 2: Provider Status & Diagnostic State ────────────────────────────
  const [providerStatus, setProviderStatus] = useState<AvatarStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(true);
  const [selectedProvider, setSelectedProvider] = useState<ActiveAvatarProviderName>('tavus');
  const [avatarSession, setAvatarSession] = useState<AvatarSessionResponse | null>(null);
  const [connectionState, setConnectionState] = useState<'idle' | 'connecting' | 'connected' | 'failed'>('idle');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [tavusTransportMode, setTavusTransportMode] = useState<'daily_webrtc' | 'daily_iframe'>('daily_webrtc');
  const [interviewSessionId, setInterviewSessionId] = useState<string | null>(null);
  const [isConcluding, setIsConcluding] = useState<boolean>(false);
  const [diagnosticMode, setDiagnosticMode] = useState<boolean>(false);
  const [showConfigDrawer, setShowConfigDrawer] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  // ─── Step 3: Conversational Interview State ────────────────────────────────
  const [turnState, setTurnState] = useState<TurnState>('idle');
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [typedAnswer, setTypedAnswer] = useState<string>('');
  const [activeSubtitle, setActiveSubtitle] = useState<string>('');
  const [showSubtitles, setShowSubtitles] = useState<boolean>(true);
  const [activeFollowUp, setActiveFollowUp] = useState<string | null>(null);
  const [lastTurnFeedback, setLastTurnFeedback] = useState<ConversationalChatResponse['evaluation'] | null>(null);
  const [turnScore, setTurnScore] = useState<number | null>(null);
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState<boolean>(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState<boolean>(false);
  const [conversationHistory, setConversationHistory] = useState<
    Array<{ role: 'interviewer' | 'candidate'; text: string }>
  >([]);

  // ─── UI & Layout State ─────────────────────────────────────────────────────
  const [activeSideTab, setActiveSideTab] = useState<'feedback' | 'transcript' | 'questions' | 'context'>('feedback');
  const [isSidePanelOpen, setIsSidePanelOpen] = useState<boolean>(true);
  const [showEndModal, setShowEndModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // ─── Media & Video Stream Elements ─────────────────────────────────────────
  const avatarVideoRef = useRef<HTMLVideoElement | null>(null);
  const avatarAudioRef = useRef<HTMLAudioElement | null>(null);
  const candidateVideoRef = useRef<HTMLVideoElement | null>(null);
  const tavusIframeRef = useRef<HTMLIFrameElement | null>(null);
  const recognizerRef = useRef<any>(null);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dailyCallRef = useRef<DailyCall | null>(null);
  const livekitRoomRef = useRef<Room | null>(null);
  const livekitKeepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeAvatarSessionIdRef = useRef<string | null>(null);

  // Media devices hook for real webcam & mic
  const {
    stream: candidateStream,
    isCameraActive,
    isMicMuted,
    audioLevel,
    errorMessage: mediaError,
    errorType: mediaErrorType,
    cameraPermission,
    micPermission,
    startMedia,
    stopMedia,
    toggleCamera,
    toggleMic,
  } = useMediaDevices();

  // Load avatar status on mount
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const status = await avatarApi.getStatus();
        if (isMounted) {
          setProviderStatus(status);
          if (status.provider === 'tavus' || status.provider === 'liveavatar' || status.provider === 'heygen') {
            setSelectedProvider(status.provider);
          } else if (status.configuredProviders?.includes('tavus')) {
            setSelectedProvider('tavus');
          } else if (status.configuredProviders?.includes('liveavatar')) {
            setSelectedProvider('liveavatar');
          } else if (status.configuredProviders?.includes('heygen')) {
            setSelectedProvider('heygen');
          } else {
            setSelectedProvider('tavus');
          }
          if (!status.isConfigured) {
            setDiagnosticMode(true);
          }
        }
      } catch (err) {
        console.warn('Avatar provider status notice:', err);
        if (isMounted) {
          setDiagnosticMode(true);
        }
      } finally {
        if (isMounted) setIsLoadingStatus(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  // Sync candidate webcam stream to candidate video element
  useEffect(() => {
    if (candidateVideoRef.current && candidateStream) {
      candidateVideoRef.current.srcObject = candidateStream;
      candidateVideoRef.current.play().catch((e) => console.warn('Candidate preview autoplay notice:', e));
    }
  }, [candidateStream, hasConsented, isCameraActive]);

  // Call timer interval (pauses cleanly when interview is paused)
  useEffect(() => {
    if (hasConsented && !isPaused) {
      callTimerRef.current = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (callTimerRef.current) {
        clearInterval(callTimerRef.current);
        callTimerRef.current = null;
      }
    };
  }, [hasConsented, isPaused]);

  const cleanupRealTimeClients = useCallback(async () => {
    if (livekitKeepAliveRef.current) {
      clearInterval(livekitKeepAliveRef.current);
      livekitKeepAliveRef.current = null;
    }
    if (dailyCallRef.current) {
      const call = dailyCallRef.current;
      dailyCallRef.current = null;
      try {
        await call.leave();
      } catch {}
      try {
        await call.destroy();
      } catch {}
    }
    if (livekitRoomRef.current) {
      const room = livekitRoomRef.current;
      livekitRoomRef.current = null;
      try {
        await room.disconnect();
      } catch {}
    }
    if (peerConnectionRef.current) {
      try {
        peerConnectionRef.current.close();
      } catch {}
      peerConnectionRef.current = null;
    }
    if (avatarVideoRef.current) {
      avatarVideoRef.current.srcObject = null;
    }
    if (avatarAudioRef.current) {
      avatarAudioRef.current.srcObject = null;
    }
  }, []);

  // Clean up all streams & backend session on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      stopMedia();
      recognizerRef.current?.stop();
      void cleanupRealTimeClients();
      if (activeAvatarSessionIdRef.current) {
        avatarApi.stopSession(activeAvatarSessionIdRef.current).catch(() => {});
        activeAvatarSessionIdRef.current = null;
      }
    };
  }, [cleanupRealTimeClients, stopMedia]);

  // ─── Initialize Speech Recognition ─────────────────────────────────────────
  const startSpeechRecognition = useCallback(() => {
    if (!isSpeechRecognitionSupported()) return;
    try {
      if (recognizerRef.current) {
        recognizerRef.current.stop();
      }

      const recognizer = createSpeechRecognizer(
        (chunk: string) => {
          setLiveTranscript(chunk);
          // If avatar is currently speaking and user speaks, trigger interrupt
          if (turnState === 'speaking' && chunk.trim().length > 3) {
            handleInterrupt();
          }
        },
        (err: string) => {
          console.warn('Speech recognition warning:', err);
        },
        selectedLanguage
      );

      recognizerRef.current = recognizer;
      recognizer.start();
    } catch (err) {
      console.warn('Speech recognizer init error:', err);
    }
  }, [selectedLanguage, turnState]);

  const stopSpeechRecognition = useCallback(() => {
    if (recognizerRef.current) {
      recognizerRef.current.stop();
      recognizerRef.current = null;
    }
  }, []);

  // ─── Avatar Video Stream Connection (Tavus Daily WebRTC, LiveAvatar LiveKit, or HeyGen SDP) ───
  const connectAvatarStream = useCallback(async (session: AvatarSessionResponse) => {
    if (!session.sessionId) return;
    await cleanupRealTimeClients();
    activeAvatarSessionIdRef.current = session.sessionId;
    setConnectionState('connecting');
    setConnectionError(null);

    try {
      if (session.provider === 'tavus') {
        if (!session.url) {
          throw new Error('Tavus session did not provide a conversation room URL.');
        }

        // Prefer programmatic Daily WebRTC call object for bidirectional audio + Tavus CVI events
        try {
          const call = DailyIframe.createCallObject({
            url: session.url,
            videoSource: true,
            audioSource: true,
          });
          dailyCallRef.current = call;

          call.on('track-started', (ev: any) => {
            if (!ev || ev.participant?.local || !ev.track) return;
            if (ev.track.kind === 'video' && avatarVideoRef.current) {
              avatarVideoRef.current.srcObject = new MediaStream([ev.track]);
              avatarVideoRef.current.play().catch((err) => {
                console.warn('Tavus remote video playback notice:', err);
              });
              setTavusTransportMode('daily_webrtc');
              setConnectionState('connected');
              setConnectionError(null);
            } else if (ev.track.kind === 'audio' && avatarAudioRef.current) {
              avatarAudioRef.current.srcObject = new MediaStream([ev.track]);
              avatarAudioRef.current.muted = isVoiceMuted;
              avatarAudioRef.current.play().catch((err) => {
                console.warn('Tavus remote audio playback notice:', err);
              });
            }
          });

          call.on('app-message', (ev: any) => {
            const data = ev?.data;
            if (!data || typeof data !== 'object') return;
            const eventType = String(data.event_type || data.type || '');

            if (
              eventType === 'conversation.started_speaking' ||
              eventType === 'conversation.replica.started_speaking'
            ) {
              setTurnState('speaking');
            } else if (
              eventType === 'conversation.stopped_speaking' ||
              eventType === 'conversation.replica.stopped_speaking'
            ) {
              setTurnState('listening');
            } else if (eventType === 'conversation.utterance') {
              const role = data?.properties?.role === 'user' ? 'candidate' : 'interviewer';
              const text = String(
                data?.properties?.speech || data?.properties?.text || ''
              ).trim();
              if (text) {
                if (role === 'interviewer') {
                  setActiveSubtitle(text);
                }
                setConversationHistory((prev) => {
                  const last = prev[prev.length - 1];
                  if (last && last.role === role && last.text === text) return prev;
                  return [...prev, { role, text }];
                });
              }
            }
          });

          call.on('left-meeting', () => {
            if (dailyCallRef.current === call) {
              setConnectionState('failed');
              setConnectionError('Tavus video session ended. Click Retry Stream or continue in Practice Simulation.');
            }
          });

          call.on('error', (err: any) => {
            console.warn('Daily call error event:', err);
            setConnectionState('failed');
            setConnectionError(err?.errorMsg || 'Tavus Daily WebRTC connection interrupted.');
          });

          await call.join({ url: session.url });
          await call.setLocalAudio(!isMicMuted);
          await call.setLocalVideo(isCameraActive);
          setTavusTransportMode('daily_webrtc');
          setConnectionState('connected');
          toast.success('Connected to Tavus live conversational video.');
        } catch (dailyErr: any) {
          console.warn('Daily WebRTC object fallback to Daily room embed:', dailyErr?.message || dailyErr);
          if (dailyCallRef.current) {
            try {
              await dailyCallRef.current.destroy();
            } catch {}
            dailyCallRef.current = null;
          }
          setTavusTransportMode('daily_iframe');
          setConnectionState('connected');
          toast.success('Connected to Tavus Conversational Room.');
        }
      } else if (session.provider === 'liveavatar') {
        if (!session.livekitUrl || !session.livekitToken) {
          throw new Error('LiveAvatar session did not provide LiveKit room credentials.');
        }

        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
        });
        livekitRoomRef.current = room;

        room.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Video && avatarVideoRef.current) {
            track.attach(avatarVideoRef.current);
            setConnectionState('connected');
            setConnectionError(null);
          } else if (track.kind === Track.Kind.Audio && avatarAudioRef.current) {
            track.attach(avatarAudioRef.current);
            avatarAudioRef.current.muted = isVoiceMuted;
          }
        });

        room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          const remoteSpeaking = speakers.some(
            (speaker) => speaker.identity !== room.localParticipant.identity
          );
          if (remoteSpeaking) {
            setTurnState('speaking');
          } else {
            setTurnState((prev) => (prev === 'speaking' ? 'listening' : prev));
          }
        });

        room.on(RoomEvent.Disconnected, () => {
          if (livekitRoomRef.current === room) {
            setConnectionState('failed');
            setConnectionError('LiveAvatar LiveKit room disconnected.');
          }
        });

        await room.connect(session.livekitUrl, session.livekitToken);
        await room.localParticipant.setMicrophoneEnabled(!isMicMuted).catch(() => {});
        await room.localParticipant.setCameraEnabled(isCameraActive).catch(() => {});
        setConnectionState('connected');

        livekitKeepAliveRef.current = setInterval(() => {
          avatarApi.keepAlive(session.sessionId).catch(() => {});
        }, 120000);

        toast.success('Connected to LiveAvatar real-time video.');
      } else if (session.provider === 'heygen') {
        const iceServers = session.iceServers || [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ];

        const pc = new RTCPeerConnection({ iceServers });
        peerConnectionRef.current = pc;

        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });

        pc.ontrack = (event) => {
          if (avatarVideoRef.current && event.streams && event.streams[0]) {
            avatarVideoRef.current.srcObject = event.streams[0];
            avatarVideoRef.current.play().catch((err) => {
              console.warn('HeyGen avatar video playback notice:', err);
            });
            setConnectionState('connected');
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setConnectionState('connected');
            setConnectionError(null);
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setConnectionState('failed');
            setConnectionError('HeyGen WebRTC stream disconnected. Click retry to reconnect.');
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const startRes = await avatarApi.startSession(session.sessionId, offer.sdp);
        if (startRes?.sdp) {
          const sdpObj =
            typeof startRes.sdp === 'string'
              ? { type: 'answer' as const, sdp: startRes.sdp }
              : startRes.sdp;
          await pc.setRemoteDescription(new RTCSessionDescription(sdpObj));
        }

        toast.success('Connected to HeyGen Interactive Avatar stream.');
      }
    } catch (err: any) {
      console.error('Avatar stream connection error:', err?.message || err);
      setConnectionState('failed');
      setConnectionError(err?.message || 'Failed to establish connection with avatar provider.');
      toast.error(`Connection to ${session.provider.toUpperCase()} failed: ${err?.message || 'Unknown error'}`);
    }
  }, [cleanupRealTimeClients, isCameraActive, isMicMuted, isVoiceMuted]);

  // ─── Start Interview Flow ──────────────────────────────────────────────────
  const handleStartInterview = async () => {
    // 1. Request user media explicitly
    const stream = await startMedia({ video: true, audio: true });
    if (!stream) {
      toast.error('Camera and microphone access are required to begin the interview.');
      return;
    }

    setHasConsented(true);

    // 2. Persist real interview session in MongoDB, grounded in candidate's resume
    let selected: InterviewQuestion[] = [];
    let sessionId: string | null = null;
    try {
      const backendSession = await interviewApi.createSession({
        title: `${targetRole} AI Video Interview`,
        role: targetRole,
        type: 'technical',
        difficulty,
        durationMinutes: 30,
        questionCount: 5,
      });

      if (backendSession) {
        sessionId = backendSession.id || (backendSession as any)._id;
        setInterviewSessionId(sessionId);

        let rawQuestions: any[] = backendSession.questionIds || [];
        const hasPopulatedText = rawQuestions.some(
          (q: any) => typeof q === 'object' && q !== null && Boolean(q.text || q.questionText)
        );
        if (!hasPopulatedText && sessionId) {
          try {
            const fullSession = await interviewApi.getSession(sessionId);
            if (fullSession?.questionIds?.length) {
              rawQuestions = fullSession.questionIds;
            }
          } catch {}
        }

        const populatedQuestions = rawQuestions.filter(
          (q: any) => typeof q === 'object' && q !== null && Boolean(q.text || q.questionText)
        );

        if (populatedQuestions.length > 0) {
          selected = populatedQuestions.map((q: any, i: number) => ({
            id: q.id || q._id || `q-${i + 1}`,
            text: q.text || q.questionText,
            type: q.type || 'technical',
            difficulty: q.difficulty || difficulty,
            role: q.role || targetRole,
            topic: q.topic || 'Engineering',
            hints: q.hints || [],
            expectedPoints: q.expectedPoints || [],
          }));
        }
      }
    } catch (err: any) {
      console.warn('Backend interview session creation notice:', err.message);
    }

    if (selected.length === 0) {
      try {
        const realQuestions = await questionsApi.listQuestions({ role: targetRole, difficulty });
        if (realQuestions && realQuestions.length > 0) {
          selected = realQuestions.slice(0, 5);
        }
      } catch {
        // Fallback below
      }
    }

    if (selected.length === 0) {
      toast.error('No questions found for the selected role. Please select another role or add questions.');
      return;
    }

    setQuestions(selected);
    setCurrentQuestionIdx(0);
    setConversationHistory([]);
    setActiveFollowUp(null);

    try {
      sessionStorage.setItem('apticore_interviewer_persona', selectedPersona.id);
    } catch {}

    const firstQ = selected[0];
    let activeSession: AvatarSessionResponse | null = null;

    // 3. If avatar provider is configured, create streaming session
    if (providerStatus?.isConfigured) {
      try {
        const session = await avatarApi.createSession({
          provider: selectedProvider,
          avatarId: selectedPersona.heygenAvatarId || providerStatus.defaultAvatarId,
          voiceId: providerStatus.defaultVoiceId,
          role: targetRole,
          difficulty,
          initialQuestion: firstQ?.text,
          interviewerName: selectedPersona.name,
          interviewerRole: selectedPersona.role,
          interviewerStyle: selectedPersona.style,
          durationMinutes: 30,
          interviewSessionId: sessionId || undefined,
          recordingConsent: false,
          language: selectedLanguage,
        });
        activeSession = session;
        activeAvatarSessionIdRef.current = session.sessionId;
        setAvatarSession(session);
        await connectAvatarStream(session);
      } catch (err: any) {
        console.error('Avatar streaming initialization error:', err.message);
        setConnectionState('failed');
        setConnectionError(err.message || `Failed to initialize ${selectedProvider.toUpperCase()} avatar session.`);
        toast.error(`Avatar error: ${err.message || 'Failed to create session'}`);
      }
    }

    // 4. Have interviewer deliver the greeting + first question
    if (firstQ) {
      const openingGreeting =
        selectedLanguage === 'ta'
          ? `வணக்கம் ${user?.name?.split(' ')[0] || ''}. நான் ${selectedPersona.name}, ${selectedPersona.role}. உங்கள் முதல் கேள்வி: ${firstQ.text}`
          : selectedLanguage === 'hi'
          ? `नमस्ते ${user?.name?.split(' ')[0] || ''}. मैं ${selectedPersona.name} हूँ, ${selectedPersona.role}. आपका पहला प्रश्न है: ${firstQ.text}`
          : `Hello ${user?.name?.split(' ')[0] || 'there'}, I'm ${selectedPersona.name}, ${selectedPersona.role}. Let's begin with your first question: ${firstQ.text}`;
      deliverInterviewerQuestion(openingGreeting, activeSession);
    }
  };

  // ─── Deliver Interviewer Question (Live Lip-Synced Stream or Practice Simulation Voice) ───
  const deliverInterviewerQuestion = async (
    questionText: string,
    sessionOverride?: AvatarSessionResponse | null
  ) => {
    const activeSess = sessionOverride !== undefined ? sessionOverride : avatarSession;
    setTurnState('speaking');
    setActiveSubtitle(questionText);
    setConversationHistory((prev) => [...prev, { role: 'interviewer', text: questionText }]);

    const isLiveStreamActive = Boolean(
      activeSess?.sessionId &&
        (activeSess === sessionOverride || connectionState === 'connected')
    );

    if (activeSess?.sessionId && isLiveStreamActive) {
      try {
        if (activeSess.provider === 'tavus') {
          if (dailyCallRef.current && tavusTransportMode === 'daily_webrtc') {
            dailyCallRef.current.sendAppMessage(
              {
                message_type: 'conversation',
                event_type: 'conversation.echo',
                conversation_id: activeSess.sessionId,
                properties: { text: questionText },
              },
              '*'
            );
          } else {
            await avatarApi.respond(activeSess.sessionId, questionText, 'echo');
          }
        } else {
          await avatarApi.speak(activeSess.sessionId, questionText);
        }
      } catch (e) {
        console.warn('Live avatar speech dispatch notice:', e);
      }

      if (activeSess.provider === 'tavus') {
        setTurnState('listening');
        startSpeechRecognition();
      }
      return;
    }

    // Practice Simulation fallback (static portrait + browser voice synthesis)
    if (isVoiceMuted) {
      setTurnState('listening');
      startSpeechRecognition();
      return;
    }

    speakQuestion(
      questionText,
      () => {
        setTurnState('listening');
        startSpeechRecognition();
      },
      selectedLanguage,
      selectedPersona.voiceProfile.rate,
      selectedPersona.voiceProfile.gender,
      selectedPersona.voiceProfile.pitch
    );
  };

  const handleToggleInterviewerVoice = () => {
    setIsVoiceMuted((prev) => {
      const next = !prev;
      if (avatarAudioRef.current) {
        avatarAudioRef.current.muted = next;
      }
      if (next) {
        stopSpeaking();
        if (turnState === 'speaking') {
          setTurnState('listening');
          startSpeechRecognition();
        }
      }
      return next;
    });
  };

  const handleToggleMic = async () => {
    const nextMuted = !isMicMuted;
    toggleMic();
    try {
      await dailyCallRef.current?.setLocalAudio(!nextMuted);
    } catch {}
    try {
      await livekitRoomRef.current?.localParticipant.setMicrophoneEnabled(!nextMuted);
    } catch {}
  };

  const handleToggleCamera = async () => {
    const nextCamActive = !isCameraActive;
    toggleCamera();
    try {
      await dailyCallRef.current?.setLocalVideo(nextCamActive);
    } catch {}
    try {
      await livekitRoomRef.current?.localParticipant.setCameraEnabled(nextCamActive);
    } catch {}
  };

  const handleTogglePause = async () => {
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    if (nextPaused) {
      stopSpeaking();
      stopSpeechRecognition();
      if (avatarAudioRef.current) {
        avatarAudioRef.current.muted = true;
      }
      try {
        await dailyCallRef.current?.setLocalAudio(false);
        await livekitRoomRef.current?.localParticipant.setMicrophoneEnabled(false);
      } catch {}
      toast('Interview paused. Timer & microphone suspended.', { icon: '⏸️' });
    } else {
      if (avatarAudioRef.current) {
        avatarAudioRef.current.muted = isVoiceMuted;
      }
      try {
        await dailyCallRef.current?.setLocalAudio(!isMicMuted);
        await livekitRoomRef.current?.localParticipant.setMicrophoneEnabled(!isMicMuted);
      } catch {}
      if (turnState === 'listening') {
        startSpeechRecognition();
      }
      toast.success('Interview resumed.');
    }
  };

  // ─── Interrupt Interviewer ─────────────────────────────────────────────────
  const handleInterrupt = async () => {
    stopSpeaking();
    if (avatarSession?.sessionId) {
      if (dailyCallRef.current && tavusTransportMode === 'daily_webrtc') {
        try {
          dailyCallRef.current.sendAppMessage(
            {
              message_type: 'conversation',
              event_type: 'conversation.interrupt',
              conversation_id: avatarSession.sessionId,
            },
            '*'
          );
        } catch {}
      }
      await avatarApi.interrupt(avatarSession.sessionId);
    }
    setTurnState('listening');
    startSpeechRecognition();
    toast('Interrupted interviewer. Go ahead with your answer.', { icon: '✋' });
  };

  // ─── Candidate Submits Spoken Answer ───────────────────────────────────────
  const handleSubmitAnswer = async () => {
    const candidateAnswerText = typedAnswer.trim() || liveTranscript.trim();
    if (!candidateAnswerText || candidateAnswerText.length < 5) {
      toast.error('Please speak or type your answer before submitting.');
      return;
    }

    stopSpeechRecognition();
    stopSpeaking();
    setIsSubmittingAnswer(true);
    setTurnState('thinking');

    const currentQ = questions[currentQuestionIdx];
    const currentQuestionText = activeFollowUp || currentQ?.text || 'Technical question';
    const currentQuestionId = currentQ?.id || `q_${currentQuestionIdx + 1}`;

    const updatedHistory = [
      ...conversationHistory,
      { role: 'candidate' as const, text: candidateAnswerText },
    ];
    setConversationHistory(updatedHistory);

    try {
      // 1. Save response in database if session exists
      if (interviewSessionId) {
        await interviewApi
          .saveResponse(interviewSessionId, {
            questionId: currentQuestionId,
            answer: candidateAnswerText,
            timeSpent: Math.max(15, elapsedSeconds),
          })
          .catch((err) => console.warn('Response persistence notice:', err));
      }

      // 2. Evaluate answer via Conversational AI / Avatar backend
      const response = await avatarApi.processCandidateAnswer({
        candidateAnswer: candidateAnswerText,
        currentQuestion: currentQuestionText,
        targetRole,
        difficulty,
        language: selectedLanguage,
        interviewSessionId: interviewSessionId || undefined,
        questionId: currentQuestionId,
        avatarSessionId: avatarSession?.sessionId,
        interviewerName: selectedPersona.name,
        interviewerRole: selectedPersona.role,
        interviewerStyle: selectedPersona.style,
        conversationHistory: updatedHistory.slice(-10),
      });

      setTurnScore(response.score);
      setLastTurnFeedback(response.evaluation);
      setTypedAnswer('');
      setLiveTranscript('');

      // If follow-up question is provided, ask follow-up
      if (response.followUpQuestion && !activeFollowUp) {
        setActiveFollowUp(response.followUpQuestion);
        deliverInterviewerQuestion(response.interviewerSpokenReply);
      } else {
        // Move to next question or conclude
        setActiveFollowUp(null);
        if (currentQuestionIdx + 1 < questions.length) {
          const nextIdx = currentQuestionIdx + 1;
          const nextQ = questions[nextIdx];
          setCurrentQuestionIdx(nextIdx);
          const transitionPrompt = nextQ?.text
            ? `${response.interviewerSpokenReply} Moving to the next question: ${nextQ.text}`
            : response.interviewerSpokenReply;
          deliverInterviewerQuestion(transitionPrompt);
        } else {
          // Last question answered! Deliver final wrap-up and finish session
          deliverInterviewerQuestion(response.interviewerSpokenReply);
          toast.success('All questions answered! Concluding interview...');
          setTimeout(() => {
            handleEndInterview();
          }, 4000);
        }
      }
    } catch (err: any) {
      console.error('Answer submission error:', err);
      toast.error('Failed to analyze answer. Please try again.');
      setTurnState('listening');
    } finally {
      setIsSubmittingAnswer(false);
    }
  };

  // ─── End Interview ─────────────────────────────────────────────────────────
  const handleEndInterview = async () => {
    stopSpeaking();
    stopMedia();
    stopSpeechRecognition();
    await cleanupRealTimeClients();
    const sessionToStop = avatarSession?.sessionId || activeAvatarSessionIdRef.current;
    if (sessionToStop) {
      activeAvatarSessionIdRef.current = null;
      await avatarApi.stopSession(sessionToStop).catch(() => {});
    }

    if (interviewSessionId) {
      try {
        setIsConcluding(true);
        toast.loading('Saving and evaluating interview report...', { id: 'conclude-toast' });
        await interviewApi.finishSession(interviewSessionId);
        toast.success('Interview successfully completed and evaluated!', { id: 'conclude-toast' });
        navigate(`/interview/feedback/${interviewSessionId}`);
        return;
      } catch (err: any) {
        toast.dismiss('conclude-toast');
        console.warn('Finish interview session notice:', err.message);
        navigate(`/interview/feedback/${interviewSessionId}`);
        return;
      } finally {
        setIsConcluding(false);
      }
    }

    navigate('/dashboard');
    toast.success('Interview session concluded.');
  };

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const remaining = sec % 60;
    return `${mins.toString().padStart(2, '0')}:${remaining.toString().padStart(2, '0')}`;
  };

  // ───────────────────────────────────────────────────────────────────────────
  // VIEW A: CONSENT & PRE-INTERVIEW SETUP
  // ───────────────────────────────────────────────────────────────────────────
  if (!hasConsented) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 pb-16 font-sans text-[#1D1D1D]">
        {/* Header */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
              AI Video Interview
            </span>
            <span className="text-xs text-[#6B6B6B]">• Preparation & Consent</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
            Configure Your AI Video Interview
          </h1>
          <p className="text-xs sm:text-sm text-[#6B6B6B] mt-1">
            Experience a realistic face-to-face interview with an interactive AI interviewer.
            Review recording consent, select your target position, and verify camera and audio devices.
          </p>
        </div>

        {/* ── Explicit Consent Card ── */}
        <div className="bg-white rounded-2xl border border-accent-600/30 p-6 shadow-xs space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-accent-600/10 text-accent-600 flex items-center justify-center shrink-0 border border-accent-600/20 mt-0.5">
              <Shield size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#1D1D1D]">
                Candidate Privacy & Media Consent
              </h3>
              <p className="text-xs text-[#6B6B6B] mt-1 leading-relaxed">
                By starting this interview, you grant permission for AptiCore to access your webcam and microphone.
                Your audio stream is transcribed locally and processed by our secure backend for technical evaluation.
                We do not sell your biometric information, and provider keys are secured on the backend.
              </p>
            </div>
          </div>
        </div>

        {/* ── Interviewer Selection Card ── */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs">
          <InterviewerSelector
            selectedId={selectedPersonaId}
            onSelect={(p) => {
              setSelectedPersonaId(p.id);
              try {
                sessionStorage.setItem('apticore_interviewer_persona', p.id);
              } catch {}
            }}
            title="Choose Your Corporate Interviewer"
            subtitle="Select a male or female interviewer profile. Your interviewer will appear in the main video call panel and conduct the conversation."
          />
        </div>

        {/* ── Configuration Parameters ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
              <FileText size={16} className="text-accent-600" />
              <span>Target Role & Focus</span>
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#1D1D1D] mb-1.5">
                  Target Job Position
                </label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#F7F6F2] border border-[#E5E5E5] rounded-xl text-xs font-semibold text-[#1D1D1D] focus:outline-none focus:border-accent-600"
                >
                  <option value="Frontend Developer">Frontend Developer (React, TypeScript)</option>
                  <option value="Backend Developer">Backend Developer (Node.js, Databases)</option>
                  <option value="Full Stack Developer">Full Stack Developer</option>
                  <option value="Python Developer">Python / AI Engineer</option>
                  <option value="Java Developer">Java / Spring Boot Developer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1D1D] mb-1.5">
                  Interview Difficulty
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`py-2 rounded-xl text-xs font-semibold capitalize transition-all ${
                        difficulty === d
                          ? 'bg-accent-600 text-white shadow-xs'
                          : 'bg-[#F7F6F2] border border-[#E5E5E5] text-[#6B6B6B] hover:text-[#1D1D1D]'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1D1D] mb-1.5">
                  Spoken Language
                </label>
                <select
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-[#F7F6F2] border border-[#E5E5E5] rounded-xl text-xs font-semibold text-[#1D1D1D] focus:outline-none focus:border-accent-600"
                >
                  <option value="en">English (Professional Tech)</option>
                  <option value="ta">தமிழ் (Tamil Spoken / Tech English)</option>
                  <option value="hi">हिन्दी (Hindi Spoken / Tech English)</option>
                </select>
              </div>

              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-[#1D1D1D] mb-1.5">
                  <span>Real-Time Video Avatar Provider</span>
                  <span className="text-[10px] text-[#6B6B6B] font-normal">
                    Backend: {providerStatus?.isConfigured ? providerStatus.provider.toUpperCase() : 'PRACTICE SIMULATION'}
                  </span>
                </label>
                <div className={`grid gap-2 ${providerStatus?.configuredProviders?.includes('heygen') ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => setSelectedProvider('tavus')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      selectedProvider === 'tavus'
                        ? 'bg-accent-600 text-white shadow-xs'
                        : 'bg-[#F7F6F2] border border-[#E5E5E5] text-[#6B6B6B] hover:text-[#1D1D1D]'
                    }`}
                  >
                    <UserCheck size={13} />
                    <span>Tavus CVI v2</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedProvider('liveavatar')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      selectedProvider === 'liveavatar'
                        ? 'bg-accent-600 text-white shadow-xs'
                        : 'bg-[#F7F6F2] border border-[#E5E5E5] text-[#6B6B6B] hover:text-[#1D1D1D]'
                    }`}
                  >
                    <Video size={13} />
                    <span>LiveAvatar</span>
                  </button>
                  {providerStatus?.configuredProviders?.includes('heygen') && (
                    <button
                      type="button"
                      onClick={() => setSelectedProvider('heygen')}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        selectedProvider === 'heygen'
                          ? 'bg-accent-600 text-white shadow-xs'
                          : 'bg-[#F7F6F2] border border-[#E5E5E5] text-[#6B6B6B] hover:text-[#1D1D1D]'
                      }`}
                    >
                      <Video size={13} />
                      <span>HeyGen</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── Device Preview & Permissions ── */}
          <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
              <Video size={16} className="text-accent-600" />
              <span>Camera & Microphone Preview</span>
            </h3>

            {/* Webcam Video Preview */}
            <div className="w-full aspect-video bg-[#1D1D1D] rounded-xl overflow-hidden relative flex items-center justify-center border border-[#E5E5E5]">
              <video
                ref={candidateVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover -scale-x-100 ${!candidateStream ? 'hidden' : ''}`}
              />
              {!candidateStream && (
                <div className="flex flex-col items-center justify-center text-[#929292] p-4 text-center">
                  <Video size={24} className="mb-2 text-[#6B6B6B]" />
                  <span className="text-xs font-medium">Camera preview inactive</span>
                  <span className="text-[10px] text-[#6B6B6B] mt-0.5">Click below to test hardware</span>
                </div>
              )}

              {/* Audio Meter Bar */}
              {candidateStream && (
                <div className="absolute bottom-2 left-2 right-2 px-2.5 py-1.5 rounded-lg bg-black/60 backdrop-blur-xs flex items-center gap-2">
                  <Mic size={12} className={audioLevel > 10 ? 'text-[#A5AD91]' : 'text-[#929292]'} />
                  <div className="flex-1 bg-white/20 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-[#A5AD91] h-full transition-all duration-75"
                      style={{ width: `${Math.min(100, audioLevel * 1.5)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Hardware Test Action */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => startMedia({ video: true, audio: true })}
                className="w-full text-xs font-semibold bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
              >
                {candidateStream ? 'Devices Active' : 'Test Camera & Mic'}
              </Button>
            </div>
          </div>
        </div>

        {/* ── Provider Configuration Diagnostic Banner ── */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#F1F0EC] text-[#1D1D1D] flex items-center justify-center shrink-0">
              <Key size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-bold text-[#1D1D1D]">
                  Video Mode:
                </h4>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-accent-100 text-accent-700 uppercase">
                  {selectedProvider === 'liveavatar' ? 'LiveAvatar (HeyGen)' : selectedProvider}
                </span>
                {providerStatus?.configuredProviders?.includes(selectedProvider) ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EEF5F0] text-[#477A55]">
                    Live AI Video Ready
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FBF5EC] text-[#8F652D]">
                    Practice Simulation (Provider Key Missing)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6B6B6B] mt-0.5">
                {providerStatus?.configuredProviders?.includes(selectedProvider)
                  ? selectedProvider === 'tavus'
                    ? 'Tavus CVI v2 will stream real-time lip-synced interviewer video & bidirectional audio via Daily WebRTC.'
                    : selectedProvider === 'liveavatar'
                    ? 'LiveAvatar (HeyGen v1) will stream real-time lip-synced video & audio via LiveKit WebRTC.'
                    : 'HeyGen WebRTC streaming avatar will connect via real-time SDP negotiation.'
                  : 'No live video API key configured in server/.env. Interview runs honestly in Practice Simulation (photorealistic portrait + browser voice).'}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowConfigDrawer(!showConfigDrawer)}
            className="text-xs shrink-0 bg-white border-[#E5E5E5] text-[#1D1D1D]"
          >
            {showConfigDrawer ? 'Hide Setup Guide' : 'View Setup Guide'}
          </Button>
        </div>

        {/* Expandable Setup Guide Drawer */}
        {showConfigDrawer && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-[#1D1D1D] text-white rounded-2xl p-6 space-y-4 shadow-md"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold flex items-center gap-2 text-white">
                <Video size={16} className="text-accent-400" />
                <span>How to Enable Live Lip-Synced Video Streaming</span>
              </h4>
              <div className="flex items-center gap-3">
                <a
                  href="https://docs.tavus.io/sections/conversational-video-interface/cvi-overview"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-accent-400 hover:text-accent-300 flex items-center gap-1 font-semibold"
                >
                  <span>Tavus CVI Docs</span>
                  <ExternalLink size={12} />
                </a>
                <span className="text-[#6B6B6B]">|</span>
                <a
                  href="https://docs.liveavatar.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-accent-400 hover:text-accent-300 flex items-center gap-1 font-semibold"
                >
                  <span>LiveAvatar Docs</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>

            <ol className="list-decimal pl-5 space-y-1 text-xs text-[#D4D4D4] leading-relaxed">
              <li>Create an account at <span className="text-white font-mono">platform.tavus.io</span> (Recommended) or <span className="text-white font-mono">liveavatar.com</span> and generate an API key.</li>
              <li>Open <span className="text-amber-300 font-mono">server/.env</span> on your backend and add one of the configurations below (never expose keys in frontend files):</li>
            </ol>

            {/* Tavus CVI v2 Configuration snippet (Recommended) */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[#929292] flex items-center justify-between">
                <span>Option A: Tavus CVI v2 (Recommended Real-Time Interviewer)</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText('AVATAR_PROVIDER=tavus\nTAVUS_API_KEY=your_tavus_api_key_here\nTAVUS_REPLICA_ID=\nTAVUS_PERSONA_ID=\nTAVUS_ENABLE_RECORDING=false');
                    toast.success('Copied Tavus configuration to clipboard');
                  }}
                  className="text-accent-400 hover:text-accent-300 flex items-center gap-1 text-[10px]"
                >
                  <Copy size={11} /> Copy Tavus Config
                </button>
              </div>
              <div className="bg-[#1D1D1D] p-3 rounded-xl font-mono text-xs text-[#A5AD91] border border-[#333333]">
                <div>AVATAR_PROVIDER=tavus</div>
                <div>TAVUS_API_KEY=your_tavus_api_key_here</div>
                <div>TAVUS_ENABLE_RECORDING=false</div>
              </div>
            </div>

            {/* LiveAvatar (HeyGen v1) Configuration snippet */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[#929292] flex items-center justify-between">
                <span>Option B: LiveAvatar (HeyGen Conversational Successor)</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText('AVATAR_PROVIDER=liveavatar\nLIVEAVATAR_API_KEY=your_liveavatar_api_key_here\nLIVEAVATAR_AVATAR_ID=\nLIVEAVATAR_VOICE_ID=');
                    toast.success('Copied LiveAvatar configuration to clipboard');
                  }}
                  className="text-accent-400 hover:text-accent-300 flex items-center gap-1 text-[10px]"
                >
                  <Copy size={11} /> Copy LiveAvatar Config
                </button>
              </div>
              <div className="bg-[#1D1D1D] p-3 rounded-xl font-mono text-xs text-[#A5AD91] border border-[#333333]">
                <div>AVATAR_PROVIDER=liveavatar</div>
                <div>LIVEAVATAR_API_KEY=your_liveavatar_api_key_here</div>
              </div>
            </div>

            <p className="text-[11px] text-[#929292]">
              Restart your backend server after updating <span className="font-mono">server/.env</span>. AptiCore never exposes these keys to the client.
            </p>
          </motion.div>
        )}

        {/* ── Main Start Button ── */}
        <div className="pt-2">
          <Button
            onClick={handleStartInterview}
            rightIcon={<ArrowRight size={16} />}
            className="w-full h-12 bg-accent-600 hover:bg-accent-700 text-white font-bold text-xs sm:text-sm shadow-sm"
          >
            I Agree & Begin AI Video Interview
          </Button>
          <p className="text-[11px] text-center text-[#6B6B6B] mt-2">
            By clicking above, you confirm consent for camera & audio streaming during this session.
          </p>
        </div>
      </div>
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // VIEW B: LIVE PHOTOREALISTIC VIDEO INTERVIEW WORKSPACE
  // ───────────────────────────────────────────────────────────────────────────
  const currentQ = questions[currentQuestionIdx];

  const hasLiveVideoStream = Boolean(
    connectionState === 'connected' &&
      ((avatarSession?.provider === 'tavus' && (tavusTransportMode === 'daily_webrtc' || Boolean(avatarSession?.url))) ||
        avatarSession?.provider === 'liveavatar' ||
        avatarSession?.provider === 'heygen')
  );

  const liveMediaElement =
    hasLiveVideoStream &&
    (avatarSession?.provider === 'heygen' ||
      avatarSession?.provider === 'liveavatar' ||
      (avatarSession?.provider === 'tavus' && tavusTransportMode === 'daily_webrtc')) ? (
      <video
        ref={avatarVideoRef}
        autoPlay
        playsInline
        className="w-full h-full object-cover"
      />
    ) : hasLiveVideoStream &&
      avatarSession?.provider === 'tavus' &&
      tavusTransportMode === 'daily_iframe' &&
      avatarSession?.url ? (
      <iframe
        ref={tavusIframeRef}
        src={avatarSession.url}
        allow="camera; microphone; autoplay; encrypted-media; fullscreen; display-capture"
        className="w-full h-full border-0 absolute inset-0 z-10"
        title="Tavus Conversational Video Interviewer"
      />
    ) : undefined;

  return (
    <div className="min-h-[calc(100vh-5.5rem)] lg:h-[calc(100vh-5.5rem)] flex flex-col font-sans text-[#1D1D1D] bg-[#F7F6F2] -m-4 lg:-m-6 p-3 sm:p-4 lg:overflow-hidden">
      {/* ── Top Header Bar ── */}
      <div className="min-h-14 bg-white rounded-2xl border border-[#E5E5E5] px-3.5 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-xs mb-3">
        {/* Left: Role, Stage & Timer */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#477A55] animate-pulse" />
            <span className="text-xs font-bold text-[#1D1D1D]">
              {targetRole} Interview
            </span>
          </div>
          <span className="text-[#E5E5E5] hidden sm:inline">|</span>
          <span className="text-xs font-mono text-[#6B6B6B]">
            {formatTimer(elapsedSeconds)}
          </span>
          <span className="text-[#E5E5E5]">|</span>
          <span className="text-xs text-[#6B6B6B]">
            Q{currentQuestionIdx + 1}/{questions.length}
          </span>
        </div>

        {/* Center: Turn State Badge */}
        <div className="flex items-center gap-2">
          {turnState === 'listening' && (
            <div className="px-3 py-1 rounded-full bg-accent-50 border border-accent-200 text-accent-700 text-xs font-semibold flex items-center gap-1.5">
              <Mic size={13} className="text-accent-600" />
              <span>Listening to Candidate</span>
            </div>
          )}
          {turnState === 'thinking' && (
            <div className="px-3 py-1 rounded-full bg-accent-50 border border-accent-200 text-accent-700 text-xs font-semibold flex items-center gap-1.5">
              <Sparkles size={13} className="text-accent-600 animate-spin" />
              <span>Evaluating Answer...</span>
            </div>
          )}
          {turnState === 'speaking' && (
            <div className="px-3 py-1 rounded-full bg-[#EEF5F0] border border-[#477A55]/25 text-[#477A55] text-xs font-semibold flex items-center gap-1.5">
              <Volume2 size={13} className="text-[#477A55]" />
              <span>{hasLiveVideoStream ? 'Live AI Video Speaking' : 'Voice Audio Active'}</span>
            </div>
          )}
          {isPaused && (
            <div className="px-3 py-1 rounded-full bg-[#FBF5EC] border border-[#B98542]/25 text-[#8F652D] text-xs font-semibold">
              Paused
            </div>
          )}
          {turnState === 'idle' && (
            <div className="px-3 py-1 rounded-full bg-[#F1F0EC] text-[#6B6B6B] text-xs font-semibold">
              Ready
            </div>
          )}
        </div>

        {/* Right: Quick Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTogglePause}
            className={`p-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 border ${
              isPaused
                ? 'bg-[#FBF5EC] text-[#8F652D] border-[#B98542]/25'
                : 'bg-white text-[#6B6B6B] border-[#E5E5E5] hover:bg-[#F7F6F2]'
            }`}
            title={isPaused ? 'Resume Interview' : 'Pause Interview'}
          >
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
            <span className="hidden sm:inline">{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSubtitles(!showSubtitles)}
            className={`p-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 border ${
              showSubtitles
                ? 'bg-accent-50 text-accent-700 border-accent-200'
                : 'bg-white text-[#6B6B6B] border-[#E5E5E5] hover:bg-[#F7F6F2]'
            }`}
            title="Toggle Subtitles"
          >
            <Subtitles size={15} />
            <span className="hidden sm:inline">Captions</span>
          </button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsSidePanelOpen(!isSidePanelOpen)}
            className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
          >
            {isSidePanelOpen ? 'Hide Panel' : 'Show Panel'}
          </Button>

          <button
            type="button"
            onClick={() => setShowEndModal(true)}
            className="px-3 py-1.5 rounded-xl bg-[#B94A48] hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <PhoneOff size={14} />
            <span className="hidden sm:inline">End Call</span>
          </button>
        </div>
      </div>

      {/* ── Main Layout Body ── */}
      <div className="flex-1 flex flex-col lg:flex-row gap-3 lg:overflow-hidden">
        {/* ── Primary Viewport: Photorealistic Google Meet Interviewer Panel & Controls ── */}
        <div className="flex-1 flex flex-col bg-white rounded-2xl relative overflow-hidden shadow-xs border border-[#E5E5E5] min-h-[420px] sm:min-h-[500px] lg:min-h-0">
          {/* Large Interviewer Video-Call Panel */}
          <div className="flex-1 relative overflow-hidden flex flex-col min-h-[300px] sm:min-h-[360px]">
            {/* Remote audio track playback element for Daily / LiveKit WebRTC */}
            <audio ref={avatarAudioRef} autoPlay playsInline className="hidden" />
            {/* Pre-mount video element ref while WebRTC track negotiates */}
            {avatarSession && !hasLiveVideoStream && (
              <video ref={avatarVideoRef} autoPlay playsInline className="hidden" />
            )}

            <AIInterviewerAvatar
              persona={selectedPersona}
              isSpeaking={turnState === 'speaking' && !isVoiceMuted && !isPaused}
              isThinking={turnState === 'thinking'}
              isLiveVideoStream={hasLiveVideoStream}
              isPaused={isPaused}
              modeLabel={
                hasLiveVideoStream
                  ? `Live Talking AI • ${avatarSession?.provider === 'liveavatar' ? 'LiveAvatar' : avatarSession?.provider === 'tavus' ? 'Tavus CVI' : 'HeyGen'}`
                  : 'Practice Simulation'
              }
              onToggleVoice={handleToggleInterviewerVoice}
              isVoiceMuted={isVoiceMuted}
              topic={`${targetRole} • ${difficulty}`}
              subtitle={activeSubtitle}
              showSubtitle={showSubtitles}
              liveMediaSlot={liveMediaElement}
              className="rounded-none border-0 shadow-none flex-1"
            >
              {/* Connecting State Overlay */}
              {connectionState === 'connecting' && (
                <div className="absolute inset-0 bg-[#1D1D1D]/80 backdrop-blur-sm z-30 flex flex-col items-center justify-center text-white space-y-3 p-4 text-center">
                  <Loader2 className="w-9 h-9 animate-spin text-accent-400" />
                  <p className="text-sm font-semibold">
                    Connecting to{' '}
                    {selectedProvider === 'tavus'
                      ? 'Tavus Conversational Room'
                      : selectedProvider === 'liveavatar'
                      ? 'LiveAvatar LiveKit Stream'
                      : 'HeyGen WebRTC Stream'}
                    ...
                  </p>
                  <p className="text-xs text-[#D4D4D4]">
                    Negotiating media session for {selectedPersona.name}
                  </p>
                </div>
              )}

              {/* Connection Failure State Overlay */}
              {connectionState === 'failed' && (
                <div className="absolute inset-0 bg-[#1D1D1D]/90 backdrop-blur-md z-30 flex flex-col items-center justify-center p-6 text-center text-white space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#FBF0F0]0/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
                    <AlertCircle className="w-7 h-7" />
                  </div>
                  <div className="max-w-md">
                    <h4 className="text-base font-bold text-white mb-1">
                      {selectedProvider.toUpperCase()} Connection Error
                    </h4>
                    <p className="text-xs text-[#D4D4D4] leading-relaxed mb-4">
                      {connectionError || 'Unable to establish live lip-sync stream with the selected provider.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <Button
                        size="sm"
                        onClick={() => avatarSession && connectAvatarStream(avatarSession)}
                        className="bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry Stream</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAvatarSession(null);
                          setConnectionState('idle');
                        }}
                        className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs font-semibold"
                      >
                        Continue with Portrait + Voice
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Candidate PiP (Picture-in-Picture) */}
              <div className="absolute bottom-3 right-3 w-28 sm:w-44 md:w-52 aspect-video bg-[#1D1D1D] rounded-xl overflow-hidden shadow-lg border-2 border-white/80 z-20">
                <video
                  ref={candidateVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover -scale-x-100 ${!isCameraActive ? 'hidden' : ''}`}
                />
                {!isCameraActive && (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[#D4D4D4] bg-[#2C2C2C]">
                    <VideoOff size={18} />
                    <span className="text-[10px] mt-1">Camera Off</span>
                  </div>
                )}
                <div className="absolute bottom-1 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white font-medium flex items-center gap-1 max-w-[90%]">
                  <span className="truncate">{user?.name?.split(' ')[0] || 'You'}</span>
                  {isMicMuted && <MicOff size={10} className="text-rose-400 shrink-0" />}
                </div>
              </div>
            </AIInterviewerAvatar>
          </div>

          {/* ── Bottom Controls Dock (Responsive for Mobile & Desktop) ── */}
          <div className="bg-white border-t border-[#E5E5E5] px-3 sm:px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shrink-0">
            {/* Left: Candidate Speech Status */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleMic}
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all ${
                  isMicMuted
                    ? 'bg-[#B94A48] text-white shadow-xs'
                    : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D]'
                }`}
                title={isMicMuted ? 'Unmute Mic' : 'Mute Mic'}
                aria-label={isMicMuted ? 'Unmute Mic' : 'Mute Mic'}
              >
                {isMicMuted ? <MicOff size={17} /> : <Mic size={17} />}
              </button>

              <button
                type="button"
                onClick={handleToggleCamera}
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all ${
                  !isCameraActive
                    ? 'bg-[#B94A48] text-white shadow-xs'
                    : 'bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D]'
                }`}
                title={isCameraActive ? 'Turn Off Camera' : 'Turn On Camera'}
                aria-label={isCameraActive ? 'Turn Off Camera' : 'Turn On Camera'}
              >
                {isCameraActive ? <Video size={17} /> : <VideoOff size={17} />}
              </button>

              {turnState === 'speaking' && (
                <button
                  type="button"
                  onClick={handleInterrupt}
                  className="px-3 h-9 sm:h-10 rounded-full bg-[#FBF5EC]0 hover:bg-[#B98542] text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                  title="Interrupt interviewer to answer immediately"
                >
                  <HandIcon />
                  <span>Interrupt</span>
                </button>
              )}
            </div>

            {/* Center: Live Transcript / Answering Box */}
            <div className="w-full sm:w-auto sm:flex-1 sm:max-w-xl order-last sm:order-none">
              <div className="relative flex items-center">
                <input
                  type="text"
                  placeholder={
                    turnState === 'listening'
                      ? 'Speak your answer, or type here...'
                      : turnState === 'thinking'
                      ? 'Analyzing your answer...'
                      : 'Listen to interviewer...'
                  }
                  value={typedAnswer || liveTranscript}
                  onChange={(e) => setTypedAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSubmitAnswer();
                  }}
                  disabled={turnState === 'thinking'}
                  className="w-full h-10 pl-3.5 pr-24 bg-[#F7F6F2] border border-[#E5E5E5] rounded-xl text-xs text-[#1D1D1D] focus:outline-none focus:border-accent-600 placeholder:text-[#929292]"
                />
                <button
                  type="button"
                  onClick={handleSubmitAnswer}
                  disabled={isSubmittingAnswer || turnState === 'thinking'}
                  className="absolute right-1 px-3 h-8 bg-accent-600 hover:bg-accent-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 disabled:opacity-50 transition-colors shadow-xs"
                >
                  <Send size={12} />
                  <span>Submit</span>
                </button>
              </div>
            </div>

            {/* Right: Settings & End Call Action */}
            <div className="flex items-center gap-2 ml-auto sm:ml-0">
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#F1F0EC] hover:bg-[#E5E5E5] text-[#1D1D1D] flex items-center justify-center transition-all"
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={17} />
              </button>

              <button
                type="button"
                onClick={() => setShowEndModal(true)}
                className="px-3.5 h-9 sm:h-10 rounded-full bg-[#B94A48] hover:bg-rose-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <PhoneOff size={15} />
                <span>End</span>
              </button>
            </div>
          </div>
        </div>

        {/* ── Side Panel: Feedback, Transcript, Questions & Context ── */}
        {isSidePanelOpen && (
          <div className="w-full lg:w-96 max-h-[460px] lg:max-h-none bg-white rounded-2xl border border-[#E5E5E5] shadow-xs flex flex-col overflow-hidden shrink-0">
            {/* Side Tabs */}
            <div className="grid grid-cols-4 border-b border-[#E5E5E5] p-1 bg-[#F7F6F2] gap-1">
              <button
                type="button"
                onClick={() => setActiveSideTab('feedback')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                  activeSideTab === 'feedback'
                    ? 'bg-white text-[#1D1D1D] shadow-xs'
                    : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                }`}
              >
                Feedback
              </button>
              <button
                type="button"
                onClick={() => setActiveSideTab('transcript')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                  activeSideTab === 'transcript'
                    ? 'bg-white text-[#1D1D1D] shadow-xs'
                    : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                }`}
              >
                Dialogue
              </button>
              <button
                type="button"
                onClick={() => setActiveSideTab('questions')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                  activeSideTab === 'questions'
                    ? 'bg-white text-[#1D1D1D] shadow-xs'
                    : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                }`}
              >
                Topics ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveSideTab('context')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                  activeSideTab === 'context'
                    ? 'bg-white text-[#1D1D1D] shadow-xs'
                    : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
                }`}
              >
                Context
              </button>
            </div>

            {/* Side Tab Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: LIVE FEEDBACK */}
              {activeSideTab === 'feedback' && (
                <div className="space-y-4">
                  {/* Current Question Prompt */}
                  <div className="p-3.5 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-accent-600">
                        {activeFollowUp ? 'Follow-Up Question' : `Question ${currentQuestionIdx + 1}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => deliverInterviewerQuestion(activeFollowUp || currentQ?.text || '')}
                        className="text-[11px] font-semibold text-accent-600 hover:underline flex items-center gap-1"
                      >
                        <Volume2 size={12} /> Replay Audio
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-[#1D1D1D] leading-relaxed">
                      {activeFollowUp || currentQ?.text}
                    </p>
                  </div>

                  {turnScore !== null ? (
                    <div className="p-4 bg-accent-50 rounded-xl border border-accent-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-accent-800">
                          Answer Evaluation Score
                        </span>
                        <span className="text-lg font-semibold text-accent-700">
                          {turnScore}/100
                        </span>
                      </div>
                      <ProgressBar value={turnScore} className="h-2" />
                    </div>
                  ) : (
                    <div className="p-4 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] text-center text-xs text-[#6B6B6B]">
                      <Sparkles size={18} className="mx-auto mb-1 text-accent-600" />
                      Speak or type your answer to receive real-time technical evaluation and follow-up inquiries from {selectedPersona.name}.
                    </div>
                  )}

                  {lastTurnFeedback && (
                    <div className="space-y-3">
                      <div>
                        <h4 className="text-xs font-bold text-[#477A55] flex items-center gap-1.5 mb-1.5">
                          <CheckCircle2 size={13} />
                          <span>Identified Strengths:</span>
                        </h4>
                        <ul className="space-y-1">
                          {lastTurnFeedback.strengths.map((s, i) => (
                            <li key={i} className="text-xs text-[#6B6B6B] bg-[#EEF5F0] p-2 rounded-lg border border-emerald-100">
                              {s}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div>
                        <h4 className="text-xs font-bold text-[#B98542] flex items-center gap-1.5 mb-1.5">
                          <Lightbulb size={13} />
                          <span>Actionable Improvements:</span>
                        </h4>
                        <ul className="space-y-1">
                          {lastTurnFeedback.improvements.map((imp, i) => (
                            <li key={i} className="text-xs text-[#6B6B6B] bg-[#FBF5EC] p-2 rounded-lg border border-amber-100">
                              {imp}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: CONVERSATION TRANSCRIPT */}
              {activeSideTab === 'transcript' && (
                <div className="space-y-2.5">
                  {conversationHistory.length === 0 ? (
                    <p className="text-xs text-[#6B6B6B] text-center py-6">
                      Interview dialogue will appear here as questions and answers progress.
                    </p>
                  ) : (
                    conversationHistory.map((turn, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border text-xs leading-relaxed ${
                          turn.role === 'interviewer'
                            ? 'bg-[#F7F6F2] border-[#E5E5E5] text-[#1D1D1D]'
                            : 'bg-accent-50 border-accent-200 text-[#1D1D1D]'
                        }`}
                      >
                        <span className="block text-[10px] font-bold uppercase tracking-wide mb-1 text-accent-700">
                          {turn.role === 'interviewer' ? selectedPersona.name : user?.name || 'Candidate'}
                        </span>
                        <p>{turn.text}</p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 3: QUESTIONS LIST */}
              {activeSideTab === 'questions' && (
                <div className="space-y-2.5">
                  {questions.map((q, idx) => (
                    <div
                      key={q.id || idx}
                      className={`p-3 rounded-xl border text-xs transition-all ${
                        idx === currentQuestionIdx
                          ? 'bg-accent-50 border-accent-300 text-accent-900 font-semibold'
                          : idx < currentQuestionIdx
                          ? 'bg-[#F7F6F2] border-[#E5E5E5] text-[#6B6B6B]'
                          : 'bg-white border-[#E5E5E5] text-[#1D1D1D]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase font-bold text-accent-600">
                          Q{idx + 1} • {q.topic || q.type || 'Technical'}
                        </span>
                        {idx < currentQuestionIdx && (
                          <CheckCircle2 size={13} className="text-emerald-500" />
                        )}
                      </div>
                      <p className="line-clamp-2">{q.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* TAB 4: RESUME CONTEXT */}
              {activeSideTab === 'context' && (
                <div className="space-y-3">
                  <div className="p-3 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] space-y-1">
                    <span className="text-[10px] font-bold text-[#6B6B6B] uppercase">Interviewer</span>
                    <div className="flex items-center gap-2.5 pt-1">
                      <img
                        src={selectedPersona.thumbnail || selectedPersona.avatar}
                        alt={selectedPersona.name}
                        className="w-11 h-7 rounded-md object-cover object-top border border-[#E5E5E5]"
                      />
                      <div>
                        <h4 className="text-xs font-bold text-[#1D1D1D]">{selectedPersona.name}</h4>
                        <p className="text-[10px] text-[#6B6B6B]">{selectedPersona.role}</p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5] space-y-1">
                    <span className="text-[10px] font-bold text-[#6B6B6B] uppercase">Candidate Profile</span>
                    <h4 className="text-xs font-bold text-[#1D1D1D]">{user?.name || 'Candidate'}</h4>
                    <p className="text-[11px] text-[#6B6B6B]">Target: {targetRole} ({difficulty})</p>
                  </div>

                  {!hasLiveVideoStream && (
                    <div className="p-3 bg-[#FBF5EC] border border-[#B98542]/25 rounded-xl text-[11px] text-[#1D1D1D] space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <Key size={12} className="text-[#B98542] shrink-0" />
                        <span>Practice Simulation Mode</span>
                      </p>
                      <p className="leading-relaxed">
                        Showing a static photorealistic portrait with browser voice audio (no faked lip sync). Configure <code className="font-mono">TAVUS_API_KEY</code> or <code className="font-mono">LIVEAVATAR_API_KEY</code> in <code className="font-mono">server/.env</code> to enable real-time talking AI video.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── End Interview Confirmation Modal ── */}
      <Modal
        isOpen={showEndModal}
        onClose={() => setShowEndModal(false)}
        title="Conclude AI Video Interview?"
      >
        <div className="space-y-4 font-sans">
          <p className="text-xs text-[#6B6B6B] leading-relaxed">
            Are you sure you want to end this interview session? Your answered questions, transcript,
            and conversational evaluation scores will be recorded to your dashboard.
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowEndModal(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleEndInterview}
              className="bg-[#B94A48] hover:bg-rose-700 text-white text-xs font-semibold"
            >
              End Interview & View Dashboard
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Settings Modal ── */}
      <Modal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        title="Audio & Video Settings"
      >
        <div className="space-y-4 font-sans text-xs">
          <div>
            <label className="block font-semibold text-[#1D1D1D] mb-1">Camera Status</label>
            <div className="flex items-center justify-between p-2.5 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5]">
              <span>{isCameraActive ? 'Active' : 'Off'}</span>
              <Button size="sm" variant="outline" onClick={handleToggleCamera}>
                {isCameraActive ? 'Turn Off' : 'Turn On'}
              </Button>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#1D1D1D] mb-1">Microphone Status</label>
            <div className="flex items-center justify-between p-2.5 bg-[#F7F6F2] rounded-xl border border-[#E5E5E5]">
              <span>{isMicMuted ? 'Muted' : 'Active'}</span>
              <Button size="sm" variant="outline" onClick={handleToggleMic}>
                {isMicMuted ? 'Unmute' : 'Mute'}
              </Button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button size="sm" onClick={() => setShowSettingsModal(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function HandIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0" />
      <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2" />
      <path d="M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  );
}
