import { env } from '../../config/env';

export function isWhatsAppConfigured(): boolean {
  return Boolean(env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN);
}

export async function sendWhatsAppMessage(params: {
  toPhoneNumber: string;
  body: string;
}): Promise<{
  status: 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED';
  providerMessageId?: string;
  errorMessage?: string;
  raw?: unknown;
}> {
  if (!isWhatsAppConfigured()) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      errorMessage: 'Meta WhatsApp Business Cloud API credentials are not configured.',
    };
  }

  const normalized = params.toPhoneNumber.replace(/[^\d]/g, '');
  if (!normalized || normalized.length < 8) {
    return { status: 'FAILED', errorMessage: 'Invalid recipient phone number for WhatsApp API.' };
  }

  try {
    const endpoint = `${env.WHATSAPP_API_URL}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalized,
        type: 'text',
        text: { preview_url: false, body: params.body },
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string };
    };

    if (!resp.ok) {
      return {
        status: 'FAILED',
        errorMessage: data?.error?.message || `WhatsApp API error (${resp.status})`,
        raw: data,
      };
    }

    return {
      status: 'SENT',
      providerMessageId: data?.messages?.[0]?.id,
      raw: data,
    };
  } catch (err) {
    return { status: 'FAILED', errorMessage: (err as Error).message };
  }
}
