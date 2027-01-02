/* Updater: silent incremental OTA overlay (Android APK) + major-only popup policy */
import { APP_APK_VERSION, APP_VERSION } from "./constants";
import {
  addNativeApkProgressListener,
  addNativeOtaProgressListener,
  applyNativeOtaDelta,
  downloadAndInstallNativeApk,
  fetchNativeApkUpdateManifest,
  getNativeApkInstallInfo,
  getNativeOtaInfo,
  getNativeOtaLocalHashes,
  isNativeApp,
  launchNativePreparedApk,
  notifyNativeOtaAppReady,
  openExternalUrl,
  openNativeInstallPermissionSettings,
  reloadNativeApp,
  setNativeMirrorHost,
  type OtaDeltaFile
} from "./native";
import { lsGet, lsRemove, lsSet, ssGet, ssRemove, ssSet } from "./safeStorage";
import { modalState, notify, state } from "./store";
import { pushProfileNow } from "./sync";
import { showToast } from "./utils";

const CHECK_THROTTLE_MS = 60 * 1000;
const VERSION_URL = "version.json";
const DEFAULT_OTA_MIRRORS = [
  "https://saeed-honar.github.io/S.H-study/",
  "https://scrub-study.saeedantigravity1.workers.dev/"
];
const DEFAULT_REMOTE_DOWNLOAD_URL = "https://github.com/Saeed-Honar/S.H-study/releases/latest";
const DEFAULT_APK_UPDATE_META_URL =
  "https://github.com/Saeed-Honar/S.H-study/releases/latest/download/apk-update.json";
const DEFAULT_GITHUB_RELEASE_API_URL =
  "https://api.github.com/repos/Saeed-Honar/S.H-study/releases/latest";
const DEFAULT_CF_APK_UPDATE_META_URL =
  "https://scrub-study.saeedantigravity1.workers.dev/apk-update.json";
const DISMISSED_VER_KEY = "elitemd_dismissed_update_ver";
export const UPDATE_MIRROR_URL_KEY = "elitemd_update_mirror_url";
export const UPDATE_MIRROR_PREFER_KEY = "elitemd_update_mirror_prefer";
export const AUTO_UPDATE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB auto-apply/stage limit on app entry
export const SILENT_OTA_MAX_BYTES = AUTO_UPDATE_MAX_BYTES;

export function normalizeMirrorBaseUrl(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    if (parsed.port && parsed.port !== "443") return "";
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      !host.includes(".") ||
      host.includes("[") ||
      host.includes("]") ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return "";
    }
    parsed.search = "";
    parsed.hash = "";
    const normalized = parsed.toString();
    return normalized.endsWith("/") ? normalized : `${normalized}/`;
  } catch {
    return "";
  }
}

export function getCustomUpdateMirrorUrl(): string {
  return normalizeMirrorBaseUrl(lsGet(UPDATE_MIRROR_URL_KEY) || "");
}

export function getPreferIranMirror(): boolean {
  return lsGet(UPDATE_MIRROR_PREFER_KEY) === "1";
}

export function setPreferIranMirror(prefer: boolean): void {
  lsSet(UPDATE_MIRROR_PREFER_KEY, prefer ? "1" : "0");
}

export async function setCustomUpdateMirrorUrl(
  rawUrl: string
): Promise<{ ok: boolean; normalized: string; error?: string }> {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    lsRemove(UPDATE_MIRROR_URL_KEY);
    if (isNativeApp()) await setNativeMirrorHost("");
    return { ok: true, normalized: "" };
  }
  const normalized = normalizeMirrorBaseUrl(trimmed);
  if (!normalized) {
    return {
      ok: false,
      normalized: "",
      error: "آدرس باید HTTPS معتبر و بدون localhost یا IP باشد"
    };
  }
  if (isNativeApp()) {
    const nativeOk = await setNativeMirrorHost(normalized);
    if (!nativeOk) {
      return {
        ok: false,
        normalized: "",
        error: "ثبت آدرس پشتیبان در نسخه نصب‌شده پشتیبانی نمی‌شود؛ ابتدا APK جدید را نصب کنید"
      };
    }
  }
  lsSet(UPDATE_MIRROR_URL_KEY, normalized);
  return { ok: true, normalized };
}

function getOfficialIranMirrorBase(): string {
  const raw = typeof window !== "undefined" ? window.SH_APP_CONFIG?.iranMirrorUrl || "" : "";
  return normalizeMirrorBaseUrl(raw);
}

function getBackupMirrorBases(): string[] {
  const list: string[] = [];
  const push = (u: string) => {
    const norm = normalizeMirrorBaseUrl(u);
    if (norm && !list.includes(norm)) list.push(norm);
  };
  push(getCustomUpdateMirrorUrl());
  push(getOfficialIranMirrorBase());
  return list;
}

function joinMirrorAssetUrl(baseUrl: string, fileName: string): string {
  const cleanFile = String(fileName || "").replace(/^\/+/, "");
  return `${baseUrl}${encodeURIComponent(cleanFile)}`;
}

export function buildMirrorCandidateUrls(
  primaryUrl: string,
  fileName: string,
  preferIran = getPreferIranMirror()
): { primary: string; fallbacks: string[] } {
  const backupUrls = fileName
    ? getBackupMirrorBases().map((base) => joinMirrorAssetUrl(base, fileName))
    : [];
  const ordered: string[] = [];
  const add = (u?: string) => {
    if (u && !ordered.includes(u)) ordered.push(u);
  };
  if (preferIran) {
    backupUrls.forEach(add);
    add(primaryUrl);
  } else {
    add(primaryUrl);
    backupUrls.forEach(add);
  }
  return {
    primary: ordered[0] || primaryUrl,
    fallbacks: ordered.slice(1)
  };
}

export function shouldAutoApplyUpdate(bytes: number, isMajor: boolean): boolean {
  return !isMajor && Number.isFinite(bytes) && bytes >= 0 && bytes <= AUTO_UPDATE_MAX_BYTES;
}

export interface ApkUpdateManifest {
  version: string;
  versionCode?: number;
  minApkVersion?: string;
  apkFile: string;
  apkSize: number;
  apkSha256: string;
  apkUrl: string;
  patches?: Record<
    string,
    { file: string; size: number; sha256: string; url: string }
  >;
}

export interface RemoteVersionPayload {
  version?: string;
  apkVersion?: string;
  minApkVersion?: string;
  otaHash?: string;
  otaCodeHash?: string;
}

export interface RemoteOtaManifest {
  schema?: number;
  webVersion?: string;
  apkVersion?: string;
  minApkVersion?: string;
  otaHash?: string;
  otaCodeHash?: string;
  files?: Record<string, [string, number, "c" | "d"]>;
}

export interface OtaUiStatus {
  phase:
    | "idle"
    | "checking"
    | "available"
    | "apk_available"
    | "downloading"
    | "patching"
    | "installing"
    | "ready_reload"
    | "major_required"
    | "up_to_date"
    | "offline";
  pendingBytes: number;
  pendingFileCount: number;
  doneFiles: number;
  totalFiles: number;
  apkPct: number;
  apkIsPatch: boolean;
  apkUpdateAvailable: boolean;
  installedApkVersion: string;
  appliedWebVersion: string;
  remoteApkVersion: string;
  remoteWebVersion: string;
  rolledBack: boolean;
}

const otaStatus: OtaUiStatus = {
  phase: "idle",
  pendingBytes: 0,
  pendingFileCount: 0,
  doneFiles: 0,
  totalFiles: 0,
  apkPct: 0,
  apkIsPatch: false,
  apkUpdateAvailable: false,
  installedApkVersion: APP_APK_VERSION,
  appliedWebVersion: APP_VERSION,
  remoteApkVersion: "",
  remoteWebVersion: "",
  rolledBack: false
};
const otaListeners = new Set<(s: OtaUiStatus) => void>();

export function getOtaStatus(): OtaUiStatus {
  return { ...otaStatus };
}

export function subscribeOtaStatus(cb: (s: OtaUiStatus) => void): () => void {
  otaListeners.add(cb);
  cb(getOtaStatus());
  return () => {
    otaListeners.delete(cb);
  };
}

function updateOtaStatus(patch: Partial<OtaUiStatus>): void {
  Object.assign(otaStatus, patch);
  const snap = getOtaStatus();
  otaListeners.forEach((cb) => cb(snap));
}

export function getOtaMirrors(): string[] {
  const customConfig =
    typeof window !== "undefined" ? normalizeMirrorBaseUrl(window.SH_APP_CONFIG?.otaBaseUrl || "") : "";
  const backupBases = getBackupMirrorBases();
  const list: string[] = [];
  const push = (u: string) => {
    if (u && !list.includes(u)) list.push(u);
  };
  if (getPreferIranMirror()) {
    backupBases.forEach(push);
    push(customConfig);
    DEFAULT_OTA_MIRRORS.forEach(push);
  } else {
    push(customConfig);
    DEFAULT_OTA_MIRRORS.forEach(push);
    backupBases.forEach(push);
  }
  return list;
}

function getRemoteVersionUrl(): string {
  const custom = typeof window !== "undefined" ? window.SH_APP_CONFIG?.versionUrl?.trim() : "";
  return custom || `${getOtaMirrors()[0]}version.json`;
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
let checkInFlight: Promise<boolean> | null = null;

export function parseSemver(ver?: string | null): [number, number, number] | null {
  if (!ver) return null;
  const clean = String(ver).trim().replace(/^v/i, "");
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function parseGitHubReleaseToApkManifest(rel: unknown): ApkUpdateManifest | null {
  if (!rel || typeof rel !== "object") return null;
  const r = rel as {
    tag_name?: string;
    assets?: Array<{
      name?: string;
      size?: number;
      digest?: string;
      browser_download_url?: string;
    }>;
  };
  const assets = Array.isArray(r.assets) ? r.assets : [];
  const cleanSha = (d?: string) => {
    const m = String(d || "").match(/^(?:sha256:)?([0-9a-fA-F]{64})$/);
    return m ? m[1].toLowerCase() : "";
  };
  const apkAsset = assets.find((a) => /^Scrub-v\d+\.\d+\.\d+\.apk$/i.test(String(a.name || "")));
  const apkSha = cleanSha(apkAsset?.digest);
  if (!apkAsset?.browser_download_url || !apkSha) return null;

  const version = String(r.tag_name || "")
    .trim()
    .replace(/^v/i, "") || String(apkAsset.name || "").replace(/^Scrub-v|\.apk$/gi, "");

  const patches: Record<string, { file: string; size: number; sha256: string; url: string }> = {};
  for (const a of assets) {
    const nm = String(a.name || "");
    const pm = nm.match(/^Scrub-patch-(\d+\.\d+\.\d+)-to-(\d+\.\d+\.\d+)\.spatch$/i);
    const sha = cleanSha(a.digest);
    if (pm && sha && a.browser_download_url) {
      patches[pm[1]] = {
        file: nm,
        size: Number(a.size) || 0,
        sha256: sha,
        url: a.browser_download_url
      };
    }
  }

  return {
    version,
    apkFile: String(apkAsset.name || ""),
    apkSize: Number(apkAsset.size) || 0,
    apkSha256: apkSha,
    apkUrl: apkAsset.browser_download_url,
    patches
  };
}

export function isMajorVersionBump(remoteApkVer?: string | null, localApkVer?: string | null): boolean {
  const r = parseSemver(remoteApkVer);
  const l = parseSemver(localApkVer);
  if (!r || !l) return false;
  return r[0] > l[0];
}

export function isApkVersionLower(localVer?: string | null, minRequiredVer?: string | null): boolean {
  const l = parseSemver(localVer);
  const m = parseSemver(minRequiredVer);
  if (!l || !m) return false;
  for (let i = 0; i < 3; i += 1) {
    if (l[i] < m[i]) return true;
    if (l[i] > m[i]) return false;
  }
  return false;
}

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

function isIndexLikePath(rel: string): boolean {
  return (
    rel.endsWith("_index.json") ||
    rel.endsWith("/_ch_map.json") ||
    rel === "data/index.json" ||
    rel === "data/search/meta.json"
  );
}

export function computeOtaDelta(
  remoteManifest: RemoteOtaManifest,
  baseFiles: Record<string, [string, number, "c" | "d"]>,
  codeHashes: Record<string, string>,
  contentHashes: Record<string, string>,
  allowCode = true
): {
  files: OtaDeltaFile[];
  keepCodePaths: string[];
  totalBytes: number;
  codeCount: number;
  contentCount: number;
} {
  const remoteFiles = remoteManifest.files || {};
  const contentRegular: OtaDeltaFile[] = [];
  const contentIndexes: OtaDeltaFile[] = [];
  const codeItems: OtaDeltaFile[] = [];
  const keepCodePaths: string[] = [];

  for (const [relPath, entry] of Object.entries(remoteFiles)) {
    if (!Array.isArray(entry) || entry.length < 3) continue;
    const [sha, size, kind] = entry;
    if (!sha || (kind !== "c" && kind !== "d")) continue;
    const baseEntry = baseFiles[relPath];
    const baseSha = Array.isArray(baseEntry) ? baseEntry[0] : "";
    const activeSha = kind === "c" ? codeHashes[relPath] || baseSha : contentHashes[relPath] || baseSha;

    if (kind === "c") {
      if (activeSha === sha) {
        if (codeHashes[relPath] && codeHashes[relPath] !== baseSha) {
          keepCodePaths.push(relPath);
        }
        continue;
      }
      if (!allowCode) continue;
      codeItems.push({ path: relPath, sha256: sha, size: Number(size) || 0, kind: "c" });
    } else {
      if (activeSha === sha) continue;
      const item: OtaDeltaFile = { path: relPath, sha256: sha, size: Number(size) || 0, kind: "d" };
      if (isIndexLikePath(relPath)) contentIndexes.push(item);
      else contentRegular.push(item);
    }
  }

  // Always commit content files before index files, and code files last
  const files = [...contentRegular, ...contentIndexes, ...codeItems];
  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  return {
    files,
    keepCodePaths,
    totalBytes,
    codeCount: codeItems.length,
    contentCount: contentRegular.length + contentIndexes.length
  };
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

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T | null> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(`${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`, {
      cache: "no-store",
      signal: ctrl?.signal
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchRemoteVersion(): Promise<{ data: RemoteVersionPayload; baseUrl: string } | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  if (!isNativeApp()) {
    const data = await fetchJsonWithTimeout<RemoteVersionPayload>(VERSION_URL, 6000);
    return data && typeof data === "object" ? { data, baseUrl: "./" } : null;
  }

  const customVer = typeof window !== "undefined" ? window.SH_APP_CONFIG?.versionUrl?.trim() : "";
  const mirrors = getOtaMirrors();
  for (let i = 0; i < mirrors.length; i += 1) {
    const base = mirrors[i];
    const verUrl = i === 0 && customVer ? customVer : `${base}version.json`;
    const data = await fetchJsonWithTimeout<RemoteVersionPayload>(verUrl, 5000);
    if (data && typeof data === "object" && (data.version || data.apkVersion || data.otaHash)) {
      return { data, baseUrl: base };
    }
  }
  // Fallback if custom versionUrl was set but mirrors failed
  if (customVer) {
    const data = await fetchJsonWithTimeout<RemoteVersionPayload>(getRemoteVersionUrl(), 5000);
    if (data && typeof data === "object") return { data, baseUrl: mirrors[0] };
  }
  return null;
}

function showPopup(ver: string): void {
  const key = ver || "major-update";
  if (key === dismissedVersion && !modalState.updateApplying) return;
  modalState.updateAvailableVersion = ver;
  notify();
}

export function dismissUpdatePopup(): void {
  const key = modalState.updateAvailableVersion || availableVersion || "major-update";
  setDismissedVersion(key);
  modalState.updateAvailableVersion = null;
  notify();
}

async function handleWaitingWorker(worker: ServiceWorker | null): Promise<void> {
  if (!worker || !navigator.serviceWorker.controller) return;
  waitingWorker = worker;
  // Never pop up automatically for same-major web updates; only pop up on major APK/app jumps
  const res = await fetchRemoteVersion();
  const remoteApk = res?.data?.apkVersion || "";
  if (remoteApk && isMajorVersionBump(remoteApk, APP_APK_VERSION)) {
    availableVersion = `v${remoteApk}`;
    showPopup(availableVersion);
    return;
  }
  // Non-major web update stays quietly ready until user reloads or taps «بررسی بروزرسانی» in Settings
  updateOtaStatus({
    phase: "available",
    remoteApkVersion: remoteApk,
    remoteWebVersion: res?.data?.version || ""
  });
}

async function runNativeOtaCheck(manual: boolean): Promise<boolean> {
  const info = await getNativeOtaInfo();
  if (!info) {
    // Fallback when native plugin isn't registered (tests / older binary)
    const res = await fetchRemoteVersion();
    const remoteApk = res?.data?.apkVersion || "";
    if (remoteApk && isMajorVersionBump(remoteApk, APP_APK_VERSION)) {
      availableVersion = `v${remoteApk}`;
      if (manual) setDismissedVersion("");
      updateOtaStatus({ phase: "major_required", remoteApkVersion: remoteApk });
      showPopup(availableVersion);
      return true;
    }
    if (manual) {
      showToast(res ? "شما آخرین نسخه را دارید" : "سرور آپدیت در دسترس نیست؛ نسخه آفلاین فعال است");
    }
    return false;
  }

  updateOtaStatus({
    installedApkVersion: info.versionName,
    appliedWebVersion: info.appliedWebVersion || APP_VERSION,
    rolledBack: info.rolledBack
  });

  if (info.pendingVerify) {
    // Let App.tsx boot timer call notifyNativeOtaAppReady() once UI settles safely
  }

  if (manual && otaStatus.phase === "ready_reload") {
    showToast("در حال اعمال بروزرسانی...");
    if (state.isAuthenticated && state.profile) {
      await Promise.race([pushProfileNow(true), new Promise((r) => setTimeout(r, 1200))]);
    }
    await reloadNativeApp();
    return true;
  }

  if (manual) updateOtaStatus({ phase: "checking" });
  const verRes = await fetchRemoteVersion();
  if (!verRes) {
    updateOtaStatus({ phase: "offline" });
    if (manual) showToast("سرور آپدیت در دسترس نیست؛ نسخه آفلاین فعال است");
    return false;
  }

  const remote = verRes.data;
  const remoteApkVer = String(remote.apkVersion || info.versionName);
  const remoteMinApk = String(remote.minApkVersion || "1.0.0");
  const remoteWebVer = String(remote.version || "");

  // Major bump (e.g. 1.x.y -> 2.0.0) or mandatory minApkVersion requires installing a new APK
  if (
    isMajorVersionBump(remoteApkVer, info.versionName) ||
    isApkVersionLower(info.versionName, remoteMinApk)
  ) {
    availableVersion = `v${remoteApkVer}`;
    if (manual) setDismissedVersion("");
    updateOtaStatus({
      phase: "major_required",
      apkUpdateAvailable: true,
      remoteApkVersion: remoteApkVer,
      remoteWebVersion: remoteWebVer
    });
    showPopup(availableVersion);
    return true;
  }

  // Same-major APK update (e.g. launcher icon / native bridge change): never pop up automatically.
  // Manual check runs in-app .spatch install; auto check silently stages .spatch <= 10 MB on supported APKs.
  const hasApkUpdate = isApkVersionLower(info.versionName, remoteApkVer);
  if (hasApkUpdate) {
    updateOtaStatus({
      apkUpdateAvailable: true,
      remoteApkVersion: remoteApkVer,
      remoteWebVersion: remoteWebVer
    });
    if (manual) {
      await performInAppApkUpgrade(false);
      return true;
    }
  } else {
    updateOtaStatus({ apkUpdateAvailable: false });
  }

  // Same major: NEVER pop up automatically; check tiny OTA delta silently
  const localEffectiveOtaHash = info.appliedOtaHash || info.baseOtaHash;
  if (remote.otaHash && localEffectiveOtaHash && remote.otaHash === localEffectiveOtaHash) {
    updateOtaStatus({
      phase: hasApkUpdate ? "apk_available" : "up_to_date",
      pendingBytes: 0,
      pendingFileCount: 0,
      remoteApkVersion: remoteApkVer,
      remoteWebVersion: remoteWebVer
    });
    if (hasApkUpdate) void tryAutoStageSmallApkPatch(info.versionName);
    if (manual && !hasApkUpdate) showToast("شما آخرین نسخه را دارید");
    return hasApkUpdate;
  }

  // Skip silently if this exact code hash previously crashed twice and rolled back
  if (!manual && remote.otaCodeHash && info.badCodeHash && remote.otaCodeHash === info.badCodeHash) {
    updateOtaStatus({ phase: "up_to_date", remoteApkVersion: remoteApkVer, remoteWebVersion: remoteWebVer });
    return false;
  }

  const manifest = await fetchJsonWithTimeout<RemoteOtaManifest>(`${verRes.baseUrl}ota-manifest.json`, 10000);
  if (!manifest || !manifest.files || !manifest.otaHash) {
    updateOtaStatus({ phase: "idle" });
    if (manual) showToast("شما آخرین نسخه را دارید");
    return false;
  }

  if (
    isMajorVersionBump(manifest.apkVersion, info.versionName) ||
    isApkVersionLower(info.versionName, manifest.minApkVersion)
  ) {
    availableVersion = `v${manifest.apkVersion || remoteApkVer}`;
    if (manual) setDismissedVersion("");
    updateOtaStatus({ phase: "major_required", remoteApkVersion: String(manifest.apkVersion || remoteApkVer) });
    showPopup(availableVersion);
    return true;
  }

  const localHashes = await getNativeOtaLocalHashes();
  if (!localHashes) {
    updateOtaStatus({ phase: "idle" });
    if (manual) showToast("بررسی فایل‌های داخلی اپ انجام نشد");
    return false;
  }

  const delta = computeOtaDelta(
    manifest,
    localHashes.baseFiles || {},
    localHashes.codeHashes || {},
    localHashes.contentHashes || {},
    info.documentStartSupported
  );

  if (delta.files.length === 0) {
    updateOtaStatus({
      phase: "up_to_date",
      pendingBytes: 0,
      pendingFileCount: 0,
      remoteApkVersion: remoteApkVer,
      remoteWebVersion: String(manifest.webVersion || remoteWebVer)
    });
    if (manual) showToast("شما آخرین نسخه را دارید");
    return false;
  }

  // Auto entry check: silently download deltas <= 10 MB; larger deltas wait for manual check in Settings
  if (!manual && !shouldAutoApplyUpdate(delta.totalBytes, false)) {
    updateOtaStatus({
      phase: "available",
      pendingBytes: delta.totalBytes,
      pendingFileCount: delta.files.length,
      remoteApkVersion: remoteApkVer,
      remoteWebVersion: String(manifest.webVersion || remoteWebVer)
    });
    return true;
  }

  updateOtaStatus({
    phase: "downloading",
    pendingBytes: delta.totalBytes,
    pendingFileCount: delta.files.length,
    doneFiles: 0,
    totalFiles: delta.files.length,
    remoteApkVersion: remoteApkVer,
    remoteWebVersion: String(manifest.webVersion || remoteWebVer)
  });

  const removeListener = await addNativeOtaProgressListener((ev) => {
    updateOtaStatus({
      phase: "downloading",
      doneFiles: ev.done,
      totalFiles: ev.total
    });
  });

  try {
    const res = await applyNativeOtaDelta({
      baseUrl: verRes.baseUrl,
      otaHash: manifest.otaHash,
      otaCodeHash: String(manifest.otaCodeHash || ""),
      webVersion: String(manifest.webVersion || remoteWebVer),
      files: delta.files,
      keepCodePaths: delta.keepCodePaths
    });
    if (!res?.ok) {
      updateOtaStatus({ phase: "available" });
      if (manual) showToast("دریافت بروزرسانی انجام نشد؛ دوباره تلاش کنید");
      return false;
    }

    if (manual) {
      showToast("بروزرسانی دریافت شد؛ برنامه در حال بازنشانی است");
      if (state.isAuthenticated && state.profile) {
        await Promise.race([pushProfileNow(true), new Promise((r) => setTimeout(r, 1200))]);
      }
      setTimeout(() => {
        void reloadNativeApp();
      }, 450);
    } else {
      // Silent update finished: no popup or interruption; applies seamlessly on next app open
      updateOtaStatus({
        phase: res.codeUpdated ? "ready_reload" : hasApkUpdate ? "apk_available" : "up_to_date",
        pendingBytes: 0,
        pendingFileCount: 0,
        appliedWebVersion: String(manifest.webVersion || remoteWebVer)
      });
    }
    return true;
  } catch {
    updateOtaStatus({
      phase: "available",
      pendingBytes: delta.totalBytes,
      pendingFileCount: delta.files.length
    });
    if (manual) showToast("دریافت بروزرسانی متوقف شد؛ دوباره تلاش کنید");
    return false;
  } finally {
    if (removeListener) await removeListener();
  }
}

export async function checkForAppUpdate(manual = false): Promise<boolean> {
  if (checkInFlight) return checkInFlight;
  const now = Date.now();
  if (!manual && now - lastCheckAt < CHECK_THROTTLE_MS) return false;
  lastCheckAt = now;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    updateOtaStatus({ phase: "offline" });
    if (manual) showToast("آفلاین هستید");
    return false;
  }

  checkInFlight = (async () => {
    if (isNativeApp()) {
      return runNativeOtaCheck(manual);
    }

    if (manual) updateOtaStatus({ phase: "checking" });
    const verRes = await fetchRemoteVersion();
    if (swReg) {
      try {
        await swReg.update();
      } catch {
        // ignore
      }
    }
    const remote = verRes?.data;
    const remoteApk = String(remote?.apkVersion || "");
    const remoteWeb = String(remote?.version || "");

    // Popup ONLY on major version bump (e.g. v1 -> v2)
    if (remoteApk && isMajorVersionBump(remoteApk, APP_APK_VERSION)) {
      availableVersion = `v${remoteApk}`;
      if (manual) setDismissedVersion("");
      updateOtaStatus({
        phase: "major_required",
        remoteApkVersion: remoteApk,
        remoteWebVersion: remoteWeb
      });
      showPopup(availableVersion);
      return true;
    }

    const hasWebUpdate =
      Boolean(waitingWorker) || Boolean(remoteWeb && isRemoteVersionNewer(remoteWeb, APP_VERSION));

    if (hasWebUpdate) {
      if (manual) {
        showToast("در حال دریافت آخرین تغییرات...");
        await applyAppUpdate();
        return true;
      }
      // Same-major update: stay silent (no popup); user can update manually from Settings or next full reload
      updateOtaStatus({
        phase: "available",
        remoteApkVersion: remoteApk,
        remoteWebVersion: remoteWeb
      });
      return true;
    }

    updateOtaStatus({
      phase: "up_to_date",
      remoteApkVersion: remoteApk,
      remoteWebVersion: remoteWeb
    });
    if (manual) showToast("شما آخرین نسخه را دارید");
    return false;
  })().finally(() => {
    checkInFlight = null;
  });

  return checkInFlight;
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

async function loadApkUpdateManifest(): Promise<ApkUpdateManifest | null> {
  const isValidMeta = (m: unknown): m is ApkUpdateManifest => {
    if (!m || typeof m !== "object") return false;
    const obj = m as ApkUpdateManifest;
    return Boolean(
      typeof obj.apkUrl === "string" &&
        obj.apkUrl &&
        typeof obj.apkSha256 === "string" &&
        /^[0-9a-fA-F]{64}$/.test(obj.apkSha256)
    );
  };

  const mirrorManifestUrls: string[] = [];
  for (const base of getBackupMirrorBases()) {
    mirrorManifestUrls.push(`${base}apk-update.json`);
  }
  const extraManifests =
    typeof window !== "undefined" && Array.isArray(window.SH_APP_CONFIG?.apkManifestMirrors)
      ? window.SH_APP_CONFIG!.apkManifestMirrors!
      : [];
  for (const m of extraManifests) {
    if (typeof m === "string" && /^https:\/\//i.test(m.trim()) && !mirrorManifestUrls.includes(m.trim())) {
      mirrorManifestUrls.push(m.trim());
    }
  }

  const tryManifestUrl = async (url: string, timeoutMs: number): Promise<ApkUpdateManifest | null> => {
    const nativeMeta = await fetchNativeApkUpdateManifest(url);
    if (isValidMeta(nativeMeta)) return nativeMeta;
    const direct = await fetchJsonWithTimeout<ApkUpdateManifest>(url, timeoutMs);
    return isValidMeta(direct) ? direct : null;
  };

  const tryBackupMirrors = async (): Promise<ApkUpdateManifest | null> => {
    for (const url of mirrorManifestUrls) {
      const m = await tryManifestUrl(url, 6000);
      if (m) return m;
    }
    return null;
  };

  // If user prefers Iranian mirror, probe domestic backup manifests before GitHub
  if (getPreferIranMirror() && mirrorManifestUrls.length > 0) {
    const backup = await tryBackupMirrors();
    if (backup) return backup;
  }

  // 1) Native HTTPS fetch from GitHub Releases (zero CORS block, follows redirects on trusted hosts)
  const nativeMeta = await fetchNativeApkUpdateManifest(DEFAULT_APK_UPDATE_META_URL);
  if (isValidMeta(nativeMeta)) return nativeMeta;
  // 2) CORS-friendly GitHub Releases API (works on older APKs after silent Web OTA)
  const ghRel = await fetchJsonWithTimeout<unknown>(DEFAULT_GITHUB_RELEASE_API_URL, 8000);
  const parsed = parseGitHubReleaseToApkManifest(ghRel);
  if (isValidMeta(parsed)) return parsed;
  // 3) Iranian / user-configured backup mirrors
  if (!getPreferIranMirror() && mirrorManifestUrls.length > 0) {
    const backup = await tryBackupMirrors();
    if (backup) return backup;
  }
  // 4) Cloudflare Worker backup manifest (if hosted)
  const cfMeta = await tryManifestUrl(DEFAULT_CF_APK_UPDATE_META_URL, 6000);
  if (cfMeta) return cfMeta;
  // 5) Final direct GitHub Releases fallback
  const direct = await fetchJsonWithTimeout<ApkUpdateManifest>(DEFAULT_APK_UPDATE_META_URL, 7000);
  return isValidMeta(direct) ? direct : null;
}

/* Temporarily paused so the APK does not declare REQUEST_INSTALL_PACKAGES
 * (which triggers Google Play Protect "Harmful app blocked" on sideloaded builds).
 * Delta OTA web/content updates still apply silently in-app; APK reinstalls open in browser. */
export const DIRECT_APK_INSTALL_ENABLED = false;

let apkStageInFlight = false;

async function tryAutoStageSmallApkPatch(localApkVersion: string): Promise<void> {
  if (!DIRECT_APK_INSTALL_ENABLED || apkStageInFlight || modalState.updateApplying) return;
  const installInfo = await getNativeApkInstallInfo();
  // Never run against older native shells that always pop up the Android installer immediately
  if (!installInfo?.supportsSilentStage || !installInfo.canInstallUnknownApps) return;
  if (installInfo.preparedApkReady) {
    updateOtaStatus({ phase: "installing", apkPct: 100, apkIsPatch: true });
    return;
  }

  apkStageInFlight = true;
  try {
    const meta = await loadApkUpdateManifest();
    if (!meta || !meta.apkSha256 || isMajorVersionBump(meta.version, localApkVersion)) return;
    const patch = meta.patches?.[localApkVersion];
    if (!patch || !patch.url || !patch.sha256 || patch.size <= 0) return;
    if (!shouldAutoApplyUpdate(patch.size, false)) return;

    const patchCands = buildMirrorCandidateUrls(patch.url, patch.file);
    const res = await downloadAndInstallNativeApk({
      mode: "patch",
      url: patchCands.primary,
      patchSha256: patch.sha256,
      apkSha256: meta.apkSha256,
      fallbackPatchUrls: patchCands.fallbacks,
      autoInstall: false
    });
    if (res?.ok) {
      updateOtaStatus({ phase: "installing", apkPct: 100, apkIsPatch: true });
    }
  } catch {
    // Stay quiet on background staging failure; user can still tap manually in Settings
  } finally {
    apkStageInFlight = false;
  }
}

export function openDirectApkDownload(): void {
  const remoteVer = otaStatus.remoteApkVersion;
  const fallbackUrl = getRemoteDownloadUrl();
  const apkFile = remoteVer && parseSemver(remoteVer) ? `Scrub-v${remoteVer}.apk` : "";
  const directUrl = apkFile
    ? `https://github.com/Saeed-Honar/S.H-study/releases/download/v${remoteVer}/${apkFile}`
    : fallbackUrl;
  const target = apkFile ? buildMirrorCandidateUrls(directUrl, apkFile).primary : fallbackUrl;
  openExternalUrl(target);
}

async function performInAppApkUpgrade(isMajor = otaStatus.phase === "major_required"): Promise<void> {
  if (!DIRECT_APK_INSTALL_ENABLED) {
    openDirectApkDownload();
    dismissUpdatePopup();
    showToast("لینک دانلود فایل APK در مرورگر باز شد");
    return;
  }
  const restorePhase: OtaUiStatus["phase"] = isMajor ? "major_required" : "apk_available";
  const installInfo = await getNativeApkInstallInfo();
  if (!installInfo) {
    // Older installed APK (v1.0.0 / v1.0.1) without native installer plugin: fall back to release page
    openExternalUrl(getRemoteDownloadUrl());
    dismissUpdatePopup();
    return;
  }
  if (!installInfo.canInstallUnknownApps) {
    showToast("برای نصب داخل اپ، اجازه «نصب برنامه‌های ناشناس» را برای Scrub فعال کنید");
    updateOtaStatus({ phase: restorePhase });
    await openNativeInstallPermissionSettings();
    return;
  }

  modalState.updateApplying = true;
  notify();
  updateOtaStatus({ phase: "checking", apkPct: 0, apkIsPatch: false });

  const meta = await loadApkUpdateManifest();
  if (!meta || !meta.apkUrl || !meta.apkSha256) {
    modalState.updateApplying = false;
    updateOtaStatus({ phase: restorePhase });
    notify();
    showToast("اطلاعات نسخه جدید در دسترس نیست؛ دوباره تلاش کنید");
    return;
  }

  const patch = meta.patches?.[installInfo.versionName];
  const usePatch = Boolean(patch && patch.url && patch.sha256);

  // If a matching verified APK was already staged in background, launch installer immediately
  if (installInfo.supportsSilentStage && installInfo.preparedApkReady) {
    const stagedRes = await launchNativePreparedApk(meta.apkSha256);
    if (stagedRes?.ok) {
      dismissUpdatePopup();
      updateOtaStatus({ phase: "installing", apkPct: 100, apkIsPatch: true });
      modalState.updateApplying = false;
      notify();
      showToast("فایل آماده نصب شد؛ نصب را تأیید کنید");
      return;
    }
  }

  const removeListener = await addNativeApkProgressListener((ev) => {
    updateOtaStatus({
      phase:
        ev.stage === "patching"
          ? "patching"
          : ev.stage === "installing"
            ? "installing"
            : "downloading",
      apkPct: ev.pct,
      apkIsPatch: ev.isPatch
    });
  });

  try {
    const apkCands = buildMirrorCandidateUrls(meta.apkUrl, meta.apkFile);
    const patchCands = usePatch ? buildMirrorCandidateUrls(patch!.url, patch!.file) : null;
    updateOtaStatus({ phase: "downloading", apkPct: 0, apkIsPatch: usePatch });
    const res = await downloadAndInstallNativeApk({
      mode: usePatch ? "patch" : "full",
      url: usePatch ? patchCands!.primary : apkCands.primary,
      patchSha256: usePatch ? patch!.sha256 : undefined,
      apkSha256: meta.apkSha256,
      fallbackUrl: apkCands.primary,
      fallbackPatchUrls: usePatch ? patchCands!.fallbacks : undefined,
      fallbackApkUrls: apkCands.fallbacks
    });
    if (res?.needsPermission) {
      showToast("برای نصب داخل اپ، اجازه نصب را برای Scrub فعال کنید");
      await openNativeInstallPermissionSettings();
      updateOtaStatus({ phase: restorePhase });
      return;
    }
    if (!res?.ok) {
      updateOtaStatus({ phase: restorePhase });
      showToast("دریافت یا ساخت نسخه جدید انجام نشد؛ دوباره تلاش کنید");
      return;
    }
    dismissUpdatePopup();
    updateOtaStatus({ phase: "installing", apkPct: 100, apkIsPatch: Boolean(res.usedPatch) });
    showToast(
      res.usedPatch
        ? "بسته کم‌حجم ساخته شد؛ دکمه بروزرسانی را بزنید"
        : "فایل آماده نصب شد؛ دکمه بروزرسانی را بزنید"
    );
  } catch {
    updateOtaStatus({ phase: restorePhase });
    showToast("دریافت نسخه جدید متوقف شد؛ دوباره تلاش کنید");
  } finally {
    if (removeListener) await removeListener();
    modalState.updateApplying = false;
    notify();
  }
}

export async function applyAppUpdate(): Promise<void> {
  if (modalState.updateApplying) return;
  if (isNativeApp()) {
    if (
      otaStatus.phase === "major_required" ||
      otaStatus.phase === "apk_available" ||
      otaStatus.phase === "installing"
    ) {
      await performInAppApkUpgrade(otaStatus.phase === "major_required");
      return;
    }
    await checkForAppUpdate(true);
    return;
  }
  modalState.updateApplying = true;
  notify();
  try {
    if (state.isAuthenticated && state.profile) {
      await Promise.race([pushProfileNow(true), new Promise((r) => setTimeout(r, 1500))]);
    }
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

  // Mark native OTA overlay as healthy once React stays alive briefly without crashing
  if (isNativeApp()) {
    const savedMirror = getCustomUpdateMirrorUrl();
    if (savedMirror) void setNativeMirrorHost(savedMirror);
    window.setTimeout(() => {
      void notifyNativeOtaAppReady();
    }, 2000);
  }

  // Check once on every site/app entry (no periodic polling interval per user preference)
  void checkForAppUpdate(false);
}
