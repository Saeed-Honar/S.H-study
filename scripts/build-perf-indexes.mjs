/* Generates O(1)-scaling derived indexes:
 *  - data/courses/<id>/chart_index.json (compact chart + exam-group counts)
 *  - data/courses/<id>/q/<unitId>.json (per-chapter quiz slices for instant chapter quiz launch)
 *  - data/search/meta.json (doc ranges, course/book tables, chapter tables)
 *  - data/search/s/<0..63>.json (2-char-prefix sharded delta-encoded inverted index)
 *  - data/search/d/l_<courseId>.json (compact lesson title/unit lookup per course)
 *  - data/search/d/q_<courseId>_<chunk>.json (250-question doc lookup chunks)
 *  - data/search/d/b_<bookId>.json (compact M.D book lookup)
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "data");
const COURSES_DIR = path.join(DATA_DIR, "courses");
const SEARCH_DIR = path.join(DATA_DIR, "search");
const SHARDS_DIR = path.join(SEARCH_DIR, "s");
const DOCS_DIR = path.join(SEARCH_DIR, "d");

const NUM_SHARDS = 64;
const Q_DOC_CHUNK = 250;
const EXAM_PAGE_SIZE = 40;
const GUIDED_PER_LESSON = 3;

const PERSIAN_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const PERSIAN_MONTH_NUM = Object.fromEntries(PERSIAN_MONTHS.map((m, i) => [m, i + 1]));

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const HEADING_RE = /^#{1,6}\s+(.+)$/gm;
const BOLD_SUBHEAD_RE = /^(?:[-*+]\s+|\d+\.\s+)?\*\*([^*\n]{2,80})\*\*\s*(?:[:：]|$)/gm;
const CALLOUT_HEAD_RE = /^>\s*\[![A-Z]+\]\s+(.+)$/gm;
const TOKEN_RE = /[\p{L}\p{N}]{2,}/gu;

const STOP_WORDS = new Set([
  "در", "از", "به", "با", "که", "را", "این", "آن", "های", "ها", "است", "بود", "شود", "می", "برای", "تا", "بر", "یا", "هم", "اگر", "اما", "ولی", "پس", "چون", "چه", "کل", "یک", "دو", "سه",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "can", "into", "more", "than", "when", "who"
]);

function cleanTitle(str) {
  return String(str || "")
    .replace(/\u200f|\u200e/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSearchText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[`\u200c\u200f\u200e\u064b-\u065f\u0670]/g, " ")
    .replace(/[يیى]/g, "ی")
    .replace(/[كک]/g, "ک")
    .replace(/[ةهۀ]/g, "ه")
    .replace(/[أإآا]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/\s+/g, " ")
    .trim();
}

function prefixShard(tok) {
  const p = tok.slice(0, 2);
  let h = 2166136261;
  for (let i = 0; i < p.length; i += 1) {
    h = Math.imul(h ^ p.charCodeAt(i), 16777619);
  }
  return (h >>> 0) % NUM_SHARDS;
}

function toEnDigits(str) {
  return String(str || "")
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

function toFaDigits(val) {
  return String(val ?? "").replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

function getQuestionExamPeriod(q, group) {
  if (!q) return { key: "other", label: "سایر", sortVal: -1 };
  const et = String(q.exam_type || "").toLowerCase().trim();
  const label = String(q.exam_label || "").trim();
  const norm = toEnDigits(label).replace(/\u200c/g, " ");
  const month = PERSIAN_MONTHS.find((m) => norm.includes(m)) || "";
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  const year = ym ? normalizeYear(ym[1]) : normalizeYear(q.exam_year);

  if (group === "residency") {
    if (isBoardQuestion(q)) return { key: "board", label: "بورد", sortVal: -0.5 };
    if (!year || year < 1393) return { key: "other", label: "سایر", sortVal: -1 };
    if (month) return { key: `res_${year}_${PERSIAN_MONTH_NUM[month]}`, label: `${month} ${toFaDigits(year)}`, sortVal: year * 100 + PERSIAN_MONTH_NUM[month] };
    return { key: `res_${year}_0`, label: toFaDigits(year), sortVal: year * 100 };
  }

  const isPre = et === "pre_internship" || et === "preinternship" ||
    et.includes("پرانترنی") || et.includes("پیش") ||
    norm.includes("پرانترنی") || norm.includes("پیش کارورزی");
  if (!isPre || !year || year < 1393) return { key: "other", label: "سایر", sortVal: -1 };
  if (month) return { key: `pre_${year}_${PERSIAN_MONTH_NUM[month]}`, label: `${month} ${toFaDigits(year)}`, sortVal: year * 100 + PERSIAN_MONTH_NUM[month] };
  return { key: `pre_${year}_0`, label: toFaDigits(year), sortVal: year * 100 };
}

function normalizeYear(y) {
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
  const directY = normalizeYear(q.exam_year);
  const ym = directY ? null : norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  const year = directY || (ym ? normalizeYear(ym[1]) : 0);
  const monthName = PERSIAN_MONTHS.find((m) => norm.includes(m)) || "";
  const month = monthName ? PERSIAN_MONTH_NUM[monthName] : 0;
  return year * 100 + month;
}

/**
 * Guided spiral chapter ordering:
 * sweeps lesson 1 -> lesson N in textbook order, picking up to `corePerLesson`
 * newest questions per lesson per pass until all questions are placed.
 */
function hasExplicitPedagogicalOrder(unitQs) {
  if (!Array.isArray(unitQs) || !unitQs.length) return false;
  return unitQs.every((q) => {
    const n = Number(q?.pedagogical_order);
    return Number.isFinite(n) && n > 0;
  });
}

function orderChapterQuestionsGuided(unitQs, lessonOrder = [], corePerLesson = GUIDED_PER_LESSON) {
  if (!Array.isArray(unitQs) || unitQs.length <= 1) return Array.isArray(unitQs) ? [...unitQs] : [];
  if (hasExplicitPedagogicalOrder(unitQs)) {
    return unitQs
      .map((q, idx) => ({ q, idx, ord: Number(q.pedagogical_order) }))
      .sort((a, b) => (a.ord - b.ord) || (a.idx - b.idx))
      .map((it) => it.q);
  }
  const step = Math.max(1, Number(corePerLesson) || GUIDED_PER_LESSON);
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

function getQuestionExamYear(q) {
  if (!q) return 0;
  const direct = normalizeYear(q.exam_year);
  if (direct) return direct;
  const norm = toEnDigits(q.exam_label || "");
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  return ym ? normalizeYear(ym[1]) : 0;
}

function isBoardQuestion(q) {
  if (!q) return false;
  const et = String(q.exam_type || "").toLowerCase();
  if (et.includes("board") || et.includes("بورد")) return true;
  if (String(q.exam_label || "").includes("بورد")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("بورد"))) return true;
  return false;
}

function isResidencyQuestion(q) {
  if (!q) return false;
  if (isBoardQuestion(q)) return true;
  const et = String(q.exam_type || "").toLowerCase();
  if (et === "residency" || et.includes("دستیاری")) return true;
  if (String(q.exam_label || "").includes("دستیاری")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("آزمون دستیاری") || String(t).trim() === "دستیاری")) return true;
  return false;
}

function stripMarkdownFast(md) {
  return String(md || "")
    .replace(/!\[[^\]]*\]\((?:[^()]+|\([^()]*\))*\)/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~|\[\]()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractHeadings(md) {
  const out = [];
  if (!md) return out;
  const seen = new Set();
  const push = (raw) => {
    const clean = cleanTitle(String(raw || "").replace(/[*_`]/g, "").replace(/[:：]\s*$/, "").trim());
    if (clean && clean.length >= 2 && clean.length <= 120 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  };
  let m;
  HEADING_RE.lastIndex = 0;
  while ((m = HEADING_RE.exec(md)) !== null) push(m[1]);
  CALLOUT_HEAD_RE.lastIndex = 0;
  while ((m = CALLOUT_HEAD_RE.exec(md)) !== null) push(m[1]);
  BOLD_SUBHEAD_RE.lastIndex = 0;
  while ((m = BOLD_SUBHEAD_RE.exec(md)) !== null) push(m[1]);
  return out;
}

function extractTokens(text, outSet) {
  if (!text) return;
  const norm = normalizeSearchText(text);
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(norm)) !== null) {
    const t = m[0];
    if (t.length < 2 || STOP_WORDS.has(t) || /^\d+$/.test(t)) continue;
    outSet.add(t);
  }
}

function deltaEncode(sortedIds) {
  const out = new Array(sortedIds.length);
  let prev = 0;
  for (let i = 0; i < sortedIds.length; i += 1) {
    out[i] = sortedIds[i] - prev;
    prev = sortedIds[i];
  }
  return out;
}

const STRIPPED_SLICE_FIELDS = new Set([
  "fingerprint",
  "audit_note",
  "merged_from",
  "corrected_from_source",
  "source_trust",
  "external_source_id",
  "source_appendix_q_num",
  "exam_appearances",
  "syllabus_order",
  "learning_stage",
  "explanation_schema_status",
  "reference_status"
]);

function compactQuestionForSlice(q) {
  if (!q || typeof q !== "object") return q;
  const hasFourCards =
    typeof q.explanation_core === "string" &&
    q.explanation_core.trim().length > 0 &&
    Array.isArray(q.option_notes) &&
    q.option_notes.length === 4;
  const out = {};
  for (const [k, v] of Object.entries(q)) {
    if (STRIPPED_SLICE_FIELDS.has(k)) continue;
    if (k === "explanation_fa" && hasFourCards) continue;
    out[k] = v;
  }
  return out;
}

function writeJsonCompact(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(data);
  fs.writeFileSync(filePath, text, "utf8");
  return { rawBytes: Buffer.byteLength(text, "utf8"), gzBytes: zlib.gzipSync(text).length };
}

// Clean old data/search completely (removes legacy quiz_*/body_*/titles.json too)
if (fs.existsSync(SEARCH_DIR)) {
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
}
fs.mkdirSync(SHARDS_DIR, { recursive: true });
fs.mkdirSync(DOCS_DIR, { recursive: true });

// Separate title/tag posting map (t) from body-only posting map (b) for exact relevance ranking
const shardMaps = Array.from({ length: NUM_SHARDS }, () => ({ t: new Map(), b: new Map() }));

function indexPosting(bucket, token, docId) {
  const map = shardMaps[prefixShard(token)][bucket];
  let list = map.get(token);
  if (!list) {
    list = [];
    map.set(token, list);
  }
  list.push(docId);
}

const courseIds = fs.readdirSync(COURSES_DIR)
  .filter((name) => fs.statSync(path.join(COURSES_DIR, name)).isDirectory())
  .sort();

const metaChapters = {};
const compRanges = [];
const microRanges = [];
const quizRanges = [];
const practiceRanges = [];

// Pre-collect courses & books to keep docIds strictly contiguous per (tab, courseId)
let nextDocId = 0;
const courseDataCache = new Map();

let totalChartRaw = 0;
let totalChartGz = 0;
let totalQSliceGz = 0;
let totalQSliceCount = 0;
let totalExamIdxGz = 0;
let totalExamPagesGz = 0;
let totalExamPagesCount = 0;
let totalDocsGz = 0;

for (const courseId of courseIds) {
  const cDir = path.join(COURSES_DIR, courseId);
  const idxPath = path.join(cDir, "course_index.json");
  const qPath = path.join(cDir, "questions.json");
  const chDir = path.join(cDir, "chapters");
  if (!fs.existsSync(idxPath)) continue;

  const courseIdx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  const chapters = Array.isArray(courseIdx.chapters) ? courseIdx.chapters : [];
  const chIdxMap = new Map(chapters.map((ch, i) => [ch.unit_id, i]));
  const chartChapters = chapters.map((ch) => [
    ch.unit_id,
    Number(ch.number) || 0,
    cleanTitle(ch.title_fa || ch.title || ch.unit_id),
    Number(ch.lesson_count) || 0
  ]);
  const chartLessons = {};
  metaChapters[courseId] = chapters.map((ch) => [
    ch.unit_id,
    Number(ch.number) || 0,
    cleanTitle(ch.title_fa || ch.title || ch.unit_id)
  ]);

  const compLessons = [];
  const microLessons = [];
  const lessonTitleByKey = new Map();

  for (const ch of chapters) {
    const chFile = path.join(chDir, `${ch.unit_id}.json`);
    if (!fs.existsSync(chFile)) continue;
    const unit = JSON.parse(fs.readFileSync(chFile, "utf8"));
    const chIdx = chIdxMap.get(ch.unit_id);

    const rawChartLessons = unit.comprehensive_lessons?.length
      ? unit.comprehensive_lessons
      : (unit.micro_lessons || []);
    chartLessons[ch.unit_id] = rawChartLessons.map((l, i) => [
      l.lesson_id,
      Number(l.index) || (i + 1),
      cleanTitle(l.title || `مبحث ${i + 1}`)
    ]);

    for (const [modeKey, list, target] of [
      ["c", unit.comprehensive_lessons || [], compLessons],
      ["m", unit.micro_lessons || [], microLessons]
    ]) {
      list.forEach((l, li) => {
        const title = cleanTitle(l.title || "");
        const heads = extractHeadings(l.markdown);
        const lessonIdx = Number(l.index) || (li + 1);
        const plain = stripMarkdownFast(l.markdown);
        const lk = `${ch.unit_id}:${l.lesson_id}`;
        if (!lessonTitleByKey.has(lk)) {
          lessonTitleByKey.set(lk, { title, index: lessonIdx });
        }
        target.push({ chIdx, unitId: ch.unit_id, chTitle: chartChapters[chIdx][2], lessonId: l.lesson_id, lessonIdx, title, heads, plain });
      });
    }
  }

  // Questions: write chart_index.json + exam_index.json + per-chapter q/<unitId>.json + 40-Q exam pages
  let maxYear = 0;
  let resTotal = 0;
  let preTotal = 0;
  const chartQ = [];
  const qByUnit = new Map();
  const qListRaw = [];
  let examOrderedQs = [];

  if (fs.existsSync(qPath)) {
    const qBundle = JSON.parse(fs.readFileSync(qPath, "utf8"));
    const qList = Array.isArray(qBundle.questions) ? qBundle.questions : [];
    const byId = new Map();
    for (const q of qList) {
      byId.set(q.q_id, q);
      const y = getQuestionExamYear(q);
      if (y > maxYear) maxYear = y;
      if (isResidencyQuestion(q)) resTotal += 1;
      else preTotal += 1;
      const chIdx = chIdxMap.has(q.chapter_id) ? chIdxMap.get(q.chapter_id) : -1;
      chartQ.push([q.q_id, chIdx, q.lesson_id || "", y]);

      if (!qByUnit.has(q.chapter_id)) qByUnit.set(q.chapter_id, []);
      qByUnit.get(q.chapter_id).push(q);
      qListRaw.push({ q, chIdx });
    }
    const orderIds = Array.isArray(qBundle.orders?.exam_desc) ? qBundle.orders.exam_desc : [];
    const ordered = orderIds.length ? orderIds.map((id) => byId.get(id)).filter(Boolean) : qList;
    examOrderedQs = ordered.length ? ordered : qList;
  }

  // Clear stale per-chapter & exam quiz slices for this course
  const qSliceDir = path.join(cDir, "q");
  if (fs.existsSync(qSliceDir)) fs.rmSync(qSliceDir, { recursive: true, force: true });
  for (const [unitId, unitQs] of qByUnit.entries()) {
    const lessonOrder = (chartLessons[unitId] || []).map((row) => row[0]);
    const isPedagogical = hasExplicitPedagogicalOrder(unitQs);
    const guidedQs = orderChapterQuestionsGuided(unitQs, lessonOrder, GUIDED_PER_LESSON);
    const sl = writeJsonCompact(path.join(qSliceDir, `${unitId}.json`), {
      course_id: courseId,
      chapter_id: unitId,
      order_mode: isPedagogical ? "pedagogical_path" : "guided_path",
      core_per_lesson: GUIDED_PER_LESSON,
      questions: guidedQs.map(compactQuestionForSlice)
    });
    totalQSliceGz += sl.gzBytes;
    totalQSliceCount += 1;
  }

  // Build compact exam_index.json + 40-question paged slices for O(1) first-open in exam/mixed mode
  const buildGroupIndex = (groupQs, groupKey, prefix) => {
    const periodMap = new Map();
    const periods = [];
    const rows = [];
    for (let i = 0; i < groupQs.length; i += 1) {
      const q = groupQs[i];
      const p = getQuestionExamPeriod(q, groupKey);
      let pIdx = periodMap.get(p.key);
      if (pIdx === undefined) {
        pIdx = periods.length;
        periodMap.set(p.key, pIdx);
        periods.push([p.key, p.label, p.sortVal]);
      }
      rows.push([q.q_id, pIdx]);
    }
    for (let off = 0; off < groupQs.length; off += EXAM_PAGE_SIZE) {
      const pageIdx = Math.floor(off / EXAM_PAGE_SIZE);
      const pg = writeJsonCompact(path.join(qSliceDir, `${prefix}_${pageIdx}.json`), {
        course_id: courseId,
        group: groupKey,
        page: pageIdx,
        questions: groupQs.slice(off, off + EXAM_PAGE_SIZE).map(compactQuestionForSlice)
      });
      totalExamPagesGz += pg.gzBytes;
      totalExamPagesCount += 1;
    }
    return { periods, rows };
  };

  const resQs = [];
  const preQs = [];
  for (let i = 0; i < examOrderedQs.length; i += 1) {
    const q = examOrderedQs[i];
    if (isResidencyQuestion(q)) resQs.push(q);
    else preQs.push(q);
  }
  const resIdx = buildGroupIndex(resQs, "residency", "res");
  const preIdx = buildGroupIndex(preQs, "pre_internship", "pre");
  const ei = writeJsonCompact(path.join(cDir, "exam_index.json"), {
    v: 1,
    pageSize: EXAM_PAGE_SIZE,
    res: resIdx,
    pre: preIdx
  });
  totalExamIdxGz += ei.gzBytes;

  const cs = writeJsonCompact(path.join(cDir, "chart_index.json"), {
    v: 2,
    maxYear,
    resTotal,
    preTotal,
    chapters: chartChapters,
    lessons: chartLessons,
    q: chartQ
  });
  totalChartRaw += cs.rawBytes;
  totalChartGz += cs.gzBytes;

  courseDataCache.set(courseId, { compLessons, microLessons, qListRaw, lessonTitleByKey });
}

// 1) Assign contiguous docIds for Deep (comp)
for (const courseId of courseIds) {
  const cd = courseDataCache.get(courseId);
  if (!cd) continue;
  const start = nextDocId;
  const docRows = [];
  for (const l of cd.compLessons) {
    const id = nextDocId++;
    docRows.push([l.chIdx, l.lessonId, l.lessonIdx, l.title]);
    const tSet = new Set();
    extractTokens(`${l.title} ${l.chTitle} ${l.heads.join(" ")}`, tSet);
    // Index headings/subheadings/topic titles only (exclude full body prose for precise search hits)
    for (const t of tSet) indexPosting("t", t, id);
  }
  const end = nextDocId;
  compRanges.push([courseId, start, end]);
  cd.compDocs = docRows;
}

// 2) Assign contiguous docIds for Flash (micro)
for (const courseId of courseIds) {
  const cd = courseDataCache.get(courseId);
  if (!cd) continue;
  const start = nextDocId;
  const docRows = [];
  for (const l of cd.microLessons) {
    const id = nextDocId++;
    docRows.push([l.chIdx, l.lessonId, l.lessonIdx, l.title]);
    const tSet = new Set();
    extractTokens(`${l.title} ${l.chTitle} ${l.heads.join(" ")}`, tSet);
    // Index headings/subheadings/topic titles only (exclude full body prose for precise search hits)
    for (const t of tSet) indexPosting("t", t, id);
  }
  const end = nextDocId;
  microRanges.push([courseId, start, end]);
  cd.microDocs = docRows;

  // Write single tiny lesson-doc lookup file for this course (Deep + Flash)
  const ds = writeJsonCompact(path.join(DOCS_DIR, `l_${courseId}.json`), {
    c: cd.compDocs,
    m: cd.microDocs
  });
  totalDocsGz += ds.gzBytes;
}

// 3) Assign contiguous docIds for Quiz & write 250-question doc chunks
for (const courseId of courseIds) {
  const cd = courseDataCache.get(courseId);
  if (!cd) continue;
  const start = nextDocId;
  const qDocs = [];
  for (const { q, chIdx } of cd.qListRaw) {
    const id = nextDocId++;
    const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
    const stemShort = stem.length > 96 ? `${stem.slice(0, 96)}…` : stem;
    const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
    const lessonMeta = q.lesson_id ? cd.lessonTitleByKey.get(`${q.chapter_id}:${q.lesson_id}`) : null;
    const subTitle = lessonMeta?.title || tags[0] || "سوالات متفرقه";
    const subIdx = lessonMeta?.index || 999;
    qDocs.push([chIdx, q.lesson_id || "", q.q_id, stemShort, q.exam_label || q.exam_type || "آزمون", subTitle, subIdx]);

    const tSet = new Set();
    extractTokens(`${tags.join(" ")} ${subTitle}`, tSet);
    const bSet = new Set();
    extractTokens(stem, bSet);
    for (const t of tSet) indexPosting("t", t, id);
    for (const t of bSet) {
      if (!tSet.has(t)) indexPosting("b", t, id);
    }
  }
  const end = nextDocId;
  quizRanges.push([courseId, start, end, Q_DOC_CHUNK]);
  for (let off = 0; off < qDocs.length; off += Q_DOC_CHUNK) {
    const chunkIdx = Math.floor(off / Q_DOC_CHUNK);
    const ds = writeJsonCompact(path.join(DOCS_DIR, `q_${courseId}_${chunkIdx}.json`), qDocs.slice(off, off + Q_DOC_CHUNK));
    totalDocsGz += ds.gzBytes;
  }
}

// 4) Assign contiguous docIds for M.D books (McGee & Bates)
const bookSources = [
  { id: "mcgee", file: path.join(DATA_DIR, "index.json") },
  { id: "bates", file: path.join(DATA_DIR, "books", "bates", "index.json") }
];

for (const bs of bookSources) {
  if (!fs.existsSync(bs.file)) continue;
  const idx = JSON.parse(fs.readFileSync(bs.file, "utf8"));
  const start = nextDocId;
  const rows = [];
  for (const part of (Array.isArray(idx?.parts) ? idx.parts : [])) {
    const partName = cleanTitle(part.title_fa || part.title || "");
    const partNum = Number(part.index) || 0;
    for (const ch of (part.chapters || [])) {
      const chName = cleanTitle(ch.title_fa || ch.title || "");
      const chNum = Number(ch.number) || 0;
      const chTitle = `فصل ${ch.number}: ${chName}`;
      const chDocId = nextDocId++;
      rows.push([1, part.id, partNum, partName, ch.id, chNum, chName, "", 0, chTitle]);
      const ctSet = new Set();
      extractTokens(`${ch.title || ""} ${chName}`, ctSet);
      const cbSet = new Set();
      extractTokens(partName, cbSet);
      for (const t of ctSet) indexPosting("t", t, chDocId);
      for (const t of cbSet) { if (!ctSet.has(t)) indexPosting("b", t, chDocId); }

      (ch.micro_titles || []).forEach((m, mi) => {
        const mTitle = cleanTitle(m.title || "");
        const mDocId = nextDocId++;
        rows.push([0, part.id, partNum, partName, ch.id, chNum, chName, m.id, mi + 1, mTitle]);
        const mtSet = new Set();
        extractTokens(mTitle, mtSet);
        const mbSet = new Set();
        extractTokens(`${chName} ${partName}`, mbSet);
        for (const t of mtSet) indexPosting("t", t, mDocId);
        for (const t of mbSet) { if (!mtSet.has(t)) indexPosting("b", t, mDocId); }
      });
    }
  }
  const end = nextDocId;
  practiceRanges.push([bs.id, start, end]);
  const ds = writeJsonCompact(path.join(DOCS_DIR, `b_${bs.id}.json`), rows);
  totalDocsGz += ds.gzBytes;
}

// 5) Write 64 delta-encoded inverted index shards
let totalShardRaw = 0;
let totalShardGz = 0;
let maxShardGz = 0;
let totalTerms = 0;

for (let s = 0; s < NUM_SHARDS; s += 1) {
  const sm = shardMaps[s];
  const tOut = {};
  const bOut = {};
  for (const [tok, ids] of sm.t.entries()) {
    ids.sort((a, b) => a - b);
    tOut[tok] = deltaEncode(ids);
    totalTerms += 1;
  }
  for (const [tok, ids] of sm.b.entries()) {
    ids.sort((a, b) => a - b);
    bOut[tok] = deltaEncode(ids);
    totalTerms += 1;
  }
  const st = writeJsonCompact(path.join(SHARDS_DIR, `${s}.json`), { t: tOut, b: bOut });
  totalShardRaw += st.rawBytes;
  totalShardGz += st.gzBytes;
  if (st.gzBytes > maxShardGz) maxShardGz = st.gzBytes;
}

const metaStat = writeJsonCompact(path.join(SEARCH_DIR, "meta.json"), {
  v: 2,
  numShards: NUM_SHARDS,
  qChunkSize: Q_DOC_CHUNK,
  totalDocs: nextDocId,
  chapters: metaChapters,
  ranges: {
    comp: compRanges,
    micro: microRanges,
    quiz: quizRanges,
    practice: practiceRanges
  }
});

console.log(
  `Built O(1) perf indexes (${courseIds.length} courses, ${nextDocId} docs, ${totalTerms} term entries):\n` +
  `  chart_index.json total : ${(totalChartRaw / 1024).toFixed(1)} KB raw / ${(totalChartGz / 1024).toFixed(1)} KB gz\n` +
  `  exam_index.json total  : ${(totalExamIdxGz / 1024).toFixed(1)} KB gz\n` +
  `  exam pages (40 Q/page) : ${totalExamPagesCount} files / ${(totalExamPagesGz / 1024).toFixed(1)} KB gz total\n` +
  `  per-ch q/*.json slices : ${totalQSliceCount} files / ${(totalQSliceGz / 1024).toFixed(1)} KB gz total\n` +
  `  search/meta.json       : ${(metaStat.rawBytes / 1024).toFixed(1)} KB raw / ${(metaStat.gzBytes / 1024).toFixed(1)} KB gz\n` +
  `  search/s/*.json (x${NUM_SHARDS}) : ${(totalShardRaw / 1024).toFixed(1)} KB raw / ${(totalShardGz / 1024).toFixed(1)} KB gz (avg ${(totalShardGz / NUM_SHARDS / 1024).toFixed(1)} KB, max ${(maxShardGz / 1024).toFixed(1)} KB)\n` +
  `  search/d/*.json        : ${(totalDocsGz / 1024).toFixed(1)} KB gz total`
);
