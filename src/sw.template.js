const CACHE_NAME = "__SW_CACHE_NAME__";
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

async function warmLazyAssets() {
  const appCache = await caches.open(CACHE_NAME);
  await Promise.all(
    BUILT_LAZY_ASSETS.map(async (url) => {
      const hit = await appCache.match(url);
      if (hit) return;
      try {
        const resp = await fetch(new Request(url, { cache: "default" }));
        if (resp && resp.ok) await appCache.put(url, resp);
      } catch (_) {}
    })
  );
}

self.addEventListener("install", (event) => {
  const fetchMode = self.registration && self.registration.active ? "no-cache" : "default";
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: fetchMode }))))
      .then(() => Promise.allSettled([populateStaticCache(), warmLazyAssets()]))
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

  if (url.pathname.endsWith("/version.json")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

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
    (url.pathname.includes("/data/courses/") && url.pathname.includes("/q/"));

function isSafeToCache(request, resp) {
  if (!resp || resp.status !== 200) return false;
  const ct = (resp.headers.get("content-type") || "").toLowerCase();
  const path = new URL(request.url).pathname;
  if (path.endsWith(".js") || path.endsWith(".css") || path.endsWith(".json")) {
    if (ct.includes("text/html")) return false;
  }
  return true;
}

  const isShell =
    event.request.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith("manifest.json");

  if (isShell) {
    const isHtmlNav = event.request.mode === "navigate" || url.pathname.endsWith(".html");
    if (isHtmlNav) {
      event.respondWith(
        caches.open(CACHE_NAME).then((appCache) => {
          const cachedPromise = appCache.match(event.request)
            .then((hit) => hit || appCache.match("./index.html"))
            .then((hit) => hit || caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request)));

          const networkPromise = fetch(event.request, { cache: "no-cache" })
            .then((resp) => {
              if (resp && resp.status === 200) {
                appCache.put(event.request, resp.clone());
                return resp;
              }
              return null;
            })
            .catch(() => null);

          // Avoid hanging 10-30s on slow/VPN mobile links: fall back to cached shell after 2.5s
          const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 2500));

          return Promise.race([networkPromise, timeoutPromise]).then((resp) => {
            if (resp) return resp;
            return cachedPromise.then((hit) => hit || networkPromise);
          });
        })
      );
      return;
    }

    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) =>
        appCache.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request).then((resp) => {
            if (isSafeToCache(event.request, resp)) {
              appCache.put(event.request, resp.clone());
            }
            return resp;
          }).catch(() =>
            caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request)).then((offHit) =>
              offHit || new Response("", { status: 503, statusText: "Offline" })
            )
          );
        })
      )
    );
    return;
  }

  if (isDerivedIndex) {
    event.respondWith(
      caches.open(CACHE_NAME).then((appCache) =>
        appCache.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request).then((resp) => {
            if (isSafeToCache(event.request, resp)) {
              appCache.put(event.request, resp.clone());
            }
            return resp;
          }).catch(() =>
            caches.open(OFFLINE_CACHE_NAME).then((c) => c.match(event.request)).then((offHit) =>
              offHit || new Response('{"error":"offline"}', {
                status: 503,
                headers: { "Content-Type": "application/json; charset=utf-8" }
              })
            )
          );
        })
      )
    );
    return;
  }

  event.respondWith(
    caches.open(OFFLINE_CACHE_NAME).then((offCache) =>
      offCache.match(event.request).then((offHit) => {
        if (offHit) return offHit;
        return caches.open(CACHE_NAME).then((appCache) =>
          appCache.match(event.request).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((resp) => {
              if (isSafeToCache(event.request, resp)) {
                appCache.put(event.request, resp.clone());
              }
              return resp;
            }).catch(() => cached || new Response("", { status: 503, statusText: "Offline" }));
          })
        );
      })
    )
  );
});
