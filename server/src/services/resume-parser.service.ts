import fs from 'fs';
import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import { IResume } from '../models/Resume';

// Comprehensive tech skills dictionary for grounded recognition across frontend, backend, devops, database, languages, and tools
export const TECH_SKILLS = [
  // Languages
  'JavaScript', 'TypeScript', 'Python', 'Java', 'C++', 'C#', '.NET', 'Go', 'Golang', 'Rust',
  'PHP', 'Ruby', 'Swift', 'Kotlin', 'SQL', 'HTML', 'HTML5', 'CSS', 'CSS3', 'Bash', 'Shell',
  // Frontend
  'React', 'Next.js', 'Vue.js', 'Vue', 'Angular', 'Svelte', 'Tailwind CSS', 'Tailwind',
  'Bootstrap', 'Sass', 'SCSS', 'Redux', 'Zustand', 'Vite', 'Webpack',
  // Backend & APIs
  'Node.js', 'Express', 'Express.js', 'NestJS', 'Django', 'FastAPI', 'Flask', 'Spring Boot',
  'Spring', 'ASP.NET', 'Ruby on Rails', 'GraphQL', 'RESTful APIs', 'REST', 'Microservices',
  'WebSockets', 'Socket.IO', 'WebRTC', 'gRPC',
  // Databases & Caching
  'MongoDB', 'PostgreSQL', 'MySQL', 'Redis', 'Cassandra', 'SQLite', 'DynamoDB',
  'Elasticsearch', 'Firebase', 'Supabase', 'Prisma', 'Mongoose',
  // Cloud & DevOps
  'Docker', 'Kubernetes', 'AWS', 'Amazon Web Services', 'Azure', 'GCP', 'Google Cloud',
  'CI/CD', 'Git', 'GitHub', 'GitLab', 'Linux', 'Nginx', 'Terraform',
  // Testing & Methodologies
  'Jest', 'Vitest', 'Cypress', 'Playwright', 'PyTest', 'JUnit', 'Agile', 'Scrum', 'JIRA'
];

// Target role keywords for explainable ATS match calculation
const ROLE_KEYWORDS_MAP: Record<string, string[]> = {
  'frontend': [
    'react', 'next.js', 'vue', 'angular', 'typescript', 'javascript', 'html', 'css',
    'tailwind', 'redux', 'zustand', 'vite', 'webpack', 'testing'
  ],
  'backend': [
    'node.js', 'express', 'nestjs', 'python', 'django', 'fastapi', 'java', 'spring boot',
    'go', 'postgresql', 'mongodb', 'mysql', 'redis', 'rest', 'graphql', 'docker', 'microservices'
  ],
  'full stack': [
    'react', 'next.js', 'typescript', 'javascript', 'node.js', 'express', 'mongodb',
    'postgresql', 'sql', 'rest', 'git', 'docker', 'html', 'css', 'tailwind'
  ],
  'python': [
    'python', 'django', 'fastapi', 'flask', 'postgresql', 'mysql', 'redis', 'docker', 'git', 'rest'
  ],
  'java': [
    'java', 'spring', 'spring boot', 'mysql', 'postgresql', 'docker', 'microservices', 'junit', 'git'
  ],
  'mobile': [
    'react native', 'flutter', 'swift', 'kotlin', 'android', 'ios', 'typescript', 'javascript'
  ],
  'devops': [
    'docker', 'kubernetes', 'aws', 'azure', 'gcp', 'ci/cd', 'git', 'linux', 'terraform', 'nginx'
  ],
  'cloud': [
    'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'ci/cd', 'linux', 'terraform'
  ],
  'data': [
    'python', 'sql', 'postgresql', 'mongodb', 'redis', 'aws', 'gcp'
  ],
};

export class ResumeParserService {
  /**
   * Extracts raw text from either PDF or DOCX file (accepts file path or memory Buffer).
   * Gracefully handles malformed or corrupt document streams without crashing the process.
   */
  static async extractRawText(filePathOrBuffer: string | Buffer, detectedMime: string): Promise<string> {
    const fileBuffer = Buffer.isBuffer(filePathOrBuffer) ? filePathOrBuffer : fs.readFileSync(filePathOrBuffer);

    if (detectedMime === 'application/pdf') {
      try {
        const data = await pdfParse(fileBuffer);
        return data.text || '';
      } catch (pdfErr: any) {
        // If pdf-parse failed due to bad XRef / missing xref table in a truncated/dummy PDF, check if any raw stream text exists
        const str = fileBuffer.toString('latin1');
        const textMatches = str.match(/\(([^)]+)\)\s*Tj/g);
        if (textMatches && textMatches.length > 0) {
          return textMatches.map((m) => m.replace(/^[(]|[\)]\s*Tj$/g, '')).join(' ');
        }
        // Gracefully report unextractable/corrupted PDF text
        return '';
      }
    }

    if (detectedMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      try {
        const result = await mammoth.extractRawText({ buffer: fileBuffer });
        return result.value || '';
      } catch (docxErr: any) {
        return '';
      }
    }

    throw new Error('Unsupported document format for text extraction');
  }

  /**
   * Calculates a transparent, explainable ATS match score grounded in verified extracted elements.
   */
  static calculateAtsScore(
    skills: Array<{ name: string; level: string }>,
    projects: Array<{ title: string; description: string; technologies: string[] }>,
    experience: Array<{ role: string; company: string; highlights: string[] }>,
    education: Array<{ degree: string; institution: string }>,
    certifications: string[],
    targetRole: string
  ): {
    score: number;
    breakdown: {
      roleAlignment: number;
      skillBreadth: number;
      projectDepth: number;
      experience: number;
      explanation: string;
    };
  } {
    const roleLower = (targetRole || 'Full Stack Engineer').toLowerCase();
    let relevantKey = 'full stack';
    for (const key of Object.keys(ROLE_KEYWORDS_MAP)) {
      if (roleLower.includes(key)) {
        relevantKey = key;
        break;
      }
    }
    const roleKeywords = ROLE_KEYWORDS_MAP[relevantKey] || ROLE_KEYWORDS_MAP['full stack'];

    // 1. Role Keyword Alignment (Max 35 points)
    const lowerSkills = skills.map((s) => s.name.toLowerCase());
    const matchedRoleSkills = lowerSkills.filter((s) =>
      roleKeywords.some((rk) => s === rk || s.includes(rk) || rk.includes(s))
    );
    const roleAlignment = Math.min(
      35,
      Math.round((matchedRoleSkills.length / Math.max(roleKeywords.length * 0.45, 3)) * 35)
    );

    // 2. Skill Breadth and Technical Depth (Max 25 points)
    let skillBreadth = 0;
    if (skills.length > 0) {
      skillBreadth = Math.min(20, Math.round((skills.length / 8) * 20));
      if (skills.some((s) => s.level === 'advanced')) {
        skillBreadth += 5;
      } else if (skills.length >= 5) {
        skillBreadth += 3;
      }
    }
    skillBreadth = Math.min(25, skillBreadth);

    // 3. Project Depth & Technical Architecture (Max 25 points)
    let projectDepth = 0;
    if (projects.length >= 2) {
      projectDepth = 25;
    } else if (projects.length === 1) {
      projectDepth = projects[0].technologies.length > 0 ? 18 : 12;
    }
    if (certifications.length > 0 && projectDepth < 25) {
      projectDepth = Math.min(25, projectDepth + 4);
    }

    // 4. Practical Experience & Education Credentials (Max 15 points)
    let expScore = 0;
    if (experience.length >= 1) {
      expScore = experience[0].highlights.length > 0 ? 15 : 10;
    } else if (education.length > 0) {
      expScore = 8;
    }

    const totalScore = Math.min(98, Math.max(20, roleAlignment + skillBreadth + projectDepth + expScore));
    const explanation = `Score derived from explainable ATS rubric: ${roleAlignment}/35 role keyword alignment for ${targetRole}, ${skillBreadth}/25 verified technical skills breadth (${skills.length} skills found), ${projectDepth}/25 practical projects depth (${projects.length} projects), and ${expScore}/15 experience and credentials.`;

    return {
      score: totalScore,
      breakdown: {
        roleAlignment,
        skillBreadth,
        projectDepth,
        experience: expScore,
        explanation,
      },
    };
  }

  /**
   * Parses structured resume information from raw text without fabricating missing details.
   */
  static parseResumeContent(text: string, targetRole = 'Full Stack Engineer') {
    const cleanText = text.replace(/\r\n/g, '\n').replace(/\t/g, ' ');
    const lower = cleanText.toLowerCase();

    // 1. Scanned PDF or empty text check
    if (cleanText.trim().length < 50) {
      return {
        isScannedOrEmpty: true,
        skills: [],
        projects: [],
        experience: [],
        education: [],
        certifications: [],
        score: 0,
        scoreBreakdown: {
          roleAlignment: 0,
          skillBreadth: 0,
          projectDepth: 0,
          experience: 0,
          explanation: 'Score cannot be calculated because no selectable text could be extracted from this scanned document.',
        },
      };
    }

    // 2. Extract Skills (Exact matching with boundary checks to prevent false positives)
    const extractedSkillsMap = new Map<string, 'beginner' | 'intermediate' | 'advanced'>();

    for (const skill of TECH_SKILLS) {
      const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // For short acronyms like 'C' or 'Go' or 'R', use strict whitespace/punctuation boundary
      const regex = new RegExp(`(?:^|[\\s,;•/|()])${escaped}(?:$|[\\s,;•/|()])`, 'i');

      if (regex.test(cleanText)) {
        let level: 'beginner' | 'intermediate' | 'advanced' = 'intermediate';
        const skillLower = skill.toLowerCase();
        if (
          lower.includes(`senior ${skillLower}`) ||
          lower.includes(`lead ${skillLower}`) ||
          lower.includes(`expert in ${skillLower}`) ||
          lower.includes(`proficient in ${skillLower}`)
        ) {
          level = 'advanced';
        } else if (
          lower.includes(`basic ${skillLower}`) ||
          lower.includes(`beginner ${skillLower}`) ||
          lower.includes(`familiar with ${skillLower}`)
        ) {
          level = 'beginner';
        }
        extractedSkillsMap.set(skill, level);
      }
    }

    const skills = Array.from(extractedSkillsMap.entries()).map(([name, level]) => ({
      name,
      level,
      source: 'resume' as const,
    }));

    // 3. Extract Projects
    const projects: Array<{ title: string; description: string; technologies: string[] }> = [];
    const projectSectionMatch = cleanText.match(
      /(?:Projects|Academic Projects|Personal Projects|Key Projects|Technical Projects|Key Achievements)([\s\S]*?)(?:Experience|Work Experience|Employment|Education|Skills|Certifications|Languages|Extracurricular|$)/i
    );

    if (projectSectionMatch && projectSectionMatch[1]) {
      const projText = projectSectionMatch[1].trim();
      const lines = projText.split('\n').map((l) => l.trim()).filter(Boolean);

      let currentProject: { title: string; description: string; technologies: string[] } | null = null;
      for (let rawLine of lines.slice(0, 20)) {
        // Strip leading section header if present on the line (handling leading whitespace/colons)
        let line = rawLine.replace(/^\s*(?:Projects|Academic Projects|Personal Projects|Key Projects|Technical Projects|Key Achievements)\s*[:\s-]*\s*/i, '').trim();
        line = line.replace(/^[:|\-\s]+/, '').trim();
        if (!line) continue;

        const isBullet = line.startsWith('•') || line.startsWith('-') || line.startsWith('*');
        if (line.length >= 4 && line.length < 100 && !isBullet) {
          if (currentProject) projects.push(currentProject);
          const matchedTechs = TECH_SKILLS.filter((t) =>
            new RegExp(`(?:^|[\\s,;•/|()])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s,;•/|()])`, 'i').test(line)
          );
          // Split title and inline summary
          const titleParts = line.split(/\s*[-–|:]\s*/);
          const title = titleParts[0].trim();
          currentProject = {
            title: title || line.substring(0, 40),
            description: line,
            technologies: matchedTechs,
          };
        } else if (currentProject && isBullet) {
          currentProject.description += ' ' + line.replace(/^[\s•\-*]+/, '').trim();
          const moreTechs = TECH_SKILLS.filter((t) =>
            new RegExp(`(?:^|[\\s,;•/|()])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s,;•/|()])`, 'i').test(line)
          );
          currentProject.technologies = Array.from(new Set([...currentProject.technologies, ...moreTechs]));
        } else if (currentProject && !isBullet && currentProject.description === currentProject.title) {
          currentProject.description += ': ' + line;
        }
      }
      if (currentProject) projects.push(currentProject);
    }

    // 4. Extract Work Experience / Internships (Never fabricate missing company or dates)
    const experience: Array<{ role: string; company: string; duration: string; highlights: string[] }> = [];
    const expSectionMatch = cleanText.match(
      /(?:Experience|Work Experience|Professional Experience|Employment History|Internships|Work History)([\s\S]*?)(?:Projects|Education|Skills|Certifications|Languages|Strengths|Extracurricular|$)/i
    );

    if (expSectionMatch && expSectionMatch[1]) {
      const expLines = expSectionMatch[1].split('\n').map((l) => l.trim()).filter(Boolean);
      let currentExp: { role: string; company: string; duration: string; highlights: string[] } | null = null;

      for (let rawLine of expLines.slice(0, 25)) {
        let line = rawLine.replace(/^(?:Experience|Work Experience|Professional Experience|Employment History|Internships)[:\s-]*/i, '').trim();
        if (!line) continue;

        const isBullet = line.startsWith('•') || line.startsWith('-') || line.startsWith('*');
        const hasRoleKeyword = /engineer|developer|intern|lead|consultant|analyst|architect|specialist/i.test(line);

        if (hasRoleKeyword && !isBullet) {
          if (currentExp) experience.push(currentExp);

          let role = line;
          let company = '';
          let duration = '';

          // Check for date pattern in line e.g. "2022 - 2024", "May 2023 - Present"
          const dateMatch = line.match(/(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?\d{4}\s*(?:–|-|to)\s*(?:present|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?\d{4})/i);
          if (dateMatch) {
            duration = dateMatch[0].trim();
            role = role.replace(dateMatch[0], '').trim();
          }

          if (role.includes(' at ')) {
            const parts = role.split(' at ');
            role = parts[0].trim();
            company = parts[1].replace(/[|,-].*$/, '').trim();
          } else if (role.includes(' - ')) {
            const parts = role.split(' - ');
            role = parts[0].trim();
            company = parts[1].replace(/[|,-].*$/, '').trim();
          } else if (role.includes(' | ')) {
            const parts = role.split(' | ');
            role = parts[0].trim();
            company = parts[1].trim();
          }

          currentExp = {
            role: role.replace(/^[:|\-\s]+|[:|\-\s]+$/g, '').trim() || 'Software Engineer',
            company: company.trim(),
            duration: duration.trim(),
            highlights: [],
          };
        } else if (currentExp && isBullet) {
          currentExp.highlights.push(line.replace(/^[\s•\-*]+/, '').trim());
        } else if (currentExp && !currentExp.duration) {
          const dateMatch = line.match(/(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?\d{4}\s*(?:–|-|to)\s*(?:present|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?\d{4})/i);
          if (dateMatch) {
            currentExp.duration = dateMatch[0].trim();
          }
        }
      }
      if (currentExp) experience.push(currentExp);
    }

    // 5. Extract Education (Never fabricate fake institutions or dates)
    const education: Array<{ degree: string; institution: string; year: string }> = [];
    const eduSectionMatch = cleanText.match(
      /(?:Education|Academic Background|Qualifications)([\s\S]*?)(?:Experience|Projects|Skills|Certifications|Languages|Strengths|$)/i
    );

    const eduSearchText = eduSectionMatch && eduSectionMatch[1] ? eduSectionMatch[1] : cleanText;
    const eduLines = eduSearchText.split('\n').map((l) => l.trim()).filter(Boolean);

    for (let rawLine of eduLines.slice(0, 15)) {
      let eduLine = rawLine.replace(/^(?:Education|Academic Background|Qualifications)[:\s-]*/i, '').trim();
      if (!eduLine) continue;

      if (/bachelor|b\.tech|b\.e\.|master|m\.tech|m\.s\.|b\.s\.|ph\.d|degree|higher secondary|diploma/i.test(eduLine)) {
        let degree = eduLine;
        let institution = '';
        let year = '';

        const yearMatch = eduLine.match(/\b(20\d{2}\s*(?:–|-|to)\s*20\d{2}|20\d{2})\b/);
        if (yearMatch) {
          year = yearMatch[0].trim();
          degree = degree.replace(yearMatch[0], '').trim();
        }

        const instMatch = degree.match(/(?:at\s+|,\s*)([^,]+(?:institute|university|college|school|academy)[^,]*)/i);
        if (instMatch) {
          institution = instMatch[1].trim();
          degree = degree.replace(instMatch[0], '').trim();
        }

        education.push({
          degree: degree.replace(/^[:|\-\s]+|[:|\-\s]+$/g, '').substring(0, 80),
          institution,
          year,
        });
      }
    }

    // 6. Extract Certifications
    const certifications: string[] = [];
    const certSectionMatch = cleanText.match(
      /(?:Certifications|Certificates|Licenses & Certifications|Credentials)([\s\S]*?)(?:Experience|Projects|Education|Skills|Languages|Strengths|Extracurricular|$)/i
    );

    if (certSectionMatch && certSectionMatch[1]) {
      const certLines = certSectionMatch[1].split('\n').map((l) => l.trim()).filter(Boolean);
      for (const line of certLines.slice(0, 10)) {
        const cleanCert = line.replace(/^[\s•\-*]+/, '').trim();
        if (cleanCert.length >= 4 && cleanCert.length < 100) {
          certifications.push(cleanCert);
        }
      }
    }

    // 7. Calculate real, documented ATS score
    const { score, breakdown } = this.calculateAtsScore(
      skills,
      projects,
      experience,
      education,
      certifications,
      targetRole
    );

    return {
      isScannedOrEmpty: false,
      skills,
      projects,
      experience,
      education,
      certifications,
      score,
      scoreBreakdown: breakdown,
    };
  }

  /**
   * Processes an uploaded resume file and updates its document.
   */
  static async processResumeFile(resume: IResume, filePathOrBuffer: string | Buffer): Promise<IResume> {
    try {
      const rawText = await this.extractRawText(filePathOrBuffer, resume.detectedMimeType);
      const parsed = this.parseResumeContent(rawText, resume.targetRole);

      if (parsed.isScannedOrEmpty) {
        resume.parsingStatus = 'completed';
        resume.extractedText = '';
        resume.parsingError =
          'The document appears to be scanned or contains non-selectable image text. OCR is not currently configured, so text could not be extracted.';
        resume.overallScore = 0;
        resume.scoreBreakdown = parsed.scoreBreakdown;
        resume.parsedSkills = [];
        resume.parsedProjects = [];
        resume.parsedExperience = [];
        resume.education = [];
        resume.certifications = [];
        await resume.save();
        return resume;
      }

      resume.extractedText = rawText;
      resume.parsedSkills = parsed.skills;
      resume.parsedProjects = parsed.projects;
      resume.parsedExperience = parsed.experience;
      resume.education = parsed.education;
      resume.certifications = parsed.certifications;
      resume.overallScore = parsed.score;
      resume.scoreBreakdown = parsed.scoreBreakdown;
      resume.parsingStatus = 'completed';
      resume.parsingError = '';
      await resume.save();

      return resume;
    } catch (error: any) {
      console.error('Resume processing error:', error);
      resume.parsingStatus = 'failed';
      resume.parsingError = error.message || 'Failed to extract text from document';
      resume.overallScore = 0;
      await resume.save();
      return resume;
    }
  }
}
