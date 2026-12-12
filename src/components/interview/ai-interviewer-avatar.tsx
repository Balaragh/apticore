import type { ReactNode } from 'react';
import { Volume2, VolumeX, Video, ShieldCheck, Mic, Sparkles } from 'lucide-react';
import { getPersonaById, type InterviewerPersona } from '@/lib/personas';

export interface AIInterviewerAvatarProps {
  persona?:
    | InterviewerPersona
    | {
        id: string;
        name: string;
        role: string;
        company: string;
        style?: string;
        avatar?: string;
        gender?: 'female' | 'male';
      };
  /** True when TTS audio or live video avatar is currently delivering speech */
  isSpeaking: boolean;
  /** True when the conversational AI is evaluating the candidate's answer */
  isThinking?: boolean;
  /** True only when a real-time lip-synced video provider (Tavus/LiveAvatar/HeyGen) is actively streaming */
  isLiveVideoStream?: boolean;
  /** True when the candidate pauses the live session */
  isPaused?: boolean;
  /** Explicit label when in Practice Simulation fallback or Live AI Video mode */
  modeLabel?: string;
  onToggleVoice?: () => void;
  isVoiceMuted?: boolean;
  topic?: string;
  subtitle?: string;
  showSubtitle?: boolean;
  /** Optional live video/iframe node when HeyGen WebRTC or Tavus Daily stream is connected */
  liveMediaSlot?: ReactNode;
  /** Optional overlays (e.g. candidate PiP window) placed inside the video stage */
  children?: ReactNode;
  className?: string;
}

export function AIInterviewerAvatar({
  persona,
  isSpeaking,
  isThinking = false,
  isLiveVideoStream = false,
  isPaused = false,
  modeLabel,
  onToggleVoice,
  isVoiceMuted = false,
  topic,
  subtitle,
  showSubtitle = false,
  liveMediaSlot,
  children,
  className = '',
}: AIInterviewerAvatarProps) {
  const resolvedPersona = getPersonaById(persona?.id);
  const personaName = persona?.name || resolvedPersona.name;
  const personaRole = persona?.role || resolvedPersona.role;
  const personaCompany = persona?.company || resolvedPersona.company;
  const portraitSrc = persona?.avatar || resolvedPersona.avatar;

  return (
    <div
      className={`isolate relative w-full h-full min-h-[280px] rounded-2xl overflow-hidden bg-white border border-[#E5E5E5] shadow-sm flex flex-col justify-between ${className}`}
    >
      {/* ── Top Corporate Call Header Bar ── */}
      <div className="relative z-20 px-3.5 sm:px-4 py-2.5 bg-white border-b border-[#E5E5E5] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
              isLiveVideoStream
                ? 'bg-[#EEF5F0] border-[#477A55]/25 text-[#477A55]'
                : 'bg-[#F7F6F2] border-[#E5E5E5] text-[#1D1D1D]'
            }`}
          >
            <Video size={13} className={`${isLiveVideoStream ? 'text-[#477A55]' : 'text-accent-600'} shrink-0`} />
            <span className="truncate">
              {modeLabel || (isLiveVideoStream ? 'Live Talking AI Video' : 'Practice Simulation')}
            </span>
          </span>

          {topic && (
            <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full bg-accent-50 border border-accent-200 text-[11px] font-medium text-accent-700 truncate max-w-[200px]">
              {topic}
            </span>
          )}
        </div>

        {/* Honest Audio / Session Status Indicator */}
        <div className="flex items-center gap-2">
          {isPaused ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FBF5EC] border border-[#B98542]/25 text-[11px] font-semibold text-[#8F652D]">
              <span>Paused</span>
            </div>
          ) : isThinking ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-50 border border-accent-200 text-[11px] font-semibold text-accent-700">
              <Sparkles size={12} className="animate-spin shrink-0" />
              <span>Evaluating Response...</span>
            </div>
          ) : isSpeaking ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF5F0] border border-[#477A55]/25 text-[11px] font-semibold text-[#477A55]">
              <div className="flex items-center gap-0.5 h-3" aria-hidden="true">
                <span className="w-0.5 bg-[#477A55] rounded-full h-2 animate-pulse" />
                <span
                  className="w-0.5 bg-[#477A55] rounded-full h-3 animate-pulse"
                  style={{ animationDelay: '150ms' }}
                />
                <span
                  className="w-0.5 bg-[#477A55] rounded-full h-2 animate-pulse"
                  style={{ animationDelay: '300ms' }}
                />
              </div>
              <span>
                {isLiveVideoStream ? 'Interviewer Speaking' : 'Voice Audio Playing'}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F7F6F2] border border-[#E5E5E5] text-[11px] font-medium text-[#6B6B6B]">
              <Mic size={12} className="text-accent-600 shrink-0" />
              <span>Listening to Candidate</span>
            </div>
          )}

          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              className={`p-1.5 rounded-lg border transition-colors ${
                isVoiceMuted
                  ? 'bg-[#FBF0F0] border-[#B94A48]/25 text-[#B94A48]'
                  : 'bg-[#F7F6F2] border-[#E5E5E5] text-[#6B6B6B] hover:text-[#1D1D1D] hover:bg-[#F1F0EC]'
              }`}
              title={isVoiceMuted ? 'Unmute interviewer voice' : 'Mute interviewer voice'}
              aria-label={isVoiceMuted ? 'Unmute interviewer voice' : 'Mute interviewer voice'}
            >
              {isVoiceMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          )}
        </div>
      </div>

      {/* ── Main Google Meet-Style Video Viewport ── */}
      <div className="relative flex-1 w-full bg-[#F1F0EC] overflow-hidden flex items-center justify-center">
        {liveMediaSlot ? (
          liveMediaSlot
        ) : (
          <img
            src={portraitSrc}
            alt={`${personaName}, ${personaRole}`}
            loading="eager"
            decoding="async"
            className="w-full h-full object-cover object-top select-none"
          />
        )}

        {/* Subtle bottom gradient solely for legible nameplate & captions */}
        <div
          className="absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-[#1D1D1D]/75 via-[#1D1D1D]/30 to-transparent pointer-events-none"
          aria-hidden="true"
        />

        {/* Google Meet-style Nameplate (Bottom-Left) */}
        <div className="absolute bottom-3 left-3 z-20 max-w-[calc(100%-8.5rem)] sm:max-w-md">
          <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#1D1D1D]/75 backdrop-blur-md border border-white/15 text-white shadow-sm max-w-full">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isSpeaking ? 'bg-[#A5AD91]' : 'bg-[#929292]'
              }`}
            />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold leading-tight truncate">
                {personaName}
              </p>
              <p className="text-[10px] sm:text-[11px] text-[#E5E5E5] leading-tight truncate">
                {personaRole} • {personaCompany}
              </p>
            </div>
          </div>
        </div>

        {/* Desktop Live Captions Overlay (inside video frame, never covers face) */}
        {showSubtitle && subtitle && (
          <div className="hidden sm:block absolute bottom-16 left-3 right-56 z-20">
            <div className="bg-[#1D1D1D]/80 backdrop-blur-md px-3.5 py-2.5 rounded-xl border border-white/15 text-xs text-white shadow-lg leading-relaxed max-h-24 overflow-y-auto">
              <span className="text-accent-300 font-semibold mr-1.5">
                {personaName}:
              </span>
              <span>{subtitle}</span>
            </div>
          </div>
        )}

        {/* Optional PiP or Connecting/Error Overlays */}
        {children}
      </div>

      {/* Mobile Live Captions Strip (placed cleanly below video portrait so face stays unobstructed) */}
      {showSubtitle && subtitle && (
        <div className="sm:hidden px-3.5 py-2.5 bg-[#F7F6F2] border-t border-[#E5E5E5] text-xs text-[#1D1D1D] leading-relaxed">
          <span className="text-accent-700 font-bold mr-1.5">{personaName}:</span>
          <span>{subtitle}</span>
        </div>
      )}

      {/* ── Clean White Corporate Footer Strip ── */}
      <div className="relative z-20 px-3.5 sm:px-4 py-2 bg-white border-t border-[#E5E5E5] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B6B6B]">
        <div className="flex items-center gap-1.5">
          <ShieldCheck size={13} className="text-[#477A55] shrink-0" />
          <span>
            {isLiveVideoStream
              ? 'Real-time lip-synced video stream active'
              : 'Photorealistic interviewer portrait • Voice synthesis audio'}
          </span>
        </div>

        <span className="font-medium text-[#6B6B6B]">
          {resolvedPersona.style}
        </span>
      </div>
    </div>
  );
}
