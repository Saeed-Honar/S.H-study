/* Smooth horizontal tab swipe slider between primary RTL destinations: hub -> learning -> quiz -> profile */
import { hooks, state } from "./state.js";
import { ensureAllCourseIndexes } from "./loader.js";
import { prefersReducedMotion } from "./motion.js";

const PRIMARY_TABS = ["hub", "learning", "quiz", "profile", "settings"];

function getCurrentTabIndex() {
  if (state.view === "hub") return 0;
  if (state.view === "learning") return 1;
  if (state.view === "quiz" && !state.selectedQuizCourseId) return 2;
  if (state.view === "profile") return 3;
  if (state.view === "settings") return 4;
  return -1;
}

function canSwipeFromEvent(e) {
  if (!state.isAuthenticated || !state.profile) return false;
  if (getCurrentTabIndex() < 0) return false;
  if (document.querySelector(".modal-backdrop.open")) return false;
  if (e.target.closest("input, textarea, select, .table-wrap, .roadmap-filter-bar, .segmented-ctrl, .jalali-chart-scroll, [data-no-tab-swipe], .quiz-palette-drawer")) {
    return false;
  }
  return true;
}

let bound = false;
let pendingSlideDir = "";

export function consumeTabSlideDir() {
  const dir = pendingSlideDir;
  pendingSlideDir = "";
  return dir;
}

export function setNextTabSlideDir(prevView, nextView) {
  const prevIdx = PRIMARY_TABS.indexOf(prevView);
  const nextIdx = PRIMARY_TABS.indexOf(nextView);
  if (prevIdx < 0 || nextIdx < 0 || prevIdx === nextIdx) return;
  // RTL order: hub (0, right) -> learning (1) -> quiz (2) -> profile (3, left)
  pendingSlideDir = nextIdx > prevIdx ? "to-left" : "to-right";
}

export function initTabSwipe() {
  if (bound) return;
  bound = true;

  const root = document.getElementById("appRoot");
  if (!root) return;

  let startX = 0;
  let startY = 0;
  let startAt = 0;
  let dx = 0;
  let tracking = false;
  let axis = "";

  const reset = () => {
    tracking = false;
    axis = "";
    dx = 0;
    if (prefersReducedMotion()) {
      root.style.transform = "";
      root.style.opacity = "";
      root.style.transition = "";
      return;
    }
    root.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease";
    root.style.transform = "";
    root.style.opacity = "";
    setTimeout(() => {
      if (!tracking) root.style.transition = "";
    }, 260);
  };

  root.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || !canSwipeFromEvent(e)) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startAt = Date.now();
    dx = 0;
    axis = "";
    tracking = true;
    root.style.transition = "none";
  }, { passive: true });

  root.addEventListener("touchmove", (e) => {
    if (!tracking || e.touches.length !== 1) return;
    const curDx = e.touches[0].clientX - startX;
    const curDy = e.touches[0].clientY - startY;
    if (!axis) {
      if (Math.abs(curDx) < 12 && Math.abs(curDy) < 12) return;
      axis = Math.abs(curDx) > Math.abs(curDy) * 1.3 ? "x" : "y";
      if (axis === "y") {
        tracking = false;
        root.style.transition = "";
        return;
      }
    }
    dx = curDx;
    const tabIdx = getCurrentTabIndex();
    // In RTL bottom nav: drag RIGHT (+dx) pulls the LEFT tab in (tabIdx + 1)
    // drag LEFT (-dx) pulls the RIGHT tab in (tabIdx - 1)
    const goingNext = dx > 0;
    const blocked = (goingNext && tabIdx >= PRIMARY_TABS.length - 1) || (!goingNext && tabIdx <= 0);
    const resisted = blocked ? dx * 0.2 : dx * 0.58;
    const clamped = Math.max(-120, Math.min(120, resisted));
    if (!prefersReducedMotion()) {
      root.style.transform = `translate3d(${Math.round(clamped)}px, 0, 0)`;
      const fade = blocked ? 0.04 : Math.min(0.24, Math.abs(clamped) / 420);
      root.style.opacity = (1 - fade).toFixed(3);
    }
  }, { passive: true });

  root.addEventListener("touchend", async () => {
    if (!tracking) return;
    const delta = dx;
    const elapsed = Math.max(1, Date.now() - startAt);
    const velocity = Math.abs(delta) / elapsed;
    const tabIdx = getCurrentTabIndex();
    const shouldSwitch = axis === "x" && (Math.abs(delta) >= 68 || (Math.abs(delta) >= 38 && velocity > 0.48));

    if (shouldSwitch && tabIdx >= 0) {
      const goingNext = delta > 0;
      const targetIdx = goingNext ? tabIdx + 1 : tabIdx - 1;
      if (targetIdx >= 0 && targetIdx < PRIMARY_TABS.length) {
        const dest = PRIMARY_TABS[targetIdx];
        pendingSlideDir = goingNext ? "to-left" : "to-right";
        tracking = false;
        axis = "";
        dx = 0;
        root.style.transition = "";
        root.style.transform = "";
        root.style.opacity = "";
        if (dest === "quiz") {
          await ensureAllCourseIndexes();
          state.selectedQuizCourseId = null;
          state.quizMode = null;
          state.quizExamGroup = null;
          state.quizChapterId = null;
          state.quizPaletteOpen = false;
          state.quizShowMeta = false;
        } else if (dest === "learning") {
          state.expandedUnitId = null;
        }
        state.view = dest;
        hooks.render(true, true);
        return;
      }
    }
    reset();
  }, { passive: true });

  root.addEventListener("touchcancel", reset, { passive: true });
}
