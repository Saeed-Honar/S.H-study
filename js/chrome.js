/* Chrome: rail/topbar/mobile nav state, theme icon & real study/quiz timer */
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "./constants.js";
import { state, syncMeta, ui } from "./state.js";
import { saveAndSync } from "./storage.js";
import { formatLastSyncTime, getSyncStatusSummary, retrySyncNow } from "./sync.js";
import { cleanTitle, formatStudyDuration, getTodayMinutes, getTodayScore, showToast, touchStreak, recordDailyActivity } from "./utils.js";

const IDLE_LIMIT_MS = 3 * 60 * 1000;
let lastActivityAt = Date.now();
let activityBound = false;

function bindActivityTracking() {
  if (activityBound) return;
  activityBound = true;
  let lastWrite = 0;
  const markActive = () => {
    const now = Date.now();
    if (now - lastWrite > 2000) {
      lastWrite = now;
      lastActivityAt = now;
    }
  };
  ["pointerdown", "keydown", "touchstart", "scroll"].forEach((evt) => {
    window.addEventListener(evt, markActive, { passive: true, capture: true });
  });
}

export function isRealStudyActive() {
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

function isTimerCurrentlyCounting() {
  return (
    state.timerRunning &&
    !state.timerPausedByUser &&
    document.visibilityState === "visible" &&
    isRealStudyActive() &&
    Date.now() - lastActivityAt < IDLE_LIMIT_MS
  );
}

/* Chrome & Mobile Reader Lock */
export function updateChrome() {
  const rail = document.getElementById("sideRail");
  const topbar = document.getElementById("topbar");
  const mNav = document.getElementById("mobileNav");
  const root = document.getElementById("appRoot");

  const lockMobile = state.view === "reader" && !state.showFullMicro && state.isAuthenticated;
  document.body.classList.toggle("reader-mobile-locked", lockMobile);

  if (!state.isAuthenticated || !state.profile || state.view === "login") {
    if (rail) rail.style.display = "none";
    if (topbar) topbar.style.display = "none";
    if (mNav) mNav.style.display = "none";
    if (root) root.className = "container";
    return;
  }

  if (rail) rail.style.display = "";
  if (topbar) topbar.style.display = "";
  if (mNav) mNav.style.display = state.view === "reader" ? "none" : "";
  if (root) root.className = state.view === "reader" ? "container reader-container" : "container";

  const p = state.profile;
  const isDarkTheme = document.body.classList.contains("theme-dark");
  const themeToggleArt = document.getElementById("themeToggleArt");
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  if (themeToggleArt) themeToggleArt.src = isDarkTheme ? "icons/sections/lamp_light.svg?v=40" : "icons/sections/lamp_night.svg?v=40";
  if (btnThemeToggle) {
    btnThemeToggle.title = isDarkTheme ? "روشن کردن چراغ مطالعه (حالت روشن)" : "حالت مطالعه شب (حالت تیره)";
    btnThemeToggle.setAttribute("aria-label", btnThemeToggle.title);
  }

  const dot = document.getElementById("hudSyncDot");
  if (dot) dot.className = `sync-dot-badge ${syncMeta.isOffline ? "offline" : syncMeta.state}`;

  const netBanner = document.getElementById("networkStatusBanner");
  if (netBanner) {
    const showOffline = syncMeta.isOffline;
    const showErr = !showOffline && syncMeta.state === "error";
    if (!showOffline && !showErr) {
      netBanner.hidden = true;
    } else {
      netBanner.hidden = false;
      netBanner.className = `network-status-banner ${showOffline ? "is-offline" : "is-error"}`;
      const msgEl = document.getElementById("netBannerMsg");
      const subEl = document.getElementById("netBannerSub");
      const retryBtn = document.getElementById("btnRetrySyncBanner");
      const lastStr = formatLastSyncTime();
      if (msgEl) {
        msgEl.textContent = showOffline
          ? "آفلاین هستید — تغییرات روی این دستگاه ذخیره می‌شوند"
          : "ارتباط با سرور همگام‌سازی برقرار نشد";
      }
      if (subEl) {
        const parts = [];
        if (lastStr) parts.push(`آخرین همگام‌سازی: ${lastStr}`);
        if (syncMeta.pushDirty) parts.push("در صف همگام‌سازی");
        if (showErr && syncMeta.retryInSec > 0) parts.push(`تلاش مجدد تا ${syncMeta.retryInSec} ثانیه`);
        subEl.textContent = parts.join(" · ");
        subEl.hidden = parts.length === 0;
      }
      if (retryBtn) {
        retryBtn.onclick = () => retrySyncNow(false);
        retryBtn.textContent = showOffline ? "بررسی اتصال" : "تلاش مجدد";
      }
    }
  }

  const hubSyncText = document.getElementById("hubSyncText");
  if (hubSyncText) hubSyncText.textContent = getSyncStatusSummary();
  const modalSyncEl = document.getElementById("modalSyncStatus");
  if (modalSyncEl) modalSyncEl.textContent = getSyncStatusSummary();

  const elPuzzle = document.getElementById("hudPuzzleText");
  const elStreak = document.getElementById("hudStreakText");
  const todayScore = getTodayScore(p);
  const todayMins = getTodayMinutes(p);
  if (elPuzzle) elPuzzle.textContent = `${todayScore}`;
  if (elStreak) elStreak.textContent = `${p.streak?.count || 0}`;

  const elTimer = document.getElementById("hudTimerText");
  const btnTimer = document.getElementById("btnTimer");
  if (elTimer) elTimer.textContent = formatStudyDuration(todayMins);
  if (btnTimer) {
    const counting = isTimerCurrentlyCounting();
    const paused = Boolean(state.timerPausedByUser);
    btnTimer.classList.toggle("timer-running", counting);
    btnTimer.classList.toggle("timer-paused", paused);
    btnTimer.classList.toggle("timer-standby", !counting && !paused);
    if (paused) {
      btnTimer.title = "ثبت زمان مطالعه متوقف شده است (برای ادامه کلیک کنید)";
    } else if (counting) {
      btnTimer.title = "در حال ثبت زمان واقعی مطالعه و تست";
    } else {
      btnTimer.title = "زمان مطالعه فقط حین خواندن درسنامه یا تست‌زنی ثبت می‌شود";
    }
  }
  const topbarEl = document.getElementById("topbar");
  if (topbarEl) topbarEl.classList.toggle("is-study-live", isTimerCurrentlyCounting());

  const ctxLabel = document.getElementById("contextLabel");
  if (ctxLabel) {
    if (state.view === "reader" && state.activeChapter) {
      const chName = cleanTitle(state.activeChapter.title_fa || state.activeChapter.title);
      if (state.activeSourceType === "course") {
        const modeLbl = state.activeLessonMode === "micro" ? "Flash" : "Deep";
        ctxLabel.textContent = `${state.activeChapter.courseTitle} · ${modeLbl} · ${chName}`;
      } else {
        const bMeta = PRACTICE_RESOURCES.find((r) => r.id === (state.activeChapter.bookId || state.activeBookId || "mcgee"));
        ctxLabel.textContent = `${bMeta?.titleFa || "McGee"} · فصل ${state.activeChapter.number} · ${chName}`;
      }
    } else if (state.view === "learning") ctxLabel.textContent = "Learning";
    else if (state.view === "profile") ctxLabel.textContent = "پنل کاربری";
    else if (state.view === "settings") ctxLabel.textContent = "تنظیمات";
    else if (state.view === "practice") ctxLabel.textContent = "M.D";
    else if (state.view === "roadmap") {
      const bMeta = PRACTICE_RESOURCES.find((r) => r.id === (state.activeBookId || "mcgee"));
      ctxLabel.textContent = `M.D · ${bMeta?.titleFa || "McGee"}`;
    }
    else if (state.view === "comprehensive") {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
      ctxLabel.textContent = c ? `Deep · ${c.titleFa}` : "Deep";
    } else if (state.view === "micro") {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
      ctxLabel.textContent = c ? `Flash · ${c.titleFa}` : "Flash";
    } else if (state.view === "quiz") {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedQuizCourseId);
      ctxLabel.textContent = c ? `Quiz · ${c.titleFa}` : "Quiz";
    } else if (state.view === "saved") ctxLabel.textContent = "Bank";
    else ctxLabel.textContent = "Scrub";
  }

  document.querySelectorAll("[data-rail-go]").forEach((btn) => {
    const target = btn.dataset.railGo;
    const isAct = state.view === target
      || (target === "learning" && ["comprehensive", "micro"].includes(state.view))
      || (target === "learning" && state.view === "reader" && state.activeSourceType === "course")
      || (target === "hub" && ["practice", "roadmap", "saved"].includes(state.view));
    btn.classList.toggle("active", isAct);
  });

  if (mNav && mNav.style.display !== "none") {
    const activeTab = mNav.querySelector(".mnav-btn.active");
    let glide = mNav.querySelector(".mnav-glide");
    if (!glide) {
      glide = document.createElement("span");
      glide.className = "mnav-glide";
      glide.setAttribute("aria-hidden", "true");
      mNav.prepend(glide);
    }
    if (activeTab) {
      requestAnimationFrame(() => {
        const navRect = mNav.getBoundingClientRect();
        const tabRect = activeTab.getBoundingClientRect();
        if (!navRect.width || !tabRect.width) return;
        const barW = Math.min(36, tabRect.width * 0.45);
        const x = tabRect.left - navRect.left + (tabRect.width - barW) / 2;
        glide.style.width = `${Math.round(barW)}px`;
        glide.style.transform = `translate3d(${Math.round(x)}px, 0, 0)`;
        glide.style.opacity = "1";
      });
    } else {
      glide.style.opacity = "0";
    }
  }

  const railInst = document.getElementById("railInstallBtn");
  const modalInst = document.getElementById("btnInstallFromModal");
  if (railInst) railInst.style.display = ui.deferredInstallPrompt ? "grid" : "none";
  if (modalInst) modalInst.style.display = ui.deferredInstallPrompt ? "inline-flex" : "none";
}

export function startStudyTicker() {
  bindActivityTracking();
  if (state.timerInterval) return;
  let lastVisualState = null;
  state.timerInterval = setInterval(() => {
    const counting = isTimerCurrentlyCounting();
    if (counting !== lastVisualState) {
      lastVisualState = counting;
      updateChrome();
    }
    if (!counting) return;
    state.timerSecondsBuf++;
    if (state.timerSecondsBuf >= 60) {
      state.timerSecondsBuf = 0;
      state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
      recordDailyActivity(state.profile, { minutes: 1 });
      touchStreak();
      saveAndSync(state.profile);
      updateChrome();
    }
  }, 1000);
}

export function toggleTimer() {
  state.timerPausedByUser = !state.timerPausedByUser;
  state.timerRunning = !state.timerPausedByUser;
  if (state.timerRunning) lastActivityAt = Date.now();
  updateChrome();
  showToast(state.timerRunning ? "ثبت زمان مطالعه و تست فعال شد" : "ثبت زمان مطالعه متوقف شد");
}
