import { NotificationChannel, NotificationType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isWithinQuietHours } from '../utils/timezone';
import { sendEmailNotification } from './adapters/email.adapter';
import { sendWebPushNotification } from './adapters/push.adapter';
import { sendSmsNotification } from './adapters/sms.adapter';
import { sendWhatsAppMessage } from './adapters/whatsapp.adapter';

export interface DispatchNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  actionUrl?: string;
  channels: NotificationChannel[];
  bypassQuietHours?: boolean;
  metadata?: Record<string, unknown>;
}

export async function dispatchUserNotification(input: DispatchNotificationInput) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    include: {
      profile: true,
      preferences: true,
      pushSubscriptions: { where: { isActive: true } },
    },
  });

  if (!user) throw new Error('User not found for notification dispatch');

  const notification = await prisma.notification.create({
    data: {
      userId: user.id,
      type: input.type,
      title: input.title,
      body: input.body,
      actionUrl: input.actionUrl ?? null,
      metadata: (input.metadata as object) ?? undefined,
    },
  });

  const pref = user.preferences;
  const inQuietHours =
    !input.bypassQuietHours &&
    Boolean(pref) &&
    isWithinQuietHours({
      enabled: pref!.quietHoursEnabled,
      startHHMM: pref!.quietHoursStart,
      endHHMM: pref!.quietHoursEnd,
      timezone: pref!.timezone,
    });

  const results: Array<{ channel: NotificationChannel; status: string; error?: string }> = [];

  for (const channel of input.channels) {
    if (channel === 'IN_APP') {
      await prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId: user.id,
          channel: 'IN_APP',
          recipient: user.email,
          status: 'DELIVERED',
          attemptCount: 1,
          lastAttemptAt: new Date(),
        },
      });
      results.push({ channel, status: 'DELIVERED' });
      continue;
    }

    if (inQuietHours) {
      await prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId: user.id,
          channel,
          recipient: user.email,
          status: 'SKIPPED_QUIET_HOURS',
          attemptCount: 0,
        },
      });
      results.push({ channel, status: 'SKIPPED_QUIET_HOURS' });
      continue;
    }

    if (channel === 'EMAIL') {
      const res = await sendEmailNotification({
        to: user.email,
        subject: input.title,
        text: input.body,
      });
      await prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId: user.id,
          channel: 'EMAIL',
          recipient: user.email,
          status: res.status,
          providerMessageId: res.providerMessageId,
          errorMessage: res.errorMessage,
          attemptCount: 1,
          lastAttemptAt: new Date(),
        },
      });
      results.push({ channel, status: res.status, error: res.errorMessage });
      continue;
    }

    if (channel === 'WEB_PUSH') {
      if (user.pushSubscriptions.length === 0) {
        await prisma.notificationDelivery.create({
          data: {
            notificationId: notification.id,
            userId: user.id,
            channel: 'WEB_PUSH',
            recipient: 'no-active-subscription',
            status: 'SKIPPED_UNCONFIGURED',
            errorMessage: 'No active browser push subscription registered for this user.',
          },
        });
        results.push({ channel, status: 'SKIPPED_UNCONFIGURED' });
      } else {
        for (const sub of user.pushSubscriptions) {
          const res = await sendWebPushNotification({
            subscription: sub,
            title: input.title,
            body: input.body,
            url: input.actionUrl,
          });
          if (res.statusCode === 410 || res.statusCode === 404) {
            await prisma.pushSubscription.update({ where: { id: sub.id }, data: { isActive: false } });
          }
          await prisma.notificationDelivery.create({
            data: {
              notificationId: notification.id,
              userId: user.id,
              channel: 'WEB_PUSH',
              recipient: sub.endpoint.slice(0, 200),
              status: res.status,
              errorMessage: res.errorMessage,
              attemptCount: 1,
              lastAttemptAt: new Date(),
            },
          });
          results.push({ channel, status: res.status, error: res.errorMessage });
        }
      }
      continue;
    }

    if (channel === 'WHATSAPP') {
      const targetPhone = user.profile?.whatsappNumber || user.profile?.phoneNumber || '';
      const res = await sendWhatsAppMessage({
        toPhoneNumber: targetPhone,
        body: `*${input.title}*\n${input.body}`,
      });
      await prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId: user.id,
          channel: 'WHATSAPP',
          recipient: targetPhone || 'unconfigured-number',
          status: res.status,
          providerMessageId: res.providerMessageId,
          errorMessage: res.errorMessage,
          providerResponse: res.raw ? (res.raw as object) : undefined,
          attemptCount: 1,
          lastAttemptAt: new Date(),
        },
      });
      results.push({ channel, status: res.status, error: res.errorMessage });
      continue;
    }

    if (channel === 'SMS') {
      const targetPhone = user.profile?.phoneNumber || '';
      const res = await sendSmsNotification({
        toPhoneNumber: targetPhone,
        body: `${input.title}: ${input.body}`,
      });
      await prisma.notificationDelivery.create({
        data: {
          notificationId: notification.id,
          userId: user.id,
          channel: 'SMS',
          recipient: targetPhone || 'unconfigured-number',
          status: res.status,
          providerMessageId: res.providerMessageId,
          errorMessage: res.errorMessage,
          attemptCount: 1,
          lastAttemptAt: new Date(),
        },
      });
      results.push({ channel, status: res.status, error: res.errorMessage });
    }
  }

  return { notificationId: notification.id, externalResults: results };
}
