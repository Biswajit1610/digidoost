import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isNativeApp,
  nativeGetCurrentPosition,
  nativePickContacts,
  nativeVibrate,
} from '../utils/nativeBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

declare global {
  interface Window {
    __ddInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

// Module-level singleton so EVERY component shares the exact live install prompt
// (even when `beforeinstallprompt` fires during initial page load before React mounts!)
let sharedInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();
let globalListenersBound = false;

function notifyInstallListeners(ev: BeforeInstallPromptEvent | null) {
  sharedInstallPrompt = ev;
  if (typeof window !== 'undefined') window.__ddInstallPrompt = ev;
  installListeners.forEach((fn) => fn(ev));
}

function bindGlobalInstallListeners() {
  if (typeof window === 'undefined' || globalListenersBound) return;
  globalListenersBound = true;

  if (window.__ddInstallPrompt) {
    sharedInstallPrompt = window.__ddInstallPrompt;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    notifyInstallListeners(e as BeforeInstallPromptEvent);
  });

  window.addEventListener('dd-install-available', () => {
    if (window.__ddInstallPrompt) {
      notifyInstallListeners(window.__ddInstallPrompt);
    }
  });

  window.addEventListener('appinstalled', () => {
    notifyInstallListeners(null);
  });

  window.addEventListener('dd-app-installed', () => {
    notifyInstallListeners(null);
  });
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mql = window.matchMedia?.('(display-mode: standalone)').matches;
  const wco = window.matchMedia?.('(display-mode: window-controls-overlay)').matches;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(mql || wco || iosStandalone);
}

export function normalizeIndianPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildPhoneCallUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export function buildSmsUrl(phone: string, body?: string): string {
  const clean = phone.replace(/[^\d+]/g, '');
  return body ? `sms:${clean}?body=${encodeURIComponent(body)}` : `sms:${clean}`;
}

export function buildWhatsAppUrl(phone: string, message?: string): string {
  const num = normalizeIndianPhone(phone);
  const query = message ? `phone=${num}&text=${encodeURIComponent(message)}` : `phone=${num}`;
  if (isNativeApp()) {
    return `whatsapp://send?${query}`;
  }
  return message ? `https://wa.me/${num}?text=${encodeURIComponent(message)}` : `https://wa.me/${num}`;
}

export function buildUpiPayUrl(params: { vpa: string; payeeName: string; amount?: number; note?: string }): string {
  const q = new URLSearchParams({
    pa: params.vpa.trim(),
    pn: params.payeeName.trim() || 'Digidoost Friend',
    cu: 'INR',
  });
  if (params.amount && params.amount > 0) q.set('am', params.amount.toFixed(2));
  if (params.note?.trim()) q.set('tn', params.note.trim());
  return `upi://pay?${q.toString()}`;
}

export function buildGoogleMapsUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function useMobileCapabilities() {
  bindGlobalInstallListeners();

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedInstallPrompt || (typeof window !== 'undefined' ? window.__ddInstallPrompt || null : null)
  );
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [isStandalone, setIsStandalone] = useState(() => checkIsStandalone());
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [batteryInfo, setBatteryInfo] = useState<{ pct: number; charging: boolean } | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    const syncStandalone = () => setIsStandalone(checkIsStandalone());
    syncStandalone();

    const onPromptChange = (ev: BeforeInstallPromptEvent | null) => setInstallPrompt(ev);
    installListeners.add(onPromptChange);
    if (sharedInstallPrompt || window.__ddInstallPrompt) {
      setInstallPrompt(sharedInstallPrompt || window.__ddInstallPrompt || null);
    }

    const onAppInstalled = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    const mql = window.matchMedia?.('(display-mode: standalone)');
    mql?.addEventListener?.('change', syncStandalone);

    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('dd-app-installed', onAppInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const navWithBattery = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (navWithBattery.getBattery) {
      navWithBattery
        .getBattery()
        .then((bat) => {
          const update = () => setBatteryInfo({ pct: Math.round(bat.level * 100), charging: bat.charging });
          update();
          bat.addEventListener('levelchange', update);
          bat.addEventListener('chargingchange', update);
        })
        .catch(() => undefined);
    }

    return () => {
      installListeners.delete(onPromptChange);
      mql?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('dd-app-installed', onAppInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const nativeMode = isNativeApp();
  const supportsContactsPicker =
    nativeMode || (typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window);
  const supportsGeolocation = nativeMode || (typeof navigator !== 'undefined' && 'geolocation' in navigator);
  const supportsShare = typeof navigator !== 'undefined' && 'share' in navigator;
  const supportsVibration = nativeMode || (typeof navigator !== 'undefined' && 'vibrate' in navigator);
  const supportsWakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const ev = sharedInstallPrompt || (typeof window !== 'undefined' ? window.__ddInstallPrompt : null);
    if (!ev) return 'unavailable';
    try {
      await ev.prompt();
      const res = await ev.userChoice;
      notifyInstallListeners(null);
      if (res.outcome === 'accepted') {
        setIsStandalone(true);
      }
      return res.outcome;
    } catch {
      notifyInstallListeners(null);
      return 'unavailable';
    }
  }, []);

  const pickPhoneContacts = useCallback(
    async (multiple = false): Promise<Array<{ name: string; phone: string; email: string }>> => {
      if (isNativeApp()) {
        try {
          return await nativePickContacts();
        } catch {
          return [];
        }
      }
      if (!supportsContactsPicker) return [];
      try {
        const nav = navigator as Navigator & {
          contacts: {
            select: (
              props: string[],
              opts?: { multiple?: boolean }
            ) => Promise<Array<{ name?: string[]; tel?: string[]; email?: string[] }>>;
          };
        };
        const results = await nav.contacts.select(['name', 'tel', 'email'], { multiple });
        return (results || [])
          .filter((c) => c.name?.[0] || c.tel?.[0])
          .map((c) => {
            const phone = (c.tel?.[0] || '').trim();
            const rawName = (c.name?.[0] || '').trim();
            return {
              name: rawName || phone || 'Contact',
              phone,
              email: (c.email?.[0] || '').trim(),
            };
          });
      } catch {
        return [];
      }
    },
    [supportsContactsPicker]
  );

  const getCurrentPosition = useCallback(
    (): Promise<{ lat: number; lng: number; mapsUrl: string }> => {
      if (isNativeApp()) {
        return nativeGetCurrentPosition();
      }
      return new Promise((resolve, reject) => {
        if (!supportsGeolocation) {
          reject(new Error('Geolocation service is unavailable in this browser.'));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = Number(pos.coords.latitude.toFixed(6));
            const lng = Number(pos.coords.longitude.toFixed(6));
            resolve({
              lat,
              lng,
              mapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
            });
          },
          (err) => reject(new Error(err.message || 'Could not determine location.')),
          { enableHighAccuracy: true, timeout: 10_000 }
        );
      });
    },
    [supportsGeolocation]
  );

  const shareText = useCallback(
    async (title: string, text: string, url?: string): Promise<boolean> => {
      if (supportsShare) {
        try {
          await navigator.share({ title, text, url });
          return true;
        } catch {
          return false;
        }
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText([title, text, url].filter(Boolean).join('\n'));
        return true;
      }
      return false;
    },
    [supportsShare]
  );

  const vibrate = useCallback(
    (pattern: number | number[] = [220, 100, 220]): boolean => {
      if (isNativeApp()) {
        const ms = Array.isArray(pattern) ? pattern[0] || 220 : pattern;
        void nativeVibrate(ms);
        return true;
      }
      if (!supportsVibration) return false;
      return navigator.vibrate(pattern);
    },
    [supportsVibration]
  );

  const toggleWakeLock = useCallback(async () => {
    if (!supportsWakeLock) return false;
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
        return false;
      }
      const nav = navigator as Navigator & {
        wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      wakeLockRef.current = await nav.wakeLock.request('screen');
      setWakeLockActive(true);
      return true;
    } catch {
      return false;
    }
  }, [supportsWakeLock]);

  return {
    isOnline,
    isStandalone: isStandalone || nativeMode,
    batteryInfo,
    canInstall: !nativeMode && Boolean(installPrompt),
    supportsContactsPicker,
    supportsGeolocation,
    supportsShare,
    supportsVibration,
    supportsWakeLock,
    wakeLockActive,
    promptInstall,
    pickPhoneContacts,
    getCurrentPosition,
    shareText,
    vibrate,
    toggleWakeLock,
  };
}
