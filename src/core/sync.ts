import type { Profile, SupabaseConfig } from "../types";
import { LOCAL_GUEST_DISPLAY_NAME, PUZZLES_COMPLETE, isLocalGuest } from "./constants";
import { hooks, state, syncMeta } from "./store";
import { lsGet, lsRemove, lsSet } from "./safeStorage";
import { normalizeProfile, registerSchedulePush, saveLocalOnly } from "./storage";
import { enDigitsToFa, formatRelativePersianTime, showToast } from "./utils";

export interface SupabaseProfileRow {
  code: string;
  display_name?: string;
  puzzles?: number;
  data?: Partial<Profile>;
  updated_at?: string;
}

export function getSupabaseConfig(): SupabaseConfig {
  const cleanBase = (u?: string) => (u || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  const fileCfg = (typeof window !== "undefined" && window.SH_SUPABASE_CONFIG) || {};
  const url = cleanBase(fileCfg.url);
  const anonKey = (fileCfg.anonKey || "").trim();
  return { url, anonKey, enabled: Boolean(url && anonKey) };
}

const SB_SESSION_KEY = "elitemd_sb_session_v1";
const SB_FETCH_TIMEOUT_MS = 12000;
const SB_AUTH_TIMEOUT_MS = 6000;
const SB_KEEPALIVE_MAX_BYTES = 48000;
const SB_MAX_DATA_BYTES = 2000000;
let syncCapWarnedThisSession = false;

let refreshInFlight: Promise<string | null> | null = null;

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(str).byteLength;
  return str.length * 2;
}

async function fetchSb(url: string, opts: RequestInit = {}, timeoutMs = SB_FETCH_TIMEOUT_MS): Promise<Response> {
  if (typeof AbortController === "undefined") return fetch(url, opts);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

class SyncAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SyncAuthError";
    this.status = status;
  }
}

export function isNetworkUnreachableError(err: unknown): boolean {
  if (!err || err instanceof SyncAuthError) return false;
  const name = err instanceof Error ? err.name : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|abort|failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_name_not_resolved/i.test(msg);
}

export interface SupabaseAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user_id: string;
  email: string;
}

export function usernameToAuthEmail(username: string): string {
  const clean = username.trim().toLowerCase();
  if (/^[a-z0-9._-]{2,}$/.test(clean)) return `${clean}@scrub.local`;
  let h = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const safe = clean.replace(/[^a-z0-9]+/g, "").slice(0, 12) || "u";
  return `${safe}-${(h >>> 0).toString(36)}@scrub.local`;
}

export function readSupabaseSession(): SupabaseAuthSession | null {
  try {
    const raw = lsGet(SB_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SupabaseAuthSession;
    return s && s.access_token && s.user_id ? s : null;
  } catch {
    return null;
  }
}

function saveSupabaseSession(data: {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id?: string; email?: string };
}): SupabaseAuthSession | null {
  if (!data?.access_token || !data?.user?.id) return null;
  const session: SupabaseAuthSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || "",
    expires_at: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
    user_id: data.user.id,
    email: data.user.email || ""
  };
  lsSet(SB_SESSION_KEY, JSON.stringify(session));
  return session;
}

export function clearSupabaseSession(): void {
  lsRemove(SB_SESSION_KEY);
}

export async function supabaseAuthSignUp(
  username: string,
  password: string
): Promise<{ ok: boolean; session?: SupabaseAuthSession; alreadyExists?: boolean; error?: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return { ok: false, error: "disabled" };
  const email = usernameToAuthEmail(username);
  const resp = await fetchSb(
    `${cfg.url}/auth/v1/signup`,
    {
      method: "POST",
      headers: { apikey: cfg.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, data: { username: username.trim() } })
    },
    SB_AUTH_TIMEOUT_MS
  );
  const body = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string };
    msg?: string;
    error_description?: string;
    error_code?: string;
  };
  if (!resp.ok) {
    const code = (body.error_code || body.msg || body.error_description || "").toLowerCase();
    if (code.includes("already") || resp.status === 422) {
      return { ok: false, alreadyExists: true, error: body.msg || body.error_description };
    }
    return { ok: false, error: body.msg || body.error_description || `Auth signup ${resp.status}` };
  }
  const session = saveSupabaseSession(body);
  if (!session) return { ok: false, error: "confirm_email_enabled" };
  syncMeta.needsReauth = false;
  syncMeta.lastError = "";
  return { ok: true, session };
}

export async function supabaseAuthSignIn(
  username: string,
  password: string
): Promise<{ ok: boolean; session?: SupabaseAuthSession; invalidCreds?: boolean; error?: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return { ok: false, error: "disabled" };
  const email = usernameToAuthEmail(username);
  const resp = await fetchSb(
    `${cfg.url}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: cfg.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    },
    SB_AUTH_TIMEOUT_MS
  );
  const body = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string };
    msg?: string;
    error_description?: string;
    error_code?: string;
  };
  if (!resp.ok) {
    const code = (body.error_code || body.msg || body.error_description || "").toLowerCase();
    const invalidCreds = resp.status === 400 && (code.includes("invalid") || code.includes("credential"));
    return { ok: false, invalidCreds, error: body.msg || body.error_description || `Auth signin ${resp.status}` };
  }
  const session = saveSupabaseSession(body);
  if (!session) return { ok: false, error: "missing_session" };
  syncMeta.needsReauth = false;
  syncMeta.lastError = "";
  return { ok: true, session };
}

export async function supabaseAuthSignOut(): Promise<void> {
  const cfg = getSupabaseConfig();
  const s = readSupabaseSession();
  clearSupabaseSession();
  if (!cfg.enabled || !s?.access_token) return;
  try {
    await fetchSb(
      `${cfg.url}/auth/v1/logout`,
      {
        method: "POST",
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${s.access_token}` }
      },
      4000
    );
  } catch {
    // ignore offline logout errors
  }
}

async function getValidAccessToken(): Promise<string | null> {
  const s = readSupabaseSession();
  if (!s) {
    syncMeta.needsReauth = true;
    return null;
  }
  if (s.expires_at > Date.now() + 60000) return s.access_token;
  if (!s.refresh_token) {
    clearSupabaseSession();
    syncMeta.needsReauth = true;
    return null;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.enabled || isDeviceOffline()) return s.access_token;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const resp = await fetchSb(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { apikey: cfg.anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      });
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        clearSupabaseSession();
        syncMeta.needsReauth = true;
        return null;
      }
      if (!resp.ok) return s.access_token;
      const data = await resp.json();
      const next = saveSupabaseSession(data);
      if (next?.access_token) {
        syncMeta.needsReauth = false;
        return next.access_token;
      }
      clearSupabaseSession();
      syncMeta.needsReauth = true;
      return null;
    } catch {
      return s.access_token;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function supabaseHeaders(
  anonKey: string,
  extra: Record<string, string> = {},
  accessToken?: string | null
): Record<string, string> {
  const h: Record<string, string> = { apikey: anonKey, ...extra };
  if (accessToken) h.Authorization = `Bearer ${accessToken}`;
  else if (!anonKey.startsWith("sb_publishable_")) h.Authorization = `Bearer ${anonKey}`;
  return h;
}

const LAST_SYNC_KEY = "elitemd_last_sync_at";
const RETRY_DELAYS_SEC = [5, 10, 20, 30] as const;

let syncInFlight = false;
let pushRunning = false;
let pushDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let retryTickTimer: ReturnType<typeof setInterval> | null = null;

function isDeviceOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function recordSyncedNow(): void {
  const iso = new Date().toISOString();
  syncMeta.lastSyncedAt = iso;
  lsSet(LAST_SYNC_KEY, iso);
  cancelAutoRetry();
}

export function cancelAutoRetry(): void {
  if (retryTickTimer) {
    clearInterval(retryTickTimer);
    retryTickTimer = null;
  }
  syncMeta.retryInSec = 0;
  retryAttempt = 0;
}

function scheduleAutoRetry(): void {
  if (isDeviceOffline() || retryTickTimer || !state.profile) return;
  const delaySec = RETRY_DELAYS_SEC[Math.min(retryAttempt, RETRY_DELAYS_SEC.length - 1)];
  retryAttempt += 1;
  syncMeta.retryInSec = delaySec;
  hooks.updateChrome();
  retryTickTimer = setInterval(() => {
    if (isDeviceOffline() || !state.isAuthenticated || !state.profile) {
      cancelAutoRetry();
      hooks.updateChrome();
      return;
    }
    syncMeta.retryInSec = Math.max(0, syncMeta.retryInSec - 1);
    if (syncMeta.retryInSec <= 0) {
      if (retryTickTimer) clearInterval(retryTickTimer);
      retryTickTimer = null;
      void retrySyncNow(true);
    } else {
      hooks.updateChrome();
    }
  }, 1000);
}

export function formatLastSyncTime(isoStr: string = syncMeta.lastSyncedAt): string {
  if (!isoStr) return "";
  const ms = Date.parse(isoStr);
  if (!ms) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "همین الان";
  if (diffSec < 3600) return `${enDigitsToFa(Math.floor(diffSec / 60))} دقیقه پیش`;
  return formatRelativePersianTime(ms);
}

export function getSyncStatusSummary(): string {
  if (isLocalGuest(state.userCode)) {
    return "حالت محلی (متصل نشده به حساب)";
  }
  const last = formatLastSyncTime();
  if (isDeviceOffline() || syncMeta.isOffline) {
    const q = syncMeta.pushDirty ? " · در صف همگام‌سازی" : "";
    return `آفلاین · ذخیره روی دستگاه${q}`;
  }
  if (syncMeta.needsReauth) {
    return "نیاز به ورود مجدد برای همگام‌سازی";
  }
  if (syncMeta.state === "syncing") return "در حال همگام‌سازی...";
  if (syncMeta.state === "error") {
    if (syncMeta.lastError === "payload_too_large") return "حجم اطلاعات بیش از سقف سرور (۲ مگابایت)";
    return syncMeta.retryInSec > 0
      ? `خطای اتصال · تلاش مجدد تا ${enDigitsToFa(syncMeta.retryInSec)} ثانیه`
      : "خطای اتصال سرور";
  }
  if (syncMeta.state === "synced") {
    return last ? `همگام (${last})` : "همگام با سرور";
  }
  return syncMeta.pushDirty ? "ذخیره محلی · در صف همگام‌سازی" : "ذخیره محلی";
}

export async function retrySyncNow(quiet = false): Promise<boolean> {
  if (isLocalGuest(state.userCode)) {
    cancelAutoRetry();
    syncMeta.state = "local";
    syncMeta.pushDirty = false;
    hooks.updateChrome();
    return false;
  }
  if (retryTickTimer) {
    clearInterval(retryTickTimer);
    retryTickTimer = null;
  }
  syncMeta.retryInSec = 0;
  syncMeta.isOffline = isDeviceOffline();
  if (syncMeta.isOffline) {
    syncMeta.state = "local";
    hooks.updateChrome();
    if (!quiet) showToast("اتصال اینترنت برقرار نیست؛ تغییرات روی دستگاه ذخیره می‌شوند");
    return false;
  }
  if (syncMeta.pushDirty) await pushProfileNow(false);
  return pullAndMerge(true, quiet);
}

export async function supabaseFetchProfile(code: string): Promise<SupabaseProfileRow | null> {
  if (isLocalGuest(code)) return null;
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const token = await getValidAccessToken();
  if (!token) throw new SyncAuthError(401, "Missing or expired Supabase session");
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=*`;
  const resp = await fetchSb(endpoint, { headers: supabaseHeaders(cfg.anonKey, {}, token), cache: "no-store" });
  if (resp.status === 401 || resp.status === 403) {
    syncMeta.needsReauth = true;
    throw new SyncAuthError(resp.status, `Supabase GET ${resp.status}`);
  }
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => "");
    throw new Error(`Supabase GET ${resp.status}${errTxt ? ` ${errTxt.slice(0, 140)}` : ""}`);
  }
  const rows = (await resp.json()) as SupabaseProfileRow[];
  return rows && rows.length ? rows[0] : null;
}

async function supabaseFetchUpdatedAt(code: string): Promise<string | null> {
  if (isLocalGuest(code)) return null;
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const token = await getValidAccessToken();
  if (!token) throw new SyncAuthError(401, "Missing or expired Supabase session");
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=updated_at`;
  const resp = await fetchSb(endpoint, { headers: supabaseHeaders(cfg.anonKey, {}, token), cache: "no-store" });
  if (resp.status === 401 || resp.status === 403) {
    syncMeta.needsReauth = true;
    throw new SyncAuthError(resp.status, `Supabase HEAD ${resp.status}`);
  }
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<{ updated_at?: string }>;
  return rows && rows.length ? rows[0].updated_at || null : null;
}

export async function supabaseUpsertProfile(profile: Profile, useKeepalive = false): Promise<boolean> {
  if (isLocalGuest(profile.code)) return false;
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return false;
  const token = await getValidAccessToken();
  if (!token) throw new SyncAuthError(401, "Missing or expired Supabase session");
  const session = readSupabaseSession();
  const endpoint = `${cfg.url}/rest/v1/study_profiles?on_conflict=code`;
  // Strip local-only password hashes from remote JSON once Supabase Auth user_id is linked
  const remoteData: Partial<Profile> = session?.user_id
    ? { ...profile, pwHash: "", pwSalt: "" }
    : profile;
  const dataBytes = utf8ByteLength(JSON.stringify(remoteData));
  if (dataBytes > SB_MAX_DATA_BYTES) {
    throw new Error("payload_too_large");
  }
  if (dataBytes >= Math.floor(SB_MAX_DATA_BYTES * 0.85) && !syncCapWarnedThisSession) {
    syncCapWarnedThisSession = true;
    showToast("هشدار: حجم اطلاعات همگام‌سازی به سقف ۲ مگابایت نزدیک شده است. یک فایل پشتیبان در تنظیمات بگیرید.");
  }
  const body: Record<string, unknown> = {
    code: profile.code,
    display_name: profile.displayName || profile.code,
    puzzles: profile.puzzles || 0,
    data: remoteData,
    updated_at: profile.updatedAt || new Date().toISOString()
  };
  if (session?.user_id) body.user_id = session.user_id;
  const payloadStr = JSON.stringify(body);
  const byteLen = utf8ByteLength(payloadStr);
  const opts: RequestInit = {
    method: "POST",
    headers: supabaseHeaders(
      cfg.anonKey,
      {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      token
    ),
    body: payloadStr
  };
  // Only enable keepalive on pagehide/unload AND strictly below Chrome/Safari's 64KB UTF-8 limit
  if (useKeepalive && byteLen < SB_KEEPALIVE_MAX_BYTES) opts.keepalive = true;
  const resp = await fetchSb(endpoint, opts);
  if (resp.status === 401 || resp.status === 403) {
    syncMeta.needsReauth = true;
    throw new SyncAuthError(resp.status, `Supabase UPSERT ${resp.status}`);
  }
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => "");
    throw new Error(`Supabase UPSERT ${resp.status}${errTxt ? ` ${errTxt.slice(0, 160)}` : ""}`);
  }
  syncMeta.needsReauth = false;
  syncMeta.lastError = "";
  syncMeta.lastKnownRemoteUpdatedAt = String(body.updated_at);
  return true;
}

export function mergeProfiles(localP: Profile, remoteData: Partial<Profile> | null | undefined): Profile {
  if (!remoteData) return localP;
  const remoteP = normalizeProfile(remoteData, localP.code);
  const localEpoch = Number(localP.resetEpoch) || 0;
  const remoteEpoch = Number(remoteP.resetEpoch) || 0;
  if (remoteEpoch !== localEpoch) {
    const winner = remoteEpoch > localEpoch ? remoteP : localP;
    return {
      ...winner,
      code: localP.code,
      displayName: winner.displayName || localP.displayName || localP.code,
      pwHash: remoteP.pwHash || localP.pwHash || "",
      pwSalt: remoteP.pwSalt || localP.pwSalt || "",
      resetEpoch: Math.max(localEpoch, remoteEpoch)
    };
  }
  const localTime = Date.parse(localP.updatedAt || "") || 0;
  const remoteTime = Date.parse(remoteP.updatedAt || "") || 0;
  const newer = remoteTime >= localTime ? remoteP : localP;

  const mergedCompleted = { ...(localP.completed || {}), ...(remoteP.completed || {}) };
  const mergedDeleted = { ...(localP.deletedChunks || {}), ...(remoteP.deletedChunks || {}) };
  const rawChunks: Profile["savedChunks"] = { ...(localP.savedChunks || {}) };
  for (const [cid, chunk] of Object.entries(remoteP.savedChunks || {})) {
    const lc = rawChunks[cid];
    if (!lc || (chunk.savedAt || 0) >= (lc.savedAt || 0)) rawChunks[cid] = chunk;
  }
  const mergedChunks: Profile["savedChunks"] = {};
  for (const [cid, chunk] of Object.entries(rawChunks)) {
    if ((chunk.savedAt || 0) > (mergedDeleted[cid] || 0)) mergedChunks[cid] = chunk;
  }

  const mergedDelQ = { ...(localP.deletedQuestions || {}), ...(remoteP.deletedQuestions || {}) };
  const rawSavedQ: Profile["savedQuestions"] = { ...(localP.savedQuestions || {}) };
  for (const [qid, item] of Object.entries(remoteP.savedQuestions || {})) {
    const lq = rawSavedQ[qid];
    if (!lq || (item.savedAt || 0) >= (lq.savedAt || 0)) rawSavedQ[qid] = item;
  }
  const mergedSavedQ: Profile["savedQuestions"] = {};
  for (const [qid, item] of Object.entries(rawSavedQ)) {
    if ((item.savedAt || 0) > (mergedDelQ[qid] || 0)) mergedSavedQ[qid] = item;
  }

  const mergedQuizAns = { ...(localP.quizAnswers || {}) };
  for (const [qid, ans] of Object.entries(remoteP.quizAnswers || {})) {
    const localAns = mergedQuizAns[qid];
    if (!localAns || (ans.answeredAt || 0) > (localAns.answeredAt || 0)) {
      mergedQuizAns[qid] = ans;
    }
  }

  const mergedNotes =
    remoteTime >= localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };

  const mergedSlideProg = { ...(localP.slideProgress || {}) };
  for (const [mid, val] of Object.entries(remoteP.slideProgress || {})) {
    mergedSlideProg[mid] = Math.max(mergedSlideProg[mid] || 0, Number(val) || 0);
  }

  const mergedQuizStats = { ...(localP.quizStats || {}) };
  for (const [qid, st] of Object.entries(remoteP.quizStats || {})) {
    const ls = mergedQuizStats[qid] || { ok: 0, err: 0, lastAt: 0 };
    mergedQuizStats[qid] = {
      ok: Math.max(ls.ok || 0, st?.ok || 0),
      err: Math.max(ls.err || 0, st?.err || 0),
      lastAt: Math.max(ls.lastAt || 0, st?.lastAt || 0)
    };
  }

  const mergedQuizProgress = { ...(localP.quizProgress || {}) };
  for (const [scope, prog] of Object.entries(remoteP.quizProgress || {})) {
    const lp = mergedQuizProgress[scope];
    const lpRound = lp?.round || 1;
    const rpRound = prog?.round || 1;
    const sameRound = Boolean(lp && prog && lpRound === rpRound);
    const seen = Array.from(new Set([...(lp?.seenIds || []), ...(prog?.seenIds || [])]));
    const remoteNewer = !lp || (prog?.updatedAt || 0) >= (lp.updatedAt || 0);
    mergedQuizProgress[scope] = {
      lastIndex: remoteNewer ? (prog?.lastIndex || 0) : (lp?.lastIndex || 0),
      round: Math.max(lpRound, rpRound),
      seenIds: sameRound
        ? seen
        : rpRound >= lpRound
          ? prog?.seenIds || []
          : lp?.seenIds || [],
      updatedAt: Math.max(lp?.updatedAt || 0, prog?.updatedAt || 0)
    };
  }

  const mergedDailyLog = { ...(localP.dailyLog || {}) };
  for (const [dayKey, entry] of Object.entries(remoteP.dailyLog || {})) {
    const le = mergedDailyLog[dayKey] || { puzzles: 0, minutes: 0, questions: 0, lessons: 0 };
    mergedDailyLog[dayKey] = {
      puzzles: Math.max(le.puzzles || 0, Number(entry?.puzzles) || 0),
      minutes: Math.max(le.minutes || 0, Number(entry?.minutes) || 0),
      questions: Math.max(le.questions || 0, Number(entry?.questions) || 0),
      lessons: Math.max(le.lessons || 0, Number(entry?.lessons) || 0)
    };
  }

  const correctQuizCount = Object.values(mergedQuizAns).filter((a) => a && a.correctEver).length;
  const minPuzzles = (Object.keys(mergedCompleted).length + correctQuizCount) * PUZZLES_COMPLETE;

  const mergedDelBm = { ...(localP.deletedBookmarks || {}), ...(remoteP.deletedBookmarks || {}) };
  const rawBookmarks = { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) };
  const mergedBookmarks: Profile["bookmarks"] = {};
  for (const [bid, val] of Object.entries(rawBookmarks)) {
    if (!val) continue;
    const delAt = mergedDelBm[bid] || 0;
    if (
      delAt === 0 ||
      (remoteP.bookmarks?.[bid] && remoteTime > delAt) ||
      (localP.bookmarks?.[bid] && localTime > delAt)
    ) {
      mergedBookmarks[bid] = true;
    }
  }

  const mergedUiFlags: Record<string, boolean | number> = {
    ...(localP.uiFlags || {}),
    ...(remoteP.uiFlags || {})
  };
  for (const [k, v] of Object.entries(localP.uiFlags || {})) {
    const rv = remoteP.uiFlags?.[k];
    if (v === true || rv === true) mergedUiFlags[k] = true;
    else if (typeof v === "number" && typeof rv === "number") mergedUiFlags[k] = Math.max(v, rv);
  }

  return {
    ...newer,
    code: localP.code,
    displayName: newer.displayName || localP.displayName || localP.code,
    pwHash: remoteP.pwHash || localP.pwHash || "",
    pwSalt: remoteP.pwSalt || localP.pwSalt || "",
    resetEpoch: Math.max(localEpoch, remoteEpoch),
    puzzles: Math.max(localP.puzzles || 0, remoteP.puzzles || 0, minPuzzles),
    completed: mergedCompleted,
    savedChunks: mergedChunks,
    deletedChunks: mergedDeleted,
    savedQuestions: mergedSavedQ,
    deletedQuestions: mergedDelQ,
    quizAnswers: mergedQuizAns,
    quizStats: mergedQuizStats,
    quizProgress: mergedQuizProgress,
    dailyLog: mergedDailyLog,
    notes: mergedNotes,
    bookmarks: mergedBookmarks,
    deletedBookmarks: mergedDelBm,
    slideProgress: mergedSlideProg,
    totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
    streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
    uiFlags: mergedUiFlags,
    updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
  };
}

export function hasGuestStudyData(p: Profile | null | undefined): boolean {
  if (!p) return false;
  return Boolean(
    Object.keys(p.completed || {}).length ||
      Object.keys(p.savedChunks || {}).length ||
      Object.keys(p.savedQuestions || {}).length ||
      Object.keys(p.quizAnswers || {}).length ||
      Object.keys(p.quizStats || {}).length ||
      Object.keys(p.quizProgress || {}).length ||
      Object.keys(p.bookmarks || {}).length ||
      Object.keys(p.notes || {}).length ||
      Object.keys(p.dailyLog || {}).length ||
      Object.keys(p.slideProgress || {}).length ||
      (p.totalMinutes || 0) > 0 ||
      (p.puzzles || 0) > 0
  );
}

export function mergeGuestIntoAccount(mainP: Profile, guestP: Profile): Profile {
  const merged = mergeProfiles(mainP, guestP);
  const mainStreak = mainP.streak || { count: 0, lastDate: null };
  const guestStreak = guestP.streak || { count: 0, lastDate: null };
  let bestStreak = mainStreak;
  if (guestStreak.lastDate && (!mainStreak.lastDate || guestStreak.lastDate > mainStreak.lastDate)) {
    bestStreak = guestStreak;
  } else if (guestStreak.lastDate && guestStreak.lastDate === mainStreak.lastDate) {
    bestStreak = { count: Math.max(mainStreak.count || 0, guestStreak.count || 0), lastDate: mainStreak.lastDate };
  }
  const keepMainName =
    mainP.displayName && mainP.displayName !== LOCAL_GUEST_DISPLAY_NAME ? mainP.displayName : mainP.code;
  return {
    ...merged,
    code: mainP.code,
    displayName: keepMainName,
    pwHash: mainP.pwHash || "",
    pwSalt: mainP.pwSalt || "",
    streak: bestStreak,
    updatedAt: new Date().toISOString()
  };
}

export function cancelScheduledPush(): void {
  if (pushDebounceTimer) {
    clearTimeout(pushDebounceTimer);
    pushDebounceTimer = null;
  }
}

export async function pullAndMerge(forceFull = false, quiet = true): Promise<boolean> {
  if (isLocalGuest(state.userCode) || isLocalGuest(state.profile?.code)) {
    cancelAutoRetry();
    syncMeta.state = "local";
    syncMeta.needsReauth = false;
    syncMeta.lastError = "";
    syncMeta.pushDirty = false;
    hooks.updateChrome();
    return false;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.enabled || !state.profile || syncInFlight || pushRunning) return false;
  syncMeta.isOffline = isDeviceOffline();
  if (syncMeta.isOffline) {
    cancelAutoRetry();
    syncMeta.state = "local";
    hooks.updateChrome();
    return false;
  }

  syncInFlight = true;
  try {
    syncMeta.state = "syncing";
    hooks.updateChrome();

    if (!forceFull && syncMeta.lastKnownRemoteUpdatedAt) {
      const remoteStamp = await supabaseFetchUpdatedAt(state.profile.code);
      if (remoteStamp && remoteStamp === syncMeta.lastKnownRemoteUpdatedAt) {
        syncMeta.state = "synced";
        recordSyncedNow();
        hooks.updateChrome();
        return false;
      }
    }

    const row = await supabaseFetchProfile(state.profile.code);
    let changed = false;
    if (row && row.data) {
      const snap = (p: Profile) =>
        JSON.stringify({
          dn: p.displayName,
          c: p.completed || {},
          s: Object.entries(p.savedChunks || {}).map(([k, v]) => [k, v.savedAt || 0, v.text?.length || 0]),
          sq: Object.entries(p.savedQuestions || {}).map(([k, v]) => [k, v.savedAt || 0]),
          qa: Object.entries(p.quizAnswers || {}).map(([k, v]) => [k, v.selectedIndex ?? -1, v.answeredAt || 0]),
          qp: p.quizProgress || {},
          bm: p.bookmarks || {},
          dl: p.dailyLog || {},
          p: p.puzzles,
          m: p.totalMinutes,
          n: p.notes || {}
        });
      const beforeStr = snap(state.profile);
      state.profile = mergeProfiles(state.profile, row.data);
      syncMeta.lastKnownRemoteUpdatedAt = row.updated_at || state.profile.updatedAt;
      await saveLocalOnly(state.profile);
      changed = beforeStr !== snap(state.profile);
    } else {
      await supabaseUpsertProfile(state.profile, false);
    }

    syncMeta.state = "synced";
    recordSyncedNow();
    hooks.updateChrome();
    if (changed) hooks.render(false, false);
    if (!quiet) showToast("همگام‌سازی کامل شد");
    return changed;
  } catch (err) {
    console.warn("[Scrub Sync] pullAndMerge failed:", err);
    syncMeta.isOffline = isDeviceOffline();
    if (syncMeta.isOffline) {
      cancelAutoRetry();
      syncMeta.state = "local";
    } else if (err instanceof SyncAuthError) {
      cancelAutoRetry();
      syncMeta.needsReauth = true;
      syncMeta.lastError = `auth_${err.status}`;
      syncMeta.state = "error";
    } else {
      syncMeta.lastError = err instanceof Error ? err.message : "network";
      syncMeta.state = "error";
      scheduleAutoRetry();
    }
    hooks.updateChrome();
    if (!quiet) {
      showToast(
        syncMeta.isOffline
          ? "آفلاین هستید؛ تغییرات محلی حفظ شد"
          : syncMeta.needsReauth
            ? "نشست همگام‌سازی منقضی شده؛ یک بار دوباره وارد شوید"
            : "خطا در اتصال به سرور"
      );
    }
    return false;
  } finally {
    syncInFlight = false;
  }
}

export function schedulePush(immediate = false, useKeepalive = false): void {
  if (isLocalGuest(state.userCode) || isLocalGuest(state.profile?.code)) {
    cancelScheduledPush();
    syncMeta.pushDirty = false;
    syncMeta.state = "local";
    return;
  }
  if (pushDebounceTimer) {
    clearTimeout(pushDebounceTimer);
    pushDebounceTimer = null;
  }
  if (immediate) {
    void pushProfileNow(useKeepalive);
    return;
  }
  syncMeta.pushDirty = true;
  pushDebounceTimer = setTimeout(() => {
    pushDebounceTimer = null;
    void pushProfileNow(false);
  }, 450);
}

registerSchedulePush(schedulePush);

export async function pushProfileNow(useKeepalive = false): Promise<void> {
  if (isLocalGuest(state.userCode) || isLocalGuest(state.profile?.code)) {
    cancelAutoRetry();
    syncMeta.pushDirty = false;
    syncMeta.needsReauth = false;
    syncMeta.lastError = "";
    syncMeta.state = "local";
    hooks.updateChrome();
    return;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.enabled || !state.profile) {
    syncMeta.state = "local";
    hooks.updateChrome();
    return;
  }
  syncMeta.isOffline = isDeviceOffline();
  if (syncMeta.isOffline) {
    syncMeta.pushDirty = true;
    syncMeta.state = "local";
    cancelAutoRetry();
    hooks.updateChrome();
    return;
  }
  syncMeta.pushDirty = true;
  if (pushRunning) return;

  pushRunning = true;
  try {
    while (syncMeta.pushDirty && state.profile) {
      syncMeta.pushDirty = false;
      syncMeta.state = "syncing";
      hooks.updateChrome();
      await supabaseUpsertProfile(state.profile, useKeepalive);
    }
    syncMeta.state = "synced";
    recordSyncedNow();
  } catch (err) {
    console.warn("[Scrub Sync] pushProfileNow failed:", err);
    syncMeta.pushDirty = true;
    syncMeta.isOffline = isDeviceOffline();
    if (syncMeta.isOffline) {
      cancelAutoRetry();
      syncMeta.state = "local";
    } else if (err instanceof SyncAuthError) {
      cancelAutoRetry();
      syncMeta.needsReauth = true;
      syncMeta.lastError = `auth_${err.status}`;
      syncMeta.state = "error";
    } else if (err instanceof Error && err.message === "payload_too_large") {
      cancelAutoRetry();
      syncMeta.lastError = "payload_too_large";
      syncMeta.state = "error";
    } else {
      syncMeta.lastError = err instanceof Error ? err.message : "network";
      syncMeta.state = "error";
      scheduleAutoRetry();
    }
  } finally {
    pushRunning = false;
    hooks.updateChrome();
  }
}
