import type { AppView, QuizExamGroup } from "../types";
import { hooks, state } from "./store";
import {
  ensureAllBookIndexes,
  ensureAllCourseIndexes,
  fetchBookIndex,
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseExamIndex,
  fetchCourseExamPage,
  fetchIndex,
  hideScreenLoader,
  openBookChapter,
  openChapter,
  openCourseUnit,
  showScreenLoader
} from "./loader";

export function buildCurrentHash(): string {
  if (!state.isAuthenticated || state.view === "login") return "#login";
  if (state.view === "reader" && state.activeChapter) {
    if (state.activeSourceType === "course" && state.activeCourseId) {
      return `#course/${state.activeCourseId}/${state.activeLessonMode}/${state.activeChapter.unit_id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    const bId = state.activeChapter.bookId || state.activeBookId || "mcgee";
    if (bId !== "mcgee") {
      return `#book/${bId}/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    return `#reader/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
  }
  if (state.view === "quiz") {
    if (!state.selectedQuizCourseId) return "#quiz";
    if (!state.quizMode) return `#quiz/${state.selectedQuizCourseId}`;
    if (state.quizMode === "chapter" && !state.quizChapterId) return `#quiz/${state.selectedQuizCourseId}/chapter`;
    if (state.quizMode === "chapter" && state.quizChapterId) {
      return `#quiz/${state.selectedQuizCourseId}/chapter/${state.quizChapterId}/${state.quizIndex}`;
    }
    if (state.quizMode === "exam_desc" && !state.quizExamGroup) {
      return `#quiz/${state.selectedQuizCourseId}/exam_desc`;
    }
    if (state.quizMode === "exam_desc" && state.quizExamGroup) {
      return `#quiz/${state.selectedQuizCourseId}/exam_desc/${state.quizExamGroup}/${state.quizIndex}`;
    }
    return `#quiz/${state.selectedQuizCourseId}/${state.quizMode}/${state.quizIndex}`;
  }
  if (state.view === "comprehensive" || state.view === "micro") {
    return state.selectedCourseId ? `#${state.view}/${state.selectedCourseId}` : `#${state.view}`;
  }
  if (state.view === "roadmap" && state.activeBookId && state.activeBookId !== "mcgee") {
    return `#roadmap/${state.activeBookId}`;
  }
  if (["learning", "profile", "settings", "practice", "roadmap", "saved"].includes(state.view)) {
    return `#${state.view}`;
  }
  return "#hub";
}

export function pushAppRoute(replace = false): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const hash = buildCurrentHash();
  if (location.hash === hash) return;
  try {
    if (replace) history.replaceState({ view: state.view }, "", hash);
    else history.pushState({ view: state.view }, "", hash);
  } catch {
    // ignore history restriction
  }
}

export async function applyHashRoute(hashStr: string): Promise<void> {
  if (!state.isAuthenticated || !state.profile) {
    state.view = "login";
    hooks.render(true, false);
    return;
  }
  const clean = (hashStr || "#hub").replace(/^#/, "");
  if (clean.startsWith("book/")) {
    const [, bId, chId, mIdx, sIdx] = clean.split("/");
    if (bId && chId) {
      await openBookChapter(bId, chId, Number(mIdx || 0), Number(sIdx || 0), false);
      return;
    }
  }
  if (clean.startsWith("roadmap/")) {
    const [, bId] = clean.split("/");
    const targetBook = bId || "mcgee";
    await fetchBookIndex(targetBook);
    state.activeBookId = targetBook;
    state.openParts.clear();
    state.view = "roadmap";
    hooks.render(true, false);
    return;
  }
  if (clean.startsWith("reader/")) {
    const parts = clean.split("/");
    if (parts[1]) {
      await openChapter(parts[1], Number(parts[2] || 0), Number(parts[3] || 0), false);
      return;
    }
  }
  if (clean.startsWith("course/")) {
    const [, cId, mode, unitId, mIdx, sIdx] = clean.split("/");
    if (cId && unitId) {
      await openCourseUnit(
        cId,
        unitId,
        mode === "micro" ? "micro" : "comprehensive",
        Number(mIdx || 0),
        Number(sIdx || 0),
        false
      );
      return;
    }
  }
  if (clean.startsWith("quiz")) {
    await ensureAllCourseIndexes();
    const parts = clean.split("/");
    state.selectedQuizCourseId = parts[1] || null;
    state.quizMode = (parts[2] as AppStateQuizMode) || null;
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.quizCurrentPick = null;
    if (state.quizMode === "chapter") {
      state.quizExamGroup = null;
      state.quizChapterId = parts[3] || null;
      state.quizLessonId = null;
      state.quizIndex = Math.max(0, Number(parts[4] || 0) || 0);
      if (state.selectedQuizCourseId) {
        if (state.quizChapterId) {
          if (!state.courseChapterQuestionsCache.has(`${state.selectedQuizCourseId}:${state.quizChapterId}`)) {
            showScreenLoader("در حال دریافت تست‌ها...");
          }
          await fetchCourseChapterQuestions(state.selectedQuizCourseId, state.quizChapterId);
          hideScreenLoader();
        } else {
          await fetchCourseChartIndex(state.selectedQuizCourseId);
        }
      }
    } else if (state.quizMode === "exam_desc") {
      state.quizChapterId = null;
      state.quizLessonId = null;
      if (parts[3] === "residency" || parts[3] === "pre_internship") {
        state.quizExamGroup = parts[3] as QuizExamGroup;
        state.quizIndex = Math.max(0, Number(parts[4] || 0) || 0);
        if (state.selectedQuizCourseId) {
          const ei = await fetchCourseExamIndex(state.selectedQuizCourseId);
          const page = Math.floor(state.quizIndex / (ei?.pageSize || 40));
          await fetchCourseExamPage(state.selectedQuizCourseId, state.quizExamGroup, page);
        }
      } else {
        state.quizExamGroup = null;
        state.quizIndex = Math.max(0, Number(parts[3] || 0) || 0);
        if (state.selectedQuizCourseId) await fetchCourseExamIndex(state.selectedQuizCourseId);
      }
    } else {
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizIndex = Math.max(0, Number(parts[3] || 0) || 0);
      if (state.selectedQuizCourseId) {
        if (state.quizMode === "mixed") {
          await fetchCourseExamIndex(state.selectedQuizCourseId);
          await fetchCourseExamPage(state.selectedQuizCourseId, "residency", 0);
        } else {
          void fetchCourseChartIndex(state.selectedQuizCourseId);
          void fetchCourseExamIndex(state.selectedQuizCourseId);
        }
      }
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
    state.view = mode as "comprehensive" | "micro";
    hooks.render(true, false);
    return;
  }
  if (["learning", "profile", "settings", "practice", "roadmap", "saved", "comprehensive", "micro", "hub"].includes(clean)) {
    if (clean === "comprehensive" || clean === "micro") {
      await ensureAllCourseIndexes();
      state.selectedCourseId = null;
      state.expandedUnitId = null;
    } else if (clean === "roadmap") {
      await fetchIndex();
      state.activeBookId = "mcgee";
      state.openParts.clear();
    } else if (clean === "practice") {
      await ensureAllBookIndexes();
    }
    state.view = clean as AppView;
    hooks.render(true, false);
    return;
  }
  state.view = "hub";
  hooks.render(true, false);
}

type AppStateQuizMode = "chapter" | "exam_desc" | "mixed";
