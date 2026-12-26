import { Queue } from 'bullmq';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { getRedisConnection } from './redis';

export const REMINDER_QUEUE_NAME = 'digidoost-reminders';

export interface ReminderJobPayload {
  reminderId: string;
  userId: string;
  scheduledAtIso: string;
}

let queueInstance: Queue<ReminderJobPayload> | null = null;

export function getReminderQueue(): Queue<ReminderJobPayload> | null {
  const conn = getRedisConnection();
  if (!conn) return null;
  if (!queueInstance) {
    queueInstance = new Queue<ReminderJobPayload>(REMINDER_QUEUE_NAME, {
      connection: conn as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 200,
      },
    });
  }
  return queueInstance;
}

export async function enqueueReminderJob(params: {
  reminderId: string;
  userId: string;
  runAt: Date;
}): Promise<string> {
  const jobId = `rem-${params.reminderId}-${params.runAt.getTime()}`;
  const delay = Math.max(0, params.runAt.getTime() - Date.now());
  const q = getReminderQueue();

  await prisma.jobExecution.create({
    data: {
      userId: params.userId,
      queueName: REMINDER_QUEUE_NAME,
      jobId,
      jobType: 'REMINDER_TRIGGER',
      status: 'QUEUED',
      payload: { reminderId: params.reminderId, runAt: params.runAt.toISOString() },
    },
  }).catch(() => undefined);

  if (q) {
    try {
      await q.add(
        'REMINDER_TRIGGER',
        { reminderId: params.reminderId, userId: params.userId, scheduledAtIso: params.runAt.toISOString() },
        { jobId, delay }
      );
      return jobId;
    } catch (err) {
      logger.warn({ err, reminderId: params.reminderId }, 'BullMQ enqueue failed; MySQL local ticker covers delivery');
    }
  }

  return `mysql-${jobId}`;
}

export async function cancelReminderJob(bullmqJobId?: string | null): Promise<void> {
  if (!bullmqJobId || bullmqJobId.startsWith('mysql-')) return;
  const q = getReminderQueue();
  if (!q) return;
  try {
    const job = await q.getJob(bullmqJobId);
    if (job) await job.remove();
  } catch {
    // ignore if already processed
  }
}

export async function closeReminderQueue(): Promise<void> {
  if (queueInstance) {
    await queueInstance.close().catch(() => undefined);
    queueInstance = null;
  }
}
