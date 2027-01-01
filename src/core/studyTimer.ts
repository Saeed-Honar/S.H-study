import { hooks, state } from "./store";
import { saveAndSync } from "./storage";
import { recordDailyActivity, showToast, touchStreak } from "./utils";

const IDLE_LIMIT_MS = 5 * 60 * 1000;
const MAX_TICK_DELTA_SEC = 15;

export type TimerDisplayMode = "running" | "paused" | "standby";

let lastActivityAt = Date.now();
let lastTickAt = Date.now();
let lastDisplayedMode: TimerDisplayMode = "standby";
let activityBound = false;

function bindActivityTracking(): void {
  if (activityBound || typeof window === "undefined") return;
  activityBound = true;
  let lastWrite = 0;
  const markActive = () => {
    const now = Date.now();
    const wasIdle = now - lastActivityAt >= IDLE_LIMIT_MS;
    if (now - lastWrite > 1500 || wasIdle) {
      lastWrite = now;
      lastActivityAt = now;
      if (wasIdle && isRealStudyActive() && !state.timerPausedByUser) {
        lastTickAt = now;
        lastDisplayedMode = "running";
        hooks.updateChrome();
      }
    }
  };
  (["pointerdown", "keydown", "touchstart", "scroll"] as const).forEach((evt) => {
    window.addEventListener(evt, markActive, { passive: true, capture: true });
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      const now = Date.now();
      lastTickAt = now;
      if (document.visibilityState === "visible") {
        lastActivityAt = now;
        const nextMode = getTimerDisplayMode();
        if (nextMode !== lastDisplayedMode) {
          lastDisplayedMode = nextMode;
          hooks.updateChrome();
        }
      }
    });
  }
}

export function markStudyActivity(): void {
  const now = Date.now();
  lastActivityAt = now;
  lastTickAt = now;
  const nextMode = getTimerDisplayMode();
  if (nextMode !== lastDisplayedMode) {
    lastDisplayedMode = nextMode;
    hooks.updateChrome();
  }
}

export function isRealStudyActive(): boolean {
  if (!state.isAuthenticated || !state.profile) return false;
  if (state.view === "reader" && state.activeChapter) return true;
  // Reviewing highlights in the Bank counts as study time
  if (state.view === "saved") return true;
  if (
    state.view === "quiz" &&
    state.selectedQuizCourseId &&
    state.quizMode &&
    (state.quizMode !== "chapter" || state.quizChapterId) &&
    (state.quizMode !== "exam_desc" || state.quizExamGroup)
  ) {
    return true;
  }
  return false;
}

export function getTimerDisplayMode(): TimerDisplayMode {
  if (!isRealStudyActive()) return "standby";
  if (state.timerPausedByUser) return "paused";
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return "standby";
  if (Date.now() - lastActivityAt >= IDLE_LIMIT_MS) return "standby";
  return state.timerRunning ? "running" : "paused";
}

export function startStudyTicker(): void {
  bindActivityTracking();
  if (state.timerInterval) return;
  lastTickAt = Date.now();
  lastDisplayedMode = getTimerDisplayMode();
  state.timerInterval = setInterval(() => {
    const now = Date.now();
    const rawDeltaSec = Math.floor((now - lastTickAt) / 1000);
    if (rawDeltaSec < 1) {
      const m = getTimerDisplayMode();
      if (m !== lastDisplayedMode) {
        lastDisplayedMode = m;
        hooks.updateChrome();
      }
      return;
    }
    lastTickAt = now - ((now - lastTickAt) % 1000);
    const mode = getTimerDisplayMode();
    if (mode !== lastDisplayedMode) {
      lastDisplayedMode = mode;
      hooks.updateChrome();
    }
    if (mode !== "running" || !state.profile) return;

    const addSec = Math.min(rawDeltaSec, MAX_TICK_DELTA_SEC);
    state.timerSecondsBuf += addSec;
    if (state.timerSecondsBuf >= 60) {
      const minsEarned = Math.floor(state.timerSecondsBuf / 60);
      state.timerSecondsBuf = state.timerSecondsBuf % 60;
      state.profile.totalMinutes = (state.profile.totalMinutes || 0) + minsEarned;
      recordDailyActivity(state.profile, { minutes: minsEarned });
      touchStreak();
      void saveAndSync(state.profile);
      hooks.updateChrome();
    }
  }, 1000);
}

export function toggleStudyTimer(): void {
  if (!isRealStudyActive()) {
    showToast("زمان مطالعه هنگام خواندن درس یا زدن تست ثبت می‌شود");
    return;
  }
  state.timerPausedByUser = !state.timerPausedByUser;
  const now = Date.now();
  lastTickAt = now;
  if (!state.timerPausedByUser) {
    state.timerRunning = true;
    lastActivityAt = now;
    showToast("ثبت زمان مطالعه ادامه یافت");
  } else {
    showToast("ثبت زمان مطالعه متوقف شد");
  }
  lastDisplayedMode = getTimerDisplayMode();
  hooks.updateChrome();
}
