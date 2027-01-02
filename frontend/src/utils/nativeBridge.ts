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
  exactAlarm: NativePermState;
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

export async function checkExactAlarmPermission(): Promise<NativePermState> {
  if (!isNativeApp() || getNativePlatform() !== 'android') return 'unsupported';
  try {
    const res = await LocalNotifications.checkExactNotificationSetting();
    return normalizePerm(res.exact_alarm);
  } catch {
    return 'unsupported';
  }
}

export async function openExactAlarmSettings(): Promise<NativePermState> {
  if (!isNativeApp() || getNativePlatform() !== 'android') return 'unsupported';
  try {
    const res = await LocalNotifications.changeExactNotificationSetting();
    return normalizePerm(res.exact_alarm);
  } catch {
    return 'denied';
  }
}

export async function getNativePermissionStates(): Promise<NativePermissionSnapshot> {
  if (!isNativeApp()) {
    return {
      notifications: 'unsupported',
      exactAlarm: 'unsupported',
      location: 'unsupported',
      contacts: 'unsupported',
      camera: 'unsupported',
    };
  }
  const [notif, exactAlarm, loc, con, cam] = await Promise.all([
    LocalNotifications.checkPermissions().catch(() => ({ display: 'prompt' })),
    checkExactAlarmPermission(),
    Geolocation.checkPermissions().catch(() => ({ location: 'prompt', coarseLocation: 'prompt' })),
    Contacts.checkPermissions().catch(() => ({ contacts: 'prompt' })),
    Camera.checkPermissions().catch(() => ({ camera: 'prompt', photos: 'prompt' })),
  ]);

  const locState: NativePermState =
    loc.location === 'granted' || loc.coarseLocation === 'granted'
      ? 'granted'
      : loc.location === 'denied' && loc.coarseLocation === 'denied'
      ? 'denied'
      : 'prompt';

  return {
    notifications: normalizePerm(notif.display),
    exactAlarm,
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

export async function requestNativeLocationPermission(): Promise<NativePermState> {
  if (!isNativeApp()) return 'unsupported';
  try {
    const req = await Geolocation.requestPermissions();
    if (req.location === 'granted' || req.coarseLocation === 'granted') return 'granted';
    if (req.location === 'denied' && req.coarseLocation === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'denied';
  }
}

export async function requestNativeContactsPermission(): Promise<NativePermState> {
  if (!isNativeApp()) return 'unsupported';
  try {
    const req = await Contacts.requestPermissions();
    return normalizePerm(req.contacts);
  } catch {
    return 'denied';
  }
}

export async function requestNativeCameraPermission(): Promise<NativePermState> {
  if (!isNativeApp()) return 'unsupported';
  try {
    const req = await Camera.requestPermissions({ permissions: ['camera'] });
    return normalizePerm(req.camera);
  } catch {
    return 'denied';
  }
}

export async function requestAllNativePermissions(): Promise<NativePermissionSnapshot> {
  if (!isNativeApp()) {
    return getNativePermissionStates();
  }
  const current = await getNativePermissionStates();

  if (current.notifications !== 'granted') {
    await ensureNativeAlarmPermissions().catch(() => false);
  } else {
    await ensureNativeAlarmChannel();
  }
  if (current.location !== 'granted') {
    await Geolocation.requestPermissions().catch(() => undefined);
  }
  if (current.contacts !== 'granted') {
    await Contacts.requestPermissions().catch(() => undefined);
  }
  if (current.camera !== 'granted') {
    await Camera.requestPermissions({ permissions: ['camera'] }).catch(() => undefined);
  }

  return getNativePermissionStates();
}

export function onNativeAppResume(callback: () => void): () => void {
  if (!isNativeApp()) return () => undefined;
  let handle: { remove: () => Promise<void> } | null = null;
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) callback();
  }).then((h) => {
    handle = h;
  });
  return () => {
    if (handle) void handle.remove();
  };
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
        notifications: upcoming.map(({ reminder, atMs }) => {
          const meta = (reminder.metadata || {}) as { spokenMessage?: string };
          const bodyMsg = (meta.spokenMessage || reminder.description || reminder.title).trim();
          return {
            id: hashReminderId(reminder.id),
            title: `⏰ ${reminder.title}`,
            body: bodyMsg,
            channelId: ALARM_CHANNEL_ID,
            schedule: {
              at: new Date(atMs),
              allowWhileIdle: true,
            },
            extra: {
              reminderId: reminder.id,
              route: '/reminders',
            },
          };
        }),
      });
    }

    // Also schedule background Android TextToSpeech broadcast so alarms speak the exact message even when closed!
    const bridge = getNativeBridge();
    if (bridge?.scheduleSpokenAlarmsJson) {
      const spokenPayload = upcoming.map(({ reminder, atMs }) => {
        const meta = (reminder.metadata || {}) as { spokenMessage?: string };
        return {
          id: hashReminderId(reminder.id),
          atMs,
          text: (meta.spokenMessage || reminder.title || '').trim(),
        };
      });
      bridge.scheduleSpokenAlarmsJson(JSON.stringify(spokenPayload));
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
  const byName = new Map<string, { name: string; phone: string; email: string }>();
  for (const c of res.contacts || []) {
    const rawPhone = c.phones?.find((p) => p?.number?.trim())?.number || '';
    const cleanedPhone = rawPhone.replace(/[^\d+\s()-]/g, '').trim();
    const phone =
      cleanedPhone.length <= 32 ? cleanedPhone : cleanedPhone.replace(/[^\d+]/g, '').slice(0, 32);
    const rawName = (
      c.name?.display ||
      [c.name?.given, c.name?.family].filter(Boolean).join(' ')
    )
      .replace(/\s+/g, ' ')
      .trim();
    const name = (rawName || phone).slice(0, 120);
    if (!name) continue;
    const rawEmail = (c.emails?.[0]?.address || '').trim();
    const email = rawEmail.includes('@') && rawEmail.length <= 255 ? rawEmail : '';
    const key = name.toLowerCase();
    const prev = byName.get(key);
    if (!prev || (!prev.phone && phone)) {
      byName.set(key, {
        name,
        phone: phone || prev?.phone || '',
        email: email || prev?.email || '',
      });
    }
  }
  return Array.from(byName.values()).slice(0, 5000);
}

export async function nativeCapturePhotoDataUrl(): Promise<string | null> {
  if (!isNativeApp()) return null;
  const perm = await Camera.checkPermissions();
  if (perm.camera !== 'granted') {
    await Camera.requestPermissions({ permissions: ['camera'] }).catch(() => undefined);
  }
  const photo = await Camera.getPhoto({
    quality: 80,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Prompt,
  });
  return photo.dataUrl || null;
}

export interface NativeAppVersionInfo {
  versionCode: number;
  versionName: string;
  activeWebVersion: string;
  hasOtaBridge: boolean;
}

export interface NativeUpdateProgressEvent {
  kind: 'ota' | 'apk';
  stage: 'downloading' | 'verifying' | 'extracting' | 'ready' | 'installing' | 'permission_needed' | 'error';
  progress: number;
  message?: string;
}

interface DigidoostNativeWindowBridge {
  isIgnoringBatteryOptimizations?: () => boolean;
  openBatterySettings?: () => void;
  getAppVersionJson?: () => string;
  applyWebOtaUpdate?: (zipUrl: string, targetWebVersion: string, expectedSha256: string) => void;
  downloadAndInstallApk?: (apkUrl: string, versionName: string) => void;
  scheduleSpokenAlarmsJson?: (jsonArray: string) => void;
}

function getNativeBridge(): DigidoostNativeWindowBridge | null {
  if (!isNativeApp() || getNativePlatform() !== 'android') return null;
  try {
    return (window as Window & { DigidoostNative?: DigidoostNativeWindowBridge }).DigidoostNative || null;
  } catch {
    return null;
  }
}

export function getNativeBatteryUnrestricted(): boolean | null {
  const bridge = getNativeBridge();
  if (!bridge?.isIgnoringBatteryOptimizations) return null;
  try {
    return Boolean(bridge.isIgnoringBatteryOptimizations());
  } catch {
    return null;
  }
}

export function openNativeBatterySettings(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.openBatterySettings) return false;
  try {
    bridge.openBatterySettings();
    return true;
  } catch {
    return false;
  }
}

export function getNativeAppVersion(): NativeAppVersionInfo | null {
  const bridge = getNativeBridge();
  if (!bridge?.getAppVersionJson) return null;
  try {
    const parsed = JSON.parse(bridge.getAppVersionJson()) as Partial<NativeAppVersionInfo>;
    return {
      versionCode: Number(parsed.versionCode) || 0,
      versionName: String(parsed.versionName || ''),
      activeWebVersion: String(parsed.activeWebVersion || ''),
      hasOtaBridge: Boolean(parsed.hasOtaBridge),
    };
  } catch {
    return null;
  }
}

export function startNativeOtaUpdate(zipUrl: string, targetWebVersion: string, expectedSha256 = ''): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.applyWebOtaUpdate) return false;
  try {
    bridge.applyWebOtaUpdate(zipUrl, targetWebVersion, expectedSha256);
    return true;
  } catch {
    return false;
  }
}

export function startNativeApkUpdate(apkUrl: string, versionName: string): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.downloadAndInstallApk) return false;
  try {
    bridge.downloadAndInstallApk(apkUrl, versionName);
    return true;
  } catch {
    return false;
  }
}

export function onNativeUpdateProgress(handler: (ev: NativeUpdateProgressEvent) => void): () => void {
  const listener = (e: Event) => {
    const detail = (e as CustomEvent<NativeUpdateProgressEvent>).detail;
    if (detail && detail.stage) handler(detail);
  };
  window.addEventListener('dd-update-progress', listener);
  return () => window.removeEventListener('dd-update-progress', listener);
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
