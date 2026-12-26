export type AlarmToneId = 'chime' | 'bell' | 'urgent' | 'melody' | 'custom';

export interface CustomRingtoneMeta {
  name: string;
  type: string;
  size: number;
  updatedAt: string;
}

interface StoredRingtoneRecord {
  key: 'custom_alarm';
  blob: Blob;
  meta: CustomRingtoneMeta;
}

const DB_NAME = 'digidoost_ringtones';
const DB_VERSION = 1;
const STORE_NAME = 'files';
const RECORD_KEY = 'custom_alarm' as const;
const TONE_STORAGE_KEY = 'digidoost_alarm_tone';
const MAX_RINGTONE_BYTES = 10 * 1024 * 1024; // 10 MB

export const BUILTIN_ALARM_TONES: Array<{
  id: Exclude<AlarmToneId, 'custom'>;
  labelEn: string;
  labelBn: string;
  labelHi: string;
  intervalMs: number;
}> = [
  { id: 'chime', labelEn: 'Classic Chime', labelBn: 'ক্লাসিক চাইম', labelHi: 'क्लासिक चाइम', intervalMs: 2400 },
  { id: 'bell', labelEn: 'Morning Bell', labelBn: 'সকালের ঘণ্টা', labelHi: 'सुबह की घंटी', intervalMs: 2200 },
  { id: 'urgent', labelEn: 'Urgent Beep', labelBn: 'জরুরি বিপ', labelHi: 'तेज़ बीप', intervalMs: 1400 },
  { id: 'melody', labelEn: 'Soft Melody', labelBn: 'মিষ্টি মেলোডি', labelHi: 'सॉफ्ट मेलोडी', intervalMs: 2900 },
];

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

let sharedCtx: AudioContext | null = null;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let loopAudio: HTMLAudioElement | null = null;
let loopBlobUrl: string | null = null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let previewAudio: HTMLAudioElement | null = null;
let previewBlobUrl: string | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx = window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new AudioCtx();
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => undefined);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function unlockAlarmAudioCtx() {
  const ctx = getAudioCtx();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

function openRingtoneDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening ringtone DB'));
  });
}

export function getSelectedAlarmTone(): AlarmToneId {
  try {
    const saved = localStorage.getItem(TONE_STORAGE_KEY);
    if (saved === 'chime' || saved === 'bell' || saved === 'urgent' || saved === 'melody' || saved === 'custom') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'chime';
}

export function setSelectedAlarmTone(tone: AlarmToneId): void {
  try {
    localStorage.setItem(TONE_STORAGE_KEY, tone);
  } catch {
    // ignore storage errors
  }
}

export async function saveCustomRingtone(file: File): Promise<CustomRingtoneMeta> {
  const isAudioExt = /\.(mp3|wav|m4a|ogg|opus|aac|flac|webm)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && !isAudioExt) {
    throw new Error('Please choose a valid audio file (MP3, WAV, M4A, OGG, or AAC).');
  }
  if (file.size > MAX_RINGTONE_BYTES) {
    throw new Error('Audio file is too large. Please pick a ringtone under 10 MB.');
  }
  const meta: CustomRingtoneMeta = {
    name: file.name.slice(0, 120),
    type: file.type || 'audio/mpeg',
    size: file.size,
    updatedAt: new Date().toISOString(),
  };
  const db = await openRingtoneDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const record: StoredRingtoneRecord = { key: RECORD_KEY, blob: file, meta };
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save ringtone.'));
  });
  setSelectedAlarmTone('custom');
  return meta;
}

export async function getCustomRingtoneMeta(): Promise<CustomRingtoneMeta | null> {
  try {
    const db = await openRingtoneDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => {
        const rec = req.result as StoredRingtoneRecord | undefined;
        resolve(rec?.meta ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function getCustomRingtoneBlob(): Promise<Blob | null> {
  try {
    const db = await openRingtoneDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => {
        const rec = req.result as StoredRingtoneRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCustomRingtone(): Promise<void> {
  try {
    const db = await openRingtoneDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  if (getSelectedAlarmTone() === 'custom') {
    setSelectedAlarmTone('chime');
  }
}

export function playBuiltinToneOnce(tone: Exclude<AlarmToneId, 'custom'> = 'chime'): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;

    const specs: Record<
      Exclude<AlarmToneId, 'custom'>,
      { freqs: number[]; step: number; dur: number; type: OscillatorType; peak: number }
    > = {
      chime: { freqs: [659.25, 783.99, 1046.5, 1318.5], step: 0.13, dur: 0.34, type: 'triangle', peak: 0.28 },
      bell: { freqs: [880, 1174.66, 880, 1174.66], step: 0.22, dur: 0.42, type: 'sine', peak: 0.34 },
      urgent: { freqs: [1040, 0, 1040, 0, 1240], step: 0.12, dur: 0.11, type: 'square', peak: 0.18 },
      melody: { freqs: [523.25, 659.25, 783.99, 987.77, 1046.5], step: 0.18, dur: 0.45, type: 'sine', peak: 0.26 },
    };

    const s = specs[tone] || specs.chime;
    s.freqs.forEach((freq, idx) => {
      if (freq <= 0) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = s.type;
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + idx * s.step;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(s.peak, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + s.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + s.dur + 0.02);
    });
  } catch {
    // autoplay fallback
  }
}

export function stopAlarmPreview(): void {
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (previewAudio) {
    try {
      previewAudio.pause();
      previewAudio.currentTime = 0;
    } catch {
      // ignore
    }
    previewAudio = null;
  }
  if (previewBlobUrl) {
    URL.revokeObjectURL(previewBlobUrl);
    previewBlobUrl = null;
  }
}

export async function previewAlarmTone(tone: AlarmToneId, onEnded?: () => void): Promise<void> {
  stopAlarmPreview();
  if (tone === 'custom') {
    const blob = await getCustomRingtoneBlob();
    if (!blob) {
      playBuiltinToneOnce('chime');
      onEnded?.();
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    previewBlobUrl = url;
    previewAudio = audio;
    audio.onended = () => {
      if (previewAudio === audio) {
        stopAlarmPreview();
        onEnded?.();
      }
    };
    previewTimer = setTimeout(() => {
      if (previewAudio === audio) {
        stopAlarmPreview();
        onEnded?.();
      }
    }, 6000);
    await audio.play().catch(() => {
      stopAlarmPreview();
      playBuiltinToneOnce('chime');
      onEnded?.();
    });
    return;
  }
  playBuiltinToneOnce(tone);
  previewTimer = setTimeout(() => onEnded?.(), 1200);
}

export function stopSelectedAlarmLoop(): void {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  if (loopAudio) {
    try {
      loopAudio.pause();
      loopAudio.currentTime = 0;
    } catch {
      // ignore
    }
    loopAudio = null;
  }
  if (loopBlobUrl) {
    URL.revokeObjectURL(loopBlobUrl);
    loopBlobUrl = null;
  }
}

export function startSelectedAlarmLoop(): void {
  stopSelectedAlarmLoop();
  const tone = getSelectedAlarmTone();

  if (tone === 'custom') {
    void (async () => {
      const blob = await getCustomRingtoneBlob();
      if (!blob) {
        playBuiltinToneOnce('chime');
        loopTimer = setInterval(() => playBuiltinToneOnce('chime'), 2400);
        return;
      }
      // Make sure another stop() didn't happen before blob finished loading
      if (loopAudio) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.loop = true;
      loopBlobUrl = url;
      loopAudio = audio;
      try {
        await audio.play();
      } catch {
        stopSelectedAlarmLoop();
        playBuiltinToneOnce('chime');
        loopTimer = setInterval(() => playBuiltinToneOnce('chime'), 2400);
      }
    })();
    return;
  }

  const preset = BUILTIN_ALARM_TONES.find((p) => p.id === tone) || BUILTIN_ALARM_TONES[0];
  playBuiltinToneOnce(preset.id);
  loopTimer = setInterval(() => {
    playBuiltinToneOnce(preset.id);
  }, preset.intervalMs);
}
