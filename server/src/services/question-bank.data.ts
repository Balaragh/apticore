import { InterviewType, Difficulty } from '../types';

export interface CuratedSeedQuestion {
  canonicalId: string;
  questionText: string;
  category: InterviewType;
  difficulty: Difficulty;
  topic: string;
  role: string;
  tags: string[];
  expectedSkills: string[];
  hints: string[];
  expectedPoints: string[];
  sampleStarGuide?: {
    situation: string;
    task: string;
    action: string;
    result: string;
  };
}

export const CURATED_INTERVIEW_SEED_BANK: CuratedSeedQuestion[] = [
  {
    canonicalId: 'bq-node-event-loop',
    questionText: 'Explain the event loop in Node.js, the phases of libuv (timers, poll, check), and how microtasks (process.nextTick, Promise) are prioritized.',
    category: 'technical',
    difficulty: 'medium',
    topic: 'Node.js',
    role: 'Backend Developer',
    tags: ['backend', 'async', 'node', 'libuv'],
    expectedSkills: ['Node.js', 'libuv', 'Asynchronous Programming'],
    hints: ['Discuss microtask queue draining after each phase', 'Contrast setImmediate vs setTimeout', 'Explain process.nextTick starvation risk'],
    expectedPoints: [
      'Libuv coordinates I/O events, timers, and worker thread pool',
      'Phases include Timers, Pending I/O, Idle/Prepare, Poll, Check (setImmediate), and Close callbacks',
      'Microtask queue (nextTick and resolved Promises) drains completely between macro phases',
      'Blocking the main thread freezes event loop throughput for all concurrent requests',
    ],
  },
  {
    canonicalId: 'bq-react-hooks-rules',
    questionText: 'What are React hooks? Explain the rules of hooks, the dependency array reconciliation in useEffect, and stale closure pitfalls.',
    category: 'technical',
    difficulty: 'easy',
    topic: 'React',
    role: 'Frontend Developer',
    tags: ['frontend', 'hooks', 'react', 'javascript'],
    expectedSkills: ['React', 'JavaScript', 'State Management'],
    hints: ['Only call at top level', 'How Fiber tracks hooks via linked list', 'Functional updater pattern for state dependencies'],
    expectedPoints: [
      'Hooks allow functional components to own state and lifecycle without class components',
      'Must be called at top level unconditionally so React Fiber can match state by call order in the hook linked list',
      'Empty dependency array runs once on mount; omitted runs on every render; values trigger re-execution when shallowly changed',
      'Stale closures occur when asynchronous callbacks capture old state values from previous renders',
    ],
  },
  {
    canonicalId: 'bq-system-rate-limiter',
    questionText: 'Design a distributed rate limiter for a multi-tenant API gateway handling 50,000 requests per second across geographically distributed clusters.',
    category: 'system-design',
    difficulty: 'hard',
    topic: 'System Design',
    role: 'Full Stack Developer',
    tags: ['architecture', 'redis', 'scalability', 'system-design'],
    expectedSkills: ['System Design', 'Redis', 'Distributed Systems'],
    hints: ['Token bucket vs sliding window log vs sliding window counter', 'Atomic Lua script in Redis', 'Handling Redis cluster failover with local fallback'],
    expectedPoints: [
      'Sliding Window Counter algorithm balances memory efficiency with traffic burst accuracy',
      'Use centralized Redis cluster with atomic Lua scripts to prevent race conditions during concurrent checks',
      'Incorporate rate limit headers (X-RateLimit-Limit, Remaining, Reset) for client compliance',
      'Implement fail-open or local in-memory fallback cache if central Redis experiences transient latency',
    ],
  },
  {
    canonicalId: 'bq-star-pivot-requirements',
    questionText: 'Tell me about a time you had to pivot quickly due to abruptly shifting business requirements or client feedback mid-sprint.',
    category: 'behavioral',
    difficulty: 'easy',
    topic: 'Communication',
    role: 'Common',
    tags: ['behavioral', 'adaptability', 'star', 'collaboration'],
    expectedSkills: ['Adaptability', 'Communication', 'STAR Method'],
    hints: ['Use the STAR method', 'Quantify time saved or delivery milestone achieved', 'Highlight composure and stakeholder collaboration'],
    expectedPoints: [
      'Clear context of shifting constraints without blaming stakeholders',
      'Rapid scope triage and MVP definition',
      'Collaborative alignment with product and team members',
      'Timely delivery with preserved code quality',
    ],
    sampleStarGuide: {
      situation: 'Midway through building a custom checkout integration, payment partner announced API deprecation with a 3-week deadline.',
      task: 'Pivot architecture to the new v2 webhook model without delaying the quarterly enterprise client rollout.',
      action: 'Quickly prototyped a modular adapter pattern, conducted daily 10-minute syncs with client reps, and automated integration sandbox tests.',
      result: 'Shipped seamless migration 4 days ahead of deadline with zero payment disruption for 12,000 active transactions.',
    },
  },
  {
    canonicalId: 'bq-db-acid-vs-base',
    questionText: 'What are the trade-offs between SQL transactional consistency (ACID) and NoSQL eventual consistency (BASE) in modern data architecture?',
    category: 'technical',
    difficulty: 'medium',
    topic: 'Databases',
    role: 'Backend Developer',
    tags: ['database', 'sql', 'nosql', 'architecture'],
    expectedSkills: ['PostgreSQL', 'MongoDB', 'Database Architecture'],
    hints: ['CAP theorem trade-offs', 'Write throughput vs strong read consistency', 'Use cases: financial ledger vs event streaming'],
    expectedPoints: [
      'ACID ensures Atomicity, Consistency, Isolation, and Durability, ideal for relational financial ledgers and strictly coupled entities',
      'BASE emphasizes Basically Available, Soft state, and Eventual consistency for horizontal partition tolerance and high write throughput',
      'Trade-offs: SQL vertical scale bottlenecks vs NoSQL eventual consistency anomalies and distributed query complexity',
      'Polyglot persistence often pairs relational stores for core transactional entities with document/key-value stores for catalog and telemetry',
    ],
  },
  {
    canonicalId: 'bq-css-grid-vs-flexbox',
    questionText: 'Explain CSS Grid vs Flexbox: layout mechanics, one-dimensional vs two-dimensional positioning, and responsive design strategies.',
    category: 'technical',
    difficulty: 'easy',
    topic: 'CSS',
    role: 'Frontend Developer',
    tags: ['frontend', 'css', 'layout', 'responsive'],
    expectedSkills: ['CSS', 'HTML', 'Responsive Design'],
    hints: ['Content-first vs layout-first', '1D (row or column) vs 2D (rows and columns simultaneously)', 'Subgrid and container queries'],
    expectedPoints: [
      'Flexbox is one-dimensional (content-first layout along either main or cross axis)',
      'Grid is two-dimensional (layout-first grid tracks dividing both rows and columns simultaneously)',
      'Use Flexbox for navigation bars, button groups, and linear stacks; use Grid for full-page dashboards and complex asymmetric cards',
      'Combine minmax() and auto-fit/auto-fill for responsive layouts without excessive media queries',
    ],
  },
  {
    canonicalId: 'bq-python-garbage-collection',
    questionText: 'How does garbage collection in Python manage circular references, and how do the generational collector thresholds (gen0, gen1, gen2) work?',
    category: 'technical',
    difficulty: 'hard',
    topic: 'Python',
    role: 'Python Developer',
    tags: ['python', 'memory', 'performance', 'garbage-collection'],
    expectedSkills: ['Python', 'Memory Management', 'Performance'],
    hints: ['Reference counting as primary mechanism', 'Cyclic GC detecting unreachable reference loops', 'Weakref module and gc.disable() caveats'],
    expectedPoints: [
      'Reference counting is Python primary GC mechanism: objects are freed instantly when refcount reaches zero',
      'Cyclic garbage collector handles circular references where objects reference each other but are unreachable from root namespace',
      'Three generations (0, 1, 2) based on object longevity: young objects in gen 0 collected frequently; survivors promoted to older generations',
      'Avoid circular references in high-throughput hot paths or utilize the weakref module to prevent memory bloat',
    ],
  },
  {
    canonicalId: 'bq-star-impactful-project',
    questionText: 'Describe an engineering project you are most proud of: technical hurdles encountered, architectural tradeoffs made, and measurable impact.',
    category: 'behavioral',
    difficulty: 'easy',
    topic: 'Communication',
    role: 'Common',
    tags: ['behavioral', 'projects', 'leadership', 'star'],
    expectedSkills: ['Architecture', 'Leadership', 'STAR Method'],
    hints: ['Choose a real technical challenge', 'Show ownership beyond standard feature tickets', 'Quantify outcome in percent, time, or cost'],
    expectedPoints: [
      'Compelling project context and technical complexity',
      'Proactive leadership and architectural decision making',
      'Handling unforeseen production or cross-team hurdles',
      'Measurable business, user, or platform performance results',
    ],
    sampleStarGuide: {
      situation: 'Our analytics platform was dropping 15% of telemetry events during peak hourly traffic bursts.',
      task: 'Architect and deploy an asynchronous event ingestion pipeline capable of sustaining 5x current traffic with sub-100ms processing.',
      action: 'Replaced synchronous REST ingestion with a buffered Redis Stream queue, decoupled worker threads, and built backpressure monitors.',
      result: 'Event loss dropped to 0%, API response p99 dropped from 650ms to 45ms, and the service scaled effortlessly during Black Friday.',
    },
  },
  {
    canonicalId: 'bq-ts-debounce-throttle',
    questionText: 'Explain the technical difference between debounce and throttle. How do you implement a type-safe debounce utility in TypeScript with cancel support?',
    category: 'technical',
    difficulty: 'medium',
    topic: 'JavaScript',
    role: 'Frontend Developer',
    tags: ['javascript', 'typescript', 'utility', 'async'],
    expectedSkills: ['TypeScript', 'JavaScript', 'DOM Events'],
    hints: ['Debounce delays execution until delay elapsed since last call', 'Throttle limits execution to at most once per time interval', 'Handling this context and args spread'],
    expectedPoints: [
      'Debounce postpones invocation until silence period (e.g. search input autocomplete, window resize)',
      'Throttle guarantees steady periodic execution (e.g. scroll handlers, mousemove tracking)',
      'Use TypeScript generics (...args: Parameters<T>) and ReturnType<T> to preserve exact function signatures',
      'Return an augmented function with a .cancel() method clearing the active NodeJS.Timeout / number handle',
    ],
  },
  {
    canonicalId: 'bq-java-spring-annotations',
    questionText: 'Explain Java Spring Boot component scanning and stereotypes: @Component, @Service, and @Repository. How does Spring handle exception translation?',
    category: 'technical',
    difficulty: 'medium',
    topic: 'Java',
    role: 'Java Developer',
    tags: ['java', 'spring', 'backend', 'architecture'],
    expectedSkills: ['Java', 'Spring Boot', 'Dependency Injection'],
    hints: ['ApplicationContext component scan', 'PersistenceExceptionTranslationPostProcessor for @Repository', 'Service layer transaction boundaries with @Transactional'],
    expectedPoints: [
      '@Component is the generic root stereotype annotation for any Spring-managed bean',
      '@Service clarifies domain logic layer without extra technical behavior, serving as documentation and AOP target',
      '@Repository marks data access beans and enables automatic persistence exception translation into Spring DataAccessException hierarchy',
      'Spring IoC container registers them as singletons by default during component scanning phase',
    ],
  },
  {
    canonicalId: 'bq-web-security-cors',
    questionText: 'What is CORS (Cross-Origin Resource Sharing), why does the browser enforce the Same-Origin Policy, and under what conditions does an OPTIONS preflight occur?',
    category: 'technical',
    difficulty: 'medium',
    topic: 'Web Security',
    role: 'Full Stack Developer',
    tags: ['security', 'http', 'backend', 'web-standards'],
    expectedSkills: ['Web Security', 'HTTP Protocols', 'Express'],
    hints: ['Origin defined by protocol, host, and port', 'Simple requests vs preflighted requests', 'Access-Control-Allow-Origin with credentials'],
    expectedPoints: [
      'Same-Origin Policy is a browser sandbox security boundary restricting cross-origin document and script access',
      'CORS is an opt-in server header mechanism allowing browsers to relax SOP for authorized origins',
      'Preflight OPTIONS request triggers when request methods are non-simple (PUT, DELETE, PATCH) or headers exceed simple standard (e.g. Authorization, Content-Type: application/json)',
      'When credentials: true is required, Access-Control-Allow-Origin cannot be wildcard * and must match explicit requesting origin',
    ],
  },
  {
    canonicalId: 'bq-react-performance-memo',
    questionText: 'Explain React.memo, useMemo, and useCallback: when does each apply, what are the memory overheads, and when is premature memoization counterproductive?',
    category: 'technical',
    difficulty: 'medium',
    topic: 'React',
    role: 'Frontend Developer',
    tags: ['react', 'performance', 'hooks', 'optimization'],
    expectedSkills: ['React', 'Performance Profiling', 'JavaScript'],
    hints: ['React.memo wraps components', 'useMemo caches computed values', 'useCallback caches function reference', 'Shallow equality comparison costs'],
    expectedPoints: [
      'React.memo is a higher-order component skipping component re-renders if props have not changed shallowly',
      'useMemo caches expensive computational results between renders (e.g. filtering large lists, sorting)',
      'useCallback preserves referential identity of callback functions passed to memoized children',
      'Premature memoization adds memory overhead for dependency arrays and executes comparison overhead that can exceed simple render costs',
    ],
  },
];
