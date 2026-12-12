export type InterviewerGender = 'female' | 'male';

export interface InterviewerPersona {
  id: string;
  name: string;
  gender: InterviewerGender;
  ageGroup: string;
  role: string;
  department: string;
  company: string;
  avatar: string;
  thumbnail: string;
  style: string;
  focusAreas: string[];
  intro: string;
  voiceProfile: {
    gender: InterviewerGender;
    pitch: number;
    rate: number;
  };
  heygenAvatarId?: string;
  tavusReplicaId?: string;
}

export const INTERVIEWER_PERSONAS: InterviewerPersona[] = [
  {
    id: 'sarah',
    name: 'Sarah Chen',
    gender: 'female',
    ageGroup: 'Mid-30s',
    role: 'Staff Software Engineer',
    department: 'Core Engineering',
    company: 'Tech Platforms',
    avatar: '/images/interviewers/sarah-chen.jpg',
    thumbnail: '/images/interviewers/thumb/sarah-chen.jpg',
    style: 'Rigorous & Technical',
    focusAreas: ['Frontend & Architecture', 'Algorithms', 'Code Quality'],
    intro:
      'Focuses on deep engineering fundamentals, performance tradeoffs, real-world edge cases, and clean architectural clarity.',
    voiceProfile: {
      gender: 'female',
      pitch: 1.04,
      rate: 0.96,
    },
  },
  {
    id: 'david',
    name: 'David Miller',
    gender: 'male',
    ageGroup: 'Early 40s',
    role: 'Engineering Director',
    department: 'Enterprise Systems',
    company: 'Enterprise Systems',
    avatar: '/images/interviewers/david-miller.jpg',
    thumbnail: '/images/interviewers/thumb/david-miller.jpg',
    style: 'Behavioral & Leadership',
    focusAreas: ['Leadership & Ownership', 'STAR Method', 'Product Thinking'],
    intro:
      'Evaluates structured communication (STAR method), cross-team collaboration, conflict resolution, and engineering judgment.',
    voiceProfile: {
      gender: 'male',
      pitch: 0.94,
      rate: 0.95,
    },
  },
  {
    id: 'priya',
    name: 'Priya Nair',
    gender: 'female',
    ageGroup: 'Early 30s',
    role: 'Senior Talent & HR Partner',
    department: 'People & Culture',
    company: 'Global Tech Recruiting',
    avatar: '/images/interviewers/priya-nair.jpg',
    thumbnail: '/images/interviewers/thumb/priya-nair.jpg',
    style: 'Warm & Structured',
    focusAreas: ['HR Screening', 'Career Alignment', 'Communication'],
    intro:
      'Assesses role alignment, motivation, teamwork stories, and clear verbal articulation in a supportive corporate setting.',
    voiceProfile: {
      gender: 'female',
      pitch: 1.06,
      rate: 0.95,
    },
  },
  {
    id: 'marcus',
    name: 'Marcus Brooks',
    gender: 'male',
    ageGroup: 'Late 30s',
    role: 'Principal Systems Architect',
    department: 'Cloud Infrastructure',
    company: 'NextGen Cloud',
    avatar: '/images/interviewers/marcus-brooks.jpg',
    thumbnail: '/images/interviewers/thumb/marcus-brooks.jpg',
    style: 'Pragmatic & Analytical',
    focusAreas: ['System Design', 'Scalability', 'Reliability'],
    intro:
      'Drills into distributed systems, database bottlenecks, fault tolerance, and pragmatic production trade-offs.',
    voiceProfile: {
      gender: 'male',
      pitch: 0.92,
      rate: 0.94,
    },
  },
  {
    id: 'elena',
    name: 'Elena Rostova',
    gender: 'female',
    ageGroup: 'Late 40s',
    role: 'VP of Engineering',
    department: 'Executive Leadership',
    company: 'Apex Digital',
    avatar: '/images/interviewers/elena-rostova.jpg',
    thumbnail: '/images/interviewers/thumb/elena-rostova.jpg',
    style: 'Executive & Strategic',
    focusAreas: ['Senior Decision-Making', 'Stakeholder Impact', 'Architecture'],
    intro:
      'Probes strategic thinking, prioritization under ambiguity, ownership of large initiatives, and long-term technical vision.',
    voiceProfile: {
      gender: 'female',
      pitch: 0.99,
      rate: 0.94,
    },
  },
  {
    id: 'arjun',
    name: 'Arjun Kapoor',
    gender: 'male',
    ageGroup: 'Early 30s',
    role: 'Senior Backend & AI Lead',
    department: 'Platform Services',
    company: 'ScaleWorks',
    avatar: '/images/interviewers/arjun-kapoor.jpg',
    thumbnail: '/images/interviewers/thumb/arjun-kapoor.jpg',
    style: 'Balanced & Practical',
    focusAreas: ['APIs & Databases', 'Debugging', 'Full Stack Delivery'],
    intro:
      'Combines practical backend coding discussions, API design, caching strategies, and real-world debugging scenarios.',
    voiceProfile: {
      gender: 'male',
      pitch: 0.96,
      rate: 0.97,
    },
  },
];

const LEGACY_PERSONA_MAP: Record<string, string> = {
  alex: 'marcus',
  jonathan: 'david',
};

export function getPersonaById(id?: string | null): InterviewerPersona {
  if (!id) return INTERVIEWER_PERSONAS[0];
  const resolvedId = LEGACY_PERSONA_MAP[id] || id;
  return INTERVIEWER_PERSONAS.find((p) => p.id === resolvedId) || INTERVIEWER_PERSONAS[0];
}
