/* Updater: reliable PWA update detection (SW lifecycle + version.json) and clean one-tap upgrade */
import { APP_VERSION, OFFLINE_CACHE_NAME } from "./constants.js";
import { state, syncMeta } from "./state.js";
import { pushProfileNow } from "./sync.js";
import { showToast } from "./utils.js";
import { setButtonMorph } from "./motion.js";

const CHECK_THROTTLE_MS = 30 * 1000;
const PERIODIC_CHECK_MS = 15 * 60 * 1000;
const VERSION_URL = "version.json";

let swReg = null;
let waitingWorker = null;
let availableVersion = "";
let dismissedVersion = "";
let lastCheckAt = 0;
let isApplying = false;
let initialized = false;

function isSwSupported() {
  return (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  );
}

function getPopupEls() {
  return {
    popup: document.getElementById("updatePopup"),
    title: document.getElementById("updatePopupTitle"),
    sub: document.getElementById("updatePopupSub"),
    applyBtn: document.getElementById("btnApplyUpdate"),
    dismissBtn: document.getElementById("btnDismissUpdate")
  };
}

function showUpdatePopup(targetVersion = "") {
  const labelVersion = targetVersion || availableVersion || "";
  if (labelVersion && labelVersion === dismissedVersion && !isApplying) return;

  const { popup, title, sub } = getPopupEls();
  if (!popup) return;

  if (title) {
    title.textContent = labelVersion && labelVersion !== APP_VERSION
      ? `نسخه جدید (${labelVersion}) آماده است`
      : "نسخه جدید آماده است";
  }
  if (sub) {
    sub.textContent = "برای دریافت آخرین تغییرات بدون نیاز به حذف و نصب مجدد، بروزرسانی کنید.";
  }
  popup.hidden = false;
  requestAnimationFrame(() => popup.classList.add("is-visible"));
}

function hideUpdatePopup() {
  const { popup } = getPopupEls();
  if (!popup) return;
  popup.classList.remove("is-visible");
  setTimeout(() => {
    if (!popup.classList.contains("is-visible")) popup.hidden = true;
  }, 220);
}

function handleWaitingWorker(worker, versionHint = "") {
  if (!worker) return;
  waitingWorker = worker;
  if (versionHint) availableVersion = versionHint;
  if (navigator.serviceWorker.controller) {
    showUpdatePopup(availableVersion);
  }
}

async function fetchRemoteVersion() {
  if (navigator.onLine === false) return null;
  try {
    const resp = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data && typeof data.version === "string" ? data.version.trim() : null;
  } catch (_) {
    return null;
  }
}

export async function checkForAppUpdate(manual = false) {
  if (isApplying) return false;
  if (navigator.onLine === false) {
    if (manual) showToast("اتصال اینترنت برقرار نیست");
    return false;
  }

  const now = Date.now();
  if (!manual && now - lastCheckAt < CHECK_THROTTLE_MS) return false;
  lastCheckAt = now;

  let found = false;

  // 1. Live check against version.json (bypasses aggressive mobile/WebAPK SW caches).
  const remoteVersion = await fetchRemoteVersion();
  if (remoteVersion && remoteVersion !== APP_VERSION) {
    availableVersion = remoteVersion;
    if (manual) dismissedVersion = "";
    found = true;
  }

  // 2. Ask the browser to check sw.js without HTTP caching.
  if (swReg) {
    try {
      await swReg.update();
    } catch (_) {}
    if (swReg.waiting && navigator.serviceWorker.controller) {
      waitingWorker = swReg.waiting;
      if (manual) dismissedVersion = "";
      found = true;
    }
  }

  if (found) {
    showUpdatePopup(availableVersion);
    return true;
  }

  if (manual) {
    showToast(`برنامه به‌روز است (${APP_VERSION})`);
  }
  return false;
}

async function clearAllCaches() {
  if (typeof caches === "undefined") return;
  try {
    const keys = await caches.keys();
    // Preserve user-downloaded offline study pack across app updates.
    await Promise.all(keys.filter((k) => k !== OFFLINE_CACHE_NAME).map((k) => caches.delete(k)));
  } catch (_) {}
}

function reloadFresh(targetVersion) {
  const url = new URL(location.href);
  url.searchParams.set("_v", targetVersion || String(Date.now()));
  location.replace(url.toString());
}

export async function applyAppUpdate() {
  if (isApplying) return;
  if (navigator.onLine === false) {
    showToast("برای بروزرسانی ابتدا به اینترنت متصل شوید");
    return;
  }
  isApplying = true;

  const { applyBtn, dismissBtn } = getPopupEls();
  if (applyBtn) setButtonMorph(applyBtn, "loading", "در حال بروزرسانی...");
  if (dismissBtn) dismissBtn.disabled = true;

  // Flush unsynced profile changes before reloading (localStorage/IndexedDB are never cleared).
  if (state.isAuthenticated && state.profile && syncMeta.pushDirty && navigator.onLine !== false) {
    await Promise.race([
      pushProfileNow(true).catch(() => {}),
      new Promise((r) => setTimeout(r, 1500))
    ]);
  }

  let reloaded = false;
  const finishReload = () => {
    if (reloaded) return;
    reloaded = true;
    reloadFresh(availableVersion || String(Date.now()));
  };

  if (isSwSupported()) {
    try {
      swReg = swReg || (await navigator.serviceWorker.getRegistration());
      if (swReg) {
        await Promise.race([
          swReg.update().catch(() => {}),
          new Promise((r) => setTimeout(r, 2500))
        ]);
        const target = swReg.waiting || waitingWorker;
        if (target) {
          navigator.serviceWorker.addEventListener("controllerchange", finishReload, { once: true });
          target.postMessage({ type: "SKIP_WAITING" });
        }
      }
    } catch (_) {}
  }

  await clearAllCaches();
  setTimeout(finishReload, 900);
}

export function stripUpdateQueryParam() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has("_v")) return;
    url.searchParams.delete("_v");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch (_) {}
}

export function initAppUpdater() {
  if (initialized) return;
  initialized = true;

  const versionEl = document.getElementById("modalAppVersion");
  if (versionEl) versionEl.textContent = APP_VERSION;

  const { applyBtn, dismissBtn } = getPopupEls();
  if (applyBtn) applyBtn.onclick = () => applyAppUpdate();
  if (dismissBtn) {
    dismissBtn.onclick = () => {
      dismissedVersion = availableVersion || "pending";
      hideUpdatePopup();
    };
  }

  if (isSwSupported()) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
      .then((reg) => {
        swReg = reg;
        if (reg.waiting) handleWaitingWorker(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              handleWaitingWorker(installing);
            }
          });
        });
      })
      .catch(() => {});
  }

  setTimeout(() => checkForAppUpdate(false), 1200);
  setInterval(() => checkForAppUpdate(false), PERIODIC_CHECK_MS);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForAppUpdate(false);
  });
  window.addEventListener("online", () => {
    checkForAppUpdate(false);
  });
}
