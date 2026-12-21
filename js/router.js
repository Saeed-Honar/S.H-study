/* Hash Router: URL hash sync & deep-link restoration */
import { hooks, state } from "./state.js";
import { ensureAllCourseIndexes, fetchCourseQuestions, openChapter, openCourseUnit, showScreenLoader } from "./loader.js";

/* Hash Router */
export function buildCurrentHash() {
  if (!state.isAuthenticated || state.view === "login") return "#login";
  if (state.view === "reader" && state.activeChapter) {
    if (state.activeSourceType === "course" && state.activeCourseId) {
      return `#course/${state.activeCourseId}/${state.activeLessonMode}/${state.activeChapter.unit_id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    return `#reader/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
  }
  if (state.view === "quiz") {
    if (!state.selectedQuizCourseId) return "#quiz";
    if (!state.quizMode) return `#quiz/${state.selectedQuizCourseId}`;
    if (state.quizMode === "chapter" && !state.quizChapterId) return `#quiz/${state.selectedQuizCourseId}/chapter`;
    if (state.quizMode === "chapter" && state.quizChapterId) return `#quiz/${state.selectedQuizCourseId}/chapter/${state.quizChapterId}/${state.quizIndex}`;
    return `#quiz/${state.selectedQuizCourseId}/${state.quizMode}/${state.quizIndex}`;
  }
  if (state.view === "comprehensive" || state.view === "micro") {
    return state.selectedCourseId ? `#${state.view}/${state.selectedCourseId}` : `#${state.view}`;
  }
  if (["learning", "profile", "practice", "roadmap", "saved"].includes(state.view)) return `#${state.view}`;
  return "#hub";
}

export function pushAppRoute(replace = false) {
  const hash = buildCurrentHash();
  if (location.hash === hash) return;
  try {
    if (replace) history.replaceState({ view: state.view }, "", hash);
    else history.pushState({ view: state.view }, "", hash);
  } catch (_) {}
}

export async function applyHashRoute(hashStr) {
  if (!state.isAuthenticated || !state.profile) {
    state.view = "login";
    hooks.render(true, false);
    return;
  }
  const clean = (hashStr || "#hub").replace(/^#/, "");
  if (clean.startsWith("reader/")) {
    const parts = clean.split("/");
    if (parts[1]) { await openChapter(parts[1], Number(parts[2] || 0), Number(parts[3] || 0), false); return; }
  }
  if (clean.startsWith("course/")) {
    const [, cId, mode, unitId, mIdx, sIdx] = clean.split("/");
    if (cId && unitId) {
      await openCourseUnit(cId, unitId, mode === "micro" ? "micro" : "comprehensive", Number(mIdx || 0), Number(sIdx || 0), false);
      return;
    }
  }
  if (clean.startsWith("quiz")) {
    await ensureAllCourseIndexes();
    const parts = clean.split("/");
    state.selectedQuizCourseId = parts[1] || null;
    state.quizMode = parts[2] || null;
    if (state.selectedQuizCourseId && !state.courseQuestionsCache.has(state.selectedQuizCourseId)) {
      showScreenLoader("در حال دریافت تست‌ها...");
    }
    if (state.selectedQuizCourseId) await fetchCourseQuestions(state.selectedQuizCourseId);
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.quizCurrentPick = null;
    if (state.quizMode === "chapter") {
      state.quizChapterId = parts[3] || null;
      state.quizIndex = Math.max(0, Number(parts[4] || 0));
    } else {
      state.quizChapterId = null;
      state.quizIndex = Math.max(0, Number(parts[3] || 0));
    }
    state.view = "quiz";
    hooks.render(true, false);
    return;
  }
  if (clean.startsWith("comprehensive/") || clean.startsWith("micro/")) {
    const [mode, cId] = clean.split("/");
    await ensureAllCourseIndexes();
    state.selectedCourseId = cId || null;
    state.expandedUnitId = null;
    state.view = mode;
    hooks.render(true, false);
    return;
  }
  if (["learning", "profile", "practice", "roadmap", "saved", "comprehensive", "micro", "hub"].includes(clean)) {
    if (clean === "comprehensive" || clean === "micro") {
      await ensureAllCourseIndexes();
      state.selectedCourseId = null;
      state.expandedUnitId = null;
    } else if (clean === "roadmap") {
      state.openParts.clear();
    }
    state.view = clean;
    hooks.render(true, false);
    return;
  }
  state.view = "hub";
  hooks.render(true, false);
}
