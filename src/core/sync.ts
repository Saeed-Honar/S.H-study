import type { Profile, SupabaseConfig } from "../types";
import { PUZZLES_COMPLETE } from "./constants";
import { hooks, state, syncMeta } from "./store";
import { normalizeProfile, registerSchedulePush, saveLocalOnly } from "./storage";
import { showToast } from "./utils";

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

function supabaseHeaders(anonKey: string, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: anonKey, ...extra };
  if (!anonKey.startsWith("sb_publishable_")) h.Authorization = `Bearer ${anonKey}`;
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
  try {
    localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    // ignore storage errors
  }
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
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} دقیقه پیش`;
  try {
    return new Date(ms).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function getSyncStatusSummary(): string {
  const last = formatLastSyncTime();
  if (isDeviceOffline() || syncMeta.isOffline) {
    const q = syncMeta.pushDirty ? " · در صف همگام‌سازی" : "";
    return `آفلاین · ذخیره روی دستگاه${q}`;
  }
  if (syncMeta.state === "syncing") return "در حال همگام‌سازی...";
  if (syncMeta.state === "error") {
    return syncMeta.retryInSec > 0
      ? `خطای اتصال · تلاش مجدد تا ${syncMeta.retryInSec} ثانیه`
      : "خطای اتصال سرور";
  }
  if (syncMeta.state === "synced") {
    return last ? `همگام (${last})` : "همگام با سرور";
  }
  return syncMeta.pushDirty ? "ذخیره محلی · در صف همگام‌سازی" : "ذخیره محلی";
}

export async function retrySyncNow(quiet = false): Promise<boolean> {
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
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=*`;
  const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
  if (!resp.ok) throw new Error(`Supabase GET ${resp.status}`);
  const rows = (await resp.json()) as SupabaseProfileRow[];
  return rows && rows.length ? rows[0] : null;
}

async function supabaseFetchUpdatedAt(code: string): Promise<string | null> {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=updated_at`;
  const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<{ updated_at?: string }>;
  return rows && rows.length ? rows[0].updated_at || null : null;
}

export async function supabaseUpsertProfile(profile: Profile, useKeepalive = false): Promise<boolean> {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return false;
  const endpoint = `${cfg.url}/rest/v1/study_profiles?on_conflict=code`;
  const body = {
    code: profile.code,
    display_name: profile.displayName || profile.code,
    puzzles: profile.puzzles || 0,
    data: profile,
    updated_at: profile.updatedAt || new Date().toISOString()
  };
  const payloadStr = JSON.stringify(body);
  const opts: RequestInit = {
    method: "POST",
    headers: supabaseHeaders(cfg.anonKey, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    }),
    body: payloadStr
  };
  if (useKeepalive || payloadStr.length < 60000) opts.keepalive = true;
  const resp = await fetch(endpoint, opts);
  if (!resp.ok) throw new Error(`Supabase UPSERT ${resp.status}`);
  syncMeta.lastKnownRemoteUpdatedAt = body.updated_at;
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
  const rawChunks = { ...(localP.savedChunks || {}), ...(remoteP.savedChunks || {}) };
  const mergedChunks: Profile["savedChunks"] = {};
  for (const [cid, chunk] of Object.entries(rawChunks)) {
    if ((chunk.savedAt || 0) > (mergedDeleted[cid] || 0)) mergedChunks[cid] = chunk;
  }

  const mergedDelQ = { ...(localP.deletedQuestions || {}), ...(remoteP.deletedQuestions || {}) };
  const rawSavedQ = { ...(localP.savedQuestions || {}), ...(remoteP.savedQuestions || {}) };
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
    if (!lp || (prog?.updatedAt || 0) >= (lp.updatedAt || 0)) {
      const seen = Array.from(new Set([...(lp?.seenIds || []), ...(prog?.seenIds || [])]));
      const sameRound = lp && prog && (lp.round || 1) === (prog.round || 1);
      mergedQuizProgress[scope] = {
        lastIndex: (prog?.updatedAt || 0) >= (lp?.updatedAt || 0) ? (prog?.lastIndex || 0) : (lp?.lastIndex || 0),
        round: Math.max(lp?.round || 1, prog?.round || 1),
        seenIds: sameRound
          ? seen
          : (prog?.round || 1) >= (lp?.round || 1)
            ? prog?.seenIds || []
            : lp?.seenIds || [],
        updatedAt: Math.max(lp?.updatedAt || 0, prog?.updatedAt || 0)
      };
    }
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
    bookmarks: { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) },
    slideProgress: mergedSlideProg,
    totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
    streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
    updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
  };
}

export async function pullAndMerge(forceFull = false, quiet = true): Promise<boolean> {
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
          c: Object.keys(p.completed || {}).length,
          s: Object.keys(p.savedChunks || {}).length,
          sq: Object.keys(p.savedQuestions || {}).length,
          qa: Object.keys(p.quizAnswers || {}).length,
          qp: Object.keys(p.quizProgress || {}).length,
          dl: p.dailyLog || {},
          p: p.puzzles,
          m: p.totalMinutes,
          n: p.notes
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
  } catch {
    syncMeta.isOffline = isDeviceOffline();
    if (syncMeta.isOffline) {
      cancelAutoRetry();
      syncMeta.state = "local";
    } else {
      syncMeta.state = "error";
      scheduleAutoRetry();
    }
    hooks.updateChrome();
    if (!quiet) showToast(syncMeta.isOffline ? "آفلاین هستید؛ تغییرات محلی حفظ شد" : "خطا در اتصال به سرور");
    return false;
  } finally {
    syncInFlight = false;
  }
}

export function schedulePush(immediate = false, useKeepalive = false): void {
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
  } catch {
    syncMeta.pushDirty = true;
    syncMeta.isOffline = isDeviceOffline();
    if (syncMeta.isOffline) {
      cancelAutoRetry();
      syncMeta.state = "local";
    } else {
      syncMeta.state = "error";
      scheduleAutoRetry();
    }
  } finally {
    pushRunning = false;
    hooks.updateChrome();
  }
}
