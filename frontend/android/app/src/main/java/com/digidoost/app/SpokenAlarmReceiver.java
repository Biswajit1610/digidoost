package com.digidoost.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;

/**
 * Speaks the user's exact voice reminder message aloud when an Android OS alarm fires
 * while the app is minimized or the phone screen is locked.
 */
public class SpokenAlarmReceiver extends BroadcastReceiver {
    public static final String EXTRA_TEXT = "extra_spoken_text";
    private TextToSpeech tts;

    private static Locale detectLocale(String text) {
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch >= 0x0980 && ch <= 0x09FF) return new Locale("bn", "IN");
            if (ch >= 0x0900 && ch <= 0x097F) return new Locale("hi", "IN");
        }
        return new Locale("en", "IN");
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        if (text == null || text.trim().isEmpty()) return;

        // If Digidoost is already open in foreground, LiveReminderMonitor speaks with neural voice cleanly
        if (MainActivity.isAppInForeground) return;

        final String spokenText = text.trim();
        final Locale targetLocale = detectLocale(spokenText);
        final PendingResult pendingResult = goAsync();
        final Handler handler = new Handler(Looper.getMainLooper());
        final Runnable safetyFinish = () -> {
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

        // Safety cap so Android never flags the receiver as hung
        handler.postDelayed(safetyFinish, 14_000);

        final Context appCtx = context.getApplicationContext();
        tts = new TextToSpeech(appCtx, status -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                handler.removeCallbacks(safetyFinish);
                safetyFinish.run();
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
                        handler.removeCallbacks(safetyFinish);
                        safetyFinish.run();
                    }

                    @Override
                    public void onError(String utteranceId) {
                        handler.removeCallbacks(safetyFinish);
                        safetyFinish.run();
                    }
                });
                tts.speak(spokenText, TextToSpeech.QUEUE_FLUSH, null, "dd-spoken-alarm");
            } catch (Exception e) {
                handler.removeCallbacks(safetyFinish);
                safetyFinish.run();
            }
        });
    }
}
