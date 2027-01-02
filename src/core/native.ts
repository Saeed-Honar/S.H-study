/* Native Capacitor bridge — zero static @capacitor/* imports so web bundle stays lean */

export interface OtaInfo {
  versionName: string;
  versionCode: number;
  baseApkVersion: string;
  baseOtaHash: string;
  baseCodeHash: string;
  appliedOtaHash: string;
  appliedCodeHash: string;
  appliedWebVersion: string;
  badCodeHash: string;
  hasCodeOverlay: boolean;
  hasContentOverlay: boolean;
  pendingVerify: boolean;
  rolledBack: boolean;
  documentStartSupported: boolean;
}

export interface OtaLocalHashes {
  baseOtaHash: string;
  baseCodeHash: string;
  baseApkVersion: string;
  baseFiles: Record<string, [string, number, "c" | "d"]>;
  codeHashes: Record<string, string>;
  contentHashes: Record<string, string>;
}

export interface OtaDeltaFile {
  path: string;
  sha256: string;
  size: number;
  kind: "c" | "d";
}

export interface OtaProgressEvent {
  done: number;
  total: number;
  bytesDone: number;
  totalBytes: number;
  path: string;
}

export interface ApkInstallInfo {
  versionName: string;
  versionCode: number;
  canInstallUnknownApps: boolean;
  baseApkSize: number;
  supportsSilentStage?: boolean;
  preparedApkReady?: boolean;
}

export interface ApkInstallProgressEvent {
  stage: "downloading" | "patching" | "installing";
  done: number;
  total: number;
  pct: number;
  isPatch: boolean;
}

export interface ApkInstallResult {
  ok: boolean;
  needsPermission?: boolean;
  usedPatch?: boolean;
  staged?: boolean;
  missing?: boolean;
}

interface ScrubOtaNativePlugin {
  getInfo: () => Promise<OtaInfo>;
  notifyAppReady: () => Promise<{ ok: boolean }>;
  getLocalHashes: () => Promise<OtaLocalHashes>;
  applyDelta: (opts: {
    baseUrl: string;
    otaHash: string;
    otaCodeHash: string;
    webVersion: string;
    files: OtaDeltaFile[];
    keepCodePaths: string[];
  }) => Promise<{ ok: boolean; downloaded: number; codeUpdated: boolean; bytesDownloaded?: number }>;
  reloadApp: () => Promise<{ ok: boolean }>;
  clearOverlay: () => Promise<{ ok: boolean }>;
  getApkInstallInfo?: () => Promise<ApkInstallInfo>;
  launchPreparedApk?: (opts?: { apkSha256?: string }) => Promise<ApkInstallResult>;
  fetchApkUpdateManifest?: (opts: { url: string }) => Promise<Record<string, unknown>>;
  getMirrorHost?: () => Promise<{ host: string }>;
  setMirrorHost?: (opts: { url: string }) => Promise<{ ok: boolean; host: string }>;
  openInstallPermissionSettings?: () => Promise<{ ok: boolean }>;
  downloadAndInstallApk?: (opts: {
    mode: "patch" | "full";
    url: string;
    patchSha256?: string;
    apkSha256: string;
    fallbackUrl?: string;
    fallbackPatchUrls?: string[];
    fallbackApkUrls?: string[];
    autoInstall?: boolean;
  }) => Promise<ApkInstallResult>;
  addListener?: {
    (
      eventName: "otaProgress",
      listener: (ev: OtaProgressEvent) => void
    ): Promise<{ remove: () => Promise<void> }>;
    (
      eventName: "apkProgress",
      listener: (ev: ApkInstallProgressEvent) => void
    ): Promise<{ remove: () => Promise<void> }>;
  };
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { ScrubOta?: ScrubOtaNativePlugin };
}

function getScrubOtaPlugin(): ScrubOtaNativePlugin | undefined {
  if (!isNativeApp()) return undefined;
  return getCapacitor()?.Plugins?.ScrubOta;
}

export async function getNativeOtaInfo(): Promise<OtaInfo | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getInfo();
  } catch {
    return null;
  }
}

export async function notifyNativeOtaAppReady(): Promise<void> {
  const plugin = getScrubOtaPlugin();
  if (!plugin) return;
  try {
    await plugin.notifyAppReady();
  } catch {
    // ignore if unavailable
  }
}

export async function getNativeOtaLocalHashes(): Promise<OtaLocalHashes | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getLocalHashes();
  } catch {
    return null;
  }
}

export async function applyNativeOtaDelta(opts: {
  baseUrl: string;
  otaHash: string;
  otaCodeHash: string;
  webVersion: string;
  files: OtaDeltaFile[];
  keepCodePaths: string[];
}): Promise<{ ok: boolean; downloaded: number; codeUpdated: boolean; bytesDownloaded?: number } | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin) return null;
  return plugin.applyDelta(opts);
}

export async function reloadNativeApp(): Promise<boolean> {
  const plugin = getScrubOtaPlugin();
  if (!plugin) return false;
  try {
    await plugin.reloadApp();
    return true;
  } catch {
    return false;
  }
}

export async function addNativeOtaProgressListener(
  onProgress: (ev: OtaProgressEvent) => void
): Promise<(() => Promise<void>) | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.addListener) return null;
  try {
    const handle = await plugin.addListener("otaProgress", onProgress);
    return () => handle.remove();
  } catch {
    return null;
  }
}

export async function getNativeApkInstallInfo(): Promise<ApkInstallInfo | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.getApkInstallInfo) return null;
  try {
    return await plugin.getApkInstallInfo();
  } catch {
    return null;
  }
}

export async function fetchNativeApkUpdateManifest(url: string): Promise<Record<string, unknown> | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.fetchApkUpdateManifest) return null;
  try {
    return await plugin.fetchApkUpdateManifest({ url });
  } catch {
    return null;
  }
}

export async function setNativeMirrorHost(url: string): Promise<boolean> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.setMirrorHost) return false;
  try {
    const res = await plugin.setMirrorHost({ url });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function getNativeMirrorHost(): Promise<string> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.getMirrorHost) return "";
  try {
    const res = await plugin.getMirrorHost();
    return res?.host || "";
  } catch {
    return "";
  }
}

export async function openNativeInstallPermissionSettings(): Promise<boolean> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.openInstallPermissionSettings) return false;
  try {
    await plugin.openInstallPermissionSettings();
    return true;
  } catch {
    return false;
  }
}

export async function downloadAndInstallNativeApk(opts: {
  mode: "patch" | "full";
  url: string;
  patchSha256?: string;
  apkSha256: string;
  fallbackUrl?: string;
  fallbackPatchUrls?: string[];
  fallbackApkUrls?: string[];
  autoInstall?: boolean;
}): Promise<ApkInstallResult | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.downloadAndInstallApk) return null;
  return plugin.downloadAndInstallApk(opts);
}

export async function launchNativePreparedApk(apkSha256?: string): Promise<ApkInstallResult | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.launchPreparedApk) return null;
  return plugin.launchPreparedApk({ apkSha256 });
}

export async function addNativeApkProgressListener(
  onProgress: (ev: ApkInstallProgressEvent) => void
): Promise<(() => Promise<void>) | null> {
  const plugin = getScrubOtaPlugin();
  if (!plugin?.addListener) return null;
  try {
    const handle = await plugin.addListener("apkProgress", onProgress);
    return () => handle.remove();
  } catch {
    return null;
  }
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativeApp(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function getNativePlatform(): "android" | "ios" | "web" {
  if (!isNativeApp()) return "web";
  const p = getCapacitor()?.getPlatform?.();
  if (p === "android" || p === "ios") return p;
  return "web";
}

export function openExternalUrl(url: string): void {
  if (typeof window === "undefined") return;
  const clean = String(url || "").trim();
  if (!/^https:\/\//i.test(clean)) return;
  try {
    const win = window.open(clean, isNativeApp() ? "_system" : "_blank", "noopener,noreferrer");
    if (!win) {
      const a = document.createElement("a");
      a.href = clean;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.click();
    }
  } catch {
    // ignore popup restrictions
  }
}

export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: isDark ? "#151514" : "#f6f4ef" });
  } catch {
    // safe no-op on platforms where StatusBar API is unavailable or edge-to-edge overrides color
  }
}

export async function saveOrShareTextFile(
  filename: string,
  content: string,
  mimeType: string
): Promise<"shared" | "cancelled" | "downloaded" | "failed"> {
  if (isNativeApp()) {
    try {
      const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
        import("@capacitor/filesystem"),
        import("@capacitor/share")
      ]);
      const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
      const writeRes = await Filesystem.writeFile({
        path: `exports/${safeName}`,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true
      });
      await Share.share({
        title: filename,
        url: writeRes.uri,
        dialogTitle: filename
      });
      return "shared";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "");
      return /cancel|dismiss|abort/i.test(msg) ? "cancelled" : "failed";
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

export function bindNativeBackButton(onBack: () => boolean): () => void {
  if (!isNativeApp()) return () => {};
  let disposed = false;
  let removeHandle: (() => Promise<void>) | null = null;

  void import("@capacitor/app")
    .then(async ({ App }) => {
      if (disposed) return;
      const listener = await App.addListener("backButton", () => {
        const handled = onBack();
        if (!handled) {
          void App.exitApp();
        }
      });
      if (disposed) {
        void listener.remove();
      } else {
        removeHandle = () => listener.remove();
      }
    })
    .catch(() => {
      // ignore if App plugin unavailable
    });

  return () => {
    disposed = true;
    if (removeHandle) void removeHandle();
  };
}
