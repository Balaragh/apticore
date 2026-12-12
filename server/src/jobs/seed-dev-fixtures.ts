import { connectDB, disconnectDB } from '../config/db';
import { User, Resume, InterviewQuestion, InterviewSession, PracticeProgress } from '../models';
import { hashPassword } from '../utils/crypto';

/**
 * DEVELOPMENT FIXTURE SEEDER ONLY
 *
 * This script is strictly for local automated end-to-end testing or offline development sandbox.
 * It is BLOCKED in production.
 */
async function seedDevFixtures() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to execute development fixtures in production environment!');
  }

  console.log('🧪 Starting development fixture seeding (DEV ONLY)...');
  await connectDB();

  // Reset existing fixture users
  await User.deleteMany({ email: { $in: ['alex.johnson@example.com', 'sarah.lead@example.com'] } });
  await InterviewSession.deleteMany({ roomCode: 'apti-meet-801' });

  const candidatePassword = await hashPassword('CandidatePass123!');
  const candidate = await User.create({
    name: 'Dev Candidate',
    email: 'alex.johnson@example.com',
    passwordHash: candidatePassword,
    role: 'candidate',
    accountStatus: 'active',
    emailVerifiedAt: new Date(),
    targetJobRoles: ['Full Stack Engineer'],
  });

  const interviewerPassword = await hashPassword('InterviewerPass123!');
  const interviewer = await User.create({
    name: 'Dev Interviewer',
    email: 'sarah.lead@example.com',
    passwordHash: interviewerPassword,
    role: 'interviewer',
    accountStatus: 'active',
    emailVerifiedAt: new Date(),
    targetJobRoles: ['Staff Engineer'],
  });

  console.log('✅ Dev fixtures created successfully.');
  await disconnectDB();
}

seedDevFixtures().catch((err) => {
  console.error('Fixture seeding error:', err);
  process.exit(1);
});
