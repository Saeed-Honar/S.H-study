/* Data Loader: index/chapter/question fetchers, in-flight dedup, loading UI & navigation */
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "./constants.js";
import { hooks, state } from "./state.js";
import { saveAndSync } from "./storage.js";
import { splitMarkdownIntoSlides, stripDecorativeChapterBanner } from "./markdown.js";
import { escapeHtml, estimateMinutes, findBestSlideIndexSmart, scoreTextMatch, showToast } from "./utils.js";

const inFlightFetches = new Map();

function dedupFetch(key, fetcher) {
  if (inFlightFetches.has(key)) return inFlightFetches.get(key);
  const p = fetcher().finally(() => inFlightFetches.delete(key));
  inFlightFetches.set(key, p);
  return p;
}

const ECG_PULSE_SVG = `
  <svg class="md-ecg-svg" viewBox="0 0 180 34" aria-hidden="true">
    <path class="md-ecg-track" d="M0,20 L54,20 L62,15 L70,20 L78,20 L84,25 L92,4 L100,30 L108,20 L122,20 L132,12 L142,20 L180,20" />
    <path class="md-ecg-pulse" d="M0,20 L54,20 L62,15 L70,20 L78,20 L84,25 L92,4 L100,30 L108,20 L122,20 L132,12 L142,20 L180,20" />
  </svg>
`;

export function buildInlineLoaderHtml(label = "در حال دریافت فصل...") {
  return `
    <div class="md-loader-inline" role="status" aria-live="polite">
      <div class="md-loader-inline-head">
        ${ECG_PULSE_SVG}
        <span>${escapeHtml(label)}</span>
      </div>
      <div class="md-skel-grid">
        <span class="md-skel-bar"></span>
        <span class="md-skel-bar md-skel-short"></span>
        <span class="md-skel-bar"></span>
      </div>
    </div>
  `;
}

export function showScreenLoader(label = "در حال آماده‌سازی...") {
  const root = document.getElementById("appRoot");
  if (!root) return;
  root.innerHTML = `
    <div class="md-loader-screen" role="status" aria-live="polite">
      <div class="md-loader-card">
        ${ECG_PULSE_SVG}
        <div class="md-loader-title">${escapeHtml(label)}</div>
        <div class="md-loader-sub">لطفاً یک لحظه صبر کنید</div>
      </div>
    </div>
  `;
}

/* Data loaders */
export async function fetchIndex() {
  if (state.index) return;
  return dedupFetch("index", async () => {
    const resp = await fetch("data/index.json");
    if (!resp.ok) throw new Error("Failed to load data/index.json");
    const data = await resp.json();
    state.index = data;
    state.microLookup.clear();
    for (const part of data.parts) {
      for (const ch of part.chapters) {
        for (const m of ch.micro_titles) {
          state.microLookup.set(m.id, {
            chId: ch.id,
            chTitle: ch.title_fa || ch.title,
            chNum: ch.number,
            microTitle: m.title,
            readMinutes: m.read_minutes,
            partId: part.id,
            partTitle: part.title_fa || part.title
          });
        }
      }
    }
  });
}

export function getActiveBookMeta(bookId = state.activeBookId) {
  return PRACTICE_RESOURCES.find((r) => r.id === bookId) || PRACTICE_RESOURCES[0];
}

export function getActiveBookIndex(bookId = state.activeBookId) {
  if (bookId === "mcgee") return state.index;
  return state.bookIndexCache.get(bookId) || null;
}

export async function fetchBookIndex(bookId, force = false) {
  if (bookId === "mcgee") { await fetchIndex(); return state.index; }
  const cached = state.bookIndexCache.get(bookId);
  if (!force && cached && Array.isArray(cached.parts)) return cached;
  const meta = getActiveBookMeta(bookId);
  if (!meta) return null;
  return dedupFetch(`bidx:${bookId}`, async () => {
    try {
      const resp = await fetch(meta.indexUrl);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.bookIndexCache.set(bookId, data);
      for (const part of (data.parts || [])) {
        for (const ch of (part.chapters || [])) {
          for (const m of (ch.micro_titles || [])) {
            state.bookMicroLookup.set(`${bookId}:${m.id}`, {
              bookId,
              chId: ch.id,
              chTitle: ch.title_fa || ch.title,
              chNum: ch.number,
              microTitle: m.title,
              readMinutes: m.read_minutes,
              partId: part.id,
              partTitle: part.title_fa || part.title
            });
          }
        }
      }
      return data;
    } catch (_) {
      return null;
    }
  });
}

export async function ensureAllBookIndexes() {
  await Promise.all(PRACTICE_RESOURCES.map((b) => fetchBookIndex(b.id)));
}

export async function fetchCourseIndex(courseId, force = false) {
  const cached = state.courseIndexCache.get(courseId);
  if (!force && cached && Array.isArray(cached.chapters)) return cached;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cidx:${courseId}`, async () => {
    try {
      const resp = await fetch(meta.indexUrl);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseIndexCache.set(courseId, data);
      return data;
    } catch (_) {
      return null;
    }
  });
}

export async function ensureAllCourseIndexes() {
  await Promise.all(AVAILABLE_COURSES.map((c) => fetchCourseIndex(c.id)));
}

export async function fetchCourseChapter(courseId, unitId) {
  const key = `${courseId}:${unitId}`;
  if (state.courseChapterCache.has(key)) return state.courseChapterCache.get(key);
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cch:${key}`, async () => {
    try {
      const resp = await fetch(meta.chapterUrl(unitId));
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseChapterCache.set(key, data);
      return data;
    } catch (_) {
      return null;
    }
  });
}

export function prefetchCourseChapter(courseId, unitId) {
  if (!courseId || !unitId) return;
  const key = `${courseId}:${unitId}`;
  if (state.courseChapterCache.has(key) || inFlightFetches.has(`cch:${key}`)) return;
  fetchCourseChapter(courseId, unitId).catch(() => {});
}

export async function fetchCourseChartIndex(courseId) {
  if (state.courseChartIndexCache.has(courseId)) return state.courseChartIndexCache.get(courseId);
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  const url = meta.chartIndexUrl || `data/courses/${courseId}/chart_index.json`;
  return dedupFetch(`cchi:${courseId}`, async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseChartIndexCache.set(courseId, data);
      return data;
    } catch (_) {
      return null;
    }
  });
}

export async function fetchCourseExamIndex(courseId) {
  if (state.courseExamIndexCache.has(courseId)) return state.courseExamIndexCache.get(courseId);
  return dedupFetch(`cexi:${courseId}`, async () => {
    try {
      const resp = await fetch(`data/courses/${courseId}/exam_index.json`);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseExamIndexCache.set(courseId, data);
      return data;
    } catch (_) {
      return null;
    }
  });
}

function cacheExamPageQuestions(courseId, group, pageIdx, data) {
  const key = `${courseId}:${group}:${pageIdx}`;
  state.courseExamPageCache.set(key, data);
  const qs = Array.isArray(data?.questions) ? data.questions : [];
  for (let i = 0; i < qs.length; i += 1) {
    const q = qs[i];
    if (q && q.q_id) state.courseExamQuestionCache.set(`${courseId}:${q.q_id}`, q);
  }
}

export async function fetchCourseExamPage(courseId, group, pageIdx) {
  const safePage = Math.max(0, Number(pageIdx) || 0);
  const key = `${courseId}:${group}:${safePage}`;
  if (state.courseExamPageCache.has(key)) return state.courseExamPageCache.get(key);

  const prefix = group === "residency" ? "res" : "pre";
  const full = state.courseQuestionsCache.get(courseId);
  if (full && Array.isArray(full.questions)) {
    const examIdx = state.courseExamIndexCache.get(courseId);
    const groupRows = examIdx ? (group === "residency" ? examIdx.res?.rows : examIdx.pre?.rows) : null;
    const pageSize = examIdx?.pageSize || 40;
    if (Array.isArray(groupRows)) {
      const byId = new Map(full.questions.map((q) => [q.q_id, q]));
      const slice = groupRows.slice(safePage * pageSize, (safePage + 1) * pageSize)
        .map((r) => byId.get(r[0]))
        .filter(Boolean);
      const data = { course_id: courseId, group, page: safePage, questions: slice };
      cacheExamPageQuestions(courseId, group, safePage, data);
      return data;
    }
  }

  return dedupFetch(`cexpg:${key}`, async () => {
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      try {
        const resp = await fetch(`data/courses/${courseId}/q/${prefix}_${safePage}.json`);
        if (resp.ok) {
          const data = await resp.json();
          cacheExamPageQuestions(courseId, group, safePage, data);
          return data;
        }
      } catch (_) {}
    }
    // Offline fallback: read full questions.json (stored in OFFLINE_CACHE_NAME)
    const fallback = await fetchCourseQuestions(courseId);
    if (!fallback || !Array.isArray(fallback.questions)) return null;
    for (let i = 0; i < fallback.questions.length; i += 1) {
      const q = fallback.questions[i];
      if (q && q.q_id) state.courseExamQuestionCache.set(`${courseId}:${q.q_id}`, q);
    }
    return fallback;
  });
}

export function prefetchCourseExamPage(courseId, group, pageIdx) {
  if (!courseId || !group) return;
  const safePage = Math.max(0, Number(pageIdx) || 0);
  const key = `${courseId}:${group}:${safePage}`;
  if (state.courseExamPageCache.has(key) || state.courseQuestionsCache.has(courseId) || inFlightFetches.has(`cexpg:${key}`)) return;
  fetchCourseExamPage(courseId, group, safePage).catch(() => {});
}

export function prefetchCourseChapterQuestions(courseId, unitId) {
  if (!courseId || !unitId) return;
  const key = `${courseId}:${unitId}`;
  if (state.courseChapterQuestionsCache.has(key) || state.courseQuestionsCache.has(courseId) || inFlightFetches.has(`cqch:${key}`)) return;
  fetchCourseChapterQuestions(courseId, unitId).catch(() => {});
}

export async function fetchCourseChapterQuestions(courseId, unitId) {
  const key = `${courseId}:${unitId}`;
  if (state.courseChapterQuestionsCache.has(key)) return state.courseChapterQuestionsCache.get(key);
  const full = state.courseQuestionsCache.get(courseId);
  if (full && Array.isArray(full.questions)) {
    const slice = {
      course_id: courseId,
      chapter_id: unitId,
      questions: full.questions.filter((q) => q.chapter_id === unitId)
    };
    state.courseChapterQuestionsCache.set(key, slice);
    return slice;
  }
  return dedupFetch(`cqch:${key}`, async () => {
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      try {
        const resp = await fetch(`data/courses/${courseId}/q/${unitId}.json`);
        if (resp.ok) {
          const data = await resp.json();
          state.courseChapterQuestionsCache.set(key, data);
          return data;
        }
      } catch (_) {}
    }
    const fallback = await fetchCourseQuestions(courseId);
    if (!fallback || !Array.isArray(fallback.questions)) return null;
    const slice = {
      course_id: courseId,
      chapter_id: unitId,
      questions: fallback.questions.filter((q) => q.chapter_id === unitId)
    };
    state.courseChapterQuestionsCache.set(key, slice);
    return slice;
  });
}

export async function fetchCourseQuestions(courseId) {
  if (state.courseQuestionsCache.has(courseId)) return state.courseQuestionsCache.get(courseId);
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cq:${courseId}`, async () => {
    try {
      const resp = await fetch(meta.questionsUrl);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseQuestionsCache.set(courseId, data);
      return data;
    } catch (_) {
      return null;
    }
  });
}

function normalizeCourseChapterForReader(courseMeta, unitData, mode) {
  const rawList = mode === "micro" ? (unitData.micro_lessons || []) : (unitData.comprehensive_lessons || []);
  const modePrefix = mode === "micro" ? "micro" : "comp";
  return {
    sourceType: "course",
    courseId: courseMeta.id,
    courseTitle: courseMeta.titleFa,
    lessonMode: mode,
    unit_id: unitData.unit_id,
    id: `${courseMeta.id}_${unitData.unit_id}_${modePrefix}`,
    part_id: courseMeta.id,
    part_title_fa: `${courseMeta.titleFa} · ${mode === "micro" ? "Flash" : "Deep"}`,
    number: unitData.number || 1,
    title_fa: unitData.title_fa,
    title: unitData.title_fa,
    lang: "fa",
    question_count: unitData.question_count || 0,
    micro_lessons: rawList.map((l, idx) => ({
      id: `${l.lesson_id}__${modePrefix}`,
      raw_lesson_id: l.lesson_id,
      index: l.index || idx + 1,
      title: l.title,
      markdown: l.markdown,
      read_minutes: estimateMinutes(l.word_count)
    }))
  };
}

export function setActiveMicro(microIdx, slideIdx = 0) {
  const ch = state.activeChapter;
  state.activeMicroIndex = Math.max(0, Math.min(microIdx, ch.micro_lessons.length - 1));
  const micro = ch.micro_lessons[state.activeMicroIndex];
  const cleanMd = state.activeSourceType === "mcgee"
    ? stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0)
    : (micro.markdown || "");
  state.activeSlides = splitMarkdownIntoSlides(cleanMd);
  state.activeSlideIndex = Math.max(0, Math.min(slideIdx, state.activeSlides.length - 1));

  state.profile.lastPosition = state.activeSourceType === "mcgee"
    ? { sourceType: "mcgee", bookId: state.activeBookId || "mcgee", chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex }
    : {
        sourceType: "course",
        courseId: ch.courseId,
        unitId: ch.unit_id,
        lessonMode: ch.lessonMode,
        microIndex: state.activeMicroIndex,
        microId: micro.id,
        slideIdx: state.activeSlideIndex
      };

  if (!state.profile.slideProgress) state.profile.slideProgress = {};
  state.profile.slideProgress[micro.id] = Math.max(state.profile.slideProgress[micro.id] || 0, state.activeSlideIndex + 1);
}

function applyPendingSearchSlide() {
  const pending = state.pendingSearchJump;
  if (!pending || (!pending.query && pending.mode !== "quiz")) return;
  if (Date.now() - (pending.ts || 0) > 15000) {
    state.pendingSearchJump = null;
    return;
  }
  const { index: targetIdx } = findBestSlideIndexSmart(state.activeSlides, pending);
  if (targetIdx !== state.activeSlideIndex) {
    setActiveMicro(state.activeMicroIndex, targetIdx);
  }
}

export async function openBookChapter(bookId, chId, microIndex = 0, slideIdx = 0, pushHistory = true) {
  const safeBookId = bookId || "mcgee";
  if (safeBookId === "mcgee") {
    return openChapter(chId, microIndex, slideIdx, pushHistory);
  }
  const meta = getActiveBookMeta(safeBookId);
  await fetchBookIndex(safeBookId);
  const cacheKey = `${safeBookId}:${chId}`;
  let ch = state.bookChapterCache.get(cacheKey);
  if (!ch) {
    showScreenLoader(`در حال دریافت فصل از ${meta.titleFa}...`);
    ch = await dedupFetch(`bch:${cacheKey}`, async () => {
      try {
        const resp = await fetch(meta.chapterUrl(chId));
        if (!resp.ok) return null;
        const data = await resp.json();
        data.bookId = safeBookId;
        state.bookChapterCache.set(cacheKey, data);
        return data;
      } catch (_) {
        return null;
      }
    });
    if (!ch) {
      showToast("خطا در بارگذاری فصل");
      hooks.render(false, false);
      return;
    }
  }
  state.activeSourceType = "mcgee";
  state.activeBookId = safeBookId;
  state.activeCourseId = null;
  state.activeChapter = ch;
  state.lastSlideDir = "";
  state.showFullMicro = false;
  state.mobileStepperOpen = window.innerWidth > 1024;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openChapter(chId, microIndex = 0, slideIdx = 0, pushHistory = true) {
  if (!state.index) {
    try { await fetchIndex(); } catch (_) {}
  }
  let ch = state.chapterCache.get(chId);
  if (!ch) {
    showScreenLoader("در حال دریافت فصل از McGee...");
    ch = await dedupFetch(`mch:${chId}`, async () => {
      try {
        const resp = await fetch(`data/chapters/${chId}.json`);
        if (!resp.ok) return null;
        const data = await resp.json();
        data.bookId = "mcgee";
        state.chapterCache.set(chId, data);
        return data;
      } catch (_) {
        return null;
      }
    });
    if (!ch) {
      showToast("خطا در بارگذاری فصل");
      hooks.render(false, false);
      return;
    }
  }
  state.activeSourceType = "mcgee";
  state.activeBookId = "mcgee";
  state.activeCourseId = null;
  state.activeChapter = ch;
  state.lastSlideDir = "";
  state.showFullMicro = false;
  state.mobileStepperOpen = window.innerWidth > 1024;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openCourseUnit(courseId, unitId, mode = "comprehensive", microIndex = 0, slideIdx = 0, pushHistory = true) {
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return;
  const cached = state.courseChapterCache.get(`${courseId}:${unitId}`);
  if (!cached) showScreenLoader("در حال آماده‌سازی درسنامه...");
  const unitData = cached || await fetchCourseChapter(courseId, unitId);
  if (!unitData) {
    showToast("خطا در بارگذاری درس");
    hooks.render(false, false);
    return;
  }
  state.activeSourceType = "course";
  state.activeCourseId = courseId;
  state.activeLessonMode = mode;
  state.activeChapter = normalizeCourseChapterForReader(meta, unitData, mode);
  state.lastSlideDir = "";
  state.showFullMicro = false;
  state.mobileStepperOpen = window.innerWidth > 1024;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openCourseLessonById(courseId, unitId, lessonId, mode = "comprehensive", slideIdx = 0, jumpHint = null) {
  const cached = state.courseChapterCache.get(`${courseId}:${unitId}`);
  if (!cached) showScreenLoader("در حال یافتن مبحث...");
  const unitData = cached || await fetchCourseChapter(courseId, unitId);
  if (!unitData) {
    showToast("درس پیدا نشد");
    hooks.render(false, false);
    return;
  }
  const list = mode === "micro" ? (unitData.micro_lessons || []) : (unitData.comprehensive_lessons || []);
  const cleanTarget = String(lessonId || "").replace(/__(comp|micro)$/, "");
  let idx = Math.max(0, list.findIndex((l) => l.lesson_id === cleanTarget));
  if (jumpHint) {
    state.pendingSearchJump = { ...jumpHint, ts: Date.now() };
    // If the tagged lesson doesn't mention the question's core concept at all, check sibling lessons in this chapter
    if (list.length > 1) {
      const targetMd = list[idx]?.markdown || "";
      const targetScore = scoreTextMatch(`${list[idx]?.title || ""} ${targetMd}`, jumpHint);
      if (targetScore < 20) {
        let bestL = idx;
        let bestS = targetScore;
        for (let i = 0; i < list.length; i += 1) {
          const s = scoreTextMatch(`${list[i]?.title || ""} ${list[i]?.markdown || ""}`, jumpHint);
          if (s > bestS) {
            bestS = s;
            bestL = i;
          }
        }
        if (bestS >= 40) idx = bestL;
      }
    }
  } else {
    state.pendingSearchJump = null;
  }
  await openCourseUnit(courseId, unitId, mode, idx, slideIdx, true);
}

export async function openBookMicroById(bookId, microId, slideIdx = 0) {
  const safeBookId = bookId || "mcgee";
  if (safeBookId === "mcgee") return openMicroById(microId, slideIdx);
  await fetchBookIndex(safeBookId);
  const meta = state.bookMicroLookup.get(`${safeBookId}:${microId}`);
  if (!meta) return;
  await openBookChapter(safeBookId, meta.chId, 0, 0, false);
  const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
  if (idx >= 0) {
    setActiveMicro(idx, slideIdx);
    applyPendingSearchSlide();
    saveAndSync(state.profile);
    hooks.render(true, true);
  }
}

export async function openMicroById(microId, slideIdx = 0) {
  let meta = state.microLookup.get(microId);
  if (!meta && !state.index) {
    try { await fetchIndex(); } catch (_) { return; }
    meta = state.microLookup.get(microId);
  }
  if (!meta) return;
  await openChapter(meta.chId, 0, 0, false);
  const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
  if (idx >= 0) {
    setActiveMicro(idx, slideIdx);
    applyPendingSearchSlide();
    saveAndSync(state.profile);
    hooks.render(true, true);
  }
}

export function findNextChapterId(currChId, bookId = state.activeBookId) {
  const idxObj = getActiveBookIndex(bookId);
  if (!idxObj) return null;
  const allChs = (idxObj.parts || []).flatMap((p) => p.chapters || []);
  const idx = allChs.findIndex((c) => c.id === currChId);
  return idx >= 0 && idx + 1 < allChs.length ? allChs[idx + 1].id : null;
}

export function getContinueTarget() {
  const lp = state.profile.lastPosition;
  if (lp && lp.sourceType === "course" && lp.courseId && lp.unitId) {
    return {
      isCourse: true,
      courseId: lp.courseId,
      unitId: lp.unitId,
      lessonMode: lp.lessonMode || "comprehensive",
      microIndex: lp.microIndex || 0,
      slideIdx: lp.slideIdx || 0
    };
  }
  if (lp && lp.bookId && lp.bookId !== "mcgee" && lp.microId) {
    const meta = state.bookMicroLookup.get(`${lp.bookId}:${lp.microId}`);
    return {
      isCourse: false,
      bookId: lp.bookId,
      chId: lp.chapterId || meta?.chId || "ch_001",
      microId: lp.microId,
      slideIdx: lp.slideIdx || 0
    };
  }
  if (lp && state.microLookup.has(lp.microId)) {
    return { isCourse: false, bookId: "mcgee", ...state.microLookup.get(lp.microId), microId: lp.microId, slideIdx: lp.slideIdx || 0 };
  }
  if (!state.index?.parts?.length) {
    return { isCourse: false, bookId: "mcgee", chId: "ch_001", microId: "", slideIdx: 0 };
  }
  for (const part of state.index.parts) {
    for (const ch of part.chapters) {
      for (const m of ch.micro_titles) {
        if (!state.profile.completed[m.id]) return { isCourse: false, bookId: "mcgee", ...state.microLookup.get(m.id), microId: m.id, slideIdx: 0 };
      }
    }
  }
  const firstCh = state.index.parts[0].chapters[0];
  return { isCourse: false, bookId: "mcgee", ...state.microLookup.get(firstCh.micro_titles[0].id), microId: firstCh.micro_titles[0].id, slideIdx: 0 };
}
