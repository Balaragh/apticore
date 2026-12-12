import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import compression from 'compression';
import swaggerUi from 'swagger-ui-express';
import { isProd } from './config/env';
import { swaggerDocument } from './config/swagger';
import authRoutes from './routes/auth.routes';
import resumeRoutes from './routes/resume.routes';
import questionRoutes from './routes/question.routes';
import interviewRoutes from './routes/interview.routes';
import analyticsRoutes from './routes/analytics.routes';
import healthRoutes from './routes/health.routes';
import avatarRoutes from './routes/avatar.routes';
import aptitudeRoutes from './routes/aptitude.routes';
import { corsOriginDelegate } from './config/cors';
import { csrfProtection } from './middleware/csrf.middleware';
import { apiLimiter } from './middleware/rate-limit.middleware';
import { requestLogger } from './middleware/request-logger.middleware';
import { rejectUnsafeOperators } from './middleware/sanitize.middleware';
import { errorHandler, notFoundHandler } from './middleware/error-handler.middleware';

export interface CreateAppOptions {
  isProduction?: boolean;
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const productionMode = options.isProduction ?? isProd;
  const instance = express();

  // Hide Express fingerprint and trust reverse proxy (Render/Vercel) in production for Secure cookies & rate limiting
  instance.disable('x-powered-by');
  if (productionMode) {
    instance.set('trust proxy', 1);
  }

  // HTTP security headers & response compression
  instance.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: productionMode ? undefined : false,
    })
  );
  instance.use(compression());
  instance.use(requestLogger);

  // Standard cookie parsing & CORS configuration MUST precede CSRF protection
  instance.use(cookieParser());
  instance.use(
    cors({
      origin: corsOriginDelegate,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // CSRF protection and global API rate limiter on /api
  instance.use('/api', csrfProtection);
  instance.use('/api', apiLimiter);

  instance.use(
    express.json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  instance.use(express.urlencoded({ extended: true, limit: '2mb' }));
  instance.use(rejectUnsafeOperators);

  // Swagger API Documentation (disabled in production to avoid public schema exposure)
  if (!productionMode) {
    instance.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
  }

  // Route Handlers
  instance.use('/api', healthRoutes);
  instance.use('/api/auth', authRoutes);
  instance.use('/api/interview/avatar', avatarRoutes);
  instance.use('/api/interviews/avatar', avatarRoutes);
  instance.use('/api/avatar', avatarRoutes);
  instance.use('/api/resumes', resumeRoutes);
  instance.use('/api/interviews', interviewRoutes);
  instance.use('/api/analytics', analyticsRoutes);
  instance.use('/api/aptitude', aptitudeRoutes);
  instance.use('/api', questionRoutes);

  // Error handlers
  instance.use(notFoundHandler);
  instance.use(errorHandler);

  return instance;
}

export const app = createApp();
