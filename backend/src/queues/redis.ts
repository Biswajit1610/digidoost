import IORedis from 'ioredis';
import { env } from '../config/env';
import { logger } from '../config/logger';

let sharedConnection: IORedis | null = null;
let redisHealthy = false;
let initAttempted = false;

export function getRedisConnection(): IORedis | null {
  if (!env.REDIS_URL || env.NODE_ENV === 'test') {
    return null;
  }
  if (!initAttempted) {
    initAttempted = true;
    try {
      const client = new IORedis(env.REDIS_URL, {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => (times > 2 ? null : Math.min(times * 500, 1500)),
      });
      client.on('ready', () => {
        redisHealthy = true;
        logger.info('Redis connection ready');
      });
      client.on('error', () => {
        redisHealthy = false;
      });
      client.connect().catch(() => {
        redisHealthy = false;
      });
      sharedConnection = client;
    } catch {
      redisHealthy = false;
      sharedConnection = null;
    }
  }
  return redisHealthy ? sharedConnection : null;
}

export function isRedisAvailable(): boolean {
  return redisHealthy && Boolean(sharedConnection);
}

export async function closeRedisConnection(): Promise<void> {
  if (sharedConnection) {
    await sharedConnection.quit().catch(() => undefined);
    sharedConnection = null;
    redisHealthy = false;
  }
}
