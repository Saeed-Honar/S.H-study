/* Updater: reliable PWA update detection (SW lifecycle + version.json) and clean one-tap upgrade */
import { APP_VERSION } from "./constants";
import { isNativeApp, openExternalUrl } from "./native";
import { ssGet, ssRemove, ssSet } from "./safeStorage";
import { modalState, notify, state } from "./store";
import { pushProfileNow } from "./sync";
import { showToast } from "./utils";

const CHECK_THROTTLE_MS = 60 * 1000;
const VERSION_URL = "version.json";
const DEFAULT_REMOTE_VERSION_URL = "https://saeed-honar.github.io/S.H-study/version.json";
const DEFAULT_REMOTE_DOWNLOAD_URL = "https://saeed-honar.github.io/S.H-study/";
const DISMISSED_VER_KEY = "elitemd_dismissed_update_ver";

function getRemoteVersionUrl(): string {
  const custom = typeof window !== "undefined" ? window.SH_APP_CONFIG?.versionUrl?.trim() : "";
  return custom || DEFAULT_REMOTE_VERSION_URL;
}

function getRemoteDownloadUrl(): string {
  const custom = typeof window !== "undefined" ? window.SH_APP_CONFIG?.downloadUrl?.trim() : "";
  return custom || DEFAULT_REMOTE_DOWNLOAD_URL;
}

let swReg: ServiceWorkerRegistration | null = null;
let waitingWorker: ServiceWorker | null = null;
let availableVersion = "";
let dismissedVersion = ssGet(DISMISSED_VER_KEY) || "";
let lastCheckAt = 0;
let initialized = false;

function parseVersionNum(ver: string): number {
  const m = String(ver || "").match(/(\d+)/);
  return m ? Number(m[1]) : NaN;
}

export function isRemoteVersionNewer(remoteVer: string, localVer: string): boolean {
  if (!remoteVer || !localVer || remoteVer === localVer) return false;
  const r = parseVersionNum(remoteVer);
  const l = parseVersionNum(localVer);
  if (Number.isFinite(r) && Number.isFinite(l)) return r > l;
  return remoteVer !== localVer;
}

function setDismissedVersion(val: string): void {
  dismissedVersion = val;
  if (val) ssSet(DISMISSED_VER_KEY, val);
  else ssRemove(DISMISSED_VER_KEY);
}

function isSwSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof location !== "undefined" &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  );
}

async function fetchRemoteVersion(): Promise<string | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const baseUrl = isNativeApp() ? getRemoteVersionUrl() : VERSION_URL;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
  try {
    const resp = await fetch(`${baseUrl}?t=${Date.now()}`, {
      cache: "no-store",
      signal: ctrl?.signal
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { version?: string };
    return data && typeof data.version === "string" ? data.version.trim() : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function showPopup(ver: string): void {
  const key = ver || "waiting-sw";
  if (key === dismissedVersion && !modalState.updateApplying) return;
  modalState.updateAvailableVersion = ver || APP_VERSION;
  notify();
}

export function dismissUpdatePopup(): void {
  const key = modalState.updateAvailableVersion || availableVersion || "waiting-sw";
  setDismissedVersion(key);
  modalState.updateAvailableVersion = null;
  notify();
}

async function handleWaitingWorker(worker: ServiceWorker | null, versionHint = ""): Promise<void> {
  if (!worker || !navigator.serviceWorker.controller) return;
  waitingWorker = worker;
  if (versionHint) availableVersion = versionHint;
  const remoteVer = await fetchRemoteVersion();
  if (remoteVer && !isRemoteVersionNewer(remoteVer, APP_VERSION)) {
    try {
      worker.postMessage({ type: "SKIP_WAITING" });
    } catch {
      // ignore
    }
    modalState.updateAvailableVersion = null;
    notify();
    return;
  }
  if (remoteVer) availableVersion = remoteVer;
  showPopup(availableVersion);
}

export async function checkForAppUpdate(manual = false): Promise<boolean> {
  const now = Date.now();
  if (!manual && now - lastCheckAt < CHECK_THROTTLE_MS) return false;
  lastCheckAt = now;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (manual) showToast("آفلاین هستید");
    return false;
  }
  const remoteVer = await fetchRemoteVersion();
  if (!isNativeApp() && swReg) {
    try {
      await swReg.update();
    } catch {
      // ignore
    }
  }
  if (remoteVer && isRemoteVersionNewer(remoteVer, APP_VERSION)) {
    availableVersion = remoteVer;
    if (manual) setDismissedVersion("");
    showPopup(remoteVer);
    return true;
  }
  if (manual) {
    if (isNativeApp() && !remoteVer) showToast("سرور آپدیت در دسترس نیست؛ نسخه آفلاین فعال است");
    else showToast("شما آخرین نسخه را دارید");
  }
  return false;
}

function waitForControllerChange(timeoutMs = 1200): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      navigator.serviceWorker.removeEventListener("controllerchange", finish);
      resolve();
    };
    navigator.serviceWorker.addEventListener("controllerchange", finish);
    setTimeout(finish, timeoutMs);
  });
}

export async function applyAppUpdate(): Promise<void> {
  if (modalState.updateApplying) return;
  if (isNativeApp()) {
    openExternalUrl(getRemoteDownloadUrl());
    dismissUpdatePopup();
    return;
  }
  modalState.updateApplying = true;
  notify();
  try {
    if (state.isAuthenticated && state.profile) {
      await Promise.race([pushProfileNow(true), new Promise((r) => setTimeout(r, 1500))]);
    }
    // Let the waiting SW activate and prune old caches safely inside its `activate` handler
    // instead of wiping the active cache before reload completes.
    if (waitingWorker) {
      const waitChange = waitForControllerChange(1200);
      try {
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
      } catch {
        // ignore
      }
      await waitChange;
    }
  } finally {
    const url = new URL(location.href);
    url.searchParams.set("_u", String(Date.now()));
    location.replace(url.toString());
  }
}

export function stripUpdateQueryParam(): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  try {
    const url = new URL(location.href);
    if (url.searchParams.has("_u")) {
      url.searchParams.delete("_u");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore
  }
}

export function initAppUpdater(): void {
  if (initialized) return;
  initialized = true;
  // Never register a Service Worker inside Capacitor's local asset WebView (avoids cache conflicts)
  if (!isNativeApp() && isSwSupported()) {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        swReg = reg;
        if (reg.waiting) void handleWaitingWorker(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              void handleWaitingWorker(nw);
            }
          });
        });
      })
      .catch(() => {});
  }

  // Check once on every site/app entry (no periodic polling interval per user preference)
  void checkForAppUpdate(false);
}
