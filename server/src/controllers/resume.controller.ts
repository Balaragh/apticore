import { Response } from 'express';
import fs from 'fs';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../types';
import { Resume } from '../models/Resume';
import { InterviewQuestion } from '../models/InterviewQuestion';
import { ResumeParserService } from '../services/resume-parser.service';
import { ResumeStorageService } from '../services/storage.service';
import { sendSuccess, sendError } from '../utils/response';

export class ResumeController {
  static async uploadResume(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const file = req.file;
      if (!file) {
        sendError(res, 'No file uploaded', 400, 'NO_FILE');
        return;
      }

      const detectedMime = (file as any).detectedMimeType || file.mimetype;

      // Extract and validate targetRole from multipart body, fallback to user preferences
      let targetRole = 'Full Stack Engineer';
      if (typeof req.body?.targetRole === 'string' && req.body.targetRole.trim().length >= 2) {
        targetRole = req.body.targetRole.trim().substring(0, 100);
      } else if (req.user.targetJobRoles && req.user.targetJobRoles.length > 0) {
        targetRole = req.user.targetJobRoles[0];
      }

      let createdResumeId: any = null;
      let uploadedStorageKey: string | null = null;

      try {
        // 1. Read buffer from temporary file
        const fileBuffer = fs.readFileSync(file.path);

        // 2. Generate logical scoped storage key
        const storageKey = ResumeStorageService.generateStorageKey(req.user.id, file.originalname);

        // 3. Upload to persistent storage (local or s3)
        let storageResult;
        try {
          storageResult = await ResumeStorageService.upload(storageKey, fileBuffer, detectedMime);
          uploadedStorageKey = storageResult.storageKey;
        } catch (uploadErr: any) {
          console.error('Resume upload to storage failed:', uploadErr);
          sendError(res, 'Failed to persist resume file to storage. Please try again.', 502, 'STORAGE_UPLOAD_FAILED');
          return;
        }

        // 4. Create initial Resume record in MongoDB
        let resume;
        try {
          resume = await Resume.create({
            userId: req.user.id,
            originalFilename: file.originalname,
            detectedMimeType: detectedMime,
            fileSize: file.size,
            storageProvider: storageResult.provider,
            storageKey: storageResult.storageKey,
            storageBucket: storageResult.bucket || '',
            parsingStatus: 'processing',
            targetRole,
          });
          createdResumeId = resume._id;
        } catch (dbErr: any) {
          console.error('MongoDB resume creation failed after storage upload:', dbErr);
          // Rollback storage upload to avoid orphaned file
          if (uploadedStorageKey) {
            await ResumeStorageService.delete(uploadedStorageKey).catch((delErr) => {
              console.warn('Failed to rollback storage object after DB creation error:', delErr?.message);
            });
          }
          sendError(res, 'Failed to save resume record. Please try again.', 500, 'DATABASE_CREATE_FAILED');
          return;
        }

        // 5. Process and extract text in-memory from buffer
        try {
          await ResumeParserService.processResumeFile(resume, fileBuffer);
        } catch (parseErr: any) {
          console.error('Resume parsing failed unexpectedly:', parseErr);
          // Rollback both DB record and storage file
          if (createdResumeId) {
            await Resume.findByIdAndDelete(createdResumeId).catch(() => {});
          }
          if (uploadedStorageKey) {
            await ResumeStorageService.delete(uploadedStorageKey).catch(() => {});
          }
          sendError(res, 'Failed to parse resume document. Please verify the file and retry.', 500, 'PARSING_FAILED');
          return;
        }

        sendSuccess(res, resume.toJSON(), 'Resume uploaded and analyzed successfully', 201);
      } finally {
        // Always clean up uploaded temporary staging file from local disk
        if (file?.path && fs.existsSync(file.path)) {
          try {
            fs.unlinkSync(file.path);
          } catch (unlinkErr) {
            console.warn('Could not clean up temporary staging file:', unlinkErr);
          }
        }
      }
    } catch (error: any) {
      console.error('Resume upload controller unhandled error:', error);
      sendError(res, 'Failed to process resume upload', 500, 'PROCESSING_ERROR');
    }
  }

  static async listResumes(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }
      const resumes = await Resume.find({ userId: req.user.id }).sort({ createdAt: -1 });
      sendSuccess(res, resumes.map((r) => r.toJSON()), 'Resumes retrieved successfully');
    } catch (error: any) {
      sendError(res, 'Failed to retrieve resumes', 500, 'RETRIEVE_ERROR');
    }
  }

  static async getResume(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }
      const id = String(req.params.id || '');
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }
      const resume = await Resume.findById(id);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied. You do not own this resume.', 403, 'FORBIDDEN');
        return;
      }

      sendSuccess(res, resume.toJSON(), 'Resume analysis retrieved');
    } catch (error: any) {
      sendError(res, 'Failed to fetch resume', 500, 'RETRIEVE_ERROR');
    }
  }

  static async updateResumeProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id || '');
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(id);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied.', 403, 'FORBIDDEN');
        return;
      }

      const { targetRole, parsedSkills, parsedProjects, parsedExperience } = req.body;
      if (targetRole) resume.targetRole = targetRole;
      if (parsedSkills) resume.parsedSkills = parsedSkills;
      if (parsedProjects) resume.parsedProjects = parsedProjects;
      if (parsedExperience) resume.parsedExperience = parsedExperience;

      await resume.save();
      sendSuccess(res, resume.toJSON(), 'Resume profile updated successfully');
    } catch (error: any) {
      sendError(res, 'Failed to update resume profile', 400, 'UPDATE_FAILED');
    }
  }

  static async reanalyzeResume(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id || '');
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(id);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied.', 403, 'FORBIDDEN');
        return;
      }

      // Download original resume file from persistent storage
      let fileData;
      try {
        fileData = await ResumeStorageService.download(resume.storageKey);
      } catch (storageErr: any) {
        if (storageErr.message?.startsWith('FILE_NOT_FOUND')) {
          sendError(res, 'Underlying resume document file no longer exists in storage.', 404, 'FILE_NOT_FOUND');
          return;
        }
        console.error('Storage error during re-analysis download:', storageErr);
        sendError(res, 'Resume storage service is temporarily unavailable. Please retry later.', 503, 'STORAGE_UNAVAILABLE');
        return;
      }

      if (typeof req.body?.targetRole === 'string' && req.body.targetRole.trim().length >= 2) {
        resume.targetRole = req.body.targetRole.trim().substring(0, 100);
      }

      resume.parsingStatus = 'processing';
      await resume.save();

      try {
        await ResumeParserService.processResumeFile(resume, fileData.buffer);
      } catch (parseErr: any) {
        console.error('Resume re-analysis processing error:', parseErr);
        resume.parsingStatus = 'failed';
        resume.parsingError = 'Failed to extract text during re-analysis';
        await resume.save().catch(() => {});
      }

      sendSuccess(res, resume.toJSON(), 'Resume re-analyzed successfully');
    } catch (error: any) {
      console.error('Resume reanalyze unhandled error:', error);
      sendError(res, 'Failed to re-analyze resume', 500, 'REANALYZE_ERROR');
    }
  }

  static async deleteResume(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id || '');
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(id);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Strict ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied. You do not own this resume.', 403, 'FORBIDDEN');
        return;
      }

      // 1. Remove file from persistent storage abstraction
      if (resume.storageKey) {
        try {
          await ResumeStorageService.delete(resume.storageKey);
        } catch (storageDelErr: any) {
          console.error('Failed to delete resume file from storage:', storageDelErr);
          // Preserve MongoDB record so metadata is not lost and cleanup can be retried.
          sendError(
            res,
            'Failed to delete resume file from storage. Please retry.',
            502,
            'STORAGE_DELETE_FAILED'
          );
          return;
        }
      }

      // 2. Remove document from MongoDB
      try {
        await Resume.findByIdAndDelete(resume._id);
        // Cascade delete any generated interview questions linked to this resume
        await InterviewQuestion.deleteMany({ resumeId: resume._id }).catch((err) => {
          console.warn('Could not cascade delete questions for resume:', err?.message);
        });
      } catch (dbDelErr: any) {
        console.error('Failed to delete resume record from database:', dbDelErr);
        sendError(
          res,
          'Failed to remove resume record from database. Please retry.',
          500,
          'DATABASE_DELETE_FAILED'
        );
        return;
      }

      sendSuccess(res, null, 'Resume and associated private document deleted successfully');
    } catch (error: any) {
      console.error('Resume deletion unhandled error:', error);
      sendError(res, 'Failed to delete resume', 500, 'DELETE_ERROR');
    }
  }

  static async downloadResumeFile(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.user) {
        sendError(res, 'Unauthorized', 401, 'UNAUTHORIZED');
        return;
      }

      const id = String(req.params.id || '');
      if (!Types.ObjectId.isValid(id)) {
        sendError(res, 'Invalid resume ID format', 400, 'INVALID_ID');
        return;
      }

      const resume = await Resume.findById(id);
      if (!resume) {
        sendError(res, 'Resume not found', 404, 'NOT_FOUND');
        return;
      }

      // Strict ownership check
      if (resume.userId.toString() !== req.user.id && req.user.role !== 'admin') {
        sendError(res, 'Access denied. You do not own this resume.', 403, 'FORBIDDEN');
        return;
      }

      let fileData;
      try {
        fileData = await ResumeStorageService.download(resume.storageKey);
      } catch (storageErr: any) {
        if (storageErr.message?.startsWith('FILE_NOT_FOUND')) {
          sendError(res, 'Resume file not found in storage', 404, 'FILE_NOT_FOUND');
          return;
        }
        console.error('Storage error during download:', storageErr);
        sendError(res, 'Resume storage service is temporarily unavailable. Please retry later.', 503, 'STORAGE_UNAVAILABLE');
        return;
      }

      const mimeType = resume.detectedMimeType || fileData.mimeType || 'application/octet-stream';
      const disposition = req.query.download === 'true' ? 'attachment' : 'inline';

      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="${encodeURIComponent(resume.originalFilename || 'resume.pdf')}"`
      );
      res.setHeader('Content-Length', fileData.buffer.length);
      res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');

      res.send(fileData.buffer);
    } catch (error: any) {
      console.error('Resume download unhandled error:', error);
      sendError(res, 'Failed to download resume file', 500, 'DOWNLOAD_ERROR');
    }
  }
}
