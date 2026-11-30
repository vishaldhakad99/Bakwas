import http from 'http';
import app from './app.js';
import { ENV } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { initSocketServer } from './sockets/socketServer.js';
import { initKeepAlive, stopKeepAlive } from './services/keepAlive.service.js';
import { logger } from './utils/logger.js';

// Global Process Exception & Rejection Handlers (prevents Node.js crash)
process.on('uncaughtException', (err) => {
  logger.error('CRITICAL UNCAUGHT EXCEPTION PREVENTED CRASH:', err?.message || err);
  if (err?.stack) logger.error(err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.warn('CRITICAL UNHANDLED REJECTION PREVENTED CRASH:', reason?.message || reason);
});

const httpServer = http.createServer(app);
const io = initSocketServer(httpServer);
app.set('io', io);

const startServer = () => {
  // Bind HTTP and Socket.IO port immediately so cloud providers pass health checks
  httpServer.listen(ENV.PORT, () => {
    logger.info(`=======================================================`);
    logger.info(`  BAKWAS REAL-TIME PLATFORM BACKEND STARTED `);
    logger.info(`  Server running on port: ${ENV.PORT}`);
    logger.info(`  Environment: ${ENV.NODE_ENV}`);
    logger.info(`  Client URL: ${ENV.CLIENT_URL}`);
    logger.info(`=======================================================`);
  });

  // Initiate MongoDB connection asynchronously with retry logic
  connectDB().catch((err) => {
    logger.warn('Initial MongoDB connection deferred; background retry active:', err.message);
  });

  // Start automated keep-alive self-ping to prevent cloud sleep
  initKeepAlive();
};

// Graceful Shutdown handling
const handleGracefulShutdown = async (signal) => {
  logger.info(`${signal} received. Initiating graceful shutdown...`);
  stopKeepAlive();

  httpServer.close(async () => {
    logger.info('HTTP & Socket.IO servers closed.');
    await disconnectDB();
    logger.info('Clean shutdown complete.');
    process.exit(0);
  });

  // Force close after 10s if dangling connections
  setTimeout(() => {
    logger.error('Forced shutdown due to timeout.');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

// Only auto-start if not required as a module in tests
if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { httpServer, io, app };
