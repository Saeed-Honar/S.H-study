package ir.scrub.study;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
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
