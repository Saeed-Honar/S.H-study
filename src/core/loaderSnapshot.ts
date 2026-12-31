import { APP_VERSION, OFFLINE_CACHE_NAME } from "./constants";
import { lsGet, lsRemove, lsSet } from "./safeStorage";
import { modalState, notify, state } from "./store";

export const inFlightFetches = new Map<string, Promise<unknown>>();
const BOOT_SNAPSHOT_KEY = "elitemd_boot_snapshot_v2";
export const SLICE_FETCH_TIMEOUT_MS = 12000;

export function isHtmlResponse(resp: Response): boolean {
  const ct = (resp.headers?.get?.("content-type") || "").toLowerCase();
  return ct.includes("text/html");
}

export function dedupFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  if (inFlightFetches.has(key)) return inFlightFetches.get(key) as Promise<T>;
  const p = fetcher().finally(() => inFlightFetches.delete(key));
  inFlightFetches.set(key, p);
  return p;
}

export async function fetchWithTimeout(
  url: string,
  timeoutMs = SLICE_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (typeof AbortController === "undefined") return fetch(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function readJsonFromCaches(relUrl: string): Promise<unknown | null> {
  if (typeof caches === "undefined") return null;
  try {
    const absUrl =
      typeof location !== "undefined"
        ? new URL(relUrl, new URL("./", location.href)).toString()
        : relUrl;
    const offCache = await caches.open(OFFLINE_CACHE_NAME);
    const offHit = (await offCache.match(absUrl)) || (await offCache.match(relUrl));
    if (offHit && offHit.ok && !isHtmlResponse(offHit)) return await offHit.json();
    const keys = await caches.keys();
    for (const k of keys) {
      if (k === OFFLINE_CACHE_NAME || !k.startsWith("mcgee-study-")) continue;
      const c = await caches.open(k);
      const hit = (await c.match(absUrl)) || (await c.match(relUrl));
      if (hit && hit.ok && !isHtmlResponse(hit)) return await hit.json();
    }
  } catch {
    // ignore cache lookup errors
  }
  return null;
}

export function saveBootSnapshot(): void {
  const courseIndexes: Record<string, unknown> = {};
  for (const [k, v] of state.courseIndexCache.entries()) {
    if (v && Array.isArray(v.chapters)) courseIndexes[k] = v;
  }
  const bookIndexes: Record<string, unknown> = {};
  if (state.index && Array.isArray(state.index.parts)) bookIndexes.mcgee = state.index;
  for (const [k, v] of state.bookIndexCache.entries()) {
    if (v && Array.isArray(v.parts)) bookIndexes[k] = v;
  }
  if (Object.keys(courseIndexes).length || Object.keys(bookIndexes).length) {
    lsSet(
      BOOT_SNAPSHOT_KEY,
      JSON.stringify({ appVersion: APP_VERSION, ts: Date.now(), courseIndexes, bookIndexes })
    );
  }
}

export function hydrateBootSnapshot(): boolean {
  try {
    lsRemove("elitemd_boot_snapshot_v1");
    const raw = lsGet(BOOT_SNAPSHOT_KEY);
    if (!raw) return false;
    const snap = JSON.parse(raw) as {
      appVersion?: string;
      courseIndexes?: Record<string, { chapters?: unknown[] }>;
      bookIndexes?: Record<string, { parts?: unknown[] }>;
    };
    if (!snap || snap.appVersion !== APP_VERSION || !snap.courseIndexes) {
      lsRemove(BOOT_SNAPSHOT_KEY);
      return false;
    }
    let loaded = false;
    for (const [k, v] of Object.entries(snap.courseIndexes)) {
      if (v && Array.isArray(v.chapters) && !state.courseIndexCache.has(k)) {
        state.courseIndexCache.set(k, v as never);
        loaded = true;
      }
    }
    if (snap.bookIndexes) {
      for (const [k, v] of Object.entries(snap.bookIndexes)) {
        if (!v || !Array.isArray(v.parts)) continue;
        if (k === "mcgee" && !state.index) state.index = v as never;
        else if (k !== "mcgee" && !state.bookIndexCache.has(k)) state.bookIndexCache.set(k, v as never);
      }
    }
    return loaded;
  } catch {
    return false;
  }
}

export function showScreenLoader(label = "در حال آماده‌سازی..."): void {
  modalState.screenLoaderMsg = label;
  notify();
}

export function hideScreenLoader(): void {
  if (modalState.screenLoaderMsg !== null) {
    modalState.screenLoaderMsg = null;
    notify();
  }
}
