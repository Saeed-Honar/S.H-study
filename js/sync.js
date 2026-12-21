/* Sync: Supabase REST client, profile merge & debounced cloud push */
import { PUZZLES_COMPLETE } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { normalizeProfile, saveLocalOnly } from "./storage.js";
import { showToast } from "./utils.js";

/* Supabase REST client with debounced push to avoid aborted overlapping POSTs */
export function getSupabaseConfig() {
  const cleanBase = (u) => (u || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  const fileCfg = window.SH_SUPABASE_CONFIG || {};
  const url = cleanBase(fileCfg.url);
  const anonKey = (fileCfg.anonKey || "").trim();
  return { url, anonKey, enabled: Boolean(url && anonKey) };
}

function supabaseHeaders(anonKey, extra = {}) {
  const h = { apikey: anonKey, ...extra };
  if (!anonKey.startsWith("sb_publishable_")) h.Authorization = `Bearer ${anonKey}`;
  return h;
}


let syncInFlight = false;
let pushRunning = false;

let pushDebounceTimer = null;

export async function supabaseFetchProfile(code) {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=*`;
  const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
  if (!resp.ok) throw new Error(`Supabase GET ${resp.status}`);
  const rows = await resp.json();
  return rows && rows.length ? rows[0] : null;
}

async function supabaseFetchUpdatedAt(code) {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=updated_at`;
  const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
  if (!resp.ok) return null;
  const rows = await resp.json();
  return rows && rows.length ? rows[0].updated_at : null;
}

export async function supabaseUpsertProfile(profile, useKeepalive = false) {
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
  const opts = {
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

export function mergeProfiles(localP, remoteData) {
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
  const localTime = Date.parse(localP.updatedAt || 0) || 0;
  const remoteTime = Date.parse(remoteP.updatedAt || 0) || 0;
  const newer = remoteTime >= localTime ? remoteP : localP;

  const mergedCompleted = { ...(localP.completed || {}), ...(remoteP.completed || {}) };
  const mergedDeleted = { ...(localP.deletedChunks || {}), ...(remoteP.deletedChunks || {}) };
  const rawChunks = { ...(localP.savedChunks || {}), ...(remoteP.savedChunks || {}) };
  const mergedChunks = {};
  for (const [cid, chunk] of Object.entries(rawChunks)) {
    if ((chunk.savedAt || 0) > (mergedDeleted[cid] || 0)) mergedChunks[cid] = chunk;
  }

  const mergedDelQ = { ...(localP.deletedQuestions || {}), ...(remoteP.deletedQuestions || {}) };
  const rawSavedQ = { ...(localP.savedQuestions || {}), ...(remoteP.savedQuestions || {}) };
  const mergedSavedQ = {};
  for (const [qid, item] of Object.entries(rawSavedQ)) {
    if ((item.savedAt || 0) > (mergedDelQ[qid] || 0)) mergedSavedQ[qid] = item;
  }

  const mergedQuizAns = { ...(localP.quizAnswers || {}) };
  for (const [qid, ans] of Object.entries(remoteP.quizAnswers || {})) {
    const localAns = mergedQuizAns[qid];
    if (!localAns || (ans.answeredAt || 0) > (localAns.answeredAt || 0)) mergedQuizAns[qid] = ans;
  }

  const mergedNotes = remoteTime >= localTime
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
    notes: mergedNotes,
    bookmarks: { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) },
    slideProgress: mergedSlideProg,
    totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
    streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
    updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
  };
}

export async function pullAndMerge(forceFull = false, quiet = true) {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled || !state.profile || syncInFlight || pushRunning) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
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
        hooks.updateChrome();
        return false;
      }
    }

    const row = await supabaseFetchProfile(state.profile.code);
    let changed = false;
    if (row && row.data) {
      const snap = (p) => JSON.stringify({
        c: Object.keys(p.completed || {}).length,
        s: Object.keys(p.savedChunks || {}).length,
        sq: Object.keys(p.savedQuestions || {}).length,
        qa: Object.keys(p.quizAnswers || {}).length,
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
    hooks.updateChrome();
    if (changed) hooks.render(false, false);
    if (!quiet) showToast("همگام‌سازی کامل شد");
    return changed;
  } catch (_) {
    syncMeta.state = typeof navigator !== "undefined" && navigator.onLine === false ? "local" : "error";
    hooks.updateChrome();
    if (!quiet) showToast("خطا در اتصال به سرور");
    return false;
  } finally {
    syncInFlight = false;
  }
}

export function schedulePush(immediate = false, useKeepalive = false) {
  if (pushDebounceTimer) { clearTimeout(pushDebounceTimer); pushDebounceTimer = null; }
  if (immediate) {
    pushProfileNow(useKeepalive);
    return;
  }
  syncMeta.pushDirty = true;
  pushDebounceTimer = setTimeout(() => {
    pushDebounceTimer = null;
    pushProfileNow(false);
  }, 450);
}

export async function pushProfileNow(useKeepalive = false) {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled || !state.profile) {
    syncMeta.state = "local";
    hooks.updateChrome();
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    syncMeta.pushDirty = true;
    syncMeta.state = "local";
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
  } catch (_) {
    syncMeta.pushDirty = true;
    syncMeta.state = "error";
  } finally {
    pushRunning = false;
    hooks.updateChrome();
  }
}
