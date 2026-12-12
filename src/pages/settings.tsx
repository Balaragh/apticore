import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Settings,
  User,
  Bell,
  Shield,
  Key,
  CheckCircle2,
  Save,
  Download,
  Languages,
  Volume2,
  VolumeX,
  Play,
  Mic,
  Gauge,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import { useLanguage } from '@/contexts/language-context';
import { useVoice } from '@/contexts/voice-context';
import { LanguageSelector } from '@/components/ui/language-selector';
import { analyticsApi } from '@/services/interview.api';
import type { InterviewType } from '@/types';
import toast from 'react-hot-toast';

export default function SettingsPage() {
  const { user, updateProfile, changePassword } = useAuth();
  const { language, t } = useLanguage();
  const {
    voiceEnabled,
    setVoiceEnabled,
    speechRate,
    setSpeechRate,
    isMuted,
    toggleMute,
    speak,
    stop,
    micPermission,
    requestMicPermission,
  } = useVoice();

  const [activeTab, setActiveTab] = useState<'profile' | 'languageVoice' | 'preferences' | 'security'>('languageVoice');

  // Profile form state synced from authenticated user
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [targetRole, setTargetRole] = useState(user?.targetJobRoles?.[0] || '');
  const [bio, setBio] = useState(user?.profile?.bio || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Training preferences state synced from MongoDB PracticeProgress
  const [trainingRole, setTrainingRole] = useState('');
  const [trainingType, setTrainingType] = useState<InterviewType>('technical');
  const [dailyGoalCount, setDailyGoalCount] = useState(5);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);

  // Security password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setEmail(user.email || '');
      if (user.targetJobRoles?.length) {
        setTargetRole(user.targetJobRoles[0]);
      }
      if (user.profile?.bio !== undefined) {
        setBio(user.profile.bio);
      }
    }
  }, [user]);

  useEffect(() => {
    let isMounted = true;
    analyticsApi
      .getProgress()
      .then((p) => {
        if (!isMounted || !p) return;
        if (p.targetRole) setTrainingRole(p.targetRole);
        if (p.preferredInterviewType) setTrainingType(p.preferredInterviewType);
        if (p.practiceGoal?.targetQuestions) setDailyGoalCount(p.practiceGoal.targetQuestions);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || name.trim().length < 2) {
      toast.error('Name must be at least 2 characters long');
      return;
    }

    try {
      setIsSavingProfile(true);
      await updateProfile({
        name: name.trim(),
        targetJobRoles: targetRole.trim() ? [targetRole.trim()] : [],
        profile: { bio: bio.trim() },
      });
      if (targetRole.trim()) {
        await analyticsApi.updateProgress({ targetRole: targetRole.trim() }).catch(() => {});
      }
      toast.success('Profile updated securely!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSavePreferences = async () => {
    setIsSavingPrefs(true);
    try {
      await analyticsApi.updateProgress({
        targetRole: trainingRole.trim(),
        preferredInterviewType: trainingType,
        practiceGoal: {
          targetQuestions: dailyGoalCount,
          targetMinutes: dailyGoalCount * 7,
        },
      });
      toast.success('Training goals saved to your account.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save preferences');
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Current password is required');
      return;
    }
    if (!newPassword || newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      toast.error('New password must be at least 8 characters and include 1 uppercase letter and 1 number');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    try {
      setIsChangingPassword(true);
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated! All other active sessions have been signed out.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleTestVoice = () => {
    stop();
    const sampleGreeting = t('voice.friendlyGreeting');
    speak(sampleGreeting, language);
  };

  const handleExportData = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(
      JSON.stringify({ user, exportedAt: new Date().toISOString() }, null, 2)
    );
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', 'apticore_user_data.json');
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    toast.success('User data exported as JSON!');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-accent-600/10 text-accent-600 border border-accent-600/20">
            {t('settings.title')}
          </span>
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] flex items-center gap-2 mt-1 tracking-tight">
          <Settings className="text-accent-600" size={24} />
          {t('settings.title')}
        </h1>
        <p className="text-[#6B6B6B] text-sm mt-0.5">
          {t('settings.subtitle')}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E5E5E5] pb-2 overflow-x-auto">
        {[
          { id: 'languageVoice', label: t('settings.languageTab'), icon: Languages },
          { id: 'profile', label: t('settings.profileTab'), icon: User },
          { id: 'preferences', label: 'Training Goals', icon: Bell },
          { id: 'security', label: t('settings.securityTab'), icon: Shield },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-accent-600 text-white shadow-xs'
                : 'text-[#6B6B6B] hover:bg-white hover:text-[#1D1D1D]'
            }`}
          >
            <tab.icon size={15} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content: Language & Voice */}
      {activeTab === 'languageVoice' && (
        <div className="space-y-6">
          {/* Language Selection Card */}
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
            <CardHeader className="p-0 pb-3">
              <CardTitle className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
                <Languages size={18} className="text-accent-600" />
                {t('settings.languageSelectLabel')}
              </CardTitle>
            </CardHeader>

            <p className="text-xs text-[#6B6B6B] mb-4">
              {t('settings.languageHelp')}
            </p>

            <LanguageSelector variant="cards" />
          </Card>

          {/* Friendly AI Voice Settings Card */}
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs space-y-5">
            <CardHeader className="p-0 pb-1">
              <CardTitle className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
                <Volume2 size={18} className="text-accent-600" />
                {t('settings.voiceSectionTitle')}
              </CardTitle>
            </CardHeader>

            {/* Toggle Narration */}
            <div className="flex items-center justify-between pb-4 border-b border-[#E5E5E5]">
              <div>
                <h4 className="text-xs font-bold text-[#1D1D1D]">
                  {t('settings.voiceEnabledLabel')}
                </h4>
                <p className="text-[11px] text-[#6B6B6B] max-w-md">
                  {t('settings.voiceEnabledHelp')}
                </p>
              </div>
              <input
                type="checkbox"
                checked={voiceEnabled}
                onChange={(e) => setVoiceEnabled(e.target.checked)}
                className="w-4 h-4 rounded text-accent-600 accent-accent-600"
              />
            </div>

            {/* Speed Control */}
            <div className="space-y-2 pb-4 border-b border-[#E5E5E5]">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#1D1D1D] flex items-center gap-1.5">
                  <Gauge size={14} className="text-accent-600" />
                  {t('settings.voiceSpeedLabel')}
                </label>
                <span className="text-xs font-mono font-bold text-accent-700 bg-accent-50 px-2 py-0.5 rounded">
                  {speechRate}x
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { rate: 0.8, label: t('settings.speedSlow') },
                  { rate: 1.0, label: t('settings.speedNormal') },
                  { rate: 1.2, label: t('settings.speedFast') },
                ].map((s) => (
                  <button
                    key={s.rate}
                    type="button"
                    onClick={() => setSpeechRate(s.rate)}
                    className={`p-2.5 rounded-xl border text-xs font-semibold text-center transition-all ${
                      speechRate === s.rate
                        ? 'border-[#1D1D1D] bg-[#F5F6F1] text-[#1D1D1D] font-medium ring-1 ring-[#A5AD91]'
                        : 'border-[#E5E5E5] bg-white text-[#6B6B6B] hover:bg-[#F7F6F2]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Audio Testing & Microphone Permission Status */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Test Voice Sample */}
              <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-2">
                <span className="text-xs font-bold text-[#1D1D1D] block">
                  Auditory Voice Preview
                </span>
                <p className="text-[11px] text-[#6B6B6B]">
                  Listen to the warm, natural cadence in your selected language.
                </p>
                <Button
                  size="sm"
                  onClick={handleTestVoice}
                  leftIcon={<Play size={14} />}
                  className="bg-accent-600 hover:bg-accent-700 text-white text-xs w-full"
                >
                  {t('settings.testVoiceButton')}
                </Button>
              </div>

              {/* Microphone Permission Status */}
              <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#1D1D1D]">
                    Microphone Input Check
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      micPermission === 'granted'
                        ? 'bg-success-600/10 text-success-600 border border-success-600/20'
                        : micPermission === 'denied'
                        ? 'bg-error-600/10 text-error-600 border border-error-600/20'
                        : 'bg-warning-600/10 text-warning-600 border border-warning-600/20'
                    }`}
                  >
                    {micPermission.toUpperCase()}
                  </span>
                </div>
                <p className="text-[11px] text-[#6B6B6B]">
                  Verify browser speech recognition permission for hands-free dictation.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={requestMicPermission}
                  leftIcon={<Mic size={14} />}
                  className="bg-white hover:bg-[#F7F6F2] text-[#1D1D1D] border-[#E5E5E5] text-xs w-full"
                >
                  Test Microphone Access
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Tab Content: Profile */}
      {activeTab === 'profile' && (
        <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="text-sm font-bold text-[#1D1D1D]">{t('settings.profileTab')}</CardTitle>
          </CardHeader>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex items-center gap-4 pb-4 border-b border-[#E5E5E5]">
              <div className="w-16 h-16 rounded-2xl bg-accent-600 text-white flex items-center justify-center font-bold text-2xl shadow-xs">
                {(name || user?.name || 'U').charAt(0).toUpperCase()}
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#1D1D1D]">{name || user?.name}</h4>
                <p className="text-xs text-[#6B6B6B]">{email}</p>
                {user?.isEmailVerified ? (
                  <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-success-600 bg-success-600/10 px-2 py-0.5 rounded-full border border-success-600/20">
                    <CheckCircle2 size={12} /> Verified Account
                  </span>
                ) : (
                  <Link
                    to="/verify-email?status=pending"
                    className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium text-[#B98542] bg-[#FBF5EC] px-2 py-0.5 rounded-full border border-[#B98542]/25 hover:bg-[#F5E9D6]"
                  >
                    <AlertCircle size={12} /> Email Verification Pending — Verify Now
                  </Link>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                  {t('auth.nameLabel')}
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                  {t('auth.emailLabel')}
                </label>
                <Input
                  type="email"
                  value={email}
                  readOnly
                  disabled
                  className="text-xs bg-[#F7F6F2] border-[#E5E5E5] text-[#6B6B6B] cursor-not-allowed"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Target Job Role
              </label>
              <Input
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Senior Frontend Developer"
                className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Professional Bio / Goal Statement
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                className="w-full p-3 rounded-xl border border-[#E5E5E5] bg-white text-xs text-[#1D1D1D] focus:outline-none focus:ring-2 focus:ring-accent-600 leading-relaxed resize-none"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <Button type="submit" size="sm" isLoading={isSavingProfile} leftIcon={<Save size={15} />} className="bg-accent-600 hover:bg-accent-700 text-white text-xs">
                {t('common.save')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Tab Content: Preferences */}
      {activeTab === 'preferences' && (
        <div className="space-y-6">
          <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-sm font-bold text-[#1D1D1D]">Training Goals & Target Alignment</CardTitle>
            </CardHeader>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                  Primary Interview Focus
                </label>
                <select
                  value={trainingRole}
                  onChange={(e) => setTrainingRole(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-[#E5E5E5] bg-white text-xs text-[#1D1D1D] focus:outline-none focus:ring-2 focus:ring-accent-600"
                >
                  <option value="">Select primary interview track</option>
                  <option value="Frontend Developer">Frontend Developer (React, TypeScript)</option>
                  <option value="Backend Developer">Backend Developer (Node.js, Express, DBs)</option>
                  <option value="Full Stack Developer">Full Stack Developer (MERN Stack)</option>
                  <option value="Python Developer">Python Developer (FastAPI, Django, Algorithms)</option>
                  <option value="Java Developer">Java Developer (Spring Boot, Microservices)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                  Preferred Question Format
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'technical', label: 'Technical' },
                    { id: 'behavioral', label: 'Behavioral' },
                    { id: 'system-design', label: 'System Design' },
                    { id: 'mixed', label: 'Mixed Practice' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTrainingType(f.id as any)}
                      className={`p-2.5 rounded-xl border text-xs font-semibold transition-all ${
                        trainingType === f.id
                          ? 'border-[#1D1D1D] bg-[#F5F6F1] text-[#1D1D1D] font-medium ring-1 ring-[#A5AD91]'
                          : 'border-[#E5E5E5] bg-white text-[#6B6B6B] hover:bg-[#F7F6F2]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-[#1D1D1D]">
                    Daily Practice Goal: {dailyGoalCount} Questions (~{dailyGoalCount * 7} mins)
                  </label>
                </div>
                <input
                  type="range"
                  min="3"
                  max="15"
                  step="1"
                  value={dailyGoalCount}
                  onChange={(e) => setDailyGoalCount(Number(e.target.value))}
                  className="w-full accent-accent-600"
                />
              </div>

              <div className="pt-2 flex justify-end">
                <Button size="sm" isLoading={isSavingPrefs} onClick={handleSavePreferences} leftIcon={<Save size={15} />} className="text-xs">
                  {t('settings.saveSettings')}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Tab Content: Security */}
      {activeTab === 'security' && (
        <Card padding="lg" className="bg-white border-[#E5E5E5] shadow-xs space-y-6">
          <CardHeader className="p-0 pb-3">
            <CardTitle className="text-sm font-bold text-[#1D1D1D] flex items-center gap-2">
              <Key size={16} className="text-accent-600" />
              Change Account Password
            </CardTitle>
          </CardHeader>

          <form onSubmit={handleChangePassword} className="space-y-4 max-w-lg">
            <div>
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Current Password
              </label>
              <Input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                New Secure Password
              </label>
              <Input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#1D1D1D] block mb-1">
                Confirm New Password
              </label>
              <Input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]"
              />
            </div>

            <Button type="submit" size="sm" isLoading={isChangingPassword} className="bg-accent-600 hover:bg-accent-700 text-white text-xs">
              Update Password
            </Button>
          </form>

          <div className="pt-4 border-t border-[#E5E5E5] flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold text-[#1D1D1D]">Export Personal Candidate Data</h4>
              <p className="text-[11px] text-[#6B6B6B]">Download all past interview responses, ATS audits, and scores in JSON format.</p>
            </div>
            <Button variant="outline" size="sm" onClick={handleExportData} leftIcon={<Download size={14} />} className="text-xs bg-white border-[#E5E5E5] text-[#1D1D1D]">
              Export JSON
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
