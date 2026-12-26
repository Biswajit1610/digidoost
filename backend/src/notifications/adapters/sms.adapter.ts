import { env } from '../../config/env';

export function isSmsConfigured(): boolean {
  if (env.SMS_PROVIDER === 'webhook') {
    return Boolean(env.SMS_WEBHOOK_URL);
  }
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER);
}

export async function sendSmsNotification(params: {
  toPhoneNumber: string;
  body: string;
}): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED'; providerMessageId?: string; errorMessage?: string }> {
  if (!isSmsConfigured()) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      errorMessage: 'SMS gateway not configured (configure Twilio or SMS_WEBHOOK_URL in .env).',
    };
  }

  try {
    if (env.SMS_PROVIDER === 'webhook' && env.SMS_WEBHOOK_URL) {
      const resp = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${env.SMS_WEBHOOK_TOKEN}` } : {}),
        },
        body: JSON.stringify({ to: params.toPhoneNumber, body: params.body }),
      });
      const json = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!resp.ok) {
        return { status: 'FAILED', errorMessage: json.message || `Webhook HTTP ${resp.status}` };
      }
      return { status: 'SENT', providerMessageId: json.id || `webhook-${Date.now()}` };
    }

    const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const url = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
    const form = new URLSearchParams({
      To: params.toPhoneNumber,
      From: env.TWILIO_FROM_NUMBER,
      Body: params.body,
    });
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const data = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!resp.ok) {
      return { status: 'FAILED', errorMessage: data.message || `Twilio HTTP ${resp.status}` };
    }
    return { status: 'SENT', providerMessageId: data.sid };
  } catch (err) {
    return { status: 'FAILED', errorMessage: (err as Error).message };
  }
}
