import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  FileText, Upload, Sparkles, CheckCircle2, AlertTriangle, Trash2,
  RefreshCw, ChevronRight, Check, HelpCircle, Briefcase, Code2, GraduationCap, X
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { resumeApi, type ResumeAnalysis } from '@/services/resume.api';
import { useLanguage } from '@/contexts/language-context';
import toast from 'react-hot-toast';

const TARGET_ROLES = [
  'Full Stack Developer',
  'Frontend Developer',
  'Backend Developer',
  'Python Developer',
  'Java Developer',
  'Mobile Developer',
  'DevOps / Cloud Engineer',
  'Data Engineer',
];

const REWRITE_EXAMPLES = [
  {
    before: 'Worked on React application and fixed bugs.',
    after: 'Engineered responsive React 19 web application, refactoring state management to reduce render bottlenecks by 34% and improving Core Web Vitals to 96/100.',
    improvementReason: 'Quantifies architectural impact and includes performance metrics.',
  },
  {
    before: 'Created REST APIs for user registration and authentication.',
    after: 'Designed and deployed secure Node.js/Express REST APIs with JWT & bcrypt authentication, rate-limiting middleware, and 99.9% uptime across 10,000+ test requests.',
    improvementReason: 'Demonstrates security best practices and throughput scale.',
  },
  {
    before: 'Used Git and participated in agile meetings.',
    after: 'Led collaborative Git branching and CI/CD pull request reviews across a 5-engineer team, maintaining 100% test passing rate on automated test suites.',
    improvementReason: 'Emphasizes leadership, team collaboration, and code quality rigor.',
  },
];

export default function ResumePage() {
  const navigate = useNavigate();
  const { t, language } = useLanguage();

  // Data states from MongoDB backend
  const [resumes, setResumes] = useState<ResumeAnalysis[]>([]);
  const [activeResume, setActiveResume] = useState<ResumeAnalysis | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>('Full Stack Developer');

  // Loading & In-flight states
  const [isLoadingList, setIsLoadingList] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [isReanalyzing, setIsReanalyzing] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Dynamic checklist items stored per user in MongoDB when a resume exists
  const [doneChecklistIds, setDoneChecklistIds] = useState<string[]>([]);

  // Load user's saved resumes + persisted checklist state from MongoDB on mount
  useEffect(() => {
    let isMounted = true;

    async function fetchResumes() {
      setIsLoadingList(true);
      setErrorMessage(null);
      try {
        const [data, progressData] = await Promise.all([
          resumeApi.listResumes(),
          import('@/services/interview.api').then((m) => m.analyticsApi.getProgress().catch(() => null)),
        ]);
        if (isMounted) {
          setResumes(data);
          if (data.length > 0) {
            setActiveResume(data[0]);
            if (data[0].targetRole) {
              setSelectedRole(data[0].targetRole);
            }
          }
          if (progressData?.resumeChecklistDoneIds) {
            setDoneChecklistIds(progressData.resumeChecklistDoneIds);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          console.error('Failed to fetch resumes:', err);
          setErrorMessage(err.message || 'Unable to connect to backend to retrieve resumes.');
        }
      } finally {
        if (isMounted) {
          setIsLoadingList(false);
        }
      }
    }

    fetchResumes();

    return () => {
      isMounted = false;
    };
  }, []);

  // Handle genuine file drop & upload
  const onDrop = async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0 || isUploading) return;
    const file = acceptedFiles[0];

    // Enforce 5MB limit
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      toast.error('File size exceeds the 5MB limit. Please upload a smaller document.');
      return;
    }

    // Enforce PDF / DOCX extension
    const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (ext !== '.pdf' && ext !== '.docx') {
      toast.error('Unsupported document format. Only PDF and DOCX files are accepted.');
      return;
    }

    setIsUploading(true);
    setErrorMessage(null);
    const loadingToast = toast.loading(
      language === 'ta'
        ? `"${file.name}" பதிவேற்றப்பட்டு பகுப்பாய்வு செய்யப்படுகிறது...`
        : language === 'hi'
        ? `"${file.name}" अपलोड और विश्लेषण किया जा रहा है...`
        : `Uploading and analyzing "${file.name}" with ATS engine...`
    );

    try {
      const result = await resumeApi.uploadResume(file, selectedRole);
      toast.dismiss(loadingToast);
      toast.success(
        language === 'ta'
          ? 'Resume வெற்றிகரமாக பதிவேற்றப்பட்டு பகுப்பாய்வு செய்யப்பட்டது!'
          : language === 'hi'
          ? 'रिज्यूमे सफलतापूर्वक अपलोड और विश्लेषण किया गया!'
          : 'Resume uploaded and analyzed successfully!'
      );

      // Prepend newly analyzed resume to saved list
      setResumes((prev) => [result, ...prev.filter((r) => r.id !== result.id)]);
      setActiveResume(result);
      if (result.targetRole) {
        setSelectedRole(result.targetRole);
      }
    } catch (err: any) {
      toast.dismiss(loadingToast);
      const msg = err.message || 'Failed to upload and analyze resume.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsUploading(false);
    }
  };

  const onDropRejected = (fileRejections: any[]) => {
    if (fileRejections.length === 0) return;
    const rejection = fileRejections[0];
    const errors = rejection.errors || [];
    const hasSizeError = errors.some((e: any) => e.code === 'file-too-large');
    const hasTypeError = errors.some((e: any) => e.code === 'file-invalid-type');

    if (hasSizeError) {
      toast.error('File size exceeds the 5MB limit. Please upload a smaller document.');
    } else if (hasTypeError) {
      toast.error('Unsupported file format. Please upload a PDF or DOCX document.');
    } else {
      toast.error(errors[0]?.message || 'File upload rejected.');
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    },
    maxSize: 5 * 1024 * 1024,
    maxFiles: 1,
    disabled: isUploading || isReanalyzing,
  });

  // Re-analyze active resume against target role
  const handleReanalyze = async () => {
    if (!activeResume || isReanalyzing || isUploading) return;
    setIsReanalyzing(true);
    setErrorMessage(null);
    const loadingToast = toast.loading(`Re-analyzing "${activeResume.originalFilename}" for ${selectedRole}...`);

    try {
      const updated = await resumeApi.reanalyzeResume(activeResume.id, selectedRole);
      toast.dismiss(loadingToast);
      toast.success('Resume re-analyzed successfully!');
      setActiveResume(updated);
      setResumes((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err: any) {
      toast.dismiss(loadingToast);
      const msg = err.message || 'Failed to re-analyze resume.';
      toast.error(msg);
      setErrorMessage(msg);
    } finally {
      setIsReanalyzing(false);
    }
  };

  // Delete resume
  const handleDeleteResume = async (id: string) => {
    if (isDeleting) return;
    setIsDeleting(true);
    const loadingToast = toast.loading('Deleting resume document...');

    try {
      await resumeApi.deleteResume(id);
      toast.dismiss(loadingToast);
      toast.success('Resume deleted successfully.');

      setResumes((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (activeResume?.id === id) {
          setActiveResume(next[0] || null);
          if (next[0]?.targetRole) {
            setSelectedRole(next[0].targetRole);
          }
        }
        return next;
      });
      setDeleteConfirmId(null);
    } catch (err: any) {
      toast.dismiss(loadingToast);
      const msg = err.message || 'Failed to delete resume.';
      toast.error(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  const dynamicChecklist = activeResume
    ? [
        {
          id: 'role-alignment',
          text: `Role Alignment: ${(activeResume.scoreBreakdown?.roleAlignment ?? 0)}/35 matched for ${activeResume.targetRole}`,
        },
        {
          id: 'skills-depth',
          text: `Extracted Skills: ${activeResume.parsedSkills?.length || 0} technical skills identified in document`,
        },
        {
          id: 'projects-quantified',
          text: `Project Depth: ${activeResume.parsedProjects?.length || 0} project${(activeResume.parsedProjects?.length || 0) === 1 ? '' : 's'} detected (${activeResume.scoreBreakdown?.projectDepth ?? 0}/25)`,
        },
        {
          id: 'experience-section',
          text: `Work Experience & Credentials: ${activeResume.parsedExperience?.length || 0} experience entries (${activeResume.scoreBreakdown?.experience ?? 0}/15)`,
        },
      ]
    : [];

  const toggleChecklistItem = async (id: string) => {
    const next = doneChecklistIds.includes(id)
      ? doneChecklistIds.filter((item) => item !== id)
      : [...doneChecklistIds, id];
    setDoneChecklistIds(next);
    try {
      const { analyticsApi } = await import('@/services/interview.api');
      await analyticsApi.updateProgress({ resumeChecklistDoneIds: next });
    } catch {
      toast.error('Could not save checklist state.');
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes || isNaN(bytes)) return '';
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* 1. Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] tracking-tight">
              {t('resume.title', 'Resume Analyzer & ATS Optimizer')}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-success-600/10 text-success-600 border border-success-600/20">
              ATS Explainable Engine
            </span>
          </div>
          <p className="text-[#6B6B6B] text-sm mt-1">
            {t('resume.subtitle', 'Upload your resume in PDF or DOCX format to calculate your ATS match score, extract skills, and generate personalized interview questions.')}
          </p>
        </div>

        {/* Action to Practice Questions based on this resume */}
        <Button
          onClick={() => {
            if (activeResume) {
              navigate('/resume/practice', { state: { resumeId: activeResume.id, targetRole: activeResume.targetRole } });
            } else {
              navigate('/resume/practice');
            }
          }}
          leftIcon={<Sparkles size={16} />}
          className="bg-accent-600 hover:bg-accent-700 text-white shadow-xs text-xs font-semibold"
        >
          {t('resume.practiceWithResume', 'Practice Questions for this Resume')}
        </Button>
      </div>

      {/* Global Error Alert if API failed */}
      {errorMessage && (
        <div className="p-4 rounded-xl bg-error-600/10 border border-error-600/20 text-error-600 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle size={16} />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-error-600 hover:text-error-700 p-1"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* 2. Upload & Target Role Configuration */}
      <div className="grid md:grid-cols-3 gap-6">
        {/* Upload Dropzone */}
        <div className="md:col-span-2">
          <div
            {...getRootProps()}
            className={`border-2 border-dashed rounded-2xl p-7 text-center transition-all cursor-pointer ${
              isDragActive
                ? 'border-accent-600 bg-accent-600/5'
                : isUploading
                ? 'border-accent-600/50 bg-[#F7F6F2] opacity-75 cursor-not-allowed'
                : 'border-[#D4D4D4] hover:border-accent-600 bg-white shadow-xs'
            }`}
          >
            <input {...getInputProps()} />
            <div className="w-12 h-12 rounded-xl bg-accent-600/10 text-accent-600 flex items-center justify-center mx-auto mb-3 border border-accent-600/20">
              {isUploading ? (
                <RefreshCw size={22} className="animate-spin" />
              ) : (
                <Upload size={22} />
              )}
            </div>
            <h3 className="font-bold text-sm text-[#1D1D1D]">
              {isUploading
                ? 'Parsing document with ATS extraction engine...'
                : isDragActive
                ? (language === 'ta' ? 'Resume-ஐ இங்கே விடவும்...' : language === 'hi' ? 'रिज्यूमे यहाँ छोड़ें...' : 'Drop resume here...')
                : t('resume.dropPrompt', 'Drag & drop your resume PDF here, or browse files')}
            </h3>
            <p className="text-xs text-[#6B6B6B] mt-1 max-w-sm mx-auto">
              {t('resume.supportedFormats', 'Supports PDF, DOCX up to 5MB')}
            </p>
            <div className="flex items-center justify-center gap-2 mt-3 text-[11px] text-[#6B6B6B]">
              <span className="px-2 py-0.5 rounded-md bg-[#F7F6F2] border border-[#E5E5E5] font-medium">.pdf</span>
              <span className="px-2 py-0.5 rounded-md bg-[#F7F6F2] border border-[#E5E5E5] font-medium">.docx</span>
              <span className="px-2 py-0.5 text-xs text-[#929292]">Max 5 MB</span>
            </div>
          </div>
        </div>

        {/* Target Role & Active File Card */}
        <div className="bg-white p-5 rounded-2xl border border-[#E5E5E5] shadow-xs flex flex-col justify-between">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#6B6B6B] mb-2">
              Target Job Role
            </label>
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              disabled={isUploading || isReanalyzing}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] text-[#1D1D1D] text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-accent-600 disabled:opacity-60"
            >
              {TARGET_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {activeResume ? (
              <div className="mt-4 p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText size={16} className="text-accent-600 shrink-0" />
                    <span className="text-xs font-semibold text-[#1D1D1D] truncate">
                      {activeResume.originalFilename}
                    </span>
                  </div>
                  <Badge
                    size="sm"
                    variant={
                      activeResume.parsingStatus === 'completed'
                        ? 'success'
                        : activeResume.parsingStatus === 'failed'
                        ? 'error'
                        : 'warning'
                    }
                  >
                    {activeResume.parsingStatus}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#6B6B6B] mt-2">
                  <span>{formatFileSize(activeResume.fileSize)}</span>
                  <span>{new Date(activeResume.createdAt).toLocaleDateString()}</span>
                </div>
                {activeResume.parsingError && (
                  <p className="text-[10px] text-error-600 mt-1.5 leading-snug">
                    {activeResume.parsingError}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 p-4 rounded-xl bg-[#F7F6F2] border border-dashed border-[#D4D4D4] text-center">
                <FileText size={20} className="text-[#929292] mx-auto mb-1" />
                <p className="text-xs text-[#6B6B6B]">No active resume selected</p>
                <p className="text-[10px] text-[#929292]">Upload a document to begin analysis</p>
              </div>
            )}
          </div>

          <div className="space-y-2 mt-4">
            <Button
              size="sm"
              variant="outline"
              onClick={handleReanalyze}
              disabled={!activeResume || isReanalyzing || isUploading}
              className="w-full text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2] disabled:opacity-50"
              leftIcon={<RefreshCw size={13} className={isReanalyzing ? 'animate-spin' : ''} />}
            >
              {isReanalyzing ? 'Re-analyzing...' : 'Re-Analyze Alignment'}
            </Button>

            {activeResume && (
              <>
                {deleteConfirmId === activeResume.id ? (
                  <div className="p-2.5 rounded-xl bg-error-600/5 border border-error-600/20 text-center space-y-2">
                    <p className="text-[11px] text-error-600 font-semibold">
                      Permanently delete this resume?
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteConfirmId(null)}
                        className="text-xs h-7 px-2"
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleDeleteResume(activeResume.id)}
                        disabled={isDeleting}
                        className="bg-error-600 hover:bg-error-700 text-white text-xs h-7 px-2.5"
                      >
                        {isDeleting ? 'Deleting...' : 'Confirm'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeleteConfirmId(activeResume.id)}
                    disabled={isDeleting || isUploading || isReanalyzing}
                    className="w-full text-xs text-error-600 hover:bg-error-600/10 hover:text-error-700"
                    leftIcon={<Trash2 size={13} />}
                  >
                    Delete Resume
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Saved Resumes Selector (if multiple exist) */}
      {resumes.length > 1 && (
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
              Saved Resumes ({resumes.length})
            </span>
            <span className="text-xs text-[#6B6B6B]">
              Click a resume to view analysis
            </span>
          </div>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            {resumes.map((r) => (
              <div
                key={r.id}
                onClick={() => {
                  setActiveResume(r);
                  if (r.targetRole) setSelectedRole(r.targetRole);
                }}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between gap-2 ${
                  activeResume?.id === r.id
                    ? 'border-accent-600 bg-accent-600/5 ring-1 ring-accent-600'
                    : 'border-[#E5E5E5] bg-[#F7F6F2] hover:border-[#D4D4D4]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1D1D1D] truncate">
                    {r.originalFilename}
                  </p>
                  <p className="text-[10px] text-[#6B6B6B] mt-0.5">
                    {r.targetRole} • {new Date(r.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  <Badge
                    size="sm"
                    variant={r.parsingStatus === 'completed' ? 'success' : 'warning'}
                  >
                    {r.parsingStatus === 'completed' ? `${r.overallScore}%` : r.parsingStatus}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Analysis Results Section */}
      {isLoadingList ? (
        <Card padding="lg" className="bg-white border-[#E5E5E5] text-center py-12">
          <RefreshCw size={24} className="animate-spin text-accent-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#1D1D1D]">Loading saved resumes...</p>
        </Card>
      ) : activeResume ? (
        <div className="space-y-6">
          {/* Top Score & Skills Cards */}
          <div className="grid md:grid-cols-3 gap-5">
            {/* ATS Match Score */}
            <Card padding="md" className="flex flex-col justify-between bg-white border-[#E5E5E5] shadow-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                    {t('resume.atsScore', 'ATS Compatibility Score')}
                  </span>
                  <Badge
                    variant={
                      activeResume.parsingStatus === 'failed' || activeResume.overallScore === 0
                        ? 'warning'
                        : 'accent'
                    }
                    size="sm"
                  >
                    {activeResume.parsingStatus === 'failed' || activeResume.overallScore === 0
                      ? 'Incomplete / Scanned'
                      : 'Grounded Score'}
                  </Badge>
                </div>

                <div className="flex items-baseline gap-2 mt-3">
                  <span className="font-serif text-4xl font-medium text-[#1D1D1D]">
                    {activeResume.parsingStatus === 'completed' && activeResume.overallScore > 0
                      ? `${activeResume.overallScore}%`
                      : activeResume.parsingStatus === 'processing'
                      ? 'Analyzing...'
                      : 'N/A'}
                  </span>
                  <span className="text-xs text-[#6B6B6B]">
                    Match for {activeResume.targetRole || selectedRole}
                  </span>
                </div>

                {activeResume.scoreBreakdown ? (
                  <div className="mt-3 space-y-1.5 text-[11px] text-[#475569]">
                    <div className="flex justify-between items-center py-0.5 border-b border-[#F1F0EC]">
                      <span>Role Alignment:</span>
                      <span className="font-semibold">{activeResume.scoreBreakdown.roleAlignment}/35</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5 border-b border-[#F1F0EC]">
                      <span>Skill Breadth:</span>
                      <span className="font-semibold">{activeResume.scoreBreakdown.skillBreadth}/25</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5 border-b border-[#F1F0EC]">
                      <span>Project Depth:</span>
                      <span className="font-semibold">{activeResume.scoreBreakdown.projectDepth}/25</span>
                    </div>
                    <div className="flex justify-between items-center py-0.5">
                      <span>Experience & Credentials:</span>
                      <span className="font-semibold">{activeResume.scoreBreakdown.experience}/15</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#6B6B6B] mt-2 leading-relaxed">
                    {activeResume.parsingError ||
                      'Calculated based on actual keyword density, project complexity, and credentials in the document.'}
                  </p>
                )}
              </div>

              {/* Explanatory Rubric Disclaimer */}
              <div className="mt-4 p-2.5 rounded-lg bg-[#F7F6F2] border border-[#E5E5E5] text-[11px] text-[#6B6B6B] leading-snug">
                <p className="font-semibold text-[#1D1D1D] flex items-center gap-1 mb-0.5">
                  <HelpCircle size={12} className="text-accent-600" />
                  Grounded ATS Rubric:
                </p>
                {activeResume.scoreBreakdown?.explanation ||
                  'Algorithmic match score derived strictly from extracted keywords and project artifacts. No simulated or fabricated AI score.'}
              </div>
            </Card>

            {/* Extracted Technical Skills */}
            <Card padding="md" className="bg-white border-[#E5E5E5] shadow-xs md:col-span-2">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B] flex items-center gap-1.5">
                  <Code2 size={15} className="text-accent-600" />
                  {t('resume.skillsDetected', 'Extracted Skills')} ({activeResume.parsedSkills?.length || 0})
                </span>
                <span className="text-[11px] text-success-600 font-semibold">Backend Parsed</span>
              </div>

              {activeResume.parsedSkills && activeResume.parsedSkills.length > 0 ? (
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pr-1">
                  {activeResume.parsedSkills.map((s, idx) => (
                    <span
                      key={`${s.name}-${idx}`}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[#F7F6F2] text-[#1D1D1D] border border-[#E5E5E5] flex items-center gap-1.5 font-medium"
                    >
                      <Check size={12} className="text-success-600" />
                      <span>{s.name}</span>
                      {s.level && (
                        <span className="text-[10px] text-[#929292] font-normal uppercase">
                          ({s.level})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-[#6B6B6B]">
                  No technical skills extracted. Ensure your document includes standard textual skill headings.
                </div>
              )}
            </Card>
          </div>

          {/* Parsed Projects & Experience Section */}
          <div className="grid md:grid-cols-2 gap-5">
            {/* Parsed Projects */}
            <div className="bg-white rounded-2xl border border-[#E5E5E5] p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2">
                <Code2 size={16} className="text-accent-600" />
                Parsed Projects ({activeResume.parsedProjects?.length || 0})
              </h3>
              {activeResume.parsedProjects && activeResume.parsedProjects.length > 0 ? (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {activeResume.parsedProjects.map((proj, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-1.5">
                      <h4 className="text-xs font-bold text-[#1D1D1D]">{proj.title}</h4>
                      {proj.description && (
                        <p className="text-xs text-[#6B6B6B] leading-relaxed line-clamp-3">
                          {proj.description}
                        </p>
                      )}
                      {proj.technologies && proj.technologies.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {proj.technologies.map((t) => (
                            <span
                              key={t}
                              className="text-[10px] px-2 py-0.5 rounded bg-white border border-[#D4D4D4] text-[#475569] font-medium"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#929292] py-4 text-center">
                  No distinct projects section identified in document.
                </p>
              )}
            </div>

            {/* Parsed Work Experience */}
            <div className="bg-white rounded-2xl border border-[#E5E5E5] p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2">
                <Briefcase size={16} className="text-accent-600" />
                Parsed Work Experience ({activeResume.parsedExperience?.length || 0})
              </h3>
              {activeResume.parsedExperience && activeResume.parsedExperience.length > 0 ? (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {activeResume.parsedExperience.map((exp, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] space-y-1">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-[#1D1D1D]">{exp.role}</h4>
                        {exp.duration && (
                          <span className="text-[10px] text-[#6B6B6B]">{exp.duration}</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#475569] font-medium">{exp.company}</p>
                      {exp.highlights && exp.highlights.length > 0 && (
                        <ul className="list-disc list-inside text-xs text-[#6B6B6B] space-y-0.5 pt-1">
                          {exp.highlights.slice(0, 3).map((h, hIdx) => (
                            <li key={hIdx} className="line-clamp-2">{h}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#929292] py-4 text-center">
                  No professional work experience detected in document.
                </p>
              )}
            </div>
          </div>

          {/* Education & Certifications (if present) */}
          {activeResume.education && activeResume.education.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E5E5E5] p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2">
                <GraduationCap size={16} className="text-accent-600" />
                Education & Credentials
              </h3>
              <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
                {activeResume.education.map((edu, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5]">
                    <p className="text-xs font-bold text-[#1D1D1D]">{edu.degree}</p>
                    <p className="text-[11px] text-[#6B6B6B]">{edu.institution}</p>
                    {edu.year && <p className="text-[10px] text-[#929292] mt-0.5">{edu.year}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Certifications (if present) */}
          {activeResume.certifications && activeResume.certifications.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E5E5E5] p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-sm text-[#1D1D1D] flex items-center gap-2">
                <CheckCircle2 size={16} className="text-accent-600" />
                Verified Certifications ({activeResume.certifications.length})
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {activeResume.certifications.map((cert, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] flex items-center gap-2.5">
                    <CheckCircle2 size={14} className="text-success-600 shrink-0" />
                    <span className="text-xs font-semibold text-[#1D1D1D]">{cert}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Empty State */
        <Card padding="lg" className="text-center py-12 space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#F7F6F2] border border-[#E5E5E5] flex items-center justify-center mx-auto text-[#6B6B6B]">
            <FileText size={26} />
          </div>
          <h3 className="font-serif text-lg font-medium text-[#1D1D1D]">
            Upload your first resume to begin analysis.
          </h3>
          <p className="text-xs text-[#6B6B6B] max-w-md mx-auto">
            Upload your resume above in PDF or DOCX format to calculate your ATS alignment score, view extracted skills and projects, and generate interview questions grounded in your experience.
          </p>
        </Card>
      )}

      {/* 4. Actionable Improvement Checklist (Only shown once a resume has been analyzed) */}
      {activeResume && (
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-serif text-lg font-medium text-[#1D1D1D] flex items-center gap-2">
                <CheckCircle2 size={18} className="text-accent-600" />
                <span>Resume Review Checklist ({activeResume.originalFilename})</span>
              </h3>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Track each parsed ATS criterion as you refine your document. Progress saves to your account.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#1D1D1D]">
              {dynamicChecklist.filter((c) => doneChecklistIds.includes(c.id)).length} of {dynamicChecklist.length} Reviewed
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            {dynamicChecklist.map((item) => {
              const isDone = doneChecklistIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() => toggleChecklistItem(item.id)}
                  className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                    isDone
                      ? 'bg-accent-50 border-accent-200'
                      : 'bg-white border-[#E5E5E5] hover:border-[#D4D4D4]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all ${
                      isDone
                        ? 'bg-accent-600 text-white'
                        : 'border border-[#D4D4D4]'
                    }`}
                  >
                    {isDone && <Check size={13} />}
                  </div>
                  <span
                    className={`text-xs font-medium leading-snug ${
                      isDone ? 'text-[#1D1D1D]' : 'text-[#6B6B6B]'
                    }`}
                  >
                    {item.text}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              onClick={() =>
                navigate('/resume/practice', {
                  state: { resumeId: activeResume.id, targetRole: activeResume.targetRole },
                })
              }
              rightIcon={<ChevronRight size={16} />}
              className="text-xs font-semibold"
            >
              {t('resume.practiceWithResume', 'Practice Questions on this Resume')}
            </Button>
          </div>
        </div>
      )}

      {/* 5. Educational Bullet Writing Guide */}
      <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 shadow-xs space-y-4">
        <div>
          <h3 className="font-serif text-base font-medium text-[#1D1D1D] flex items-center gap-2">
            <Sparkles size={17} className="text-accent-600" />
            Bullet Writing Reference Guide
          </h3>
          <p className="text-xs text-[#6B6B6B] mt-0.5">
            Structure experience points around <strong>Action Verb + Measurable Result + Technical Scope</strong>.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {REWRITE_EXAMPLES.map((ex, idx) => (
            <div
              key={idx}
              className="p-4 rounded-xl border border-[#E5E5E5] bg-[#F7F6F2] space-y-3"
            >
              <div className="space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#B94A48] bg-[#FBF0F0] px-2 py-0.5 rounded border border-[#B94A48]/25">
                  Generic Draft
                </span>
                <p className="text-xs text-[#6B6B6B] line-through">"{ex.before}"</p>
              </div>

              <div className="space-y-1 pt-2 border-t border-[#E5E5E5]">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-accent-700 bg-accent-50 px-2 py-0.5 rounded border border-accent-200">
                  Quantified Revision
                </span>
                <p className="text-xs font-semibold text-[#1D1D1D]">"{ex.after}"</p>
              </div>

              <p className="text-[11px] text-[#6B6B6B]">{ex.improvementReason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
