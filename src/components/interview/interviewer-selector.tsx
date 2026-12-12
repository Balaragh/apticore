import { useState } from 'react';
import { Check, Briefcase, Users } from 'lucide-react';
import {
  INTERVIEWER_PERSONAS,
  type InterviewerGender,
  type InterviewerPersona,
} from '@/lib/personas';

interface InterviewerSelectorProps {
  selectedId: string;
  onSelect: (persona: InterviewerPersona) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function InterviewerSelector({
  selectedId,
  onSelect,
  title = 'Select Your Corporate Interviewer',
  subtitle = 'Choose a male or female interviewer profile tailored to your target round and style.',
  compact = false,
}: InterviewerSelectorProps) {
  const [genderFilter, setGenderFilter] = useState<'all' | InterviewerGender>('all');

  const filteredPersonas =
    genderFilter === 'all'
      ? INTERVIEWER_PERSONAS
      : INTERVIEWER_PERSONAS.filter((p) => p.gender === genderFilter);

  const selectedPersona =
    INTERVIEWER_PERSONAS.find((p) => p.id === selectedId) || INTERVIEWER_PERSONAS[0];

  return (
    <div className="space-y-4">
      {/* Header & Gender Filter Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
            <Users size={16} className="text-accent-600" />
            <span>{title}</span>
          </h3>
          {subtitle && (
            <p className="text-xs text-[#6B6B6B] mt-0.5">{subtitle}</p>
          )}
        </div>

        <div
          className="inline-flex items-center p-1 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] self-start sm:self-auto"
          role="group"
          aria-label="Filter interviewers by gender"
        >
          {(
            [
              { id: 'all', label: `All (${INTERVIEWER_PERSONAS.length})` },
              {
                id: 'female',
                label: `Female (${INTERVIEWER_PERSONAS.filter((p) => p.gender === 'female').length})`,
              },
              {
                id: 'male',
                label: `Male (${INTERVIEWER_PERSONAS.filter((p) => p.gender === 'male').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setGenderFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                genderFilter === tab.id
                  ? 'bg-white text-accent-700 shadow-xs border border-[#E5E5E5]'
                  : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Responsive Interviewer Profile Grid */}
      <div
        className={`grid gap-3 ${
          compact
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        {filteredPersonas.map((persona) => {
          const isSelected = selectedPersona.id === persona.id;

          return (
            <button
              key={persona.id}
              type="button"
              onClick={() => onSelect(persona)}
              aria-pressed={isSelected}
              className={`group text-left rounded-2xl border overflow-hidden transition-all bg-white flex flex-col ${
                isSelected
                  ? 'border-accent-600 ring-2 ring-accent-600/20 shadow-sm'
                  : 'border-[#E5E5E5] hover:border-[#D4D4D4] hover:shadow-xs'
              }`}
            >
              {/* 16:9 Webcam-Framed Photorealistic Portrait */}
              <div className="relative w-full aspect-video bg-[#F1F0EC] overflow-hidden">
                <img
                  src={persona.thumbnail || persona.avatar}
                  alt={`${persona.name} — ${persona.role}`}
                  decoding="async"
                  className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                />

                {/* Selected Check Indicator */}
                {isSelected && (
                  <span className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-accent-600 text-white flex items-center justify-center shadow-sm">
                    <Check size={14} strokeWidth={2.5} />
                  </span>
                )}

                {/* Subtle Corporate Style Tag */}
                <span className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-md bg-white/95 backdrop-blur-xs border border-[#E5E5E5] text-[10px] font-semibold text-[#1D1D1D] shadow-2xs">
                  {persona.style}
                </span>
              </div>

              {/* Profile Details */}
              <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-[#1D1D1D] truncate">
                      {persona.name}
                    </h4>
                    <span className="text-[10px] font-medium text-[#6B6B6B] capitalize shrink-0">
                      {persona.gender}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-accent-600 mt-0.5 truncate">
                    {persona.role}
                  </p>
                  <p className="text-[11px] text-[#6B6B6B] flex items-center gap-1 mt-0.5 truncate">
                    <Briefcase size={11} className="shrink-0 text-[#929292]" />
                    <span>{persona.company}</span>
                  </p>
                </div>

                {!compact && (
                  <p className="text-[11px] text-[#6B6B6B] leading-relaxed line-clamp-2">
                    {persona.intro}
                  </p>
                )}

                <div className="flex flex-wrap gap-1 pt-1">
                  {persona.focusAreas.slice(0, 2).map((area) => (
                    <span
                      key={area}
                      className="px-2 py-0.5 rounded-md bg-[#F7F6F2] border border-[#E5E5E5] text-[10px] font-medium text-[#6B6B6B]"
                    >
                      {area}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Interviewer Summary Strip */}
      <div className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={selectedPersona.thumbnail || selectedPersona.avatar}
            alt={selectedPersona.name}
            className="w-12 h-8 rounded-lg object-cover object-top border border-[#E5E5E5] shrink-0"
          />
          <div className="min-w-0">
            <p className="font-bold text-[#1D1D1D] truncate">
              Selected Interviewer: {selectedPersona.name}
            </p>
            <p className="text-[11px] text-[#6B6B6B] truncate">
              {selectedPersona.role} • {selectedPersona.company} • {selectedPersona.style}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-accent-700 bg-accent-50 border border-accent-200 px-2.5 py-1 rounded-lg self-start sm:self-auto shrink-0">
          Ready for Interview Call
        </span>
      </div>
    </div>
  );
}
