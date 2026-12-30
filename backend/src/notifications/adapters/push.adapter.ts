import webpush from 'web-push';
import { env } from '../../config/env';

export function isPushConfigured(): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

if (isPushConfigured()) {
  try {
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  } catch {
    // invalid keys caught lazily during send
  }
}

export async function sendWebPushNotification(params: {
  subscription: { endpoint: string; p256dh: string; auth: string };
  title: string;
  body: string;
  url?: string;
}): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED'; statusCode?: number; errorMessage?: string }> {
  if (!isPushConfigured()) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      errorMessage: 'Web Push VAPID keys are not configured.',
    };
  }

  try {
    const res = await webpush.sendNotification(
      {
        endpoint: params.subscription.endpoint,
        keys: { p256dh: params.subscription.p256dh, auth: params.subscription.auth },
      },
      JSON.stringify({
        title: params.title,
        body: params.body,
        url: params.url || '/dashboard',
        icon: '/icons/icon-192.png',
        badge: '/icons/favicon-64.png',
      })
    );
    return { status: 'SENT', statusCode: res.statusCode };
  } catch (err) {
    const webErr = err as { statusCode?: number; message?: string };
    return {
      status: 'FAILED',
      statusCode: webErr.statusCode,
      errorMessage: webErr.message || 'Push send failed',
    };
  }
}
