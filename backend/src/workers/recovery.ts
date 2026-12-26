import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { enqueueReminderJob } from '../queues/reminderQueue';
import { isRedisAvailable } from '../queues/redis';
import { processReminderExecution } from './reminder.processor';

export async function recoverPendingReminders(options?: { directFallbackWhenNoRedis?: boolean }) {
  const now = new Date();
  const pending = await prisma.reminder.findMany({
    where: {
      status: { in: ['PENDING', 'SNOOZED'] },
    },
    take: 500,
    orderBy: { scheduledAt: 'asc' },
  });

  let reEnqueued = 0;
  let executedOverdueDirectly = 0;
  const redisUp = isRedisAvailable();

  for (const rem of pending) {
    const dueTime = rem.snoozedUntil ?? rem.scheduledAt;
    if (!redisUp && options?.directFallbackWhenNoRedis && dueTime <= now) {
      await processReminderExecution(rem.id, 'recovery-direct');
      executedOverdueDirectly++;
      continue;
    }

    const jobId = await enqueueReminderJob({
      reminderId: rem.id,
      userId: rem.userId,
      runAt: dueTime,
    });
    if (jobId !== rem.bullmqJobId) {
      await prisma.reminder.update({
        where: { id: rem.id },
        data: { bullmqJobId: jobId },
      });
    }
    reEnqueued++;
  }

  logger.info({ totalScanned: pending.length, reEnqueued, executedOverdueDirectly }, 'Scheduler recovery finished');
  return { totalScanned: pending.length, reEnqueued, executedOverdueDirectly };
}
