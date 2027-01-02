import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Download, RefreshCw, Sparkles, X } from 'lucide-react';
import { getApiOrigin } from '../../services/api';
import {
  getNativeAppVersion,
  isNativeApp,
  NativeUpdateProgressEvent,
  onNativeAppResume,
  onNativeUpdateProgress,
  startNativeApkUpdate,
  startNativeOtaUpdate,
} from '../../utils/nativeBridge';

interface ServerAppVersionPayload {
  versionCode: number;
  versionName: string;
  webVersion: string;
  builtAt?: string | null;
  webBundleUrl?: string | null;
  webBundleSha256?: string;
  webBundleSizeBytes?: number;
  apkUrl: string;
  apkSizeBytes?: number;
  releaseNotesEn?: string;
  releaseNotesBn?: string;
  releaseNotesHi?: string;
  forceUpdate?: boolean;
}

const API_ORIGIN = getApiOrigin();

const CURRENT_WEB_VERSION =
  typeof __APP_WEB_VERSION__ !== 'undefined' ? __APP_WEB_VERSION__ : '1.5.0';

function toAbsoluteUrl(maybeRelative: string): string {
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  return `${API_ORIGIN}${maybeRelative.startsWith('/') ? '' : '/'}${maybeRelative}`;
}

export async function fetchServerAppVersion(): Promise<ServerAppVersionPayload | null> {
  try {
    const resp = await fetch(`${API_ORIGIN}/api/v1/public/app-version?_=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { success?: boolean; data?: ServerAppVersionPayload };
    return json.success && json.data ? json.data : null;
  } catch {
    return null;
  }
}

type UpdateMode = 'none' | 'ota' | 'apk_inplace' | 'apk_legacy_bridge' | 'web_reload';

export function evaluateUpdateMode(server: ServerAppVersionPayload | null): {
  mode: UpdateMode;
  targetVersion: string;
  currentVersion: string;
} {
  if (!server) return { mode: 'none', targetVersion: '', currentVersion: CURRENT_WEB_VERSION };

  if (isNativeApp()) {
    const native = getNativeAppVersion();
    // Legacy v1.2 / v1.3 APKs do not have the DigidoostNative updater bridge yet
    if (!native || !native.hasOtaBridge) {
      return {
        mode: 'apk_legacy_bridge',
        targetVersion: server.versionName || '1.4',
        currentVersion: '1.3',
      };
    }

    if (server.versionCode > native.versionCode) {
      return {
        mode: 'apk_inplace',
        targetVersion: server.versionName,
        currentVersion: native.versionName,
      };
    }

    const activeWeb = native.activeWebVersion || CURRENT_WEB_VERSION;
    if (server.webBundleUrl && server.webVersion && server.webVersion !== activeWeb) {
      return {
        mode: 'ota',
        targetVersion: server.webVersion,
        currentVersion: activeWeb,
      };
    }

    return { mode: 'none', targetVersion: '', currentVersion: native.versionName };
  }

  // Web / PWA: compare built webVersion
  if (server.webVersion && server.webVersion !== CURRENT_WEB_VERSION) {
    return {
      mode: 'web_reload',
      targetVersion: server.webVersion,
      currentVersion: CURRENT_WEB_VERSION,
    };
  }

  return { mode: 'none', targetVersion: '', currentVersion: CURRENT_WEB_VERSION };
}

export function AppUpdateBanner() {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';

  const [server, setServer] = useState<ServerAppVersionPayload | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('dd_update_dismissed');
    } catch {
      return null;
    }
  });
  const [progressEv, setProgressEv] = useState<NativeUpdateProgressEvent | null>(null);
  const [busy, setBusy] = useState(false);

  const checkUpdates = useCallback(async () => {
    const data = await fetchServerAppVersion();
    if (data) setServer(data);
  }, []);

  useEffect(() => {
    void checkUpdates();
    const timer = window.setInterval(() => void checkUpdates(), 30 * 60_000);
    const detachResume = onNativeAppResume(() => {
      void checkUpdates();
      // If user returned from Android installer (e.g. cancelled or conflict), clear stale 'installing' lock
      setProgressEv((prev) => (prev?.stage === 'installing' ? null : prev));
      setBusy(false);
    });
    const onVis = () => {
      if (document.visibilityState === 'visible') void checkUpdates();
    };
    const onManualCheck = () => {
      setDismissedKey(null);
      try {
        sessionStorage.removeItem('dd_update_dismissed');
      } catch {
        // ignore
      }
      void checkUpdates();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('dd-check-updates', onManualCheck);
    const detachProgress = onNativeUpdateProgress((ev) => {
      setProgressEv(ev);
      if (ev.stage === 'error' || ev.stage === 'installing' || ev.stage === 'permission_needed' || ev.stage === 'ready') {
        setBusy(false);
      }
    });

    return () => {
      window.clearInterval(timer);
      detachResume();
      detachProgress();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('dd-check-updates', onManualCheck);
    };
  }, [checkUpdates]);

  const evalRes = evaluateUpdateMode(server);
  if (!server || evalRes.mode === 'none') return null;

  const dismissId = `${evalRes.mode}:${evalRes.targetVersion}`;
  if (dismissedKey === dismissId && !server.forceUpdate && !busy) return null;

  const nativeInfo = isNativeApp() ? getNativeAppVersion() : null;
  const activeWebVer = nativeInfo?.activeWebVersion || CURRENT_WEB_VERSION;
  const canAlsoRunOta =
    evalRes.mode === 'apk_inplace' &&
    Boolean(server.webBundleUrl) &&
    Boolean(server.webVersion) &&
    server.webVersion !== activeWebVer;

  const handleDismiss = () => {
    setDismissedKey(dismissId);
    setProgressEv(null);
    setBusy(false);
    try {
      sessionStorage.setItem('dd_update_dismissed', dismissId);
    } catch {
      // ignore
    }
  };

  const handleOtaFallbackClick = () => {
    if (!server.webBundleUrl) return;
    setProgressEv(null);
    setBusy(true);
    const started = startNativeOtaUpdate(
      toAbsoluteUrl(server.webBundleUrl),
      server.webVersion,
      server.webBundleSha256 || ''
    );
    if (!started) {
      setBusy(false);
      window.location.reload();
    }
  };

  const notes =
    lang === 'bn'
      ? server.releaseNotesBn || server.releaseNotesEn
      : lang === 'hi'
      ? server.releaseNotesHi || server.releaseNotesEn
      : server.releaseNotesEn;

  const handleUpdateClick = async () => {
    setProgressEv(null);

    if (evalRes.mode === 'ota' && server.webBundleUrl) {
      setBusy(true);
      const started = startNativeOtaUpdate(
        toAbsoluteUrl(server.webBundleUrl),
        server.webVersion,
        server.webBundleSha256 || ''
      );
      if (!started) {
        setBusy(false);
        window.location.reload();
      }
      return;
    }

    if (evalRes.mode === 'apk_inplace') {
      setBusy(true);
      const started = startNativeApkUpdate(toAbsoluteUrl(server.apkUrl), server.versionName);
      if (!started) {
        setBusy(false);
        window.open(toAbsoluteUrl(server.apkUrl), '_blank');
      }
      return;
    }

    if (evalRes.mode === 'apk_legacy_bridge') {
      window.open(toAbsoluteUrl(server.apkUrl), '_blank');
      return;
    }

    if (evalRes.mode === 'web_reload') {
      setBusy(true);
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
        }
        if ('caches' in window) {
          const names = await caches.keys();
          await Promise.all(names.map((n) => caches.delete(n).catch(() => false)));
        }
      } catch {
        // ignore SW errors
      }
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('v', server.webVersion);
      window.location.replace(nextUrl.toString());
    }
  };

  const title =
    evalRes.mode === 'apk_legacy_bridge'
      ? lang === 'bn'
        ? `অটো-আপডেটের জন্য v${server.versionName} ইনস্টল করুন`
        : lang === 'hi'
        ? `ऑटो-अपडेट के लिए v${server.versionName} इंस्टॉल करें`
        : `Update to v${server.versionName} (Enables In-App Auto-Update)`
      : evalRes.mode === 'apk_inplace'
      ? lang === 'bn'
        ? `নতুন অ্যাপ আপডেট v${server.versionName} এসেছে!`
        : lang === 'hi'
        ? `नया ऐप अपडेट v${server.versionName} उपलब्ध!`
        : `App Update v${server.versionName} Available!`
      : lang === 'bn'
      ? 'নতুন আপডেট প্রস্তুত — ডিলিট ছাড়াই আপডেট করুন!'
      : lang === 'hi'
      ? 'नया अपडेट तैयार — बिना अनइंस्टॉल अपडेट करें!'
      : 'New Update Ready — Instant In-App Update!';

  const buttonLabel =
    evalRes.mode === 'apk_legacy_bridge'
      ? lang === 'bn'
        ? `v${server.versionName} ডাউনলোড`
        : `Get v${server.versionName}`
      : lang === 'bn'
      ? 'আপডেট করুন'
      : lang === 'hi'
      ? 'अपडेट करें'
      : 'Update Now';

  return (
    <div className="rounded-2xl border border-emerald-400/80 bg-gradient-to-r from-emerald-600/12 via-teal-500/10 to-indigo-600/12 px-3.5 py-2.5 text-xs shadow-sm dark:border-emerald-600/80 dark:from-emerald-950/70 dark:via-slate-900 dark:to-indigo-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <p className="font-extrabold text-slate-900 dark:text-white">{title}</p>
            {notes && <p className="mt-0.5 text-[11px] text-slate-700 dark:text-slate-300">{notes}</p>}
            {evalRes.mode === 'apk_inplace' && (
              <p className="mt-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                {lang === 'bn'
                  ? 'টিপস: যদি "package conflicts" দেখায়, পুরোনো অ্যাপ একবার uninstall করে নতুন APK দিন — অথবা ডানপাশের Instant UI Update চাপুন।'
                  : 'Tip: If Android says "package conflicts", uninstall the old debug APK once and install v1.6 — or tap Instant UI Update.'}
              </p>
            )}
            {evalRes.mode === 'apk_legacy_bridge' && (
              <p className="mt-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                {lang === 'bn'
                  ? 'টিপস: v1.6 একবার ইনস্টল করলে এরপর থেকে সব UI আপডেট অ্যাপের ভেতরেই অটোমেটিক হবে।'
                  : 'Tip: Once v1.6 is installed, all UI updates run right inside the app.'}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUpdateClick()}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {busy ? (lang === 'bn' ? 'আপডেট হচ্ছে...' : 'Updating...') : buttonLabel}
          </button>
          {canAlsoRunOta && !busy && (
            <button
              type="button"
              onClick={handleOtaFallbackClick}
              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-xl border border-emerald-500 bg-white px-2.5 text-[11px] font-bold text-emerald-700 shadow-sm hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
            >
              <RefreshCw className="h-3 w-3" />
              {lang === 'bn' ? 'Instant UI Update' : 'Instant UI Update'}
            </button>
          )}
          {!server.forceUpdate && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss update banner"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {progressEv && (
        <div className="mt-2 space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-200 ${
                progressEv.stage === 'error' ? 'bg-rose-500' : 'bg-emerald-600'
              }`}
              style={{ width: `${Math.max(4, Math.min(100, progressEv.progress || 0))}%` }}
            />
          </div>
          <p
            className={`text-[11px] font-semibold ${
              progressEv.stage === 'error'
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {progressEv.message || `${progressEv.stage}... ${progressEv.progress}%`}
          </p>
        </div>
      )}
    </div>
  );
}

export function CheckForUpdatesRow() {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith('bn') ? 'bn' : i18n.language.startsWith('hi') ? 'hi' : 'en';
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const native = isNativeApp() ? getNativeAppVersion() : null;
  const currentLabel = native
    ? `v${native.versionName || '1.3'}${native.activeWebVersion ? ` (${native.activeWebVersion})` : ''}`
    : `Web ${CURRENT_WEB_VERSION}`;

  const handleCheck = async () => {
    setChecking(true);
    setMsg(null);
    window.dispatchEvent(new Event('dd-check-updates'));
    const server = await fetchServerAppVersion();
    setChecking(false);
    if (!server) {
      setMsg(lang === 'bn' ? 'সার্ভারের সাথে যোগাযোগ করা যায়নি।' : 'Could not check right now.');
      return;
    }
    const res = evaluateUpdateMode(server);
    if (res.mode === 'none') {
      setMsg(lang === 'bn' ? 'আপনি লেটেস্ট ভার্সনেই আছেন!' : 'You are already on the latest version!');
    } else {
      setMsg(
        lang === 'bn'
          ? `নতুন আপডেট পাওয়া গেছে (${res.targetVersion}) — উপরে "আপডেট করুন" বাটনে ট্যাপ করুন।`
          : `Update found (${res.targetVersion}) — tap "Update Now" at the top.`
      );
    }
  };

  return (
    <div className="app-subcard space-y-2 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'অ্যাপ আপডেট ও ভার্সন' : lang === 'hi' ? 'ऐप अपडेट और वर्ज़न' : 'App Updates & Version'}
          </p>
          <p className="truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'বর্তমান:' : 'Installed:'} {currentLabel}
          </p>
        </div>
        <button
          type="button"
          disabled={checking}
          onClick={() => void handleCheck()}
          className="ui-btn-secondary shrink-0 px-2.5 py-1 text-[11px]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          {lang === 'bn' ? 'চেক করুন' : 'Check Updates'}
        </button>
      </div>
      {msg && (
        <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {msg}
        </p>
      )}
    </div>
  );
}
