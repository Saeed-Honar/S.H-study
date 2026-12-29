import type {
  ChartIndex,
  ExamIndex,
  Profile,
  Question,
  QuizExamGroup
} from "../types";
import { state } from "./store";

const PERSIAN_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند"
] as const;

const PERSIAN_MONTH_NUM: Record<string, number> = Object.fromEntries(
  PERSIAN_MONTHS.map((m, i) => [m, i + 1])
);
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function toEnDigits(str: unknown): string {
  return String(str || "")
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

export function toFaDigits(val: unknown): string {
  return String(val ?? "").replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

export function normalizeExamYear(y: unknown): number {
  const n = Number(y);
  if (!n) return 0;
  if (n >= 1300 && n <= 1500) return n;
  if (n >= 60 && n <= 99) return 1300 + n;
  if (n >= 0 && n <= 25) return 1400 + n;
  return 0;
}

export function getQuestionExamYear(q: Partial<Question> | null | undefined): number {
  if (!q) return 0;
  const direct = normalizeExamYear(q.exam_year);
  if (direct) return direct;
  const norm = toEnDigits(q.exam_label || "");
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  return ym ? normalizeExamYear(ym[1]) : 0;
}

export function filterQuestionsByYearRange<T extends Partial<Question>>(
  questions: readonly T[],
  yearFilter: "all" | "last3" | "from1399" = "all"
): { questions: T[]; minYear: number; maxYear: number } {
  const list = Array.isArray(questions) ? [...questions] : [];
  let maxYear = 0;
  for (const q of list) {
    const y = getQuestionExamYear(q);
    if (y > maxYear) maxYear = y;
  }
  if (yearFilter === "from1399") {
    return {
      questions: list.filter((q) => getQuestionExamYear(q) >= 1399),
      minYear: 1399,
      maxYear
    };
  }
  if (yearFilter === "last3" && maxYear > 0) {
    const minYear = maxYear - 2;
    return {
      questions: list.filter((q) => getQuestionExamYear(q) >= minYear),
      minYear,
      maxYear
    };
  }
  return { questions: list, minYear: 0, maxYear };
}

export function getQuestionRecencyScore(q: Partial<Question> | null | undefined): number {
  if (!q) return 0;
  const norm = toEnDigits(String(q.exam_label || "")).replace(/\u200c/g, " ");
  const directY = normalizeExamYear(q.exam_year);
  const ym = directY ? null : norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  const year = directY || (ym ? normalizeExamYear(ym[1]) : 0);
  const monthName = PERSIAN_MONTHS.find((m) => norm.includes(m)) || "";
  const month = monthName ? PERSIAN_MONTH_NUM[monthName] : 0;
  return year * 100 + month;
}

function hasExplicitPedagogicalOrder(unitQs: readonly Question[]): boolean {
  if (!Array.isArray(unitQs) || !unitQs.length) return false;
  return unitQs.every((q) => {
    const n = Number(q?.pedagogical_order);
    return Number.isFinite(n) && n > 0;
  });
}

export function orderChapterQuestionsGuided(
  unitQs: readonly Question[],
  lessonOrder: readonly string[] = [],
  corePerLesson = 3
): Question[] {
  if (!Array.isArray(unitQs) || unitQs.length <= 1) return Array.isArray(unitQs) ? [...unitQs] : [];
  if (hasExplicitPedagogicalOrder(unitQs)) {
    return unitQs
      .map((q, idx) => ({ q, idx, ord: Number(q.pedagogical_order) }))
      .sort((a, b) => a.ord - b.ord || a.idx - b.idx)
      .map((it) => it.q);
  }
  const step = Math.max(1, Number(corePerLesson) || 3);
  const buckets = new Map<string, Array<{ q: Question; idx: number; score: number }>>();
  const orderedIds: string[] = [];
  for (const lid of lessonOrder) {
    if (lid && !buckets.has(lid)) {
      buckets.set(lid, []);
      orderedIds.push(lid);
    }
  }
  const extraIds: string[] = [];
  for (let i = 0; i < unitQs.length; i += 1) {
    const q = unitQs[i];
    const lid = q?.lesson_id || "__unmapped__";
    if (!buckets.has(lid)) {
      buckets.set(lid, []);
      extraIds.push(lid);
    }
    buckets.get(lid)!.push({ q, idx: i, score: getQuestionRecencyScore(q) });
  }
  const activeBuckets: Array<{ arr: Array<{ q: Question; idx: number; score: number }>; pos: number }> = [];
  for (const lid of [...orderedIds, ...extraIds]) {
    const arr = buckets.get(lid);
    if (!arr || !arr.length) continue;
    arr.sort((a, b) => b.score - a.score || a.idx - b.idx);
    activeBuckets.push({ arr, pos: 0 });
  }
  const out: Question[] = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const bucket of activeBuckets) {
      if (bucket.pos >= bucket.arr.length) continue;
      const end = Math.min(bucket.pos + step, bucket.arr.length);
      for (let k = bucket.pos; k < end; k += 1) {
        out.push(bucket.arr[k].q);
      }
      bucket.pos = end;
      progressed = true;
    }
  }
  return out;
}

export function isBoardQuestion(q: Partial<Question> | null | undefined): boolean {
  if (!q) return false;
  const et = String(q.exam_type || "").toLowerCase();
  if (et.includes("board") || et.includes("بورد")) return true;
  if (String(q.exam_label || "").includes("بورد")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("بورد"))) return true;
  return false;
}

export function isResidencyQuestion(q: Partial<Question> | null | undefined): boolean {
  if (!q) return false;
  if (isBoardQuestion(q)) return true;
  const et = String(q.exam_type || "").toLowerCase();
  if (et === "residency" || et.includes("دستیاری")) return true;
  if (String(q.exam_label || "").includes("دستیاری")) return true;
  if (
    Array.isArray(q.topic_tags) &&
    q.topic_tags.some((t) => String(t).includes("آزمون دستیاری") || String(t).trim() === "دستیاری")
  ) {
    return true;
  }
  return false;
}

export interface ExamPeriodInfo {
  key: string;
  label: string;
  sortVal: number;
}

export function getQuestionExamPeriod(
  q: Partial<Question> | null | undefined,
  group: QuizExamGroup
): ExamPeriodInfo {
  if (!q) return { key: "other", label: "سایر", sortVal: -1 };
  const et = String(q.exam_type || "").toLowerCase().trim();
  const label = String(q.exam_label || "").trim();
  const norm = toEnDigits(label).replace(/\u200c/g, " ");
  const month = PERSIAN_MONTHS.find((m) => norm.includes(m)) || "";
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  const year = ym ? normalizeExamYear(ym[1]) : normalizeExamYear(q.exam_year);

  if (group === "residency") {
    if (isBoardQuestion(q)) {
      return { key: "board", label: "بورد", sortVal: -0.5 };
    }
    if (!year || year < 1393) {
      return { key: "other", label: "سایر", sortVal: -1 };
    }
    if (month) {
      return {
        key: `res_${year}_${PERSIAN_MONTH_NUM[month]}`,
        label: `${month} ${toFaDigits(year)}`,
        sortVal: year * 100 + PERSIAN_MONTH_NUM[month]
      };
    }
    return { key: `res_${year}_0`, label: toFaDigits(year), sortVal: year * 100 };
  }

  const isPre =
    et === "pre_internship" ||
    et === "preinternship" ||
    et.includes("پرانترنی") ||
    et.includes("پیش") ||
    norm.includes("پرانترنی") ||
    norm.includes("پیش کارورزی");

  if (!isPre || !year || year < 1393) return { key: "other", label: "سایر", sortVal: -1 };

  if (month) {
    return {
      key: `pre_${year}_${PERSIAN_MONTH_NUM[month]}`,
      label: `${month} ${toFaDigits(year)}`,
      sortVal: year * 100 + PERSIAN_MONTH_NUM[month]
    };
  }
  return { key: `pre_${year}_0`, label: toFaDigits(year), sortVal: year * 100 };
}

export interface ExamPeriodOption {
  key: string;
  label: string;
  sortVal: number;
  count: number;
  answered: number;
}

export function buildExamPeriodOptions(
  groupQuestions: readonly Partial<Question>[],
  group: QuizExamGroup,
  answers: Profile["quizAnswers"] = {}
): ExamPeriodOption[] {
  const map = new Map<string, ExamPeriodOption>();
  let totalAnswered = 0;
  for (const q of groupQuestions || []) {
    const qid = q.q_id || "";
    const isAns = typeof answers?.[qid]?.selectedIndex === "number";
    if (isAns) totalAnswered += 1;
    const p = getQuestionExamPeriod(q, group);
    let entry = map.get(p.key);
    if (!entry) {
      entry = { key: p.key, label: p.label, sortVal: p.sortVal, count: 0, answered: 0 };
      map.set(p.key, entry);
    }
    entry.count += 1;
    if (isAns) entry.answered += 1;
  }
  const named = [...map.values()]
    .filter((x) => x.key !== "other" && x.key !== "board")
    .sort((a, b) => b.sortVal - a.sortVal);
  const board = map.get("board");
  const other = map.get("other");
  const all: ExamPeriodOption = {
    key: "all",
    label: "همه دوره‌ها",
    sortVal: Infinity,
    count: (groupQuestions || []).length,
    answered: totalAnswered
  };
  const result = [all, ...named];
  if (board) result.push(board);
  if (other) result.push(other);
  return result;
}

export function hasReferenceMismatch(q: Partial<Question> | null | undefined): boolean {
  if (!q) return false;
  return Boolean(
    q.reference_mismatch === true ||
      q.reference_status === "mismatch" ||
      q.outdated_warning
  );
}

export function getReferenceMismatchNote(q: Partial<Question> | null | undefined): string {
  if (!q) return "";
  return String(q.reference_mismatch_note || q.outdated_warning || q.mismatch_note || "").trim();
}

export function getQuizScopeKey(): string {
  if (!state.selectedQuizCourseId || !state.quizMode) return "";
  if (state.quizMode === "chapter" && state.quizChapterId) {
    return state.quizLessonId
      ? `lesson:${state.selectedQuizCourseId}:${state.quizChapterId}:${state.quizLessonId}`
      : `chapter:${state.selectedQuizCourseId}:${state.quizChapterId}`;
  }
  if (state.quizMode === "exam_desc" && state.quizExamGroup) {
    const period = state.quizExamPeriod || "all";
    return period !== "all"
      ? `exam:${state.selectedQuizCourseId}:${state.quizExamGroup}:${period}`
      : `exam:${state.selectedQuizCourseId}:${state.quizExamGroup}`;
  }
  if (state.quizMode === "mixed") return `mixed:${state.selectedQuizCourseId}`;
  return "";
}

export function getNextUnansweredIndex(list: readonly { q_id: string }[], scopeKey: string): number {
  if (!Array.isArray(list) || !list.length) return 0;
  const prog = state.profile?.quizProgress?.[scopeKey] || { lastIndex: -1, seenIds: [], round: 1 };
  const answers = state.profile?.quizAnswers || {};
  const startFrom = typeof prog.lastIndex === "number" ? (prog.lastIndex + 1) % list.length : 0;

  const unansweredIndices: number[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const ans = answers[list[i].q_id];
    if (typeof ans?.selectedIndex !== "number") unansweredIndices.push(i);
  }
  if (unansweredIndices.length > 0) {
    const nextAfter = unansweredIndices.find((i) => i >= startFrom);
    return typeof nextAfter === "number" ? nextAfter : unansweredIndices[0];
  }

  const seenSet = new Set(Array.isArray(prog.seenIds) ? prog.seenIds : []);
  const unseenIndices: number[] = [];
  for (let i = 0; i < list.length; i += 1) {
    if (!seenSet.has(list[i].q_id)) unseenIndices.push(i);
  }
  if (unseenIndices.length > 0) {
    const nextAfter = unseenIndices.find((i) => i >= startFrom);
    return typeof nextAfter === "number" ? nextAfter : unseenIndices[0];
  }
  return 0;
}

export function getExamGroupCount(examIdx: ExamIndex | undefined, group: QuizExamGroup): number {
  if (!examIdx) return 0;
  const g = group === "residency" ? examIdx.res : examIdx.pre;
  if (!g) return 0;
  if (Array.isArray(g.rows)) return g.rows.length;
  return Number(g.total || g.count || 0);
}

export function getChartTupleRows(chartIdx: ChartIndex | undefined): Array<[string, number, string, number]> {
  const raw = chartIdx?.q;
  return Array.isArray(raw) ? (raw as Array<[string, number, string, number]>) : [];
}

export function getChartChapters(chartIdx: ChartIndex | undefined): Array<[string, string]> {
  const raw = chartIdx?.chapters;
  if (Array.isArray(raw) && raw.length > 0 && Array.isArray(raw[0])) {
    return raw as unknown as Array<[string, string]>;
  }
  return [];
}

export function getNextQuizChapterMeta(courseId: string, currentChapterId: string | null) {
  const courseIdx = state.courseIndexCache.get(courseId);
  const chapters = Array.isArray(courseIdx?.chapters) ? courseIdx.chapters : [];
  if (!chapters.length || !currentChapterId) return null;
  const curIdx = chapters.findIndex((c) => c.unit_id === currentChapterId);
  if (curIdx < 0) return null;
  const chartIdx = state.courseChartIndexCache.get(courseId);
  const rows = getChartTupleRows(chartIdx);
  const chList = getChartChapters(chartIdx);
  const qCountByCh = new Map<string, number>();
  if (rows.length && chList.length) {
    for (const r of rows) {
      const chMeta = chList[r[1]];
      if (chMeta) qCountByCh.set(chMeta[0], (qCountByCh.get(chMeta[0]) || 0) + 1);
    }
  }
  for (let i = curIdx + 1; i < chapters.length; i += 1) {
    const cand = chapters[i];
    if (!qCountByCh.size || (qCountByCh.get(cand.unit_id) || 0) > 0) return cand;
  }
  return null;
}

export function isQuestionAnswered(qId: string): boolean {
  return typeof state.profile?.quizAnswers?.[qId]?.selectedIndex === "number";
}
