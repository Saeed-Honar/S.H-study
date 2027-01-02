package ir.scrub.study;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class ScrubOtaWebViewClient extends BridgeWebViewClient {

    private final Bridge appBridge;
    private final Context appContext;
    private final boolean allowCodeOverlay;

    public ScrubOtaWebViewClient(Bridge bridge) {
        super(bridge);
        this.appBridge = bridge;
        this.appContext = bridge.getContext().getApplicationContext();
        this.allowCodeOverlay = ScrubOtaStore.isDocumentStartSupported();
    }

    private static boolean isOverlayCandidate(String rel) {
        return (
            "index.html".equals(rel) ||
            "manifest.json".equals(rel) ||
            "boot-theme.js".equals(rel) ||
            "supabase-config.js".equals(rel) ||
            rel.startsWith("assets/") ||
            rel.startsWith("fonts/") ||
            rel.startsWith("icons/") ||
            rel.startsWith("data/") ||
            rel.startsWith("images/")
        );
    }

    private static String[] mimeAndEncoding(String rel) {
        String lower = rel.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return new String[] { "text/html", "UTF-8" };
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return new String[] { "application/javascript", "UTF-8" };
        if (lower.endsWith(".css")) return new String[] { "text/css", "UTF-8" };
        if (lower.endsWith(".json")) return new String[] { "application/json", "UTF-8" };
        if (lower.endsWith(".svg")) return new String[] { "image/svg+xml", "UTF-8" };
        if (lower.endsWith(".webp")) return new String[] { "image/webp", null };
        if (lower.endsWith(".png")) return new String[] { "image/png", null };
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return new String[] { "image/jpeg", null };
        if (lower.endsWith(".gif")) return new String[] { "image/gif", null };
        if (lower.endsWith(".woff2")) return new String[] { "font/woff2", null };
        if (lower.endsWith(".ttf")) return new String[] { "font/ttf", null };
        return new String[] { "application/octet-stream", null };
    }

    private static boolean isImmutableOverlayAsset(String rel) {
        return (
            rel.startsWith("assets/") ||
            rel.startsWith("fonts/") ||
            rel.startsWith("images/")
        );
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request == null || request.getUrl() == null) {
            return super.shouldInterceptRequest(view, request);
        }
        // Zero-overhead fast path: when no OTA overlay exists at all, skip URI parsing/locking/disk IO.
        if (!ScrubOtaStore.hasAnyOverlayFast(appContext)) {
            return super.shouldInterceptRequest(view, request);
        }
        String method = request.getMethod();
        if (method != null && !"GET".equalsIgnoreCase(method)) {
            return super.shouldInterceptRequest(view, request);
        }

        Uri uri = request.getUrl();
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (
            scheme == null ||
            host == null ||
            !scheme.equalsIgnoreCase(appBridge.getScheme()) ||
            !host.equalsIgnoreCase(appBridge.getHost())
        ) {
            return super.shouldInterceptRequest(view, request);
        }

        String rawPath = uri.getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "index.html";
        }
        String rel = ScrubOtaStore.sanitizeRelPath(rawPath);
        if (rel == null || !isOverlayCandidate(rel) || !ScrubOtaStore.mayHaveOverlayForPath(appContext, rel)) {
            return super.shouldInterceptRequest(view, request);
        }

        // Open stream under OVERLAY_LOCK only for paths actually present in the overlay index
        synchronized (ScrubOtaStore.OVERLAY_LOCK) {
            File target = ScrubOtaStore.getEffectiveOverlayFile(appContext, rel, allowCodeOverlay);
            if (target != null) {
                try {
                    FileInputStream fis = new FileInputStream(target);
                    String[] me = mimeAndEncoding(rel);
                    Map<String, String> headers = new HashMap<>();
                    headers.put(
                        "Cache-Control",
                        isImmutableOverlayAsset(rel) ? "public, max-age=31536000, immutable" : "no-cache"
                    );
                    headers.put("X-Scrub-Overlay", "1");
                    return new WebResourceResponse(me[0], me[1], 200, "OK", headers, fis);
                } catch (IOException ignored) {
                    // fall back cleanly to built-in APK assets
                }
            }
        }
        return super.shouldInterceptRequest(view, request);
    }
}
