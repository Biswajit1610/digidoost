import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { disconnectDatabase, prisma } from './config/prisma';
import { ensureDefaultPlansAndSettings } from './modules/admin/siteConfig.service';
import { closeRedisConnection, getRedisConnection } from './queues/redis';
import { closeReminderQueue } from './queues/reminderQueue';
import { startLocalTicker, stopLocalTicker } from './workers/localTicker';

async function startServer() {
  await prisma.$connect();
  logger.info('Connected to MySQL 8.0 via Prisma');
  await ensureDefaultPlansAndSettings();
  logger.info('Ensured default SaaS plans, site settings, and admin user');

  getRedisConnection();

  if (env.ENABLE_LOCAL_TICKER !== 'false') {
    startLocalTicker(5000);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, `Digidoost Backend API listening on port ${env.PORT}`);
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down Digidoost Backend API...');
    stopLocalTicker();
    server.close(async () => {
      await closeReminderQueue();
      await closeRedisConnection();
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

startServer().catch((err) => {
  logger.fatal({ err }, 'Failed to start Digidoost server');
  process.exit(1);
});
