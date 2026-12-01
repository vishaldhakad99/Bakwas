import mongoose from 'mongoose';
import { ENV } from './env.js';
import { logger } from '../utils/logger.js';

let isConnected = false;
let listenersRegistered = false;
let reconnectTimer = null;

export const isDatabaseConnected = () => {
  return mongoose.connection.readyState === 1;
};

const setupConnectionListeners = () => {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB runtime connection error:', err.message);
    isConnected = false;
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection lost. Scheduling auto-reconnection in 3 seconds...');
    isConnected = false;

    if (process.env.NODE_ENV === 'test') {
      return;
    }

    if (!reconnectTimer) {
      reconnectTimer = setTimeout(async () => {
        reconnectTimer = null;
        try {
          logger.info('Attempting MongoDB auto-reconnect...');
          await connectDB();
        } catch (err) {
          logger.warn('Auto-reconnect attempt failed, will retry on next event:', err.message);
        }
      }, 3000);
    }
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB reconnected successfully.');
    isConnected = true;
  });

  mongoose.connection.on('connected', () => {
    isConnected = true;
  });
};

export const connectDB = async (customUri = null, maxRetries = 5, retryDelay = 3000) => {
  if (mongoose.connection.readyState === 1) {
    isConnected = true;
    return mongoose.connection;
  }

  const isTestEnv = process.env.NODE_ENV === 'test';
  const effectiveRetries = isTestEnv ? 1 : maxRetries;
  const serverTimeout = isTestEnv ? 3000 : 30000;

  let uri = customUri || ENV.MONGODB_URI;

  // Auto-detect template placeholders and fallback to local MongoDB
  if (uri && (uri.includes('<username>') || uri.includes('<password>') || uri.includes('cluster0.xxxxx'))) {
    logger.warn('MONGODB_URI contains unconfigured template placeholders. Falling back to local MongoDB.');
    uri = 'mongodb://127.0.0.1:27017/bakwas';
  }

  setupConnectionListeners();

  for (let attempt = 1; attempt <= effectiveRetries; attempt++) {
    try {
      logger.info(`Connecting to MongoDB (Attempt ${attempt}/${effectiveRetries})...`);
      const conn = await mongoose.connect(uri, {
        serverSelectionTimeoutMS: serverTimeout,
        connectTimeoutMS: serverTimeout,
        socketTimeoutMS: 45000,
        maxPoolSize: 50,
        minPoolSize: 2,
        heartbeatFrequencyMS: 10000,
      });

      isConnected = true;
      logger.info(`MongoDB Connected successfully: ${conn.connection.host} / Database: ${conn.connection.name}`);
      return conn;
    } catch (error) {
      logger.warn(`MongoDB Connection Attempt ${attempt} failed: ${error.message}`);
      if (isTestEnv) {
        throw error;
      }
      if (attempt < effectiveRetries) {
        logger.info(`Retrying MongoDB connection in ${retryDelay / 1000}s...`);
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
      } else {
        logger.error(`MongoDB could not connect after ${effectiveRetries} attempts. Server will keep running and retry in background.`);
        // Schedule ongoing background retry so server never exits
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => connectDB(customUri, maxRetries, retryDelay), 10000);
        }
      }
    }
  }

  return mongoose.connection;
};

export const disconnectDB = async () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
    logger.info('MongoDB disconnected cleanly.');
  }
};
