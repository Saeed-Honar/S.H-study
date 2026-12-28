/* Quiz: 3-branch flow, residency/pre-internship split, smart unanswered resume, locked highlight & stats */
import { AVAILABLE_COURSES, OPT_KEYS_FA, PUZZLES_COMPLETE, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import { playBookmarkLiquid } from "./motion.js";
import { saveAndSync } from "./storage.js";
import { formatInline, renderRichExplanation } from "./markdown.js";
import {
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseExamIndex,
  fetchCourseExamPage,
  fetchCourseQuestions,
  openCourseLessonById,
  prefetchCourseChapterQuestions,
  prefetchCourseExamPage,
  showScreenLoader
} from "./loader.js";
import { bindChartTriggerButtons } from "./qchart.js";
import { Ico, buildQuestionJumpHint, cleanTitle, escapeHtml, recordDailyActivity, showToast, shuffleArray, touchStreak, triggerIconSwap } from "./utils.js";

const PERSIAN_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const PERSIAN_MONTH_NUM = Object.fromEntries(PERSIAN_MONTHS.map((m, i) => [m, i + 1]));
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function toEnDigits(str) {
  return String(str || "")
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

function toFaDigits(val) {
  return String(val ?? "").replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

function normalizeExamYear(y) {
  const n = Number(y);
  if (!n) return 0;
  if (n >= 1300 && n <= 1500) return n;
  if (n >= 60 && n <= 99) return 1300 + n;
  if (n >= 0 && n <= 25) return 1400 + n;
  return 0;
}

function getQuestionRecencyScore(q) {
  if (!q) return 0;
  const norm = toEnDigits(String(q.exam_label || "")).replace(/\u200c/g, " ");
  const directY = normalizeExamYear(q.exam_year);
  const ym = directY ? null : norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  const year = directY || (ym ? normalizeExamYear(ym[1]) : 0);
  const monthName = PERSIAN_MONTHS.find((m) => norm.includes(m)) || "";
  const month = monthName ? PERSIAN_MONTH_NUM[monthName] : 0;
  return year * 100 + month;
}

function hasExplicitPedagogicalOrder(unitQs) {
  if (!Array.isArray(unitQs) || !unitQs.length) return false;
  return unitQs.every((q) => {
    const n = Number(q?.pedagogical_order);
    return Number.isFinite(n) && n > 0;
  });
}

export function orderChapterQuestionsGuided(unitQs, lessonOrder = [], corePerLesson = 3) {
  if (!Array.isArray(unitQs) || unitQs.length <= 1) return Array.isArray(unitQs) ? [...unitQs] : [];
  if (hasExplicitPedagogicalOrder(unitQs)) {
    return unitQs
      .map((q, idx) => ({ q, idx, ord: Number(q.pedagogical_order) }))
      .sort((a, b) => (a.ord - b.ord) || (a.idx - b.idx))
      .map((it) => it.q);
  }
  const step = Math.max(1, Number(corePerLesson) || 3);
  const buckets = new Map();
  const orderedIds = [];
  for (const lid of lessonOrder) {
    if (lid && !buckets.has(lid)) {
      buckets.set(lid, []);
      orderedIds.push(lid);
    }
  }
  const extraIds = [];
  for (let i = 0; i < unitQs.length; i += 1) {
    const q = unitQs[i];
    const lid = q?.lesson_id || "__unmapped__";
    if (!buckets.has(lid)) {
      buckets.set(lid, []);
      extraIds.push(lid);
    }
    buckets.get(lid).push({ q, idx: i, score: getQuestionRecencyScore(q) });
  }
  const allIds = [...orderedIds, ...extraIds];
  const activeBuckets = [];
  for (const lid of allIds) {
    const arr = buckets.get(lid);
    if (!arr || !arr.length) continue;
    arr.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    activeBuckets.push({ arr, pos: 0 });
  }
  const out = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (let b = 0; b < activeBuckets.length; b += 1) {
      const bucket = activeBuckets[b];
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

const guidedChapterFallbackCache = new WeakMap();

export function isBoardQuestion(q) {
  if (!q) return false;
  const et = String(q.exam_type || "").toLowerCase();
  if (et.includes("board") || et.includes("بورد")) return true;
  if (String(q.exam_label || "").includes("بورد")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("بورد"))) return true;
  return false;
}

export function isResidencyQuestion(q) {
  if (!q) return false;
  if (isBoardQuestion(q)) return true;
  const et = String(q.exam_type || "").toLowerCase();
  if (et === "residency" || et.includes("دستیاری")) return true;
  if (String(q.exam_label || "").includes("دستیاری")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("آزمون دستیاری") || String(t).trim() === "دستیاری")) return true;
  return false;
}

export function getQuestionExamPeriod(q, group) {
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
    return {
      key: `res_${year}_0`,
      label: toFaDigits(year),
      sortVal: year * 100
    };
  }

  const isPre = et === "pre_internship" || et === "preinternship" ||
    et.includes("پرانترنی") || et.includes("پیش") ||
    norm.includes("پرانترنی") || norm.includes("پیش کارورزی");

  if (!isPre || !year || year < 1393) return { key: "other", label: "سایر", sortVal: -1 };

  if (month) {
    return {
      key: `pre_${year}_${PERSIAN_MONTH_NUM[month]}`,
      label: `${month} ${toFaDigits(year)}`,
      sortVal: year * 100 + PERSIAN_MONTH_NUM[month]
    };
  }
  return {
    key: `pre_${year}_0`,
    label: toFaDigits(year),
    sortVal: year * 100
  };
}

export function buildExamPeriodOptions(groupQuestions, group, answers = {}) {
  const map = new Map();
  let totalAnswered = 0;
  for (const q of (groupQuestions || [])) {
    const isAns = typeof answers?.[q.q_id]?.selectedIndex === "number";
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
  const all = {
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

export function hasReferenceMismatch(q) {
  if (!q) return false;
  return Boolean(
    q.reference_mismatch === true ||
    q.reference_status === "mismatch" ||
    q.outdated_warning
  );
}

export function renderReferenceWarningHtml(q) {
  if (!hasReferenceMismatch(q)) return "";
  const note = String(q.reference_mismatch_note || q.outdated_warning || "").trim();
  return `
    <div class="quiz-ref-warning" role="note" aria-label="هشدار عدم تطابق با رفرنس">
      <span class="quiz-ref-warning-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
      </span>
      <div class="quiz-ref-warning-copy">
        <strong>عدم تطابق با رفرنس فعلی</strong>
        ${note ? `<span>${escapeHtml(note)}</span>` : ""}
      </div>
    </div>
  `;
}

function getNextQuizChapterMeta(courseId, currentChapterId) {
  const courseIdx = state.courseIndexCache.get(courseId);
  const chapters = Array.isArray(courseIdx?.chapters) ? courseIdx.chapters : [];
  if (!chapters.length || !currentChapterId) return null;
  const curIdx = chapters.findIndex((c) => c.unit_id === currentChapterId);
  if (curIdx < 0) return null;
  const chartIdx = state.courseChartIndexCache.get(courseId);
  const qCountByCh = new Map();
  if (chartIdx && Array.isArray(chartIdx.q) && Array.isArray(chartIdx.chapters)) {
    for (let i = 0; i < chartIdx.q.length; i += 1) {
      const chMeta = chartIdx.chapters[chartIdx.q[i][1]];
      if (chMeta) qCountByCh.set(chMeta[0], (qCountByCh.get(chMeta[0]) || 0) + 1);
    }
  }
  for (let i = curIdx + 1; i < chapters.length; i += 1) {
    const cand = chapters[i];
    if (!qCountByCh.size || (qCountByCh.get(cand.unit_id) || 0) > 0) {
      return cand;
    }
  }
  return null;
}

function getQuizScopeKey() {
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

function getNextUnansweredIndex(list, scopeKey) {
  if (!Array.isArray(list) || !list.length) return 0;
  const prog = state.profile?.quizProgress?.[scopeKey] || { lastIndex: -1, seenIds: [], round: 1 };
  const answers = state.profile?.quizAnswers || {};
  const startFrom = typeof prog.lastIndex === "number" ? (prog.lastIndex + 1) % list.length : 0;

  // First pass: find the next globally unanswered question starting after lastIndex (wrapping once)
  const unansweredIndices = [];
  for (let i = 0; i < list.length; i++) {
    const ans = answers[list[i].q_id];
    if (typeof ans?.selectedIndex !== "number") unansweredIndices.push(i);
  }
  if (unansweredIndices.length > 0) {
    const nextAfter = unansweredIndices.find((i) => i >= startFrom);
    return typeof nextAfter === "number" ? nextAfter : unansweredIndices[0];
  }

  // All questions answered globally: continue current review round from unseen items
  const seenSet = new Set(Array.isArray(prog.seenIds) ? prog.seenIds : []);
  const unseenIndices = [];
  for (let i = 0; i < list.length; i++) {
    if (!seenSet.has(list[i].q_id)) unseenIndices.push(i);
  }
  if (unseenIndices.length > 0) {
    const nextAfter = unseenIndices.find((i) => i >= startFrom);
    return typeof nextAfter === "number" ? nextAfter : unseenIndices[0];
  }

  // Round completed: wrap cleanly back to beginning
  return 0;
}

function getNextUnansweredFromIds(idList, scopeKey) {
  if (!Array.isArray(idList) || !idList.length) return 0;
  const prog = state.profile?.quizProgress?.[scopeKey] || { lastIndex: -1, seenIds: [], round: 1 };
  const answers = state.profile?.quizAnswers || {};
  const startFrom = typeof prog.lastIndex === "number" ? (prog.lastIndex + 1) % idList.length : 0;

  let firstUnanswered = -1;
  for (let i = 0; i < idList.length; i += 1) {
    if (typeof answers[idList[i]]?.selectedIndex !== "number") {
      if (i >= startFrom) return i;
      if (firstUnanswered < 0) firstUnanswered = i;
    }
  }
  if (firstUnanswered >= 0) return firstUnanswered;

  const seenSet = new Set(Array.isArray(prog.seenIds) ? prog.seenIds : []);
  let firstUnseen = -1;
  for (let i = 0; i < idList.length; i += 1) {
    if (!seenSet.has(idList[i])) {
      if (i >= startFrom) return i;
      if (firstUnseen < 0) firstUnseen = i;
    }
  }
  return firstUnseen >= 0 ? firstUnseen : 0;
}

const examMetaLookupCache = new WeakMap();
function getExamIndexLookup(examIdx) {
  if (!examIdx || !examIdx.res || !examIdx.pre) return null;
  let cached = examMetaLookupCache.get(examIdx);
  if (cached) return cached;
  const pageSize = examIdx.pageSize || 40;
  const qLoc = new Map();
  const resRows = examIdx.res.rows || [];
  const preRows = examIdx.pre.rows || [];
  for (let i = 0; i < resRows.length; i += 1) {
    qLoc.set(resRows[i][0], { group: "residency", page: Math.floor(i / pageSize) });
  }
  for (let i = 0; i < preRows.length; i += 1) {
    qLoc.set(preRows[i][0], { group: "pre_internship", page: Math.floor(i / pageSize) });
  }
  const allIds = [...resRows.map((r) => r[0]), ...preRows.map((r) => r[0])];
  cached = { pageSize, qLoc, allIds };
  examMetaLookupCache.set(examIdx, cached);
  return cached;
}

function getExamGroupEntriesFromIndex(examIdx, group, periodKey = "all") {
  if (!examIdx) return [];
  const gObj = group === "residency" ? examIdx.res : examIdx.pre;
  if (!gObj || !Array.isArray(gObj.rows)) return [];
  const pageSize = examIdx.pageSize || 40;
  const periods = gObj.periods || [];
  const out = [];
  let matchPIdx = -1;
  if (periodKey && periodKey !== "all") {
    matchPIdx = periods.findIndex((p) => p[0] === periodKey);
  }
  for (let i = 0; i < gObj.rows.length; i += 1) {
    const row = gObj.rows[i];
    if (matchPIdx >= 0 && row[1] !== matchPIdx) continue;
    out.push({ q_id: row[0], pIdx: row[1], origPage: Math.floor(i / pageSize), group });
  }
  return out;
}

function buildPeriodOptionsFromIndex(examIdx, group, answers = {}) {
  const gObj = group === "residency" ? examIdx?.res : examIdx?.pre;
  if (!gObj || !Array.isArray(gObj.rows)) return [];
  const periods = gObj.periods || [];
  const counts = new Array(periods.length).fill(0);
  const ansCounts = new Array(periods.length).fill(0);
  let totalAns = 0;
  for (let i = 0; i < gObj.rows.length; i += 1) {
    const [qid, pIdx] = gObj.rows[i];
    counts[pIdx] = (counts[pIdx] || 0) + 1;
    if (typeof answers?.[qid]?.selectedIndex === "number") {
      ansCounts[pIdx] = (ansCounts[pIdx] || 0) + 1;
      totalAns += 1;
    }
  }
  const items = periods.map((p, i) => ({
    key: p[0],
    label: p[1],
    sortVal: p[2],
    count: counts[i] || 0,
    answered: ansCounts[i] || 0
  })).filter((x) => x.count > 0);
  const named = items.filter((x) => x.key !== "other" && x.key !== "board").sort((a, b) => b.sortVal - a.sortVal);
  const board = items.find((x) => x.key === "board");
  const other = items.find((x) => x.key === "other");
  const result = [{ key: "all", label: "همه دوره‌ها", sortVal: Infinity, count: gObj.rows.length, answered: totalAns }, ...named];
  if (board) result.push(board);
  if (other) result.push(other);
  return result;
}

function getExamGroupStatsFromIndex(examIdx, group, answers = {}) {
  const rows = group === "residency" ? (examIdx?.res?.rows || []) : (examIdx?.pre?.rows || []);
  let answered = 0;
  for (let i = 0; i < rows.length; i += 1) {
    if (typeof answers?.[rows[i][0]]?.selectedIndex === "number") answered += 1;
  }
  return { total: rows.length, answered };
}

function getActiveQuizIdList(courseId) {
  if (state.quizMode === "chapter" && state.quizChapterId) {
    const b = getScopedQuizBundle(courseId);
    return b ? getActiveQuizQuestions(b).map((q) => q.q_id) : [];
  }
  const examIdx = state.courseExamIndexCache.get(courseId);
  if (examIdx) {
    if (state.quizMode === "exam_desc" && state.quizExamGroup) {
      return getExamGroupEntriesFromIndex(examIdx, state.quizExamGroup, state.quizExamPeriod || "all").map((e) => e.q_id);
    }
    if (state.quizMode === "mixed") {
      const lookup = getExamIndexLookup(examIdx);
      if (lookup) {
        if (state.quizMixedIds.length !== lookup.allIds.length) {
          state.quizMixedIds = shuffleArray([...lookup.allIds]);
        }
        return state.quizMixedIds;
      }
    }
  }
  const qBundle = state.courseQuestionsCache.get(courseId);
  return qBundle ? getActiveQuizQuestions(qBundle).map((q) => q.q_id) : [];
}

function resolveQuestionLocation(courseId, qId) {
  const examIdx = state.courseExamIndexCache.get(courseId);
  const lookup = getExamIndexLookup(examIdx);
  if (lookup && lookup.qLoc.has(qId)) return lookup.qLoc.get(qId);
  return null;
}

function getQuestionById(courseId, qId) {
  const cached = state.courseExamQuestionCache.get(`${courseId}:${qId}`);
  if (cached) return cached;
  const full = state.courseQuestionsCache.get(courseId);
  if (full) {
    const idx = getQuizBundleIndex(full);
    return idx?.byId.get(qId) || null;
  }
  return null;
}

function recordQuizScopeProgress(scopeKey, listOrIds, qIdx, qId) {
  if (!scopeKey || !state.profile || !Array.isArray(listOrIds) || !listOrIds.length) return;
  if (!state.profile.quizProgress) state.profile.quizProgress = {};
  const prev = state.profile.quizProgress[scopeKey] || { lastIndex: -1, seenIds: [], round: 1, updatedAt: 0 };
  const allAnswered = listOrIds.every((item) => {
    const id = typeof item === "string" ? item : item.q_id;
    return typeof state.profile.quizAnswers?.[id]?.selectedIndex === "number";
  });

  let nextSeen = Array.isArray(prev.seenIds) ? [...prev.seenIds] : [];
  let nextRound = Number(prev.round) || 1;
  if (allAnswered) {
    if (nextSeen.length >= listOrIds.length) {
      nextSeen = [];
      nextRound += 1;
    }
    if (!nextSeen.includes(qId)) nextSeen.push(qId);
  } else if (!nextSeen.includes(qId)) {
    nextSeen.push(qId);
  }

  state.profile.quizProgress[scopeKey] = {
    lastIndex: qIdx,
    seenIds: nextSeen,
    round: nextRound,
    updatedAt: Date.now()
  };
}

// WeakMap cache eliminates repeated O(N) Map builds, filters, and regexes on every tap inside Quiz
const qBundleIndexCache = new WeakMap();
const periodOptionsCache = new Map();

function getQuizBundleIndex(qBundle) {
  if (!qBundle || !Array.isArray(qBundle.questions)) return null;
  let cached = qBundleIndexCache.get(qBundle);
  if (cached) return cached;

  const qs = qBundle.questions;
  const byId = new Map();
  const byChapter = new Map();
  for (let i = 0; i < qs.length; i += 1) {
    const q = qs[i];
    byId.set(q.q_id, q);
    let chArr = byChapter.get(q.chapter_id);
    if (!chArr) {
      chArr = [];
      byChapter.set(q.chapter_id, chArr);
    }
    chArr.push(q);
  }

  const ids = qBundle.orders?.exam_desc || [];
  const ordered = ids.length ? ids.map((id) => byId.get(id)).filter(Boolean) : qs;
  const examDescBase = ordered.length ? ordered : qs;
  const residency = [];
  const preInternship = [];
  const periodKeyByQidRes = new Map();
  const periodKeyByQidPre = new Map();
  for (let i = 0; i < examDescBase.length; i += 1) {
    const q = examDescBase[i];
    if (isResidencyQuestion(q)) {
      residency.push(q);
      periodKeyByQidRes.set(q.q_id, getQuestionExamPeriod(q, "residency").key);
    } else {
      preInternship.push(q);
      periodKeyByQidPre.set(q.q_id, getQuestionExamPeriod(q, "pre_internship").key);
    }
  }

  cached = { byId, byChapter, examDescBase, residency, preInternship, periodKeyByQidRes, periodKeyByQidPre };
  qBundleIndexCache.set(qBundle, cached);
  return cached;
}

function getExamGroupQuestions(qBundle, group, periodKey = "all") {
  const idx = getQuizBundleIndex(qBundle);
  if (!idx) return [];
  const groupList = group === "residency"
    ? idx.residency
    : (group === "pre_internship" ? idx.preInternship : idx.examDescBase);
  if (!periodKey || periodKey === "all") return groupList;
  const pMap = group === "residency" ? idx.periodKeyByQidRes : idx.periodKeyByQidPre;
  const filtered = groupList.filter((q) => (pMap.get(q.q_id) || getQuestionExamPeriod(q, group).key) === periodKey);
  return filtered.length ? filtered : groupList;
}

/* 5. Quiz 3-Branch Flow: Subject -> [فصل به فصل | طبق آزمون (دستیاری / پیش‌کارورزی) | مختلط] -> Questions */
function getActiveQuizQuestions(qBundle) {
  if (!qBundle || !Array.isArray(qBundle.questions)) return [];
  const idx = getQuizBundleIndex(qBundle);
  if (!idx) return [];
  if (state.quizMode === "chapter" && state.quizChapterId) {
    let chQs = idx.byChapter.get(state.quizChapterId) || [];
    // Pre-sorted slices from build-perf-indexes.mjs cost 0 CPU; offline questions.json fallback sorts identically
    if (qBundle.order_mode !== "guided_path" && chQs.length > 1) {
      const chartIdx = state.courseChartIndexCache.get(state.selectedQuizCourseId);
      const lessonOrder = (chartIdx?.lessons?.[state.quizChapterId] || []).map((row) => row[0]);
      const cacheKey = `${state.quizChapterId}:${lessonOrder.length}`;
      let perBundle = guidedChapterFallbackCache.get(qBundle);
      if (!perBundle) {
        perBundle = new Map();
        guidedChapterFallbackCache.set(qBundle, perBundle);
      }
      if (perBundle.has(cacheKey)) {
        chQs = perBundle.get(cacheKey);
      } else {
        chQs = orderChapterQuestionsGuided(chQs, lessonOrder, 3);
        perBundle.set(cacheKey, chQs);
      }
    }
    return state.quizLessonId ? chQs.filter((q) => q.lesson_id === state.quizLessonId) : chQs;
  }
  if (state.quizMode === "exam_desc") {
    return getExamGroupQuestions(qBundle, state.quizExamGroup, state.quizExamPeriod || "all");
  }
  if (state.quizMode === "mixed") {
    if (state.quizMixedIds.length !== qBundle.questions.length) {
      state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
    }
    const ordered = state.quizMixedIds.map((id) => idx.byId.get(id)).filter(Boolean);
    return ordered.length ? ordered : qBundle.questions;
  }
  return qBundle.questions;
}

function getScopedQuizBundle(courseId) {
  if (state.quizMode === "chapter" && state.quizChapterId) {
    const chBundle = state.courseChapterQuestionsCache.get(`${courseId}:${state.quizChapterId}`);
    if (chBundle) return chBundle;
  }
  return state.courseQuestionsCache.get(courseId) || null;
}

function getAnswersCountSig(answers) {
  let c = 0;
  if (answers) {
    for (const k in answers) {
      if (typeof answers[k]?.selectedIndex === "number") c += 1;
    }
  }
  return c;
}

function getCachedExamPeriodOptions(qBundle, group, answers) {
  const sig = `${state.selectedQuizCourseId}|${group}|${qBundle.questions.length}|${getAnswersCountSig(answers)}`;
  const hit = periodOptionsCache.get(sig);
  if (hit) return hit;
  if (periodOptionsCache.size > 16) periodOptionsCache.clear();
  const built = buildExamPeriodOptions(getExamGroupQuestions(qBundle, group, "all"), group, answers);
  periodOptionsCache.set(sig, built);
  return built;
}

function getExamGroupStats(list) {
  const answers = state.profile?.quizAnswers || {};
  const answered = list.filter((q) => typeof answers[q.q_id]?.selectedIndex === "number").length;
  return { total: list.length, answered };
}

export function renderQuizView() {
  // Stage 1: Subject picker (shows chapter count ONLY)
  if (!state.selectedQuizCourseId) {
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current" dir="ltr">Quiz</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title" dir="ltr">Quiz</h1>
        </div>
      </div>

      <div class="subject-grid">
        ${AVAILABLE_COURSES.map((course) => {
          const idx = state.courseIndexCache.get(course.id);
          const chCount = idx ? idx.total_chapters : 1;
          return `
            <div class="subject-card-shell">
              <button type="button" class="subject-card" data-select-quiz-course="${course.id}">
                <span class="subject-art">
                  <img src="${course.art}" alt="${escapeHtml(course.titleFa)}" width="88" height="88" loading="lazy" decoding="async" />
                </span>
                <span class="subject-name">${escapeHtml(course.titleFa)}</span>
                <span class="subject-count-pill"><bdi dir="ltr">${chCount}</bdi> فصل</span>
              </button>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  const courseMeta = AVAILABLE_COURSES.find((c) => c.id === state.selectedQuizCourseId) || AVAILABLE_COURSES[0];
  const courseIdx = state.courseIndexCache.get(courseMeta.id);

  // Stage 2: 3 Quiz Mode choices (فصل به فصل / طبق آزمون / مختلط)
  if (!state.quizMode) {
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizSubjects" dir="ltr">Quiz</button>
        <span>/</span>
        <span class="crumb-current">${escapeHtml(courseMeta.titleFa)}</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnBackQuizSubjectsTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <span class="header-mini-art"><img src="${courseMeta.art}" alt="" width="38" height="38" /></span>
          <h1 class="view-title">${escapeHtml(courseMeta.titleFa)}</h1>
        </div>
        <button type="button" class="chart-halo-btn" data-open-course-chart="${courseMeta.id}" aria-label="نمودار ${escapeHtml(courseMeta.titleFa)}" title="نمودار">
          <span class="ico-slot-sm" aria-hidden="true">${Ico("yieldChart")}</span>
        </button>
      </div>

      <div class="quiz-modes-grid">
        <button type="button" class="quiz-mode-card" data-pick-qmode="chapter">
          <span class="quiz-mode-ico" aria-hidden="true">${Ico("listOrdered")}</span>
          <h2 class="quiz-mode-title">فصل به فصل</h2>
        </button>

        <button type="button" class="quiz-mode-card" data-pick-qmode="exam_desc">
          <span class="quiz-mode-ico mode-exam" aria-hidden="true">${Ico("calendar")}</span>
          <h2 class="quiz-mode-title">طبق آزمون</h2>
        </button>

        <button type="button" class="quiz-mode-card" data-pick-qmode="mixed">
          <span class="quiz-mode-ico mode-mixed" aria-hidden="true">${Ico("shuffle")}</span>
          <h2 class="quiz-mode-title">مختلط</h2>
        </button>
      </div>
    `;
  }

  const qBundle = state.courseQuestionsCache.get(courseMeta.id);
  const chartIdx = state.courseChartIndexCache.get(courseMeta.id);
  const examIdx = state.courseExamIndexCache.get(courseMeta.id);

  // Stage 3a: Exam group picker inside "طبق آزمون" (EXACT answered/total from tiny exam_index.json!)
  if (state.quizMode === "exam_desc" && !state.quizExamGroup) {
    if (!examIdx && !qBundle && !chartIdx) return `<div class="card empty-state">در حال آماده‌سازی...</div>`;
    const answers = state.profile?.quizAnswers || {};
    const resStats = examIdx
      ? getExamGroupStatsFromIndex(examIdx, "residency", answers)
      : (qBundle ? getExamGroupStats(getExamGroupQuestions(qBundle, "residency")) : { total: chartIdx.resTotal || 0, answered: 0 });
    const preStats = examIdx
      ? getExamGroupStatsFromIndex(examIdx, "pre_internship", answers)
      : (qBundle ? getExamGroupStats(getExamGroupQuestions(qBundle, "pre_internship")) : { total: chartIdx.preTotal || 0, answered: 0 });
    const pct = (s) => (s.total ? Math.round((s.answered / s.total) * 100) : 0);

    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizSubjects" dir="ltr">Quiz</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizModes">${escapeHtml(courseMeta.titleFa)}</button>
        <span>/</span>
        <span class="crumb-current">طبق آزمون</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnBackQuizModesTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title">طبق آزمون · ${escapeHtml(courseMeta.titleFa)}</h1>
        </div>
      </div>

      <div class="quiz-exam-split-grid">
        <button type="button" class="quiz-mode-card quiz-exam-card" data-pick-exam-group="pre_internship">
          <span class="quiz-mode-ico" aria-hidden="true">${Ico("calendar")}</span>
          <h2 class="quiz-mode-title">پیش‌کارورزی</h2>
          <div class="quiz-exam-progress">
            <div class="progress-bar-wrap" style="height:5px;">
              <div class="progress-bar-fill" style="width:${pct(preStats)}%;"></div>
            </div>
            <span class="subject-count-pill"><bdi dir="ltr">${preStats.answered} / ${preStats.total}</bdi> تست</span>
          </div>
        </button>

        <button type="button" class="quiz-mode-card quiz-exam-card" data-pick-exam-group="residency">
          <span class="quiz-mode-ico mode-exam" aria-hidden="true">${Ico("stethoscope")}</span>
          <h2 class="quiz-mode-title">دستیاری</h2>
          <div class="quiz-exam-progress">
            <div class="progress-bar-wrap" style="height:5px;">
              <div class="progress-bar-fill" style="width:${pct(resStats)}%;background:var(--ochre);"></div>
            </div>
            <span class="subject-count-pill"><bdi dir="ltr">${resStats.answered} / ${resStats.total}</bdi> تست</span>
          </div>
        </button>
      </div>
    `;
  }

  // Stage 3b: Chapter picker inside "فصل به فصل" (O(N) once from tiny chart_index.json — NO full 6 MB download!)
  if (state.quizMode === "chapter" && !state.quizChapterId) {
    if (!qBundle && !chartIdx) return `<div class="card empty-state">در حال آماده‌سازی فصل‌ها...</div>`;
    const chapters = courseIdx?.chapters || [];
    const answers = state.profile.quizAnswers || {};
    const totalByCh = new Map();
    const ansByCh = new Map();
    if (chartIdx && Array.isArray(chartIdx.q)) {
      const chList = Array.isArray(chartIdx.chapters) ? chartIdx.chapters : [];
      for (let i = 0; i < chartIdx.q.length; i += 1) {
        const row = chartIdx.q[i];
        const chMeta = chList[row[1]];
        if (!chMeta) continue;
        const chId = chMeta[0];
        totalByCh.set(chId, (totalByCh.get(chId) || 0) + 1);
        if (typeof answers[row[0]]?.selectedIndex === "number") {
          ansByCh.set(chId, (ansByCh.get(chId) || 0) + 1);
        }
      }
    } else if (qBundle) {
      for (let i = 0; i < qBundle.questions.length; i += 1) {
        const q = qBundle.questions[i];
        totalByCh.set(q.chapter_id, (totalByCh.get(q.chapter_id) || 0) + 1);
        if (typeof answers[q.q_id]?.selectedIndex === "number") {
          ansByCh.set(q.chapter_id, (ansByCh.get(q.chapter_id) || 0) + 1);
        }
      }
    }
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizSubjects" dir="ltr">Quiz</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizModes">${escapeHtml(courseMeta.titleFa)}</button>
        <span>/</span>
        <span class="crumb-current">فصل به فصل</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnBackQuizModesTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title">فصل‌های ${escapeHtml(courseMeta.titleFa)}</h1>
        </div>
        <button type="button" class="chart-halo-btn" data-open-course-chart="${courseMeta.id}" aria-label="نمودار ${escapeHtml(courseMeta.titleFa)}" title="نمودار">
          <span class="ico-slot-sm" aria-hidden="true">${Ico("yieldChart")}</span>
        </button>
      </div>

      <div class="chapter-stations-list">
        ${chapters.map((unit, uIdx) => {
          const totalInCh = totalByCh.get(unit.unit_id) || 0;
          const answeredInCh = ansByCh.get(unit.unit_id) || 0;
          const fullDone = totalInCh > 0 && answeredInCh === totalInCh;
          const nodeState = fullDone ? "done" : (answeredInCh > 0 ? "current" : "untouched");
          const amoSvg = window.SH_ICONS
            ? window.SH_ICONS.buildAmorphousNodeHtml(unit.number + uIdx, courseMeta.art, courseMeta.accent, nodeState, `q_${courseMeta.id}_${unit.unit_id}`)
            : "";
          const cylSvg = window.SH_ICONS
            ? window.SH_ICONS.buildWaterCylinderHtml(totalInCh || 1, answeredInCh, answeredInCh > 0 && !fullDone, fullDone, courseMeta.accent, `q_${courseMeta.id}_${unit.unit_id}`)
            : "";

          return `
            <button type="button" class="unified-chapter-card" data-pick-qch="${unit.unit_id}">
              <div class="unified-chapter-start">
                <div class="unified-chapter-node">
                  <div class="amorphous-wrap">${amoSvg}</div>
                  ${cylSvg}
                </div>
                <div>
                  <div style="font-size:12px;color:var(--accent-text);font-weight:500;">فصل ${unit.number}</div>
                  <div class="unified-chapter-title">${escapeHtml(cleanTitle(unit.title_fa))}</div>
                  <div class="unified-chapter-meta"><bdi dir="ltr">${answeredInCh} / ${totalInCh}</bdi> تست</div>
                </div>
              </div>
              <span class="ico-slot-sm" style="color:var(--text-muted);" aria-hidden="true">${Ico("arrowLeft")}</span>
            </button>
          `;
        }).join("")}
      </div>
    `;
  }

  // Stage 4: Active Quiz Runner (O(1) lazy paging for exam/mixed modes + per-chapter slices!)
  const isPagedExamOrMixed = (state.quizMode === "exam_desc" || state.quizMode === "mixed") && Boolean(examIdx);
  const activeBundle = !isPagedExamOrMixed ? getScopedQuizBundle(courseMeta.id) : null;
  let listIds = [];
  let q = null;

  if (isPagedExamOrMixed) {
    listIds = getActiveQuizIdList(courseMeta.id);
    if (!listIds.length) return `<div class="card empty-state">هنوز تستی برای این بخش ثبت نشده است.</div>`;
    const safeIdx = Math.max(0, Math.min(state.quizIndex, listIds.length - 1));
    state.quizIndex = safeIdx;
    q = getQuestionById(courseMeta.id, listIds[safeIdx]);
    if (!q) {
      return `<div class="card empty-state">در حال دریافت سؤال...</div>`;
    }
    // Background prefetch of next question's page so paging never waits
    const nextLoc = safeIdx + 1 < listIds.length ? resolveQuestionLocation(courseMeta.id, listIds[safeIdx + 1]) : null;
    if (nextLoc) prefetchCourseExamPage(courseMeta.id, nextLoc.group, nextLoc.page);
    const curLoc = resolveQuestionLocation(courseMeta.id, q.q_id);
    if (curLoc && safeIdx % 40 >= 30) prefetchCourseExamPage(courseMeta.id, curLoc.group, curLoc.page + 1);
  } else {
    if (!activeBundle) return `<div class="card empty-state">در حال بارگذاری تست‌ها...</div>`;
    const fullList = getActiveQuizQuestions(activeBundle);
    if (!fullList.length) return `<div class="card empty-state">هنوز تستی برای این بخش ثبت نشده است.</div>`;
    const safeIdx = Math.max(0, Math.min(state.quizIndex, fullList.length - 1));
    state.quizIndex = safeIdx;
    q = fullList[safeIdx];
    listIds = fullList.map((it) => it.q_id);
  }

  const list = { length: listIds.length };
  const qIdx = state.quizIndex;
  const hasPick = state.quizCurrentPick && state.quizCurrentPick.qId === q.q_id && typeof state.quizCurrentPick.selected === "number";
  const selectedOpt = hasPick ? state.quizCurrentPick.selected : null;
  const isAnswered = hasPick;
  const isCorrectAns = isAnswered && selectedOpt === q.correct_index;
  const isBookmarked = Boolean(state.profile.savedQuestions?.[q.q_id]);
  const legacyAns = state.profile.quizAnswers?.[q.q_id];
  const qStat = state.profile.quizStats?.[q.q_id] || {
    ok: legacyAns && typeof legacyAns.selectedIndex === "number" && legacyAns.selectedIndex === q.correct_index ? 1 : (legacyAns?.correctEver ? 1 : 0),
    err: legacyAns && typeof legacyAns.selectedIndex === "number" && legacyAns.selectedIndex !== q.correct_index ? 1 : 0
  };
  const examGroupLabel = state.quizExamGroup === "residency" ? "دستیاری" : "پیش‌کارورزی";
  const lessonFilterMeta = state.quizLessonId
    ? (() => {
        const chData = state.courseChapterCache.get(`${courseMeta.id}:${state.quizChapterId}`);
        const found = (chData?.comprehensive_lessons || chData?.micro_lessons || []).find((l) => l.lesson_id === state.quizLessonId);
        return found ? cleanTitle(found.title) : "مبحث انتخاب‌شده";
      })()
    : null;
  const modeLabel = state.quizMode === "exam_desc"
    ? examGroupLabel
    : (state.quizMode === "mixed" ? "مختلط" : (lessonFilterMeta || "فصل به فصل"));
  const backBtnId = state.quizMode === "chapter"
    ? "btnBackQuizChapters"
    : (state.quizMode === "exam_desc" ? "btnBackExamGroups" : "btnBackQuizModesTop");

  const isExamMode = state.quizMode === "exam_desc" && Boolean(state.quizExamGroup);
  const periodOptions = isExamMode
    ? (examIdx
      ? buildPeriodOptionsFromIndex(examIdx, state.quizExamGroup, state.profile?.quizAnswers || {})
      : getCachedExamPeriodOptions(activeBundle, state.quizExamGroup, state.profile?.quizAnswers || {}))
    : [];
  const activePeriodOpt = isExamMode
    ? (periodOptions.find((x) => x.key === state.quizExamPeriod) || periodOptions[0])
    : null;
  if (isExamMode && activePeriodOpt && state.quizExamPeriod !== activePeriodOpt.key) {
    state.quizExamPeriod = activePeriodOpt.key;
  }

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pPage = Math.max(0, Math.min(state.quizPalettePage, totalPages - 1));
  state.quizPalettePage = pPage;
  const pageStart = pPage * PAGE_SIZE;
  const pageSlice = listIds.slice(pageStart, pageStart + PAGE_SIZE);

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackQuizSubjects" dir="ltr">Quiz</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackQuizModes">${escapeHtml(courseMeta.titleFa)}</button>
      ${state.quizMode === "exam_desc" ? `
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackExamGroupsCrumb">طبق آزمون</button>
      ` : ""}
      <span>/</span>
      <span class="crumb-current">${modeLabel}</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="${backBtnId}">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title">${modeLabel} · ${escapeHtml(courseMeta.titleFa)}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${state.quizMode === "mixed" ? `<button type="button" class="btn btn-sm" id="btnReshuffleQuiz"><span class="ico-slot-xs" aria-hidden="true">${Ico("shuffle")}</span><span>چینش دوباره</span></button>` : ""}
      </div>
    </div>

    <div class="quiz-palette-bar">
      <div class="quiz-palette-actions">
        <button type="button" class="btn-palette-toggle ${state.quizPaletteOpen ? "is-open" : ""}" id="btnToggleQuizPalette" aria-expanded="${state.quizPaletteOpen}">
          <img src="icons/sections/quiz_list.svg" alt="" width="18" height="18" />
          <span>${state.quizPaletteOpen ? "بستن لیست تست‌ها" : "لیست تست‌ها"}</span>
        </button>
        ${isExamMode && periodOptions.length > 1 ? `
          <button type="button" class="btn-period-toggle ${state.quizPeriodOpen ? "is-open" : ""} ${activePeriodOpt && activePeriodOpt.key !== "all" ? "is-filtered" : ""}" id="btnToggleQuizPeriod" aria-expanded="${state.quizPeriodOpen}" title="انتخاب دوره آزمون">
            <img src="${SECTION_ART.quizExamFilter}" alt="" width="18" height="18" />
            <span class="btn-period-label">${activePeriodOpt && activePeriodOpt.key !== "all" ? escapeHtml(activePeriodOpt.label) : "دوره آزمون"}</span>
          </button>
        ` : ""}
      </div>
      <span class="pill-sm"><bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi></span>
    </div>

    ${isExamMode && state.quizPeriodOpen && periodOptions.length > 1 ? `
      <div class="quiz-period-drawer" id="quizPeriodDrawer">
        <div class="quiz-palette-head">
          <div class="quiz-period-head-title">
            <img src="${SECTION_ART.quizExamFilter}" alt="" width="18" height="18" />
            <span>دوره‌های ${examGroupLabel}</span>
            <span class="pill-sm"><bdi dir="ltr">${periodOptions.length - 1}</bdi></span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btnCloseQuizPeriod"><span class="ico-slot-xs" aria-hidden="true">${Ico("close")}</span><span>بستن</span></button>
        </div>
        <div class="quiz-period-grid">
          ${periodOptions.map((opt) => {
            const isSel = activePeriodOpt && opt.key === activePeriodOpt.key;
            const isDone = opt.count > 0 && opt.answered >= opt.count;
            const isOther = opt.key === "other";
            const isBoard = opt.key === "board";
            const isAll = opt.key === "all";
            return `
              <button type="button" class="quiz-period-chip ${isSel ? "is-active" : ""} ${isDone ? "is-done" : ""} ${isOther ? "is-other" : ""} ${isBoard ? "is-board" : ""} ${isAll ? "is-all" : ""}" data-pick-exam-period="${escapeHtml(opt.key)}">
                <span class="quiz-period-name">${escapeHtml(opt.label)}</span>
                <span class="quiz-period-count"><bdi dir="ltr">${opt.answered}/${opt.count}</bdi></span>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    ` : ""}

    ${state.quizPaletteOpen ? `
      <div class="quiz-palette-drawer" id="quizPaletteDrawer">
        <div class="quiz-palette-head">
          <form class="quiz-goto-form" id="quizGotoForm">
            <label class="setting-label" for="quizGotoInput" style="font-size:12px;">برو به</label>
            <input class="quiz-goto-input" id="quizGotoInput" type="number" min="1" max="${list.length}" inputmode="numeric" placeholder="${qIdx + 1}" />
            <button type="submit" class="btn btn-primary btn-sm">برو</button>
          </form>
          <button type="button" class="btn btn-ghost btn-sm" id="btnCloseQuizPalette"><span class="ico-slot-xs" aria-hidden="true">${Ico("close")}</span><span>بستن</span></button>
        </div>
        <div class="quiz-palette-grid">
          ${pageSlice.map((qidItem, localI) => {
            const idx = pageStart + localI;
            const st = state.profile.quizStats?.[qidItem];
            const cls = idx === qIdx ? "current" : (st && st.ok > 0 && st.ok >= (st.err || 0) ? "q-ok" : (st && st.err > 0 ? "q-bad" : ""));
            return `<button type="button" class="q-num-pill ${cls}" data-q-jump="${idx}">${idx + 1}</button>`;
          }).join("")}
        </div>
        <div class="quiz-palette-pager">
          <button type="button" class="btn btn-sm" id="btnPalettePrev" ${pPage > 0 ? "" : "disabled"}>صفحه قبل</button>
          <span class="pill-sm"><bdi dir="ltr">${pPage + 1} / ${totalPages}</bdi></span>
          <button type="button" class="btn btn-sm" id="btnPaletteNext" ${pPage < totalPages - 1 ? "" : "disabled"}>صفحه بعد</button>
        </div>
      </div>
    ` : ""}

    <article class="card quiz-card" id="activeQuizCard">
      <div class="quiz-meta-row">
        <div class="quiz-badges">
          <span class="exam-badge">${escapeHtml(q.exam_label || q.exam_type || "آزمون")}</span>
        </div>
        <div class="quiz-head-tools">
          <span class="quiz-stat-pill is-ok" title="دفعات پاسخ صحیح">
            <img src="icons/sections/quiz_ok.svg" alt="" width="16" height="16" />
            <bdi dir="ltr">${qStat.ok || 0}</bdi>
          </span>
          <span class="quiz-stat-pill is-err" title="دفعات پاسخ غلط">
            <img src="icons/sections/quiz_err.svg" alt="" width="16" height="16" />
            <bdi dir="ltr">${qStat.err || 0}</bdi>
          </span>
          <button type="button" class="quiz-info-btn ${state.quizShowMeta ? "active" : ""}" id="btnToggleQuizMeta" title="نمایش مبحث و فصل" aria-label="نمایش مبحث و فصل" aria-expanded="${state.quizShowMeta}">
            <img src="icons/sections/quiz_info.svg" alt="" width="18" height="18" />
          </button>
          <button type="button" class="icon-btn ${isBookmarked ? "has-data" : ""}" id="btnToggleBookmarkQ" data-qid="${q.q_id}" title="${isBookmarked ? "حذف نشانک تست" : "نشان‌دار کردن تست"}" aria-label="${isBookmarked ? "حذف نشانک تست" : "نشان‌دار کردن تست"}">
            <span class="icon-swap ico-slot-sm" id="bookmarkQIcon" aria-hidden="true">${Ico(isBookmarked ? "bookmarkFilled" : "bookmark")}</span>
          </button>
        </div>
      </div>

      ${state.quizShowMeta ? `
        <div class="quiz-extra-tags">
          ${q.chapter_id ? `<span class="tag-chip">فصل ${escapeHtml(String(q.chapter_id).replace(/^ch_0*/, ""))}</span>` : ""}
          ${(q.topic_tags || []).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join("")}
        </div>
      ` : ""}

      ${renderReferenceWarningHtml(q)}

      <div class="quiz-stem">${formatInline(q.stem)}</div>
      ${(() => {
        const extraImgs = [];
        if (typeof q.image === "string" && q.image.trim()) extraImgs.push(q.image.trim());
        if (typeof q.image_url === "string" && q.image_url.trim()) extraImgs.push(q.image_url.trim());
        if (Array.isArray(q.images)) {
          for (const it of q.images) {
            if (typeof it === "string" && it.trim()) extraImgs.push(it.trim());
            else if (it && typeof it.url === "string" && it.url.trim()) extraImgs.push(it.url.trim());
          }
        }
        if (!extraImgs.length) return "";
        return `<div class="quiz-stem-figures ${extraImgs.length > 1 ? "is-multi" : ""}">${extraImgs.map((u) => {
          const cleanUrl = escapeHtml(u.replace(/"/g, "%22"));
          return `<figure class="figure-frame"><img src="${cleanUrl}" alt="تصویر سؤال" loading="lazy" decoding="async" draggable="false" data-zoom="${cleanUrl}" /><div class="figure-zoom-hint">برای بزرگنمایی کلیک کنید</div></figure>`;
        }).join("")}</div>`;
      })()}

      <div class="quiz-options">
        ${(q.options || []).map((optText, optIdx) => {
          let cls = "";
          let statusIcon = "";
          if (isAnswered) {
            if (optIdx === q.correct_index) { cls = "opt-correct"; statusIcon = Ico("checkCircle"); }
            else if (optIdx === selectedOpt) { cls = "opt-wrong"; statusIcon = Ico("xCircle"); }
          }
          return `
            <button type="button" class="quiz-opt-btn ${cls}" data-q-opt="${optIdx}" ${isAnswered ? "disabled" : ""}>
              <span class="quiz-opt-key">${OPT_KEYS_FA[optIdx] || optIdx + 1}</span>
              <span>${formatInline(optText)}</span>
              ${statusIcon ? `<span class="quiz-opt-status ico-slot-sm" aria-hidden="true">${statusIcon}</span>` : ""}
            </button>
          `;
        }).join("")}
      </div>

      ${isAnswered ? `
        <div class="quiz-explanation-box ${isCorrectAns ? "is-correct" : "is-wrong"}">
          <div class="quiz-exp-banner">
            <span class="quiz-exp-banner-lead">
              <span class="ico-slot-sm" aria-hidden="true">${Ico(isCorrectAns ? "checkCircle" : "xCircle")}</span>
              <span>${isCorrectAns ? "پاسخ صحیح" : `پاسخ نادرست · گزینه صحیح: ${OPT_KEYS_FA[q.correct_index]}`}</span>
            </span>
            ${hasReferenceMismatch(q)
              ? `<span class="quiz-exp-ref-pill is-warn">عدم تطابق با رفرنس</span>`
              : (q.reference_verified ? `<span class="quiz-exp-ref-pill">تطبیق‌شده با رفرنس</span>` : "")}
          </div>
          <div class="quiz-exp-content" id="quizExpContent">
            ${renderRichExplanation(q.explanation_fa || q.explanation_core || "", q)}
          </div>
          <div class="quiz-jump-bar">
            <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|comprehensive">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("comprehensive")}</span>
              <span>مرور <bdi dir="ltr">Deep</bdi></span>
            </button>
            <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|micro">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("micro")}</span>
              <span>مرور <bdi dir="ltr">Flash</bdi></span>
            </button>
          </div>
        </div>
      ` : ""}

      ${(() => {
        const isLastQ = qIdx >= list.length - 1;
        if (!isLastQ) {
          return `
            <div class="quiz-nav-strip">
              <button type="button" class="btn nav-action-btn btn-prev-red" id="btnQuizPrev" ${qIdx > 0 ? "" : "disabled"}>قبلی</button>
              <div class="quiz-progress-nums"><bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi></div>
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnQuizNext">بعدی</button>
            </div>
          `;
        }
        const nextCh = state.quizMode === "chapter"
          ? getNextQuizChapterMeta(courseMeta.id, state.quizChapterId)
          : null;
        return `
          <div class="quiz-nav-strip is-end-actions">
            <button type="button" class="btn nav-action-btn btn-prev-red" id="btnQuizPrev" ${qIdx > 0 ? "" : "disabled"}>قبلی</button>
            <div class="quiz-progress-nums"><bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi></div>
            <div class="quiz-nav-end-actions">
              ${nextCh ? `<button type="button" class="btn nav-action-btn btn-next-green btn-nav-compact" id="btnQuizNextChapter" data-next-qch="${escapeHtml(nextCh.unit_id)}" title="فصل ${nextCh.number}: ${escapeHtml(cleanTitle(nextCh.title_fa))}">فصل بعدی</button>` : ""}
              <button type="button" class="btn nav-action-btn btn-nav-list btn-nav-compact" id="btnQuizEndList">فهرست</button>
            </div>
          </div>
        `;
      })()}
    </article>
  `;
}


export function bindQuizEvents() {
  bindChartTriggerButtons(document);
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  ["btnBackQuizSubjects", "btnBackQuizSubjectsTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.selectedQuizCourseId = null; state.quizMode = null; state.quizExamGroup = null; state.quizExamPeriod = "all"; state.quizPeriodOpen = false; state.quizChapterId = null; state.quizLessonId = null; hooks.render(true, true); };
  });
  ["btnBackQuizModes", "btnBackQuizModesTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.quizMode = null; state.quizExamGroup = null; state.quizExamPeriod = "all"; state.quizPeriodOpen = false; state.quizChapterId = null; state.quizLessonId = null; state.quizIndex = 0; hooks.render(true, true); };
  });
  ["btnBackExamGroups", "btnBackExamGroupsCrumb"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.quizExamGroup = null; state.quizExamPeriod = "all"; state.quizPeriodOpen = false; state.quizLessonId = null; state.quizIndex = 0; state.quizCurrentPick = null; hooks.render(true, true); };
  });
  const backQCh = document.getElementById("btnBackQuizChapters");
  if (backQCh) backQCh.onclick = () => { state.quizChapterId = null; state.quizLessonId = null; state.quizIndex = 0; state.quizCurrentPick = null; hooks.render(true, true); };

  document.querySelectorAll("[data-select-quiz-course]").forEach((card) => {
    card.onclick = () => {
      const cId = card.dataset.selectQuizCourse;
      state.selectedQuizCourseId = cId;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizExamPeriod = "all";
      state.quizPeriodOpen = false;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      // Silently warm tiny chart_index.json & exam_index.json (~15 KB gz total)
      fetchCourseChartIndex(cId).catch(() => {});
      fetchCourseExamIndex(cId).catch(() => {});
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-qmode]").forEach((card) => {
    card.onclick = async () => {
      const mode = card.dataset.pickQmode;
      const cId = state.selectedQuizCourseId;
      state.quizMode = mode;
      state.quizExamGroup = null;
      state.quizExamPeriod = "all";
      state.quizPeriodOpen = false;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;

      if (mode === "chapter") {
        if (!state.courseChartIndexCache.has(cId) && !state.courseQuestionsCache.has(cId)) {
          showScreenLoader("در حال آماده‌سازی فصل‌ها...");
          await fetchCourseChartIndex(cId);
        }
        state.quizIndex = 0;
        hooks.render(true, true);
        return;
      }

      if (mode === "exam_desc") {
        if (!state.courseExamIndexCache.has(cId) && !state.courseQuestionsCache.has(cId)) {
          showScreenLoader("در حال آماده‌سازی...");
          await fetchCourseExamIndex(cId);
        }
        state.quizIndex = 0;
        hooks.render(true, true);
        return;
      }

      // Mixed mode: O(1) via exam_index.json + single 40-Q page (no 6 MB download!)
      let examIdx = state.courseExamIndexCache.get(cId);
      if (!examIdx && !state.courseQuestionsCache.has(cId)) {
        showScreenLoader("در حال آماده‌سازی تست‌ها...");
        examIdx = await fetchCourseExamIndex(cId);
      }
      if (examIdx) {
        const lookup = getExamIndexLookup(examIdx);
        state.quizMixedIds = shuffleArray([...lookup.allIds]);
        const targetIdx = getNextUnansweredFromIds(state.quizMixedIds, `mixed:${cId}`);
        state.quizIndex = targetIdx;
        state.quizPalettePage = Math.floor(targetIdx / 20);
        const loc = lookup.qLoc.get(state.quizMixedIds[targetIdx]);
        if (loc && !getQuestionById(cId, state.quizMixedIds[targetIdx])) {
          showScreenLoader("در حال دریافت سؤال...");
          await fetchCourseExamPage(cId, loc.group, loc.page);
        }
        hooks.render(true, true);
        return;
      }

      // Fallback to full questions.json if exam_index unavailable
      if (!state.courseQuestionsCache.has(cId)) showScreenLoader("در حال آماده‌سازی تست‌ها...");
      const qBundle = await fetchCourseQuestions(cId);
      if (mode === "mixed" && qBundle) {
        state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        const list = getActiveQuizQuestions(qBundle);
        state.quizIndex = getNextUnansweredIndex(list, `mixed:${cId}`);
        state.quizPalettePage = Math.floor(state.quizIndex / 20);
      } else {
        state.quizIndex = 0;
      }
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-exam-group]").forEach((card) => {
    card.onclick = async () => {
      const group = card.dataset.pickExamGroup;
      const cId = state.selectedQuizCourseId;
      state.quizExamGroup = group;
      state.quizExamPeriod = "all";
      state.quizPeriodOpen = false;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;

      let examIdx = state.courseExamIndexCache.get(cId);
      if (!examIdx && !state.courseQuestionsCache.has(cId)) {
        examIdx = await fetchCourseExamIndex(cId);
      }
      if (examIdx) {
        const entries = getExamGroupEntriesFromIndex(examIdx, group, "all");
        const ids = entries.map((e) => e.q_id);
        const targetIdx = getNextUnansweredFromIds(ids, `exam:${cId}:${group}`);
        state.quizIndex = targetIdx;
        state.quizPalettePage = Math.floor(targetIdx / 20);
        const targetEntry = entries[targetIdx];
        if (targetEntry && !getQuestionById(cId, targetEntry.q_id)) {
          showScreenLoader("در حال دریافت تست‌ها...");
          await fetchCourseExamPage(cId, group, targetEntry.origPage);
        }
        hooks.render(true, true);
        return;
      }

      if (!state.courseQuestionsCache.has(cId)) showScreenLoader("در حال دریافت تست‌ها...");
      const qBundle = await fetchCourseQuestions(cId);
      const list = getExamGroupQuestions(qBundle, group, "all");
      state.quizIndex = getNextUnansweredIndex(list, `exam:${cId}:${group}`);
      state.quizPalettePage = Math.floor(state.quizIndex / 20);
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-qch]").forEach((card) => {
    const chId = card.dataset.pickQch;
    const cId = state.selectedQuizCourseId;
    // Prefetch chapter slice on hover/touch so opening feels instantaneous
    card.addEventListener("pointerenter", () => prefetchCourseChapterQuestions(cId, chId), { passive: true });
    card.addEventListener("touchstart", () => prefetchCourseChapterQuestions(cId, chId), { passive: true });
    card.onclick = async () => {
      const cachedSlice = state.courseChapterQuestionsCache.get(`${cId}:${chId}`);
      if (!cachedSlice && !state.courseQuestionsCache.has(cId)) {
        showScreenLoader("در حال دریافت تست‌های فصل...");
      }
      const chBundle = await fetchCourseChapterQuestions(cId, chId);
      state.quizChapterId = chId;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      const list = chBundle?.questions || [];
      state.quizIndex = getNextUnansweredIndex(list, `chapter:${cId}:${chId}`);
      state.quizPalettePage = Math.floor(state.quizIndex / 20);
      hooks.render(true, true);
    };
  });

  if (
    !state.selectedQuizCourseId ||
    !state.quizMode ||
    (state.quizMode === "chapter" && !state.quizChapterId) ||
    (state.quizMode === "exam_desc" && !state.quizExamGroup)
  ) return;

  const cIdActive = state.selectedQuizCourseId;
  const examIdxActive = state.courseExamIndexCache.get(cIdActive);
  const isPagedExamOrMixed = (state.quizMode === "exam_desc" || state.quizMode === "mixed") && Boolean(examIdxActive);
  const qBundle = !isPagedExamOrMixed ? getScopedQuizBundle(cIdActive) : null;
  if (!isPagedExamOrMixed && !qBundle) return;

  const listIds = isPagedExamOrMixed
    ? getActiveQuizIdList(cIdActive)
    : getActiveQuizQuestions(qBundle).map((it) => it.q_id);
  const list = { length: listIds.length };
  const currentQId = listIds[state.quizIndex];
  const currentQ = isPagedExamOrMixed
    ? getQuestionById(cIdActive, currentQId)
    : getActiveQuizQuestions(qBundle)[state.quizIndex];
  const scopeKey = getQuizScopeKey();

  const navigateToQuizIndex = async (targetIdx, scrollTop = true, pushHist = true) => {
    const clamped = Math.max(0, Math.min(targetIdx, listIds.length - 1));
    state.quizIndex = clamped;
    state.quizPalettePage = Math.floor(clamped / 20);
    state.quizCurrentPick = null;
    if (isPagedExamOrMixed) {
      const targetQid = listIds[clamped];
      if (!getQuestionById(cIdActive, targetQid)) {
        const loc = resolveQuestionLocation(cIdActive, targetQid);
        if (loc) await fetchCourseExamPage(cIdActive, loc.group, loc.page);
      }
    }
    hooks.render(scrollTop, pushHist);
  };

  // Lock native browser text selection / Chrome tap-to-search across the quiz card
  const quizCard = document.getElementById("activeQuizCard");
  if (quizCard) {
    ["copy", "cut", "contextmenu", "selectstart"].forEach((evt) => {
      quizCard.addEventListener(evt, (e) => {
        const tag = e.target?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        e.preventDefault();
      });
    });
  }

  const reshuffleBtn = document.getElementById("btnReshuffleQuiz");
  if (reshuffleBtn && (qBundle || examIdxActive)) {
    reshuffleBtn.onclick = async () => {
      const allIds = isPagedExamOrMixed
        ? [...(getExamIndexLookup(examIdxActive)?.allIds || [])]
        : qBundle.questions.map((q) => q.q_id);
      state.quizMixedIds = shuffleArray(allIds);
      state.quizIndex = 0;
      state.quizPalettePage = 0;
      state.quizCurrentPick = null;
      if (isPagedExamOrMixed && state.quizMixedIds.length) {
        const firstId = state.quizMixedIds[0];
        if (!getQuestionById(cIdActive, firstId)) {
          const loc = resolveQuestionLocation(cIdActive, firstId);
          if (loc) await fetchCourseExamPage(cIdActive, loc.group, loc.page);
        }
      }
      hooks.render(false, true);
    };
  }

  const palToggle = document.getElementById("btnToggleQuizPalette");
  if (palToggle) {
    palToggle.onclick = () => {
      state.quizPaletteOpen = !state.quizPaletteOpen;
      if (state.quizPaletteOpen) {
        state.quizPeriodOpen = false;
        state.quizPalettePage = Math.floor(state.quizIndex / 20);
      }
      hooks.render(false, false);
    };
  }
  const palClose = document.getElementById("btnCloseQuizPalette");
  if (palClose) palClose.onclick = () => { state.quizPaletteOpen = false; hooks.render(false, false); };

  const periodToggle = document.getElementById("btnToggleQuizPeriod");
  if (periodToggle) {
    periodToggle.onclick = () => {
      state.quizPeriodOpen = !state.quizPeriodOpen;
      if (state.quizPeriodOpen) state.quizPaletteOpen = false;
      hooks.render(false, false);
    };
  }
  const periodClose = document.getElementById("btnCloseQuizPeriod");
  if (periodClose) periodClose.onclick = () => { state.quizPeriodOpen = false; hooks.render(false, false); };

  document.querySelectorAll("[data-pick-exam-period]").forEach((chip) => {
    chip.onclick = async () => {
      const periodKey = chip.dataset.pickExamPeriod || "all";
      state.quizExamPeriod = periodKey;
      state.quizPeriodOpen = false;
      state.quizPaletteOpen = false;
      state.quizCurrentPick = null;
      const nextScope = periodKey !== "all"
        ? `exam:${cIdActive}:${state.quizExamGroup}:${periodKey}`
        : `exam:${cIdActive}:${state.quizExamGroup}`;
      if (isPagedExamOrMixed) {
        const entries = getExamGroupEntriesFromIndex(examIdxActive, state.quizExamGroup, periodKey);
        const ids = entries.map((e) => e.q_id);
        const targetIdx = getNextUnansweredFromIds(ids, nextScope);
        state.quizIndex = targetIdx;
        state.quizPalettePage = Math.floor(targetIdx / 20);
        const targetEntry = entries[targetIdx];
        if (targetEntry && !getQuestionById(cIdActive, targetEntry.q_id)) {
          await fetchCourseExamPage(cIdActive, state.quizExamGroup, targetEntry.origPage);
        }
      } else {
        const nextList = getExamGroupQuestions(qBundle, state.quizExamGroup, periodKey);
        state.quizIndex = getNextUnansweredIndex(nextList, nextScope);
        state.quizPalettePage = Math.floor(state.quizIndex / 20);
      }
      hooks.render(true, true);
    };
  });

  const palPrev = document.getElementById("btnPalettePrev");
  const palNext = document.getElementById("btnPaletteNext");
  if (palPrev) palPrev.onclick = () => { if (state.quizPalettePage > 0) { state.quizPalettePage--; hooks.render(false, false); } };
  if (palNext) palNext.onclick = () => { state.quizPalettePage++; hooks.render(false, false); };

  const gotoForm = document.getElementById("quizGotoForm");
  if (gotoForm) {
    gotoForm.onsubmit = (e) => {
      e.preventDefault();
      const inp = document.getElementById("quizGotoInput");
      const num = parseInt(inp?.value || "", 10);
      if (!Number.isNaN(num) && num >= 1 && num <= list.length) {
        state.quizPaletteOpen = false;
        navigateToQuizIndex(num - 1, true, true);
      } else {
        showToast(`عدد بین ۱ تا ${list.length} وارد کنید`);
      }
    };
  }

  document.querySelectorAll("[data-q-jump]").forEach((pill) => {
    pill.onclick = () => {
      state.quizPaletteOpen = false;
      navigateToQuizIndex(Number(pill.dataset.qJump || 0), true, true);
    };
  });

  const toggleMeta = document.getElementById("btnToggleQuizMeta");
  if (toggleMeta) {
    toggleMeta.onclick = () => {
      state.quizShowMeta = !state.quizShowMeta;
      hooks.render(false, false);
    };
  }

  document.querySelectorAll("[data-q-opt]").forEach((btn) => {
    btn.onclick = async () => {
      if (!currentQ) return;
      const selected = Number(btn.dataset.qOpt);
      const isCorrect = selected === currentQ.correct_index;
      state.quizCurrentPick = { qId: currentQ.q_id, selected };

      if (!state.profile.quizStats) state.profile.quizStats = {};
      const st = state.profile.quizStats[currentQ.q_id] || { ok: 0, err: 0, lastAt: 0 };
      if (isCorrect) st.ok = (st.ok || 0) + 1;
      else st.err = (st.err || 0) + 1;
      st.lastAt = Date.now();
      state.profile.quizStats[currentQ.q_id] = st;

      const prev = state.profile.quizAnswers?.[currentQ.q_id];
      const firstCorrect = isCorrect && !(prev && prev.correctEver);
      state.profile.quizAnswers[currentQ.q_id] = {
        selectedIndex: selected,
        correctEver: Boolean(isCorrect || (prev && prev.correctEver)),
        answeredAt: Date.now()
      };
      recordQuizScopeProgress(scopeKey, listIds, state.quizIndex, currentQ.q_id);
      recordDailyActivity(state.profile, { questions: 1, puzzles: firstCorrect ? PUZZLES_COMPLETE : 0 });
      touchStreak();
      if (firstCorrect) {
        state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
        showToast(`+${PUZZLES_COMPLETE} امتیاز`);
      }
      await saveAndSync(state.profile);
      hooks.render(false, false);
    };
  });

  // Double-click / double-tap highlight inside Quiz Explanation -> saves snippet into Bank
  const expEl = document.getElementById("quizExpContent");
  if (expEl && currentQ) {
    const saveExpChunk = async (chunkEl) => {
      if (!chunkEl) return;
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      const cid = chunkEl.dataset.chunkId;
      const cText = chunkEl.dataset.chunkText || chunkEl.textContent.trim();
      if (state.profile.savedChunks[cid]) {
        delete state.profile.savedChunks[cid];
        state.profile.deletedChunks[cid] = Date.now();
        chunkEl.classList.remove("saved");
        showToast("از Bank حذف شد");
      } else {
        delete state.profile.deletedChunks[cid];
        const courseMeta = AVAILABLE_COURSES.find((c) => c.id === currentQ.course_id);
        const chNum = parseInt(String(currentQ.chapter_id || "").replace(/\D+/g, ""), 10) || 1;
        const courseIdx = state.courseIndexCache.get(currentQ.course_id);
        const chMeta = courseIdx?.chapters?.find((x) => x.unit_id === currentQ.chapter_id);
        state.profile.savedChunks[cid] = {
          id: cid,
          text: cText,
          sourceType: "course",
          courseId: currentQ.course_id || "psychiatry",
          unitId: currentQ.chapter_id || "ch_001",
          lessonMode: "comprehensive",
          rawLessonId: currentQ.lesson_id || null,
          partId: currentQ.course_id || "psychiatry",
          partTitle: courseMeta?.titleFa || "روانپزشکی",
          chapterId: currentQ.chapter_id || "ch_001",
          chapterNum: chNum,
          chapterTitle: chMeta?.title_fa || "",
          microId: currentQ.lesson_id || "",
          microTitle: "",
          slideIdx: 0,
          savedAt: Date.now()
        };
        chunkEl.classList.add("saved");
        showToast("در Bank ذخیره شد");
      }
      await saveAndSync(state.profile);
    };
    ["copy", "cut", "contextmenu", "selectstart"].forEach((evt) => {
      expEl.addEventListener(evt, (e) => e.preventDefault());
    });
    expEl.ondblclick = (e) => {
      const chunkEl = e.target.closest(".info-chunk");
      if (chunkEl) saveExpChunk(chunkEl);
    };
    let lt = 0; let lc = "";
    expEl.addEventListener("touchstart", (e) => {
      if (e.target.closest(".figure-frame, img")) return;
      const chunkEl = e.target.closest(".info-chunk");
      if (!chunkEl) return;
      const now = Date.now(); const cid = chunkEl.dataset.chunkId;
      if (cid === lc && now - lt < 360) {
        e.preventDefault();
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();
        lt = 0; lc = "";
        saveExpChunk(chunkEl);
      } else {
        lt = now; lc = cid;
      }
    }, { passive: false });
  }

  const bmBtn = document.getElementById("btnToggleBookmarkQ");
  if (bmBtn && currentQ) {
    bmBtn.onclick = async () => {
      const qid = currentQ.q_id;
      const iconSlot = document.getElementById("bookmarkQIcon");
      if (state.profile.savedQuestions[qid]) {
        delete state.profile.savedQuestions[qid];
        state.profile.deletedQuestions[qid] = Date.now();
        bmBtn.classList.remove("has-data");
        triggerIconSwap(iconSlot, Ico("bookmark"));
        playBookmarkLiquid(iconSlot, false);
        showToast("از Bank حذف شد");
      } else {
        delete state.profile.deletedQuestions[qid];
        state.profile.savedQuestions[qid] = {
          q_id: qid,
          course_id: currentQ.course_id,
          chapter_id: currentQ.chapter_id,
          lesson_id: currentQ.lesson_id,
          exam_label: currentQ.exam_label,
          topic_tags: currentQ.topic_tags || [],
          stem: currentQ.stem,
          options: currentQ.options,
          correct_index: currentQ.correct_index,
          savedAt: Date.now()
        };
        bmBtn.classList.add("has-data");
        triggerIconSwap(iconSlot, Ico("bookmarkFilled"));
        playBookmarkLiquid(iconSlot, true);
        showToast("در Bank ذخیره شد");
      }
      await saveAndSync(state.profile);
    };
  }

  document.querySelectorAll("[data-jump-q-lesson]").forEach((btn) => {
    btn.onclick = () => {
      const [cId, unitId, lessonId, mode] = btn.dataset.jumpQLesson.split("|");
      const jumpHint = buildQuestionJumpHint(currentQ);
      openCourseLessonById(cId, unitId, lessonId, mode, 0, jumpHint);
    };
  });

  const prevBtn = document.getElementById("btnQuizPrev");
  const nextBtn = document.getElementById("btnQuizNext");
  const nextChBtn = document.getElementById("btnQuizNextChapter");
  const endListBtn = document.getElementById("btnQuizEndList");
  if (prevBtn) prevBtn.onclick = () => { if (state.quizIndex > 0) navigateToQuizIndex(state.quizIndex - 1, true, true); };
  if (nextBtn) nextBtn.onclick = () => { if (state.quizIndex < list.length - 1) navigateToQuizIndex(state.quizIndex + 1, true, true); };
  if (nextChBtn) {
    const targetChId = nextChBtn.dataset.nextQch;
    nextChBtn.addEventListener("pointerenter", () => prefetchCourseChapterQuestions(cIdActive, targetChId), { passive: true });
    nextChBtn.onclick = async () => {
      if (!targetChId) return;
      const cachedSlice = state.courseChapterQuestionsCache.get(`${cIdActive}:${targetChId}`);
      if (!cachedSlice && !state.courseQuestionsCache.has(cIdActive)) {
        showScreenLoader("در حال دریافت تست‌های فصل بعدی...");
      }
      const chBundle = await fetchCourseChapterQuestions(cIdActive, targetChId);
      state.quizChapterId = targetChId;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      const chList = chBundle?.questions || [];
      state.quizIndex = getNextUnansweredIndex(chList, `chapter:${cIdActive}:${targetChId}`);
      state.quizPalettePage = Math.floor(state.quizIndex / 20);
      hooks.render(true, true);
    };
  }
  if (endListBtn) {
    endListBtn.onclick = () => {
      state.quizPaletteOpen = false;
      state.quizPeriodOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      state.quizIndex = 0;
      if (state.quizMode === "chapter") {
        state.quizChapterId = null;
        state.quizLessonId = null;
      } else if (state.quizMode === "exam_desc") {
        state.quizExamGroup = null;
        state.quizExamPeriod = "all";
        state.quizLessonId = null;
      } else {
        state.quizMode = null;
      }
      hooks.render(true, true);
    };
  }
}
