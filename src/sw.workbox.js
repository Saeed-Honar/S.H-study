import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import { registerRoute } from "workbox-routing";
import { CacheFirst, NetworkFirst, NetworkOnly } from "workbox-strategies";

const CACHE_NAME = __SW_CACHE_NAME__;
const STATIC_CACHE_NAME = "mcgee-static-v1";
const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";

const BUILT_CORE_ASSETS = __BUILT_CORE_ASSETS__;
const BUILT_LAZY_ASSETS = __BUILT_LAZY_ASSETS__;

const APP_SHELL = [
  "./",
  "./index.html",
  ...BUILT_CORE_ASSETS,
  "./supabase-config.js",
  "./manifest.json?v=40",
  "./data/courses/psychiatry/course_index.json",
  "./data/courses/dermatology/course_index.json",
  "./data/courses/cardiology/course_index.json",
  "./data/courses/pediatrics/course_index.json",
  "./data/courses/pulmonology/course_index.json",
  "./data/courses/rheumatology/course_index.json",
  "./data/courses/endocrinology/course_index.json",
  "./data/courses/pharmacology/course_index.json",
  "./icons/sections/comprehensive.svg?v=60",
  "./icons/sections/micro.svg?v=60",
  "./icons/sections/quiz.svg?v=60",
  "./icons/sections/practice.svg?v=60",
  "./icons/sections/highlights.svg?v=60",
  "./icons/sections/psychiatry.svg?v=60",
  "./icons/sections/dermatology.svg?v=60",
  "./icons/sections/cardiology.svg?v=60",
  "./icons/sections/pediatrics.svg?v=60",
  "./icons/sections/pulmonology.svg?v=60",
  "./icons/sections/rheumatology.svg?v=60",
  "./icons/sections/endocrinology.svg?v=66",
  "./icons/sections/pharmacology.svg?v=66",
  "./icons/sections/mcgee.svg?v=60",
  "./icons/sections/bates.svg?v=60"
];

const STATIC_ASSETS = [
  "./icons/logo-96.png?v=35",
  "./icons/logo-05.webp",
  "./icons/favicon-32.png?v=35",
  "./icons/sections/score_diamond.svg?v=41",
  "./icons/sections/search_lens.svg?v=60",
  "./icons/sections/streak_pulse.svg?v=40",
  "./icons/sections/quiz_info.svg",
  "./icons/sections/quiz_ok.svg",
  "./icons/sections/quiz_err.svg",
  "./icons/sections/quiz_list.svg",
  "./icons/sections/quiz_exam_filter.svg?v=51",
  "./icons/sections/lamp_light.svg?v=40",
  "./icons/sections/lamp_night.svg?v=40",
  "./icons/sections/scroll_full.webp",
  "./icons/systems/intro.webp",
  "./icons/systems/evidence.webp",
  "./icons/systems/general.svg",
  "./icons/systems/vital.webp",
  "./icons/systems/head.webp",
  "./icons/systems/lungs.svg",
  "./icons/systems/heart.svg",
  "./icons/systems/abdomen.svg",
  "./icons/systems/extremities.svg",
  "./icons/systems/neuro.svg",
  "./icons/systems/icu.svg",
  "./icons/systems/appendix.svg",
  "./fonts/IRANSansX-Regular.woff2",
  "./fonts/IRANSansX-Medium.woff2",
  "./fonts/IRANSansX-Bold.woff2",
  "./fonts/Lato-Regular.woff2",
  "./fonts/Lato-Bold.woff2"
];

clientsClaim();

async function populateCache(cacheName, urls) {
  const cache = await caches.open(cacheName);
  await Promise.allSettled(
    urls.map(async (url) => {
      const hit = await cache.match(url);
      if (hit) return;
      const resp = await fetch(new Request(url, { cache: "default" }));
      if (resp && resp.ok) await cache.put(url, resp);
    })
  );
}

self.addEventListener("install", (event) => {
  const fetchMode = self.registration && self.registration.active ? "no-cache" : "default";
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL.map(async (url) => {
            const resp = await fetch(new Request(url, { cache: fetchMode }));
            if (resp && resp.ok) await cache.put(url, resp);
          })
        )
      )
      .then(() => populateCache(STATIC_CACHE_NAME, STATIC_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== STATIC_CACHE_NAME && k !== OFFLINE_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "PURGE_ALL_CACHES") {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => k !== OFFLINE_CACHE_NAME && k !== STATIC_CACHE_NAME).map((k) => caches.delete(k)))
        )
        .then(() => {
          if (port) port.postMessage({ ok: true });
        })
        .catch(() => {
          if (port) port.postMessage({ ok: false });
        })
    );
  }
});

// Reject HTML responses when caching JS/CSS/JSON so SPA fallbacks never poison API/data caches
const nonHtmlCachePlugin = {
  cacheWillUpdate: async ({ request, response }) => {
    if (!response || response.status !== 200) return null;
    const ct = (response.headers.get("content-type") || "").toLowerCase();
    const p = new URL(request.url).pathname;
    if ((p.endsWith(".js") || p.endsWith(".css") || p.endsWith(".json")) && ct.includes("text/html")) {
      return null;
    }
    return response;
  }
};

// Offline pack fallback plugin so fetches never resolve to undefined
function offlineFallbackPlugin(isJson) {
  return {
    handlerDidError: async ({ request }) => {
      const offCache = await caches.open(OFFLINE_CACHE_NAME);
      const offHit = await offCache.match(request);
      if (offHit) return offHit;
      const appCache = await caches.open(CACHE_NAME);
      const appHit = await appCache.match(request);
      if (appHit) return appHit;
      if (isJson) {
        return new Response('{"error":"offline"}', {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }
      return new Response("", { status: 503, statusText: "Offline" });
    }
  };
}

// 1) Version check: always fresh (only runs on entry per app policy)
registerRoute(
  ({ url, request }) => request.method === "GET" && url.origin === self.location.origin && url.pathname.endsWith("/version.json"),
  new NetworkOnly()
);

// 2) Offline pack downloads bypass SW cache
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (request.headers.get("X-Scrub-Offline") === "1" || url.pathname.includes("/offline-bundles/")),
  new NetworkOnly()
);

// 3) Static fonts & icons: CacheFirst with expiration
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname.includes("/fonts/") || url.pathname.includes("/icons/")),
  new CacheFirst({
    cacheName: STATIC_CACHE_NAME,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 90 })
    ]
  })
);

// 4) HTML navigation: NetworkFirst with 2.5s timeout fallback to cached shell
registerRoute(
  ({ request, url }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (request.mode === "navigate" || url.pathname.endsWith(".html")),
  new NetworkFirst({
    cacheName: CACHE_NAME,
    networkTimeoutSeconds: 2.5,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      {
        handlerDidError: async () => {
          const appCache = await caches.open(CACHE_NAME);
          const hit = await appCache.match("./index.html");
          return hit || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
      }
    ]
  })
);

// 5) Built JS/CSS/manifest: CacheFirst (hashed filenames) + offline fallback
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.endsWith("manifest.json")),
  new CacheFirst({
    cacheName: CACHE_NAME,
    plugins: [
      nonHtmlCachePlugin,
      new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      offlineFallbackPlugin(false)
    ]
  })
);

// Helper: return instant response from CACHE_NAME, then OFFLINE_CACHE_NAME, and only hit network on a true miss.
// Never floods slow mobile/VPN links with background SWR revalidations.
async function cacheFirstWithOffline(request, isJson, preferOfflineFirst = false) {
  const appCache = await caches.open(CACHE_NAME);
  const offCache = await caches.open(OFFLINE_CACHE_NAME);

  if (preferOfflineFirst) {
    const offHit = await offCache.match(request);
    if (offHit) return offHit;
    const appHit = await appCache.match(request);
    if (appHit) return appHit;
  } else {
    const appHit = await appCache.match(request);
    if (appHit) return appHit;
    const offHit = await offCache.match(request);
    if (offHit) return offHit;
  }

  try {
    const resp = await fetch(request);
    if (resp && resp.status === 200) {
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      const p = new URL(request.url).pathname;
      if (!((p.endsWith(".js") || p.endsWith(".css") || p.endsWith(".json")) && ct.includes("text/html"))) {
        await appCache.put(request, resp.clone());
      }
    }
    return resp;
  } catch {
    return isJson
      ? new Response('{"error":"offline"}', {
          status: 503,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        })
      : new Response("", { status: 503, statusText: "Offline" });
  }
}

// 6) Derived search/course/chart/exam/quiz slices: strict CacheFirst + offline pack (zero SWR network storm, zero premature eviction)
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname.includes("/data/search/") ||
      url.pathname.endsWith("/course_index.json") ||
      url.pathname.endsWith("/chart_index.json") ||
      url.pathname.endsWith("/exam_index.json") ||
      (url.pathname.includes("/data/courses/") && url.pathname.includes("/q/"))),
  ({ request }) => cacheFirstWithOffline(request, true, false)
);

// 7) Other same-origin content (chapters, images, full questions.json): check offline pack first, then app cache, then network
registerRoute(
  ({ url, request }) => request.method === "GET" && url.origin === self.location.origin,
  ({ request }) => cacheFirstWithOffline(request, new URL(request.url).pathname.endsWith(".json"), true)
);
