import { logger } from '../utils/logger.js';
import { ENV } from '../config/env.js';

let warmupTimer = null;
let keepAliveInterval = null;

/**
 * Optional keep-alive ping worker. Disabled by default so free-tier cloud
 * instances do not burn through monthly runtime quotas unless explicitly opted in.
 */
export const initKeepAlive = () => {
  if (ENV.NODE_ENV !== 'production' || process.env.ENABLE_KEEP_ALIVE !== 'true') {
    logger.info('[KeepAlive] Disabled (set ENABLE_KEEP_ALIVE=true in production to enable).');
    return false;
  }

  const externalBase = process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${ENV.PORT}`;
  const pingUrl = `${externalBase.replace(/\/+$/, '')}/health`;
  const PING_INTERVAL_MS = 14 * 60 * 1000;

  logger.info(`[KeepAlive] Worker initialized. Target: ${pingUrl}`);

  const sendHeartbeat = async () => {
    try {
      const response = await fetch(pingUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'Bakwas-KeepAlive-Worker/1.0' },
        signal: AbortSignal.timeout(5000)
      });
      if (response.ok) {
        logger.info(`[KeepAlive] Heartbeat ${response.status} OK (uptime: ${Math.round(process.uptime())}s)`);
      } else {
        logger.warn(`[KeepAlive] Heartbeat returned HTTP ${response.status}`);
      }
    } catch (err) {
      logger.warn(`[KeepAlive] Heartbeat ping error: ${err.message}`);
    }
  };

  warmupTimer = setTimeout(() => {
    warmupTimer = null;
    sendHeartbeat();
    keepAliveInterval = setInterval(sendHeartbeat, PING_INTERVAL_MS);
    if (typeof keepAliveInterval.unref === 'function') keepAliveInterval.unref();
  }, 2 * 60 * 1000);

  if (typeof warmupTimer.unref === 'function') warmupTimer.unref();
  return true;
};

export const stopKeepAlive = () => {
  if (warmupTimer) {
    clearTimeout(warmupTimer);
    warmupTimer = null;
  }
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
  logger.info('[KeepAlive] Service stopped.');
};
