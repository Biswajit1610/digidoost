import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Contacts } from '@capacitor-community/contacts';
import { ReminderItem } from '../types';

const ALARM_CHANNEL_ID = 'digidoost-alarms';
const SYNCED_IDS_STORAGE_KEY = 'dd_cap_alarm_ids';

export type NativePermState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface NativePermissionSnapshot {
  notifications: NativePermState;
  location: NativePermState;
  contacts: NativePermState;
  camera: NativePermState;
}

let backButtonBound = false;
let channelReady = false;

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return 'web';
  }
}

function normalizePerm(raw: string | undefined): NativePermState {
  if (!raw) return 'prompt';
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'denied';
  return 'prompt';
}

/** Deterministic positive 31-bit integer ID from a reminder UUID so re-syncs replace instead of duplicating. */
function hashReminderId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 2_000_000_000) + 1;
}

export async function ensureNativeAlarmChannel(): Promise<void> {
  if (!isNativeApp() || getNativePlatform() !== 'android' || channelReady) return;
  try {
    await LocalNotifications.createChannel({
      id: ALARM_CHANNEL_ID,
      name: 'Digidoost Alarms & Reminders',
      description: 'Exact alarms, medicine alerts, and scheduled reminders.',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#4F46E5',
    });
    channelReady = true;
  } catch {
    // ignore channel setup errors
  }
}

export async function getNativePermissionStates(): Promise<NativePermissionSnapshot> {
  if (!isNativeApp()) {
    return {
      notifications: 'unsupported',
      location: 'unsupported',
      contacts: 'unsupported',
      camera: 'unsupported',
    };
  }
  const [notif, loc, con, cam] = await Promise.all([
    LocalNotifications.checkPermissions().catch(() => ({ display: 'prompt' })),
    Geolocation.checkPermissions().catch(() => ({ location: 'prompt', coarseLocation: 'prompt' })),
    Contacts.checkPermissions().catch(() => ({ contacts: 'prompt' })),
    Camera.checkPermissions().catch(() => ({ camera: 'prompt', photos: 'prompt' })),
  ]);

  const locState =
    loc.location === 'granted' || loc.coarseLocation === 'granted'
      ? 'granted'
      : loc.location === 'denied' && loc.coarseLocation === 'denied'
      ? 'denied'
      : 'prompt';

  return {
    notifications: normalizePerm(notif.display),
    location: locState,
    contacts: normalizePerm(con.contacts),
    camera: normalizePerm(cam.camera),
  };
}

export async function ensureNativeAlarmPermissions(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const status = await LocalNotifications.checkPermissions();
    let display = status.display;
    if (display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      display = req.display;
    }
    await ensureNativeAlarmChannel();
    return display === 'granted';
  } catch {
    return false;
  }
}

export async function requestNativeCameraPermission(): Promise<NativePermState> {
  if (!isNativeApp()) return 'unsupported';
  try {
    const req = await Camera.requestPermissions({ permissions: ['camera', 'photos'] });
    return normalizePerm(req.camera);
  } catch {
    return 'denied';
  }
}

export async function requestAllNativePermissions(): Promise<NativePermissionSnapshot> {
  if (!isNativeApp()) {
    return getNativePermissionStates();
  }
  await ensureNativeAlarmPermissions().catch(() => false);
  await Geolocation.requestPermissions().catch(() => undefined);
  await Contacts.requestPermissions().catch(() => undefined);
  await Camera.requestPermissions({ permissions: ['camera', 'photos'] }).catch(() => undefined);
  return getNativePermissionStates();
}

export async function scheduleTestNativeAlarm(delaySeconds = 5): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const granted = await ensureNativeAlarmPermissions();
    if (!granted) return false;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 999_001,
          title: '⏰ Digidoost Native Alarm Test',
          body: 'Your Android OS alarm & vibration are working perfectly!',
          channelId: ALARM_CHANNEL_ID,
          schedule: {
            at: new Date(Date.now() + delaySeconds * 1000),
            allowWhileIdle: true,
          },
          extra: { route: '/reminders' },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Syncs future PENDING / SNOOZED reminders into Android/iOS OS-level scheduled alarms
 * so they ring and vibrate even when the app is closed or the phone screen is locked.
 */
export async function syncNativeAlarms(reminders: ReminderItem[]): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const granted = await ensureNativeAlarmPermissions();
    if (!granted) return;

    const nowMs = Date.now();
    const upcoming = reminders
      .filter((r) => r.status === 'PENDING' || r.status === 'SNOOZED')
      .map((r) => ({
        reminder: r,
        atMs: new Date(r.snoozedUntil || r.scheduledAt).getTime(),
      }))
      .filter((x) => Number.isFinite(x.atMs) && x.atMs > nowMs + 5_000)
      .slice(0, 60);

    const nextIds = upcoming.map((x) => hashReminderId(x.reminder.id));

    let prevIds: number[] = [];
    try {
      const raw = localStorage.getItem(SYNCED_IDS_STORAGE_KEY);
      if (raw) prevIds = JSON.parse(raw) as number[];
    } catch {
      prevIds = [];
    }

    const toCancel = Array.from(new Set([...prevIds, ...nextIds]));
    if (toCancel.length > 0) {
      await LocalNotifications.cancel({
        notifications: toCancel.map((id) => ({ id })),
      }).catch(() => undefined);
    }

    if (upcoming.length > 0) {
      await LocalNotifications.schedule({
        notifications: upcoming.map(({ reminder, atMs }) => ({
          id: hashReminderId(reminder.id),
          title: `⏰ ${reminder.title}`,
          body: reminder.description || `${reminder.category} reminder from Digidoost`,
          channelId: ALARM_CHANNEL_ID,
          schedule: {
            at: new Date(atMs),
            allowWhileIdle: true,
          },
          extra: {
            reminderId: reminder.id,
            route: '/reminders',
          },
        })),
      });
    }

    try {
      localStorage.setItem(SYNCED_IDS_STORAGE_KEY, JSON.stringify(nextIds));
    } catch {
      // ignore storage errors
    }
  } catch {
    // keep web UI completely unaffected if a native plugin call throws
  }
}

export async function nativeVibrate(durationMs = 250): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await Haptics.vibrate({ duration: durationMs });
    return true;
  } catch {
    try {
      await Haptics.impact({ style: ImpactStyle.Medium });
      return true;
    } catch {
      return false;
    }
  }
}

export async function nativeGetCurrentPosition(): Promise<{ lat: number; lng: number; mapsUrl: string }> {
  const perm = await Geolocation.checkPermissions();
  if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
    const req = await Geolocation.requestPermissions();
    if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
      throw new Error('Location permission denied. Enable GPS access in phone Settings.');
    }
  }
  const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 12_000 });
  const lat = Number(pos.coords.latitude.toFixed(6));
  const lng = Number(pos.coords.longitude.toFixed(6));
  return {
    lat,
    lng,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
  };
}

export async function nativePickContacts(): Promise<Array<{ name: string; phone: string; email: string }>> {
  const perm = await Contacts.checkPermissions();
  if (perm.contacts !== 'granted') {
    const req = await Contacts.requestPermissions();
    if (req.contacts !== 'granted') {
      return [];
    }
  }
  const res = await Contacts.getContacts({
    projection: {
      name: true,
      phones: true,
      emails: true,
    },
  });
  return (res.contacts || [])
    .map((c) => ({
      name: c.name?.display || [c.name?.given, c.name?.family].filter(Boolean).join(' ').trim() || '',
      phone: c.phones?.[0]?.number || '',
      email: c.emails?.[0]?.address || '',
    }))
    .filter((c) => c.name || c.phone)
    .slice(0, 500);
}

export async function nativeCapturePhotoDataUrl(): Promise<string | null> {
  if (!isNativeApp()) return null;
  const perm = await Camera.checkPermissions();
  if (perm.camera !== 'granted' || perm.photos !== 'granted') {
    await Camera.requestPermissions({ permissions: ['camera', 'photos'] }).catch(() => undefined);
  }
  const photo = await Camera.getPhoto({
    quality: 80,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Prompt,
  });
  return photo.dataUrl || null;
}

export function bindNativeBackButton(): void {
  if (!isNativeApp() || backButtonBound) return;
  backButtonBound = true;
  void CapApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack || window.history.length > 1) {
      window.history.back();
    } else {
      void CapApp.minimizeApp();
    }
  });
}
