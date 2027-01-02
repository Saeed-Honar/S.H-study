import type { Profile } from "../types";
import { ACTIVE_USER_KEY, AUTH_RESET_EPOCH, AUTH_RESET_KEY, DATA_RESET_EPOCH, PUZZLES_COMPLETE } from "./constants";
import { lsGet, lsKeys, lsRemove, lsSet } from "./safeStorage";
import { state } from "./store";

export { lsGet, lsKeys, lsRemove, lsSet };

const LS_PROFILE_MIRROR_MAX_BYTES = 256_000;
export const BACKUP_MAX_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function safeRecord<T>(val: unknown): Record<string, T> {
  if (!isPlainRecord(val)) return {};
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(val)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v as T;
  }
  return out;
}

const DB_NAME = "mcgee_study_db";
const STORE_NAME = "profiles";
let dbPromise: Promise<IDBDatabase | null> | null = null;
let schedulePushHook: ((immediate?: boolean, useKeepalive?: boolean) => void) | null = null;

export function registerSchedulePush(fn: (immediate?: boolean, useKeepalive?: boolean) => void): void {
  schedulePushHook = fn;
}

function openDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "code" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export function defaultProfile(code: string): Profile {
  return {
    code,
    displayName: code,
    pwHash: "",
    pwSalt: "",
    resetEpoch: DATA_RESET_EPOCH,
    puzzles: 0,
    completed: {},
    bookmarks: {},
    deletedBookmarks: {},
    notes: {},
    savedChunks: {},
    deletedChunks: {},
    savedQuestions: {},
    deletedQuestions: {},
    quizAnswers: {},
    quizStats: {},
    quizProgress: {},
    dailyLog: {},
    slideProgress: {},
    totalMinutes: 0,
    lastPosition: null,
    streak: { count: 0, lastDate: null },
    uiFlags: {},
    updatedAt: new Date().toISOString()
  };
}

export function normalizeProfile(raw: Partial<Profile> | null | undefined, code: string): Profile {
  const base = defaultProfile(code);
  const src = isPlainRecord(raw) ? raw : {};
  const rawDisplayName = typeof src.displayName === "string" ? src.displayName.trim().slice(0, 80) : "";
  const rawStreak = isPlainRecord(src.streak) ? src.streak : null;
  const completed = safeRecord<boolean | number>(src.completed);
  const p: Profile = {
    code,
    displayName: rawDisplayName || base.displayName,
    pwHash: typeof src.pwHash === "string" ? src.pwHash : "",
    pwSalt: typeof src.pwSalt === "string" ? src.pwSalt : "",
    resetEpoch: typeof src.resetEpoch === "number" && Number.isFinite(src.resetEpoch) ? Math.max(0, src.resetEpoch) : 0,
    puzzles:
      typeof src.puzzles === "number" && Number.isFinite(src.puzzles)
        ? Math.max(0, Math.floor(src.puzzles))
        : Object.keys(completed).length * PUZZLES_COMPLETE,
    completed,
    bookmarks: safeRecord<boolean>(src.bookmarks),
    deletedBookmarks: safeRecord<number>(src.deletedBookmarks),
    notes: safeRecord<string>(src.notes),
    savedChunks: safeRecord<Profile["savedChunks"][string]>(src.savedChunks),
    deletedChunks: safeRecord<number>(src.deletedChunks),
    savedQuestions: safeRecord<Profile["savedQuestions"][string]>(src.savedQuestions),
    deletedQuestions: safeRecord<number>(src.deletedQuestions),
    quizAnswers: safeRecord<Profile["quizAnswers"][string]>(src.quizAnswers),
    quizStats: safeRecord<Profile["quizStats"][string]>(src.quizStats),
    quizProgress: safeRecord<Profile["quizProgress"][string]>(src.quizProgress),
    dailyLog: safeRecord<Profile["dailyLog"][string]>(src.dailyLog),
    slideProgress: safeRecord<number>(src.slideProgress),
    totalMinutes:
      typeof src.totalMinutes === "number" && Number.isFinite(src.totalMinutes)
        ? Math.max(0, Math.floor(src.totalMinutes))
        : 0,
    lastPosition: isPlainRecord(src.lastPosition) ? (src.lastPosition as unknown as Profile["lastPosition"]) : null,
    streak: {
      count:
        rawStreak && typeof rawStreak.count === "number" && Number.isFinite(rawStreak.count)
          ? Math.max(0, Math.floor(rawStreak.count))
          : 0,
      lastDate: rawStreak && typeof rawStreak.lastDate === "string" ? rawStreak.lastDate.slice(0, 32) : null
    },
    uiFlags: safeRecord<boolean | number>(src.uiFlags),
    updatedAt: typeof src.updatedAt === "string" && src.updatedAt ? src.updatedAt : base.updatedAt
  };
  return p;
}

export function sanitizeImportedProfile(
  raw: unknown,
  currentProfile: Pick<Profile, "code" | "pwHash" | "pwSalt">
): Profile | null {
  if (!isPlainRecord(raw)) return null;
  const normalized = normalizeProfile(raw as Partial<Profile>, currentProfile.code);
  // Never allow an imported JSON file to overwrite local auth hashes or account code
  normalized.code = currentProfile.code;
  normalized.pwHash = currentProfile.pwHash;
  normalized.pwSalt = currentProfile.pwSalt;
  return normalized;
}

function applyResetEpochIfNeeded(profile: Profile): Profile {
  if ((Number(profile.resetEpoch) || 0) >= DATA_RESET_EPOCH) return profile;
  const fresh = defaultProfile(profile.code);
  fresh.displayName = profile.displayName || profile.code;
  fresh.pwHash = profile.pwHash || "";
  fresh.pwSalt = profile.pwSalt || "";
  fresh.resetEpoch = DATA_RESET_EPOCH;
  fresh.updatedAt = new Date().toISOString();
  return fresh;
}

export async function loadLocalProfile(code: string): Promise<Profile> {
  const db = await openDB();
  if (db) {
    const fromDb = await new Promise<Partial<Profile> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(code);
        req.onsuccess = () => resolve((req.result as Partial<Profile>) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (fromDb) {
      const p = normalizeProfile(fromDb, code);
      const checked = applyResetEpochIfNeeded(p);
      if (checked !== p) await saveLocalOnly(checked);
      return checked;
    }
  }
  const raw = lsGet(`mcgee_profile_${code}`);
  if (raw) {
    try {
      const p = normalizeProfile(JSON.parse(raw) as Partial<Profile>, code);
      const checked = applyResetEpochIfNeeded(p);
      if (checked !== p) await saveLocalOnly(checked);
      return checked;
    } catch {
      // ignore corrupt storage
    }
  }
  return defaultProfile(code);
}

const pendingLsWrites = new Map<string, { profile: Profile; idbOk: boolean }>();
const oversizedMirrorCodes = new Set<string>();
let lsFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function writeProfileMirror(code: string, profile: Profile, idbOk: boolean): boolean {
  const key = `mcgee_profile_${code}`;
  let serialized = "";
  try {
    serialized = JSON.stringify(profile);
  } catch {
    return false;
  }
  // If IndexedDB persisted successfully and the profile grew large, drop the redundant
  // localStorage mirror to protect the ~5MB quota and avoid main-thread write stalls.
  if (idbOk && serialized.length > LS_PROFILE_MIRROR_MAX_BYTES) {
    oversizedMirrorCodes.add(code);
    lsRemove(key);
    return false;
  }
  oversizedMirrorCodes.delete(code);
  return lsSet(key, serialized);
}

function flushLocalStorageMirror(): void {
  if (lsFlushTimer) {
    clearTimeout(lsFlushTimer);
    lsFlushTimer = null;
  }
  for (const [code, entry] of pendingLsWrites.entries()) {
    writeProfileMirror(code, entry.profile, entry.idbOk);
  }
  pendingLsWrites.clear();
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", flushLocalStorageMirror);
}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushLocalStorageMirror();
  });
}

export async function saveLocalOnly(profile: Profile | null | undefined): Promise<void> {
  if (!profile || !profile.code) return;
  let idbOk = false;
  const db = await openDB();
  if (db) {
    idbOk = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(profile);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
  if (!idbOk) {
    // Flush immediately when IndexedDB is unavailable or failed so subsequent reads never miss writes
    oversizedMirrorCodes.delete(profile.code);
    pendingLsWrites.delete(profile.code);
    writeProfileMirror(profile.code, profile, false);
    return;
  }
  if (oversizedMirrorCodes.has(profile.code)) return;
  pendingLsWrites.set(profile.code, { profile, idbOk });
  if (!lsFlushTimer) lsFlushTimer = setTimeout(flushLocalStorageMirror, 800);
}

export async function deleteLocalProfile(code: string): Promise<void> {
  if (!code) return;
  pendingLsWrites.delete(code);
  oversizedMirrorCodes.delete(code);
  lsRemove(`mcgee_profile_${code}`);
  const db = await openDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(code);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export async function saveAndSync(profile: Profile | null | undefined, immediate = false): Promise<void> {
  if (!profile) return;
  profile.updatedAt = new Date().toISOString();
  await saveLocalOnly(profile);
  if (schedulePushHook) schedulePushHook(immediate, false);
}

export async function enforceAuthResetEpoch(): Promise<boolean> {
  const seen = Number(lsGet(AUTH_RESET_KEY) || 0);
  if (seen >= AUTH_RESET_EPOCH) return false;
  lsRemove(ACTIVE_USER_KEY);
  lsKeys()
    .filter((k) => k.startsWith("mcgee_profile_"))
    .forEach((k) => lsRemove(k));
  lsSet(AUTH_RESET_KEY, String(AUTH_RESET_EPOCH));
  const db = await openDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  state.isAuthenticated = false;
  state.userCode = "";
  state.profile = null;
  state.activeChapter = null;
  state.view = "login";
  state.authMode = "login";
  return true;
}
