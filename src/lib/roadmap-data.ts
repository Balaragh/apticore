import type { RoadmapNode } from '@/types';

/**
 * Standard Full Stack & Systems Engineering Learning Roadmap Curriculum.
 * Represents initial course syllabus nodes.
 * User completion status is persisted and calculated from genuine user progress.
 */
export const CURRICULUM_ROADMAP: RoadmapNode[] = [
  {
    id: 'rm1',
    title: 'Modern JavaScript & TypeScript Mastery',
    description: 'Master core language mechanics: closures, prototypal inheritance, async/await, generators, and strict type safety.',
    status: 'available',
    category: 'Fundamentals',
    estimatedHours: 8,
    resources: [
      { title: 'MDN JavaScript Deep Dive', type: 'article', url: '#' },
      { title: 'TypeScript Handbook & Generics', type: 'article', url: '#' },
    ],
  },
  {
    id: 'rm2',
    title: 'React Architecture & State Patterns',
    description: 'Component lifecycles, custom hooks, reconciliation pipeline, and scalable state management.',
    status: 'available',
    category: 'Frontend',
    estimatedHours: 10,
    resources: [
      { title: 'React Documentation: Escape Hatches', type: 'article', url: '#' },
      { title: 'Building Production Hooks', type: 'project', url: '#' },
    ],
  },
  {
    id: 'rm3',
    title: 'Automated Testing & Test-Driven Development',
    description: 'Unit testing with Vitest/Jest, component test coverage with React Testing Library, and mocking API calls.',
    status: 'available',
    category: 'Quality',
    estimatedHours: 6,
    resources: [
      { title: 'Testing Library Best Practices', type: 'article', url: '#' },
      { title: 'Unit Testing Real-World Components', type: 'exercise', url: '#' },
    ],
  },
  {
    id: 'rm4',
    title: 'Web Performance & Core Web Vitals',
    description: 'Optimizing LCP, INP, and CLS. Code splitting, asset compression, lazy loading, and rendering optimization.',
    status: 'available',
    category: 'Frontend',
    estimatedHours: 8,
    resources: [
      { title: 'Google Web Vitals Guide', type: 'article', url: '#' },
      { title: 'Performance Profiling Workshop', type: 'video', url: '#' },
    ],
  },
  {
    id: 'rm5',
    title: 'Backend API Design & Distributed Caching',
    description: 'REST and GraphQL contract design, Redis caching, rate limiting, and database indexing.',
    status: 'available',
    category: 'Backend',
    estimatedHours: 12,
    resources: [
      { title: 'RESTful API Architectural Guidelines', type: 'article', url: '#' },
      { title: 'High-Performance Redis Caching', type: 'project', url: '#' },
    ],
  },
  {
    id: 'rm6',
    title: 'System Design & High-Throughput Architecture',
    description: 'Load balancing, horizontal scaling, database sharding, CAP theorem, and event-driven architecture.',
    status: 'available',
    category: 'Architecture',
    estimatedHours: 16,
    resources: [
      { title: 'System Design Primer', type: 'article', url: '#' },
      { title: 'Designing Data-Intensive Applications', type: 'article', url: '#' },
    ],
  },
];
