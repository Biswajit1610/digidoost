import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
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
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [isStandalone, setIsStandalone] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [batteryInfo, setBatteryInfo] = useState<{ pct: number; charging: boolean } | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    const checkStandalone = () => {
      const mql = window.matchMedia?.('(display-mode: standalone)').matches;
      const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsStandalone(Boolean(mql || iosStandalone));
    };
    checkStandalone();

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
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
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const supportsContactsPicker =
    typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window;
  const supportsGeolocation = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const supportsShare = typeof navigator !== 'undefined' && 'share' in navigator;
  const supportsVibration = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const supportsWakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!installPrompt) return 'unavailable';
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') setInstallPrompt(null);
    return res.outcome;
  }, [installPrompt]);

  const pickPhoneContacts = useCallback(
    async (multiple = false): Promise<Array<{ name: string; phone: string; email: string }>> => {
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
          .map((c) => ({
            name: c.name?.[0] || 'Contact',
            phone: c.tel?.[0] || '',
            email: c.email?.[0] || '',
          }));
      } catch {
        return [];
      }
    },
    [supportsContactsPicker]
  );

  const getCurrentPosition = useCallback(
    (): Promise<{ lat: number; lng: number; mapsUrl: string }> =>
      new Promise((resolve, reject) => {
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
      }),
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
    isStandalone,
    batteryInfo,
    canInstall: Boolean(installPrompt),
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
