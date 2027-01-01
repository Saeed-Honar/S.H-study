import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Question, QuizExamGroup } from "../types";
import { AVAILABLE_COURSES, OPT_KEYS_FA, PUZZLES_COMPLETE, SECTION_ART } from "../core/constants";
import {
  ensureAllCourseIndexes,
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseExamIndex,
  fetchCourseExamPage,
  openCourseLessonById,
  prefetchCourseChapterQuestions,
  prefetchCourseExamPage
} from "../core/loader";
import { formatInline, renderRichExplanation } from "../core/markdown";
import { playBookmarkLiquid } from "../core/motion";
import {
  buildExamPeriodOptions,
  getChartChapters,
  getChartTupleRows,
  getExamGroupCount,
  getNextQuizChapterMeta,
  getNextUnansweredIndex,
  getQuestionExamPeriod,
  getQuizScopeKey,
  getReferenceMismatchNote,
  hasReferenceMismatch,
  isResidencyQuestion,
  orderChapterQuestionsGuided,
  toFaDigits
} from "../core/quizLogic";
import { hooks, modalState, notify, state } from "../core/store";
import { saveAndSync } from "../core/storage";
import {
  buildQuestionJumpHint,
  cleanTitle,
  recordDailyActivity,
  showToast,
  shuffleArray,
  touchStreak
} from "../core/utils";
import { Icon } from "../components/Icon";
import { MarkdownHtml } from "../components/MarkdownHtml";
import {
  QuizChapterPicker,
  QuizExamGroupPicker,
  QuizModePicker,
  QuizSubjectPicker
} from "./quiz/QuizLobby";
import {
  QuizChapterSummary,
  QuizPaletteDrawer,
  QuizPeriodDrawer
} from "./quiz/QuizDrawers";

const PALETTE_PAGE_SIZE = 20;

function extractExtraImages(q: Question): string[] {
  const out: string[] = [];
  if (typeof q.stem_image === "string" && q.stem_image.trim()) out.push(q.stem_image.trim());
  if (typeof q.image === "string" && q.image.trim()) out.push(q.image.trim());
  if (typeof q.image_url === "string" && q.image_url.trim()) out.push(q.image_url.trim());
  if (Array.isArray(q.images)) {
    for (const it of q.images) {
      if (typeof it === "string" && it.trim()) out.push(it.trim());
      else if (it && typeof it === "object" && typeof it.url === "string" && it.url.trim()) {
        out.push(it.url.trim());
      }
    }
  }
  return Array.from(new Set(out));
}

export default function QuizView() {
  const [, forceTick] = useState(0);
  const [listState, setListState] = useState<{ key: string; items: Question[]; error: boolean }>({
    key: "",
    items: [],
    error: false
  });
  const [retryTick, setRetryTick] = useState(0);
  const [gotoInput, setGotoInput] = useState("");
  const [sessionPick, setSessionPick] = useState<{ qId: string; optIdx: number } | null>(() => {
    // Coming back from a Deep/Flash review of an answered question: restore the answered state
    const r = state.quizReturn;
    return r && Date.now() - r.ts < 6 * 3600_000 ? { qId: r.qId, optIdx: r.optIdx } : null;
  });
  const [chapterFilter, setChapterFilter] = useState<"all" | "unanswered" | "wrong">("all");
  const [failedImgs, setFailedImgs] = useState<Set<string>>(new Set());
  const [showChapterSummary, setShowChapterSummary] = useState(false);
  const periodCacheRef = useRef<Map<string, Question[]>>(new Map());
  const chapterJumpDoneRef = useRef<string>("");
  const answersCount = Object.keys(state.profile?.quizAnswers || {}).length;

  useEffect(() => {
    if (state.courseIndexCache.size >= AVAILABLE_COURSES.length) return;
    void ensureAllCourseIndexes().then(() => forceTick((n) => n + 1));
  }, []);

  const courseId = state.selectedQuizCourseId;
  const courseMeta = courseId ? AVAILABLE_COURSES.find((c) => c.id === courseId) || null : null;
  const mode = state.quizMode;
  const chapterId = state.quizChapterId;
  const examGroup = state.quizExamGroup;
  const examPeriod = state.quizExamPeriod || "all";
  const pageBucket = Math.floor(state.quizIndex / 40);
  const queryKey =
    courseId && mode
      ? `${courseId}|${mode}|${chapterId || ""}|${state.quizLessonId || ""}|${examGroup || ""}|${examPeriod}|${pageBucket}|${chapterFilter}|${retryTick}`
      : "";
  const isWaitingForList = Boolean(
    courseId &&
      mode &&
      ((mode === "chapter" && chapterId) || (mode === "exam_desc" && examGroup) || mode === "mixed") &&
      listState.key !== queryKey
  );
  const loading = isWaitingForList;
  const loadError = listState.key === queryKey && listState.error;
  const activeList = listState.key === queryKey ? listState.items : [];

  // Prefetch next chapter questions when nearing end of current chapter
  useEffect(() => {
    if (mode !== "chapter" || !courseId || !chapterId || !activeList.length) return;
    if (state.quizIndex >= activeList.length - 2) {
      const nextCh = getNextQuizChapterMeta(courseId, chapterId);
      if (nextCh?.unit_id) prefetchCourseChapterQuestions(courseId, nextCh.unit_id);
    }
  }, [mode, courseId, chapterId, activeList.length, state.quizIndex]);

  // Desktop keyboard shortcuts: 1-4 pick option, ArrowLeft/Enter next (RTL), ArrowRight prev, B bookmark
  useEffect(() => {
    if (!courseId || !mode || !activeList.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        modalState.searchOpen ||
        modalState.noteTarget ||
        modalState.qchartTarget ||
        modalState.offlineOpen ||
        modalState.lightboxSrc
      ) {
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;

      const curIdx = Math.max(0, Math.min(activeList.length - 1, state.quizIndex));
      const curQ = activeList[curIdx];
      if (!curQ) return;

      if (["1", "2", "3", "4"].includes(e.key)) {
        const optIdx = Number(e.key) - 1;
        if (curQ.options?.[optIdx] !== undefined) {
          const btn = document.querySelectorAll<HTMLButtonElement>(".quiz-options .quiz-opt-btn")[optIdx];
          if (btn && !btn.disabled) {
            e.preventDefault();
            btn.click();
          }
        }
      } else if (e.key === "ArrowLeft" || (e.key === "Enter" && document.querySelector(".quiz-explanation-box"))) {
        if (curIdx < activeList.length - 1) {
          e.preventDefault();
          const nextBtn = document.querySelector<HTMLButtonElement>(".quiz-nav-strip .btn-next-green");
          nextBtn?.click();
        }
      } else if (e.key === "ArrowRight") {
        if (curIdx > 0) {
          e.preventDefault();
          const prevBtn = document.querySelector<HTMLButtonElement>(".quiz-nav-strip .btn-prev-red");
          prevBtn?.click();
        }
      } else if (e.key.toLowerCase() === "b") {
        const bmBtn = document.querySelector<HTMLButtonElement>(".quiz-head-tools .icon-btn");
        if (bmBtn) {
          e.preventDefault();
          bmBtn.click();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [courseId, mode, activeList]);

  useEffect(() => {
    if (!courseId || !mode) {
      setListState({ key: "", items: [], error: false });
      return;
    }
    const reqKey = queryKey;
    let alive = true;
    const run = async () => {
      try {
        if (mode === "chapter") {
          if (!chapterId) {
            await fetchCourseChartIndex(courseId);
            if (alive) setListState({ key: reqKey, items: [], error: false });
            return;
          }
          const pack = await fetchCourseChapterQuestions(courseId, chapterId);
          if (!pack || !Array.isArray(pack.questions)) {
            if (alive) setListState({ key: reqKey, items: [], error: true });
            return;
          }
          const courseIdx = state.courseIndexCache.get(courseId);
          // Only wait for chart_index.json if questions lack explicit pedagogical_order
          const allOrdered = pack.questions.every((q) => {
            const n = Number(q?.pedagogical_order);
            return Number.isFinite(n) && n > 0;
          });
          const chartIdx = allOrdered
            ? state.courseChartIndexCache.get(courseId)
            : state.courseChartIndexCache.get(courseId) || (await fetchCourseChartIndex(courseId));
          const chMeta = courseIdx?.chapters?.find((c) => c.unit_id === chapterId);
          const chartLessons = chartIdx?.lessons?.[chapterId];
          const lessonOrder = Array.isArray(chartLessons) && chartLessons.length
            ? chartLessons.map((row) => row[0])
            : (chMeta?.comprehensive_lessons || chMeta?.micro_lessons || []).map((l) => l.lesson_id);
          let qs = orderChapterQuestionsGuided(pack.questions, lessonOrder, 3);
          if (state.quizLessonId) qs = qs.filter((q) => q.lesson_id === state.quizLessonId);
          if (chapterFilter === "unanswered") {
            qs = qs.filter((q) => typeof state.profile?.quizAnswers?.[q.q_id]?.selectedIndex !== "number");
          } else if (chapterFilter === "wrong") {
            qs = qs.filter((q) => {
              const ans = state.profile?.quizAnswers?.[q.q_id];
              return typeof ans?.selectedIndex === "number" && ans.selectedIndex !== q.correct_index;
            });
          }
          const chJumpKey = `${courseId}:${chapterId}:${state.quizLessonId || ""}`;
          if (alive && chapterJumpDoneRef.current === `pending:${chJumpKey}`) {
            chapterJumpDoneRef.current = chJumpKey;
            const scope = getQuizScopeKey();
            state.quizIndex = getNextUnansweredIndex(qs, scope);
            state.quizPalettePage = Math.floor(state.quizIndex / PALETTE_PAGE_SIZE);
          }
          if (alive) setListState({ key: reqKey, items: qs, error: false });
          return;
        }

        if (mode === "exam_desc") {
          if (!examGroup) {
            await fetchCourseExamIndex(courseId);
            if (alive) setListState({ key: reqKey, items: [], error: false });
            return;
          }
          // Fetch exam_index.json and first exam page in parallel instead of a serial waterfall
          const [ei, firstPack] = await Promise.all([
            fetchCourseExamIndex(courseId),
            state.quizIndex < 40 ? fetchCourseExamPage(courseId, examGroup, 0) : Promise.resolve(null)
          ]);
          const gIdx = examGroup === "residency" ? ei?.res : ei?.pre;
          const rows = Array.isArray(gIdx?.rows) ? gIdx!.rows : [];
          const pageSize = ei?.pageSize || 40;
          const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
          const targetPage = Math.max(0, Math.min(totalPages - 1, Math.floor(state.quizIndex / pageSize)));
          const pack =
            targetPage === 0 && firstPack
              ? firstPack
              : await fetchCourseExamPage(courseId, examGroup, targetPage);
          if (targetPage + 1 < totalPages) prefetchCourseExamPage(courseId, examGroup, targetPage + 1);

          if (!pack && !ei) {
            if (alive) setListState({ key: reqKey, items: [], error: true });
            return;
          }

          let list: Question[] = pack?.questions || [];
          if (examPeriod !== "all") {
            const pKey = `${courseId}:${examGroup}:${examPeriod}`;
            const cachedFiltered = periodCacheRef.current.get(pKey);
            if (cachedFiltered) {
              list = cachedFiltered;
            } else {
              // Fetch exam pages in gentle batches of 4 to avoid saturating mobile connections
              const allPages: Array<Awaited<ReturnType<typeof fetchCourseExamPage>>> = [];
              let hadMissingPage = false;
              for (let pi = 0; pi < totalPages; pi += 4) {
                if (!alive) return;
                const batch = Array.from({ length: Math.min(4, totalPages - pi) }, (_, k) =>
                  fetchCourseExamPage(courseId, examGroup, pi + k)
                );
                const resolved = await Promise.all(batch);
                if (resolved.some((p) => !p)) hadMissingPage = true;
                allPages.push(...resolved);
              }
              if (!alive) return;
              const byId = new Map<string, Question>();
              for (const q of allPages.flatMap((p) => p?.questions || [])) byId.set(q.q_id, q);
              list = [...byId.values()].filter((q) => getQuestionExamPeriod(q, examGroup).key === examPeriod);
              if (!hadMissingPage) periodCacheRef.current.set(pKey, list);
            }
          } else if (rows.length > 0 && list.length < rows.length) {
            const byId = new Map<string, Question>();
            for (const q of list) byId.set(q.q_id, q);
            for (const [k, q] of state.courseExamQuestionCache.entries()) {
              if (k.startsWith(`${courseId}:`)) byId.set(q.q_id, q);
            }
            list = rows.map(
              (r) => byId.get(r[0]) || ({ q_id: r[0], stem: "", options: [], correct_index: 0, __placeholder: true } as Question)
            );
          }
          if (alive) setListState({ key: reqKey, items: list, error: !pack && rows.length === 0 });
          return;
        }

        if (mode === "mixed") {
          const ei = await fetchCourseExamIndex(courseId);
          const pageSize = ei?.pageSize || 40;
          const resRows = Array.isArray(ei?.res?.rows) ? ei!.res!.rows! : [];
          const preRows = Array.isArray(ei?.pre?.rows) ? ei!.pre!.rows! : [];
          const mixedEntries: Array<{ id: string; group: QuizExamGroup; page: number }> = [];
          for (let i = 0; i < resRows.length; i += 1) {
            mixedEntries.push({ id: resRows[i][0], group: "residency", page: Math.floor(i / pageSize) });
          }
          for (let i = 0; i < preRows.length; i += 1) {
            mixedEntries.push({ id: preRows[i][0], group: "pre_internship", page: Math.floor(i / pageSize) });
          }

          if (!mixedEntries.length) {
            const [pRes, pPre] = await Promise.all([
              fetchCourseExamPage(courseId, "residency", 0),
              fetchCourseExamPage(courseId, "pre_internship", 0)
            ]);
            const byId = new Map<string, Question>();
            for (const q of [...(pRes?.questions || []), ...(pPre?.questions || [])]) byId.set(q.q_id, q);
            if (!state.quizMixedIds.length && byId.size > 0) state.quizMixedIds = shuffleArray([...byId.keys()]);
            const fallbackList = state.quizMixedIds.map((id) => byId.get(id)).filter((q): q is Question => Boolean(q));
            const finalItems = fallbackList.length ? fallbackList : [...byId.values()];
            if (alive) setListState({ key: reqKey, items: finalItems, error: !finalItems.length && !pRes && !pPre });
            return;
          }

          const entryById = new Map(mixedEntries.map((e) => [e.id, e]));
          if (!state.quizMixedIds.length || state.quizMixedIds.some((id) => !entryById.has(id))) {
            state.quizMixedIds = shuffleArray(mixedEntries.map((e) => e.id));
          }

          const safeI = Math.max(0, Math.min(state.quizMixedIds.length - 1, state.quizIndex));
          const curEntry = entryById.get(state.quizMixedIds[safeI]);
          if (curEntry) await fetchCourseExamPage(courseId, curEntry.group, curEntry.page);
          const nextEntry = safeI + 1 < state.quizMixedIds.length ? entryById.get(state.quizMixedIds[safeI + 1]) : null;
          if (nextEntry) prefetchCourseExamPage(courseId, nextEntry.group, nextEntry.page);

          const list = state.quizMixedIds.map(
            (id) =>
              state.courseExamQuestionCache.get(`${courseId}:${id}`) ||
              ({ q_id: id, stem: "", options: [], correct_index: 0, __placeholder: true } as Question)
          );
          if (alive) setListState({ key: reqKey, items: list, error: false });
        }
      } catch {
        if (alive) setListState({ key: reqKey, items: [], error: true });
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [queryKey, courseId, mode, chapterId, examGroup, examPeriod, pageBucket, chapterFilter]);

  const periodOptions = useMemo(() => {
    if (mode !== "exam_desc" || !examGroup || !courseId) return [];
    const answers = state.profile?.quizAnswers || {};
    const ei = state.courseExamIndexCache.get(courseId);
    const gIdx = examGroup === "residency" ? ei?.res : ei?.pre;
    if (Array.isArray(gIdx?.periods) && gIdx!.periods.length > 0) {
      const countsByPeriodIdx = new Map<number, number>();
      const rowsArr = Array.isArray(gIdx?.rows) ? gIdx!.rows : [];
      for (let i = 0; i < rowsArr.length; i += 1) {
        const pIdx = Number(rowsArr[i][1]);
        if (Number.isFinite(pIdx)) countsByPeriodIdx.set(pIdx, (countsByPeriodIdx.get(pIdx) || 0) + 1);
      }
      const answeredByPeriod = new Map<string, number>();
      let totalAnswered = 0;
      for (const [k, q] of state.courseExamQuestionCache.entries()) {
        if (!k.startsWith(`${courseId}:`)) continue;
        if (typeof answers[q.q_id]?.selectedIndex !== "number") continue;
        const inRes = isResidencyQuestion(q);
        if ((examGroup === "residency" && !inRes) || (examGroup === "pre_internship" && inRes)) continue;
        const pk = getQuestionExamPeriod(q, examGroup).key;
        answeredByPeriod.set(pk, (answeredByPeriod.get(pk) || 0) + 1);
        totalAnswered += 1;
      }
      return [
        { key: "all", label: "همه دوره‌ها", count: getExamGroupCount(ei, examGroup), answered: totalAnswered, sortVal: Infinity },
        ...gIdx!.periods.map((p, idx) => {
          const isTuple = Array.isArray(p);
          const key = isTuple ? String(p[0] || "") : String(p.key || "");
          const label = isTuple ? String(p[1] || key) : String(p.label || key);
          const sortVal = isTuple ? Number(p[2] || 0) : Number(p.sortVal || 0);
          const count = isTuple ? (countsByPeriodIdx.get(idx) || 0) : Number(p.count ?? countsByPeriodIdx.get(idx) ?? 0);
          return { key, label, count, answered: answeredByPeriod.get(key) || 0, sortVal };
        })
      ];
    }
    const loadedQs: Partial<Question>[] = [];
    for (const [k, q] of state.courseExamQuestionCache.entries()) {
      if (!k.startsWith(`${courseId}:`)) continue;
      const inRes = isResidencyQuestion(q);
      if ((examGroup === "residency" && inRes) || (examGroup === "pre_internship" && !inRes)) {
        loadedQs.push(q);
      }
    }
    return buildExamPeriodOptions(loadedQs, examGroup, answers);
  }, [mode, examGroup, courseId, activeList.length, answersCount]);

  const chartIdxForCounts = courseId ? state.courseChartIndexCache.get(courseId) : undefined;
  const chapterProgressCounts = useMemo(() => {
    const counts = new Map<string, { total: number; answered: number }>();
    if (!courseId || mode !== "chapter" || chapterId || !chartIdxForCounts) return counts;
    const answers = state.profile?.quizAnswers || {};
    const rows = getChartTupleRows(chartIdxForCounts);
    const chList = getChartChapters(chartIdxForCounts);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const chM = chList[r[1]];
      if (!chM) continue;
      const prev = counts.get(chM[0]) || { total: 0, answered: 0 };
      prev.total += 1;
      if (typeof answers[r[0]]?.selectedIndex === "number") prev.answered += 1;
      counts.set(chM[0], prev);
    }
    return counts;
  }, [courseId, mode, chapterId, chartIdxForCounts, answersCount]);

  const goHub = () => {
    state.selectedQuizCourseId = null;
    state.quizMode = null;
    state.quizExamGroup = null;
    state.quizChapterId = null;
    state.quizLessonId = null;
    setSessionPick(null);
    state.view = "hub";
    hooks.render(true, true);
  };

  // 1) Subject picker
  if (!courseMeta) {
    return <QuizSubjectPicker goHub={goHub} onClearPick={() => setSessionPick(null)} />;
  }

  // 2) Mode picker
  if (!mode) {
    return (
      <QuizModePicker
        courseMeta={courseMeta}
        goHub={goHub}
        onClearPick={() => setSessionPick(null)}
      />
    );
  }

  // 3) Chapter picker
  if (mode === "chapter" && !chapterId) {
    return (
      <QuizChapterPicker
        courseMeta={courseMeta}
        chapterProgressCounts={chapterProgressCounts}
        goHub={goHub}
        onSelectChapter={(unitId) => {
          state.quizChapterId = unitId;
          state.quizLessonId = null;
          state.quizIndex = 0;
          state.quizPalettePage = 0;
          setSessionPick(null);
          setChapterFilter("all");
          state.quizPaletteOpen = false;
          chapterJumpDoneRef.current = `pending:${courseMeta.id}:${unitId}:`;
          hooks.render(true, true);
        }}
      />
    );
  }

  // 4) Exam group picker (Pre-internship TOP, Residency + Board BOTTOM)
  if (mode === "exam_desc" && !examGroup) {
    return (
      <QuizExamGroupPicker
        courseMeta={courseMeta}
        goHub={goHub}
        onClearPick={() => setSessionPick(null)}
      />
    );
  }

  // 5) Active question playback
  if (loading) {
    return (
      <div className="card empty-state" style={{ padding: "36px 16px" }}>
        در حال دریافت تست‌ها...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="card empty-state" style={{ padding: "36px 16px" }}>
        <div style={{ marginBottom: 12 }}>
          دریافت تست‌ها انجام نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.
        </div>
        <div style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setRetryTick((t) => t + 1)}
          >
            تلاش مجدد
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.quizChapterId = null;
              state.quizExamGroup = null;
              hooks.render(true, true);
            }}
          >
            بازگشت
          </button>
        </div>
      </div>
    );
  }

  if (!activeList.length) {
    return (
      <div className="card empty-state" style={{ padding: "36px 16px" }}>
        <div style={{ marginBottom: 10 }}>
          {chapterFilter !== "all"
            ? "در این فیلتر سؤالی پیدا نشد."
            : "هنوز تستی برای این بخش ثبت نشده است."}
        </div>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => {
            if (chapterFilter !== "all") {
              setChapterFilter("all");
              state.quizIndex = 0;
              return;
            }
            state.quizChapterId = null;
            state.quizExamGroup = null;
            hooks.render(true, true);
          }}
        >
          {chapterFilter !== "all" ? "نمایش همه سؤالات" : "بازگشت"}
        </button>
      </div>
    );
  }

  const safeIdx = Math.max(0, Math.min(state.quizIndex, activeList.length - 1));
  const q = activeList[safeIdx];
  if (q && (q as { __placeholder?: boolean }).__placeholder) {
    return (
      <div className="card empty-state" style={{ padding: "36px 16px" }}>
        در حال دریافت سؤال...
      </div>
    );
  }
  const isAnswered = Boolean(sessionPick && sessionPick.qId === q.q_id);
  const selectedOpt = isAnswered ? sessionPick!.optIdx : -1;
  const isCorrectAns = isAnswered && selectedOpt === q.correct_index;
  const isBookmarked = Boolean(state.profile?.savedQuestions?.[q.q_id]);
  const legacyAns = state.profile?.quizAnswers?.[q.q_id];
  const qStat = state.profile?.quizStats?.[q.q_id] || {
    ok:
      legacyAns && typeof legacyAns.selectedIndex === "number" && legacyAns.selectedIndex === q.correct_index
        ? 1
        : legacyAns?.correctEver
          ? 1
          : 0,
    err:
      legacyAns && typeof legacyAns.selectedIndex === "number" && legacyAns.selectedIndex !== q.correct_index
        ? 1
        : 0
  };
  const examGroupLabel = state.quizExamGroup === "residency" ? "دستیاری" : "پیش‌کارورزی";
  const modeLabel =
    mode === "exam_desc" ? examGroupLabel : mode === "mixed" ? "مختلط" : "فصل به فصل";
  const isExamMode = mode === "exam_desc" && Boolean(examGroup);
  const isLastQ = safeIdx >= activeList.length - 1;
  const nextChapter = mode === "chapter" ? getNextQuizChapterMeta(courseMeta.id, chapterId) : null;
  const extraImgs = extractExtraImages(q);

  const handlePick = (optIdx: number) => {
    if (isAnswered || !state.profile) return;
    setSessionPick({ qId: q.q_id, optIdx });
    const correct = optIdx === q.correct_index;
    const prev = state.profile.quizAnswers[q.q_id];
    const prevStat = state.profile.quizStats[q.q_id] || { ok: 0, err: 0, lastAt: 0 };
    const now = Date.now();
    state.profile.quizAnswers[q.q_id] = {
      selectedIndex: optIdx,
      isCorrect: correct,
      correctEver: Boolean(prev?.correctEver || correct),
      answeredAt: now
    };
    state.profile.quizStats[q.q_id] = {
      ok: prevStat.ok + (correct ? 1 : 0),
      err: prevStat.err + (correct ? 0 : 1),
      lastAt: now
    };
    if (correct && !prev?.correctEver) {
      state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
      recordDailyActivity(state.profile, { puzzles: PUZZLES_COMPLETE, questions: 1 });
    } else {
      recordDailyActivity(state.profile, { questions: 1 });
    }
    const scope = getQuizScopeKey();
    if (scope) {
      const sp = state.profile.quizProgress[scope] || { lastIndex: 0, round: 1, seenIds: [], updatedAt: now };
      const seen = new Set(sp.seenIds || []);
      seen.add(q.q_id);
      state.profile.quizProgress[scope] = {
        lastIndex: safeIdx,
        round: sp.round || 1,
        seenIds: [...seen],
        updatedAt: now
      };
    }
    touchStreak();
    void saveAndSync(state.profile);
    hooks.updateChrome();
  };

  const toggleSaveQ = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!state.profile) return;
    playBookmarkLiquid(e.currentTarget);
    const now = Date.now();
    if (state.profile.savedQuestions[q.q_id]) {
      delete state.profile.savedQuestions[q.q_id];
      state.profile.deletedQuestions[q.q_id] = now;
      showToast("از Bank حذف شد");
    } else {
      state.profile.savedQuestions[q.q_id] = {
        q_id: q.q_id,
        courseId: courseMeta.id,
        courseTitle: courseMeta.titleFa,
        chapterId: q.chapter_id || chapterId || undefined,
        lessonId: q.lesson_id,
        stem: q.stem,
        stem_image: extraImgs[0],
        stem_image_alt: q.stem_image_alt,
        options: q.options,
        correct_index: q.correct_index,
        explanation_fa: q.explanation_fa,
        explanation_core: q.explanation_core,
        option_notes: q.option_notes,
        summary_table: q.summary_table,
        exam_label: q.exam_label,
        savedAt: now
      };
      showToast("در Bank ذخیره شد");
    }
    void saveAndSync(state.profile);
    forceTick((n) => n + 1);
  };

  const goIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(activeList.length - 1, nextIdx));
    state.quizIndex = clamped;
    state.quizReturn = null;
    setSessionPick(null);
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    hooks.render(true, true);
  };

  const backFromQuiz = () => {
    state.quizReturn = null;
    if (mode === "chapter") {
      state.quizChapterId = null;
      state.quizLessonId = null;
    } else if (mode === "exam_desc") {
      state.quizExamGroup = null;
    } else {
      state.quizMode = null;
    }
    setSessionPick(null);
    state.quizPaletteOpen = false;
    hooks.render(true, true);
  };

  const handleGotoSubmit = (e: FormEvent) => {
    e.preventDefault();
    const num = Number(gotoInput);
    if (Number.isFinite(num) && num >= 1 && num <= activeList.length) {
      setGotoInput("");
      goIndex(Math.floor(num) - 1);
    }
  };

  const jumpToLesson = (lessonMode: "micro" | "comprehensive") => {
    const unitId = q.chapter_id || chapterId || "";
    if (!unitId) {
      showToast("فصل متناظر پیدا نشد");
      return;
    }
    const hint = buildQuestionJumpHint(q);
    state.quizReturn = { qId: q.q_id, optIdx: selectedOpt, ts: Date.now() };
    void openCourseLessonById(courseMeta.id, unitId, q.lesson_id || "", lessonMode, 0, hint);
  };

  const toggleExpChunk = (cid: string, cText: string, el: HTMLElement) => {
    if (!state.profile) return;
    window.getSelection()?.removeAllRanges();
    if (state.profile.savedChunks[cid]) {
      delete state.profile.savedChunks[cid];
      state.profile.deletedChunks[cid] = Date.now();
      el.classList.remove("saved");
      showToast("از Bank حذف شد");
    } else {
      const unitId = q.chapter_id || chapterId || "";
      const chMeta = state.courseIndexCache.get(courseMeta.id)?.chapters?.find((c) => c.unit_id === unitId);
      const lessonMeta = (chMeta?.comprehensive_lessons || chMeta?.micro_lessons || []).find(
        (l) => l.lesson_id === q.lesson_id
      );
      const expRoot = el.closest(".quiz-exp-content");
      const siblings = Array.from(expRoot?.querySelectorAll<HTMLElement>(".info-chunk[data-chunk-id]") || []);
      const seqPos = siblings.indexOf(el);
      const optRow = el.closest(".exp-opt-row");
      const badgeTxt = optRow?.querySelector(".exp-opt-badge")?.textContent?.trim() || "";
      const headingLabel = optRow?.classList.contains("is-correct")
        ? "پاسخنامه تست · پاسخ صحیح"
        : badgeTxt
          ? `پاسخنامه تست · گزینه ${badgeTxt}`
          : "پاسخنامه تست";
      delete state.profile.deletedChunks[cid];
      state.profile.savedChunks[cid] = {
        id: cid,
        text: cText,
        heading: headingLabel,
        ...(seqPos >= 0 ? { seq: seqPos, group: `qexp_${q.q_id}` } : {}),
        sourceType: "course",
        courseId: courseMeta.id,
        unitId: unitId || undefined,
        lessonMode: "comprehensive",
        chapterId: unitId || undefined,
        chapterTitle: cleanTitle(chMeta?.title_fa || chMeta?.title || "") || undefined,
        microTitle: cleanTitle(lessonMeta?.title || "") || undefined,
        lessonId: q.lesson_id || undefined,
        qId: q.q_id,
        savedAt: Date.now()
      };
      el.classList.add("saved");
      showToast("در Bank ذخیره شد");
    }
    void saveAndSync(state.profile);
    forceTick((n) => n + 1);
  };

  const totalPalettePages = Math.max(1, Math.ceil(activeList.length / PALETTE_PAGE_SIZE));
  const pPage = Math.max(0, Math.min(state.quizPalettePage, totalPalettePages - 1));
  const pageStart = pPage * PALETTE_PAGE_SIZE;
  const pageSlice = activeList.slice(pageStart, pageStart + PALETTE_PAGE_SIZE);
  const expHtml = isAnswered ? renderRichExplanation(q.explanation_fa || q.explanation_core || "", q) : "";

  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <button
          type="button"
          className="crumb-btn"
          dir="ltr"
          onClick={() => {
            state.selectedQuizCourseId = null;
            state.quizMode = null;
            hooks.render(true, true);
          }}
        >
          Quiz
        </button>
        <span>/</span>
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.quizMode = null;
            hooks.render(true, true);
          }}
        >
          {courseMeta.titleFa}
        </button>
        {mode === "exam_desc" && (
          <>
            <span>/</span>
            <button
              type="button"
              className="crumb-btn"
              onClick={() => {
                state.quizExamGroup = null;
                hooks.render(true, true);
              }}
            >
              طبق آزمون
            </button>
          </>
        )}
        <span>/</span>
        <span className="crumb-current">{modeLabel}</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button type="button" className="btn btn-sm" onClick={backFromQuiz}>
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title">
            {modeLabel} · {courseMeta.titleFa}
          </h1>
        </div>
        {mode === "mixed" && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.quizMixedIds = shuffleArray(activeList.map((it) => it.q_id));
              goIndex(0);
            }}
          >
            <Icon name="shuffle" className="ico-slot-xs" />
            <span>چینش دوباره</span>
          </button>
        )}
      </div>

      <div className="quiz-active-shell">
      <div className="quiz-palette-bar">
        <div className="quiz-palette-actions">
          <button
            type="button"
            className={`btn-palette-toggle ${state.quizPaletteOpen ? "is-open" : ""}`}
            aria-expanded={state.quizPaletteOpen}
            onClick={() => {
              state.quizPaletteOpen = !state.quizPaletteOpen;
              state.quizPalettePage = Math.floor(safeIdx / PALETTE_PAGE_SIZE);
              forceTick((n) => n + 1);
            }}
          >
            <img src="icons/sections/quiz_list.svg?v=84" alt="" width="18" height="18" />
            <span>{state.quizPaletteOpen ? "بستن لیست تست‌ها" : "لیست تست‌ها"}</span>
          </button>

          {isExamMode && periodOptions.length > 1 && (
            <button
              type="button"
              className={`btn-period-toggle ${state.quizPeriodOpen ? "is-open" : ""} ${examPeriod !== "all" ? "is-filtered" : ""}`}
              aria-expanded={state.quizPeriodOpen}
              title="انتخاب دوره آزمون"
              onClick={() => {
                state.quizPeriodOpen = !state.quizPeriodOpen;
                forceTick((n) => n + 1);
              }}
            >
              <img src={SECTION_ART.quizExamFilter} alt="" width="18" height="18" />
              <span className="btn-period-label">
                {examPeriod !== "all"
                  ? periodOptions.find((x) => x.key === examPeriod)?.label || "دوره آزمون"
                  : "دوره آزمون"}
              </span>
            </button>
          )}
        </div>
          {mode === "chapter" && (
            <div className="segmented-ctrl" role="group" aria-label="فیلتر سؤالات فصل">
              {(
                [
                  { k: "all", l: "همه" },
                  { k: "unanswered", l: "جواب‌نداده" },
                  { k: "wrong", l: "غلط‌ها" }
                ] as const
              ).map((f) => (
                <button
                  key={f.k}
                  type="button"
                  className={`seg-btn ${chapterFilter === f.k ? "active" : ""}`}
                  onClick={() => {
                    setChapterFilter(f.k);
                    state.quizIndex = 0;
                    setSessionPick(null);
                    setShowChapterSummary(false);
                  }}
                >
                  {f.l}
                </button>
              ))}
            </div>
          )}
          <span className="pill-sm">
          <span className="tabular">
            {toFaDigits(safeIdx + 1)} از {toFaDigits(activeList.length)}
          </span>
        </span>
      </div>

      {isExamMode && state.quizPeriodOpen && periodOptions.length > 1 && (
        <QuizPeriodDrawer
          examGroupLabel={examGroupLabel}
          examPeriod={examPeriod}
          periodOptions={periodOptions}
          onClose={() => {
            state.quizPeriodOpen = false;
            forceTick((n) => n + 1);
          }}
          onSelectPeriod={(key) => {
            state.quizExamPeriod = key;
            state.quizIndex = 0;
            state.quizPeriodOpen = false;
            setSessionPick(null);
            forceTick((n) => n + 1);
          }}
        />
      )}

      {state.quizPaletteOpen && (
        <QuizPaletteDrawer
          activeLength={activeList.length}
          safeIdx={safeIdx}
          pageSlice={pageSlice}
          pageStart={pageStart}
          pPage={pPage}
          totalPalettePages={totalPalettePages}
          gotoInput={gotoInput}
          setGotoInput={setGotoInput}
          onGotoSubmit={handleGotoSubmit}
          onGoIndex={goIndex}
          onChangePage={(nextPage) => {
            state.quizPalettePage = nextPage;
            forceTick((n) => n + 1);
          }}
          onClose={() => {
            state.quizPaletteOpen = false;
            forceTick((n) => n + 1);
          }}
        />
      )}

      <article className="card quiz-card" id="activeQuizCard">
        <div className="quiz-meta-row">
          <div className="quiz-badges">
            <span className="exam-badge">{q.exam_label || q.exam_type || "آزمون"}</span>
          </div>
          <div className="quiz-head-tools">
            <span className="quiz-stat-pill is-ok" title="دفعات پاسخ صحیح">
              <img src="icons/sections/quiz_ok.svg?v=84" alt="" width="16" height="16" />
              <span className="tabular">{toFaDigits(qStat.ok || 0)}</span>
            </span>
            <span className="quiz-stat-pill is-err" title="دفعات پاسخ غلط">
              <img src="icons/sections/quiz_err.svg?v=84" alt="" width="16" height="16" />
              <span className="tabular">{toFaDigits(qStat.err || 0)}</span>
            </span>
            {isAnswered && (
              <button
                type="button"
                className={`quiz-info-btn ${state.quizShowMeta ? "active" : ""}`}
                title="نمایش مبحث و فصل"
                aria-label="نمایش مبحث و فصل"
                aria-expanded={state.quizShowMeta}
                onClick={() => {
                  state.quizShowMeta = !state.quizShowMeta;
                  forceTick((n) => n + 1);
                }}
              >
                <img src="icons/sections/quiz_info.svg?v=84" alt="" width="18" height="18" />
              </button>
            )}
            <button
              type="button"
              className={`icon-btn ${isBookmarked ? "has-data" : ""}`}
              title={isBookmarked ? "حذف نشانک تست" : "نشان‌دار کردن تست"}
              aria-label={isBookmarked ? "حذف نشانک تست" : "نشان‌دار کردن تست"}
              onClick={toggleSaveQ}
            >
              <Icon name={isBookmarked ? "bookmarkFilled" : "bookmark"} />
            </button>
          </div>
        </div>

        {isAnswered && state.quizShowMeta && (
          <div className="quiz-extra-tags">
            {q.chapter_id && (
              <span className="tag-chip">
                فصل {String(q.chapter_id).replace(/^ch_0*/, "")}
              </span>
            )}
            {(q.topic_tags || []).map((t) => (
              <span key={t} className="tag-chip">
                {t}
              </span>
            ))}
          </div>
        )}

        {hasReferenceMismatch(q) && (
          <div className="quiz-ref-warning" role="note" aria-label="هشدار عدم تطابق با رفرنس">
            <div className="quiz-ref-warning-copy">
              <strong>عدم تطابق با رفرنس فعلی</strong>
              {getReferenceMismatchNote(q) && <span>{getReferenceMismatchNote(q)}</span>}
            </div>
          </div>
        )}

        <MarkdownHtml html={formatInline(q.stem)} className="quiz-stem" />

        {extraImgs.length > 0 && (
          <div className={`quiz-stem-figures ${extraImgs.length > 1 ? "is-multi" : ""}`}>
            {extraImgs.map((u) =>
              failedImgs.has(u) ? (
                <button
                  key={u}
                  type="button"
                  className="btn btn-sm img-retry-btn"
                  onClick={() => {
                    setFailedImgs((prev) => {
                      const next = new Set(prev);
                      next.delete(u);
                      return next;
                    });
                  }}
                >
                  تصویر سؤال بارگذاری نشد · تلاش مجدد
                </button>
              ) : (
                <figure key={u} className="figure-frame">
                  <img
                    src={u}
                    alt={q.stem_image_alt || "تصویر سؤال"}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    data-zoom={u}
                    onError={() => setFailedImgs((prev) => new Set(prev).add(u))}
                    onClick={() => {
                      modalState.lightboxSrc = u;
                      modalState.lightboxAlt = q.stem_image_alt || "تصویر سؤال";
                      notify();
                    }}
                  />
                  <div className="figure-zoom-hint">برای بزرگنمایی کلیک کنید</div>
                </figure>
              )
            )}
          </div>
        )}

        <div className="quiz-options">
          {(q.options || []).map((optText, optIdx) => {
            let cls = "";
            let statusIco = "";
            if (isAnswered) {
              if (optIdx === q.correct_index) {
                cls = "opt-correct";
                statusIco = "checkCircle";
              } else if (optIdx === selectedOpt) {
                cls = "opt-wrong";
                statusIco = "xCircle";
              }
            }
            return (
              <button
                key={optIdx}
                type="button"
                className={`quiz-opt-btn ${cls}`}
                disabled={isAnswered}
                onClick={() => handlePick(optIdx)}
              >
                <span className="quiz-opt-key">{OPT_KEYS_FA[optIdx] || optIdx + 1}</span>
                <span dangerouslySetInnerHTML={{ __html: formatInline(optText) }} />
                {statusIco && <Icon name={statusIco} className="quiz-opt-status ico-slot-sm" />}
              </button>
            );
          })}
        </div>

        {isAnswered && (
          <div className={`quiz-explanation-box ${isCorrectAns ? "is-correct" : "is-wrong"}`}>
            <div className="quiz-exp-banner">
              <span className="quiz-exp-banner-lead">
                <Icon name={isCorrectAns ? "checkCircle" : "xCircle"} className="ico-slot-sm" />
                <span>
                  {isCorrectAns
                    ? "پاسخ صحیح"
                    : `پاسخ نادرست · گزینه صحیح: ${OPT_KEYS_FA[q.correct_index] || q.correct_index + 1}`}
                </span>
              </span>
              {hasReferenceMismatch(q) ? (
                <span className="quiz-exp-ref-pill is-warn">عدم تطابق با رفرنس</span>
              ) : q.reference_verified || q.key_verified_against ? (
                <span className="quiz-exp-ref-pill">تطبیق‌شده با رفرنس</span>
              ) : null}
            </div>
            <MarkdownHtml html={expHtml} className="quiz-exp-content" onChunkDoubleClick={toggleExpChunk} />
            <div className="quiz-jump-bar">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => jumpToLesson("comprehensive")}
              >
                <Icon name="comprehensive" className="ico-slot-xs" />
                <span>
                  مرور <bdi dir="ltr">Deep</bdi>
                </span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => jumpToLesson("micro")}
              >
                <Icon name="micro" className="ico-slot-xs" />
                <span>
                  مرور <bdi dir="ltr">Flash</bdi>
                </span>
              </button>
            </div>
          </div>
        )}

        <div className={`quiz-nav-strip ${isLastQ ? "is-end-actions" : ""}`}>
          <button
            type="button"
            className="btn nav-action-btn btn-prev-red"
            disabled={safeIdx <= 0}
            onClick={() => goIndex(safeIdx - 1)}
          >
            قبلی
          </button>
          <div className="quiz-progress-nums">
            <span className="tabular">
              {toFaDigits(safeIdx + 1)} از {toFaDigits(activeList.length)}
            </span>
          </div>
          {!isLastQ ? (
            <button
              type="button"
              className="btn nav-action-btn btn-next-green"
              onClick={() => goIndex(safeIdx + 1)}
            >
              بعدی
            </button>
          ) : (
            <div className="quiz-nav-end-actions">
              {mode === "chapter" && (
                <button
                  type="button"
                  className="btn nav-action-btn btn-nav-compact"
                  onClick={() => setShowChapterSummary((v) => !v)}
                >
                  خلاصه
                </button>
              )}
              {mode === "chapter" && nextChapter && (
                <button
                  type="button"
                  className="btn nav-action-btn btn-next-green btn-nav-compact"
                  title={`فصل ${nextChapter.number || ""}: ${cleanTitle(nextChapter.title_fa || "")}`}
                  onClick={() => {
                    state.quizChapterId = nextChapter.unit_id;
                    state.quizLessonId = null;
                    state.quizIndex = 0;
                    setSessionPick(null);
                    hooks.render(true, true);
                  }}
                >
                  فصل بعدی
                </button>
              )}
              <button
                type="button"
                className="btn nav-action-btn btn-nav-list btn-nav-compact"
                onClick={backFromQuiz}
              >
                فهرست
              </button>
            </div>
          )}
        </div>
        {mode === "chapter" && isLastQ && showChapterSummary && (
          <QuizChapterSummary
            activeList={activeList}
            onReviewWrong={() => {
              setChapterFilter("wrong");
              state.quizIndex = 0;
              setSessionPick(null);
              setShowChapterSummary(false);
            }}
          />
        )}
      </article>
      </div>
    </>
  );
}
