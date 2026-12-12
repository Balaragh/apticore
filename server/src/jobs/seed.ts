import { connectDB, disconnectDB } from '../config/db';
import { User, InterviewSession, InterviewQuestion } from '../models';
import { AptitudeService } from '../services/aptitude.service';
import { CURATED_INTERVIEW_SEED_BANK } from '../services/question-bank.data';

/**
 * Production-Safe Database Seeder
 *
 * Seeds only verified authored content:
 * 1. Curated verified aptitude questions across all domains.
 * 2. Curated standard technical, behavioral, and system design interview questions.
 *
 * GUARANTEES:
 * - Does NOT create demo accounts or fictional users.
 * - Does NOT create fabricated resumes, fake interview scores, or fake sessions.
 * - Cleans up any legacy sample accounts if present.
 */
async function seed() {
  console.log('🌱 Starting AptiCore production seed...');
  await connectDB();

  // 1. Clean up any legacy sample accounts from past development runs
  const removedUsers = await User.deleteMany({
    email: { $in: ['alex.johnson@example.com', 'sarah.lead@example.com'] },
  });
  if (removedUsers.deletedCount > 0) {
    console.log(`🧹 Removed ${removedUsers.deletedCount} legacy sample user account(s).`);
  }

  await InterviewSession.deleteMany({ roomCode: 'apti-meet-801' });

  // 2. Seed legitimate curated interview questions
  console.log('📚 Seeding curated interview question bank...');
  let seededInterviewCount = 0;
  for (const item of CURATED_INTERVIEW_SEED_BANK) {
    const existing = await InterviewQuestion.findOne({ questionText: item.questionText });
    if (!existing) {
      await InterviewQuestion.create({
        questionText: item.questionText,
        category: item.category,
        difficulty: item.difficulty,
        topic: item.topic,
        role: item.role,
        tags: item.tags,
        expectedSkills: item.expectedSkills,
        hints: item.hints,
        expectedPoints: item.expectedPoints,
        sampleStarGuide: item.sampleStarGuide,
        generatedBy: 'curated',
        sourceContext: item.topic,
      });
      seededInterviewCount++;
    }
  }
  const totalInterviewQuestions = await InterviewQuestion.countDocuments({ generatedBy: 'curated' });
  console.log(`✅ Curated interview questions ready: ${totalInterviewQuestions} (newly added: ${seededInterviewCount})`);

  // 3. Seed legitimate verified aptitude questions
  console.log('📐 Seeding verified aptitude question bank...');
  const totalAptitudeQuestions = await AptitudeService.seedVerifiedQuestions();
  console.log(`✅ Verified aptitude questions ready: ${totalAptitudeQuestions}`);

  console.log('🎉 Production seed completed successfully! No demo accounts or fake histories created.');
  await disconnectDB();
}

seed().catch((err) => {
  console.error('❌ Seed error:', err);
  process.exit(1);
});
