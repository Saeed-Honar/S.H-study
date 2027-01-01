/* Offline Pack: modular category downloads (M.D, Quiz, Lessons, All) with .scrubpack archive support */
import type { OfflineCategoryKey, OfflineManifest, OfflineManifestItem } from "../types";
import { OFFLINE_CACHE_NAME } from "./constants";
import { lsGet, lsRemove, lsSet } from "./safeStorage";
import { showToast } from "./utils";

const MANIFEST_URL = "offline-manifest.json";
const BATCH_SIZE = 12;
const FILE_TIMEOUT_MS = 20000;
const MANIFEST_TIMEOUT_MS = 10000;
const META_KEY = "scrub_offline_pack_meta";

export interface OfflineCategoryMeta {
  id: OfflineCategoryKey;
  title: string;
  desc: string;
  ico: string;
  accent: string;
}

export const OFFLINE_CATEGORIES: OfflineCategoryMeta[] = [
  {
    id: "md",
    title: "دانلود قسمت M.D",
    desc: "کتاب‌های McGee و Bates با تمام تصاویر بالینی",
    ico: "practice",
    accent: "is-md"
  },
  {
    id: "quiz",
    title: "دانلود تست‌ها",
    desc: "بانک تست‌های همه دروس با تصاویر توضیحات",
    ico: "quiz",
    accent: "is-quiz"
  },
  {
    id: "lessons",
    title: "دانلود درسنامه‌ها",
    desc: "متن کامل Deep و Flash همه دروس با تصاویر",
    ico: "comprehensive",
    accent: "is-lessons"
  },
  {
    id: "all",
    title: "دانلود همه",
    desc: "کل محتوای اپ (M.D، تست‌ها و درسنامه‌ها) یک‌جا",
    ico: "download",
    accent: "is-all"
  }
];

interface OfflineBundleEntry {
  url: string;
  size: number;
  rawSize?: number;
  gzip?: boolean;
  cats?: OfflineCategoryKey[];
}

interface ExtendedManifest extends OfflineManifest {
  bundles?: OfflineBundleEntry[];
}

interface OfflineMeta {
  version?: string;
  updatedAt?: string;
  hashes?: Record<string, string>;
}

export interface OfflineCategoryStatus {
  meta: OfflineCategoryMeta;
  total: number;
  cached: number;
  bytes: number;
  isComplete: boolean;
  isPartial: boolean;
  isOutdated: boolean;
}

let manifestCache: ExtendedManifest | null = null;
let activeController: AbortController | null = null;

export function formatMB(bytes: number): string {
  return `${(Math.max(0, Number(bytes) || 0) / 1048576).toFixed(1)} MB`;
}

function sumBytes(items: readonly { size?: number }[]): number {
  return items.reduce((s, it) => s + (Number(it.size) || 0), 0);
}

function readMeta(): OfflineMeta | null {
  try {
    return JSON.parse(lsGet(META_KEY) || "null") as OfflineMeta | null;
  } catch {
    return null;
  }
}

function writeMeta(meta: OfflineMeta): void {
  lsSet(META_KEY, JSON.stringify(meta));
}

function clearMeta(): void {
  lsRemove(META_KEY);
}

export function toAbsoluteUrl(relUrl: string): string {
  if (typeof location === "undefined") return relUrl;
  const base = new URL("./", location.href);
  return new URL(relUrl, base).toString();
}

function isMutableContentUrl(url: string): boolean {
  return url === "./data/index.json" || url.includes("/courses/") || url.startsWith("./data/search/");
}

export function selectOfflineQueue(
  targets: readonly OfflineManifestItem[],
  existingKeySet: Set<string>,
  savedHashes: Record<string, string> = {},
  versionChanged = false,
  resolveUrl: (u: string) => string = (u) => u
): OfflineManifestItem[] {
  const hasHashMap = Boolean(savedHashes && Object.keys(savedHashes).length > 0);
  return (targets || []).filter((item) => {
    const abs = resolveUrl(item.url);
    if (!existingKeySet.has(abs)) return true;
    if (item.hash && savedHashes[item.url]) {
      return savedHashes[item.url] !== item.hash;
    }
    if (item.hash && hasHashMap) {
      return versionChanged && isMutableContentUrl(item.url);
    }
    return versionChanged && isMutableContentUrl(item.url);
  });
}

export function buildOfflineCategoryItems(
  manifest: OfflineManifest | null | undefined,
  categoryId: OfflineCategoryKey
): OfflineManifestItem[] {
  if (!manifest) return [];
  const data = Array.isArray(manifest.data) ? manifest.data : [];
  const images = Array.isArray(manifest.images) ? manifest.images : [];
  const quizImgSet = new Set(Array.isArray(manifest.quizImages) ? manifest.quizImages : []);
  const lessonImgSet = new Set(Array.isArray(manifest.lessonImages) ? manifest.lessonImages : []);

  const dedupe = (arr: OfflineManifestItem[]) => {
    const seen = new Set<string>();
    const out: OfflineManifestItem[] = [];
    for (const item of arr) {
      if (!item || !item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
    }
    return out;
  };

  if (categoryId === "md") {
    const mdData = data.filter(
      (f) =>
        f.url === "./data/index.json" ||
        f.url === "./data/search/meta.json" ||
        f.url.startsWith("./data/search/d/b_") ||
        f.url.startsWith("./data/chapters/") ||
        f.url.startsWith("./data/books/")
    );
    const mdImgs = images.filter((f) => !f.url.startsWith("./images/courses/"));
    return dedupe([...mdData, ...mdImgs]);
  }

  if (categoryId === "quiz") {
    const qData = data.filter(
      (f) =>
        f.url.endsWith("/questions.json") ||
        f.url.endsWith("/course_index.json") ||
        f.url.endsWith("/chart_index.json") ||
        f.url.endsWith("/exam_index.json") ||
        f.url === "./data/search/meta.json" ||
        f.url.startsWith("./data/search/d/q_") ||
        f.url.startsWith("./data/search/s/")
    );
    const qImgs = images.filter((f) => quizImgSet.has(f.url));
    return dedupe([...qData, ...qImgs]);
  }

  if (categoryId === "lessons") {
    const lData = data.filter(
      (f) =>
        (f.url.startsWith("./data/courses/") &&
          (f.url.includes("/chapters/") || f.url.endsWith("/course_index.json") || f.url.endsWith("/chart_index.json"))) ||
        f.url === "./data/search/meta.json" ||
        f.url.startsWith("./data/search/d/l_") ||
        f.url.startsWith("./data/search/s/")
    );
    const lImgs = images.filter((f) => lessonImgSet.has(f.url));
    return dedupe([...lData, ...lImgs]);
  }

  const allData = data.filter((f) => !(f.url.startsWith("./data/courses/") && f.url.includes("/q/")));
  return dedupe([...allData, ...images]);
}

export interface ScrubpackEntry {
  url: string;
  mime: string;
  hash: string;
  bytes: Uint8Array;
}

export function parseScrubpackBuffer(buffer: ArrayBuffer): ScrubpackEntry[] {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8) throw new Error("Invalid scrubpack: too short");
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== "SPK1") throw new Error("Invalid scrubpack magic");
  const dv = new DataView(buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = dv.getUint32(4, true);
  const headerStart = 8;
  const payloadStart = headerStart + headerLen;
  if (payloadStart > bytes.length) throw new Error("Invalid scrubpack header length");
  const headerStr = new TextDecoder().decode(bytes.subarray(headerStart, payloadStart));
  const entries = JSON.parse(headerStr) as Array<[string, string, number, number, string]>;
  return entries.map(([url, mime, offset, size, hash]) => ({
    url,
    mime,
    hash,
    bytes: bytes.subarray(payloadStart + offset, payloadStart + offset + size)
  }));
}

export interface OfflineDownloadSnapshot {
  busyKey: string | null;
  done: number;
  total: number;
  label: string;
}

const downloadState: OfflineDownloadSnapshot = {
  busyKey: null,
  done: 0,
  total: 0,
  label: ""
};
const downloadListeners = new Set<(snap: OfflineDownloadSnapshot) => void>();

export function getOfflineDownloadState(): OfflineDownloadSnapshot {
  return { ...downloadState };
}

export function subscribeOfflineDownload(cb: (snap: OfflineDownloadSnapshot) => void): () => void {
  downloadListeners.add(cb);
  cb(getOfflineDownloadState());
  return () => {
    downloadListeners.delete(cb);
  };
}

function publishDownloadState(patch: Partial<OfflineDownloadSnapshot>): void {
  Object.assign(downloadState, patch);
  const snap = getOfflineDownloadState();
  downloadListeners.forEach((cb) => cb(snap));
}

async function fetchBundleBufferWithTimeout(
  url: string,
  gzip: boolean,
  timeoutMs: number,
  parentSignal: AbortSignal | null
): Promise<ArrayBuffer | null> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onParentAbort = () => ctrl.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      ctrl.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  try {
    const resp = await fetch(url, { headers: { "X-Scrub-Offline": "1" }, signal: ctrl.signal });
    if (!resp.ok) return null;
    return await gunzipIfNeeded(resp, gzip);
  } catch (err) {
    if (timedOut) {
      const e = new Error("Request timeout");
      e.name = "TimeoutError";
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
  }
}

async function fetchWithTimeout(
  url: string,
  opts: RequestInit = {},
  timeoutMs = FILE_TIMEOUT_MS,
  parentSignal: AbortSignal | null = null
): Promise<Response> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onParentAbort = () => ctrl.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      ctrl.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } catch (err) {
    if (timedOut) {
      const e = new Error("Request timeout");
      e.name = "TimeoutError";
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
  }
}

export async function loadOfflineManifest(forceFresh = false): Promise<ExtendedManifest | null> {
  if (manifestCache && !forceFresh) return manifestCache;
  const absUrl = toAbsoluteUrl(MANIFEST_URL);
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    try {
      const resp = await fetchWithTimeout(
        forceFresh ? `${absUrl}?t=${Date.now()}` : absUrl,
        { cache: forceFresh ? "no-store" : "default", headers: { "X-Scrub-Offline": "1" } },
        MANIFEST_TIMEOUT_MS
      );
      if (resp.ok) {
        manifestCache = (await resp.json()) as ExtendedManifest;
        return manifestCache;
      }
    } catch {
      // try cache fallback
    }
  }
  if (typeof caches !== "undefined") {
    try {
      const cached = await caches.match(absUrl);
      if (cached) {
        manifestCache = (await cached.json()) as ExtendedManifest;
        return manifestCache;
      }
    } catch {
      // ignore
    }
  }
  return manifestCache;
}

export async function inspectOfflineStatus(): Promise<{
  supported: boolean;
  manifest: ExtendedManifest | null;
  categories: OfflineCategoryStatus[];
  hasAnyCached: boolean;
  isAllComplete: boolean;
  isOutdated: boolean;
}> {
  if (typeof caches === "undefined") {
    return { supported: false, manifest: null, categories: [], hasAnyCached: false, isAllComplete: false, isOutdated: false };
  }
  const manifest = await loadOfflineManifest(false);
  if (!manifest) {
    return { supported: true, manifest: null, categories: [], hasAnyCached: false, isAllComplete: false, isOutdated: false };
  }
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const keys = await cache.keys();
  const keySet = new Set(keys.map((r) => r.url));
  const meta = readMeta();
  const isOutdated = Boolean(meta?.version && manifest.version && meta.version !== manifest.version);

  const categories: OfflineCategoryStatus[] = OFFLINE_CATEGORIES.map((c) => {
    const items = buildOfflineCategoryItems(manifest, c.id);
    let hit = 0;
    for (const it of items) {
      if (keySet.has(toAbsoluteUrl(it.url))) hit += 1;
    }
    const catBundles = Array.isArray(manifest.bundles)
      ? manifest.bundles.filter((b) => Array.isArray(b.cats) && b.cats.includes(c.id))
      : [];
    const rawBytes = sumBytes(items);
    const wireBytes = catBundles.length ? catBundles.reduce((s, b) => s + (Number(b.size) || 0), 0) : rawBytes;
    const isComplete = items.length > 0 && hit >= items.length;
    return {
      meta: c,
      total: items.length,
      cached: hit,
      bytes: Math.min(rawBytes, wireBytes),
      isComplete,
      isPartial: hit > 0 && hit < items.length,
      isOutdated: isComplete && isOutdated
    };
  });

  const allCat = categories.find((c) => c.meta.id === "all");
  return {
    supported: true,
    manifest,
    categories,
    hasAnyCached: keySet.size > 0,
    isAllComplete: Boolean(allCat?.isComplete),
    isOutdated
  };
}

export function cancelOfflineDownload(): void {
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
}

export async function clearOfflinePack(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  cancelOfflineDownload();
  await caches.delete(OFFLINE_CACHE_NAME);
  clearMeta();
  showToast("کش آفلاین پاک شد");
  return true;
}

async function gunzipIfNeeded(resp: Response, isGzip: boolean): Promise<ArrayBuffer> {
  if (!isGzip) return resp.arrayBuffer();
  const Decomp = (globalThis as unknown as { DecompressionStream?: new (fmt: string) => TransformStream }).DecompressionStream;
  if (typeof Decomp === "function" && resp.body) {
    const stream = resp.body.pipeThrough(new Decomp("gzip"));
    return new Response(stream).arrayBuffer();
  }
  return resp.arrayBuffer();
}

export async function downloadOfflineCategory(
  categoryId: OfflineCategoryKey,
  onProgress: (done: number, total: number, label: string) => void
): Promise<{ ok: boolean; cancelled?: boolean; failed: number }> {
  if (typeof caches === "undefined") {
    showToast("مرورگر از ذخیره آفلاین پشتیبانی نمی‌کند");
    return { ok: false, failed: 0 };
  }
  const manifest = await loadOfflineManifest(true);
  if (!manifest) {
    showToast("دریافت فهرست فایل‌های آفلاین انجام نشد");
    return { ok: false, failed: 0 };
  }

  // Abort any prior in-flight offline download before overwriting the controller handle
  if (activeController) {
    try {
      activeController.abort();
    } catch {
      // ignore
    }
  }
  const ctrl = new AbortController();
  activeController = ctrl;

  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const existingKeys = new Set((await cache.keys()).map((r) => r.url));
  const prevMeta = readMeta() || {};
  const savedHashes: Record<string, string> = { ...(prevMeta.hashes || {}) };
  const versionChanged = Boolean(prevMeta.version && prevMeta.version !== manifest.version);

  const targets = buildOfflineCategoryItems(manifest, categoryId);
  const queue = selectOfflineQueue(targets, existingKeys, savedHashes, versionChanged, toAbsoluteUrl);

  if (!queue.length) {
    writeMeta({ version: manifest.version, updatedAt: new Date().toISOString(), hashes: savedHashes });
    activeController = null;
    showToast("این بخش کاملاً آماده آفلاین است");
    return { ok: true, failed: 0 };
  }

  const catMeta = OFFLINE_CATEGORIES.find((c) => c.id === categoryId);
  const prefix = catMeta ? `${catMeta.title} · ` : "";
  const neededSet = new Set(queue.map((it) => it.url));
  let done = 0;
  let failed = 0;
  const total = queue.length;
  publishDownloadState({ busyKey: categoryId, done: 0, total, label: `${prefix}در حال آماده‌سازی...` });

  try {
    // Prefer fast .scrubpack bundles for fresh/large downloads; skip multi-MB bundles for tiny deltas
    const useBundles = queue.length >= 25 || existingKeys.size === 0;
    const bundles = useBundles
      ? (manifest.bundles || []).filter((b) => Array.isArray(b.cats) && b.cats.includes(categoryId))
      : [];
    const Decomp = (globalThis as unknown as { DecompressionStream?: unknown }).DecompressionStream;
    for (const bundle of bundles) {
      if (ctrl.signal.aborted) break;
      if (bundle.gzip && !Decomp) continue;
      try {
        const msg = `${prefix}دریافت بسته فشرده...`;
        publishDownloadState({ done, total, label: msg });
        onProgress(done, total, msg);
        // Keep timeout active through full body read + gunzip so stalled downloads abort cleanly
        const buf = await fetchBundleBufferWithTimeout(
          toAbsoluteUrl(bundle.url),
          Boolean(bundle.gzip),
          60000,
          ctrl.signal
        );
        if (!buf) continue;
        const entries = parseScrubpackBuffer(buf);
        for (const entry of entries) {
          if (!neededSet.has(entry.url)) continue;
          const copy = new Uint8Array(entry.bytes);
          await cache.put(
            toAbsoluteUrl(entry.url),
            new Response(copy, { headers: { "Content-Type": entry.mime } })
          );
          if (entry.hash) savedHashes[entry.url] = entry.hash;
          neededSet.delete(entry.url);
          done += 1;
        }
        const msgAfter = `${prefix}${done} از ${total} فایل`;
        publishDownloadState({ done, total, label: msgAfter });
        onProgress(done, total, msgAfter);
      } catch {
        // fallback to individual files for remaining items
      }
    }

    // Download any remaining delta files in small batches
    const remaining = queue.filter((it) => neededSet.has(it.url));
    for (let i = 0; i < remaining.length; i += BATCH_SIZE) {
      if (ctrl.signal.aborted) break;
      const batch = remaining.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const abs = toAbsoluteUrl(item.url);
            const resp = await fetchWithTimeout(abs, { headers: { "X-Scrub-Offline": "1" } }, FILE_TIMEOUT_MS, ctrl.signal);
            if (!resp.ok) {
              failed += 1;
              return;
            }
            await cache.put(abs, resp);
            if (item.hash) savedHashes[item.url] = item.hash;
            done += 1;
          } catch {
            if (!ctrl.signal.aborted) failed += 1;
          }
        })
      );
      const msg = `${prefix}${done} از ${total} فایل`;
      publishDownloadState({ done, total, label: msg });
      onProgress(done, total, msg);
    }

    if (ctrl.signal.aborted) {
      writeMeta({ version: prevMeta.version, updatedAt: new Date().toISOString(), hashes: savedHashes });
      showToast("دانلود متوقف شد");
      return { ok: false, cancelled: true, failed };
    }

    writeMeta({
      version: failed === 0 ? manifest.version : prevMeta.version,
      updatedAt: new Date().toISOString(),
      hashes: savedHashes
    });
    if (failed === 0) showToast("بسته آفلاین آماده است");
    else showToast(`${failed} فایل دریافت نشد؛ دوباره امتحان کنید`);
    return { ok: failed === 0, failed };
  } finally {
    if (activeController === ctrl) {
      activeController = null;
      publishDownloadState({ busyKey: null, done: 0, total: 0, label: "" });
    }
  }
}

export async function getStorageEstimate(): Promise<{ usageBytes: number; quotaBytes: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usageBytes: Number(est.usage) || 0,
      quotaBytes: Number(est.quota) || 0
    };
  } catch {
    return null;
  }
}

export function buildCourseOfflineItems(
  manifest: OfflineManifest | null | undefined,
  courseId: string
): OfflineManifestItem[] {
  if (!manifest || !courseId) return [];
  const prefix = `./data/courses/${courseId}/`;
  const imgPrefix = `./images/courses/${courseId}/`;
  const data = (Array.isArray(manifest.data) ? manifest.data : []).filter(
    (f) => f.url.startsWith(prefix) && !f.url.includes("/q/")
  );
  const imgs = (Array.isArray(manifest.images) ? manifest.images : []).filter((f) =>
    f.url.startsWith(imgPrefix)
  );
  const seen = new Set<string>();
  const out: OfflineManifestItem[] = [];
  for (const item of [...data, ...imgs]) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push(item);
  }
  return out;
}

export async function inspectCourseOfflineCounts(courseIds: readonly string[]): Promise<Record<string, { cached: number; total: number; bytes: number }>> {
  const out: Record<string, { cached: number; total: number; bytes: number }> = {};
  if (typeof caches === "undefined") return out;
  const manifest = await loadOfflineManifest(false);
  if (!manifest) return out;
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const keys = new Set((await cache.keys()).map((r) => r.url));
  for (const cid of courseIds) {
    const items = buildCourseOfflineItems(manifest, cid);
    let cached = 0;
    for (const it of items) {
      if (keys.has(toAbsoluteUrl(it.url))) cached += 1;
    }
    out[cid] = { cached, total: items.length, bytes: sumBytes(items) };
  }
  return out;
}

export async function downloadOfflineCourse(
  courseId: string,
  courseTitle: string,
  onProgress: (done: number, total: number, label: string) => void
): Promise<{ ok: boolean; cancelled?: boolean; failed: number }> {
  if (typeof caches === "undefined") {
    showToast("مرورگر از ذخیره آفلاین پشتیبانی نمی‌کند");
    return { ok: false, failed: 0 };
  }
  const manifest = await loadOfflineManifest(true);
  if (!manifest) {
    showToast("دریافت فهرست فایل‌های آفلاین انجام نشد");
    return { ok: false, failed: 0 };
  }
  // Abort any prior in-flight offline download before overwriting the controller handle
  if (activeController) {
    try {
      activeController.abort();
    } catch {
      // ignore
    }
  }
  const ctrl = new AbortController();
  activeController = ctrl;
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const existingKeys = new Set((await cache.keys()).map((r) => r.url));
  const prevMeta = readMeta() || {};
  const savedHashes: Record<string, string> = { ...(prevMeta.hashes || {}) };
  const versionChanged = Boolean(prevMeta.version && prevMeta.version !== manifest.version);
  const targets = buildCourseOfflineItems(manifest, courseId);
  const queue = selectOfflineQueue(targets, existingKeys, savedHashes, versionChanged, toAbsoluteUrl);

  if (!queue.length) {
    activeController = null;
    showToast(`${courseTitle} آماده آفلاین است`);
    return { ok: true, failed: 0 };
  }

  let done = 0;
  let failed = 0;
  const total = queue.length;
  publishDownloadState({ busyKey: `course:${courseId}`, done: 0, total, label: `آماده‌سازی ${courseTitle}...` });
  try {
    for (let i = 0; i < queue.length; i += BATCH_SIZE) {
      if (ctrl.signal.aborted) break;
      const batch = queue.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const abs = toAbsoluteUrl(item.url);
            const resp = await fetchWithTimeout(abs, { headers: { "X-Scrub-Offline": "1" } }, FILE_TIMEOUT_MS, ctrl.signal);
            if (!resp.ok) {
              failed += 1;
              return;
            }
            await cache.put(abs, resp);
            if (item.hash) savedHashes[item.url] = item.hash;
            done += 1;
          } catch {
            if (!ctrl.signal.aborted) failed += 1;
          }
        })
      );
      const msg = `${courseTitle} · ${done} از ${total} فایل`;
      publishDownloadState({ done, total, label: msg });
      onProgress(done, total, msg);
    }
    writeMeta({ version: prevMeta.version, updatedAt: new Date().toISOString(), hashes: savedHashes });
    if (ctrl.signal.aborted) {
      showToast("دانلود متوقف شد");
      return { ok: false, cancelled: true, failed };
    }
    if (failed === 0) showToast(`${courseTitle} برای مطالعه آفلاین آماده شد`);
    else showToast(`${failed} فایل از ${courseTitle} دریافت نشد`);
    return { ok: failed === 0, failed };
  } finally {
    if (activeController === ctrl) {
      activeController = null;
      publishDownloadState({ busyKey: null, done: 0, total: 0, label: "" });
    }
  }
}
