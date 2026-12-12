import { useState } from 'react';
import { Sparkles, Check, ArrowRight, Target, Briefcase, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { analyticsApi } from '@/services/interview.api';
import type { InterviewType } from '@/types';
import toast from 'react-hot-toast';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Python Developer',
  'Java Developer',
  'Custom Role',
];

const INTERVIEW_TYPES: { type: InterviewType; label: string; desc: string }[] = [
  { type: 'technical', label: 'Technical & Architecture', desc: 'Framework internals, algorithms, and system design' },
  { type: 'behavioral', label: 'Behavioral & Leadership', desc: 'Conflict resolution, STAR stories, and team collaboration' },
  { type: 'mixed', label: 'Mixed Evaluation Round', desc: 'Balanced combination of technical questions and culture fit' },
];

const DAILY_GOALS = [
  { questions: 3, label: '3 questions/day (~15 mins) • Balanced' },
  { questions: 5, label: '5 questions/day (~30 mins) • Recommended' },
  { questions: 8, label: '8 questions/day (~45 mins) • Intensive Sprint' },
];

export function OnboardingModal({ isOpen, onClose }: OnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [targetRole, setTargetRole] = useState('Frontend Developer');
  const [customRole, setCustomRole] = useState('');
  const [preferredType, setPreferredType] = useState<InterviewType>('technical');
  const [dailyGoalChoice, setDailyGoalChoice] = useState(5);

  if (!isOpen) return null;

  const handleFinish = async () => {
    const finalRole = targetRole === 'Custom Role' && customRole.trim() ? customRole.trim() : targetRole;
    try {
      await analyticsApi.updateProgress({
        targetRole: finalRole,
        preferredInterviewType: preferredType,
        practiceGoal: {
          targetQuestions: dailyGoalChoice,
          targetMinutes: dailyGoalChoice * 6,
        },
      });
      toast.success(`Preparation profile saved for ${finalRole}.`);
    } catch {
      toast.error('Could not save onboarding preferences.');
    }
    onClose();
  };

  const handleSkip = () => {
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D1D1D]/40 backdrop-blur-xs font-sans text-[#1D1D1D]">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-[#E5E5E5] shadow-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-[#E5E5E5] bg-[#F7F6F2] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#F1F0EC] text-[#1D1D1D] flex items-center justify-center border border-[#E5E5E5]">
              <Sparkles size={17} />
            </div>
            <div>
              <h3 className="font-serif font-medium text-base text-[#1D1D1D]">
                Personalize Your Practice Path
              </h3>
              <p className="text-xs text-[#6B6B6B]">Step {step} of 3 • Takes under 1 minute</p>
            </div>
          </div>
          <button
            onClick={handleSkip}
            className="text-xs font-medium text-[#6B6B6B] hover:text-[#1D1D1D]"
          >
            Skip
          </button>
        </div>

        {/* Step Indicator */}
        <div className="w-full bg-[#F1F0EC] h-1">
          <div
            className="bg-[#A5AD91] h-1 transition-all duration-300"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>

        {/* Body Content */}
        <div className="p-6 space-y-4">
          {/* Step 1: Target Role */}
          {step === 1 && (
            <div className="space-y-3">
              <div>
                <h4 className="font-medium text-sm text-[#1D1D1D] flex items-center gap-1.5">
                  <Briefcase size={16} className="text-[#1D1D1D]" />
                  What role are you currently preparing for?
                </h4>
                <p className="text-xs text-[#6B6B6B] mt-0.5">
                  We will prioritize interview questions and roadmap topics for this specialty.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                {ROLES.map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setTargetRole(role)}
                    className={`p-3 rounded-xl border text-left text-xs font-medium transition-all ${
                      targetRole === role
                        ? 'border-[#1D1D1D] bg-[#F5F6F1] text-[#1D1D1D] ring-1 ring-[#A5AD91]'
                        : 'border-[#E5E5E5] hover:border-[#D4D4D4] text-[#1D1D1D] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span>{role}</span>
                      {targetRole === role && <Check size={14} className="text-[#477A55]" />}
                    </div>
                  </button>
                ))}
              </div>

              {targetRole === 'Custom Role' && (
                <div className="pt-1">
                  <input
                    type="text"
                    value={customRole}
                    onChange={(e) => setCustomRole(e.target.value)}
                    placeholder="Enter custom title (e.g. iOS Engineer, DevOps)"
                    className="w-full text-xs p-2.5 rounded-lg border border-[#E5E5E5] bg-white text-[#1D1D1D] focus:outline-none focus:ring-1 focus:ring-[#1D1D1D]"
                  />
                </div>
              )}
            </div>
          )}

          {/* Step 2: Preferred Interview Style */}
          {step === 2 && (
            <div className="space-y-3">
              <div>
                <h4 className="font-medium text-sm text-[#1D1D1D] flex items-center gap-1.5">
                  <MessageSquare size={16} className="text-[#1D1D1D]" />
                  What type of rounds do you want to train first?
                </h4>
                <p className="text-xs text-[#6B6B6B] mt-0.5">
                  You can change this anytime before every practice round.
                </p>
              </div>

              <div className="space-y-2 pt-1">
                {INTERVIEW_TYPES.map((t) => (
                  <button
                    key={t.type}
                    type="button"
                    onClick={() => setPreferredType(t.type)}
                    className={`w-full p-3 rounded-xl border text-left text-xs transition-all ${
                      preferredType === t.type
                        ? 'border-[#1D1D1D] bg-[#F5F6F1] text-[#1D1D1D] ring-1 ring-[#A5AD91]'
                        : 'border-[#E5E5E5] hover:border-[#D4D4D4] text-[#1D1D1D] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between font-medium">
                      <span>{t.label}</span>
                      {preferredType === t.type && <Check size={14} className="text-[#477A55]" />}
                    </div>
                    <p className="text-[11px] text-[#6B6B6B] mt-0.5 font-normal">
                      {t.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Step 3: Daily Practice Commitment */}
          {step === 3 && (
            <div className="space-y-3">
              <div>
                <h4 className="font-medium text-sm text-[#1D1D1D] flex items-center gap-1.5">
                  <Target size={16} className="text-[#1D1D1D]" />
                  Set a daily practice goal
                </h4>
                <p className="text-xs text-[#6B6B6B] mt-0.5">
                  Consistent small sessions lead to highest interview retention and confidence.
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                {DAILY_GOALS.map((g) => (
                  <button
                    key={g.questions}
                    type="button"
                    onClick={() => setDailyGoalChoice(g.questions)}
                    className={`w-full p-3.5 rounded-xl border text-left text-xs font-medium transition-all ${
                      dailyGoalChoice === g.questions
                        ? 'border-[#1D1D1D] bg-[#F5F6F1] text-[#1D1D1D] ring-1 ring-[#A5AD91]'
                        : 'border-[#E5E5E5] hover:border-[#D4D4D4] text-[#1D1D1D] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span>{g.label}</span>
                      {dailyGoalChoice === g.questions && <Check size={15} className="text-[#477A55]" />}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#E5E5E5] bg-[#F7F6F2] flex items-center justify-between">
          {step > 1 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStep((prev) => (prev - 1) as any)}
            >
              Back
            </Button>
          ) : (
            <button
              onClick={handleSkip}
              className="text-xs font-medium text-[#6B6B6B] hover:text-[#1D1D1D]"
            >
              Set up later
            </button>
          )}

          {step < 3 ? (
            <Button
              size="sm"
              onClick={() => setStep((prev) => (prev + 1) as any)}
              rightIcon={<ArrowRight size={14} />}
            >
              Continue
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={handleFinish}
              rightIcon={<Check size={14} />}
            >
              Complete Setup
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
