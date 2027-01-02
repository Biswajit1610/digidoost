package com.digidoost.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import androidx.core.app.NotificationCompat;
import java.util.Locale;

/**
 * Rings the phone's real looping alarm ringtone + vibration AND speaks the exact voice reminder
 * message aloud even when Digidoost is completely closed or swiped away from recents.
 */
public class SpokenAlarmReceiver extends BroadcastReceiver {
    public static final String EXTRA_TEXT = "extra_spoken_text";
    public static final String ACTION_STOP_ALARM = "com.digidoost.app.STOP_ALARM";
    private static final String RING_CHANNEL_ID = "digidoost-spoken-alarm-ring";
    private static final int RING_NOTIF_ID = 884422;
    private static final long AUTO_STOP_MS = 25_000L;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static MediaPlayer activePlayer;
    private static TextToSpeech activeTts;
    private static Vibrator activeVibrator;
    private static PowerManager.WakeLock activeWakeLock;
    private static Runnable activeStopTask;
    private static Runnable activeSpeakTask;
    private static Runnable activeRepeatSpeakTask;
    private static PendingResult activePendingResult;

    private static Locale detectLocale(String text) {
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch >= 0x0980 && ch <= 0x09FF) return new Locale("bn", "IN");
            if (ch >= 0x0900 && ch <= 0x097F) return new Locale("hi", "IN");
        }
        return new Locale("en", "IN");
    }

    public static synchronized void stopActiveAlarm(Context context) {
        if (activeSpeakTask != null) {
            MAIN.removeCallbacks(activeSpeakTask);
            activeSpeakTask = null;
        }
        if (activeRepeatSpeakTask != null) {
            MAIN.removeCallbacks(activeRepeatSpeakTask);
            activeRepeatSpeakTask = null;
        }
        if (activeStopTask != null) {
            MAIN.removeCallbacks(activeStopTask);
            activeStopTask = null;
        }
        if (activePlayer != null) {
            try {
                if (activePlayer.isPlaying()) activePlayer.stop();
                activePlayer.release();
            } catch (Exception ignored) {
                // ignore release error
            }
            activePlayer = null;
        }
        if (activeTts != null) {
            try {
                activeTts.stop();
                activeTts.shutdown();
            } catch (Exception ignored) {
                // ignore shutdown error
            }
            activeTts = null;
        }
        if (activeVibrator != null) {
            try {
                activeVibrator.cancel();
            } catch (Exception ignored) {
                // ignore cancel error
            }
            activeVibrator = null;
        }
        if (activeWakeLock != null) {
            try {
                if (activeWakeLock.isHeld()) activeWakeLock.release();
            } catch (Exception ignored) {
                // ignore wakelock release error
            }
            activeWakeLock = null;
        }
        if (context != null) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(RING_NOTIF_ID);
            } catch (Exception ignored) {
                // ignore notification cancel error
            }
        }
        if (activePendingResult != null) {
            try {
                activePendingResult.finish();
            } catch (Exception ignored) {
                // already finished
            }
            activePendingResult = null;
        }
    }

    private void showAlarmStopNotification(Context context, String spokenText) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    RING_CHANNEL_ID,
                    "Active Alarm Controls",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Shows a Stop button while a voice alarm is ringing.");
                ch.setSound(null, null); // MediaPlayer handles the real looping alarm ringtone directly
                ch.enableVibration(false);
                nm.createNotificationChannel(ch);
            }

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent openPi = PendingIntent.getActivity(
                context,
                RING_NOTIF_ID + 1,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            Intent stopIntent = new Intent(context, SpokenAlarmReceiver.class);
            stopIntent.setAction(ACTION_STOP_ALARM);
            PendingIntent stopPi = PendingIntent.getBroadcast(
                context,
                RING_NOTIF_ID + 2,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, RING_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle("⏰ Digidoost Alarm")
                .setContentText(spokenText)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setContentIntent(openPi)
                .setDeleteIntent(stopPi)
                .setAutoCancel(true)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Alarm", stopPi);

            nm.notify(RING_NOTIF_ID, builder.build());
        } catch (Exception ignored) {
            // ignore notification permission issues
        }
    }

    private void startRingtoneAndVibration(Context appCtx) {
        try {
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);

            if (alarmUri != null) {
                MediaPlayer mp = new MediaPlayer();
                mp.setDataSource(appCtx, alarmUri);
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                );
                mp.setLooping(true);
                mp.setVolume(1.0f, 1.0f);
                mp.prepare();
                mp.start();
                activePlayer = mp;
            }
        } catch (Exception ignored) {
            // Continue with TTS and vibration even if ringtone URI unavailable
        }

        try {
            Vibrator vib = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) appCtx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vib = vm.getDefaultVibrator();
            } else {
                vib = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vib != null && vib.hasVibrator()) {
                long[] pattern = new long[] { 0, 450, 250, 450, 250, 500 };
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vib.vibrate(pattern, 0);
                }
                activeVibrator = vib;
            }
        } catch (Exception ignored) {
            // ignore vibration restriction
        }
    }

    private void duckRingtone(float volume) {
        try {
            if (activePlayer != null && activePlayer.isPlaying()) {
                activePlayer.setVolume(volume, volume);
            }
        } catch (Exception ignored) {
            // ignore volume change error
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        final Context appCtx = context.getApplicationContext();

        if (ACTION_STOP_ALARM.equals(intent.getAction())) {
            stopActiveAlarm(appCtx);
            return;
        }

        String text = intent.getStringExtra(EXTRA_TEXT);
        if (text == null || text.trim().isEmpty()) return;

        // If Digidoost is open in foreground, LiveReminderMonitor rings & speaks cleanly with neural voice
        if (MainActivity.isAppInForeground) return;

        stopActiveAlarm(appCtx);

        final String spokenText = text.trim();
        final Locale targetLocale = detectLocale(spokenText);
        activePendingResult = goAsync();

        try {
            PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                activeWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Digidoost:SpokenAlarm");
                activeWakeLock.acquire(AUTO_STOP_MS + 2000L);
            }
        } catch (Exception ignored) {
            // ignore wakelock restriction
        }

        // 1. Immediately start real looping alarm ringtone + vibration + Stop Alarm notification!
        showAlarmStopNotification(appCtx, spokenText);
        startRingtoneAndVibration(appCtx);

        // 2. Schedule automatic stop safety timer so the alarm doesn't run forever if user is away
        activeStopTask = () -> stopActiveAlarm(appCtx);
        MAIN.postDelayed(activeStopTask, AUTO_STOP_MS);

        // 3. Prepare TextToSpeech and speak cleanly alongside the ringtone (ducking volume while speaking!)
        activeTts = new TextToSpeech(appCtx, status -> {
            if (status != TextToSpeech.SUCCESS || activeTts == null) return;
            try {
                int avail = activeTts.isLanguageAvailable(targetLocale);
                if (avail >= TextToSpeech.LANG_AVAILABLE) {
                    activeTts.setLanguage(targetLocale);
                } else {
                    activeTts.setLanguage(Locale.ENGLISH);
                }
                activeTts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                activeTts.setSpeechRate(0.95f);
                activeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        MAIN.post(() -> duckRingtone(0.22f));
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        MAIN.post(() -> duckRingtone(1.0f));
                    }

                    @Override
                    public void onError(String utteranceId) {
                        MAIN.post(() -> duckRingtone(1.0f));
                    }
                });

                // Ring loudly for 1.2s FIRST, then speak the message clearly while keeping the alarm ringing!
                activeSpeakTask = () -> {
                    if (activeTts != null) {
                        try {
                            activeTts.speak(spokenText, TextToSpeech.QUEUE_FLUSH, null, "dd-spoken-1");
                        } catch (Exception ignored) {
                            duckRingtone(1.0f);
                        }
                    }
                };
                MAIN.postDelayed(activeSpeakTask, 1200L);

                // Repeat the spoken message once more at 12s while the ringtone continues
                activeRepeatSpeakTask = () -> {
                    if (activeTts != null) {
                        try {
                            activeTts.speak(spokenText, TextToSpeech.QUEUE_FLUSH, null, "dd-spoken-2");
                        } catch (Exception ignored) {
                            duckRingtone(1.0f);
                        }
                    }
                };
                MAIN.postDelayed(activeRepeatSpeakTask, 12_000L);
            } catch (Exception ignored) {
                duckRingtone(1.0f);
            }
        });
    }
}
