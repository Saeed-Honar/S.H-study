package ir.scrub.study;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import androidx.webkit.WebViewFeature;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

final class ScrubOtaStore {

    static final Object OVERLAY_LOCK = new Object();
    static final String PREFS_NAME = "scrub_ota";
    static final String KEY_BASE_VERSION_CODE = "base_version_code";
    static final String KEY_CODE_ENABLED = "code_enabled";
    static final String KEY_PENDING_VERIFY = "pending_verify";
    static final String KEY_BOOT_ATTEMPTS = "boot_attempts";
    static final String KEY_ROLLED_BACK = "rolled_back";
    static final String KEY_BAD_CODE_HASH = "bad_code_hash";
    static final String KEY_APPLIED_OTA_HASH = "applied_ota_hash";
    static final String KEY_APPLIED_CODE_HASH = "applied_code_hash";
    static final String KEY_APPLIED_WEB_VERSION = "applied_web_version";
    static final String KEY_CODE_READY_RELOAD = "code_ready_reload";
    static final String KEY_CUSTOM_MIRROR_HOST = "custom_mirror_host";

    private static final String ROOT_DIR = "scrub_ota";
    private static final String CODE_DIR = "code";
    private static final String CODE_STAGING_DIR = "code_staging";
    private static final String CODE_PREV_DIR = "code_prev";
    private static final String CONTENT_DIR = "content";
    private static final String CODE_HASHES_FILE = "code_hashes.json";
    private static final String CONTENT_HASHES_FILE = "content_hashes.json";

    private static final Set<String> TRUSTED_HOSTS = new HashSet<>(
        Arrays.asList("saeed-honar.github.io", "scrub-study.saeedantigravity1.workers.dev")
    );
    private static final Set<String> TRUSTED_APK_HOSTS = new HashSet<>(
        Arrays.asList(
            "saeed-honar.github.io",
            "scrub-study.saeedantigravity1.workers.dev",
            "github.com",
            "api.github.com",
            "release-assets.githubusercontent.com",
            "objects.githubusercontent.com"
        )
    );

    // In-memory fast-path overlay index so WebView shouldInterceptRequest avoids locking,
    // SharedPreferences reads, and canonical-path syscalls on every asset request.
    private static volatile boolean sIndexInitialized = false;
    private static volatile boolean sCodeEnabled = false;
    private static volatile Set<String> sCodePaths = Collections.emptySet();
    private static volatile Set<String> sContentPaths = Collections.emptySet();
    private static volatile File sCodeDir = null;
    private static volatile File sContentDir = null;
    private static volatile String sCodeCanonical = null;
    private static volatile String sContentCanonical = null;
    private static volatile Boolean sDocStartSupported = null;

    private ScrubOtaStore() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static File rootDir(Context ctx) {
        return new File(ctx.getApplicationContext().getFilesDir(), ROOT_DIR);
    }

    static File codeDir(Context ctx) {
        return new File(rootDir(ctx), CODE_DIR);
    }

    static File codeStagingDir(Context ctx) {
        return new File(rootDir(ctx), CODE_STAGING_DIR);
    }

    static File codePrevDir(Context ctx) {
        return new File(rootDir(ctx), CODE_PREV_DIR);
    }

    static File contentDir(Context ctx) {
        return new File(rootDir(ctx), CONTENT_DIR);
    }

    static File codeHashesFile(Context ctx) {
        return new File(rootDir(ctx), CODE_HASHES_FILE);
    }

    static File contentHashesFile(Context ctx) {
        return new File(rootDir(ctx), CONTENT_HASHES_FILE);
    }

    static boolean isDocumentStartSupported() {
        Boolean cached = sDocStartSupported;
        if (cached != null) return cached;
        boolean ok;
        try {
            ok = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        } catch (Throwable t) {
            ok = false;
        }
        sDocStartSupported = ok;
        return ok;
    }

    static void ensureIndexInitialized(Context ctx) {
        if (sIndexInitialized) return;
        synchronized (OVERLAY_LOCK) {
            if (!sIndexInitialized) {
                refreshOverlayIndexLocked(ctx);
            }
        }
    }

    static void refreshOverlayIndexLocked(Context ctx) {
        File cDir = codeDir(ctx);
        File dDir = contentDir(ctx);
        sCodeDir = cDir;
        sContentDir = dDir;
        try {
            sCodeCanonical = cDir.getCanonicalPath() + File.separator;
        } catch (IOException e) {
            sCodeCanonical = null;
        }
        try {
            sContentCanonical = dDir.getCanonicalPath() + File.separator;
        } catch (IOException e) {
            sContentCanonical = null;
        }

        SharedPreferences p = prefs(ctx);
        boolean codeEnabled = isDocumentStartSupported()
            && p.getBoolean(KEY_CODE_ENABLED, false)
            && new File(cDir, "index.html").isFile();
        sCodeEnabled = codeEnabled;

        if (codeEnabled) {
            Set<String> cSet = ConcurrentHashMap.newKeySet();
            collectRelPaths(cDir, "", cSet);
            sCodePaths = cSet;
        } else {
            sCodePaths = Collections.emptySet();
        }

        if (dDir.isDirectory()) {
            Set<String> dSet = ConcurrentHashMap.newKeySet();
            collectRelPaths(dDir, "", dSet);
            sContentPaths = dSet;
        } else {
            sContentPaths = Collections.emptySet();
        }
        sIndexInitialized = true;
    }

    private static void collectRelPaths(File dir, String base, Set<String> out) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            String rel = base.isEmpty() ? child.getName() : base + "/" + child.getName();
            if (child.isDirectory()) {
                collectRelPaths(child, rel, out);
            } else if (child.isFile()) {
                out.add(rel);
            }
        }
    }

    static boolean hasAnyOverlayFast(Context ctx) {
        ensureIndexInitialized(ctx);
        return !sCodePaths.isEmpty() || !sContentPaths.isEmpty();
    }

    static boolean mayHaveOverlayForPath(Context ctx, String relPath) {
        ensureIndexInitialized(ctx);
        return (sCodeEnabled && sCodePaths.contains(relPath)) || sContentPaths.contains(relPath);
    }

    static void addContentPathFast(String relPath) {
        if (!sIndexInitialized || relPath == null) return;
        Set<String> cur = sContentPaths;
        if (cur == Collections.<String>emptySet()) {
            Set<String> next = ConcurrentHashMap.newKeySet();
            next.add(relPath);
            sContentPaths = next;
        } else {
            cur.add(relPath);
        }
    }

    static void resetOverlayIndexLocked() {
        sCodeEnabled = false;
        sCodePaths = Collections.emptySet();
        sContentPaths = Collections.emptySet();
        sIndexInitialized = true;
    }

    static long getApkVersionCode(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return pi.getLongVersionCode();
            }
            return pi.versionCode;
        } catch (Exception e) {
            return 0L;
        }
    }

    static String getApkVersionName(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName != null ? pi.versionName : "1.0.0";
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    static void prepareOnBoot(Context ctx) {
        synchronized (OVERLAY_LOCK) {
            SharedPreferences p = prefs(ctx);
            long currentVc = getApkVersionCode(ctx);
            long storedVc = p.getLong(KEY_BASE_VERSION_CODE, -1L);
            if (storedVc != currentVc) {
                deleteRecursive(rootDir(ctx));
                deleteRecursive(new File(ctx.getApplicationContext().getCacheDir(), "apk_updates"));
                p.edit()
                    .clear()
                    .putLong(KEY_BASE_VERSION_CODE, currentVc)
                    .apply();
                refreshOverlayIndexLocked(ctx);
                return;
            }

            if (p.getBoolean(KEY_CODE_READY_RELOAD, false)) {
                p.edit().putBoolean(KEY_CODE_READY_RELOAD, false).apply();
            }

            if (p.getBoolean(KEY_PENDING_VERIFY, false)) {
                int attempts = p.getInt(KEY_BOOT_ATTEMPTS, 0) + 1;
                if (attempts > 2) {
                    String failedCodeHash = p.getString(KEY_APPLIED_CODE_HASH, "");
                    rollbackCodeLocked(ctx, p, failedCodeHash);
                } else {
                    p.edit().putInt(KEY_BOOT_ATTEMPTS, attempts).apply();
                }
            }
            refreshOverlayIndexLocked(ctx);
        }
    }

    private static void rollbackCodeLocked(Context ctx, SharedPreferences p, String failedCodeHash) {
        File code = codeDir(ctx);
        File prev = codePrevDir(ctx);
        deleteRecursive(code);
        boolean restoredPrev = false;
        if (prev.exists() && new File(prev, "index.html").exists()) {
            restoredPrev = prev.renameTo(code);
        } else {
            deleteRecursive(prev);
        }
        SharedPreferences.Editor ed = p.edit()
            .putBoolean(KEY_CODE_ENABLED, restoredPrev && new File(code, "index.html").exists())
            .putBoolean(KEY_PENDING_VERIFY, false)
            .putInt(KEY_BOOT_ATTEMPTS, 0)
            .putBoolean(KEY_ROLLED_BACK, true)
            .putBoolean(KEY_CODE_READY_RELOAD, false)
            .putString(KEY_APPLIED_OTA_HASH, "")
            .putString(KEY_APPLIED_CODE_HASH, "");
        if (failedCodeHash != null && !failedCodeHash.isEmpty()) {
            ed.putString(KEY_BAD_CODE_HASH, failedCodeHash);
        }
        if (!restoredPrev) {
            deleteRecursive(codeHashesFile(ctx));
        }
        ed.apply();
        refreshOverlayIndexLocked(ctx);
    }

    static boolean shouldUseCodeOverlay(Context ctx) {
        if (!isDocumentStartSupported()) return false;
        SharedPreferences p = prefs(ctx);
        return p.getBoolean(KEY_CODE_ENABLED, false) && new File(codeDir(ctx), "index.html").isFile();
    }

    static boolean hasContentOverlay(Context ctx) {
        File f = contentHashesFile(ctx);
        return f.isFile() && f.length() > 2;
    }

    static boolean isTrustedHttpsBaseUrl(Context ctx, String rawBaseUrl) {
        return isTrustedHost(ctx, rawBaseUrl, TRUSTED_HOSTS);
    }

    static boolean isTrustedApkDownloadUrl(Context ctx, String rawUrl) {
        return isTrustedHost(ctx, rawUrl, TRUSTED_APK_HOSTS);
    }

    static String getCustomMirrorHost(Context ctx) {
        return prefs(ctx).getString(KEY_CUSTOM_MIRROR_HOST, "").trim().toLowerCase();
    }

    static boolean setCustomMirrorHost(Context ctx, String rawUrlOrHost) {
        SharedPreferences p = prefs(ctx);
        if (rawUrlOrHost == null || rawUrlOrHost.trim().isEmpty()) {
            p.edit().putString(KEY_CUSTOM_MIRROR_HOST, "").apply();
            return true;
        }
        String clean = rawUrlOrHost.trim();
        String host;
        try {
            URI uri = clean.contains("://") ? URI.create(clean) : URI.create("https://" + clean);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            if (uri.getUserInfo() != null && !uri.getUserInfo().isEmpty()) return false;
            int port = uri.getPort();
            if (port != -1 && port != 443) return false;
            host = uri.getHost();
        } catch (Exception e) {
            return false;
        }
        if (host == null || host.isEmpty()) return false;
        host = host.toLowerCase();
        if (
            !host.contains(".") ||
            host.contains("[") ||
            host.contains("]") ||
            host.equals("localhost") ||
            host.equals("127.0.0.1") ||
            host.equals("::1") ||
            host.endsWith(".local") ||
            host.endsWith(".internal") ||
            host.matches("^\\d+\\.\\d+\\.\\d+\\.\\d+$")
        ) {
            return false;
        }
        p.edit().putString(KEY_CUSTOM_MIRROR_HOST, host).apply();
        return true;
    }

    private static boolean isTrustedHost(Context ctx, String rawUrl, Set<String> allowSet) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URI uri = URI.create(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null || host.isEmpty()) return false;
            host = host.toLowerCase();
            if (allowSet.contains(host)) return true;
            String savedMirrorHost = getCustomMirrorHost(ctx);
            if (!savedMirrorHost.isEmpty() && savedMirrorHost.equals(host)) return true;
            int resId = ctx.getResources().getIdentifier("scrub_mirror_host", "string", ctx.getPackageName());
            if (resId != 0) {
                String customHost = ctx.getString(resId).trim().toLowerCase();
                if (!customHost.isEmpty() && customHost.equals(host)) return true;
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    static String sanitizeRelPath(String raw) {
        if (raw == null || raw.isEmpty()) return null;
        String s = raw;
        if (s.startsWith("/")) s = s.substring(1);
        if (s.isEmpty()) return null;
        if (s.indexOf('\\') >= 0 || s.indexOf('\0') >= 0 || s.indexOf(':') >= 0 || s.indexOf('?') >= 0 || s.indexOf('#') >= 0) {
            return null;
        }
        String[] parts = s.split("/", -1);
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            String seg = parts[i];
            if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) return null;
            for (int j = 0; j < seg.length(); j++) {
                if (seg.charAt(j) < 0x20) return null;
            }
            if (i > 0) clean.append('/');
            clean.append(seg);
        }
        return clean.toString();
    }

    static File resolveSafeChild(File baseDir, String relPath) {
        String clean = sanitizeRelPath(relPath);
        if (clean == null) return null;
        try {
            String baseCanonical = baseDir.getCanonicalPath();
            File target = new File(baseDir, clean);
            String targetCanonical = target.getCanonicalPath();
            if (!targetCanonical.startsWith(baseCanonical + File.separator)) return null;
            return target;
        } catch (IOException e) {
            return null;
        }
    }

    static File getEffectiveOverlayFile(Context ctx, String rawRelPath, boolean allowCodeOverlay) {
        String rel = sanitizeRelPath(rawRelPath);
        if (rel == null) return null;
        ensureIndexInitialized(ctx);
        boolean checkCode = allowCodeOverlay && sCodeEnabled && sCodePaths.contains(rel);
        boolean checkContent = sContentPaths.contains(rel);
        if (!checkCode && !checkContent) return null;
        synchronized (OVERLAY_LOCK) {
            if (checkCode && sCodeDir != null && sCodeCanonical != null) {
                File cf = resolveSafeChildWithCanonical(sCodeDir, sCodeCanonical, rel);
                if (cf != null && cf.isFile()) return cf;
            }
            if (checkContent && sContentDir != null && sContentCanonical != null) {
                File df = resolveSafeChildWithCanonical(sContentDir, sContentCanonical, rel);
                if (df != null && df.isFile()) return df;
            }
            return null;
        }
    }

    private static File resolveSafeChildWithCanonical(File baseDir, String baseCanonicalPrefix, String cleanRel) {
        try {
            File target = new File(baseDir, cleanRel);
            String targetCanonical = target.getCanonicalPath();
            if (!targetCanonical.startsWith(baseCanonicalPrefix)) return null;
            return target;
        } catch (IOException e) {
            return null;
        }
    }

    static JSONObject readJsonFile(File file) {
        if (file == null || !file.isFile()) return new JSONObject();
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            String text = readAllUtf8(in);
            return new JSONObject(text);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static void writeJsonFileAtomic(File target, JSONObject obj) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, target.getName() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(obj.toString().getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.getFD().sync();
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            throw new IOException("Failed to rename " + tmp.getName());
        }
    }

    static JSONObject readBaseManifest(Context ctx) {
        try (InputStream in = ctx.getAssets().open("public/ota-base.json")) {
            return new JSONObject(readAllUtf8(in));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static String readAllUtf8(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        return bos.toString("UTF-8");
    }

    static String sha256Hex(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        return toHex(md.digest());
    }

    static String toHex(byte[] bytes) {
        char[] hex = "0123456789abcdef".toCharArray();
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = hex[v >>> 4];
            out[i * 2 + 1] = hex[v & 0x0F];
        }
        return new String(out);
    }

    static void copyFile(File src, File dst) throws IOException {
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        try (
            InputStream in = new BufferedInputStream(new FileInputStream(src));
            BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(dst))
        ) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
        }
    }

    static void copyDirectoryExcluding(File srcDir, File dstDir, Set<String> skipRelPaths, String base)
        throws IOException {
        if (!srcDir.isDirectory()) return;
        File[] children = srcDir.listFiles();
        if (children == null) return;
        for (File child : children) {
            String rel = base.isEmpty() ? child.getName() : base + "/" + child.getName();
            if (child.isDirectory()) {
                copyDirectoryExcluding(child, new File(dstDir, child.getName()), skipRelPaths, rel);
            } else if (child.isFile()) {
                if (skipRelPaths != null && skipRelPaths.contains(rel)) continue;
                copyFile(child, new File(dstDir, child.getName()));
            }
        }
    }

    static void copyJsonEntries(JSONObject src, JSONObject dst) {
        Iterator<String> keys = src.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            try {
                dst.put(k, src.get(k));
            } catch (Exception ignored) {
                // ignore malformed entry
            }
        }
    }

    static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (File k : kids) {
                    deleteRecursive(k);
                }
            }
        }
        f.delete();
    }
}
