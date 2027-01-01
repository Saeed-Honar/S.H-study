/* Native Capacitor bridge — zero static @capacitor/* imports so web bundle stays lean */

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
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
  try {
    const win = window.open(url, isNativeApp() ? "_system" : "_blank", "noopener,noreferrer");
    if (!win) {
      const a = document.createElement("a");
      a.href = url;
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
      const writeRes = await Filesystem.writeFile({
        path: filename,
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
