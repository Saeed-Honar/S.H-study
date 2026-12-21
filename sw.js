const CACHE_NAME = "mcgee-study-v31";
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
  "./js/loader.js",
  "./js/router.js",
  "./js/chrome.js",
  "./js/auth.js",
  "./js/hub.js",
  "./js/profile.js",
  "./js/library.js",
  "./js/quiz.js",
  "./js/roadmap.js",
  "./js/reader.js",
  "./js/vault.js",
  "./js/modals.js",
  "./supabase-config.js",
  "./manifest.json",
  "./data/index.json",
  "./data/courses/psychiatry/course_index.json",
  "./data/courses/psychiatry/questions.json",
  "./data/courses/psychiatry/chapters/ch_001.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/logo-96.png?v=25",
  "./icons/logo-05.webp",
  "./icons/favicon-32.png?v=25",
  "./icons/sections/comprehensive.webp",
  "./icons/sections/micro.webp",
  "./icons/sections/quiz.webp",
  "./icons/sections/practice.webp",
  "./icons/sections/highlights.webp",
  "./icons/sections/psychiatry.webp",
  "./icons/sections/mcgee.webp",
  "./icons/sections/score_diamond.svg",
  "./icons/sections/streak_pulse.svg",
  "./icons/sections/quiz_info.svg",
  "./icons/sections/quiz_ok.svg",
  "./icons/sections/quiz_err.svg",
  "./icons/sections/quiz_list.svg",
  "./icons/sections/lamp_light.webp",
  "./icons/sections/lamp_night.webp",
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
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isShell = url.pathname.endsWith("/") || (/\.(html|js|css|json)$/.test(url.pathname) && !url.pathname.includes("/data/chapters/"));
  if (isShell) {
    event.respondWith(
      fetch(event.request).then((resp) => {
        if (resp && resp.status === 200 && resp.type === "basic") {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      }).catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp && resp.status === 200 && resp.type === "basic") {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
