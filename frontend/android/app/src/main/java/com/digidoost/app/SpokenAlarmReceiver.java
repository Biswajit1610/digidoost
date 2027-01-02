package com.digidoost.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;

/**
 * Keeps the proven v1.6 background TextToSpeech flow intact and adds an isolated,
 * best-effort alarm Ringtone so both the alarm sound and spoken reminder play together.
 */
public class SpokenAlarmReceiver extends BroadcastReceiver {
    public static final String EXTRA_TEXT = "extra_spoken_text";
    private static volatile Ringtone activeRing;
    private TextToSpeech tts;

    private static Locale detectLocale(String text) {
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch >= 0x0980 && ch <= 0x09FF) return new Locale("bn", "IN");
            if (ch >= 0x0900 && ch <= 0x097F) return new Locale("hi", "IN");
        }
        return new Locale("en", "IN");
    }

    public static void stopRingtoneOnly() {
        Ringtone r = activeRing;
        activeRing = null;
        if (r != null) {
            try {
                r.stop();
            } catch (Throwable ignored) {
                // ignore ringtone stop error
            }
        }
    }

    private static Ringtone startRingtoneSafely(Context appCtx) {
        try {
            stopRingtoneOnly();
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (uri == null) return null;

            Ringtone ring = RingtoneManager.getRingtone(appCtx, uri);
            if (ring == null) return null;

            ring.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ring.setLooping(true);
                try {
                    ring.setVolume(0.65f);
                } catch (Throwable ignored) {
                    // keep device default volume if ROM rejects setVolume
                }
            }
            ring.play();
            activeRing = ring;
            return ring;
        } catch (Throwable ignored) {
            // Never let ringtone errors interfere with the proven v1.6 TTS flow
            return null;
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        if (text == null || text.trim().isEmpty()) return;

        // If Digidoost is already open in foreground, LiveReminderMonitor rings & speaks cleanly
        if (MainActivity.isAppInForeground) return;

        final String spokenText = text.trim();
        final Locale targetLocale = detectLocale(spokenText);
        final PendingResult pendingResult = goAsync();
        final Handler handler = new Handler(Looper.getMainLooper());
        final Ringtone[] ringHolder = new Ringtone[1];
        final boolean[] finished = new boolean[] { false };

        final Runnable safetyFinish = () -> {
            if (finished[0]) return;
            finished[0] = true;
            try {
                if (ringHolder[0] != null) {
                    ringHolder[0].stop();
                    if (activeRing == ringHolder[0]) activeRing = null;
                    ringHolder[0] = null;
                } else {
                    stopRingtoneOnly();
                }
            } catch (Throwable ignored) {
                // ignore stop error
            }
            try {
                if (tts != null) {
                    tts.stop();
                    tts.shutdown();
                    tts = null;
                }
            } catch (Exception ignored) {
                // ignore shutdown error
            }
            try {
                pendingResult.finish();
            } catch (Exception ignored) {
                // already finished
            }
        };

        // Safety cap matches proven v1.6 timing so Android never flags the receiver as hung
        handler.postDelayed(safetyFinish, 14_000);

        final Context appCtx = context.getApplicationContext();

        // Bind TextToSpeech FIRST (exact v1.6 flow, zero delay or heavy setup before TTS)
        tts = new TextToSpeech(appCtx, status -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                if (ringHolder[0] != null) {
                    handler.postDelayed(() -> {
                        handler.removeCallbacks(safetyFinish);
                        safetyFinish.run();
                    }, 4_500);
                } else {
                    handler.removeCallbacks(safetyFinish);
                    safetyFinish.run();
                }
                return;
            }
            try {
                int avail = tts.isLanguageAvailable(targetLocale);
                if (avail >= TextToSpeech.LANG_AVAILABLE) {
                    tts.setLanguage(targetLocale);
                } else {
                    tts.setLanguage(Locale.ENGLISH);
                }
                tts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                tts.setSpeechRate(0.95f);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {}

                    @Override
                    public void onDone(String utteranceId) {
                        if (ringHolder[0] != null) {
                            handler.postDelayed(() -> {
                                handler.removeCallbacks(safetyFinish);
                                safetyFinish.run();
                            }, 4_500);
                        } else {
                            handler.post(() -> {
                                handler.removeCallbacks(safetyFinish);
                                safetyFinish.run();
                            });
                        }
                    }

                    @Override
                    public void onError(String utteranceId) {
                        if (ringHolder[0] != null) {
                            handler.postDelayed(() -> {
                                handler.removeCallbacks(safetyFinish);
                                safetyFinish.run();
                            }, 4_500);
                        } else {
                            handler.post(() -> {
                                handler.removeCallbacks(safetyFinish);
                                safetyFinish.run();
                            });
                        }
                    }
                });
                tts.speak(spokenText, TextToSpeech.QUEUE_FLUSH, null, "dd-spoken-alarm");
            } catch (Exception e) {
                handler.post(() -> {
                    handler.removeCallbacks(safetyFinish);
                    safetyFinish.run();
                });
            }
        });

        // Start default alarm ringtone in complete isolation while TTS initializes and speaks
        ringHolder[0] = startRingtoneSafely(appCtx);
    }
}
