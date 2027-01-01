/* Smooth horizontal tab swipe slider between primary RTL destinations:
   hub -> learning -> quiz -> profile -> settings */
import { ensureAllCourseIndexes } from "./loader";
import { prefersReducedMotion } from "./motion";
import { hooks, modalState, state } from "./store";
import type { AppView } from "../types";

export const PRIMARY_TABS: readonly AppView[] = ["hub", "learning", "quiz", "profile", "settings"];

export function getCurrentTabIndex(): number {
  if (state.view === "hub") return 0;
  if (state.view === "learning") return 1;
  if (state.view === "quiz" && !state.selectedQuizCourseId) return 2;
  if (state.view === "profile") return 3;
  if (state.view === "settings") return 4;
  return -1;
}

function hasScrollableHorizontalAncestor(el: HTMLElement | null): boolean {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body && cur.id !== "appShell") {
    if (cur.nodeType === 1 && cur.scrollWidth > cur.clientWidth + 6) {
      const ox = window.getComputedStyle(cur).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function canSwipeFromEvent(e: TouchEvent): boolean {
  if (!state.isAuthenticated || !state.profile) return false;
  if (getCurrentTabIndex() < 0) return false;
  if (
    modalState.noteTarget ||
    modalState.refsOpen ||
    modalState.searchOpen ||
    modalState.qchartTarget ||
    modalState.offlineOpen ||
    modalState.lightboxSrc
  ) {
    return false;
  }
  const target = e.target as HTMLElement | null;
  if (!target || typeof target.closest !== "function") return false;
  if (
    target.closest(
      "input, textarea, select, option, .side-rail, .context-bar, .mobile-nav, .modal-backdrop, .update-popup, .roadmap-filter-bar, .segmented-ctrl, [data-no-tab-swipe], .quiz-palette-drawer, .hub-search-shell.is-expanded"
    )
  ) {
    return false;
  }
  if (hasScrollableHorizontalAncestor(target)) return false;
  return true;
}

let pendingSlideDir: "" | "to-left" | "to-right" = "";

export function consumeTabSlideDir(): "" | "to-left" | "to-right" {
  const dir = pendingSlideDir;
  pendingSlideDir = "";
  return dir;
}

export function setNextTabSlideDir(prevView: AppView, nextView: AppView): void {
  const prevIdx = PRIMARY_TABS.indexOf(prevView);
  const nextIdx = PRIMARY_TABS.indexOf(nextView);
  if (prevIdx < 0 || nextIdx < 0 || prevIdx === nextIdx) return;
  // RTL order: hub (0, right) -> learning (1) -> quiz (2) -> profile (3) -> settings (4, left)
  pendingSlideDir = nextIdx > prevIdx ? "to-left" : "to-right";
}

export function bindTabSwipe(shell: HTMLElement, root: HTMLElement): () => void {
  let startX = 0;
  let startY = 0;
  let startAt = 0;
  let dx = 0;
  let tracking = false;
  let axis: "" | "x" | "y" = "";
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  let moveRafId = 0;
  let pendingTransform = "";
  let pendingOpacity = "";

  const flushMoveFrame = () => {
    moveRafId = 0;
    if (!tracking) return;
    if (pendingTransform) root.style.transform = pendingTransform;
    if (pendingOpacity) root.style.opacity = pendingOpacity;
  };

  const clearInlineTransform = () => {
    if (moveRafId) {
      cancelAnimationFrame(moveRafId);
      moveRafId = 0;
    }
    pendingTransform = "";
    pendingOpacity = "";
    root.style.transition = "";
    root.style.transform = "";
    root.style.opacity = "";
  };

  const reset = () => {
    tracking = false;
    axis = "";
    dx = 0;
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    if (prefersReducedMotion()) {
      clearInlineTransform();
      return;
    }
    root.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease";
    root.style.transform = "";
    root.style.opacity = "";
    resetTimer = setTimeout(() => {
      if (!tracking) root.style.transition = "";
      resetTimer = null;
    }, 240);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !canSwipeFromEvent(e)) {
      tracking = false;
      return;
    }
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startAt = Date.now();
    dx = 0;
    axis = "";
    tracking = true;
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!tracking || e.touches.length !== 1) return;
    const curDx = e.touches[0].clientX - startX;
    const curDy = e.touches[0].clientY - startY;
    if (!axis) {
      if (Math.abs(curDx) < 16 && Math.abs(curDy) < 14) return;
      // Require a clearly horizontal gesture so angled vertical scrolls never get hijacked (especially on iOS)
      axis = Math.abs(curDx) > Math.abs(curDy) * 1.6 ? "x" : "y";
      if (axis === "y") {
        tracking = false;
        root.style.transition = "";
        return;
      }
      root.style.transition = "none";
    }
    if (axis !== "x") return;
    dx = curDx;
    const tabIdx = getCurrentTabIndex();
    if (tabIdx < 0) {
      reset();
      return;
    }
    // RTL bottom nav:
    // Drag RIGHT (+dx) pulls the LEFT tab in (tabIdx + 1)
    // Drag LEFT (-dx) pulls the RIGHT tab in (tabIdx - 1)
    const goingNext = dx > 0;
    const blocked = (goingNext && tabIdx >= PRIMARY_TABS.length - 1) || (!goingNext && tabIdx <= 0);
    const resisted = blocked ? dx * 0.16 : dx * 0.52;
    const clamped = Math.max(-110, Math.min(110, resisted));
    if (!prefersReducedMotion()) {
      pendingTransform = `translate3d(${Math.round(clamped)}px, 0, 0)`;
      const fade = blocked ? 0.03 : Math.min(0.2, Math.abs(clamped) / 460);
      pendingOpacity = (1 - fade).toFixed(3);
      if (!moveRafId) moveRafId = requestAnimationFrame(flushMoveFrame);
    }
  };

  const finishSwipe = () => {
    if (!tracking) return;
    const wasX = axis === "x";
    const delta = dx;
    const elapsed = Math.max(1, Date.now() - startAt);
    const velocity = Math.abs(delta) / elapsed;
    const tabIdx = getCurrentTabIndex();
    const shouldSwitch =
      wasX && (Math.abs(delta) >= 56 || (Math.abs(delta) >= 32 && velocity > 0.36));

    if (shouldSwitch && tabIdx >= 0) {
      const goingNext = delta > 0;
      const targetIdx = goingNext ? tabIdx + 1 : tabIdx - 1;
      if (targetIdx >= 0 && targetIdx < PRIMARY_TABS.length) {
        const dest = PRIMARY_TABS[targetIdx];
        pendingSlideDir = goingNext ? "to-left" : "to-right";
        tracking = false;
        axis = "";
        dx = 0;
        clearInlineTransform();
        if (dest === "quiz") {
          state.selectedQuizCourseId = null;
          state.quizMode = null;
          state.quizExamGroup = null;
          state.quizChapterId = null;
          state.quizLessonId = null;
          state.quizPaletteOpen = false;
          state.quizShowMeta = false;
          void ensureAllCourseIndexes();
        } else if (dest === "learning") {
          state.expandedUnitId = null;
          void ensureAllCourseIndexes();
        }
        state.view = dest;
        hooks.render(true, true);
        return;
      }
    }
    reset();
  };

  shell.addEventListener("touchstart", onTouchStart, { passive: true });
  shell.addEventListener("touchmove", onTouchMove, { passive: true });
  shell.addEventListener("touchend", finishSwipe, { passive: true });
  shell.addEventListener("touchcancel", reset, { passive: true });

  return () => {
    if (resetTimer) clearTimeout(resetTimer);
    shell.removeEventListener("touchstart", onTouchStart);
    shell.removeEventListener("touchmove", onTouchMove);
    shell.removeEventListener("touchend", finishSwipe);
    shell.removeEventListener("touchcancel", reset);
    clearInlineTransform();
  };
}
