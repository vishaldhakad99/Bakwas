import { logger } from '../utils/logger.js';
import { ENV } from '../config/env.js';

let keepAliveInterval = null;

/**
 * Keep-alive self-ping service to prevent free tier platforms (Render, Railway, etc.)
 * from spinning down due to 15-minute inactivity timers.
 */
export const initKeepAlive = () => {
  // Only ping if running in production or explicitly configured
  const pingUrl = process.env.RENDER_EXTERNAL_URL
    ? `${process.env.RENDER_EXTERNAL_URL}/health`
    : 'https://bakwas-fpfn.onrender.com/health';

  const PING_INTERVAL_MS = 14 * 60 * 1000; // 14 minutes (Render sleeps at 15 minutes)

  logger.info(`[KeepAlive] Service initialized. Target: ${pingUrl} (Every 14 minutes)`);

  const sendHeartbeat = async () => {
    try {
      const response = await fetch(pingUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Bakwas-KeepAlive-Worker/1.0'
        }
      });
      if (response.ok) {
        logger.info(`[KeepAlive] Heartbeat success: ${response.status} OK (Server uptime: ${Math.round(process.uptime())}s)`);
      } else {
        logger.warn(`[KeepAlive] Heartbeat received non-200 status: ${response.status}`);
      }
    } catch (err) {
      logger.warn(`[KeepAlive] Heartbeat ping error: ${err.message}`);
    }
  };

  // Wait 2 minutes after startup for initial warm-up, then schedule recurring interval
  setTimeout(() => {
    sendHeartbeat();
    keepAliveInterval = setInterval(sendHeartbeat, PING_INTERVAL_MS);
  }, 2 * 60 * 1000);
};

export const stopKeepAlive = () => {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
    logger.info('[KeepAlive] Service stopped.');
  }
};
