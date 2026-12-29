import type { Profile } from "../types";
import { ACTIVE_USER_KEY, AUTH_RESET_EPOCH, AUTH_RESET_KEY, DATA_RESET_EPOCH, PUZZLES_COMPLETE } from "./constants";
import { state } from "./store";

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
      req.onerror = () => resolve(null);
    } catch {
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
    updatedAt: new Date().toISOString()
  };
}

export function normalizeProfile(raw: Partial<Profile> | null | undefined, code: string): Profile {
  const p: Profile = { ...defaultProfile(code), ...(raw || {}) };
  if (!p.deletedChunks) p.deletedChunks = {};
  if (!p.savedChunks) p.savedChunks = {};
  if (!p.savedQuestions) p.savedQuestions = {};
  if (!p.deletedQuestions) p.deletedQuestions = {};
  if (!p.quizAnswers) p.quizAnswers = {};
  if (!p.quizStats) p.quizStats = {};
  if (!p.quizProgress) p.quizProgress = {};
  if (!p.dailyLog) p.dailyLog = {};
  if (!p.slideProgress) p.slideProgress = {};
  if (!p.completed) p.completed = {};
  if (!p.bookmarks) p.bookmarks = {};
  if (!p.deletedBookmarks) p.deletedBookmarks = {};
  if (!p.notes) p.notes = {};
  if (!p.streak) p.streak = { count: 0, lastDate: null };
  if (typeof p.resetEpoch !== "number") p.resetEpoch = 0;
  if (typeof p.totalMinutes !== "number") p.totalMinutes = 0;
  if (typeof p.puzzles !== "number") {
    p.puzzles = Object.keys(p.completed || {}).length * PUZZLES_COMPLETE;
  }
  return p;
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
  try {
    const raw = localStorage.getItem(`mcgee_profile_${code}`);
    if (raw) {
      const p = normalizeProfile(JSON.parse(raw) as Partial<Profile>, code);
      const checked = applyResetEpochIfNeeded(p);
      if (checked !== p) await saveLocalOnly(checked);
      return checked;
    }
  } catch {
    // ignore corrupt storage
  }
  return defaultProfile(code);
}

const pendingLsWrites = new Map<string, Profile>();
let lsFlushTimer: ReturnType<typeof setTimeout> | null = null;

function flushLocalStorageMirror(): void {
  if (lsFlushTimer) {
    clearTimeout(lsFlushTimer);
    lsFlushTimer = null;
  }
  for (const [code, profile] of pendingLsWrites.entries()) {
    try {
      localStorage.setItem(`mcgee_profile_${code}`, JSON.stringify(profile));
    } catch {
      // ignore quota error
    }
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
  pendingLsWrites.set(profile.code, profile);
  if (!lsFlushTimer) lsFlushTimer = setTimeout(flushLocalStorageMirror, 350);
  const db = await openDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(profile);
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
  const seen = Number(localStorage.getItem(AUTH_RESET_KEY) || 0);
  if (seen >= AUTH_RESET_EPOCH) return false;
  try {
    localStorage.removeItem(ACTIVE_USER_KEY);
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith("mcgee_profile_")) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(AUTH_RESET_KEY, String(AUTH_RESET_EPOCH));
  } catch {
    // ignore storage errors
  }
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
  state.authMode = "register";
  return true;
}
