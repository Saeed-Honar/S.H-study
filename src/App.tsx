import { Suspense, lazy, useEffect, useRef } from "react";
import { ACTIVE_USER_KEY, AVAILABLE_COURSES, RAIL_EXPANDED_KEY, THEME_KEY, isLocalGuest } from "./core/constants";
import { lsSet } from "./core/safeStorage";
import {
  ensureAllBookIndexes,
  ensureAllCourseIndexes,
  getActiveBookMeta,
  hydrateBootSnapshot,
  saveBootSnapshot
} from "./core/loader";
import { canUseDesktopViewTransition, playLampTap, transitionThemeCircular, transitionView } from "./core/motion";
import { bindNativeBackButton, isNativeApp, syncNativeStatusBar } from "./core/native";
import { applyHashRoute, pushAppRoute } from "./core/router";
import { bindTabSwipe, consumeTabSlideDir, setNextTabSlideDir } from "./core/swipe";
import { hooks, modalState, notify, state, syncMeta, ui, useAppVersion, useChromeVersion, useSyncStatus } from "./core/store";
import { enforceAuthResetEpoch, loadLocalProfile, saveLocalOnly } from "./core/storage";
import { getTimerDisplayMode, startStudyTicker, toggleStudyTimer } from "./core/studyTimer";
import {
  consumeAuthCallbackFromUrl,
  formatLastSyncTime,
  pullAndMerge,
  pushProfileNow,
  retrySyncNow,
  scheduleAutoRetry,
  schedulePush,
  startOfflineRetryCycle,
  syncGateSession
} from "./core/sync";
import { initAppUpdater, stripUpdateQueryParam } from "./core/updater";
import {
  formatStudyDurationFa,
  getActiveLogoSrc,
  getTodayMinutes,
  getTodayScore,
  showToast
} from "./core/utils";
import { toFaDigits } from "./core/quizLogic";
import type { AppView, BeforeInstallPromptEvent } from "./types";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { closeSiteGuide, hasSeenSiteGuidePrompt } from "./core/siteGuide";
import { Icon } from "./components/Icon";
import {
  ImageLightbox,
  NoteModal,
  RefsModal,
  ScreenLoader,
  ToastContainer,
  UpdatePopup
} from "./components/modals/GlobalOverlays";
import { HubView } from "./views/HubView";
import { LearningHubView } from "./views/LearningHubView";
import { PracticeHubView } from "./views/PracticeHubView";

// Lazy code-split views & heavy modals
const SiteGuideWelcomeModal = lazy(() =>
  import("./components/modals/SiteGuideTour").then((m) => ({ default: m.SiteGuideWelcomeModal }))
);
const SiteGuideModal = lazy(() =>
  import("./components/modals/SiteGuideTour").then((m) => ({ default: m.SiteGuideModal }))
);
const LoginView = lazy(() =>
  import("./views/LoginView").then((m) => ({ default: m.LoginView }))
);
const LibraryView = lazy(() => import("./views/LibraryView"));
const QuizView = lazy(() => import("./views/QuizView"));
const RoadmapView = lazy(() => import("./views/RoadmapView"));
const ReaderView = lazy(() => import("./views/ReaderView"));
const VaultView = lazy(() => import("./views/VaultView"));
const ProfileView = lazy(() => import("./views/ProfileView"));
const SettingsView = lazy(() => import("./views/SettingsView"));
const SearchModal = lazy(() =>
  import("./components/modals/SearchModal").then((m) => ({ default: m.SearchModal }))
);
const QChartModal = lazy(() =>
  import("./components/modals/QChartModal").then((m) => ({ default: m.QChartModal }))
);
const OfflineModal = lazy(() =>
  import("./components/modals/OfflineModal").then((m) => ({ default: m.OfflineModal }))
);

function getContextLabel(): string {
  switch (state.view) {
    case "learning":
      return "Learning";
    case "practice":
      return "M.D";
    case "comprehensive": {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
      return c ? `Deep · ${c.titleFa}` : "Deep";
    }
    case "micro": {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
      return c ? `Flash · ${c.titleFa}` : "Flash";
    }
    case "quiz": {
      const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedQuizCourseId);
      return c ? `Quiz · ${c.titleFa}` : "Quiz";
    }
    case "roadmap":
      return getActiveBookMeta(state.activeBookId).titleFa;
    case "reader":
      return state.activeChapter?.title_fa || state.activeChapter?.title || "مطالعه";
    case "saved":
      return "Bank";
    case "profile":
      return "پروفایل";
    case "settings":
      return "تنظیمات";
    default:
      return "Scrub";
  }
}

function LazyFallback() {
  return (
    <div className="scrub-skeleton-page" role="status" aria-label="در حال آماده‌سازی">
      <div className="scrub-skeleton sk-title" />
      <div className="scrub-skeleton-card">
        <div className="scrub-skeleton sk-line w-80" />
        <div className="scrub-skeleton sk-line w-60" />
        <div className="scrub-skeleton sk-block" />
      </div>
      <div className="scrub-skeleton-card">
        <div className="scrub-skeleton sk-line w-70" />
        <div className="scrub-skeleton sk-line w-90" />
      </div>
    </div>
  );
}

function SyncDotBadge() {
  const { syncState, isOffline } = useSyncStatus();
  return (
    <span
      className={`sync-dot-badge ${isOffline ? "offline" : syncState}`}
      aria-hidden="true"
    />
  );
}

function TopStatsChips({
  isDark,
  onToggleTheme
}: {
  isDark: boolean;
  onToggleTheme: (originEl: HTMLElement | null) => void;
}) {
  useChromeVersion();
  const streak = state.profile?.streak?.count || 0;
  const todayScore = getTodayScore(state.profile);
  const todayMins = getTodayMinutes(state.profile);
  const timerMode = getTimerDisplayMode();
  const timerTitle =
    timerMode === "running"
      ? "در حال ثبت زمان مطالعه (برای توقف بزنید)"
      : timerMode === "paused"
        ? "شمارنده متوقف است (برای ادامه بزنید)"
        : "دقایق مطالعه امروز (هنگام درس یا تست فعال می‌شود)";
  return (
    <div className="context-stats">
      <div className="stat-chip streak" title="روزهای پیوسته مطالعه">
        <img
          className="badge-art-img"
          src="icons/sections/streak_pulse.svg?v=84"
          alt=""
          width="24"
          height="24"
        />
        <span className="tabular">{toFaDigits(streak)}</span>
      </div>
      <div className="stat-chip puzzle" title="امتیاز امروز (روزانه ریست می‌شود)">
        <img
          className="badge-art-img"
          src="icons/sections/score_diamond.svg?v=84"
          alt=""
          width="24"
          height="24"
        />
        <span className="tabular">{toFaDigits(todayScore)}</span>
      </div>
      <button
        type="button"
        className={`stat-chip timer timer-${timerMode}`}
        title={timerTitle}
        aria-label={timerTitle}
        onClick={toggleStudyTimer}
      >
        <Icon name={timerMode === "paused" ? "timerPaused" : "timer"} className="ico-slot-sm" />
        <span className="tabular">{formatStudyDurationFa(todayMins, true)}</span>
      </button>
      <button
        type="button"
        className="btn-theme-toggle"
        title={isDark ? "روشن کردن چراغ مطالعه (حالت روشن)" : "حالت مطالعه شب (حالت تیره)"}
        aria-label="تغییر حالت روشن و تیره"
        onClick={(e) => onToggleTheme(e.currentTarget)}
      >
        <img
          src={isDark ? "icons/sections/lamp_light.svg?v=84" : "icons/sections/lamp_night.svg?v=84"}
          alt=""
          width="32"
          height="32"
        />
      </button>
    </div>
  );
}

export default function App() {
  useAppVersion();
  const bootDoneRef = useRef(false);
  const mainColRef = useRef<HTMLDivElement | null>(null);
  const appRootRef = useRef<HTMLElement | null>(null);

  // Restore smooth mobile horizontal RTL tab swipe slider (hub <-> learning <-> quiz <-> profile <-> settings)
  useEffect(() => {
    const shell = mainColRef.current;
    const root = appRootRef.current;
    if (!shell || !root) return;
    return bindTabSwipe(shell, root);
  }, []);

  // Wire global hooks for core modules
  useEffect(() => {
    hooks.render = (scrollTop = true, pushHistory = true) => {
      if (state.view !== "reader" && state.view !== "quiz") state.quizReturn = null;
      if (pushHistory) pushAppRoute(false);
      notify();
      if (scrollTop && !document.body.classList.contains("reader-mobile-locked")) {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    };
    hooks.updateChrome = () => notify("chrome");
  }, []);

  // Sync theme / reader lock classes to body and update document.title only when relevant values change
  const curTheme = ui.theme;
  const curBookSize = state.bookSize;
  const curView = state.view;
  const curAuth = state.isAuthenticated;
  const curShowFull = state.showFullMicro;
  const curActiveChapterTitle = state.activeChapter?.title_fa || state.activeChapter?.title || "";
  const curSelectedCourse = state.selectedCourseId || "";
  const curQuizCourse = state.selectedQuizCourseId || "";
  const curBookId = state.activeBookId || "";

  useEffect(() => {
    const isDark = curTheme === "dark";
    document.body.classList.toggle("theme-dark", isDark);
    document.documentElement.classList.toggle("theme-dark-boot", isDark);
    document.documentElement.style.setProperty("--book-size", curBookSize);
    const lockMobile = curView === "reader" && !curShowFull && curAuth;
    const wasLocked = document.body.classList.contains("reader-mobile-locked");
    document.body.classList.toggle("reader-mobile-locked", lockMobile);
    if (lockMobile && !wasLocked && typeof window !== "undefined" && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    if (typeof document !== "undefined") {
      const ctx = curAuth ? getContextLabel() : "ورود";
      const nextTitle = ctx && ctx !== "Scrub" ? `${ctx} | Scrub` : "Scrub: دستیار مطالعه بالینی";
      if (document.title !== nextTitle) document.title = nextTitle;
    }
  }, [curTheme, curBookSize, curView, curAuth, curShowFull, curActiveChapterTitle, curSelectedCourse, curQuizCourse, curBookId]);

  // Boot lifecycle once
  useEffect(() => {
    if (bootDoneRef.current) return;
    bootDoneRef.current = true;

    stripUpdateQueryParam();
    startStudyTicker();
    initAppUpdater();
    void syncNativeStatusBar(ui.theme === "dark");

    const unbindNativeBack = bindNativeBackButton(() => {
      if (modalState.siteGuideOpen) {
        closeSiteGuide();
        return true;
      }
      if (modalState.lightboxSrc) {
        modalState.lightboxSrc = null;
        modalState.lightboxAlt = "";
        notify();
        return true;
      }
      if (modalState.noteTarget) {
        modalState.noteTarget = null;
        notify();
        return true;
      }
      if (modalState.refsOpen) {
        modalState.refsOpen = false;
        notify();
        return true;
      }
      if (modalState.searchOpen) {
        modalState.searchOpen = false;
        notify();
        return true;
      }
      if (modalState.qchartTarget) {
        modalState.qchartTarget = null;
        notify();
        return true;
      }
      if (modalState.offlineOpen) {
        modalState.offlineOpen = false;
        notify();
        return true;
      }
      if (!state.isAuthenticated || state.view === "login" || state.view === "hub") {
        return false;
      }
      if (state.view === "reader") {
        if (state.quizReturn) {
          state.view = "quiz";
        } else if (state.activeSourceType === "course") {
          state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
          state.selectedCourseId = state.activeCourseId || state.selectedCourseId;
        } else {
          state.view = "roadmap";
        }
      } else if (state.view === "quiz") {
        if (state.quizPaletteOpen) state.quizPaletteOpen = false;
        else if (state.quizPeriodOpen) state.quizPeriodOpen = false;
        else if (state.quizChapterId) {
          state.quizChapterId = null;
          state.quizLessonId = null;
        } else if (state.quizExamGroup) state.quizExamGroup = null;
        else if (state.quizMode) state.quizMode = null;
        else if (state.selectedQuizCourseId) state.selectedQuizCourseId = null;
        else state.view = "hub";
      } else if (state.view === "comprehensive" || state.view === "micro") {
        if (state.selectedCourseId) {
          state.selectedCourseId = null;
          state.expandedUnitId = null;
        } else state.view = "learning";
      } else if (state.view === "roadmap") {
        state.view = "practice";
      } else {
        state.view = "hub";
      }
      hooks.render(true, true);
      return true;
    });

    const onSelectStart = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (modalState.siteGuideOpen) {
          closeSiteGuide();
          return;
        }
        modalState.noteTarget = null;
        modalState.refsOpen = false;
        modalState.searchOpen = false;
        modalState.qchartTarget = null;
        modalState.offlineOpen = false;
        modalState.lightboxSrc = null;
        notify();
        return;
      }
      const tEl = e.target as HTMLElement | null;
      const isEditable = Boolean(
        tEl &&
          (tEl.tagName === "INPUT" ||
            tEl.tagName === "TEXTAREA" ||
            tEl.tagName === "SELECT" ||
            tEl.isContentEditable)
      );
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") ||
        (e.key === "/" && !isEditable)
      ) {
        if (!state.isAuthenticated) return;
        e.preventDefault();
        modalState.searchOpen = true;
        notify();
      }
    };
    const onPopState = () => {
      void applyHashRoute(location.hash);
    };
    const onVisibility = () => {
      if (!state.isAuthenticated) return;
      if (document.visibilityState === "hidden" && syncMeta.pushDirty) schedulePush(true, true);
      else if (document.visibilityState === "visible") void pullAndMerge(false, true);
    };
    const onPageHide = () => {
      if (state.isAuthenticated && state.profile && syncMeta.pushDirty) void pushProfileNow(true);
    };
    const onOffline = () => {
      syncMeta.isOffline = true;
      syncMeta.state = "local";
      if (state.isAuthenticated && state.profile) scheduleAutoRetry();
      notify();
    };
    const onOnline = () => {
      syncMeta.isOffline = false;
      if (!state.isAuthenticated) return;
      if (syncMeta.pushDirty) void pushProfileNow(false);
      void pullAndMerge(true, true);
    };
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      ui.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      notify();
    };

    document.addEventListener("selectstart", onSelectStart);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);

    void (async () => {
      await enforceAuthResetEpoch();
      const cbRes = await consumeAuthCallbackFromUrl();
      if (cbRes?.ok && cbRes.code) {
        const verifiedProfile = await loadLocalProfile(cbRes.code);
        if (!verifiedProfile.displayName || verifiedProfile.displayName === cbRes.code) {
          verifiedProfile.displayName = cbRes.code.includes("@") ? cbRes.code.split("@")[0] : cbRes.code;
        }
        await saveLocalOnly(verifiedProfile);
        lsSet(ACTIVE_USER_KEY, cbRes.code);
        state.userCode = cbRes.code;
        state.profile = verifiedProfile;
        state.isAuthenticated = true;
        state.view = "hub";
        showToast("ایمیل شما با موفقیت تأیید شد؛ خوش آمدید");
      } else if (cbRes && !cbRes.ok) {
        state.authError = "لینک فعال‌سازی نامعتبر یا منقضی شده است؛ دوباره وارد شوید یا ایمیل جدید بگیرید.";
      }
      if (state.isAuthenticated && state.userCode) {
        const guestUser = isLocalGuest(state.userCode);
        if (!state.profile) state.profile = await loadLocalProfile(state.userCode);
        startOfflineRetryCycle();
        hydrateBootSnapshot();
        const bootHash = (location.hash || "#hub").replace(/^#/, "");
        const fastViews = ["", "hub", "learning", "profile", "settings", "quiz", "comprehensive", "micro"];
        const gatePromise = guestUser ? Promise.resolve(false) : syncGateSession().catch(() => false);
        if (fastViews.includes(bootHash)) {
          // Paint immediately from local profile + boot snapshot without blocking on network gate RTT
          state.view = (bootHash || "hub") as AppView;
          notify();
          void gatePromise
            .then(() => ensureAllCourseIndexes())
            .then(() => {
              saveBootSnapshot();
              if (state.view === "profile") void ensureAllBookIndexes().then(() => notify());
              return pullAndMerge(true, true);
            })
            .catch(() => {});
          // Warm the two heaviest study views during idle time (skip on Data-Saver links)
          const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
          if (!conn?.saveData && typeof window !== "undefined") {
            const warmChunks = () => {
              void import("./views/LibraryView");
              void import("./views/QuizView");
            };
            const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
            if (typeof ric === "function") ric(warmChunks, { timeout: 2200 });
            else window.setTimeout(warmChunks, 1400);
          }
        } else {
          await gatePromise;
          await ensureAllCourseIndexes();
          saveBootSnapshot();
          await applyHashRoute(location.hash);
          pullAndMerge(true, true).catch(() => {});
        }
      } else {
        state.view = "login";
        notify();
      }
    })();

    return () => {
      document.removeEventListener("selectstart", onSelectStart);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      unbindNativeBack();
    };
  }, []);

  const showChrome = state.isAuthenticated && Boolean(state.profile) && state.view !== "login";
  const isDark = ui.theme === "dark";

  const navigateRail = (dest: AppView) => {
    if (!state.isAuthenticated) return;
    const prev = state.view;
    if (dest === "quiz") {
      state.selectedQuizCourseId = null;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      void ensureAllCourseIndexes();
    } else if (dest === "comprehensive" || dest === "micro" || dest === "learning") {
      state.expandedUnitId = null;
      void ensureAllCourseIndexes();
    } else if (dest === "roadmap") {
      state.openParts.clear();
      state.openPartsInitialized = false;
    }
    if (prev !== dest && canUseDesktopViewTransition()) {
      transitionView(() => {
        state.view = dest;
        hooks.render(true, true);
      }, "fade");
      return;
    }
    setNextTabSlideDir(prev, dest);
    state.view = dest;
    hooks.render(true, true);
  };

  const toggleTheme = (originEl: HTMLElement | null) => {
    playLampTap(originEl);
    transitionThemeCircular(originEl, () => {
      const next = ui.theme === "dark" ? "light" : "dark";
      ui.theme = next;
      const dark = next === "dark";
      document.body.classList.toggle("theme-dark", dark);
      document.documentElement.classList.toggle("theme-dark-boot", dark);
      lsSet(THEME_KEY, next);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151514" : "#f6f4ef");
      document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute("content", dark ? "black" : "default");
      void syncNativeStatusBar(dark);
      notify();
    });
  };

  const toggleRailExpand = () => {
    ui.railExpanded = !ui.railExpanded;
    lsSet(RAIL_EXPANDED_KEY, ui.railExpanded ? "1" : "0");
    notify();
  };

  const triggerInstall = async () => {
    if (!ui.deferredInstallPrompt) return;
    await ui.deferredInstallPrompt.prompt();
    const { outcome } = await ui.deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      ui.deferredInstallPrompt = null;
      notify();
    }
  };

  const renderView = () => {
    if (!state.isAuthenticated || !state.profile || state.view === "login") {
      return <LoginView />;
    }
    switch (state.view) {
      case "hub":
        return <HubView />;
      case "learning":
        return <LearningHubView />;
      case "practice":
        return <PracticeHubView />;
      case "comprehensive":
        return <LibraryView mode="comprehensive" />;
      case "micro":
        return <LibraryView mode="micro" />;
      case "quiz":
        return <QuizView />;
      case "roadmap":
        return <RoadmapView />;
      case "reader":
        return <ReaderView />;
      case "saved":
        return <VaultView />;
      case "profile":
        return <ProfileView />;
      case "settings":
        return <SettingsView />;
      default:
        return <HubView />;
    }
  };

  const isGuest = isLocalGuest(state.userCode);
  const showNetBanner =
    showChrome &&
    (isGuest ||
      syncMeta.needsReauth ||
      (!isNativeApp() && (syncMeta.isOffline || syncMeta.state === "error")));
  const lastSyncStr = formatLastSyncTime();
  const tabSlideDir = consumeTabSlideDir();
  const viewKey = `${state.view}:${state.selectedCourseId || ""}:${state.activeBookId || ""}`;
  const slideCls =
    tabSlideDir === "to-left"
      ? "md-tab-slide-left"
      : tabSlideDir === "to-right"
        ? "md-tab-slide-right"
        : "";

  return (
    <div className="app-shell" id="appShell">
      <a
        href="#appRoot"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          appRootRef.current?.focus();
        }}
      >
        رفتن به محتوای اصلی
      </a>
      {showChrome && (
        <aside
          className={`side-rail ${ui.railExpanded ? "is-expanded" : ""}`}
          id="sideRail"
          aria-label="ناوبری اصلی"
        >
          <div className="rail-top">
            <div className="rail-brand-row">
              <button
                type="button"
                className="rail-logo-btn"
                title="صفحه اصلی"
                aria-label="صفحه اصلی"
                onClick={() => void navigateRail("hub")}
              >
                <img src={getActiveLogoSrc()} alt="Scrub" width="40" height="40" />
              </button>
              <span className="rail-brand-name" dir="ltr">
                Scrub
              </span>
              <button
                type="button"
                className="rail-expand-btn"
                title="باز یا بسته کردن منو"
                aria-label="باز یا بسته کردن منو"
                aria-expanded={ui.railExpanded}
                onClick={toggleRailExpand}
              >
                <Icon name="chevronLeft" className="ico-slot-xs" />
              </button>
            </div>

            <button
              type="button"
              className="rail-icon-btn"
              title="جستجو ( / )"
              aria-label="جستجو"
              onClick={() => {
                modalState.searchOpen = true;
                notify();
              }}
            >
              <Icon name="search" className="ico-slot" />
              <span className="rail-label">جستجو</span>
            </button>

            <button
              type="button"
              className={`rail-icon-btn ${state.view === "hub" ? "active" : ""}`}
              title="صفحه اصلی"
              aria-label="صفحه اصلی"
              onClick={() => void navigateRail("hub")}
            >
              <Icon name={state.view === "hub" ? "hubActive" : "hub"} className="ico-slot" />
              <span className="rail-label">صفحه اصلی</span>
            </button>

            <button
              type="button"
              className={`rail-icon-btn ${["learning", "comprehensive", "micro"].includes(state.view) ? "active" : ""}`}
              title="Learning"
              aria-label="Learning"
              onMouseEnter={() => { void import("./views/LibraryView"); }}
              onClick={() => void navigateRail("learning")}
            >
              <Icon name={["learning", "comprehensive", "micro"].includes(state.view) ? "learningActive" : "learning"} className="ico-slot" />
              <span className="rail-label" dir="ltr">
                Learning
              </span>
            </button>

            <button
              type="button"
              className={`rail-icon-btn ${state.view === "quiz" ? "active" : ""}`}
              title="Quiz"
              aria-label="Quiz"
              onMouseEnter={() => { void import("./views/QuizView"); }}
              onClick={() => void navigateRail("quiz")}
            >
              <Icon name={state.view === "quiz" ? "quizActive" : "quiz"} className="ico-slot" />
              <span className="rail-label" dir="ltr">
                Quiz
              </span>
            </button>
          </div>

          <div className="rail-bottom">
            {!isNativeApp() && ui.deferredInstallPrompt && (
              <button
                type="button"
                className="rail-icon-btn"
                title="نصب وب‌اپ"
                aria-label="نصب وب‌اپ"
                onClick={() => void triggerInstall()}
              >
                <Icon name="install" className="ico-slot" />
                <span className="rail-label">نصب وب‌اپ</span>
              </button>
            )}

            <button
              type="button"
              className={`rail-icon-btn ${state.view === "profile" ? "active" : ""}`}
              title="پنل کاربری"
              aria-label="پنل کاربری"
              onMouseEnter={() => { void import("./views/ProfileView"); }}
              onClick={() => void navigateRail("profile")}
            >
                <span
                  className="rail-ico-wrap"
                >
                <Icon name={state.view === "profile" ? "profileActive" : "profile"} className="ico-slot" />
                <SyncDotBadge />
              </span>
              <span className="rail-label">پنل کاربری</span>
            </button>

            <button
              type="button"
              className={`rail-icon-btn ${state.view === "settings" ? "active" : ""}`}
              title="تنظیمات"
              aria-label="تنظیمات"
              onMouseEnter={() => { void import("./views/SettingsView"); }}
              onClick={() => void navigateRail("settings")}
            >
              <Icon name={state.view === "settings" ? "settingsActive" : "settings"} className="ico-slot" />
              <span className="rail-label">تنظیمات</span>
            </button>
          </div>
        </aside>
      )}

      <div className="main-column" ref={mainColRef}>
        {showChrome && (
          <header className={`context-bar ${getTimerDisplayMode() === "running" ? "is-study-live" : ""}`} id="topbar">
            <div className="context-inner">
              <div className="context-start">
                <button
                  type="button"
                  className="mobile-logo-btn"
                  title="صفحه اصلی"
                  aria-label="صفحه اصلی"
                  onClick={() => void navigateRail("hub")}
                >
                  <img src={getActiveLogoSrc()} alt="Scrub" width="34" height="34" />
                </button>
                <div className="context-pill">
                  <Icon name="pulseDoc" className="context-doc-ico ico-slot-sm" />
                  <span className="context-label">{getContextLabel()}</span>
                </div>
              </div>

              <TopStatsChips isDark={isDark} onToggleTheme={toggleTheme} />
            </div>
            <svg className="ecg-line" viewBox="0 0 1200 16" preserveAspectRatio="none" aria-hidden="true">
              <path
                d="M0,11 L210,11 L218,8 L224,11 L230,11 L234,13 L239,2 L245,15 L250,11 L260,11 L268,7.5 L277,11 L1200,11"
                fill="none"
                stroke="url(#ecgGrad)"
                strokeWidth="1.25"
              />
              <defs>
                <linearGradient id="ecgGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.06" />
                  <stop offset="18%" stopColor="var(--accent)" stopOpacity="0.52" />
                  <stop offset="28%" stopColor="var(--ochre)" stopOpacity="0.46" />
                  <stop offset="55%" stopColor="var(--accent)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
                </linearGradient>
              </defs>
            </svg>
          </header>
        )}

        {showNetBanner && (
          <div
            className={`network-status-banner ${isGuest ? "is-local-guest" : syncMeta.isOffline ? "is-offline" : "is-error"}`}
            role="status"
            aria-live="polite"
          >
            <div className="net-banner-text">
              <span className="net-banner-msg">
                {isGuest
                  ? "حالت محلی فعال است · اطلاعات روی این دستگاه ذخیره می‌شوند"
                  : syncMeta.isOffline
                    ? "آفلاین هستید، تغییرات روی این دستگاه ذخیره می‌شوند"
                    : syncMeta.needsReauth
                      ? "نشست همگام‌سازی منقضی شده؛ یک بار دوباره وارد شوید (داده‌های دستگاه محفوظ است)"
                      : syncMeta.lastError === "payload_too_large"
                        ? "حجم داده‌های ذخیره‌شده بیش از سقف سرور (۲ مگابایت) است"
                        : "ارتباط با سرور همگام‌سازی برقرار نشد"}
              </span>
              {!isGuest && lastSyncStr && (
                <span className="net-banner-sub">آخرین همگام‌سازی: {lastSyncStr}</span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm net-banner-btn"
              onClick={() => {
                if (isGuest || syncMeta.needsReauth) {
                  if (!isGuest) state.authDraftUser = state.userCode;
                  state.authMode = "login";
                  state.authError = "";
                  state.view = "login";
                  hooks.render(true, true);
                  return;
                }
                void retrySyncNow(false);
              }}
            >
              {isGuest ? "اتصال به حساب اصلی" : syncMeta.isOffline ? "بررسی اتصال" : syncMeta.needsReauth ? "ورود مجدد" : "تلاش مجدد"}
            </button>
          </div>
        )}

        <main
          className={
            !showChrome || state.view === "login"
              ? "login-main"
              : state.view === "reader"
                ? "container reader-container"
                : "container"
          }
          id="appRoot"
          ref={appRootRef}
          tabIndex={-1}
        >
          <ErrorBoundary>
            <Suspense fallback={<LazyFallback />}>
              {slideCls ? (
                <div key={viewKey} className={slideCls}>
                  {renderView()}
                </div>
              ) : (
                <div key={viewKey} className="view-enter">
                  {renderView()}
                </div>
              )}
            </Suspense>
          </ErrorBoundary>
        </main>

        {showChrome && state.view !== "reader" && (
          <nav className="mobile-nav" id="mobileNav" aria-label="منوی اصلی">
            <button
              type="button"
              className={`mnav-btn ${state.view === "hub" ? "active" : ""}`}
              onClick={() => void navigateRail("hub")}
            >
              <Icon name={state.view === "hub" ? "hubActive" : "hub"} className="ico-slot" />
              <span>خانه</span>
            </button>
            <button
              type="button"
              className={`mnav-btn ${["learning", "comprehensive", "micro"].includes(state.view) ? "active" : ""}`}
              onTouchStart={() => { void import("./views/LibraryView"); }}
              onClick={() => void navigateRail("learning")}
            >
              <Icon name={["learning", "comprehensive", "micro"].includes(state.view) ? "learningActive" : "learning"} className="ico-slot" />
              <span dir="ltr">Learning</span>
            </button>
            <button
              type="button"
              className={`mnav-btn ${state.view === "quiz" ? "active" : ""}`}
              onTouchStart={() => { void import("./views/QuizView"); }}
              onClick={() => void navigateRail("quiz")}
            >
              <Icon name={state.view === "quiz" ? "quizActive" : "quiz"} className="ico-slot" />
              <span dir="ltr">Quiz</span>
            </button>
            <button
              type="button"
              className={`mnav-btn ${state.view === "profile" ? "active" : ""}`}
              style={{ position: "relative" }}
              onTouchStart={() => { void import("./views/ProfileView"); }}
              onClick={() => void navigateRail("profile")}
            >
              <span className="mnav-ico-wrap">
                <Icon name={state.view === "profile" ? "profileActive" : "profile"} className="ico-slot" />
                <SyncDotBadge />
              </span>
              <span>پروفایل</span>
            </button>
            <button
              type="button"
              className={`mnav-btn ${state.view === "settings" ? "active" : ""}`}
              onTouchStart={() => { void import("./views/SettingsView"); }}
              onClick={() => void navigateRail("settings")}
            >
              <Icon name={state.view === "settings" ? "settingsActive" : "settings"} className="ico-slot" />
              <span>تنظیمات</span>
            </button>
          </nav>
        )}
      </div>

      <NoteModal />
      <RefsModal />
      <ImageLightbox />
      <UpdatePopup />
      <ScreenLoader />
      <ToastContainer />

      <Suspense fallback={null}>
        {showChrome && state.view === "hub" && !hasSeenSiteGuidePrompt(state.profile, state.userCode) && (
          <SiteGuideWelcomeModal />
        )}
        {modalState.siteGuideOpen && <SiteGuideModal />}
        {modalState.searchOpen && <SearchModal />}
        {modalState.qchartTarget && <QChartModal />}
        {modalState.offlineOpen && <OfflineModal />}
      </Suspense>
    </div>
  );
}
