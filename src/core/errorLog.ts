/* Error Log: local ring buffer of recent client errors for diagnostics (no tokens or profile data) */
import { APP_VERSION } from "./constants";
import { lsGet, lsRemove, lsSet } from "./safeStorage";

const ERROR_LOG_KEY = "elitemd_error_log_v1";
const MAX_ENTRIES = 20;

export interface ClientErrorEntry {
  at: string;
  version: string;
  source: string;
  message: string;
  stack?: string;
}

export function isChunkLoadError(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === "string"
        ? err
        : "";
  return /ChunkLoadError|Loading chunk \d+ failed|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    text
  );
}

function sanitizeText(raw: string, maxLen: number): string {
  return String(raw || "")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/sb_(?:publishable|secret)_[A-Za-z0-9._-]+/gi, "[redacted-key]")
    .replace(/access_token["']?\s*[:=]\s*["']?[^"'\s&}]+/gi, "access_token=[redacted]")
    .replace(/refresh_token["']?\s*[:=]\s*["']?[^"'\s&}]+/gi, "refresh_token=[redacted]")
    .trim()
    .slice(0, maxLen);
}

export function readClientErrors(): ClientErrorEntry[] {
  const raw = lsGet(ERROR_LOG_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ClientErrorEntry[]).slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function recordClientError(source: string, err: unknown): void {
  const msg =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === "string"
        ? err
        : "Unknown error";
  if (/ResizeObserver loop/i.test(msg)) return;
  const entry: ClientErrorEntry = {
    at: new Date().toISOString(),
    version: APP_VERSION,
    source: sanitizeText(source, 40),
    message: sanitizeText(msg, 320),
    stack: err instanceof Error && err.stack ? sanitizeText(err.stack, 480) : undefined
  };
  const next = [...readClientErrors(), entry].slice(-MAX_ENTRIES);
  lsSet(ERROR_LOG_KEY, JSON.stringify(next));
}

export function clearClientErrors(): void {
  lsRemove(ERROR_LOG_KEY);
}

export function buildDiagnosticReport(extra: Record<string, string | number | boolean> = {}): string {
  return JSON.stringify(
    {
      version: APP_VERSION,
      generatedAt: new Date().toISOString(),
      online: typeof navigator !== "undefined" ? navigator.onLine : true,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      ...extra,
      errors: readClientErrors()
    },
    null,
    2
  );
}
