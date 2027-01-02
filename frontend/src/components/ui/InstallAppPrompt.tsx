import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Copy, Download, ExternalLink, MoreVertical, Share, X } from 'lucide-react';
import { useMobileCapabilities } from '../../hooks/useMobileCapabilities';
import { isNativeApp } from '../../utils/nativeBridge';
import { BrandLogo } from './BrandLogo';
import { Modal } from './Primitives';

export const ANDROID_APK_URL = 'https://digidoost.com/downloads/digidoost.apk';
export const ANDROID_APK_VERSION = 'v1.8';

function detectPlatform() {
  if (typeof navigator === 'undefined') {
    return { isIos: false, isAndroid: false, isMobile: false, isInAppBrowser: false };
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  // Detect WhatsApp / Facebook / Instagram / Telegram / Line / Snapchat in-app browsers
  // where browsers completely block PWA installation!
  const isInAppBrowser =
    /(FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|Telegram|MicroMessenger|\bwv\b)/i.test(ua);
  return { isIos, isAndroid, isMobile: isIos || isAndroid, isInAppBrowser };
}

export function InstallAppPrompt({
  variant = 'banner',
  sessionDismissKey,
  showApk = true,
  className = '',
}: {
  variant?: 'card' | 'banner' | 'button' | 'chip';
  sessionDismissKey?: string;
  showApk?: boolean;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const caps = useMobileCapabilities();
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(() =>
    sessionDismissKey ? sessionStorage.getItem(sessionDismissKey) === '1' : false
  );

  // Never show install prompts once already running as an installed Web App!
  if (caps.isStandalone) return null;
  if (dismissed && variant !== 'button' && variant !== 'chip') return null;

  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const { isIos, isAndroid, isInAppBrowser } = detectPlatform();
  const siteUrl = typeof window !== 'undefined' ? window.location.origin : 'https://digidoost.com';
  const canShowApk = showApk && !isNativeApp();

  const copy = {
    en: {
      title: 'Install Digidoost Web App',
      subtitle: caps.canInstall
        ? 'Tap Install App for instant 1-tap full-screen installation.'
        : isInAppBrowser
        ? 'Open this link in Chrome or Safari to install cleanly.'
        : isIos
        ? 'Add to your iPhone home screen for instant full-screen launch.'
        : 'Install on your phone or desktop for app-like speed & alarms.',
      btn: 'Install App',
      chipBtn: 'Install',
      installed: 'App installed! Look for DigiDoost on your home screen.',
      guideTitle: isInAppBrowser
        ? 'Open in Chrome / Safari First'
        : isIos
        ? 'Install on iPhone / iPad'
        : 'Install Digidoost Web App',
      inAppWarn:
        'You opened Digidoost inside an in-app browser (like WhatsApp, Facebook, or Instagram), which blocks web app installation.',
      inAppStep1: 'Tap the menu (⋮ or ⋯) at top-right and choose "Open in Chrome" / "Open in Browser".',
      inAppStep2: 'Or copy the link below and paste it into Chrome (Android) or Safari (iPhone):',
      copyBtn: 'Copy Link',
      copiedBtn: 'Copied!',
      iosStep1: 'Tap the Share icon at the bottom of Safari.',
      iosStep2: 'Scroll down and tap "Add to Home Screen".',
      iosStep3: 'Tap "Add" — Digidoost opens like a native app!',
      androidStep1: isAndroid
        ? 'Tap the Chrome menu (⋮ top-right).'
        : 'Click the install icon in your browser address bar or menu (⋮).',
      androidStep2: 'Select "Install app" or "Add to Home screen".',
      androidStep3: 'Tap "Install" — DigiDoost appears right on your Home Screen!',
      openChromeBtn: 'Open in Chrome',
      apkBtn: `Android APK ${ANDROID_APK_VERSION}`,
      apkModalNote: `Prefer the Android app? Download Digidoost APK (${ANDROID_APK_VERSION}) directly:`,
      gotIt: 'Got It',
    },
    bn: {
      title: 'Digidoost ওয়েব অ্যাপ ইনস্টল করুন',
      subtitle: caps.canInstall
        ? '১ ট্যাপেই ফোনে ফুল-স্ক্রিন অ্যাপ হিসেবে ইনস্টল করতে নিচে ক্লিক করুন।'
        : isInAppBrowser
        ? 'ইনস্টল করতে প্রথমে Chrome বা Safari ব্রাউজারে খুলুন।'
        : isIos
        ? 'আইফোনে ফুল-স্ক্রিন অ্যাপ হিসেবে ব্যবহার করতে Home Screen-এ যোগ করুন।'
        : 'ফোনে ওয়েব অ্যাপের মতো দ্রুত অ্যালার্ম ও পূর্ণ ব্যবহারের জন্য ইনস্টল করুন।',
      btn: 'অ্যাপ ইনস্টল করুন',
      chipBtn: 'ইনস্টল',
      installed: 'ইনস্টল হয়েছে! আপনার হোম স্ক্রিনে DigiDoost আইকন দেখুন।',
      guideTitle: isInAppBrowser
        ? 'প্রথমে Chrome / Safari-তে খুলুন'
        : isIos
        ? 'iPhone / iPad-এ ইনস্টল করার নিয়ম'
        : 'Digidoost ওয়েব অ্যাপ ইনস্টল করার সহজ নিয়ম',
      inAppWarn:
        'আপনি WhatsApp / Facebook / Instagram-এর ভেতরের ব্রাউজারে ওয়েবসাইটটি খুলেছেন — সেখানে অ্যাপ ইনস্টল করা যায় না।',
      inAppStep1: 'উপরে ডানদিকে (⋮ বা ⋯) মেনুতে ট্যাপ করে "Open in Chrome" / "Open in Browser" সিলেক্ট করুন।',
      inAppStep2: 'অথবা নিচের লিঙ্কটি কপি করে Chrome (Android) বা Safari (iPhone)-এ পেস্ট করুন:',
      copyBtn: 'লিঙ্ক কপি করুন',
      copiedBtn: 'কপি হয়েছে!',
      iosStep1: 'Safari ব্রাউজারের নিচে Share আইকনে ট্যাপ করুন।',
      iosStep2: 'নিচে স্ক্রল করে "Add to Home Screen" অপশনে ট্যাপ করুন।',
      iosStep3: '"Add" চাপুন — Digidoost ফোনে অ্যাপের মতো খুলে যাবে!',
      androidStep1: isAndroid
        ? 'Chrome ব্রাউজারের উপরে ডানদিকে (⋮) মেনুতে ট্যাপ করুন।'
        : 'ব্রাউজারের অ্যাড্রেস বার বা মেনু (⋮) আইকনে ক্লিক করুন।',
      androidStep2: '"Install app" অথবা "Add to Home screen" সিলেক্ট করুন।',
      androidStep3: '"Install" চাপলেই হোম স্ক্রিনে DigiDoost অ্যাপ চলে আসবে!',
      openChromeBtn: 'Chrome-এ খুলুন',
      apkBtn: `অ্যান্ড্রয়েড অ্যাপ ${ANDROID_APK_VERSION}`,
      apkModalNote: `সরাসরি Android অ্যাপ নিতে চাইলে Digidoost APK (${ANDROID_APK_VERSION}) ডাউনলোড করুন:`,
      gotIt: 'বুঝেছি',
    },
    hi: {
      title: 'Digidoost वेब ऐप इंस्टॉल करें',
      subtitle: caps.canInstall
        ? '1 टैप में फुल-स्क्रीन ऐप इंस्टॉल करने के लिए नीचे दबाएँ।'
        : isInAppBrowser
        ? 'इंस्टॉल करने के लिए Chrome या Safari में खोलें।'
        : isIos
        ? 'iPhone पर फुल-स्क्रीन ऐप की तरह खोलने के लिए Home Screen पर जोड़ें।'
        : 'फोन पर ऐप जैसी स्पीड और अलार्म के लिए इंस्टॉल करें।',
      btn: 'ऐप इंस्टॉल करें',
      chipBtn: 'इंस्टॉल',
      installed: 'इंस्टॉल हो गया! अपनी होम स्क्रीन पर DigiDoost आइकन देखें।',
      guideTitle: isInAppBrowser
        ? 'पहले Chrome / Safari में खोलें'
        : isIos
        ? 'iPhone / iPad पर इंस्टॉल करें'
        : 'Digidoost वेब ऐप इंस्टॉल करें',
      inAppWarn:
        'आपने Digidoost को WhatsApp / Facebook / Instagram के अंदर के ब्राउज़र में खोला है, जहाँ ऐप इंस्टॉल ब्लॉक रहता है।',
      inAppStep1: 'ऊपर दाएँ (⋮ या ⋯) मेनू दबाएँ और "Open in Chrome" / "Open in Browser" चुनें।',
      inAppStep2: 'या नीचे का लिंक कॉपी करके Chrome (Android) / Safari (iPhone) में खोलें:',
      copyBtn: 'लिंक कॉपी करें',
      copiedBtn: 'कॉपी हुआ!',
      iosStep1: 'Safari में नीचे दिए Share आइकन पर टैप करें।',
      iosStep2: 'नीचे स्क्रॉल करके "Add to Home Screen" चुनें।',
      iosStep3: '"Add" टैप करें — Digidoost ऐप की तरह खुलेगा!',
      androidStep1: isAndroid
        ? 'Chrome के ऊपर दाएँ (⋮) मेनू पर टैप करें।'
        : 'ब्राउज़र एड्रेस बार या मेनू (⋮) पर क्लिक करें।',
      androidStep2: '"Install app" या "Add to Home screen" चुनें।',
      androidStep3: '"Install" पर टैप करें — होम स्क्रीन पर आइकन आ जाएगा!',
      openChromeBtn: 'Chrome में खोलें',
      apkBtn: `एंड्रॉइड ऐप ${ANDROID_APK_VERSION}`,
      apkModalNote: `सीधे Android ऐप के लिए Digidoost APK (${ANDROID_APK_VERSION}) डाउनलोड करें:`,
      gotIt: 'समझ गया',
    },
  }[lang];

  const handleInstallClick = async () => {
    if (caps.canInstall) {
      const outcome = await caps.promptInstall();
      if (outcome === 'accepted') {
        setJustInstalled(true);
        return;
      }
      if (outcome === 'dismissed') return;
    }
    setGuideOpen(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(siteUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDismiss = () => {
    if (sessionDismissKey) sessionStorage.setItem(sessionDismissKey, '1');
    setDismissed(true);
  };

  const androidChromeIntentUrl = `intent://${siteUrl.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`;

  const guideModal = (
    <Modal open={guideOpen} onClose={() => setGuideOpen(false)} title={copy.guideTitle}>
      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
        {isInAppBrowser ? (
          <>
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{copy.inAppWarn}</p>
            </div>
            <div className="app-subcard flex items-start gap-3 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 font-extrabold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">1</span>
              <p className="text-xs leading-relaxed">{copy.inAppStep1}</p>
            </div>
            <div className="app-subcard space-y-2 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 font-extrabold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">2</span>
                <p className="text-xs leading-relaxed">{copy.inAppStep2}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void handleCopyUrl()} className="ui-btn-secondary h-9 flex-1 text-xs">
                  <Copy className="h-3.5 w-3.5" /> {copiedUrl ? copy.copiedBtn : copy.copyBtn}
                </button>
                {isAndroid && (
                  <a href={androidChromeIntentUrl} className="ui-btn-primary h-9 flex-1 text-xs">
                    <ExternalLink className="h-3.5 w-3.5" /> {copy.openChromeBtn}
                  </a>
                )}
              </div>
            </div>
          </>
        ) : isIos ? (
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
        {canShowApk && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-center dark:border-emerald-800/80 dark:bg-emerald-950/40">
            <p className="mb-1.5 text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">{copy.apkModalNote}</p>
            <a
              href={ANDROID_APK_URL}
              download="Digidoost.apk"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" /> {copy.apkBtn}
            </a>
          </div>
        )}
        <button type="button" onClick={() => setGuideOpen(false)} className="ui-btn-primary h-10 w-full text-xs">
          {copy.gotIt}
        </button>
      </div>
    </Modal>
  );

  if (justInstalled) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>{copy.installed}</span>
      </div>
    );
  }

  if (variant === 'chip') {
    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          title={copy.title}
          aria-label={copy.title}
          className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-indigo-400/70 bg-indigo-600 px-2.5 text-[11px] font-bold text-white shadow-sm transition hover:opacity-95 sm:h-10 sm:px-3 sm:text-xs ${className}`}
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{copy.chipBtn}</span>
        </button>
        {guideModal}
      </>
    );
  }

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
        <div className={`app-card space-y-2.5 border border-indigo-300/80 bg-gradient-to-r from-indigo-600/10 via-white to-teal-600/10 p-3.5 dark:border-indigo-700/80 dark:from-indigo-950/60 dark:via-slate-900 dark:to-teal-950/50 ${className}`}>
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo variant="app-badge" alt="Digidoost Web App" className="h-11 w-11 shrink-0" />
            <div className="min-w-0">
              <p className="line-clamp-2 text-xs font-extrabold leading-tight text-slate-900 dark:text-white">{copy.title}</p>
              <p className="line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">{copy.subtitle}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="ui-btn-primary flex-1 whitespace-nowrap px-3 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" /> {copy.btn}
            </button>
            {canShowApk && (
              <a
                href={ANDROID_APK_URL}
                download="Digidoost.apk"
                className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-500/70 bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Download className="h-3.5 w-3.5 shrink-0" /> {copy.apkBtn}
              </a>
            )}
          </div>
        </div>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-300 bg-gradient-to-r from-indigo-600/10 to-teal-600/10 px-3.5 py-2.5 text-xs dark:border-indigo-700 ${className}`}>
        <div className="flex min-w-0 items-center gap-2.5 font-bold text-slate-900 dark:text-white">
          <BrandLogo variant="app-badge" alt="Digidoost Web App" className="h-8 w-8 rounded-lg p-0.5" />
          <div className="min-w-0">
            <p className="truncate text-xs font-extrabold sm:whitespace-normal">{copy.title}</p>
            <p className="hidden text-[11px] font-normal text-slate-600 dark:text-slate-300 sm:block">{copy.subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleInstallClick()} className="ui-btn-primary py-1.5 text-[11px]">
            <Download className="h-3.5 w-3.5" /> {copy.btn}
          </button>
          {canShowApk && (
            <a
              href={ANDROID_APK_URL}
              download="Digidoost.apk"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5 shrink-0" /> {copy.apkBtn}
            </a>
          )}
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
