import { Worker } from 'bullmq';
import { logger } from '../config/logger';
import { closeRedisConnection, getRedisConnection } from '../queues/redis';
import { REMINDER_QUEUE_NAME, ReminderJobPayload } from '../queues/reminderQueue';
import { processReminderExecution } from './reminder.processor';
import { recoverPendingReminders } from './recovery';
import { startLocalTicker, stopLocalTicker } from './localTicker';

async function bootstrapWorker() {
  logger.info('Starting Digidoost background scheduler worker...');
  await new Promise((r) => setTimeout(r, 1200));

  const conn = getRedisConnection();
  let worker: Worker<ReminderJobPayload> | null = null;

  if (conn) {
    worker = new Worker<ReminderJobPayload>(
      REMINDER_QUEUE_NAME,
      async (job) => {
        await processReminderExecution(job.data.reminderId, job.id);
      },
      { connection: conn as never, concurrency: 5 }
    );
    worker.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, err }, 'BullMQ worker job failed');
    });
    logger.info('BullMQ worker subscribed to Redis queue');
  } else {
    logger.warn('Redis unavailable — running MySQL local ticker fallback every 5s');
    startLocalTicker(5000);
  }

  await recoverPendingReminders({ directFallbackWhenNoRedis: !conn });

  const shutdown = async () => {
    stopLocalTicker();
    if (worker) await worker.close();
    await closeRedisConnection();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void bootstrapWorker();
