const CACHE_NAME = "mcgee-study-v59";
const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./icons.js",
  "./app.js",
  "./js/constants.js",
  "./js/state.js",
  "./js/utils.js",
  "./js/crypto.js",
  "./js/storage.js",
  "./js/sync.js",
  "./js/markdown.js",
  "./js/motion.js",
  "./js/updater.js",
  "./js/offline.js",
  "./js/loader.js",
  "./js/router.js",
  "./js/swipe.js",
  "./js/qchart.js",
  "./js/search.js",
  "./js/chrome.js",
  "./js/auth.js",
  "./js/hub.js",
  "./js/profile.js",
  "./js/settings.js",
  "./js/library.js",
  "./js/quiz.js",
  "./js/roadmap.js",
  "./js/reader.js",
  "./js/vault.js",
  "./js/modals.js",
  "./supabase-config.js",
  "./manifest.json?v=40",
  "./offline-manifest.json",
  "./data/index.json",
  "./data/courses/psychiatry/course_index.json",
  "./data/courses/dermatology/course_index.json",
  "./data/courses/cardiology/course_index.json",
  "./data/courses/pediatrics/course_index.json",
  "./data/courses/pulmonology/course_index.json",
  "./data/courses/rheumatology/course_index.json",
  "./data/books/bates/index.json",
  "./icons/icon-192.png?v=38",
  "./icons/icon-512.png?v=38",
  "./icons/icon-maskable-512.png?v=38",
  "./icons/apple-touch-icon.png?v=38",
  "./icons/logo-96.png?v=35",
  "./icons/logo-05.webp",
  "./icons/favicon-32.png?v=35",
  "./icons/sections/comprehensive.webp?v=40",
  "./icons/sections/micro.webp?v=40",
  "./icons/sections/quiz.svg?v=40",
  "./icons/sections/practice.webp",
  "./icons/sections/highlights.webp?v=40",
  "./icons/sections/psychiatry.svg?v=51",
  "./icons/sections/dermatology.svg?v=40",
  "./icons/sections/cardiology.svg?v=51",
  "./icons/sections/pediatrics.svg?v=51",
  "./icons/sections/pulmonology.svg?v=54",
  "./icons/sections/rheumatology.svg?v=54",
  "./icons/sections/mcgee.webp?v=40",
  "./icons/sections/bates.svg?v=40",
  "./icons/sections/score_diamond.svg?v=41",
  "./icons/sections/search_lens.svg?v=48",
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
  "./fonts/Lato-Italic.ttf",
  "./fonts/Lato-Bold.ttf"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: "reload" })))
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
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE_NAME).map((k) => caches.delete(k))))
        .then(() => { if (port) port.postMessage({ ok: true }); })
        .catch(() => { if (port) port.postMessage({ ok: false }); })
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== OFFLINE_CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Always check version metadata live from network so installed PWAs detect updates reliably.
  if (url.pathname.endsWith("/version.json") || url.pathname === "/version.json") {
    event.respondWith(fetch(new Request(event.request, { cache: "no-store" })));
    return;
  }

  // Bypass SW double-caching when offline.js writes directly into OFFLINE_CACHE_NAME.
  if (event.request.headers.get("X-Scrub-Offline") === "1") {
    event.respondWith(fetch(event.request));
    return;
  }

  const isChapterData =
    url.pathname.includes("/data/chapters/") ||
    url.pathname.includes("/chapters/");
  const isVersionedPerfIndex =
    url.pathname.includes("/data/search/") ||
    url.pathname.endsWith("/chart_index.json") ||
    url.pathname.endsWith("/exam_index.json") ||
    /\/data\/courses\/[^/]+\/q\/[^/]+\.json$/.test(url.pathname);
  const isShell =
    url.pathname.endsWith("/") ||
    (/\.(html|js|css|json)$/.test(url.pathname) && !isChapterData && !isVersionedPerfIndex);

  // Versioned app shell: cache-first scoped to CACHE_NAME (0 RTT on warm load!).
  // Updates are detected live via version.json (no-store) and activate a brand-new CACHE_NAME.
  if (isShell) {
    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) =>
        appCache.match(event.request, { ignoreSearch: url.pathname.endsWith("/") })
      ).then((hit) => {
        if (hit) return hit;
        return fetch(event.request).then((resp) => {
          if (resp && resp.status === 200 && resp.type === "basic") {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        }).catch(() =>
          caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request))
        );
      })
    );
    return;
  }

  // Versioned derived indexes (search & chart): cache-first scoped to CACHE_NAME (auto-invalidated on app upgrade).
  if (isVersionedPerfIndex) {
    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) => appCache.match(event.request)).then((hit) => {
        if (hit) return hit;
        return fetch(event.request).then((resp) => {
          if (resp && resp.status === 200 && resp.type === "basic") {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        }).catch(() => caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request)));
      })
    );
    return;
  }

  event.respondWith(
    caches.open(OFFLINE_CACHE_NAME).then((offCache) => offCache.match(event.request)).then((offHit) => {
      if (offHit) return offHit;
      return caches.open(CACHE_NAME).then((appCache) => appCache.match(event.request)).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (resp && resp.status === 200 && resp.type === "basic") {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        }).catch(() => undefined);
      });
    })
  );
});
