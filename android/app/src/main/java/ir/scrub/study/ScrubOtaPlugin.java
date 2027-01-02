package ir.scrub.study;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "ScrubOta")
public class ScrubOtaPlugin extends Plugin {

    private static final long MAX_SINGLE_FILE_BYTES = 25L * 1024L * 1024L;
    private static final long MAX_TOTAL_DELTA_BYTES = 80L * 1024L * 1024L;
    private static final long MAX_PATCH_BYTES = 45L * 1024L * 1024L;
    private static final long MAX_FULL_APK_BYTES = 160L * 1024L * 1024L;
    private static final int MAX_APK_REDIRECTS = 4;
    private static final int CONNECT_TIMEOUT_MS = 12000;
    private static final int READ_TIMEOUT_MS = 30000;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean applyBusy = new AtomicBoolean(false);

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getInfo(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        SharedPreferences p = ScrubOtaStore.prefs(ctx);
        JSONObject base = ScrubOtaStore.readBaseManifest(ctx);
        JSObject ret = new JSObject();
        ret.put("versionName", ScrubOtaStore.getApkVersionName(ctx));
        ret.put("versionCode", ScrubOtaStore.getApkVersionCode(ctx));
        ret.put("baseApkVersion", base.optString("apkVersion", ScrubOtaStore.getApkVersionName(ctx)));
        ret.put("baseOtaHash", base.optString("otaHash", ""));
        ret.put("baseCodeHash", base.optString("otaCodeHash", ""));
        ret.put("appliedOtaHash", p.getString(ScrubOtaStore.KEY_APPLIED_OTA_HASH, ""));
        ret.put("appliedCodeHash", p.getString(ScrubOtaStore.KEY_APPLIED_CODE_HASH, ""));
        ret.put("appliedWebVersion", p.getString(ScrubOtaStore.KEY_APPLIED_WEB_VERSION, ""));
        ret.put("badCodeHash", p.getString(ScrubOtaStore.KEY_BAD_CODE_HASH, ""));
        ret.put("hasCodeOverlay", ScrubOtaStore.shouldUseCodeOverlay(ctx));
        ret.put("hasContentOverlay", ScrubOtaStore.hasContentOverlay(ctx));
        ret.put("pendingVerify", p.getBoolean(ScrubOtaStore.KEY_PENDING_VERIFY, false));
        ret.put("rolledBack", p.getBoolean(ScrubOtaStore.KEY_ROLLED_BACK, false));
        ret.put("documentStartSupported", ScrubOtaStore.isDocumentStartSupported());
        call.resolve(ret);
    }

    @PluginMethod
    public void notifyAppReady(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        synchronized (ScrubOtaStore.OVERLAY_LOCK) {
            SharedPreferences p = ScrubOtaStore.prefs(ctx);
            boolean wasPending = p.getBoolean(ScrubOtaStore.KEY_PENDING_VERIFY, false);
            p.edit()
                .putBoolean(ScrubOtaStore.KEY_PENDING_VERIFY, false)
                .putInt(ScrubOtaStore.KEY_BOOT_ATTEMPTS, 0)
                .putBoolean(ScrubOtaStore.KEY_ROLLED_BACK, false)
                .apply();
            if (wasPending) {
                ScrubOtaStore.deleteRecursive(ScrubOtaStore.codePrevDir(ctx));
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLocalHashes(PluginCall call) {
        executor.execute(() -> {
            try {
                Context ctx = getContext().getApplicationContext();
                JSONObject base = ScrubOtaStore.readBaseManifest(ctx);
                JSONObject codeHashes;
                JSONObject contentHashes;
                synchronized (ScrubOtaStore.OVERLAY_LOCK) {
                    codeHashes = ScrubOtaStore.readJsonFile(ScrubOtaStore.codeHashesFile(ctx));
                    contentHashes = ScrubOtaStore.readJsonFile(ScrubOtaStore.contentHashesFile(ctx));
                }
                JSObject ret = new JSObject();
                ret.put("baseOtaHash", base.optString("otaHash", ""));
                ret.put("baseCodeHash", base.optString("otaCodeHash", ""));
                ret.put("baseApkVersion", base.optString("apkVersion", "1.0.0"));
                ret.put("baseFiles", JSObject.fromJSONObject(base.optJSONObject("files") != null ? base.optJSONObject("files") : new JSONObject()));
                ret.put("codeHashes", JSObject.fromJSONObject(codeHashes));
                ret.put("contentHashes", JSObject.fromJSONObject(contentHashes));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("failed_reading_hashes", e);
            }
        });
    }

    @PluginMethod
    public void applyDelta(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        String baseUrl = call.getString("baseUrl", "");
        String targetOtaHash = call.getString("otaHash", "");
        String targetCodeHash = call.getString("otaCodeHash", "");
        String targetWebVersion = call.getString("webVersion", "");
        JSONArray filesArr = call.getArray("files");

        if (!ScrubOtaStore.isTrustedHttpsBaseUrl(ctx, baseUrl)) {
            call.reject("untrusted_base_url");
            return;
        }
        if (filesArr == null || filesArr.length() == 0) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("downloaded", 0);
            ret.put("codeUpdated", false);
            call.resolve(ret);
            return;
        }
        if (!applyBusy.compareAndSet(false, true)) {
            call.reject("ota_busy");
            return;
        }

        final String normalizedBase = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
        executor.execute(() -> {
            try {
                List<DeltaItem> contentItems = new ArrayList<>();
                List<DeltaItem> codeItems = new ArrayList<>();
                long totalBytes = 0L;

                for (int i = 0; i < filesArr.length(); i++) {
                    JSONObject obj = filesArr.optJSONObject(i);
                    if (obj == null) continue;
                    String rel = ScrubOtaStore.sanitizeRelPath(obj.optString("path", ""));
                    String sha = obj.optString("sha256", "").toLowerCase();
                    long size = obj.optLong("size", 0L);
                    String kind = obj.optString("kind", "d");
                    if (rel == null || sha.length() != 64 || !sha.matches("[0-9a-f]{64}")) {
                        throw new IOException("Invalid delta entry");
                    }
                    if (size < 0 || size > MAX_SINGLE_FILE_BYTES) {
                        throw new IOException("File exceeds size limit: " + rel);
                    }
                    totalBytes += size;
                    if (totalBytes > MAX_TOTAL_DELTA_BYTES) {
                        throw new IOException("Delta exceeds total size limit");
                    }
                    DeltaItem item = new DeltaItem(rel, sha, size, kind);
                    if ("c".equals(kind)) codeItems.add(item);
                    else contentItems.add(item);
                }

                // Never apply code overlay on ancient WebViews without DOCUMENT_START_SCRIPT
                boolean applyCode = !codeItems.isEmpty() && ScrubOtaStore.isDocumentStartSupported();
                int totalCount = contentItems.size() + (applyCode ? codeItems.size() : 0);
                int doneCount = 0;
                long bytesDone = 0L;

                // 1) Download & commit content files first (atomic per-file, resumable)
                File contentRoot = ScrubOtaStore.contentDir(ctx);
                JSONObject contentHashes;
                synchronized (ScrubOtaStore.OVERLAY_LOCK) {
                    contentHashes = ScrubOtaStore.readJsonFile(ScrubOtaStore.contentHashesFile(ctx));
                }
                for (DeltaItem item : contentItems) {
                    File dst = ScrubOtaStore.resolveSafeChild(contentRoot, item.path);
                    if (dst == null) throw new IOException("Invalid content path");
                    downloadAndVerify(normalizedBase, item, dst);
                    bytesDone += item.size;
                    doneCount += 1;
                    synchronized (ScrubOtaStore.OVERLAY_LOCK) {
                        contentHashes.put(item.path, item.sha256);
                        ScrubOtaStore.writeJsonFileAtomic(ScrubOtaStore.contentHashesFile(ctx), contentHashes);
                        ScrubOtaStore.addContentPathFast(item.path);
                    }
                    emitProgress(doneCount, totalCount, bytesDone, totalBytes, item.path);
                }

                // 2) Stage & atomically swap code overlay only after ALL content & code files verify SHA-256
                boolean codeUpdated = false;
                if (applyCode) {
                    File staging = ScrubOtaStore.codeStagingDir(ctx);
                    ScrubOtaStore.deleteRecursive(staging);
                    staging.mkdirs();

                    Set<String> replacedPaths = new HashSet<>();
                    for (DeltaItem item : codeItems) replacedPaths.add(item.path);

                    Set<String> keepSet = null;
                    JSONArray keepArr = call.getArray("keepCodePaths");
                    if (keepArr != null) {
                        keepSet = new HashSet<>();
                        for (int i = 0; i < keepArr.length(); i++) {
                            String kp = ScrubOtaStore.sanitizeRelPath(keepArr.optString(i, ""));
                            if (kp != null) keepSet.add(kp);
                        }
                    }

                    JSONObject nextCodeHashes = new JSONObject();
                    JSONObject prevCodeHashes;
                    synchronized (ScrubOtaStore.OVERLAY_LOCK) {
                        prevCodeHashes = ScrubOtaStore.readJsonFile(ScrubOtaStore.codeHashesFile(ctx));
                        File activeCode = ScrubOtaStore.codeDir(ctx);
                        if (activeCode.isDirectory()) {
                            if (keepSet != null) {
                                for (String kp : keepSet) {
                                    if (replacedPaths.contains(kp)) continue;
                                    File existing = ScrubOtaStore.resolveSafeChild(activeCode, kp);
                                    File stagedKeep = ScrubOtaStore.resolveSafeChild(staging, kp);
                                    if (existing != null && existing.isFile() && stagedKeep != null) {
                                        ScrubOtaStore.copyFile(existing, stagedKeep);
                                        if (prevCodeHashes.has(kp)) {
                                            nextCodeHashes.put(kp, prevCodeHashes.get(kp));
                                        }
                                    }
                                }
                            } else {
                                ScrubOtaStore.copyDirectoryExcluding(activeCode, staging, replacedPaths, "");
                                ScrubOtaStore.copyJsonEntries(prevCodeHashes, nextCodeHashes);
                            }
                        }
                    }

                    for (DeltaItem item : codeItems) {
                        File dst = ScrubOtaStore.resolveSafeChild(staging, item.path);
                        if (dst == null) throw new IOException("Invalid code path");
                        downloadAndVerify(normalizedBase, item, dst);
                        nextCodeHashes.put(item.path, item.sha256);
                        bytesDone += item.size;
                        doneCount += 1;
                        emitProgress(doneCount, totalCount, bytesDone, totalBytes, item.path);
                    }

                    // Ensure code/index.html always exists (either newly downloaded or kept from prior overlay)
                    File stagedIndex = new File(staging, "index.html");
                    if (!stagedIndex.isFile()) {
                        // Copy base APK index.html if code overlay changed only a lazy chunk without index.html
                        try (InputStream in = ctx.getAssets().open("public/index.html")) {
                            stagedIndex.getParentFile().mkdirs();
                            try (BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(stagedIndex))) {
                                byte[] buf = new byte[16384];
                                int n;
                                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                            }
                        }
                    }

                    synchronized (ScrubOtaStore.OVERLAY_LOCK) {
                        File activeCode = ScrubOtaStore.codeDir(ctx);
                        File prevCode = ScrubOtaStore.codePrevDir(ctx);
                        ScrubOtaStore.deleteRecursive(prevCode);
                        if (activeCode.exists()) {
                            activeCode.renameTo(prevCode);
                        }
                        if (!staging.renameTo(activeCode)) {
                            if (prevCode.exists()) prevCode.renameTo(activeCode);
                            throw new IOException("Failed to swap code overlay");
                        }
                        ScrubOtaStore.writeJsonFileAtomic(ScrubOtaStore.codeHashesFile(ctx), nextCodeHashes);
                        SharedPreferences p = ScrubOtaStore.prefs(ctx);
                        p.edit()
                            .putBoolean(ScrubOtaStore.KEY_CODE_ENABLED, true)
                            .putBoolean(ScrubOtaStore.KEY_PENDING_VERIFY, true)
                            .putInt(ScrubOtaStore.KEY_BOOT_ATTEMPTS, 0)
                            .putBoolean(ScrubOtaStore.KEY_CODE_READY_RELOAD, true)
                            .putString(ScrubOtaStore.KEY_APPLIED_CODE_HASH, targetCodeHash)
                            .putString(ScrubOtaStore.KEY_BAD_CODE_HASH, "")
                            .apply();
                        ScrubOtaStore.refreshOverlayIndexLocked(ctx);
                    }
                    codeUpdated = true;
                }

                // Mark combined hash only when all requested code & content files succeeded
                if (!codeItems.isEmpty() && !applyCode) {
                    // Older WebView skipped code overlay; keep applied_ota_hash unset so code stays skipped safely
                } else {
                    SharedPreferences p = ScrubOtaStore.prefs(ctx);
                    p.edit()
                        .putString(ScrubOtaStore.KEY_APPLIED_OTA_HASH, targetOtaHash)
                        .putString(ScrubOtaStore.KEY_APPLIED_WEB_VERSION, targetWebVersion)
                        .apply();
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("downloaded", doneCount);
                ret.put("codeUpdated", codeUpdated);
                ret.put("bytesDownloaded", bytesDone);
                call.resolve(ret);
            } catch (Exception e) {
                ScrubOtaStore.deleteRecursive(ScrubOtaStore.codeStagingDir(ctx));
                call.reject("ota_apply_failed", e);
            } finally {
                applyBusy.set(false);
            }
        });
    }

    @PluginMethod
    public void reloadApp(PluginCall call) {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().reload();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearOverlay(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        synchronized (ScrubOtaStore.OVERLAY_LOCK) {
            ScrubOtaStore.deleteRecursive(ScrubOtaStore.rootDir(ctx));
            ScrubOtaStore.prefs(ctx)
                .edit()
                .clear()
                .putLong(ScrubOtaStore.KEY_BASE_VERSION_CODE, ScrubOtaStore.getApkVersionCode(ctx))
                .apply();
            ScrubOtaStore.resetOverlayIndexLocked();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getApkInstallInfo(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        boolean canInstall = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            canInstall = ctx.getPackageManager().canRequestPackageInstalls();
        }
        File sourceApk = new File(ctx.getApplicationInfo().sourceDir);
        File preparedApk = new File(new File(ctx.getCacheDir(), "apk_updates"), "Scrub-update.apk");
        JSObject ret = new JSObject();
        ret.put("versionName", ScrubOtaStore.getApkVersionName(ctx));
        ret.put("versionCode", ScrubOtaStore.getApkVersionCode(ctx));
        ret.put("canInstallUnknownApps", canInstall);
        ret.put("baseApkSize", sourceApk.isFile() ? sourceApk.length() : 0L);
        ret.put("supportsSilentStage", true);
        ret.put("preparedApkReady", preparedApk.isFile() && preparedApk.length() > 1024L * 1024L);
        call.resolve(ret);
    }

    @PluginMethod
    public void launchPreparedApk(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        String expectedApkSha = call.getString("apkSha256", "");
        File preparedApk = new File(new File(ctx.getCacheDir(), "apk_updates"), "Scrub-update.apk");
        if (!preparedApk.isFile() || preparedApk.length() < 1024L * 1024L) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("missing", true);
            call.resolve(ret);
            return;
        }
        executor.execute(() -> {
            try {
                if (expectedApkSha != null && expectedApkSha.matches("^[0-9a-fA-F]{64}$")) {
                    String actual = sha256FileHex(preparedApk);
                    if (!actual.equalsIgnoreCase(expectedApkSha)) {
                        preparedApk.delete();
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("missing", true);
                        call.resolve(ret);
                        return;
                    }
                }
                launchApkInstaller(ctx, preparedApk);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("launch_prepared_apk_failed", e);
            }
        });
    }

    @PluginMethod
    public void fetchApkUpdateManifest(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || !ScrubOtaStore.isTrustedApkDownloadUrl(ctx, rawUrl)) {
            call.reject("untrusted_manifest_url");
            return;
        }
        executor.execute(() -> {
            try {
                String currentUrl = rawUrl;
                HttpURLConnection conn = null;
                boolean ok = false;
                for (int hops = 0; hops <= MAX_APK_REDIRECTS; hops++) {
                    if (!ScrubOtaStore.isTrustedApkDownloadUrl(ctx, currentUrl)) {
                        throw new IOException("Untrusted redirect host");
                    }
                    conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                    conn.setReadTimeout(15000);
                    conn.setRequestMethod("GET");
                    conn.setRequestProperty("Cache-Control", "no-store");
                    conn.setRequestProperty("Accept", "application/json, application/octet-stream");
                    int code = conn.getResponseCode();
                    if (
                        code == HttpURLConnection.HTTP_MOVED_PERM ||
                        code == HttpURLConnection.HTTP_MOVED_TEMP ||
                        code == HttpURLConnection.HTTP_SEE_OTHER ||
                        code == 307 ||
                        code == 308
                    ) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) throw new IOException("Redirect without Location");
                        currentUrl = new URL(new URL(currentUrl), loc).toString();
                        continue;
                    }
                    if (code != HttpURLConnection.HTTP_OK) {
                        conn.disconnect();
                        throw new IOException("HTTP " + code);
                    }
                    ok = true;
                    break;
                }
                if (!ok || conn == null) throw new IOException("Too many redirects");
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (InputStream in = new BufferedInputStream(conn.getInputStream())) {
                    byte[] buf = new byte[8192];
                    int n;
                    int total = 0;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > 262144) throw new IOException("Manifest exceeds limit");
                        baos.write(buf, 0, n);
                    }
                } finally {
                    conn.disconnect();
                }
                String body = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                call.resolve(new JSObject(body));
            } catch (Exception e) {
                call.reject("fetch_manifest_failed", e);
            }
        });
    }

    @PluginMethod
    public void getMirrorHost(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        JSObject ret = new JSObject();
        ret.put("host", ScrubOtaStore.getCustomMirrorHost(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void setMirrorHost(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        String raw = call.getString("url", "");
        if (!ScrubOtaStore.setCustomMirrorHost(ctx, raw)) {
            call.reject("invalid_mirror_host");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("host", ScrubOtaStore.getCustomMirrorHost(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("cannot_open_install_settings", e);
        }
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        String mode = call.getString("mode", "full");
        String primaryUrl = call.getString("url", "");
        String expectedPatchSha = call.getString("patchSha256", "");
        String expectedApkSha = call.getString("apkSha256", "");
        String fallbackApkUrl = call.getString("fallbackUrl", "");
        JSONArray fallbackPatchArr = call.getArray("fallbackPatchUrls");
        JSONArray fallbackApkArr = call.getArray("fallbackApkUrls");
        boolean autoInstall = call.getBoolean("autoInstall", true);
        if (primaryUrl == null || !ScrubOtaStore.isTrustedApkDownloadUrl(ctx, primaryUrl)) {
            call.reject("untrusted_apk_url");
            return;
        }
        if (expectedApkSha == null || !expectedApkSha.matches("^[0-9a-fA-F]{64}$")) {
            call.reject("missing_apk_sha256");
            return;
        }
        if (!applyBusy.compareAndSet(false, true)) {
            call.reject("ota_busy");
            return;
        }

        final List<String> patchCandidates = new ArrayList<>();
        patchCandidates.add(primaryUrl);
        if (fallbackPatchArr != null) {
            for (int i = 0; i < fallbackPatchArr.length(); i++) {
                String u = fallbackPatchArr.optString(i, "");
                if (u != null && !u.isEmpty() && !patchCandidates.contains(u) && ScrubOtaStore.isTrustedApkDownloadUrl(ctx, u)) {
                    patchCandidates.add(u);
                }
            }
        }
        final List<String> apkCandidates = new ArrayList<>();
        if (!"patch".equals(mode)) {
            apkCandidates.add(primaryUrl);
        }
        if (fallbackApkUrl != null && !fallbackApkUrl.isEmpty() && ScrubOtaStore.isTrustedApkDownloadUrl(ctx, fallbackApkUrl)) {
            if (!apkCandidates.contains(fallbackApkUrl)) apkCandidates.add(fallbackApkUrl);
        }
        if (fallbackApkArr != null) {
            for (int i = 0; i < fallbackApkArr.length(); i++) {
                String u = fallbackApkArr.optString(i, "");
                if (u != null && !u.isEmpty() && !apkCandidates.contains(u) && ScrubOtaStore.isTrustedApkDownloadUrl(ctx, u)) {
                    apkCandidates.add(u);
                }
            }
        }

        executor.execute(() -> {
            File updateDir = new File(ctx.getCacheDir(), "apk_updates");
            File outApk = new File(updateDir, "Scrub-update.apk");
            File patchFile = new File(updateDir, "Scrub-update.spatch");
            try {
                if (!updateDir.exists()) updateDir.mkdirs();
                boolean ready = false;
                boolean usedPatch = false;

                // Reuse already-staged verified APK if its SHA-256 matches target
                if (outApk.isFile() && outApk.length() > 1024L * 1024L) {
                    try {
                        if (sha256FileHex(outApk).equalsIgnoreCase(expectedApkSha)) {
                            ready = true;
                            usedPatch = "patch".equals(mode);
                        } else {
                            outApk.delete();
                        }
                    } catch (Exception ignored) {
                        outApk.delete();
                    }
                }

                if (!ready && "patch".equals(mode)) {
                    Exception lastPatchErr = null;
                    for (String patchUrl : patchCandidates) {
                        try {
                            emitApkProgress("downloading", 0L, 0L, 0, true);
                            downloadTrustedRedirectable(ctx, patchUrl, patchFile, MAX_PATCH_BYTES, expectedPatchSha, (done, total) -> {
                                int pct = total > 0 ? (int) Math.min(100L, (done * 100L) / total) : 0;
                                emitApkProgress("downloading", done, total, pct, true);
                            });
                            emitApkProgress("patching", 0L, 0L, 0, true);
                            File sourceApk = new File(ctx.getApplicationInfo().sourceDir);
                            ScrubApkPatcher.applyPatch(sourceApk, patchFile, outApk, expectedApkSha, (done, total) -> {
                                int pct = total > 0 ? (int) Math.min(100L, (done * 100L) / total) : 0;
                                emitApkProgress("patching", done, total, pct, true);
                            });
                            patchFile.delete();
                            ready = true;
                            usedPatch = true;
                            break;
                        } catch (Exception patchErr) {
                            lastPatchErr = patchErr;
                            patchFile.delete();
                            outApk.delete();
                        }
                    }
                    if (!ready) {
                        // Never silently fall back to full 80+ MB APK when staging in background
                        if (!autoInstall || apkCandidates.isEmpty()) {
                            throw lastPatchErr != null ? lastPatchErr : new IOException("All patch mirrors failed");
                        }
                    }
                }

                if (!ready) {
                    if (!autoInstall) {
                        throw new IOException("Silent stage only supports patch mode");
                    }
                    if (apkCandidates.isEmpty()) {
                        throw new IOException("No trusted APK download URLs");
                    }
                    Exception lastApkErr = null;
                    for (String apkUrl : apkCandidates) {
                        try {
                            emitApkProgress("downloading", 0L, 0L, 0, false);
                            downloadTrustedRedirectable(ctx, apkUrl, outApk, MAX_FULL_APK_BYTES, expectedApkSha, (done, total) -> {
                                int pct = total > 0 ? (int) Math.min(100L, (done * 100L) / total) : 0;
                                emitApkProgress("downloading", done, total, pct, false);
                            });
                            ready = true;
                            break;
                        } catch (Exception apkErr) {
                            lastApkErr = apkErr;
                            outApk.delete();
                        }
                    }
                    if (!ready) {
                        throw lastApkErr != null ? lastApkErr : new IOException("All APK mirrors failed");
                    }
                }

                emitApkProgress("installing", outApk.length(), outApk.length(), 100, usedPatch);
                if (autoInstall) {
                    launchApkInstaller(ctx, outApk);
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("usedPatch", usedPatch);
                ret.put("staged", !autoInstall);
                call.resolve(ret);
            } catch (Exception e) {
                patchFile.delete();
                call.reject("apk_install_failed", e);
            } finally {
                applyBusy.set(false);
            }
        });
    }

    private static void launchApkInstaller(Context ctx, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(installIntent);
    }

    private static String sha256FileHex(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new java.io.FileInputStream(file), 32768)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        return ScrubOtaStore.toHex(md.digest());
    }

    private interface ByteProgress {
        void onBytes(long done, long total);
    }

    private void emitApkProgress(String stage, long done, long total, int pct, boolean isPatch) {
        JSObject ev = new JSObject();
        ev.put("stage", stage);
        ev.put("done", done);
        ev.put("total", total);
        ev.put("pct", pct);
        ev.put("isPatch", isPatch);
        notifyListeners("apkProgress", ev);
    }

    private static void downloadTrustedRedirectable(
        Context ctx,
        String startUrl,
        File dst,
        long maxBytes,
        String expectedSha256Hex,
        ByteProgress progress
    ) throws Exception {
        String currentUrl = startUrl;
        HttpURLConnection conn = null;
        for (int hops = 0; hops <= MAX_APK_REDIRECTS; hops++) {
            if (!ScrubOtaStore.isTrustedApkDownloadUrl(ctx, currentUrl)) {
                throw new IOException("Untrusted redirect host");
            }
            conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/octet-stream");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM || code == HttpURLConnection.HTTP_MOVED_TEMP || code == HttpURLConnection.HTTP_SEE_OTHER || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new IOException("Redirect without Location");
                currentUrl = new URL(new URL(currentUrl), loc).toString();
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                throw new IOException("HTTP " + code);
            }
            break;
        }
        if (conn == null) throw new IOException("No connection");

        long contentLen = conn.getContentLengthLong();
        if (contentLen > maxBytes) {
            conn.disconnect();
            throw new IOException("Download exceeds limit");
        }
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, dst.getName() + ".part");
        if (tmp.exists()) tmp.delete();

        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long written = 0L;
        long lastEmit = 0L;
        try (
            InputStream in = new BufferedInputStream(conn.getInputStream(), 32768);
            BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(tmp), 32768)
        ) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                written += n;
                if (written > maxBytes) throw new IOException("Stream exceeds limit");
                md.update(buf, 0, n);
                out.write(buf, 0, n);
                if (progress != null && (written - lastEmit >= 131072L || (contentLen > 0 && written == contentLen))) {
                    lastEmit = written;
                    progress.onBytes(written, contentLen);
                }
            }
            out.flush();
        } catch (Exception e) {
            tmp.delete();
            throw e;
        } finally {
            conn.disconnect();
        }

        if (expectedSha256Hex != null && !expectedSha256Hex.isEmpty()) {
            String actualSha = ScrubOtaStore.toHex(md.digest());
            if (!actualSha.equalsIgnoreCase(expectedSha256Hex)) {
                tmp.delete();
                throw new IOException("SHA-256 mismatch");
            }
        }
        if (dst.exists()) dst.delete();
        if (!tmp.renameTo(dst)) {
            tmp.delete();
            throw new IOException("Failed to finalize download");
        }
    }

    private void emitProgress(int done, int total, long bytesDone, long totalBytes, String path) {
        JSObject ev = new JSObject();
        ev.put("done", done);
        ev.put("total", total);
        ev.put("bytesDone", bytesDone);
        ev.put("totalBytes", totalBytes);
        ev.put("path", path);
        notifyListeners("otaProgress", ev);
    }

    private static String encodePathSegments(String rel) throws IOException {
        String[] parts = rel.split("/");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) sb.append('/');
            sb.append(URLEncoder.encode(parts[i], "UTF-8").replace("+", "%20"));
        }
        return sb.toString();
    }

    private static void downloadAndVerify(String normalizedBase, DeltaItem item, File dst) throws Exception {
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, dst.getName() + ".tmp");
        String urlStr = normalizedBase + encodePathSegments(item.path);
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("Cache-Control", "no-store");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new IOException("HTTP " + code + " for " + item.path);
            }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long written = 0L;
            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(tmp))
            ) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    written += n;
                    if (written > MAX_SINGLE_FILE_BYTES) {
                        throw new IOException("Downloaded file exceeded limit: " + item.path);
                    }
                    md.update(buf, 0, n);
                    out.write(buf, 0, n);
                }
            }
            String actualSha = ScrubOtaStore.toHex(md.digest());
            if (!actualSha.equals(item.sha256)) {
                throw new IOException("SHA-256 mismatch for " + item.path);
            }
            if (dst.exists()) dst.delete();
            if (!tmp.renameTo(dst)) {
                throw new IOException("Atomic rename failed for " + item.path);
            }
        } catch (Exception e) {
            if (tmp.exists()) tmp.delete();
            throw e;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static final class DeltaItem {
        final String path;
        final String sha256;
        final long size;
        final String kind;

        DeltaItem(String path, String sha256, long size, String kind) {
            this.path = path;
            this.sha256 = sha256;
            this.size = size;
            this.kind = kind;
        }
    }
}
