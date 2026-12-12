import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { app } from './app';
import { env } from './config/env';
import { connectDB, disconnectDB } from './config/db';
import { corsOriginDelegate } from './config/cors';
import { setupInterviewSockets } from './sockets/interview.socket';
import { EmailService } from './services/email.service';

const server = http.createServer(app);

// Initialize Socket.IO with CORS matching Express origin rules
export const io = new SocketIOServer(server, {
  cors: {
    origin: corsOriginDelegate,
    credentials: true,
  },
});

// Attach WebRTC Signalling handlers
setupInterviewSockets(io);

// Start server
async function startServer() {
  const conn = await connectDB();
  if (env.NODE_ENV === 'production' && !conn) {
    console.error('❌ Fatal: Cannot start server without MongoDB connection in production.');
    process.exit(1);
  }

  if (env.NODE_ENV === 'production') {
    if (env.EMAIL_FROM.includes('support@apticore.com')) {
      console.warn(
        '⚠️ Warning: EMAIL_FROM is set to default "support@apticore.com". Ensure your sender domain is verified with your email provider (Resend/SMTP) or Gmail delivery will fail.'
      );
    }
    EmailService.verifyConfiguration()
      .then((ok) => {
        if (!ok) {
          console.warn(`⚠️ Warning: Email provider (${env.EMAIL_PROVIDER}) configuration check returned false.`);
        }
      })
      .catch((err) => {
        console.error(`⚠️ Warning: Email provider (${env.EMAIL_PROVIDER}) connection verification failed:`, err?.message || 'Unknown error');
      });
  }

  server.listen(env.PORT, () => {
    console.log(`\n======================================================`);
    console.log(`🚀 AptiCore Backend running on: http://localhost:${env.PORT}`);
    if (env.NODE_ENV !== 'production') {
      console.log(`📖 API Documentation available at: http://localhost:${env.PORT}/api/docs`);
    }
    console.log(`📡 Socket.IO Real-Time Signalling Ready`);
    console.log(`======================================================\n`);
  });
}

// Graceful shutdown handling
const shutdown = async (signal: string) => {
  console.log(`\nReceived ${signal}. Gracefully shutting down...`);
  server.close(async () => {
    await disconnectDB();
    console.log('Server and database connections closed cleanly.');
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
