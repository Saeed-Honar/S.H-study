import { hooks, state } from "./store";
import { saveAndSync } from "./storage";
import { recordDailyActivity, showToast, touchStreak } from "./utils";

const IDLE_LIMIT_MS = 3 * 60 * 1000;
let lastActivityAt = Date.now();
let activityBound = false;

function bindActivityTracking(): void {
  if (activityBound || typeof window === "undefined") return;
  activityBound = true;
  let lastWrite = 0;
  const markActive = () => {
    const now = Date.now();
    if (now - lastWrite > 2000) {
      lastWrite = now;
      lastActivityAt = now;
    }
  };
  (["pointerdown", "keydown", "touchstart", "scroll"] as const).forEach((evt) => {
    window.addEventListener(evt, markActive, { passive: true, capture: true });
  });
}

export function isRealStudyActive(): boolean {
  if (!state.isAuthenticated || !state.profile) return false;
  if (state.view === "reader" && state.activeChapter) return true;
  if (
    state.view === "quiz" &&
    state.selectedQuizCourseId &&
    state.quizMode &&
    (state.quizMode !== "chapter" || state.quizChapterId)
  ) {
    return true;
  }
  return false;
}

function isTimerCurrentlyCounting(): boolean {
  return (
    state.timerRunning &&
    !state.timerPausedByUser &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible" &&
    isRealStudyActive() &&
    Date.now() - lastActivityAt < IDLE_LIMIT_MS
  );
}

export function startStudyTicker(): void {
  bindActivityTracking();
  if (state.timerInterval) return;
  state.timerInterval = setInterval(() => {
    if (!isTimerCurrentlyCounting() || !state.profile) return;
    state.timerSecondsBuf += 1;
    if (state.timerSecondsBuf >= 60) {
      state.timerSecondsBuf = 0;
      state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
      recordDailyActivity(state.profile, { minutes: 1 });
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
  if (!state.timerPausedByUser) {
    state.timerRunning = true;
    lastActivityAt = Date.now();
    showToast("ثبت زمان مطالعه ادامه یافت");
  } else {
    showToast("ثبت زمان مطالعه متوقف شد");
  }
  hooks.updateChrome();
}
