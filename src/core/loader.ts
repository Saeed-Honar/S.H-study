import type {
  ActiveChapter,
  BookIndex,
  ChartIndex,
  CourseCatalogItem,
  CourseIndex,
  CourseUnitData,
  ExamIndex,
  JumpHint,
  LessonMode,
  PracticeResource,
  QuestionsPack,
  SavedChunk,
  QuizExamGroup
} from "../types";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "./constants";
import {
  dedupFetch,
  fetchWithTimeout,
  hideScreenLoader,
  hydrateBootSnapshot,
  inFlightFetches,
  isHtmlResponse,
  readJsonFromCaches,
  saveBootSnapshot,
  showScreenLoader,
  SLICE_FETCH_TIMEOUT_MS
} from "./loaderSnapshot";
import { hooks, notify, state } from "./store";
import { saveAndSync } from "./storage";
import { splitMarkdownIntoSlides, stripDecorativeChapterBanner } from "./markdown";
import { estimateMinutes, findBestSlideIndexSmart, scoreTextMatch, showToast } from "./utils";

export { hideScreenLoader, hydrateBootSnapshot, saveBootSnapshot, showScreenLoader };

export async function fetchIndex(): Promise<void> {
  if (state.index) return;
  return dedupFetch("index", async () => {
    const resp = await fetch("data/index.json");
    if (!resp.ok) throw new Error("Failed to load data/index.json");
    const data = (await resp.json()) as BookIndex;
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
    notify();
  });
}

export function getActiveBookMeta(bookId = state.activeBookId): PracticeResource {
  return PRACTICE_RESOURCES.find((r) => r.id === bookId) || PRACTICE_RESOURCES[0];
}

export function getActiveBookIndex(bookId = state.activeBookId): BookIndex | null {
  if (bookId === "mcgee") return state.index;
  return state.bookIndexCache.get(bookId) || null;
}

export async function fetchBookIndex(bookId: string, force = false): Promise<BookIndex | null> {
  if (bookId === "mcgee") {
    await fetchIndex();
    return state.index;
  }
  const cached = state.bookIndexCache.get(bookId);
  if (!force && cached && Array.isArray(cached.parts)) return cached;
  const meta = getActiveBookMeta(bookId);
  if (!meta) return null;
  return dedupFetch(`bidx:${bookId}`, async () => {
    try {
      const resp = await fetch(meta.indexUrl);
      if (!resp.ok) return null;
      const data = (await resp.json()) as BookIndex;
      state.bookIndexCache.set(bookId, data);
      for (const part of data.parts || []) {
        for (const ch of part.chapters || []) {
          for (const m of ch.micro_titles || []) {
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
      notify();
      return data;
    } catch {
      return null;
    }
  });
}

export async function ensureAllBookIndexes(): Promise<void> {
  await Promise.all(PRACTICE_RESOURCES.map((b) => fetchBookIndex(b.id)));
}

export async function fetchCourseIndex(
  courseId: string,
  force = false,
  silent = false
): Promise<CourseIndex | null> {
  const cached = state.courseIndexCache.get(courseId);
  if (!force && cached && Array.isArray(cached.chapters)) return cached;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cidx:${courseId}`, async () => {
    try {
      const resp = await fetchWithTimeout(meta.indexUrl, 8000);
      if (!resp.ok || isHtmlResponse(resp)) return null;
      const data = (await resp.json()) as CourseIndex;
      state.courseIndexCache.set(courseId, data);
      if (!silent) {
        saveBootSnapshot();
        notify();
      }
      return data;
    } catch {
      const local = (await readJsonFromCaches(meta.indexUrl)) as CourseIndex | null;
      if (local && Array.isArray(local.chapters)) {
        state.courseIndexCache.set(courseId, local);
        if (!silent) {
          saveBootSnapshot();
          notify();
        }
        return local;
      }
      return null;
    }
  });
}

export async function ensureAllCourseIndexes(): Promise<void> {
  const missing = AVAILABLE_COURSES.filter((c) => {
    const cached = state.courseIndexCache.get(c.id);
    return !(cached && Array.isArray(cached.chapters));
  });
  if (!missing.length) return;
  const results = await Promise.all(missing.map((c) => fetchCourseIndex(c.id, false, true)));
  if (results.some(Boolean)) {
    saveBootSnapshot();
    notify();
  }
}

export async function fetchCourseChapter(courseId: string, unitId: string): Promise<CourseUnitData | null> {
  const key = `${courseId}:${unitId}`;
  const existing = state.courseChapterCache.get(key);
  if (existing) return existing;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cch:${key}`, async () => {
    try {
      const resp = await fetch(meta.chapterUrl(unitId));
      if (!resp.ok) return null;
      const data = (await resp.json()) as CourseUnitData;
      state.courseChapterCache.set(key, data);
      return data;
    } catch {
      return null;
    }
  });
}

export function prefetchCourseChapter(courseId: string, unitId: string): void {
  if (!courseId || !unitId) return;
  const key = `${courseId}:${unitId}`;
  if (state.courseChapterCache.has(key) || inFlightFetches.has(`cch:${key}`)) return;
  void fetchCourseChapter(courseId, unitId);
}

export async function fetchCourseChartIndex(courseId: string): Promise<ChartIndex | null> {
  const cached = state.courseChartIndexCache.get(courseId);
  if (cached) return cached;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  const url = meta.chartIndexUrl || `data/courses/${courseId}/chart_index.json`;
  return dedupFetch(`cchi:${courseId}`, async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = (await resp.json()) as ChartIndex;
      state.courseChartIndexCache.set(courseId, data);
      return data;
    } catch {
      return null;
    }
  });
}

export async function fetchCourseExamIndex(courseId: string): Promise<ExamIndex | null> {
  const cached = state.courseExamIndexCache.get(courseId);
  if (cached) return cached;
  return dedupFetch(`cexi:${courseId}`, async () => {
    try {
      const resp = await fetch(`data/courses/${courseId}/exam_index.json`);
      if (!resp.ok) return null;
      const data = (await resp.json()) as ExamIndex;
      state.courseExamIndexCache.set(courseId, data);
      return data;
    } catch {
      return null;
    }
  });
}

function cacheExamPageQuestions(
  courseId: string,
  group: QuizExamGroup,
  pageIdx: number,
  data: QuestionsPack
): void {
  const key = `${courseId}:${group}:${pageIdx}`;
  state.courseExamPageCache.set(key, data);
  const qs = Array.isArray(data?.questions) ? data.questions : [];
  for (const q of qs) {
    if (q && q.q_id) state.courseExamQuestionCache.set(`${courseId}:${q.q_id}`, q);
  }
}

function isValidQuestionsPack(data: unknown): data is QuestionsPack {
  return Boolean(data && typeof data === "object" && Array.isArray((data as QuestionsPack).questions));
}

function filterFallbackByExamGroup(questions: NonNullable<QuestionsPack["questions"]>, group: QuizExamGroup) {
  return questions.filter((q) => {
    const et = String(q?.exam_type || "").toLowerCase();
    const lbl = String(q?.exam_label || "");
    const tags = Array.isArray(q?.topic_tags) ? q.topic_tags : [];
    const isBoard =
      et.includes("board") || et.includes("بورد") || lbl.includes("بورد") || tags.some((t) => String(t).includes("بورد"));
    const isRes =
      isBoard ||
      et === "residency" ||
      et.includes("دستیاری") ||
      lbl.includes("دستیاری") ||
      tags.some((t) => String(t).includes("آزمون دستیاری") || String(t).trim() === "دستیاری");
    return group === "residency" ? isRes : !isRes;
  });
}

const courseQuestionChMapCache = new Map<string, Record<string, string>>();

async function fetchCourseQuestionChMap(courseId: string): Promise<Record<string, string> | null> {
  const cached = courseQuestionChMapCache.get(courseId);
  if (cached) return cached;
  try {
    const resp = await fetchWithTimeout(`data/courses/${courseId}/q/_ch_map.json`, 6000);
    if (!resp.ok || isHtmlResponse(resp)) return null;
    const data = (await resp.json()) as Record<string, string>;
    if (!data || typeof data !== "object") return null;
    courseQuestionChMapCache.set(courseId, data);
    return data;
  } catch {
    return null;
  }
}

async function assembleExamPageFromChapters(
  courseId: string,
  group: QuizExamGroup,
  safePage: number
): Promise<QuestionsPack | null> {
  const [examIdx, chMap] = await Promise.all([
    state.courseExamIndexCache.get(courseId) || fetchCourseExamIndex(courseId),
    fetchCourseQuestionChMap(courseId)
  ]);
  const groupRows = examIdx ? (group === "residency" ? examIdx.res?.rows : examIdx.pre?.rows) : null;
  const pageSize = examIdx?.pageSize || 40;
  if (!chMap || !Array.isArray(groupRows) || groupRows.length === 0) return null;
  const targetRows = groupRows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const neededChapters = Array.from(
    new Set(targetRows.map((r) => chMap[r[0]]).filter((c): c is string => Boolean(c)))
  );
  if (neededChapters.length === 0) return null;
  const chPacks = await Promise.all(neededChapters.map((chId) => fetchCourseChapterQuestions(courseId, chId)));
  const byId = new Map<string, QuestionsPack["questions"][number]>();
  for (const p of chPacks) {
    for (const q of p?.questions || []) {
      if (q && q.q_id) byId.set(q.q_id, q);
    }
  }
  const slice = targetRows.map((r) => byId.get(r[0])).filter((q): q is NonNullable<typeof q> => Boolean(q));
  if (!slice.length) return null;
  return { course_id: courseId, group, page: safePage, questions: slice };
}

export async function fetchCourseExamPage(
  courseId: string,
  group: QuizExamGroup,
  pageIdx: number
): Promise<QuestionsPack | null> {
  const safePage = Math.max(0, Number(pageIdx) || 0);
  const key = `${courseId}:${group}:${safePage}`;
  const cached = state.courseExamPageCache.get(key);
  if (cached && Array.isArray(cached.questions) && cached.questions.length > 0) return cached;

  const prefix = group === "residency" ? "res" : "pre";
  const full = state.courseQuestionsCache.get(courseId);
  if (full && Array.isArray(full.questions)) {
    const examIdx = state.courseExamIndexCache.get(courseId);
    const groupRows = examIdx ? (group === "residency" ? examIdx.res?.rows : examIdx.pre?.rows) : null;
    const pageSize = examIdx?.pageSize || 40;
    if (Array.isArray(groupRows)) {
      const byId = new Map(full.questions.map((q) => [q.q_id, q]));
      const slice = groupRows
        .slice(safePage * pageSize, (safePage + 1) * pageSize)
        .map((r) => byId.get(r[0]))
        .filter((q): q is NonNullable<typeof q> => Boolean(q));
      const data: QuestionsPack = { course_id: courseId, group, page: safePage, questions: slice };
      if (slice.length > 0) cacheExamPageQuestions(courseId, group, safePage, data);
      return data;
    }
    const filtered = filterFallbackByExamGroup(full.questions, group);
    const data: QuestionsPack = { course_id: courseId, group, page: safePage, questions: filtered };
    if (filtered.length > 0) cacheExamPageQuestions(courseId, group, safePage, data);
    return data;
  }

  return dedupFetch(`cexpg:${key}`, async () => {
    const sliceUrl = `data/courses/${courseId}/q/${prefix}_${safePage}.json`;
    // 1) Check local Cache Storage for the slice first (instant 0ms, works even when navigator.onLine is flaky)
    const cachedSlice = await readJsonFromCaches(sliceUrl);
    if (isValidQuestionsPack(cachedSlice) && cachedSlice.questions.length > 0) {
      cacheExamPageQuestions(courseId, group, safePage, cachedSlice);
      return cachedSlice;
    }

    // 2) Check local Cache Storage for bundled full questions.json (offline pack stores questions.json, NOT q/*.json)
    let fallback = await readCachedCourseQuestions(courseId);
    let sliceNotFound = false;

    // 3) Only hit network for the lightweight slice if neither local cache had it
    if (!fallback && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      try {
        const resp = await fetchWithTimeout(sliceUrl, SLICE_FETCH_TIMEOUT_MS);
        if (resp.status === 404) {
          sliceNotFound = true;
        } else if (resp.ok && !isHtmlResponse(resp)) {
          const data = (await resp.json()) as unknown;
          if (isValidQuestionsPack(data) && data.questions.length > 0) {
            cacheExamPageQuestions(courseId, group, safePage, data);
            return data;
          }
        }
      } catch {
        // only fall back to local cache below; never download 11MB over a flaky mobile link
      }
    }

    if (!fallback && sliceNotFound) {
      // Lean APK builds omit duplicated res_*/pre_* slices and provide q/_ch_map.json to assemble from ch_*.json
      const assembled = await assembleExamPageFromChapters(courseId, group, safePage);
      if (assembled && assembled.questions.length > 0) {
        cacheExamPageQuestions(courseId, group, safePage, assembled);
        return assembled;
      }
      fallback = await fetchCourseQuestions(courseId);
    }
    if (!fallback || !Array.isArray(fallback.questions)) return null;
    const examIdx = state.courseExamIndexCache.get(courseId);
    const groupRows = examIdx ? (group === "residency" ? examIdx.res?.rows : examIdx.pre?.rows) : null;
    const pageSize = examIdx?.pageSize || 40;
    let slice: QuestionsPack["questions"];
    if (Array.isArray(groupRows) && groupRows.length > 0) {
      const byId = new Map(fallback.questions.map((q) => [q.q_id, q]));
      slice = groupRows
        .slice(safePage * pageSize, (safePage + 1) * pageSize)
        .map((r) => byId.get(r[0]))
        .filter((q): q is NonNullable<typeof q> => Boolean(q));
    } else {
      slice = filterFallbackByExamGroup(fallback.questions, group);
    }
    const pack: QuestionsPack = { course_id: courseId, group, page: safePage, questions: slice };
    if (slice.length > 0) cacheExamPageQuestions(courseId, group, safePage, pack);
    return pack;
  });
}

export function prefetchCourseExamPage(courseId: string, group: QuizExamGroup, pageIdx: number): void {
  if (!courseId || !group) return;
  const safePage = Math.max(0, Number(pageIdx) || 0);
  const key = `${courseId}:${group}:${safePage}`;
  if (
    state.courseExamPageCache.has(key) ||
    state.courseQuestionsCache.has(courseId) ||
    inFlightFetches.has(`cexpg:${key}`)
  ) {
    return;
  }
  void fetchCourseExamPage(courseId, group, safePage);
}

export function prefetchCourseChapterQuestions(courseId: string, unitId: string): void {
  if (!courseId || !unitId) return;
  const key = `${courseId}:${unitId}`;
  if (
    state.courseChapterQuestionsCache.has(key) ||
    state.courseQuestionsCache.has(courseId) ||
    inFlightFetches.has(`cqch:${key}`)
  ) {
    return;
  }
  void fetchCourseChapterQuestions(courseId, unitId);
}

export async function fetchCourseChapterQuestions(
  courseId: string,
  unitId: string
): Promise<QuestionsPack | null> {
  const key = `${courseId}:${unitId}`;
  const cached = state.courseChapterQuestionsCache.get(key);
  if (cached && Array.isArray(cached.questions) && cached.questions.length > 0) return cached;
  const full = state.courseQuestionsCache.get(courseId);
  if (full && Array.isArray(full.questions)) {
    const slice: QuestionsPack = {
      course_id: courseId,
      chapter_id: unitId,
      questions: full.questions.filter((q) => q.chapter_id === unitId)
    };
    if (slice.questions.length > 0) state.courseChapterQuestionsCache.set(key, slice);
    return slice;
  }
  return dedupFetch(`cqch:${key}`, async () => {
    const sliceUrl = `data/courses/${courseId}/q/${unitId}.json`;
    // 1) Check local Cache Storage for the slice first (instant 0ms)
    const cachedSlice = await readJsonFromCaches(sliceUrl);
    if (isValidQuestionsPack(cachedSlice) && cachedSlice.questions.length > 0) {
      state.courseChapterQuestionsCache.set(key, cachedSlice);
      return cachedSlice;
    }

    // 2) Check local Cache Storage for bundled full questions.json (offline pack) & index chapters once
    let fallback = await readCachedCourseQuestions(courseId);
    let sliceNotFound = false;

    // 3) Only hit network for the lightweight slice if neither local cache had it
    if (!fallback && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      try {
        const resp = await fetchWithTimeout(sliceUrl, SLICE_FETCH_TIMEOUT_MS);
        if (resp.status === 404) {
          sliceNotFound = true;
        } else if (resp.ok && !isHtmlResponse(resp)) {
          const data = (await resp.json()) as unknown;
          if (isValidQuestionsPack(data) && data.questions.length > 0) {
            state.courseChapterQuestionsCache.set(key, data);
            return data;
          }
        }
      } catch {
        // avoid downloading 11MB questions.json over a flaky network
      }
    }

    if (!fallback && sliceNotFound) {
      fallback = await fetchCourseQuestions(courseId);
    }
    if (!fallback || !Array.isArray(fallback.questions)) return null;
    const slice: QuestionsPack = {
      course_id: courseId,
      chapter_id: unitId,
      questions: fallback.questions.filter((q) => q.chapter_id === unitId)
    };
    if (slice.questions.length > 0) state.courseChapterQuestionsCache.set(key, slice);
    return slice;
  });
}

async function readCachedCourseQuestions(courseId: string): Promise<QuestionsPack | null> {
  const existing = state.courseQuestionsCache.get(courseId);
  if (existing && Array.isArray(existing.questions) && existing.questions.length > 0) return existing;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  const data = await readJsonFromCaches(meta.questionsUrl);
  if (!isValidQuestionsPack(data) || !data.questions.length) return null;
  state.courseQuestionsCache.set(courseId, data);
  return data;
}

export async function fetchCourseQuestions(courseId: string): Promise<QuestionsPack | null> {
  const cached = state.courseQuestionsCache.get(courseId);
  if (cached && Array.isArray(cached.questions) && cached.questions.length > 0) return cached;
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return null;
  return dedupFetch(`cq:${courseId}`, async () => {
    try {
      const resp = await fetch(meta.questionsUrl);
      if (!resp.ok || isHtmlResponse(resp)) return null;
      const data = (await resp.json()) as unknown;
      if (!isValidQuestionsPack(data) || !data.questions.length) return null;
      state.courseQuestionsCache.set(courseId, data);
      return data;
    } catch {
      return null;
    }
  });
}

export function getCourseLessonKey(
  courseId: string,
  unitId: string,
  lessonId: string,
  mode: LessonMode
): string {
  const modePrefix = mode === "micro" ? "micro" : "comp";
  if (lessonId.startsWith("lsn_")) {
    return `${courseId}_${unitId}_${lessonId}__${modePrefix}`;
  }
  return `${lessonId}__${modePrefix}`;
}

function normalizeCourseChapterForReader(
  courseMeta: CourseCatalogItem,
  unitData: CourseUnitData,
  mode: LessonMode
): ActiveChapter {
  const rawList = mode === "micro" ? unitData.micro_lessons || [] : unitData.comprehensive_lessons || [];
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
      id: getCourseLessonKey(courseMeta.id, unitData.unit_id, l.lesson_id, mode),
      raw_lesson_id: l.lesson_id,
      index: l.index || idx + 1,
      title: l.title,
      markdown: l.markdown,
      read_minutes: estimateMinutes(l.word_count)
    }))
  };
}

export function setActiveMicro(microIdx: number, slideIdx = 0): void {
  const ch = state.activeChapter;
  if (!ch || !ch.micro_lessons.length) return;
  state.activeMicroIndex = Math.max(0, Math.min(microIdx, ch.micro_lessons.length - 1));
  const micro = ch.micro_lessons[state.activeMicroIndex];
  const cleanMd =
    state.activeSourceType === "mcgee"
      ? stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0)
      : micro.markdown || "";
  state.activeSlides = splitMarkdownIntoSlides(cleanMd);
  state.activeSlideIndex = Math.max(0, Math.min(slideIdx, state.activeSlides.length - 1));

  if (state.profile) {
    state.profile.lastPosition =
      state.activeSourceType === "mcgee"
        ? {
            sourceType: "mcgee",
            bookId: state.activeBookId || "mcgee",
            chapterId: ch.id,
            microId: micro.id,
            slideIdx: state.activeSlideIndex
          }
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
    state.profile.slideProgress[micro.id] = Math.max(
      state.profile.slideProgress[micro.id] || 0,
      state.activeSlideIndex + 1
    );
  }
}

function applyPendingSearchSlide(): void {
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

export async function openBookChapter(
  bookId: string,
  chId: string,
  microIndex = 0,
  slideIdx = 0,
  pushHistory = true
): Promise<void> {
  const safeBookId = bookId || "mcgee";
  if (safeBookId === "mcgee") {
    await openChapter(chId, microIndex, slideIdx, pushHistory);
    return;
  }
  const meta = getActiveBookMeta(safeBookId);
  await fetchBookIndex(safeBookId);
  const cacheKey = `${safeBookId}:${chId}`;
  let ch = state.bookChapterCache.get(cacheKey);
  if (!ch) {
    showScreenLoader(`در حال دریافت فصل از ${meta.titleFa}...`);
    ch =
      (await dedupFetch(`bch:${cacheKey}`, async () => {
        try {
          const resp = await fetch(meta.chapterUrl(chId));
          if (!resp.ok) return null;
          const data = (await resp.json()) as ActiveChapter;
          data.bookId = safeBookId;
          state.bookChapterCache.set(cacheKey, data);
          return data;
        } catch {
          return null;
        }
      })) || undefined;
    hideScreenLoader();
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
  state.mobileStepperOpen = typeof window !== "undefined" ? window.innerWidth > 1024 : true;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  void saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openChapter(
  chId: string,
  microIndex = 0,
  slideIdx = 0,
  pushHistory = true
): Promise<void> {
  if (!state.index) {
    try {
      await fetchIndex();
    } catch {
      // handled below
    }
  }
  let ch = state.chapterCache.get(chId);
  if (!ch) {
    showScreenLoader("در حال دریافت فصل از McGee...");
    ch =
      (await dedupFetch(`mch:${chId}`, async () => {
        try {
          const resp = await fetch(`data/chapters/${chId}.json`);
          if (!resp.ok) return null;
          const data = (await resp.json()) as ActiveChapter;
          data.bookId = "mcgee";
          state.chapterCache.set(chId, data);
          return data;
        } catch {
          return null;
        }
      })) || undefined;
    hideScreenLoader();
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
  state.mobileStepperOpen = typeof window !== "undefined" ? window.innerWidth > 1024 : true;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  void saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openCourseUnit(
  courseId: string,
  unitId: string,
  mode: LessonMode = "comprehensive",
  microIndex = 0,
  slideIdx = 0,
  pushHistory = true
): Promise<void> {
  const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
  if (!meta) return;
  const cached = state.courseChapterCache.get(`${courseId}:${unitId}`);
  if (!cached) showScreenLoader("در حال آماده‌سازی درسنامه...");
  const unitData = cached || (await fetchCourseChapter(courseId, unitId));
  hideScreenLoader();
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
  state.mobileStepperOpen = typeof window !== "undefined" ? window.innerWidth > 1024 : true;
  state.view = "reader";
  setActiveMicro(microIndex, slideIdx);
  if (pushHistory) applyPendingSearchSlide();
  void saveAndSync(state.profile);
  hooks.render(true, pushHistory);
}

export async function openCourseLessonById(
  courseId: string,
  unitId: string,
  lessonId: string,
  mode: LessonMode = "comprehensive",
  slideIdx = 0,
  jumpHint: JumpHint | null = null
): Promise<void> {
  const cached = state.courseChapterCache.get(`${courseId}:${unitId}`);
  if (!cached) showScreenLoader("در حال یافتن مبحث...");
  const unitData = cached || (await fetchCourseChapter(courseId, unitId));
  hideScreenLoader();
  if (!unitData) {
    showToast("درس پیدا نشد");
    hooks.render(false, false);
    return;
  }
  const list = mode === "micro" ? unitData.micro_lessons || [] : unitData.comprehensive_lessons || [];
  const cleanTarget = String(lessonId || "").replace(/__(comp|micro)$/, "");
  let idx = Math.max(0, list.findIndex((l) => l.lesson_id === cleanTarget));
  if (jumpHint) {
    state.pendingSearchJump = { ...jumpHint, ts: Date.now() };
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

export async function openBookMicroById(bookId: string, microId: string, slideIdx = 0): Promise<void> {
  const safeBookId = bookId || "mcgee";
  if (safeBookId === "mcgee") {
    await openMicroById(microId, slideIdx);
    return;
  }
  await fetchBookIndex(safeBookId);
  const meta = state.bookMicroLookup.get(`${safeBookId}:${microId}`);
  if (!meta) return;
  await openBookChapter(safeBookId, meta.chId, 0, 0, false);
  const idx = state.activeChapter?.micro_lessons.findIndex((m) => m.id === microId) ?? -1;
  if (idx >= 0) {
    setActiveMicro(idx, slideIdx);
    applyPendingSearchSlide();
    void saveAndSync(state.profile);
    hooks.render(true, true);
  }
}

export async function openMicroById(microId: string, slideIdx = 0): Promise<void> {
  let meta = state.microLookup.get(microId);
  if (!meta && !state.index) {
    try {
      await fetchIndex();
    } catch {
      return;
    }
    meta = state.microLookup.get(microId);
  }
  if (!meta) return;
  await openChapter(meta.chId, 0, 0, false);
  const idx = state.activeChapter?.micro_lessons.findIndex((m) => m.id === microId) ?? -1;
  if (idx >= 0) {
    setActiveMicro(idx, slideIdx);
    applyPendingSearchSlide();
    void saveAndSync(state.profile);
    hooks.render(true, true);
  }
}

export function findNextChapterId(currChId: string, bookId = state.activeBookId): string | null {
  const idxObj = getActiveBookIndex(bookId);
  if (!idxObj) return null;
  const allChs = (idxObj.parts || []).flatMap((p) => p.chapters || []);
  const idx = allChs.findIndex((c) => c.id === currChId);
  return idx >= 0 && idx + 1 < allChs.length ? allChs[idx + 1].id : null;
}

export function findNextCourseChapterId(courseId: string, currUnitId: string): { unitId: string; titleFa: string; number: number } | null {
  const courseIdx = state.courseIndexCache.get(courseId);
  const chapters = courseIdx?.chapters || [];
  const idx = chapters.findIndex((c) => c.unit_id === currUnitId);
  if (idx >= 0 && idx + 1 < chapters.length) {
    const nxt = chapters[idx + 1];
    return { unitId: nxt.unit_id, titleFa: nxt.title_fa || nxt.title || "", number: Number(nxt.number) || idx + 2 };
  }
  return null;
}

export interface ContinueTarget {
  isCourse: boolean;
  courseId?: string;
  unitId?: string;
  lessonMode?: LessonMode;
  microIndex?: number;
  bookId?: string;
  chId?: string;
  microId?: string;
  slideIdx: number;
}

export function getContinueTarget(): ContinueTarget {
  const lp = state.profile?.lastPosition;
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
  if (lp && lp.microId && state.microLookup.has(lp.microId)) {
    const meta = state.microLookup.get(lp.microId);
    return { isCourse: false, bookId: "mcgee", ...meta, microId: lp.microId, slideIdx: lp.slideIdx || 0 };
  }
  if (!state.index?.parts?.length) {
    return { isCourse: false, bookId: "mcgee", chId: "ch_001", microId: "", slideIdx: 0 };
  }
  for (const part of state.index.parts) {
    for (const ch of part.chapters) {
      for (const m of ch.micro_titles) {
        if (!state.profile?.completed?.[m.id]) {
          return { isCourse: false, bookId: "mcgee", ...state.microLookup.get(m.id), microId: m.id, slideIdx: 0 };
        }
      }
    }
  }
  const firstCh = state.index.parts[0].chapters[0];
  const firstMicroId = firstCh.micro_titles[0].id;
  return { isCourse: false, bookId: "mcgee", ...state.microLookup.get(firstMicroId), microId: firstMicroId, slideIdx: 0 };
}

/** Opens the reader exactly on a saved highlight (slide/full mode, chunk scroll + pulse). */
export async function openSavedChunk(ids: string[], c: SavedChunk): Promise<void> {
  state.pendingSearchJump = null;
  if (c.qId && c.courseId && c.unitId) {
    // Highlight saved from a quiz explanation: jump to the matching lesson section by its text
    state.pendingChunkJump = null;
    await openCourseLessonById(c.courseId, c.unitId, c.lessonId || "", "comprehensive", 0, {
      query: String(c.text || "").slice(0, 90),
      mode: "search"
    });
    return;
  }
  state.pendingChunkJump = { ids, text: c.text, ts: Date.now(), fullMode: Boolean(c.fullMode) };
  if (c.sourceType === "course" && c.courseId && c.unitId) {
    await openCourseUnit(c.courseId, c.unitId, c.lessonMode || "comprehensive", c.microIndex || 0, c.slideIdx || 0, true);
  } else if (c.bookId && c.bookId !== "mcgee" && c.microId) {
    await openBookMicroById(c.bookId, c.microId, c.slideIdx || 0);
  } else if (c.microId) {
    await openMicroById(c.microId, c.slideIdx || 0);
  } else {
    state.pendingChunkJump = null;
  }
}