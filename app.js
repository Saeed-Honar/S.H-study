/* Scrub: Thin entry point — wires master render, hooks & boot */
import { APP_VERSION, THEME_KEY } from "./js/constants.js";
import { hooks, state, syncMeta } from "./js/state.js";
import { escapeHtml, hydrateStaticIcons } from "./js/utils.js";
import { enforceAuthResetEpoch, loadLocalProfile } from "./js/storage.js";
import { cancelAutoRetry, pullAndMerge, pushProfileNow, schedulePush } from "./js/sync.js";
import { ensureAllBookIndexes, ensureAllCourseIndexes, fetchIndex } from "./js/loader.js";
import { applyHashRoute, pushAppRoute } from "./js/router.js";
import { startStudyTicker, updateChrome } from "./js/chrome.js";
import { renderLogin, bindLoginEvents } from "./js/auth.js";
import { renderHub, renderLearningHub, renderPracticeHub, bindHubEvents, bindLearningHubEvents, bindPracticeHubEvents } from "./js/hub.js";
import { bindGlobalControls } from "./js/modals.js";
import { initSegmentedGlides, playStagger, playViewEnter } from "./js/motion.js";
import { initAppUpdater, stripUpdateQueryParam } from "./js/updater.js";
import { consumeTabSlideDir, initTabSwipe } from "./js/swipe.js";
import { getLoadedChunk, loadChunk, scheduleIdleChunkWarm } from "./js/chunks.js";

let lastRenderedView = "";
let renderSeq = 0;
const BOOT_SNAPSHOT_KEY = "elitemd_boot_snapshot_v2";
const OLD_BOOT_SNAPSHOT_KEY = "elitemd_boot_snapshot_v1";

const VIEW_CHUNK_MAP = {
  profile: "profile",
  settings: "settings",
  comprehensive: "library",
  micro: "library",
  quiz: "quiz",
  roadmap: "roadmap",
  reader: "reader",
  saved: "vault"
};

function saveBootSnapshot() {
  try {
    const courseIndexes = {};
    for (const [k, v] of state.courseIndexCache.entries()) {
      if (v && Array.isArray(v.chapters)) courseIndexes[k] = v;
    }
    if (Object.keys(courseIndexes).length) {
      localStorage.setItem(BOOT_SNAPSHOT_KEY, JSON.stringify({
        version: APP_VERSION,
        ts: Date.now(),
        courseIndexes
      }));
    }
  } catch (_) {}
}

function hydrateBootSnapshot() {
  try {
    localStorage.removeItem(OLD_BOOT_SNAPSHOT_KEY);
    const raw = localStorage.getItem(BOOT_SNAPSHOT_KEY);
    if (!raw) return false;
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== "object" || snap.version !== APP_VERSION) return false;
    let loaded = false;
    for (const [k, v] of Object.entries(snap.courseIndexes || {})) {
      if (v && Array.isArray(v.chapters) && !state.courseIndexCache.has(k)) {
        state.courseIndexCache.set(k, v);
        loaded = true;
      }
    }
    return loaded;
  } catch (_) {
    return false;
  }
}

/* Master Render (sync when chunk is ready; safe async lazy-load with race-condition & error guards) */
function finalizeRenderedView(root, prevView, scrollTop, pushHistory) {
  if (pushHistory) pushAppRoute(false);
  initSegmentedGlides(root);
  if (prevView !== state.view) {
    const slideDir = consumeTabSlideDir();
    lastRenderedView = state.view;
    root.classList.remove("md-tab-slide-left", "md-tab-slide-right", "md-view-enter");
    if (slideDir) {
      void root.offsetWidth;
      root.classList.add(slideDir === "to-left" ? "md-tab-slide-left" : "md-tab-slide-right");
    } else {
      playViewEnter(root);
    }
  }
  if (["hub", "learning", "practice"].includes(state.view)) {
    playStagger(root, ".hub-sq-tile, .subject-card");
  } else if (state.view === "comprehensive" || state.view === "micro") {
    playStagger(root, ".subject-card, .chapter-acc-card");
  } else if (state.view === "saved") {
    playStagger(root, ".hub-sq-tile, .saved-chunk-card, .saved-q-card");
  }
  if (scrollTop && !document.body.classList.contains("reader-mobile-locked")) {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  if (state.view === "hub") scheduleIdleChunkWarm();
}

function renderChunkError(root, retryFn) {
  root.innerHTML = `
    <div class="card empty-state">
      <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">بارگذاری این بخش انجام نشد</div>
      <div style="font-size:13px;color:var(--text-muted);margin-bottom:14px;">اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.</div>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" id="btnChunkRetry">تلاش مجدد</button>
        <button type="button" class="btn btn-sm" id="btnChunkGoHome">بازگشت به خانه</button>
      </div>
    </div>
  `;
  const retryBtn = document.getElementById("btnChunkRetry");
  if (retryBtn) retryBtn.onclick = retryFn;
  const homeBtn = document.getElementById("btnChunkGoHome");
  if (homeBtn) homeBtn.onclick = () => { state.view = "hub"; render(true, true); };
}

function render(scrollTop = true, pushHistory = true) {
  const seq = ++renderSeq;
  const prevView = lastRenderedView;
  const targetView = state.view;
  updateChrome();
  const root = document.getElementById("appRoot");

  if (!state.isAuthenticated || !state.profile || targetView === "login") {
    lastRenderedView = "login";
    root.innerHTML = renderLogin();
    bindLoginEvents();
    if (pushHistory) pushAppRoute(true);
    return;
  }

  const chunkName = VIEW_CHUNK_MAP[targetView] || null;
  const needsMcGeeIndex = (targetView === "roadmap" && (state.activeBookId || "mcgee") === "mcgee" && !state.index)
    || (targetView === "profile" && !state.index);
  const readyMod = chunkName ? getLoadedChunk(chunkName) : null;

  if ((chunkName && !readyMod) || (targetView === "roadmap" && needsMcGeeIndex)) {
    let loaderTimer = setTimeout(() => {
      if (seq !== renderSeq) return;
      root.innerHTML = `<div class="card empty-state" style="padding:36px 16px;">در حال آماده‌سازی...</div>`;
    }, 120);

    const tasks = [];
    if (chunkName && !readyMod) tasks.push(loadChunk(chunkName));
    if (targetView === "roadmap" && needsMcGeeIndex) tasks.push(fetchIndex());

    Promise.all(tasks)
      .then(() => {
        clearTimeout(loaderTimer);
        if (seq !== renderSeq || state.view !== targetView) return;
        render(scrollTop, pushHistory);
      })
      .catch(() => {
        clearTimeout(loaderTimer);
        if (seq !== renderSeq || state.view !== targetView) return;
        renderChunkError(root, () => render(scrollTop, pushHistory));
      });
    return;
  }

  if (targetView === "profile" && needsMcGeeIndex) {
    ensureAllBookIndexes()
      .then(() => {
        if (seq === renderSeq && state.view === "profile") render(false, false);
      })
      .catch(() => {});
  }

  switch (targetView) {
    case "learning":
      root.innerHTML = renderLearningHub();
      bindLearningHubEvents();
      break;
    case "profile":
      root.innerHTML = readyMod.renderProfileView();
      readyMod.bindProfileViewEvents();
      break;
    case "settings":
      root.innerHTML = readyMod.renderSettingsView();
      readyMod.bindSettingsViewEvents();
      break;
    case "comprehensive":
      root.innerHTML = readyMod.renderCourseLibrary("comprehensive");
      readyMod.bindCourseLibraryEvents();
      break;
    case "micro":
      root.innerHTML = readyMod.renderCourseLibrary("micro");
      readyMod.bindCourseLibraryEvents();
      break;
    case "quiz":
      root.innerHTML = readyMod.renderQuizView();
      readyMod.bindQuizEvents();
      break;
    case "practice":
      root.innerHTML = renderPracticeHub();
      bindPracticeHubEvents();
      break;
    case "roadmap":
      root.innerHTML = readyMod.renderRoadmap();
      readyMod.bindRoadmapEvents();
      break;
    case "reader":
      if (state.activeChapter) {
        root.innerHTML = readyMod.renderReader();
        readyMod.bindReaderEvents();
      } else {
        state.view = "hub";
        root.innerHTML = renderHub();
        bindHubEvents();
      }
      break;
    case "saved":
      root.innerHTML = readyMod.renderSavedVault();
      readyMod.bindSavedEvents();
      break;
    case "hub":
    default:
      root.innerHTML = renderHub();
      bindHubEvents();
      break;
  }

  finalizeRenderedView(root, prevView, scrollTop, pushHistory);
}



async function init() {
  stripUpdateQueryParam();
  hydrateStaticIcons();
  document.documentElement.style.setProperty("--book-size", state.bookSize);
  const isDarkBoot = localStorage.getItem(THEME_KEY) === "dark";
  document.body.classList.toggle("theme-dark", isDarkBoot);
  document.documentElement.classList.toggle("theme-dark-boot", isDarkBoot);

  bindGlobalControls();
  initTabSwipe();
  // Prevent accidental text selection across non-editable UI (Android/iOS long-press)
  document.addEventListener("selectstart", (e) => {
    const el = e.target;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
    e.preventDefault();
  });

  window.addEventListener("popstate", () => applyHashRoute(location.hash));
  document.addEventListener("visibilitychange", () => {
    if (!state.isAuthenticated) return;
    if (document.visibilityState === "hidden" && syncMeta.pushDirty) schedulePush(true, true);
    else if (document.visibilityState === "visible") pullAndMerge(false, true);
  });
  window.addEventListener("pagehide", () => {
    if (state.isAuthenticated && state.profile && syncMeta.pushDirty) pushProfileNow(true);
  });
  window.addEventListener("offline", () => {
    syncMeta.isOffline = true;
    cancelAutoRetry();
    syncMeta.state = "local";
    updateChrome();
  });
  window.addEventListener("online", () => {
    syncMeta.isOffline = false;
    if (!state.isAuthenticated) return;
    if (syncMeta.pushDirty) pushProfileNow(false);
    pullAndMerge(true, true);
  });

  startStudyTicker();
  initAppUpdater();

  await enforceAuthResetEpoch();

  if (state.isAuthenticated && state.userCode) {
    state.profile = await loadLocalProfile(state.userCode);
    const bootHash = (location.hash || "#hub").replace(/^#/, "");
    const fastViews = ["", "hub", "learning", "profile", "settings"];
    const hasFastView = fastViews.includes(bootHash);

    if (hasFastView && hydrateBootSnapshot()) {
      // Optimistic cold start: render immediately from local snapshot, then revalidate in background (McGee index stays lazy!)
      state.view = bootHash || "hub";
      render(true, false);
      ensureAllCourseIndexes()
        .then(() => {
          saveBootSnapshot();
          if (!["reader", "quiz", "login", "hub"].includes(state.view)) render(false, false);
          return pullAndMerge(true, true);
        })
        .catch(() => {});
    } else if (hasFastView) {
      // Cold boot without snapshot: fetch only compact course indexes; defer heavy McGee index until M.D/Search/Resume
      await ensureAllCourseIndexes();
      saveBootSnapshot();
      await applyHashRoute(location.hash);
      pullAndMerge(true, true).catch(() => {});
    } else {
      await ensureAllCourseIndexes();
      saveBootSnapshot();
      await applyHashRoute(location.hash);
      pullAndMerge(true, true).catch(() => {});
    }
  } else {
    state.view = "login";
    render(true, true);
  }
}

hooks.render = render;
hooks.updateChrome = updateChrome;

init().catch((err) => {
  document.getElementById("appRoot").innerHTML = `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}</div>`;
});
