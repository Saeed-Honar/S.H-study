export function ensureChMaps(targetRoot: string): { count: number; bytes: number };
export function generateOtaManifest(
  distDir: string,
  rootDir: string
): {
  fileCount: number;
  otaHash: string;
  otaCodeHash: string;
  apkVersion: string;
  minApkVersion: string;
};
export function shouldSkipForApk(relPosix: string): boolean;
export function classifyOtaKind(relPosix: string): "c" | "d";
