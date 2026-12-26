import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { Modal } from './Primitives';

function detectPlatform() {
  if (typeof navigator === 'undefined') return { isIos: false, isAndroid: false, isMobile: false };
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  return { isIos, isAndroid, isMobile: isIos || isAndroid };
}

export function InstallAppPrompt({
  variant = 'banner',
  sessionDismissKey,
  className = '',
}: {
  variant?: 'card' | 'banner' | 'button';
  sessionDismissKey?: string;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const caps = useMobileCapabilities();
  const [guideOpen, setGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() =>
    sessionDismissKey ? sessionStorage.getItem(sessionDismissKey) === '1' : false
  );

  // Never show install prompts once already running as an installed Web App!
  if (caps.isStandalone) return null;
  if (dismissed && variant !== 'button') return null;

  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const { isIos, isAndroid } = detectPlatform();

  const copy = {
    en: {
      title: 'Install Digidoost Web App',
      subtitle: isIos
        ? 'Add to your iPhone home screen for instant full-screen launch.'
        : 'Install on your phone or desktop for app-like speed & alarms.',
      btn: 'Install App',
      guideTitle: isIos ? 'Install on iPhone / iPad' : 'Install Digidoost App',
      iosStep1: 'Tap the Share icon at the bottom of Safari.',
      iosStep2: 'Scroll down and tap "Add to Home Screen".',
      iosStep3: 'Tap "Add" — Digidoost opens like a native app!',
      androidStep1: isAndroid
        ? 'Open your browser menu (⋮ top-right in Chrome).'
        : 'Click the install icon in your browser address bar or menu (⋮).',
      androidStep2: 'Select "Install app" or "Add to Home screen".',
      androidStep3: 'Tap "Install" to launch Digidoost full-screen anytime.',
      gotIt: 'Got It',
    },
    bn: {
      title: 'Digidoost ওয়েব অ্যাপ ইনস্টল করুন',
      subtitle: isIos
        ? 'আইফোনে ফুল-স্ক্রিন অ্যাপ হিসেবে ব্যবহার করতে Home Screen-এ যোগ করুন।'
        : 'ফোনে ওয়েব অ্যাপের মতো দ্রুত অ্যালার্ম ও পূর্ণ ব্যবহারের জন্য ইনস্টল করুন।',
      btn: 'অ্যাপ ইনস্টল করুন',
      guideTitle: isIos ? 'iPhone / iPad-এ ইনস্টল করার নিয়ম' : 'Digidoost ওয়েব অ্যাপ ইনস্টল করুন',
      iosStep1: 'Safari ব্রাউজারের নিচে Share আইকনে ট্যাপ করুন।',
      iosStep2: 'নিচে স্ক্রল করে "Add to Home Screen" অপশনে ট্যাপ করুন।',
      iosStep3: '"Add" চাপুন — Digidoost ফোনে অ্যাপের মতো খুলে যাবে!',
      androidStep1: isAndroid
        ? 'Chrome ব্রাউজারের উপরে ডানদিকে (⋮) মেনু খুলুন।'
        : 'ব্রাউজারের অ্যাড্রেস বার বা মেনু (⋮) আইকনে ক্লিক করুন।',
      androidStep2: '"Install app" অথবা "Add to Home screen" সিলেক্ট করুন।',
      androidStep3: '"Install" চাপলেই ফোনে Digidoost অ্যাপ চালু হয়ে যাবে।',
      gotIt: 'বুঝেছি',
    },
    hi: {
      title: 'Digidoost वेब ऐप इंस्टॉल करें',
      subtitle: isIos
        ? 'iPhone पर फुल-स्क्रीन ऐप की तरह खोलने के लिए Home Screen पर जोड़ें।'
        : 'फोन पर ऐप जैसी स्पीड और अलार्म के लिए इंस्टॉल करें।',
      btn: 'ऐप इंस्टॉल करें',
      guideTitle: isIos ? 'iPhone / iPad पर इंस्टॉल करें' : 'Digidoost ऐप इंस्टॉल करें',
      iosStep1: 'Safari में नीचे दिए Share आइकन पर टैप करें।',
      iosStep2: 'नीचे स्क्रॉल करके "Add to Home Screen" चुनें।',
      iosStep3: '"Add" टैप करें — Digidoost ऐप की तरह खुलेगा!',
      androidStep1: isAndroid
        ? 'Chrome के ऊपर दाएँ (⋮) मेनू पर टैप करें।'
        : 'ब्राउज़र एड्रेस बार या मेनू (⋮) पर क्लिक करें।',
      androidStep2: '"Install app" या "Add to Home screen" चुनें।',
      androidStep3: '"Install" पर टैप करें और फुल-स्क्रीन लॉन्च करें।',
      gotIt: 'समझ गया',
    },
  }[lang];

  const handleInstallClick = async () => {
    if (caps.canInstall) {
      const outcome = await caps.promptInstall();
      if (outcome === 'unavailable') setGuideOpen(true);
      return;
    }
    setGuideOpen(true);
  };

  const handleDismiss = () => {
    if (sessionDismissKey) sessionStorage.setItem(sessionDismissKey, '1');
    setDismissed(true);
  };

  const guideModal = (
    <Modal open={guideOpen} onClose={() => setGuideOpen(false)} title={copy.guideTitle}>
      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
        {isIos ? (
          <>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 font-extrabold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">1</span>
              <p className="text-xs leading-relaxed">
                {copy.iosStep1} <Share className="inline h-3.5 w-3.5 text-indigo-600" />
              </p>
            </div>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 font-extrabold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">2</span>
              <p className="text-xs leading-relaxed">{copy.iosStep2}</p>
            </div>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 font-extrabold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">3</span>
              <p className="text-xs leading-relaxed">{copy.iosStep3}</p>
            </div>
          </>
        ) : (
          <>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 font-extrabold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">1</span>
              <p className="text-xs leading-relaxed">
                {copy.androidStep1} <MoreVertical className="inline h-3.5 w-3.5 text-indigo-600" />
              </p>
            </div>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 font-extrabold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">2</span>
              <p className="text-xs leading-relaxed">{copy.androidStep2}</p>
            </div>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 font-extrabold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">3</span>
              <p className="text-xs leading-relaxed">{copy.androidStep3}</p>
            </div>
          </>
        )}
        <button type="button" onClick={() => setGuideOpen(false)} className="ui-btn-primary h-10 w-full text-xs">
          {copy.gotIt}
        </button>
      </div>
    </Modal>
  );

  if (variant === 'button') {
    return (
      <>
        <button type="button" onClick={() => void handleInstallClick()} className={`ui-btn-primary w-full py-2 text-xs ${className}`}>
          <Download className="h-4 w-4" /> {copy.btn}
        </button>
        {guideModal}
      </>
    );
  }

  if (variant === 'card') {
    return (
      <>
        <div className={`app-card flex items-center justify-between gap-3 border border-indigo-300/80 bg-gradient-to-r from-indigo-600/10 via-white to-teal-600/10 p-3.5 dark:border-indigo-700/80 dark:from-indigo-950/60 dark:via-slate-900 dark:to-teal-950/50 ${className}`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-600 text-white shadow-sm">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">{copy.title}</p>
              <p className="line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">{copy.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="ui-btn-primary shrink-0 px-3 py-2 text-[11px]"
          >
            <Download className="h-3.5 w-3.5" /> {copy.btn}
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-300 bg-gradient-to-r from-indigo-600/10 to-teal-600/10 px-3.5 py-2.5 text-xs dark:border-indigo-700 ${className}`}>
        <div className="flex min-w-0 items-center gap-2 font-bold text-slate-900 dark:text-white">
          <Download className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate sm:whitespace-normal">{copy.title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => void handleInstallClick()} className="ui-btn-primary py-1.5 text-[11px]">
            {copy.btn}
          </button>
          {sessionDismissKey && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install banner"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {guideModal}
    </>
  );
}
