/* Shared mutable state, sync metadata & UI hooks */
import { ACTIVE_USER_KEY, BOOK_SIZE_KEY } from "./constants.js";

export const hooks = {
  render: () => {},
  updateChrome: () => {}
};

export const syncMeta = {
  state: "local",
  lastKnownRemoteUpdatedAt: "",
  lastSyncedAt: (() => {
    try { return localStorage.getItem("elitemd_last_sync_at") || ""; } catch (_) { return ""; }
  })(),
  pushDirty: false,
  retryInSec: 0,
  isOffline: typeof navigator !== "undefined" && navigator.onLine === false
};


export const ui = {
  deferredInstallPrompt: null
};

/* App State */
export const state = {
  index: null,
  chapterCache: new Map(),
  microLookup: new Map(),
  bookIndexCache: new Map(),
  bookChapterCache: new Map(),
  bookMicroLookup: new Map(),
  courseIndexCache: new Map(),
  courseChapterCache: new Map(),
  courseQuestionsCache: new Map(),
  isAuthenticated: Boolean(localStorage.getItem(ACTIVE_USER_KEY)),
  userCode: localStorage.getItem(ACTIVE_USER_KEY) || "",
  authMode: "login", // "login" | "register"
  authError: "",
  authDraftUser: "",
  profile: null,
  view: "hub", // "login" | "hub" | "comprehensive" | "micro" | "quiz" | "practice" | "roadmap" | "reader" | "saved"
  selectedCourseId: null,
  expandedUnitId: null,
  // Quiz navigation: null -> subjects | course chosen & quizMode null -> 3 modes | exam_desc & quizExamGroup null -> residency/pre_internship | chapter mode & quizChapterId null -> chapters | active quiz
  selectedQuizCourseId: null,
  quizMode: null, // null | "chapter" | "exam_desc" | "mixed"
  quizExamGroup: null, // null | "residency" | "pre_internship"
  quizChapterId: null,
  quizLessonId: null,
  quizMixedIds: [],
  quizIndex: 0,
  quizPaletteOpen: false,
  quizPalettePage: 0,
  quizShowMeta: false,
  quizCurrentPick: null,
  profileChartRange: "daily", // "daily" | "weekly" | "monthly"
  profileChartMetric: "score", // "score" | "minutes"
  profileSelectedDay: null,
  searchQuery: "",
  roadmapFilter: "all",
  savedTab: "chunks",
  savedCategory: null, // null | "lessons" | "tests" | "practice"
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
  mobileStepperOpen: window.innerWidth > 1024,
  bookSize: localStorage.getItem(BOOK_SIZE_KEY) || "16.5px",
  timerRunning: true,
  timerPausedByUser: false,
  timerSecondsBuf: 0,
  timerInterval: null
};
