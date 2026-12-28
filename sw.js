const CACHE_NAME = "mcgee-study-v68";
const STATIC_CACHE_NAME = "mcgee-static-v1";
const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";

// Core boot shell only: lazy view modules (quiz/reader/search/qchart/offline/profile/settings/vault/roadmap/library)
// are code-split via native import() and warmed quietly on idle into CACHE_NAME.
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.min.css?v=68",
  "./icons.js",
  "./app.js",
  "./js/constants.js",
  "./js/state.js",
  "./js/utils.js",
  "./js/crypto.js",
  "./js/storage.js",
  "./js/sync.js",
  "./js/motion.js",
  "./js/updater.js",
  "./js/loader.js",
  "./js/router.js",
  "./js/swipe.js",
  "./js/chrome.js",
  "./js/auth.js",
  "./js/hub.js",
  "./js/modals.js",
  "./js/chunks.js",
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

// Rarely-changing static assets cached persistently across app version bumps (0 re-download on upgrade!)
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
  "./fonts/IRANSansX-Regular.ttf",
  "./fonts/IRANSansX-Medium.ttf",
  "./fonts/IRANSansX-Bold.ttf",
  "./fonts/Lato-Regular.ttf",
  "./fonts/Lato-Bold.ttf"
];

async function populateStaticCache() {
  const staticCache = await caches.open(STATIC_CACHE_NAME);
  await Promise.all(
    STATIC_ASSETS.map(async (url) => {
      const hit = await staticCache.match(url);
      if (hit) return;
      try {
        const resp = await fetch(new Request(url, { cache: "default" }));
        if (resp && resp.ok) await staticCache.put(url, resp);
      } catch (_) {}
    })
  );
}

self.addEventListener("install", (event) => {
  // On first install reuse files the browser just downloaded; on upgrades use no-cache (allows 304!)
  const fetchMode = self.registration && self.registration.active ? "no-cache" : "default";
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: fetchMode })))
    )
  );
  // Warm static icons/fonts in background without delaying SW activation
  populateStaticCache().catch(() => {});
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
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE_NAME && k !== STATIC_CACHE_NAME).map((k) => caches.delete(k))))
        .then(() => { if (port) port.postMessage({ ok: true }); })
        .catch(() => { if (port) port.postMessage({ ok: false }); })
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== STATIC_CACHE_NAME && k !== OFFLINE_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept version.json or offline-manifest.json so live update checks & delta downloads stay exact.
  if (url.pathname.endsWith("/version.json")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  // Bypass SW double-caching when offline.js writes directly into OFFLINE_CACHE_NAME (including .scrubpack bundles).
  if (event.request.headers.get("X-Scrub-Offline") === "1" || url.pathname.includes("/offline-bundles/")) {
    event.respondWith(fetch(event.request));
    return;
  }

  const isStaticAsset =
    url.pathname.includes("/fonts/") ||
    url.pathname.includes("/icons/");

  if (isStaticAsset) {
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then((sc) =>
        sc.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request).then((resp) => {
            if (resp && resp.status === 200) {
              const copy = resp.clone();
              sc.put(event.request, copy);
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  const isDerivedIndex =
    url.pathname.includes("/data/search/") ||
    url.pathname.endsWith("/course_index.json") ||
    url.pathname.endsWith("/chart_index.json") ||
    url.pathname.endsWith("/exam_index.json") ||
    url.pathname.includes("/data/courses/") && url.pathname.includes("/q/");

  const isShell =
    event.request.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith("manifest.json");

  // Versioned app shell: cache-first scoped to CACHE_NAME (0 RTT on warm load!).
  if (isShell) {
    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) =>
        appCache.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request).then((resp) => {
            if (resp && resp.status === 200) {
              const copy = resp.clone();
              appCache.put(event.request, copy);
            }
            return resp;
          }).catch(() =>
            caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request))
              .then((offHit) => offHit || (event.request.mode === "navigate" ? appCache.match("./index.html") : undefined))
          );
        })
      )
    );
    return;
  }

  // Versioned derived indexes (search, chart, exam, slices): cache-first scoped to CACHE_NAME.
  if (isDerivedIndex) {
    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) =>
        appCache.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request).then((resp) => {
            if (resp && resp.status === 200) {
              const copy = resp.clone();
              appCache.put(event.request, copy);
            }
            return resp;
          }).catch(() => caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request)));
        })
      )
    );
    return;
  }

  // Images & content JSONs: check persistent offline pack first, then app cache, then network.
  event.respondWith(
    caches.open(OFFLINE_CACHE_NAME).then((offCache) =>
      offCache.match(event.request).then((offHit) => {
        if (offHit) return offHit;
        return caches.open(CACHE_NAME).then((appCache) =>
          appCache.match(event.request).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((resp) => {
              if (resp && resp.status === 200) {
                const copy = resp.clone();
                appCache.put(event.request, copy);
              }
              return resp;
            }).catch(() => cached);
          })
        );
      })
    )
  );
});
