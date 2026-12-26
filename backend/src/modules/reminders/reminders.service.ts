import { Prisma, ReminderCategory, TaskPriority, NotificationChannel } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { cancelReminderJob, enqueueReminderJob } from '../../queues/reminderQueue';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { safeTimezone } from '../../utils/timezone';

export async function createReminderRecord(params: {
  userId: string;
  title: string;
  description?: string | null;
  category?: ReminderCategory;
  priority?: TaskPriority;
  scheduledAt: Date;
  timezone?: string;
  notifyChannels?: NotificationChannel[];
  soundEnabled?: boolean;
  isRecurring?: boolean;
  frequency?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  intervalValue?: number;
  groupId?: string | null;
  advanceLabel?: string | null;
  metadata?: Prisma.InputJsonValue;
}) {
  const tz = safeTimezone(params.timezone);
  const channels =
    params.notifyChannels && params.notifyChannels.length > 0
      ? params.notifyChannels
      : (['IN_APP', 'WEB_PUSH'] as NotificationChannel[]);

  let recurringScheduleId: string | null = null;
  if (params.isRecurring && params.frequency) {
    const rec = await prisma.recurringSchedule.create({
      data: {
        userId: params.userId,
        frequency: params.frequency,
        intervalValue: params.intervalValue ?? 1,
        timezone: tz,
        startsAt: params.scheduledAt,
      },
    });
    recurringScheduleId = rec.id;
  }

  const reminder = await prisma.reminder.create({
    data: {
      userId: params.userId,
      recurringScheduleId,
      groupId: params.groupId ?? null,
      advanceLabel: params.advanceLabel ?? null,
      title: params.title,
      description: params.description ?? null,
      category: params.category ?? 'GENERAL',
      priority: params.priority ?? 'MEDIUM',
      scheduledAt: params.scheduledAt,
      timezone: tz,
      status: 'PENDING',
      notifyChannels: channels as unknown as Prisma.InputJsonValue,
      soundEnabled: params.soundEnabled ?? true,
      ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
    },
    include: { recurringSchedule: true },
  });

  const jobId = await enqueueReminderJob({
    reminderId: reminder.id,
    userId: params.userId,
    runAt: params.scheduledAt,
  });

  const updated = await prisma.reminder.update({
    where: { id: reminder.id },
    data: { bullmqJobId: jobId },
    include: { recurringSchedule: true },
  });

  await prisma.reminderLog.create({
    data: {
      reminderId: reminder.id,
      userId: params.userId,
      action: 'SCHEDULED',
      channel: channels.join(','),
      status: 'OK',
      notes: `Scheduled for ${params.scheduledAt.toISOString()} (${tz})`,
    },
  });

  return updated;
}

export async function snoozeReminderRecord(userId: string, reminderId: string, minutes: number) {
  const rem = await prisma.reminder.findUnique({ where: { id: reminderId } });
  if (!rem) throw new NotFoundError('Reminder not found');
  if (rem.userId !== userId) throw new ForbiddenError();

  await cancelReminderJob(rem.bullmqJobId);
  const nextRun = new Date(Date.now() + minutes * 60_000);
  const jobId = await enqueueReminderJob({ reminderId: rem.id, userId, runAt: nextRun });

  const updated = await prisma.reminder.update({
    where: { id: rem.id },
    data: { status: 'SNOOZED', snoozedUntil: nextRun, bullmqJobId: jobId },
  });

  await prisma.reminderLog.create({
    data: {
      reminderId: rem.id,
      userId,
      action: 'SNOOZED',
      status: 'OK',
      notes: `Snoozed by ${minutes} minutes until ${nextRun.toISOString()}`,
    },
  });

  return updated;
}

export async function rescheduleReminderRecord(userId: string, reminderId: string, newScheduledAt: Date) {
  const rem = await prisma.reminder.findUnique({ where: { id: reminderId } });
  if (!rem) throw new NotFoundError('Reminder not found');
  if (rem.userId !== userId) throw new ForbiddenError();

  await cancelReminderJob(rem.bullmqJobId);
  const jobId = await enqueueReminderJob({ reminderId: rem.id, userId, runAt: newScheduledAt });

  const updated = await prisma.reminder.update({
    where: { id: rem.id },
    data: { status: 'PENDING', scheduledAt: newScheduledAt, snoozedUntil: null, bullmqJobId: jobId },
  });

  await prisma.reminderLog.create({
    data: {
      reminderId: rem.id,
      userId,
      action: 'RESCHEDULED',
      status: 'OK',
      notes: `Rescheduled to ${newScheduledAt.toISOString()}`,
    },
  });

  return updated;
}

export async function completeReminderRecord(userId: string, reminderId: string) {
  const rem = await prisma.reminder.findUnique({ where: { id: reminderId } });
  if (!rem) throw new NotFoundError('Reminder not found');
  if (rem.userId !== userId) throw new ForbiddenError();

  await cancelReminderJob(rem.bullmqJobId);
  const updated = await prisma.reminder.update({
    where: { id: rem.id },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });

  await prisma.reminderLog.create({
    data: {
      reminderId: rem.id,
      userId,
      action: 'COMPLETED',
      status: 'OK',
    },
  });

  return updated;
}
