import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { processReminderExecution } from './reminder.processor';

let intervalHandle: NodeJS.Timeout | null = null;
let running = false;

export async function processDueRemindersTick(): Promise<number> {
  if (running) return 0;
  running = true;
  let processed = 0;

  try {
    const now = new Date();
    const due = await prisma.reminder.findMany({
      where: {
        OR: [
          { status: 'PENDING', scheduledAt: { lte: now } },
          { status: 'SNOOZED', snoozedUntil: { lte: now } },
        ],
      },
      take: 25,
      orderBy: { scheduledAt: 'asc' },
    });

    for (const rem of due) {
      try {
        const res = await processReminderExecution(rem.id);
        if (!res.skipped) processed++;
      } catch (err) {
        logger.error({ err, reminderId: rem.id }, 'Local reminder ticker failed on item');
      }
    }
  } finally {
    running = false;
  }
  return processed;
}

export function startLocalTicker(intervalMs = 2000) {
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    void processDueRemindersTick();
  }, intervalMs);
  logger.info({ intervalMs }, 'MySQL local reminder fallback ticker active');
}

export function stopLocalTicker() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
