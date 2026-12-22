/* Offline Pack: download, inspect, update & clear full study content for zero-internet use */
import { OFFLINE_CACHE_NAME } from "./constants.js";
import { showToast } from "./utils.js";

const MANIFEST_URL = "offline-manifest.json";
const BATCH_SIZE = 6;
const META_KEY = "scrub_offline_pack_meta";

let manifestCache = null;
let isDownloading = false;
let activeController = null;

function formatMB(bytes) {
  return `${(Math.max(0, Number(bytes) || 0) / 1048576).toFixed(1)} MB`;
}

function getEls() {
  return {
    box: document.getElementById("offlinePackBox"),
    badge: document.getElementById("offlinePackBadge"),
    status: document.getElementById("offlinePackStatus"),
    progressWrap: document.getElementById("offlineProgressWrap"),
    progressBar: document.getElementById("offlineProgressBar"),
    progressLabel: document.getElementById("offlineProgressLabel"),
    btnText: document.getElementById("btnOfflineText"),
    btnFull: document.getElementById("btnOfflineFull"),
    btnCancel: document.getElementById("btnOfflineCancel"),
    btnClear: document.getElementById("btnOfflineClear")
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
    url.includes("/courses/")
  );
}

async function loadManifest(forceFresh = false) {
  if (manifestCache && !forceFresh) return manifestCache;
  const opts = forceFresh && navigator.onLine !== false ? { cache: "no-store" } : undefined;
  try {
    const resp = await fetch(MANIFEST_URL, opts);
    if (!resp.ok) return manifestCache;
    manifestCache = await resp.json();
    return manifestCache;
  } catch (_) {
    return manifestCache;
  }
}

function toAbsoluteUrl(relUrl) {
  return new URL(relUrl, location.href).toString();
}

async function countCached(cache, items) {
  const keys = await cache.keys();
  const keySet = new Set(keys.map((req) => req.url));
  let hit = 0;
  for (const item of items) {
    if (keySet.has(toAbsoluteUrl(item.url))) hit += 1;
  }
  return { hit, keySet };
}

function setBusyUI(busy, done = 0, total = 0, label = "") {
  const els = getEls();
  if (!els.box) return;
  if (els.btnText) els.btnText.disabled = busy;
  if (els.btnFull) els.btnFull.disabled = busy;
  if (els.btnClear) els.btnClear.disabled = busy;
  if (els.btnCancel) els.btnCancel.hidden = !busy;
  if (els.progressWrap) els.progressWrap.hidden = !busy;
  if (busy && els.progressBar) {
    const ratio = total > 0 ? Math.min(1, done / total) : 0;
    els.progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }
  if (busy && els.progressLabel) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    els.progressLabel.textContent = label || `${done} از ${total} فایل (${pct}٪)`;
  }
}

export async function refreshOfflinePackUI() {
  const els = getEls();
  if (!els.box) return;

  if (typeof caches === "undefined") {
    if (els.badge) {
      els.badge.textContent = "ناموجود";
      els.badge.className = "offline-pack-badge";
    }
    if (els.status) els.status.textContent = "مرورگر فعلی از ذخیره آفلاین پشتیبانی نمی‌کند.";
    if (els.btnText) els.btnText.disabled = true;
    if (els.btnFull) els.btnFull.disabled = true;
    if (els.btnClear) els.btnClear.hidden = true;
    return;
  }

  if (isDownloading) return;

  const manifest = await loadManifest(false);
  if (!manifest) {
    if (els.status) els.status.textContent = "دریافت فهرست فایل‌های آفلاین انجام نشد.";
    return;
  }

  const dataTotal = manifest.data.length;
  const imgTotal = manifest.images.length;
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const { hit: dataHit } = await countCached(cache, manifest.data);
  const { hit: imgHit } = await countCached(cache, manifest.images);
  const totalHit = dataHit + imgHit;

  const dataSize = formatMB(manifest.dataBytes);
  const fullSize = formatMB(manifest.dataBytes + manifest.imagesBytes);
  const meta = readMeta();
  const isOutdated = Boolean(meta && meta.version && meta.version !== manifest.version && dataHit > 0);

  if (els.btnText) {
    els.btnText.textContent = dataHit >= dataTotal && !isOutdated
      ? `بروزرسانی متن (${dataSize})`
      : `متن و تست (${dataSize})`;
  }
  if (els.btnFull) {
    els.btnFull.textContent = imgHit >= imgTotal && dataHit >= dataTotal && !isOutdated
      ? `بروزرسانی کامل (${fullSize})`
      : `کامل با تصاویر (${fullSize})`;
  }
  if (els.btnClear) els.btnClear.hidden = totalHit === 0;

  if (dataHit >= dataTotal && imgHit >= imgTotal) {
    if (els.badge) {
      els.badge.textContent = isOutdated ? "آپدیت دارد" : "آفلاین کامل";
      els.badge.className = `offline-pack-badge ${isOutdated ? "is-warn" : "is-ready"}`;
    }
    if (els.status) {
      els.status.textContent = `${dataHit}/${dataTotal} متن · ${imgHit}/${imgTotal} تصویر ذخیره شده (${fullSize})`;
    }
  } else if (dataHit >= dataTotal) {
    if (els.badge) {
      els.badge.textContent = isOutdated ? "آپدیت دارد" : "متن آماده";
      els.badge.className = `offline-pack-badge ${isOutdated ? "is-warn" : "is-ready"}`;
    }
    if (els.status) {
      els.status.textContent = imgHit > 0
        ? `${dataHit}/${dataTotal} متن · ${imgHit}/${imgTotal} تصویر ذخیره شده`
        : `همه ${dataTotal} فایل متنی و تست ذخیره شده (${dataSize})`;
    }
  } else if (totalHit > 0) {
    if (els.badge) {
      els.badge.textContent = "ناقص";
      els.badge.className = "offline-pack-badge is-warn";
    }
    if (els.status) {
      els.status.textContent = `${dataHit}/${dataTotal} متن · ${imgHit}/${imgTotal} تصویر ذخیره شده`;
    }
  } else {
    if (els.badge) {
      els.badge.textContent = "ذخیره نشده";
      els.badge.className = "offline-pack-badge";
    }
    if (els.status) {
      els.status.textContent = `برای قطعی اینترنت، کل محتوا را یک‌بار ذخیره کنید (${dataSize} یا ${fullSize}).`;
    }
  }
}

export async function downloadOfflinePack(includeImages = false) {
  if (isDownloading) return;
  if (typeof caches === "undefined") {
    showToast("مرورگر از ذخیره آفلاین پشتیبانی نمی‌کند");
    return;
  }
  if (navigator.onLine === false) {
    showToast("برای دانلود بسته آفلاین ابتدا به اینترنت متصل شوید");
    return;
  }

  isDownloading = true;
  activeController = new AbortController();
  const { signal } = activeController;

  try {
    setBusyUI(true, 0, 1, "در حال بررسی فهرست فایل‌ها...");
    const manifest = await loadManifest(true);
    if (!manifest) {
      showToast("دریافت فهرست فایل‌ها ناموفق بود");
      return;
    }

    const targets = includeImages
      ? [...manifest.data, ...manifest.images]
      : [...manifest.data];

    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const keys = await cache.keys();
    const existing = new Set(keys.map((r) => r.url));
    const meta = readMeta();
    const versionChanged = Boolean(!meta || meta.version !== manifest.version);

    const queue = targets.filter((item) => {
      const abs = toAbsoluteUrl(item.url);
      if (!existing.has(abs)) return true;
      return versionChanged && isMutableContentUrl(item.url);
    });

    if (queue.length === 0) {
      writeMeta({ version: manifest.version, includeImages, savedAt: Date.now() });
      showToast("همه فایل‌های آفلاین از قبل به‌روز هستند");
      return;
    }

    let done = targets.length - queue.length;
    const total = targets.length;
    let failed = 0;

    setBusyUI(true, done, total);

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length && !signal.aborted) {
        const idx = cursor++;
        const item = queue[idx];
        const reqUrl = toAbsoluteUrl(item.url);
        try {
          const resp = await fetch(
            new Request(reqUrl, { cache: isMutableContentUrl(item.url) ? "reload" : "default" }),
            { signal }
          );
          if (resp && resp.ok && resp.status === 200) {
            await cache.put(reqUrl, resp.clone());
          } else {
            failed += 1;
          }
        } catch (err) {
          if (err && err.name === "AbortError") break;
          failed += 1;
        }
        done += 1;
        setBusyUI(true, done, total);
      }
    };

    const workers = Array.from({ length: Math.min(BATCH_SIZE, queue.length) }, () => worker());
    await Promise.all(workers);

    if (signal.aborted) {
      showToast("دانلود متوقف شد — فایل‌های دریافت‌شده نگه داشته شدند");
    } else if (failed === 0) {
      writeMeta({ version: manifest.version, includeImages, savedAt: Date.now() });
      showToast(includeImages ? "بسته آفلاین کامل ذخیره شد" : "همه متن‌ها و تست‌ها آفلاین ذخیره شدند");
    } else {
      showToast(`${failed} فایل دریافت نشد — دوباره تلاش کنید`);
    }
  } finally {
    isDownloading = false;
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
    showToast("کش بسته آفلاین پاک شد");
  } catch (_) {
    showToast("پاک‌کردن کش آفلاین انجام نشد");
  }
  await refreshOfflinePackUI();
}

export function bindOfflineControls() {
  const els = getEls();
  if (!els.box) return;
  if (els.btnText) els.btnText.onclick = () => downloadOfflinePack(false);
  if (els.btnFull) els.btnFull.onclick = () => downloadOfflinePack(true);
  if (els.btnCancel) {
    els.btnCancel.onclick = () => {
      if (activeController) activeController.abort();
    };
  }
  if (els.btnClear) els.btnClear.onclick = () => clearOfflinePack();
}
