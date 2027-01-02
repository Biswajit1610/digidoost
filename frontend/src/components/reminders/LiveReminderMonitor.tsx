import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { BellRing, CheckCircle2, Clock, MessageCircle, MessageSquare, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { buildSmsUrl, buildWhatsAppUrl } from '../../hooks/useMobileCapabilities';
import { trackContactInteraction } from '../../utils/contactTracker';
import {
  playNotificationChime,
  startAlarmRingtoneLoop,
  stopAlarmRingtoneLoop,
  unlockAlarmAudio,
  useVoice,
} from '../../hooks/useVoice';
import { api } from '../../services/api';
import { ReminderItem } from '../../types';
import { formatDateTime } from '../../utils/format';
import { isNativeApp, syncNativeAlarms } from '../../utils/nativeBridge';

const CACHED_REMINDERS_KEY = 'dd_cached_reminders_v1';

function readCachedReminders(): ReminderItem[] {
  try {
    const raw = localStorage.getItem(CACHED_REMINDERS_KEY);
    return raw ? (JSON.parse(raw) as ReminderItem[]) : [];
  } catch {
    return [];
  }
}

export function LiveReminderMonitor() {
  const { t, i18n } = useTranslation();
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const speechLang = i18n.language.startsWith('hi') ? 'hi-IN' : i18n.language.startsWith('en') ? 'en-IN' : 'bn-IN';
  const { speak, stopSpeaking } = useVoice({ lang: speechLang });
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [muted, setMuted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const announcedIdsRef = useRef<Set<string>>(new Set());

  const { data: reminders = readCachedReminders() } = useQuery({
    queryKey: ['live-alarm-watch'],
    enabled: isAuthenticated,
    initialData: () => {
      const cached = readCachedReminders();
      return cached.length > 0 ? cached : undefined;
    },
    queryFn: async () => {
      const res = await api.get('/reminders');
      const items = (res.data.data.items || []) as ReminderItem[];
      try {
        localStorage.setItem(CACHED_REMINDERS_KEY, JSON.stringify(items.slice(0, 100)));
      } catch {
        // ignore storage quota errors
      }
      return items;
    },
    refetchInterval: 3000,
  });

  useEffect(() => {
    const unlock = () => unlockAlarmAudio();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const ringingAlarms = reminders.filter((r) => {
    if (dismissedIds.includes(r.id)) return false;
    if (r.status === 'COMPLETED' || r.status === 'CANCELLED') return false;
    if (r.status === 'TRIGGERED') return true;
    const targetMs = new Date(r.snoozedUntil || r.scheduledAt).getTime();
    return Number.isFinite(targetMs) && targetMs <= nowMs;
  });

  const activeAlarmIdsKey = ringingAlarms.map((r) => r.id).join(',');

  // Sync future alarms to native Android/iOS OS scheduler when running inside the Capacitor app
  const remindersSyncKey = reminders
    .filter((r) => r.status === 'PENDING' || r.status === 'SNOOZED')
    .map((r) => `${r.id}:${r.snoozedUntil || r.scheduledAt}:${r.title}`)
    .join('|');
  useEffect(() => {
    if (!isNativeApp() || !isAuthenticated) return;
    void syncNativeAlarms(reminders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remindersSyncKey, isAuthenticated]);

  useEffect(() => {
    if (!activeAlarmIdsKey || muted) {
      stopAlarmRingtoneLoop();
      return () => undefined;
    }

    const first = ringingAlarms[0];
    const spokenMeta = (first?.metadata || {}) as { spokenMessage?: string };
    const messageToSpeak = (spokenMeta.spokenMessage || first?.title || '').trim();
    const spokenLine = `${t('alarm.spokenPrefix')} ${messageToSpeak}`.trim();

    let ringDelayTimer: number | null = null;
    let repeatDelayTimer: number | null = null;
    let repeatSpeakTimer: number | null = null;
    let cancelled = false;

    if (first && !announcedIdsRef.current.has(first.id)) {
      announcedIdsRef.current.add(first.id);
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      try {
        if ('vibrate' in navigator) navigator.vibrate([320, 120, 320, 120, 420]);
      } catch {
        // ignore vibrate restriction
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const notifTitle = `${t('alarm.browserNoticeTitle')}: ${messageToSpeak || first.title}`;
        const notifBody = messageToSpeak || t('alarm.browserNoticeBody');
        const notifOpts: NotificationOptions = {
          body: notifBody,
          tag: `alarm-${first.id}`,
          icon: '/icons/icon-192.png',
          badge: '/icons/favicon-64.png',
        };
        if ('serviceWorker' in navigator) {
          void navigator.serviceWorker.ready
            .then((reg) => reg.showNotification(notifTitle, notifOpts))
            .catch(() => new Notification(notifTitle, notifOpts));
        } else {
          new Notification(notifTitle, notifOpts);
        }
      }

      // Play a crisp chime, speak the reminder message CLEARLY without ringtone drowning it out,
      // then start the ringtone loop 4s later and re-announce the message every 20s!
      playNotificationChime();
      speak(spokenLine);
      ringDelayTimer = window.setTimeout(() => {
        if (!cancelled) startAlarmRingtoneLoop();
      }, 4000);
      repeatSpeakTimer = window.setInterval(() => {
        if (cancelled) return;
        stopAlarmRingtoneLoop();
        speak(spokenLine);
        if (repeatDelayTimer !== null) window.clearTimeout(repeatDelayTimer);
        repeatDelayTimer = window.setTimeout(() => {
          if (!cancelled) startAlarmRingtoneLoop();
        }, 4000);
      }, 20_000);
    } else {
      startAlarmRingtoneLoop();
    }

    return () => {
      cancelled = true;
      if (ringDelayTimer !== null) window.clearTimeout(ringDelayTimer);
      if (repeatDelayTimer !== null) window.clearTimeout(repeatDelayTimer);
      if (repeatSpeakTimer !== null) window.clearInterval(repeatSpeakTimer);
      stopAlarmRingtoneLoop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAlarmIdsKey, muted]);

  const actionMutation = useMutation({
    mutationFn: async ({ id, action, minutes }: { id: string; action: 'complete' | 'snooze'; minutes?: number }) => {
      if (action === 'complete') await api.post(`/reminders/${id}/complete`);
      else await api.post(`/reminders/${id}/snooze`, { snoozeMinutes: minutes || 10 });
    },
    onSuccess: (_data, vars) => {
      stopAlarmRingtoneLoop();
      stopSpeaking();
      announcedIdsRef.current.delete(vars.id);
      setDismissedIds((prev) => prev.filter((x) => x !== vars.id));
      queryClient.invalidateQueries({ queryKey: ['live-alarm-watch'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  if (ringingAlarms.length === 0) return null;

  return (
    <div className="fixed right-3 top-16 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-3 sm:right-6">
      <AnimatePresence>
        {ringingAlarms.slice(0, 2).map((rem) => {
          const gMeta = (rem.metadata || {}) as {
            greetingContactId?: string;
            greetingContactName?: string;
            greetingPhone?: string | null;
          };
          const greetingPhone = gMeta.greetingPhone || null;
          const greetingBody = rem.description || rem.title;

          return (
          <motion.div
            key={rem.id}
            initial={{ opacity: 0, y: 24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            className="app-card border-2 border-indigo-500 p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 animate-bounce items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 via-amber-500 to-orange-500 text-white shadow-lg">
                  <BellRing className="h-5 w-5" />
                </span>
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-amber-400">
                    ⏰ {t('alarm.ringingTitle')} • {rem.category}
                  </span>
                  <h4 className="text-base font-extrabold text-slate-900 dark:text-white">{rem.title}</h4>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="ui-btn-secondary h-8 w-8 p-0"
                  aria-label="Toggle sound"
                >
                  {muted ? <VolumeX className="h-4 w-4 text-rose-500" /> : <Volume2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopAlarmRingtoneLoop();
                    stopSpeaking();
                    setDismissedIds((prev) => [...prev, rem.id]);
                  }}
                  aria-label={t('common.close')}
                  className="ui-btn-secondary h-8 w-8 p-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              {t('alarm.scheduledFor')}: {formatDateTime(rem.snoozedUntil || rem.scheduledAt, user?.preferences?.timezone || 'Asia/Kolkata')}
            </p>

            {greetingPhone && (
              <div className="mt-3 space-y-1.5 rounded-xl border border-emerald-300/80 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-800 dark:bg-emerald-950/40">
                <p className="line-clamp-2 font-medium text-slate-800 dark:text-slate-100">{greetingBody}</p>
                <div className="flex flex-wrap gap-1.5">
                  <a
                    href={buildWhatsAppUrl(greetingPhone, greetingBody)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      if (gMeta.greetingContactId) {
                        trackContactInteraction(gMeta.greetingContactId, 'WHATSAPP', `Sent greeting to ${gMeta.greetingContactName || 'Contact'}`);
                      }
                      actionMutation.mutate({ id: rem.id, action: 'complete' });
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Send WhatsApp
                  </a>
                  <a
                    href={buildSmsUrl(greetingPhone, greetingBody)}
                    onClick={() => {
                      if (gMeta.greetingContactId) {
                        trackContactInteraction(gMeta.greetingContactId, 'SMS', `Sent greeting SMS to ${gMeta.greetingContactName || 'Contact'}`);
                      }
                      actionMutation.mutate({ id: rem.id, action: 'complete' });
                    }}
                    className="ui-btn-secondary h-8 px-2.5 text-xs"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-sky-600" /> SMS
                  </a>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => actionMutation.mutate({ id: rem.id, action: 'complete' })}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" /> {t('alarm.markDone')}
              </button>
              <button
                type="button"
                onClick={() => actionMutation.mutate({ id: rem.id, action: 'snooze', minutes: 5 })}
                className="ui-btn-secondary px-3 py-2 text-xs"
              >
                {t('alarm.snooze5')}
              </button>
              <button
                type="button"
                onClick={() => actionMutation.mutate({ id: rem.id, action: 'snooze', minutes: 10 })}
                className="ui-btn-secondary px-3 py-2 text-xs"
              >
                {t('alarm.snooze10')}
              </button>
            </div>
          </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
