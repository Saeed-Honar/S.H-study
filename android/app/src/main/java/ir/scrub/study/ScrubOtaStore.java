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
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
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
        try {
            return WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        } catch (Throwable t) {
            return false;
        }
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
                p.edit()
                    .clear()
                    .putLong(KEY_BASE_VERSION_CODE, currentVc)
                    .apply();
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
        if (rawBaseUrl == null || rawBaseUrl.trim().isEmpty()) return false;
        try {
            URI uri = URI.create(rawBaseUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null || host.isEmpty()) return false;
            host = host.toLowerCase();
            if (TRUSTED_HOSTS.contains(host)) return true;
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
        synchronized (OVERLAY_LOCK) {
            if (allowCodeOverlay && shouldUseCodeOverlay(ctx)) {
                File cf = resolveSafeChild(codeDir(ctx), rel);
                if (cf != null && cf.isFile()) return cf;
            }
            File df = resolveSafeChild(contentDir(ctx), rel);
            if (df != null && df.isFile()) return df;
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
