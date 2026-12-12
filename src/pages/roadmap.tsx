import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Route, CheckCircle2, Clock, Lock, Play, BookOpen, ExternalLink,
  ChevronRight, Sparkles, Filter, Award, Check
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/progress-bar';
import { CURRICULUM_ROADMAP } from '@/lib/roadmap-data';
import { analyticsApi } from '@/services/interview.api';
import { useLanguage } from '@/contexts/language-context';
import type { RoadmapNode } from '@/types';
import toast from 'react-hot-toast';

export default function RoadmapPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [nodes, setNodes] = useState<RoadmapNode[]>(CURRICULUM_ROADMAP);
  const [loadingProgress, setLoadingProgress] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedNode, setSelectedNode] = useState<RoadmapNode>(CURRICULUM_ROADMAP[0]);

  useEffect(() => {
    let isMounted = true;
    async function loadSavedRoadmap() {
      try {
        const progress = await analyticsApi.getProgress();
        if (!isMounted || !progress?.learningRoadmap?.length) return;

        const savedStatusMap = new Map(
          progress.learningRoadmap.map((r) => [r.id, r.status])
        );
        const merged = CURRICULUM_ROADMAP.map((base) => ({
          ...base,
          status: savedStatusMap.get(base.id) || base.status,
        }));
        setNodes(merged);
        setSelectedNode((prev) => merged.find((m) => m.id === prev.id) || merged[0]);
      } catch {
        // Use clean curriculum defaults if backend progress is fresh
      } finally {
        if (isMounted) setLoadingProgress(false);
      }
    }
    loadSavedRoadmap();
    return () => {
      isMounted = false;
    };
  }, []);

  const categories = ['all', 'Fundamentals', 'Frontend', 'Backend', 'Architecture', 'Quality'];

  const filteredNodes = selectedCategory === 'all'
    ? nodes
    : nodes.filter((n) => n.category.toLowerCase() === selectedCategory.toLowerCase());

  const completedCount = nodes.filter((n) => n.status === 'completed').length;
  const progressPercent = Math.round((completedCount / nodes.length) * 100);
  const totalHours = nodes.reduce((acc, curr) => acc + curr.estimatedHours, 0);

  const toggleNodeStatus = async (nodeId: string) => {
    let updatedList: RoadmapNode[] = [];
    let updatedTitle = '';
    let updatedStatusLabel = '';

    setNodes((prev) => {
      updatedList = prev.map((n) => {
        if (n.id === nodeId) {
          const nextStatus: RoadmapNode['status'] =
            n.status === 'completed'
              ? 'in-progress'
              : n.status === 'in-progress'
              ? 'completed'
              : n.status === 'available'
              ? 'in-progress'
              : 'in-progress';
          updatedTitle = n.title;
          updatedStatusLabel = nextStatus;
          const updated = { ...n, status: nextStatus };
          if (selectedNode.id === nodeId) setSelectedNode(updated);
          return updated;
        }
        return n;
      });
      return updatedList;
    });

    try {
      await analyticsApi.updateProgress({
        learningRoadmap: updatedList.map((n) => ({
          id: n.id,
          title: n.title,
          description: n.description,
          status: n.status,
          category: n.category,
          estimatedHours: n.estimatedHours,
        })),
      });
      if (updatedTitle) {
        toast.success(`Saved "${updatedTitle}" as ${updatedStatusLabel}`);
      }
    } catch {
      toast.error('Failed to save milestone progress to your account.');
    }
  };

  const getStatusIcon = (status: RoadmapNode['status']) => {
    switch (status) {
      case 'completed':
        return <CheckCircle2 size={18} className="text-success-600" />;
      case 'in-progress':
        return <Play size={16} className="text-accent-600 fill-accent-600" />;
      case 'available':
        return <BookOpen size={16} className="text-[#6B6B6B]" />;
      case 'locked':
        return <Lock size={16} className="text-[#929292]" />;
    }
  };

  const getStatusBadge = (status: RoadmapNode['status']) => {
    switch (status) {
      case 'completed':
        return <Badge variant="success" size="sm">Completed</Badge>;
      case 'in-progress':
        return <Badge variant="accent" size="sm">In Progress</Badge>;
      case 'available':
        return <Badge variant="neutral" size="sm">Available</Badge>;
      case 'locked':
        return <Badge variant="neutral" size="sm">Locked</Badge>;
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 font-sans text-[#1D1D1D]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-md bg-accent-50 text-accent-700 border border-accent-200">
              Study Curriculum
            </span>
            <span className="text-xs text-[#6B6B6B]">
              {loadingProgress ? 'Syncing progress...' : 'Progress synced to your account'}
            </span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1D1D1D] flex items-center gap-2 mt-1 tracking-tight">
            <Route className="text-accent-600" size={24} />
            {t('roadmap.title', 'Learning & Prep Roadmap')}
          </h1>
          <p className="text-[#6B6B6B] text-sm mt-0.5">
            {t('roadmap.subtitle', 'Step-by-step milestone curriculum from computer science foundations to engineering interview readiness.')}
          </p>
        </div>

        <Button
          size="sm"
          leftIcon={<Sparkles size={15} />}
          onClick={() => navigate('/interview/setup')}
          className="text-xs self-start"
        >
          Practice Active Topic
        </Button>
      </div>

      {/* Progress Metric Card */}
      <Card padding="lg">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-center">
          <div className="md:col-span-3 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif font-medium text-base text-[#1D1D1D]">
                  {completedCount > 0 ? `Curriculum Progress: ${progressPercent}%` : 'Start learning to track your progress.'}
                </h3>
                <p className="text-xs text-[#6B6B6B]">
                  {completedCount} of {nodes.length} learning milestones completed • ~{totalHours} estimated study hours
                </p>
              </div>
              <span className="text-sm font-semibold text-accent-700">
                {completedCount}/{nodes.length}
              </span>
            </div>
            <ProgressBar value={progressPercent} variant="accent" size="md" />
          </div>

          <div className="md:col-span-1 flex items-center justify-end">
            <div className="p-3.5 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] text-center w-full">
              <Award className="mx-auto text-accent-600 mb-1" size={22} />
              <p className="text-xs font-semibold text-[#1D1D1D]">Active Milestone</p>
              <p className="text-[11px] text-[#6B6B6B] truncate">{selectedNode.title}</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-[#6B6B6B] font-medium mr-1 flex items-center gap-1">
          <Filter size={14} /> Filter Track:
        </span>
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              selectedCategory === cat
                ? 'bg-accent-600 text-white shadow-xs'
                : 'bg-white border border-[#E5E5E5] text-[#6B6B6B] hover:bg-[#F7F6F2] hover:text-[#1D1D1D]'
            }`}
          >
            {cat === 'all' ? 'All Modules' : cat}
          </button>
        ))}
      </div>

      {/* Main Roadmap Split: Timeline List & Detail Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Milestone Node Timeline (7 cols) */}
        <div className="lg:col-span-7 space-y-3">
          {filteredNodes.map((node) => {
            const isSelected = selectedNode.id === node.id;

            return (
              <Card
                key={node.id}
                padding="md"
                onClick={() => setSelectedNode(node)}
                className={`cursor-pointer transition-all border ${
                  isSelected
                    ? 'border-accent-600 ring-2 ring-accent-600/20 bg-accent-600/5'
                    : 'border-[#E5E5E5] hover:border-[#D4D4D4] bg-white'
                } shadow-xs`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {/* Step Icon */}
                    <div className="p-2 rounded-xl bg-[#F7F6F2] border border-[#E5E5E5] shrink-0 mt-0.5">
                      {getStatusIcon(node.status)}
                    </div>

                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm text-[#1D1D1D]">
                          {node.title}
                        </h4>
                        {getStatusBadge(node.status)}
                      </div>
                      <p className="text-xs text-[#6B6B6B] mt-1 line-clamp-2">
                        {node.description}
                      </p>

                      <div className="flex items-center gap-3 mt-2 text-[11px] text-[#6B6B6B]">
                        <span className="flex items-center gap-1">
                          <Clock size={12} /> {node.estimatedHours} hrs
                        </span>
                        <span>•</span>
                        <span>{node.category}</span>
                        <span>•</span>
                        <span>{node.resources.length} curated resources</span>
                      </div>
                    </div>
                  </div>

                  <ChevronRight size={18} className="text-[#6B6B6B] shrink-0 self-center" />
                </div>
              </Card>
            );
          })}
        </div>

        {/* Right Column: Active Node Details & Resources (5 cols) */}
        <div className="lg:col-span-5">
          <div className="sticky top-20">
            <Card padding="lg" className="space-y-5 bg-white border-[#E5E5E5] shadow-xs">
              {/* Node Header */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Badge variant="accent" size="sm">{selectedNode.category}</Badge>
                  {getStatusBadge(selectedNode.status)}
                </div>
                <h3 className="text-lg font-bold text-[#1D1D1D]">
                  {selectedNode.title}
                </h3>
                <p className="text-xs text-[#6B6B6B] mt-1 leading-relaxed">
                  {selectedNode.description}
                </p>
                <div className="flex items-center gap-2 mt-3 text-xs text-[#6B6B6B] font-medium">
                  <Clock size={14} className="text-accent-600" />
                  <span>Estimated commitment: {selectedNode.estimatedHours} hours</span>
                </div>
              </div>

              {/* Status Toggle Action */}
              <div className="pt-3 border-t border-[#E5E5E5]">
                <Button
                  size="sm"
                  className={`w-full ${
                    selectedNode.status === 'completed'
                      ? 'bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]'
                      : 'bg-accent-600 hover:bg-accent-700 text-white'
                  }`}
                  variant={selectedNode.status === 'completed' ? 'outline' : 'primary'}
                  leftIcon={selectedNode.status === 'completed' ? <Check size={16} /> : <Play size={16} />}
                  onClick={() => toggleNodeStatus(selectedNode.id)}
                >
                  {selectedNode.status === 'completed'
                    ? 'Mark In Progress'
                    : selectedNode.status === 'in-progress'
                    ? 'Mark as Completed'
                    : 'Start Milestone'}
                </Button>
              </div>

              {/* Curated Resources */}
              <div className="pt-3 border-t border-[#E5E5E5]">
                <h4 className="text-xs font-bold text-[#1D1D1D] uppercase tracking-wider mb-2.5">
                  Curated Study Resources
                </h4>
                <div className="space-y-2">
                  {selectedNode.resources.map((res, rIdx) => (
                    <a
                      key={rIdx}
                      href={res.url}
                      onClick={(e) => {
                        e.preventDefault();
                        toast.success(`Opening resource: ${res.title}`);
                      }}
                      className="p-2.5 rounded-xl border border-[#E5E5E5] hover:border-accent-600 bg-[#F7F6F2] flex items-center justify-between text-xs transition-colors group"
                    >
                      <div className="flex items-center gap-2">
                        <BookOpen size={14} className="text-accent-600 shrink-0" />
                        <span className="font-medium text-[#1D1D1D] group-hover:text-accent-600 line-clamp-1">
                          {res.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-[#6B6B6B] uppercase font-semibold shrink-0">
                        <span>{res.type}</span>
                        <ExternalLink size={12} />
                      </div>
                    </a>
                  ))}
                </div>
              </div>

              {/* Targeted Interview CTA */}
              <div className="p-3.5 rounded-xl bg-accent-600/5 border border-accent-600/20 text-xs">
                <div className="flex items-start gap-2.5">
                  <Sparkles size={16} className="text-accent-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-[#1D1D1D]">Validate Milestone Readiness</p>
                    <p className="text-[#6B6B6B] text-[11px] mt-0.5">
                      Ready to test your knowledge? Launch an AI interview session tailored to {selectedNode.title}.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2.5 text-xs bg-white border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2]"
                      onClick={() => navigate('/interview/setup')}
                    >
                      Launch Targeted Simulation
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
