/* Offline Pack: modular category downloads (M.D, Quiz, Lessons, All) for zero-internet use */
import { OFFLINE_CACHE_NAME } from "./constants.js";
import { openModalFrom } from "./motion.js";
import { Ico, showToast } from "./utils.js";

const MANIFEST_URL = "offline-manifest.json";
const BATCH_SIZE = 12;
const FILE_TIMEOUT_MS = 20000;
const MANIFEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 2;
const META_KEY = "scrub_offline_pack_meta";

let manifestCache = null;
let isDownloading = false;
let activeCategory = "";
let activeController = null;
let modalBound = false;

const CATEGORIES = [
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

function formatMB(bytes) {
  return `${(Math.max(0, Number(bytes) || 0) / 1048576).toFixed(1)} MB`;
}

function sumBytes(items) {
  return items.reduce((s, it) => s + (Number(it.size) || 0), 0);
}

function getEls() {
  return {
    box: document.getElementById("offlinePackBox"),
    badge: document.getElementById("offlinePackBadge"),
    status: document.getElementById("offlinePackStatus"),
    btnOpen: document.getElementById("btnOpenOfflineModal"),
    btnClear: document.getElementById("btnOfflineClear"),
    modal: document.getElementById("offlineModal"),
    btnClose: document.getElementById("btnCloseOfflineModal"),
    catList: document.getElementById("offlineCategoryList"),
    modalProgressWrap: document.getElementById("offlineModalProgressWrap"),
    modalProgressBar: document.getElementById("offlineModalProgressBar"),
    modalProgressLabel: document.getElementById("offlineModalProgressLabel"),
    btnModalCancel: document.getElementById("btnOfflineModalCancel"),
    btnModalClear: document.getElementById("btnOfflineModalClear")
  };
}

function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || "null");
  } catch (_) {
    return null;
  }
}

function writeMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch (_) {}
}

function clearMeta() {
  try {
    localStorage.removeItem(META_KEY);
  } catch (_) {}
}

function isMutableContentUrl(url) {
  return (
    url === "./data/index.json" ||
    url.includes("/courses/") ||
    url.startsWith("./data/search/")
  );
}

/**
 * Computes the minimal delta queue using per-file hashes when available.
 * Unchanged files already present in Cache Storage are never re-downloaded.
 */
export function selectOfflineQueue(targets, existingKeySet, savedHashes = {}, versionChanged = false, resolveUrl = (u) => u) {
  const hasHashMap = Boolean(savedHashes && typeof savedHashes === "object" && Object.keys(savedHashes).length > 0);
  return (targets || []).filter((item) => {
    const abs = resolveUrl(item.url);
    if (!existingKeySet.has(abs)) return true;
    if (item.hash && savedHashes && savedHashes[item.url]) {
      return savedHashes[item.url] !== item.hash;
    }
    if (item.hash && hasHashMap) {
      // File exists in cache but hash wasn't recorded yet; only re-fetch mutable content on version change
      return versionChanged && isMutableContentUrl(item.url);
    }
    return versionChanged && isMutableContentUrl(item.url);
  });
}

async function fetchWithTimeout(url, opts = {}, timeoutMs = FILE_TIMEOUT_MS, parentSignal = null) {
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

async function loadManifest(forceFresh = false) {
  if (manifestCache && !forceFresh) return manifestCache;
  const absUrl = toAbsoluteUrl(MANIFEST_URL);
  if (navigator.onLine !== false) {
    try {
      const resp = await fetchWithTimeout(
        forceFresh ? `${absUrl}?t=${Date.now()}` : absUrl,
        {
          cache: forceFresh ? "no-store" : "default",
          headers: { "X-Scrub-Offline": "1" }
        },
        MANIFEST_TIMEOUT_MS
      );
      if (resp && resp.ok) {
        manifestCache = await resp.json();
        return manifestCache;
      }
    } catch (_) {}
  }
  if (typeof caches !== "undefined") {
    try {
      const cached = await caches.match(absUrl);
      if (cached) {
        manifestCache = await cached.json();
        return manifestCache;
      }
    } catch (_) {}
  }
  return manifestCache;
}

function toAbsoluteUrl(relUrl) {
  const base = new URL("./", location.href);
  return new URL(relUrl, base).toString();
}

export function buildOfflineCategoryItems(manifest, categoryId) {
  if (!manifest) return [];
  const data = Array.isArray(manifest.data) ? manifest.data : [];
  const images = Array.isArray(manifest.images) ? manifest.images : [];
  const quizImgSet = new Set(Array.isArray(manifest.quizImages) ? manifest.quizImages : []);
  const lessonImgSet = new Set(Array.isArray(manifest.lessonImages) ? manifest.lessonImages : []);

  const dedupe = (arr) => {
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      if (!item || !item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
    }
    return out;
  };

  if (categoryId === "md") {
    const mdData = data.filter((f) =>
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
    const qData = data.filter((f) =>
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
    const lData = data.filter((f) =>
      (f.url.startsWith("./data/courses/") &&
        (f.url.includes("/chapters/") || f.url.endsWith("/course_index.json") || f.url.endsWith("/chart_index.json"))) ||
      f.url === "./data/search/meta.json" ||
      f.url.startsWith("./data/search/d/l_") ||
      f.url.startsWith("./data/search/s/")
    );
    const lImgs = images.filter((f) => lessonImgSet.has(f.url));
    return dedupe([...lData, ...lImgs]);
  }

  // "all" skips redundant q/*.json slices because questions.json is already cached for full offline playback
  const allData = data.filter((f) => !(f.url.startsWith("./data/courses/") && f.url.includes("/q/")));
  return dedupe([...allData, ...images]);
}

async function getCachedKeySet(cache) {
  const keys = await cache.keys();
  return new Set(keys.map((req) => req.url));
}

function countHits(keySet, items) {
  let hit = 0;
  for (const item of items) {
    if (keySet.has(toAbsoluteUrl(item.url))) hit += 1;
  }
  return hit;
}

function updateProgressUI(done = 0, total = 0, label = "") {
  const els = getEls();
  if (els.modalProgressBar) {
    const ratio = total > 0 ? Math.min(1, done / total) : 0;
    els.modalProgressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }
  if (els.modalProgressLabel) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const catMeta = CATEGORIES.find((c) => c.id === activeCategory);
    const prefix = catMeta ? `${catMeta.title} · ` : "";
    els.modalProgressLabel.textContent = label || `${prefix}${done} از ${total} فایل (${pct}٪)`;
  }
}

function setBusyUI(busy, done = 0, total = 0, label = "") {
  const els = getEls();
  if (els.modalProgressWrap) els.modalProgressWrap.hidden = !busy;
  if (els.btnModalCancel) els.btnModalCancel.hidden = !busy;
  if (els.btnModalClear) els.btnModalClear.disabled = busy;
  if (els.btnClear) els.btnClear.disabled = busy;
  if (els.catList) {
    els.catList.querySelectorAll("[data-offline-cat]").forEach((b) => {
      b.disabled = busy;
      b.classList.toggle("is-downloading", busy && b.dataset.offlineCat === activeCategory);
    });
  }
  if (busy) updateProgressUI(done, total, label);
}

function renderModalCategories(manifest, keySet, isOutdated) {
  const els = getEls();
  if (!els.catList || !manifest) return;

  els.catList.innerHTML = CATEGORIES.map((cat) => {
    const items = buildOfflineCategoryItems(manifest, cat.id);
    const hit = countHits(keySet, items);
    const total = items.length;
    const catBundles = Array.isArray(manifest.bundles)
      ? manifest.bundles.filter((b) => Array.isArray(b.cats) && b.cats.includes(cat.id))
      : [];
    const rawBytes = sumBytes(items);
    const wireBytes = catBundles.length > 0 ? catBundles.reduce((s, b) => s + (Number(b.size) || 0), 0) : rawBytes;
    const sizeStr = formatMB(Math.min(rawBytes, wireBytes));
    const isComplete = total > 0 && hit >= total;
    const isPartial = hit > 0 && hit < total;
    const statusLabel = isComplete
      ? (isOutdated ? "آپدیت دارد" : "آماده آفلاین")
      : (isPartial ? `${hit}/${total} دریافت شده` : "دانلود نشده");
    const statusCls = isComplete ? (isOutdated ? "is-warn" : "is-ready") : (isPartial ? "is-warn" : "");

    return `
      <button type="button" class="offline-cat-card ${cat.accent} ${isComplete && !isOutdated ? "is-complete" : ""}" data-offline-cat="${cat.id}" ${isDownloading ? "disabled" : ""}>
        <span class="offline-cat-ico" aria-hidden="true">${Ico(cat.ico)}</span>
        <span class="offline-cat-body">
          <span class="offline-cat-top">
            <span class="offline-cat-title">${cat.title}</span>
            <span class="offline-pack-badge ${statusCls}">${statusLabel}</span>
          </span>
          <span class="offline-cat-desc">${cat.desc}</span>
          <span class="offline-cat-meta">
            <bdi dir="ltr">${sizeStr}</bdi>
            <span>·</span>
            <span><bdi dir="ltr">${total}</bdi> فایل</span>
          </span>
        </span>
      </button>
    `;
  }).join("");

  els.catList.querySelectorAll("[data-offline-cat]").forEach((btn) => {
    btn.onclick = () => downloadOfflineCategory(btn.dataset.offlineCat);
  });
}

function bindModalChromeOnce() {
  if (modalBound) return;
  const els = getEls();
  if (!els.modal) return;
  modalBound = true;
  if (els.btnClose) {
    els.btnClose.onclick = () => els.modal.classList.remove("open");
  }
  els.modal.onclick = (e) => {
    if (e.target === els.modal) els.modal.classList.remove("open");
  };
  if (els.btnModalCancel) {
    els.btnModalCancel.onclick = () => {
      if (activeController) activeController.abort();
    };
  }
  if (els.btnModalClear) {
    els.btnModalClear.onclick = () => clearOfflinePack();
  }
}

export async function refreshOfflinePackUI() {
  const els = getEls();
  if (!els.box && !els.modal) return;

  if (typeof caches === "undefined") {
    if (els.badge) {
      els.badge.textContent = "ناموجود";
      els.badge.className = "offline-pack-badge";
    }
    if (els.status) els.status.textContent = "مرورگر فعلی از ذخیره آفلاین پشتیبانی نمی‌کند.";
    if (els.btnOpen) els.btnOpen.disabled = true;
    if (els.btnClear) els.btnClear.hidden = true;
    return;
  }

  if (isDownloading) return;

  const manifest = await loadManifest(false);
  if (!manifest) {
    if (els.badge) {
      els.badge.textContent = "خطا";
      els.badge.className = "offline-pack-badge is-warn";
    }
    if (els.status) els.status.textContent = "دریافت فهرست فایل‌های آفلاین انجام نشد.";
    if (els.catList) {
      els.catList.innerHTML = `<div class="card empty-state" style="padding:16px;text-align:center;">
        <div style="margin-bottom:8px;font-weight:600;">دریافت فهرست فایل‌های آفلاین انجام نشد</div>
        <button type="button" class="btn btn-sm btn-primary" id="btnOfflineRetryManifest">تلاش مجدد</button>
      </div>`;
      const retryBtn = document.getElementById("btnOfflineRetryManifest");
      if (retryBtn) retryBtn.onclick = () => refreshOfflinePackUI();
    }
    return;
  }

  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const keySet = await getCachedKeySet(cache);
  const meta = readMeta();
  const allItems = buildOfflineCategoryItems(manifest, "all");
  const allHit = countHits(keySet, allItems);
  const quizItems = buildOfflineCategoryItems(manifest, "quiz");
  const lessonItems = buildOfflineCategoryItems(manifest, "lessons");
  const mdItems = buildOfflineCategoryItems(manifest, "md");
  const quizDone = quizItems.length > 0 && countHits(keySet, quizItems) >= quizItems.length;
  const lessonsDone = lessonItems.length > 0 && countHits(keySet, lessonItems) >= lessonItems.length;
  const mdDone = mdItems.length > 0 && countHits(keySet, mdItems) >= mdItems.length;
  const allDone = allItems.length > 0 && allHit >= allItems.length;
  const isOutdated = Boolean(meta && meta.version && meta.version !== manifest.version && allHit > 0);

  if (els.btnClear) els.btnClear.hidden = allHit === 0;
  if (els.btnModalClear) els.btnModalClear.hidden = allHit === 0;

  const readyParts = [];
  if (mdDone) readyParts.push("M.D");
  if (quizDone) readyParts.push("تست‌ها");
  if (lessonsDone) readyParts.push("درسنامه‌ها");

  if (allDone) {
    if (els.badge) {
      els.badge.textContent = isOutdated ? "آپدیت دارد" : "آفلاین کامل";
      els.badge.className = `offline-pack-badge ${isOutdated ? "is-warn" : "is-ready"}`;
    }
    if (els.status) {
      els.status.textContent = `همه بخش‌ها ذخیره شده‌اند (${formatMB(sumBytes(allItems))})`;
    }
  } else if (readyParts.length > 0) {
    if (els.badge) {
      els.badge.textContent = isOutdated ? "آپدیت دارد" : "آماده جزئی";
      els.badge.className = `offline-pack-badge ${isOutdated ? "is-warn" : "is-ready"}`;
    }
    if (els.status) {
      els.status.textContent = `بخش‌های آماده: ${readyParts.join(" · ")}`;
    }
  } else if (allHit > 0) {
    if (els.badge) {
      els.badge.textContent = "ناقص";
      els.badge.className = "offline-pack-badge is-warn";
    }
    if (els.status) {
      els.status.textContent = `${allHit} از ${allItems.length} فایل ذخیره شده`;
    }
  } else {
    if (els.badge) {
      els.badge.textContent = "ذخیره نشده";
      els.badge.className = "offline-pack-badge";
    }
    if (els.status) {
      els.status.textContent = "بخش دلخواه (M.D، تست‌ها، درسنامه‌ها یا همه) را برای مطالعه بدون اینترنت دانلود کنید.";
    }
  }

  renderModalCategories(manifest, keySet, isOutdated);
}

export async function openOfflineModal(triggerEl = null) {
  bindModalChromeOnce();
  const els = getEls();
  if (!els.modal) return;
  openModalFrom(els.modal, triggerEl);
  await refreshOfflinePackUI();
}

/**
 * Parses a raw SPK1 binary .scrubpack buffer into entry descriptors and a zero-copy payload view.
 * Format: "SPK1" (4B) + headerLen uint32 LE (4B) + JSON [[url, mime, offset, length, hash], ...] + raw bytes.
 */
export function parseScrubpackBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.byteLength < 8) throw new Error("Invalid scrubpack: truncated header");
  if (bytes[0] !== 0x53 || bytes[1] !== 0x50 || bytes[2] !== 0x4b || bytes[3] !== 0x31) {
    throw new Error("Invalid scrubpack: bad magic");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(4, true);
  const payloadStart = 8 + headerLen;
  if (payloadStart > bytes.byteLength) throw new Error("Invalid scrubpack: header overflow");
  const headerJson = new TextDecoder("utf-8").decode(bytes.subarray(8, payloadStart));
  const rawEntries = JSON.parse(headerJson);
  const entries = rawEntries.map(([url, mime, offset, length, hash]) => ({
    url,
    mime,
    hash,
    data: bytes.subarray(payloadStart + offset, payloadStart + offset + length)
  }));
  return entries;
}

async function fetchAndUnpackBundle(bundle, cache, savedHashes, signal) {
  if (bundle.gzip && typeof DecompressionStream !== "function") return null;
  const reqUrl = toAbsoluteUrl(bundle.url);
  const resp = await fetchWithTimeout(
    reqUrl,
    { cache: "default", headers: { "X-Scrub-Offline": "1" } },
    Math.max(FILE_TIMEOUT_MS, 60000),
    signal
  );
  if (!resp || !resp.ok || resp.status !== 200) return null;
  let arrBuf;
  if (bundle.gzip) {
    const decompressed = resp.body.pipeThrough(new DecompressionStream("gzip"));
    arrBuf = await new Response(decompressed).arrayBuffer();
  } else {
    arrBuf = await resp.arrayBuffer();
  }
  const entries = parseScrubpackBuffer(arrBuf);
  const unpackedUrls = new Set();
  for (let i = 0; i < entries.length; i += 1) {
    if (signal.aborted) break;
    const ent = entries[i];
    const abs = toAbsoluteUrl(ent.url);
    await cache.put(abs, new Response(ent.data, {
      status: 200,
      headers: { "Content-Type": ent.mime || "application/octet-stream" }
    }));
    if (ent.hash) savedHashes[ent.url] = ent.hash;
    unpackedUrls.add(ent.url);
  }
  return unpackedUrls;
}

export async function downloadOfflineCategory(categoryId = "all") {
  if (isDownloading) return;
  if (typeof caches === "undefined") {
    showToast("مرورگر از ذخیره آفلاین پشتیبانی نمی‌کند");
    return;
  }
  if (navigator.onLine === false) {
    showToast("برای دانلود نسخه آفلاین ابتدا به اینترنت متصل شوید");
    return;
  }

  isDownloading = true;
  activeCategory = categoryId;
  activeController = new AbortController();
  const { signal } = activeController;

  try {
    setBusyUI(true, 0, 1, "در حال بررسی فهرست فایل‌ها...");
    const manifest = await loadManifest(true);
    if (!manifest) {
      showToast("دریافت فهرست فایل‌ها ناموفق بود");
      return;
    }

    const targets = buildOfflineCategoryItems(manifest, categoryId);
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const existing = await getCachedKeySet(cache);
    const meta = readMeta();
    const versionChanged = Boolean(!meta || meta.version !== manifest.version);
    const savedHashes = meta && meta.hashes && typeof meta.hashes === "object" ? { ...meta.hashes } : {};

    const queue = selectOfflineQueue(targets, existing, savedHashes, versionChanged, toAbsoluteUrl);

    const catMeta = CATEGORIES.find((c) => c.id === categoryId);
    const catTitle = catMeta ? catMeta.title.replace(/^دانلود\s+/, "") : "بسته آفلاین";

    if (queue.length === 0) {
      // Backfill hashes for already-cached files so future updates are true deltas
      for (const it of targets) {
        if (it.hash && !savedHashes[it.url]) savedHashes[it.url] = it.hash;
      }
      writeMeta({ version: manifest.version, lastCategory: categoryId, savedAt: Date.now(), hashes: savedHashes });
      showToast(`${catTitle} از قبل به‌روز است`);
      return;
    }

    let done = targets.length - queue.length;
    const total = targets.length;
    let failed = 0;
    let completedSinceFlush = 0;
    let quotaHit = false;
    let rafPending = false;

    const flushHashes = () => {
      completedSinceFlush = 0;
      writeMeta({ version: manifest.version, lastCategory: categoryId, savedAt: Date.now(), hashes: savedHashes });
    };

    const scheduleProgress = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        updateProgressUI(done, total);
      });
    };

    setBusyUI(true, done, total);

    // Hybrid fast-path: unpack compact .scrubpack bundles on cold/bulk downloads, then delta-patch the rest.
    let activeQueue = queue;
    const bundles = Array.isArray(manifest.bundles)
      ? manifest.bundles.filter((b) => Array.isArray(b.cats) && b.cats.includes(categoryId))
      : [];
    const targetUrlSet = new Set(targets.map((t) => t.url));
    const missingUrlSet = new Set(queue.map((t) => t.url));
    const shouldUseBundles =
      bundles.length > 0 &&
      queue.length >= 25 &&
      (categoryId === "all" || queue.length >= targets.length * 0.35);

    if (shouldUseBundles) {
      const unpackedAll = new Set();
      let bundleQuotaHit = false;
      for (let bi = 0; bi < bundles.length && !signal.aborted && !bundleQuotaHit; bi += 1) {
        const b = bundles[bi];
        updateProgressUI(done, total, `در حال دریافت بسته ${bi + 1} از ${bundles.length}...`);
        try {
          const got = await fetchAndUnpackBundle(b, cache, savedHashes, signal);
          if (got) {
            for (const u of got) {
              if (missingUrlSet.has(u) && targetUrlSet.has(u) && !unpackedAll.has(u)) {
                unpackedAll.add(u);
                done += 1;
              }
            }
            flushHashes();
            updateProgressUI(done, total);
          }
        } catch (err) {
          if (err && err.name === "QuotaExceededError") {
            bundleQuotaHit = true;
            quotaHit = true;
            activeController.abort();
            break;
          }
          // Non-fatal: remaining missing files will fall back to individual delta download below.
        }
      }
      if (unpackedAll.size > 0) {
        activeQueue = queue.filter((it) => !unpackedAll.has(it.url));
      }
    }

    const downloadOne = async (item) => {
      const reqUrl = toAbsoluteUrl(item.url);
      const isHashChanged = Boolean(item.hash && savedHashes[item.url] && savedHashes[item.url] !== item.hash);
      const isMutable = isMutableContentUrl(item.url);
      const reqCache = isHashChanged || (isMutable && versionChanged) ? "reload" : "default";
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
        if (signal.aborted || quotaHit) return;
        try {
          const resp = await fetchWithTimeout(
            reqUrl,
            { cache: reqCache, headers: { "X-Scrub-Offline": "1" } },
            FILE_TIMEOUT_MS,
            signal
          );
          if (resp && resp.ok && resp.status === 200) {
            await cache.put(reqUrl, resp);
            if (item.hash) savedHashes[item.url] = item.hash;
            completedSinceFlush += 1;
            if (completedSinceFlush >= 25) flushHashes();
            return;
          }
          if (resp && resp.status >= 400 && resp.status < 500) break;
        } catch (err) {
          if (err && err.name === "QuotaExceededError") {
            quotaHit = true;
            activeController.abort();
            return;
          }
          if (signal.aborted) return;
        }
        if (attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        }
      }
      failed += 1;
    };

    let cursor = 0;
    const worker = async () => {
      while (cursor < activeQueue.length && !signal.aborted) {
        const idx = cursor++;
        await downloadOne(activeQueue[idx]);
        done += 1;
        scheduleProgress();
      }
    };

    if (activeQueue.length > 0 && !signal.aborted) {
      const workers = Array.from({ length: Math.min(BATCH_SIZE, activeQueue.length) }, () => worker());
      await Promise.all(workers);
    }
    flushHashes();

    if (quotaHit) {
      showToast("فضای ذخیره‌سازی دستگاه پر است");
    } else if (signal.aborted) {
      showToast("دانلود متوقف شد، فایل‌های دریافت‌شده نگه داشته شدند");
    } else if (failed === 0) {
      for (const it of targets) {
        if (it.hash && !savedHashes[it.url]) savedHashes[it.url] = it.hash;
      }
      writeMeta({ version: manifest.version, lastCategory: categoryId, savedAt: Date.now(), hashes: savedHashes });
      showToast(`${catTitle} برای استفاده آفلاین ذخیره شد`);
    } else {
      showToast(`${failed} فایل دریافت نشد، برای تکمیل دوباره بزنید`);
    }
  } finally {
    isDownloading = false;
    activeCategory = "";
    activeController = null;
    setBusyUI(false);
    await refreshOfflinePackUI();
  }
}

export async function clearOfflinePack() {
  if (isDownloading || typeof caches === "undefined") return;
  try {
    await caches.delete(OFFLINE_CACHE_NAME);
    clearMeta();
    showToast("کش نسخه آفلاین پاک شد");
  } catch (_) {
    showToast("پاک‌کردن کش آفلاین انجام نشد");
  }
  await refreshOfflinePackUI();
}

export function bindOfflineControls() {
  bindModalChromeOnce();
  const els = getEls();
  if (!els.box) return;
  if (els.btnOpen) els.btnOpen.onclick = (e) => openOfflineModal(e.currentTarget);
  if (els.btnClear) els.btnClear.onclick = () => clearOfflinePack();
}
