package com.digidoost.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static volatile boolean isAppInForeground = false;

    private static final String PREFS_NAME = "dd_updater";
    private static final String KEY_ACTIVE_WEB_VERSION = "activeWebVersion";
    private static final String KEY_OTA_NATIVE_CODE = "otaNativeVersionCode";
    private static final String OTA_DIR_NAME = "live_web";
    private static final String OTA_NEXT_DIR_NAME = "live_web_next";
    private static final String OTA_OLD_DIR_NAME = "live_web_old";
    private static final String UPDATE_CACHE_DIR = "updates";
    private static final String UPDATE_APK_FILE = "Digidoost-update.apk";

    private volatile boolean updateInProgress = false;
    private volatile boolean pendingApkInstall = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applySystemBarInsetsAndColors();
        restoreLiveOtaBundleIfMatching();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new DigidoostNativeBridge(), "DigidoostNative");
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        isAppInForeground = true;
        SpokenAlarmReceiver.stopActiveAlarm(this);
        applySystemBarInsetsAndColors();
        if (pendingApkInstall && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (getPackageManager().canRequestPackageInstalls()) {
                pendingApkInstall = false;
                File apk = new File(new File(getCacheDir(), UPDATE_CACHE_DIR), UPDATE_APK_FILE);
                if (apk.exists() && apk.length() > 100_000) {
                    launchApkInstaller(apk);
                }
            }
        }
    }

    @Override
    public void onPause() {
        isAppInForeground = false;
        super.onPause();
    }

    private long getCurrentVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private String getCurrentVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.4";
        } catch (Exception e) {
            return "1.4";
        }
    }

    private void restoreLiveOtaBundleIfMatching() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            long savedNativeCode = prefs.getLong(KEY_OTA_NATIVE_CODE, -1);
            long currentCode = getCurrentVersionCode();
            File liveDir = new File(getFilesDir(), OTA_DIR_NAME);
            File liveIndex = new File(liveDir, "index.html");

            if (savedNativeCode > 0 && savedNativeCode != currentCode) {
                // Native APK was upgraded — discard older OTA web bundle and use freshly bundled assets
                deleteRecursively(liveDir);
                prefs.edit().remove(KEY_OTA_NATIVE_CODE).remove(KEY_ACTIVE_WEB_VERSION).apply();
                return;
            }

            if (savedNativeCode == currentCode && liveIndex.exists() && getBridge() != null) {
                String targetPath = liveDir.getAbsolutePath();
                String currentPath = getBridge().getServerBasePath();
                if (!targetPath.equals(currentPath)) {
                    getBridge().setServerBasePath(targetPath);
                }
            }
        } catch (Exception ignored) {
            // Fall back safely to APK bundled assets
        }
    }

    private void applySystemBarInsetsAndColors() {
        Window window = getWindow();
        if (window == null) return;

        int nightModeFlags = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isDark = nightModeFlags == Configuration.UI_MODE_NIGHT_YES;
        int barBgColor = Color.parseColor(isDark ? "#0A0E17" : "#F4F5FA");

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(barBgColor);

            // Prevent Android 15/16 edge-to-edge system bars, notch/cutout & keyboard
            // from overlapping the WebView header, drawers, modals, or bottom navigation bar.
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private void emitUpdateProgress(String kind, String stage, int progress, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("kind", kind);
            obj.put("stage", stage);
            obj.put("progress", progress);
            if (message != null) obj.put("message", message);
            String js = "window.dispatchEvent(new CustomEvent('dd-update-progress',{detail:" + obj.toString() + "}));";
            runOnUiThread(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            });
        } catch (Exception ignored) {
            // Ignore event dispatch errors
        }
    }

    private HttpURLConnection openFollowingRedirects(String urlStr) throws IOException {
        String current = urlStr;
        for (int i = 0; i < 6; i++) {
            URL url = new URL(current);
            String proto = url.getProtocol();
            if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) {
                throw new IOException("Unsupported update URL protocol");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("Cache-Control", "no-cache");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new IOException("Invalid redirect");
                current = new URL(url, loc).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IOException("Server returned HTTP " + code);
            }
            return conn;
        }
        throw new IOException("Too many redirects");
    }

    private void downloadToFile(String urlStr, File destFile, String kind) throws IOException {
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        HttpURLConnection conn = openFollowingRedirects(urlStr);
        try {
            long total = conn.getContentLengthLong();
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(destFile)) {
                byte[] buf = new byte[16 * 1024];
                long readTotal = 0;
                int lastPct = -1;
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    readTotal += n;
                    int pct = total > 0 ? (int) Math.min(99, (readTotal * 100) / total) : 50;
                    if (pct != lastPct && (pct % 5 == 0 || pct == 99)) {
                        lastPct = pct;
                        emitUpdateProgress(kind, "downloading", pct, null);
                    }
                }
                out.flush();
            }
        } finally {
            conn.disconnect();
        }
    }

    private String sha256Hex(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    private void unzipSafely(File zipFile, File targetDir) throws IOException {
        String targetCanonical = targetDir.getCanonicalPath() + File.separator;
        byte[] buf = new byte[16 * 1024];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(targetDir, entry.getName());
                String outCanonical = outFile.getCanonicalPath();
                // Strict Zip-Slip prevention
                if (!outCanonical.startsWith(targetCanonical) && !outCanonical.equals(targetDir.getCanonicalPath())) {
                    throw new IOException("Blocked unsafe zip path: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        target.delete();
    }

    private void launchApkInstaller(File apkFile) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !getPackageManager().canRequestPackageInstalls()) {
                    pendingApkInstall = true;
                    Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    permIntent.setData(Uri.fromParts("package", getPackageName(), null));
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(permIntent);
                    emitUpdateProgress(
                        "apk",
                        "permission_needed",
                        100,
                        "Enable 'Allow from this source' once — Digidoost will continue updating automatically."
                    );
                    return;
                }

                Uri contentUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(installIntent);
                emitUpdateProgress("apk", "installing", 100, "Opening Android installer...");
            } catch (Exception e) {
                emitUpdateProgress("apk", "error", 0, e.getMessage() != null ? e.getMessage() : "Could not launch installer");
            }
        });
    }

    private class DigidoostNativeBridge {
        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openBatterySettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                    // Fall back to App Details settings below
                }
                try {
                    Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    details.setData(Uri.fromParts("package", getPackageName(), null));
                    startActivity(details);
                } catch (Exception ignored) {
                    // Ignore if no settings activity exists
                }
            });
        }

        @JavascriptInterface
        public String getAppVersionJson() {
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                JSONObject obj = new JSONObject();
                obj.put("versionCode", getCurrentVersionCode());
                obj.put("versionName", getCurrentVersionName());
                obj.put("activeWebVersion", prefs.getString(KEY_ACTIVE_WEB_VERSION, ""));
                obj.put("hasOtaBridge", true);
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void applyWebOtaUpdate(String zipUrl, String targetWebVersion, String expectedSha256) {
            if (updateInProgress) return;
            updateInProgress = true;
            new Thread(() -> {
                File zipFile = new File(new File(getCacheDir(), UPDATE_CACHE_DIR), "web-bundle.zip");
                File nextDir = new File(getFilesDir(), OTA_NEXT_DIR_NAME);
                File liveDir = new File(getFilesDir(), OTA_DIR_NAME);
                File oldDir = new File(getFilesDir(), OTA_OLD_DIR_NAME);
                try {
                    emitUpdateProgress("ota", "downloading", 5, "Downloading update...");
                    downloadToFile(zipUrl, zipFile, "ota");

                    emitUpdateProgress("ota", "verifying", 92, "Verifying update...");
                    if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                        String actual = sha256Hex(zipFile);
                        if (!actual.equalsIgnoreCase(expectedSha256.trim())) {
                            throw new IOException("Update integrity check failed. Please retry.");
                        }
                    }

                    emitUpdateProgress("ota", "extracting", 96, "Applying update...");
                    deleteRecursively(nextDir);
                    nextDir.mkdirs();
                    unzipSafely(zipFile, nextDir);

                    if (!new File(nextDir, "index.html").exists()) {
                        throw new IOException("Update bundle missing index.html");
                    }

                    deleteRecursively(oldDir);
                    if (liveDir.exists() && !liveDir.renameTo(oldDir)) {
                        deleteRecursively(liveDir);
                    }
                    if (!nextDir.renameTo(liveDir)) {
                        if (oldDir.exists()) oldDir.renameTo(liveDir);
                        throw new IOException("Could not swap update folder");
                    }
                    deleteRecursively(oldDir);
                    zipFile.delete();

                    SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                    prefs.edit()
                        .putString(KEY_ACTIVE_WEB_VERSION, targetWebVersion != null ? targetWebVersion : "")
                        .putLong(KEY_OTA_NATIVE_CODE, getCurrentVersionCode())
                        .apply();

                    emitUpdateProgress("ota", "ready", 100, "Update ready! Reloading...");
                    runOnUiThread(() -> {
                        if (getBridge() != null) {
                            getBridge().setServerBasePath(liveDir.getAbsolutePath());
                        }
                    });
                } catch (Exception e) {
                    deleteRecursively(nextDir);
                    zipFile.delete();
                    emitUpdateProgress("ota", "error", 0, e.getMessage() != null ? e.getMessage() : "OTA update failed");
                } finally {
                    updateInProgress = false;
                }
            }).start();
        }

        @JavascriptInterface
        public void scheduleSpokenAlarmsJson(String jsonArray) {
            try {
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am == null) return;

                SharedPreferences prefs = getSharedPreferences("dd_spoken_alarms", MODE_PRIVATE);
                String prevRaw = prefs.getString("ids", "[]");
                JSONArray prevIds = new JSONArray(prevRaw);
                for (int i = 0; i < prevIds.length(); i++) {
                    int oldId = prevIds.optInt(i, -1);
                    if (oldId <= 0) continue;
                    Intent cancelIntent = new Intent(MainActivity.this, SpokenAlarmReceiver.class);
                    PendingIntent oldPi = PendingIntent.getBroadcast(
                        MainActivity.this,
                        oldId,
                        cancelIntent,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                    );
                    if (oldPi != null) {
                        am.cancel(oldPi);
                        oldPi.cancel();
                    }
                }

                JSONArray incoming = new JSONArray(jsonArray != null ? jsonArray : "[]");
                JSONArray nextIds = new JSONArray();
                long nowMs = System.currentTimeMillis();

                for (int i = 0; i < incoming.length(); i++) {
                    JSONObject item = incoming.optJSONObject(i);
                    if (item == null) continue;
                    int reqId = item.optInt("id", -1);
                    long atMs = item.optLong("atMs", 0L);
                    String text = item.optString("text", "").trim();
                    if (reqId <= 0 || atMs <= nowMs + 4000L || text.isEmpty()) continue;

                    Intent alarmIntent = new Intent(MainActivity.this, SpokenAlarmReceiver.class);
                    alarmIntent.putExtra(SpokenAlarmReceiver.EXTRA_TEXT, text);
                    PendingIntent pi = PendingIntent.getBroadcast(
                        MainActivity.this,
                        reqId,
                        alarmIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
                    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
                    } else {
                        am.set(AlarmManager.RTC_WAKEUP, atMs, pi);
                    }
                    nextIds.put(reqId);
                }

                prefs.edit().putString("ids", nextIds.toString()).apply();
            } catch (Exception ignored) {
                // Keep app completely unaffected if OS restricts exact alarms
            }
        }

        @JavascriptInterface
        public void downloadAndInstallApk(String apkUrl, String versionName) {
            if (updateInProgress) return;
            updateInProgress = true;
            new Thread(() -> {
                File apkFile = new File(new File(getCacheDir(), UPDATE_CACHE_DIR), UPDATE_APK_FILE);
                try {
                    emitUpdateProgress("apk", "downloading", 5, "Downloading Digidoost v" + versionName + "...");
                    downloadToFile(apkUrl, apkFile, "apk");

                    if (apkFile.length() < 100_000) {
                        throw new IOException("Downloaded APK is incomplete.");
                    }
                    try (FileInputStream fis = new FileInputStream(apkFile)) {
                        int b0 = fis.read();
                        int b1 = fis.read();
                        if (b0 != 'P' || b1 != 'K') {
                            throw new IOException("Downloaded file is not a valid Android APK.");
                        }
                    }

                    launchApkInstaller(apkFile);
                } catch (Exception e) {
                    apkFile.delete();
                    emitUpdateProgress("apk", "error", 0, e.getMessage() != null ? e.getMessage() : "APK download failed");
                } finally {
                    updateInProgress = false;
                }
            }).start();
        }
    }
}
