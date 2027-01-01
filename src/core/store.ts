import { useSyncExternalStore } from "react";
import { useScrubStore } from "./zustandStore";
import {
  ACTIVE_USER_KEY,
  BOOK_SIZE_KEY,
  DAILY_MINUTES_GOAL,
  DAILY_MINUTES_GOAL_KEY,
  DAILY_MINUTES_PRESETS,
  DAILY_SCORE_GOAL,
  DAILY_SCORE_GOAL_KEY,
  DAILY_SCORE_PRESETS,
  THEME_KEY,
  getDefaultBookSize
} from "./constants";
import { lsGet } from "./safeStorage";
import type {
  AppState,
  BeforeInstallPromptEvent,
  ModalState,
  SyncMeta,
  ToastItem
} from "../types";

function readPresetGoal(key: string, presets: readonly number[], fallback: number): number {
  const raw = lsGet(key);
  if (raw === null) return fallback;
  const val = Number(raw);
  return presets.includes(val) ? val : fallback;
}

export const hooks = {
  render: (_scrollTop = true, _pushHistory = true) => {
    notify();
  },
  updateChrome: () => {
    notify();
  }
};

export const syncMeta: SyncMeta = {
  state: "local",
  lastKnownRemoteUpdatedAt: "",
  lastSyncedAt: lsGet("elitemd_last_sync_at") || "",
  pushDirty: false,
  retryInSec: 0,
  isOffline: typeof navigator !== "undefined" && navigator.onLine === false,
  needsReauth: false,
  lastError: ""
};

export const ui: {
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  theme: "light" | "dark";
  railExpanded: boolean;
} = {
  deferredInstallPrompt: null,
  theme: lsGet(THEME_KEY) === "dark" ? "dark" : "light",
  railExpanded: lsGet("elitemd_rail_expanded") === "1"
};

export const modalState: ModalState = {
  noteTarget: null,
  refsOpen: false,
  refsTitle: "منابع فصل",
  refsItems: [],
  searchOpen: false,
  qchartTarget: null,
  offlineOpen: false,
  lightboxSrc: null,
  lightboxAlt: "",
  screenLoaderMsg: null,
  updateAvailableVersion: null,
  updateApplying: false,
  siteGuideOpen: false,
  siteGuideStep: 0,
  siteGuideReturnView: null
};

let nextToastId = 1;
export let toasts: ToastItem[] = [];

export const state: AppState = {
  index: null,
  chapterCache: new Map(),
  microLookup: new Map(),
  bookIndexCache: new Map(),
  bookChapterCache: new Map(),
  bookMicroLookup: new Map(),
  courseIndexCache: new Map(),
  courseChartIndexCache: new Map(),
  courseExamIndexCache: new Map(),
  courseExamPageCache: new Map(),
  courseExamQuestionCache: new Map(),
  courseChapterCache: new Map(),
  courseChapterQuestionsCache: new Map(),
  courseQuestionsCache: new Map(),
  isAuthenticated: Boolean(lsGet(ACTIVE_USER_KEY)),
  userCode: lsGet(ACTIVE_USER_KEY) || "",
  authMode: "login",
  authError: "",
  authDraftUser: "",
  profile: null,
  view: "hub",
  selectedCourseId: null,
  expandedUnitId: null,
  selectedQuizCourseId: null,
  quizMode: null,
  quizExamGroup: null,
  quizExamPeriod: "all",
  quizChapterId: null,
  quizLessonId: null,
  quizMixedIds: [],
  quizIndex: 0,
  quizPaletteOpen: false,
  quizPeriodOpen: false,
  quizPalettePage: 0,
  quizShowMeta: false,
  quizCurrentPick: null,
  profileChartRange: "daily",
  profileChartMetric: "score",
  profileSelectedDay: null,
  dailyScoreGoal: readPresetGoal(DAILY_SCORE_GOAL_KEY, DAILY_SCORE_PRESETS, DAILY_SCORE_GOAL),
  dailyMinutesGoal: readPresetGoal(DAILY_MINUTES_GOAL_KEY, DAILY_MINUTES_PRESETS, DAILY_MINUTES_GOAL),
  pendingSearchJump: null,
  pendingChunkJump: null,
  quizReturn: null,
  searchQuery: "",
  roadmapFilter: "all",
  savedTab: "chunks",
  savedCategory: null,
  savedSearch: "",
  revealedSavedQs: new Set(),
  openParts: new Set(),
  openPartsInitialized: false,
  activeSourceType: "mcgee",
  activeBookId: "mcgee",
  activeCourseId: null,
  activeLessonMode: "comprehensive",
  activeChapter: null,
  activeMicroIndex: 0,
  activeSlides: [],
  activeSlideIndex: 0,
  lastSlideDir: "",
  showFullMicro: false,
  mobileStepperOpen: typeof window !== "undefined" ? window.innerWidth > 1024 : true,
  bookSize: lsGet(BOOK_SIZE_KEY) || getDefaultBookSize(),
  timerRunning: true,
  timerPausedByUser: false,
  timerSecondsBuf: 0,
  timerInterval: null
};

type Listener = () => void;
const listeners = new Set<Listener>();
export type NotifyChannel = "app" | "toast" | "chrome" | "sync" | "modal";

let version = 0;
let appVer = 0;
let chromeVer = 0;
let syncVer = 0;
let modalVer = 0;

export function getStoreVersion(): number {
  return version;
}

export function notify(channel: NotifyChannel = "app"): void {
  version += 1;
  if (channel === "toast") {
    useScrubStore.getState().setSnapshot({
      storeVersion: version,
      toastItems: toasts
    });
    return;
  }
  if (channel === "chrome") {
    chromeVer += 1;
    useScrubStore.getState().setSnapshot({
      storeVersion: version,
      chromeVersion: chromeVer,
      theme: ui.theme
    });
    return;
  }
  if (channel === "sync") {
    syncVer += 1;
    useScrubStore.getState().setSnapshot({
      storeVersion: version,
      syncVersion: syncVer,
      syncState: syncMeta.state,
      isOffline: syncMeta.isOffline
    });
    return;
  }
  if (channel === "modal") {
    modalVer += 1;
    useScrubStore.getState().setSnapshot({
      storeVersion: version,
      modalVersion: modalVer
    });
    return;
  }
  appVer += 1;
  chromeVer += 1;
  syncVer += 1;
  modalVer += 1;
  useScrubStore.getState().setSnapshot({
    storeVersion: version,
    appVersion: appVer,
    chromeVersion: chromeVer,
    syncVersion: syncVer,
    modalVersion: modalVer,
    activeView: state.view,
    theme: ui.theme,
    syncState: syncMeta.state,
    isOffline: syncMeta.isOffline,
    toastItems: toasts
  });
  listeners.forEach((fn) => fn());
}

export {
  useActiveView,
  useAppVersion,
  useChromeVersion,
  useModalVersion,
  useReactiveVersion,
  useScrubStore,
  useSyncStatus,
  useThemeMode,
  useToastList
} from "./zustandStore";

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStoreVersion(): number {
  return useSyncExternalStore(subscribe, getStoreVersion, getStoreVersion);
}

export function pushToast(msg: string, durationMs = 2400, onUndo?: () => void): number {
  const id = nextToastId++;
  toasts = [...toasts, { id, msg, durationMs, onUndo }];
  notify("toast");
  if (typeof window !== "undefined") {
    window.setTimeout(() => {
      dismissToast(id);
    }, durationMs);
  }
  return id;
}

export function dismissToast(id: number): void {
  const next = toasts.filter((t) => t.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    notify("toast");
  }
}
