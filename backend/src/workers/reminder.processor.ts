import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { computeNextRecurrence } from '../utils/timezone';
import { enqueueReminderJob } from '../queues/reminderQueue';
import { dispatchUserNotification } from '../notifications/dispatcher';
import { NotificationChannel } from '@prisma/client';

export async function processReminderExecution(reminderId: string, sourceJobId?: string) {
  const reminder = await prisma.reminder.findUnique({
    where: { id: reminderId },
    include: { recurringSchedule: true },
  });

  if (!reminder) {
    return { skipped: true, reason: 'Reminder deleted or missing' };
  }

  if (reminder.status === 'COMPLETED' || reminder.status === 'CANCELLED') {
    return { skipped: true, reason: `Reminder already ${reminder.status}` };
  }

  const effectiveTime = reminder.snoozedUntil ?? reminder.scheduledAt;
  if (effectiveTime.getTime() > Date.now() + 5000) {
    return { skipped: true, reason: 'Scheduled time moved into future' };
  }

  const channels = Array.isArray(reminder.notifyChannels)
    ? (reminder.notifyChannels as NotificationChannel[])
    : (['IN_APP', 'WEB_PUSH'] as NotificationChannel[]);

  await dispatchUserNotification({
    userId: reminder.userId,
    type: 'REMINDER',
    title: `Alarm / Reminder: ${reminder.title}`,
    body: reminder.description || `Scheduled time: ${reminder.category} (${reminder.priority})`,
    actionUrl: '/reminders',
    channels,
    metadata: { reminderId: reminder.id, category: reminder.category },
  });

  if (reminder.recurringSchedule && reminder.recurringSchedule.isActive) {
    const nextRun = computeNextRecurrence({
      currentUtc: effectiveTime,
      frequency: reminder.recurringSchedule.frequency,
      intervalValue: reminder.recurringSchedule.intervalValue,
      timezone: reminder.recurringSchedule.timezone,
    });

    const nextJobId = await enqueueReminderJob({
      reminderId: reminder.id,
      userId: reminder.userId,
      runAt: nextRun,
    });

    await prisma.reminder.update({
      where: { id: reminder.id },
      data: {
        status: 'PENDING',
        scheduledAt: nextRun,
        snoozedUntil: null,
        lastTriggeredAt: new Date(),
        bullmqJobId: nextJobId,
      },
    });
  } else {
    await prisma.reminder.update({
      where: { id: reminder.id },
      data: {
        status: 'TRIGGERED',
        lastTriggeredAt: new Date(),
      },
    });
  }

  await prisma.reminderLog.create({
    data: {
      reminderId: reminder.id,
      userId: reminder.userId,
      action: 'TRIGGERED',
      channel: channels.join(','),
      status: 'DELIVERED',
      notes: sourceJobId ? `Executed via job ${sourceJobId}` : 'Executed via MySQL ticker',
    },
  });

  if (sourceJobId) {
    await prisma.jobExecution
      .updateMany({
        where: { jobId: sourceJobId },
        data: { status: 'COMPLETED', finishedAt: new Date() },
      })
      .catch(() => undefined);
  }

  logger.info({ reminderId: reminder.id }, 'Reminder triggered & delivered');
  return { skipped: false, reminderId: reminder.id };
}
