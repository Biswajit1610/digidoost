import { getStoredTokens } from '../services/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export type InteractionChannel = 'CALL' | 'WHATSAPP' | 'SMS' | 'MANUAL';

/**
 * Logs a DigiDoost-initiated Call / WhatsApp / SMS click using `fetch(..., { keepalive: true })`
 * so the request completes even when the browser switches to the Phone or WhatsApp app.
 */
export function trackContactInteraction(
  contactId: string | undefined | null,
  channel: InteractionChannel,
  note?: string,
  onDone?: () => void
) {
  if (!contactId) return;
  const tokens = getStoredTokens();
  if (!tokens?.accessToken) return;

  try {
    void fetch(`${API_BASE}/circle/contacts/${encodeURIComponent(contactId)}/log-interaction`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokens.accessToken}`,
      },
      body: JSON.stringify({ channel, note: note?.slice(0, 240) || null }),
    })
      .then(() => {
        if (onDone) onDone();
      })
      .catch(() => undefined);
  } catch {
    // non-blocking best-effort tracking
  }
}
