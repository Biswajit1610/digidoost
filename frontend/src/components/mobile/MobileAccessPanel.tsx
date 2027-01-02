import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlarmClockCheck,
  BatteryCharging,
  BellRing,
  Camera,
  CheckCircle2,
  Download,
  MapPin,
  Mic,
  Music2,
  Play,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Upload,
  Users,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {
  ensureNativeAlarmPermissions,
  getNativeBatteryUnrestricted,
  getNativePermissionStates,
  isNativeApp,
  nativeCapturePhotoDataUrl,
  onNativeAppResume,
  openExactAlarmSettings,
  openNativeBatterySettings,
  requestAllNativePermissions,
  requestNativeCameraPermission,
  requestNativeContactsPermission,
  requestNativeLocationPermission,
  scheduleTestNativeAlarm,
} from '../../utils/nativeBridge';
import {
  AlarmToneId,
  BUILTIN_ALARM_TONES,
  clearCustomRingtone,
  CustomRingtoneMeta,
  getCustomRingtoneMeta,
  getSelectedAlarmTone,
  previewAlarmTone,
  saveCustomRingtone,
  setSelectedAlarmTone,
  stopAlarmPreview,
  unlockAlarmAudioCtx,
} from '../../utils/alarmAudio';
import { useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { Badge, Modal } from '../ui/Primitives';
import { ANDROID_APK_URL, ANDROID_APK_VERSION, InstallAppPrompt } from '../ui/InstallAppPrompt';
import { CheckForUpdatesRow } from '../ui/AppUpdateBanner';

type PermState = 'granted' | 'prompt' | 'denied' | 'unsupported';

const MOBILE_SETUP_KEY = 'dd_mobile_setup_seen';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AlarmRingtonePicker({ compact = false }: { compact?: boolean }) {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const fileRef = useRef<HTMLInputElement>(null);

  const [selected, setSelected] = useState<AlarmToneId>(() => getSelectedAlarmTone());
  const [customMeta, setCustomMeta] = useState<CustomRingtoneMeta | null>(null);
  const [playingTone, setPlayingTone] = useState<AlarmToneId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    void getCustomRingtoneMeta().then((meta) => {
      setCustomMeta(meta);
      if (!meta && getSelectedAlarmTone() === 'custom') {
        setSelectedAlarmTone('chime');
        setSelected('chime');
      }
    });
    return () => stopAlarmPreview();
  }, []);

  const copy = {
    en: {
      title: 'Alarm Ringtone',
      subtitle: 'Pick a built-in alarm tone or choose any MP3/WAV/M4A ringtone file from your phone.',
      uploadBtn: customMeta ? 'Change Phone Ringtone' : 'Choose Ringtone from Phone',
      customActive: 'Phone Ringtone Active',
      useCustom: 'Use This Tone',
      remove: 'Remove',
      note: 'Tip: Select any audio or ringtone file saved on your phone. It stays privately on this device and plays when alarms ring.',
      savedMsg: 'Alarm ringtone updated!',
      resetMsg: 'Switched back to Classic Chime.',
    },
    bn: {
      title: 'অ্যালার্ম রিংটোন',
      subtitle: 'যেকোনো বিল্ট-ইন সুর বেছে নিন অথবা আপনার ফোনে সেভ করা যেকোনো অডিও/রিংটোন ফাইল সিলেক্ট করুন।',
      uploadBtn: customMeta ? 'ফোনের রিংটোন পরিবর্তন করুন' : 'ফোন থেকে রিংটোন সিলেক্ট করুন',
      customActive: 'ফোনের রিংটোন চালু আছে',
      useCustom: 'এটি ব্যবহার করুন',
      remove: 'মুছে ফেলুন',
      note: 'নোট: ফোনের সিস্টেম রিংটোন ফোল্ডার ব্রাউজার অটো-স্ক্যান করতে পারে না, তবে আপনার ফোনে থাকা যেকোনো MP3/WAV/M4A অডিও ফাইল এখানে সিলেক্ট করলে অ্যালার্মে সেটিই বাজবে।',
      savedMsg: 'অ্যালার্ম রিংটোন সেভ হয়েছে!',
      resetMsg: 'ক্লাসিক চাইম সেট করা হয়েছে।',
    },
    hi: {
      title: 'अलार्म रिंगटोन',
      subtitle: 'कोई बिल्ट-इन टोन चुनें या अपने फोन से कोई MP3/WAV/M4A रिंगटोन फ़ाइल लगाएँ।',
      uploadBtn: customMeta ? 'फोन रिंगटोन बदलें' : 'फोन से रिंगटोन चुनें',
      customActive: 'फोन रिंगटोन सक्रिय है',
      useCustom: 'इसे उपयोग करें',
      remove: 'हटाएँ',
      note: 'नोट: ब्राउज़र सिस्टम रिंगटोन फ़ोल्डर स्वतः नहीं खोल सकते, लेकिन फोन में सेव कोई भी ऑडियो/रिंगटोन फ़ाइल चुनने पर अलार्म में वही बजेगी।',
      savedMsg: 'अलार्म रिंगटोन सेव हो गई!',
      resetMsg: 'क्लासिक चाइम सेट किया गया।',
    },
  }[lang];

  const handleSelectTone = (tone: AlarmToneId) => {
    setError(null);
    setSelectedAlarmTone(tone);
    setSelected(tone);
    setSavedNotice(copy.savedMsg);
    setTimeout(() => setSavedNotice(null), 2000);
  };

  const handlePreview = async (tone: AlarmToneId) => {
    unlockAlarmAudioCtx();
    if (playingTone === tone) {
      stopAlarmPreview();
      setPlayingTone(null);
      return;
    }
    setPlayingTone(tone);
    await previewAlarmTone(tone, () => setPlayingTone(null));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const meta = await saveCustomRingtone(file);
      setCustomMeta(meta);
      setSelected('custom');
      setSavedNotice(copy.savedMsg);
      setTimeout(() => setSavedNotice(null), 2500);
      unlockAlarmAudioCtx();
      setPlayingTone('custom');
      await previewAlarmTone('custom', () => setPlayingTone(null));
    } catch (err) {
      setError((err as Error).message || 'Could not load audio file.');
    }
  };

  const handleRemoveCustom = async () => {
    stopAlarmPreview();
    setPlayingTone(null);
    await clearCustomRingtone();
    setCustomMeta(null);
    setSelected('chime');
    setSavedNotice(copy.resetMsg);
    setTimeout(() => setSavedNotice(null), 2000);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            <Music2 className="h-4 w-4" />
          </span>
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">{copy.title}</h4>
            {!compact && <p className="text-[11px] text-slate-600 dark:text-slate-300">{copy.subtitle}</p>}
          </div>
        </div>
        {savedNotice && <Badge variant="emerald">{savedNotice}</Badge>}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {BUILTIN_ALARM_TONES.map((tone) => {
          const isSelected = selected === tone.id;
          const isPlaying = playingTone === tone.id;
          const label = lang === 'bn' ? tone.labelBn : lang === 'hi' ? tone.labelHi : tone.labelEn;
          return (
            <div
              key={tone.id}
              className={`app-subcard flex items-center justify-between gap-1.5 border p-2.5 transition ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/50'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectTone(tone.id)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{label}</p>
                {isSelected && <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">Active</span>}
              </button>
              <button
                type="button"
                onClick={() => void handlePreview(tone.id)}
                aria-label={`Preview ${label}`}
                className="ui-btn-secondary h-8 w-8 shrink-0 p-0"
              >
                {isPlaying ? <Square className="h-3.5 w-3.5 text-rose-500" /> : <Play className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
              </button>
            </div>
          );
        })}
      </div>

      <div className="app-subcard space-y-2.5 border border-dashed border-indigo-400/70 p-3 dark:border-indigo-600/70">
        {customMeta && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 p-2.5 dark:bg-slate-900/70">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{customMeta.name}</p>
                {selected === 'custom' && <Badge variant="emerald">{copy.customActive}</Badge>}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">{formatBytes(customMeta.size)}</p>
            </div>
            <div className="flex items-center gap-1.5">
              {selected !== 'custom' && (
                <button
                  type="button"
                  onClick={() => handleSelectTone('custom')}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  {copy.useCustom}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePreview('custom')}
                aria-label="Preview custom ringtone"
                className="ui-btn-secondary h-8 w-8 p-0"
              >
                {playingTone === 'custom' ? <Square className="h-3.5 w-3.5 text-rose-500" /> : <Play className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
              </button>
              <button
                type="button"
                onClick={() => void handleRemoveCustom()}
                aria-label={copy.remove}
                className="rounded-lg bg-rose-100 p-2 text-rose-700 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.opus,.flac"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="ui-btn-primary h-10 w-full text-xs"
        >
          <Upload className="h-4 w-4" /> {copy.uploadBtn}
        </button>

        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{copy.note}</p>
      </div>
    </div>
  );
}

export function MobileAccessPanel({ compact = false }: { compact?: boolean }) {
  const { i18n } = useTranslation();
  const caps = useMobileCapabilities();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [notifPerm, setNotifPerm] = useState<PermState>(() => {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission as PermState;
  });
  const [micPerm, setMicPerm] = useState<PermState>(() =>
    typeof navigator !== 'undefined' && 'mediaDevices' in navigator ? 'prompt' : 'unsupported'
  );
  const [locPerm, setLocPerm] = useState<PermState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported'
  );
  const [motionPerm, setMotionPerm] = useState<PermState>(() => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return 'unsupported';
    const dme = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    return typeof dme.requestPermission === 'function' ? 'prompt' : 'granted';
  });
  const [contactsPerm, setContactsPerm] = useState<PermState>(() => (isNativeApp() ? 'prompt' : 'unsupported'));
  const [cameraPerm, setCameraPerm] = useState<PermState>(() => (isNativeApp() ? 'prompt' : 'unsupported'));
  const [exactAlarmPerm, setExactAlarmPerm] = useState<PermState>(() => (isNativeApp() ? 'prompt' : 'unsupported'));
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(() => getNativeBatteryUnrestricted());
  const [soundTested, setSoundTested] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const isAndroidApk = isNativeApp();
  const apkDownloadUrl = ANDROID_APK_URL;

  const refreshNativePermissions = async () => {
    if (!isNativeApp()) return;
    const snap = await getNativePermissionStates();
    setNotifPerm(snap.notifications);
    setExactAlarmPerm(snap.exactAlarm);
    setLocPerm(snap.location);
    setContactsPerm(snap.contacts);
    setCameraPerm(snap.camera);
    setBatteryUnrestricted(getNativeBatteryUnrestricted());
  };

  useEffect(() => {
    void refreshNativePermissions();
    const detachResume = onNativeAppResume(() => {
      void refreshNativePermissions();
    });
    const onVis = () => {
      if (document.visibilityState === 'visible') void refreshNativePermissions();
    };
    document.addEventListener('visibilitychange', onVis);

    if (typeof navigator !== 'undefined' && 'permissions' in navigator) {
      const query = async (name: PermissionName, setter: (s: PermState) => void) => {
        try {
          const res = await navigator.permissions.query({ name });
          setter(res.state as PermState);
          res.onchange = () => setter(res.state as PermState);
        } catch {
          // unsupported permission query in Safari/older browsers
        }
      };
      void query('microphone' as PermissionName, setMicPerm);
      if (!isNativeApp()) void query('geolocation' as PermissionName, setLocPerm);
    }

    return () => {
      detachResume();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const copy = {
    en: {
      title: 'Phone Access & Permissions',
      subtitle: 'Allow the phone features you want Digidoost to use for alarms, voice, steps, and quick shortcuts.',
      enableAll: 'Allow Notifications & Test Alarm Sound',
      notifLabel: 'Notifications & Alarms',
      micLabel: 'Microphone (Voice Assistant)',
      locLabel: 'Location (GPS Shortcuts)',
      motionLabel: 'Motion Sensor (Step Counter)',
      soundLabel: 'Alarm Sound & Vibration',
      contactsLabel: 'Contacts Picker',
      allow: 'Allow',
      test: 'Test',
      granted: 'Allowed',
      denied: 'Blocked',
      na: 'Limited',
      openHub: 'Open Hub',
      privacyNote: 'For your privacy and phone OS rules, each permission asks your explicit approval — Digidoost never accesses calls, SMS, or system folders in secret.',
    },
    bn: {
      title: 'ফোনের অ্যাক্সেস ও পারমিশন',
      subtitle: 'অ্যালার্ম, ভয়েস, স্টেপ কাউন্ট ও শর্টকাটের জন্য আপনার পছন্দমতো ফোনের পারমিশনগুলো অন করে দিন।',
      enableAll: 'নোটিফিকেশন অন করুন ও অ্যালার্ম সাউন্ড টেস্ট করুন',
      notifLabel: 'নোটিফিকেশন ও অ্যালার্ম',
      micLabel: 'মাইক্রোফোন (ভয়েস অ্যাসিস্ট্যান্ট)',
      locLabel: 'লোকেশন (GPS)',
      motionLabel: 'মোশন সেন্সর (স্টেপ কাউন্টার)',
      soundLabel: 'অ্যালার্ম সাউন্ড ও ভাইব্রেশন',
      contactsLabel: 'ফোন কনট্যাক্টস',
      allow: 'অন করুন',
      test: 'টেস্ট',
      granted: 'চালু আছে',
      denied: 'বন্ধ আছে',
      na: 'সীমিত',
      openHub: 'হাব খুলুন',
      privacyNote: 'নিরাপত্তা ও মোবাইল ব্রাউজারের নিয়ম অনুযায়ী প্রতিটি পারমিশন আপনার অনুমতি ছাড়া নেওয়া যায় না — কল, SMS বা গোপন ফোল্ডারে অ্যাপ প্রবেশ করে না।',
    },
    hi: {
      title: 'फोन एक्सेस और परमिशन',
      subtitle: 'अलार्म, वॉइस, स्टेप काउंट और शॉर्टकट के लिए जो परमिशन चाहें उन्हें एक टैप में चालू करें।',
      enableAll: 'नोटिफिकेशन चालू करें और अलार्म टेस्ट करें',
      notifLabel: 'नोटिफिकेशन और अलार्म',
      micLabel: 'माइक्रोफ़ोन (वॉइस असिस्टेंट)',
      locLabel: 'लोकेशन (GPS)',
      motionLabel: 'मोशन सेंसर (स्टेप काउंटर)',
      soundLabel: 'अलार्म साउंड और वाइब्रेशन',
      contactsLabel: 'फोन कॉन्टैक्ट्स',
      allow: 'चालू करें',
      test: 'टेस्ट',
      granted: 'चालू है',
      denied: 'बंद है',
      na: 'सीमित',
      openHub: 'हब खोलें',
      privacyNote: 'आपकी सुरक्षा व मोबाइल OS नियमों के अनुसार हर परमिशन आपकी मंज़ूरी से ही मिलती है — ऐप कभी कॉल, SMS या सिस्टम फ़ोल्डर चुपचाप एक्सेस नहीं करता।',
    },
  }[lang];

  const requestNotif = async () => {
    unlockAlarmAudioCtx();
    if (isNativeApp()) {
      const ok = await ensureNativeAlarmPermissions();
      setNotifPerm(ok ? 'granted' : 'denied');
      return;
    }
    if (typeof Notification === 'undefined') return;
    const p = await Notification.requestPermission();
    setNotifPerm(p as PermState);
  };

  const showTempMsg = (msg: string, ms = 3500) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), ms);
  };

  const requestExactAlarm = async () => {
    const state = await openExactAlarmSettings();
    setExactAlarmPerm(state);
    if (state === 'granted') {
      showTempMsg(lang === 'bn' ? 'Exact Alarm চালু আছে!' : lang === 'hi' ? 'Exact Alarm चालू है!' : 'Exact Alarm permission allowed!');
    }
  };

  const requestContacts = async () => {
    if (isNativeApp()) {
      const state = await requestNativeContactsPermission();
      setContactsPerm(state);
      if (state === 'granted') {
        showTempMsg(lang === 'bn' ? 'কনট্যাক্টস পারমিশন চালু হয়েছে!' : lang === 'hi' ? 'कॉन्टैक्ट्स परमिशन चालू हो गई!' : 'Contacts permission granted!');
      } else {
        showTempMsg(lang === 'bn' ? 'কনট্যাক্টস ব্লক আছে — ফোনের Settings > Apps > Digidoost > Permissions থেকে Allow করুন।' : lang === 'hi' ? 'कॉन्टैक्ट्स बंद है — फोन की Settings > Apps > Digidoost > Permissions में Allow करें।' : 'Contacts denied — enable in Phone Settings > Apps > Digidoost > Permissions.', 5000);
      }
    }
  };

  const requestCamera = async () => {
    if (isNativeApp()) {
      const state = await requestNativeCameraPermission();
      setCameraPerm(state);
      if (state === 'granted') {
        showTempMsg(lang === 'bn' ? 'ক্যামেরা পারমিশন চালু হয়েছে!' : lang === 'hi' ? 'कैमरा परमिशन चालू हो गई!' : 'Camera permission granted!');
      } else {
        showTempMsg(lang === 'bn' ? 'ক্যামেরা ব্লক আছে — ফোনের Settings থেকে Allow করুন।' : lang === 'hi' ? 'कैमरा बंद है — फोन की Settings से Allow करें।' : 'Camera denied — enable in Phone Settings > Apps > Digidoost > Permissions.', 5000);
      }
      return;
    }
    await nativeCapturePhotoDataUrl().catch(() => null);
  };

  const handleTestNativeAlarm = async () => {
    const ok = await scheduleTestNativeAlarm(5);
    if (ok) {
      setNotifPerm('granted');
      setStatusMsg(
        lang === 'bn'
          ? '৫ সেকেন্ড পর আসল Android অ্যালার্ম বাজবে! অ্যাপ মিনিমাইজ বা স্ক্রিন লক করে দেখুন।'
          : lang === 'hi'
          ? '5 सेकंड बाद असली Android अलार्म बजेगा! ऐप बंद या स्क्रीन लॉक करके देखें।'
          : 'Native Android alarm scheduled in 5 seconds! Minimize or lock your phone to test.'
      );
      setTimeout(() => setStatusMsg(null), 5000);
    } else {
      setStatusMsg(
        lang === 'bn'
          ? 'আগে Notification পারমিশন চালু করুন।'
          : lang === 'hi'
          ? 'पहले Notification परमिशन चालू करें।'
          : 'Please allow Notifications first.'
      );
    }
  };

  const requestMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((tr) => tr.stop());
      setMicPerm('granted');
    } catch {
      setMicPerm('denied');
    }
  };

  const requestLoc = async () => {
    if (isNativeApp()) {
      const state = await requestNativeLocationPermission();
      setLocPerm(state);
      if (state === 'granted') {
        showTempMsg(lang === 'bn' ? 'GPS লোকেশন পারমিশন চালু হয়েছে!' : lang === 'hi' ? 'GPS लोकेशन परमिशन चालू हो गई!' : 'Location permission granted!');
      } else {
        showTempMsg(lang === 'bn' ? 'লোকেশন ব্লক আছে — ফোনের Settings থেকে Allow করুন।' : lang === 'hi' ? 'लोकेशन बंद है — फोन की Settings से Allow करें।' : 'Location denied — enable in Phone Settings > Apps > Digidoost > Permissions.', 5000);
      }
      return;
    }
    try {
      await caps.getCurrentPosition();
      setLocPerm('granted');
    } catch {
      setLocPerm('denied');
    }
  };

  const requestMotion = async () => {
    const dme = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof dme.requestPermission === 'function') {
      try {
        const res = await dme.requestPermission();
        setMotionPerm(res === 'granted' ? 'granted' : 'denied');
      } catch {
        setMotionPerm('denied');
      }
    } else {
      setMotionPerm('granted');
    }
  };

  const testSoundAndVibrate = async () => {
    unlockAlarmAudioCtx();
    caps.vibrate([220, 100, 220]);
    await previewAlarmTone(getSelectedAlarmTone());
    setSoundTested(true);
    setStatusMsg(lang === 'bn' ? 'অ্যালার্ম সাউন্ড ও ভাইব্রেশন টেস্ট সফল!' : lang === 'hi' ? 'अलार्म साउंड और वाइब्रेशन टेस्ट सफल!' : 'Alarm sound & vibration tested!');
    setTimeout(() => setStatusMsg(null), 2200);
  };

  const handleEnableBundle = async () => {
    if (isNativeApp()) {
      const snap = await requestAllNativePermissions();
      setNotifPerm(snap.notifications);
      setExactAlarmPerm(snap.exactAlarm);
      setLocPerm(snap.location);
      setContactsPerm(snap.contacts);
      setCameraPerm(snap.camera);
      await requestMic();
      await testSoundAndVibrate();
      const summary = [
        `Alarm: ${snap.notifications === 'granted' ? '✓' : '✗'}`,
        `GPS: ${snap.location === 'granted' ? '✓' : '✗'}`,
        `Contacts: ${snap.contacts === 'granted' ? '✓' : '✗'}`,
        `Camera: ${snap.camera === 'granted' ? '✓' : '✗'}`,
      ].join(' • ');
      showTempMsg(summary, 5000);
      return;
    }
    await requestNotif();
    await testSoundAndVibrate();
  };

  const renderBadge = (state: PermState) => {
    if (state === 'granted') return <Badge variant="emerald"><CheckCircle2 className="h-3 w-3" /> {copy.granted}</Badge>;
    if (state === 'denied') return <Badge variant="rose">{copy.denied}</Badge>;
    if (state === 'unsupported') return <Badge variant="neutral">{copy.na}</Badge>;
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{copy.title}</h3>
              {isAndroidApk ? (
                <Badge variant="emerald">Android App (Capacitor)</Badge>
              ) : (
                <Badge variant="indigo">Web Mode</Badge>
              )}
            </div>
            {!compact && <p className="text-[11px] text-slate-600 dark:text-slate-300">{copy.subtitle}</p>}
          </div>
        </div>
      </div>

      {!isAndroidApk && (
        <div className="app-subcard flex flex-wrap items-center justify-between gap-2.5 border border-emerald-300/80 bg-emerald-50/70 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
              {lang === 'bn'
                ? `আসল Android APK অ্যাপ ডাউনলোড করুন (${ANDROID_APK_VERSION})`
                : lang === 'hi'
                ? `असली Android APK ऐप डाउनलोड करें (${ANDROID_APK_VERSION})`
                : `Download Native Android APK (${ANDROID_APK_VERSION})`}
            </p>
            <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
              {lang === 'bn'
                ? 'বন্ধ স্ক্রিনে আসল অ্যালার্ম, ভাইব্রেশন, GPS, কন্ট্যাক্টস ও ক্যামেরা পারমিশনসহ।'
                : lang === 'hi'
                ? 'बंद स्क्रीन पर असली अलार्म, वाइब्रेशन, GPS, कॉन्टैक्ट्स और कैमरा परमिशन के साथ।'
                : 'Exact OS alarms, vibration, GPS, phonebook contacts & camera permissions.'}
            </p>
          </div>
          <a
            href={apkDownloadUrl}
            download="Digidoost.apk"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" />
            {lang === 'bn'
              ? `APK ডাউনলোড (${ANDROID_APK_VERSION})`
              : lang === 'hi'
              ? `APK डाउनलोड (${ANDROID_APK_VERSION})`
              : `Download APK (${ANDROID_APK_VERSION})`}
          </a>
        </div>
      )}

      <InstallAppPrompt variant="card" showApk={false} />

      <CheckForUpdatesRow />

      <button type="button" onClick={() => void handleEnableBundle()} className="ui-btn-primary h-10 w-full text-xs">
        <BellRing className="h-4 w-4" />{' '}
        {isAndroidApk
          ? lang === 'bn'
            ? 'সব Android পারমিশন চালু করুন (Alarm, GPS, Contacts, Camera)'
            : lang === 'hi'
            ? 'सभी Android परमिशन चालू करें (Alarm, GPS, Contacts, Camera)'
            : 'Allow All Android Permissions (Alarm, GPS, Contacts, Camera)'
          : copy.enableAll}
      </button>

      {isAndroidApk && (
        <button type="button" onClick={() => void handleTestNativeAlarm()} className="ui-btn-secondary h-10 w-full border-indigo-400 text-xs font-bold text-indigo-700 dark:text-indigo-300">
          <AlarmClockCheck className="h-4 w-4" />
          {lang === 'bn'
            ? '৫ সেকেন্ড পর আসল Android অ্যালার্ম টেস্ট করুন'
            : lang === 'hi'
            ? '5 सेकंड बाद असली Android अलार्म टेस्ट करें'
            : 'Test Real Android OS Alarm (5 sec)'}
        </button>
      )}

      {statusMsg && (
        <div className="rounded-xl bg-emerald-100 px-3 py-2 text-center text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      <div className="space-y-2">
        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <BellRing className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.notifLabel}</span>
          </div>
          {notifPerm === 'granted' ? renderBadge('granted') : (
            <button type="button" disabled={notifPerm === 'unsupported'} onClick={() => void requestNotif()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
              {copy.allow}
            </button>
          )}
        </div>

        {isAndroidApk && exactAlarmPerm !== 'unsupported' && (
          <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <AlarmClockCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'এক্সাক্ট অ্যালার্ম (স্ক্রিন বন্ধ)' : lang === 'hi' ? 'एग्ज़ैक्ट अलार्म (बंद स्क्रीन)' : 'Exact Alarms (Locked Screen)'}
              </span>
            </div>
            {exactAlarmPerm === 'granted' ? renderBadge('granted') : (
              <button type="button" onClick={() => void requestExactAlarm()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
                {lang === 'bn' ? 'সেটিংস খুলুন' : lang === 'hi' ? 'सेटिंग्स खोलें' : 'Allow'}
              </button>
            )}
          </div>
        )}

        {isAndroidApk && batteryUnrestricted !== null && (
          <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <BatteryCharging className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {lang === 'bn'
                  ? 'ব্যাটারি সেভার বন্ধ (ব্যাকগ্রাউন্ড অ্যালার্ম)'
                  : lang === 'hi'
                  ? 'बैटरी सेवर बंद (बैकग्राउंड अलार्म)'
                  : 'Unrestricted Battery (Background Alarms)'}
              </span>
            </div>
            {batteryUnrestricted ? renderBadge('granted') : (
              <button
                type="button"
                onClick={() => openNativeBatterySettings()}
                className="ui-btn-secondary px-2.5 py-1 text-[11px]"
              >
                {lang === 'bn' ? 'সেটিংস খুলুন' : lang === 'hi' ? 'सेटिंग्स खोलें' : 'Allow'}
              </button>
            )}
          </div>
        )}

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Mic className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.micLabel}</span>
          </div>
          {micPerm === 'granted' ? renderBadge('granted') : (
            <button type="button" disabled={micPerm === 'unsupported'} onClick={() => void requestMic()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
              {copy.allow}
            </button>
          )}
        </div>

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-rose-500" />
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.locLabel}</span>
          </div>
          {locPerm === 'granted' ? renderBadge('granted') : (
            <button type="button" disabled={locPerm === 'unsupported'} onClick={() => void requestLoc()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
              {copy.allow}
            </button>
          )}
        </div>

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Activity className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.motionLabel}</span>
          </div>
          {motionPerm === 'granted' ? renderBadge('granted') : (
            <button type="button" disabled={motionPerm === 'unsupported'} onClick={() => void requestMotion()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
              {copy.allow}
            </button>
          )}
        </div>

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            {soundTested ? <Volume2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <Vibrate className="h-4 w-4 shrink-0 text-amber-500" />}
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.soundLabel}</span>
          </div>
          <button type="button" onClick={() => void testSoundAndVibrate()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
            {copy.test}
          </button>
        </div>

        <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Users className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">{copy.contactsLabel}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {isAndroidApk && contactsPerm !== 'granted' && (
              <button type="button" onClick={() => void requestContacts()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
                {copy.allow}
              </button>
            )}
            {isAndroidApk && contactsPerm === 'granted' && renderBadge('granted')}
            <Link to="/mobile-hub" className="ui-btn-secondary px-2.5 py-1 text-[11px]">
              {copy.openHub}
            </Link>
          </div>
        </div>

        {isAndroidApk && (
          <div className="app-subcard flex items-center justify-between gap-2 p-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Camera className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'ক্যামেরা ও রসিদ ফটো' : lang === 'hi' ? 'कैमरा और रसीद फोटो' : 'Camera & Receipt Photos'}
              </span>
            </div>
            {cameraPerm === 'granted' ? renderBadge('granted') : (
              <button type="button" onClick={() => void requestCamera()} className="ui-btn-secondary px-2.5 py-1 text-[11px]">
                {copy.allow}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
        <AlarmRingtonePicker compact={compact} />
      </div>

      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{copy.privacyNote}</span>
      </p>
    </div>
  );
}

export function MobileSetupModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const handleDone = () => {
    try {
      localStorage.setItem(MOBILE_SETUP_KEY, '1');
    } catch {
      // ignore
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleDone}
      title={lang === 'bn' ? 'মোবাইল সেটআপ ও রিংটোন' : lang === 'hi' ? 'मोबाइल सेटअप और रिंगटोन' : 'Mobile Setup & Ringtone'}
    >
      <div className="space-y-4">
        <MobileAccessPanel compact />
        <button type="button" onClick={handleDone} className="ui-btn-secondary h-10 w-full text-xs">
          {lang === 'bn' ? 'পরে সেটিংস থেকে পরিবর্তন করব' : lang === 'hi' ? 'बाद में सेटिंग्स में बदलूँगा' : 'Done — Change Anytime in Settings'}
        </button>
      </div>
    </Modal>
  );
}

export function shouldAutoShowMobileSetup(): boolean {
  if (typeof window === 'undefined') return false;
  const isMobileViewport = window.innerWidth < 1024;
  const isTouchMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (!isMobileViewport && !isTouchMobile) return false;
  try {
    return localStorage.getItem(MOBILE_SETUP_KEY) !== '1';
  } catch {
    return false;
  }
}
