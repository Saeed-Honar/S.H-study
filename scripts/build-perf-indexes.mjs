/* Generates compact precomputed chart_index.json and data/search/*.json derived views from source data */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "data");
const COURSES_DIR = path.join(DATA_DIR, "courses");
const SEARCH_DIR = path.join(DATA_DIR, "search");

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const HEADING_RE = /^#{1,4}\s+(.+)$/gm;

function cleanTitle(str) {
  return String(str || "")
    .replace(/\u200f|\u200e/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function toEnDigits(str) {
  return String(str || "")
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

function normalizeYear(y) {
  const n = Number(y);
  if (!n) return 0;
  if (n >= 1300 && n <= 1500) return n;
  if (n >= 60 && n <= 99) return 1300 + n;
  if (n >= 0 && n <= 25) return 1400 + n;
  return 0;
}

function getQuestionExamYear(q) {
  if (!q) return 0;
  const direct = normalizeYear(q.exam_year);
  if (direct) return direct;
  const norm = toEnDigits(q.exam_label || "");
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  return ym ? normalizeYear(ym[1]) : 0;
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
  HEADING_RE.lastIndex = 0;
  let m;
  while ((m = HEADING_RE.exec(md)) !== null) {
    const clean = cleanTitle(m[1].replace(/[*_`]/g, "").trim());
    if (clean && clean.length >= 2) out.push(clean);
  }
  return out;
}

function writeJsonCompact(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(data);
  fs.writeFileSync(filePath, text, "utf8");
  const rawBytes = Buffer.byteLength(text, "utf8");
  const gzBytes = zlib.gzipSync(text).length;
  return { rawBytes, gzBytes };
}

function buildBookItems(indexJson) {
  const items = [];
  for (const part of (Array.isArray(indexJson?.parts) ? indexJson.parts : [])) {
    const partName = cleanTitle(part.title_fa || part.title || "");
    const partNum = Number(part.index) || 0;
    for (const ch of (part.chapters || [])) {
      const chName = cleanTitle(ch.title_fa || ch.title || "");
      const chNum = Number(ch.number) || 0;
      const chRawTitle = String(ch.title || "").trim();
      items.push([1, part.id, partNum, partName, ch.id, chNum, chName, "", 0, `فصل ${ch.number}: ${chName}`, chRawTitle]);
      (ch.micro_titles || []).forEach((m, mi) => {
        items.push([0, part.id, partNum, partName, ch.id, chNum, chName, m.id, mi + 1, cleanTitle(m.title || ""), ""]);
      });
    }
  }
  return items;
}

// Clear stale files in data/search so removed courses never linger
if (fs.existsSync(SEARCH_DIR)) {
  for (const f of fs.readdirSync(SEARCH_DIR)) {
    if (f.endsWith(".json")) fs.unlinkSync(path.join(SEARCH_DIR, f));
  }
}

const courseIds = fs.readdirSync(COURSES_DIR)
  .filter((name) => fs.statSync(path.join(COURSES_DIR, name)).isDirectory())
  .sort();

const titlesCourses = [];
let totalChartRaw = 0;
let totalChartGz = 0;
let totalQuizRaw = 0;
let totalQuizGz = 0;
let totalBodyRaw = 0;
let totalBodyGz = 0;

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

  const searchChapters = chapters.map((ch) => [
    ch.unit_id,
    Number(ch.number) || 0,
    cleanTitle(ch.title_fa || ch.title || ch.unit_id)
  ]);
  const searchLessons = [];
  const bodyRows = [];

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

    for (const [modeKey, list] of [["c", unit.comprehensive_lessons || []], ["m", unit.micro_lessons || []]]) {
      list.forEach((l, li) => {
        const title = cleanTitle(l.title || "");
        const heads = extractHeadings(l.markdown);
        const lessonIdx = Number(l.index) || (li + 1);
        searchLessons.push([modeKey, chIdx, l.lesson_id, lessonIdx, title, heads]);
        const plain = stripMarkdownFast(l.markdown);
        if (plain) bodyRows.push([modeKey, chIdx, l.lesson_id, plain]);
      });
    }
  }

  let maxYear = 0;
  const chartQ = [];
  const searchQ = [];

  if (fs.existsSync(qPath)) {
    const qBundle = JSON.parse(fs.readFileSync(qPath, "utf8"));
    const qList = Array.isArray(qBundle.questions) ? qBundle.questions : [];
    for (const q of qList) {
      const y = getQuestionExamYear(q);
      if (y > maxYear) maxYear = y;
      const chIdx = chIdxMap.has(q.chapter_id) ? chIdxMap.get(q.chapter_id) : -1;
      chartQ.push([q.q_id, chIdx, q.lesson_id || "", y]);

      const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
      const stemShort = stem.length > 96 ? `${stem.slice(0, 96)}…` : stem;
      const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
      searchQ.push([
        chIdx,
        q.lesson_id || "",
        q.q_id,
        stemShort,
        tags,
        q.exam_label || q.exam_type || "آزمون"
      ]);
    }
  }

  const cs = writeJsonCompact(path.join(cDir, "chart_index.json"), {
    v: 1,
    maxYear,
    chapters: chartChapters,
    lessons: chartLessons,
    q: chartQ
  });
  totalChartRaw += cs.rawBytes;
  totalChartGz += cs.gzBytes;

  titlesCourses.push({
    id: courseId,
    chapters: searchChapters,
    lessons: searchLessons
  });

  const qs = writeJsonCompact(path.join(SEARCH_DIR, `quiz_${courseId}.json`), {
    v: 1,
    courseId,
    q: searchQ
  });
  totalQuizRaw += qs.rawBytes;
  totalQuizGz += qs.gzBytes;

  const bs = writeJsonCompact(path.join(SEARCH_DIR, `body_${courseId}.json`), {
    v: 1,
    courseId,
    b: bodyRows
  });
  totalBodyRaw += bs.rawBytes;
  totalBodyGz += bs.gzBytes;
}

const books = [];
const mcgeePath = path.join(DATA_DIR, "index.json");
if (fs.existsSync(mcgeePath)) {
  books.push({ id: "mcgee", items: buildBookItems(JSON.parse(fs.readFileSync(mcgeePath, "utf8"))) });
}
const batesPath = path.join(DATA_DIR, "books", "bates", "index.json");
if (fs.existsSync(batesPath)) {
  books.push({ id: "bates", items: buildBookItems(JSON.parse(fs.readFileSync(batesPath, "utf8"))) });
}

const ts = writeJsonCompact(path.join(SEARCH_DIR, "titles.json"), {
  v: 1,
  courses: titlesCourses,
  books
});

console.log(
  `Built perf indexes for ${courseIds.length} courses:\n` +
  `  chart_index.json total : ${(totalChartRaw / 1024).toFixed(1)} KB raw / ${(totalChartGz / 1024).toFixed(1)} KB gz\n` +
  `  search/titles.json     : ${(ts.rawBytes / 1024).toFixed(1)} KB raw / ${(ts.gzBytes / 1024).toFixed(1)} KB gz\n` +
  `  search/quiz_*.json     : ${(totalQuizRaw / 1024).toFixed(1)} KB raw / ${(totalQuizGz / 1024).toFixed(1)} KB gz\n` +
  `  search/body_*.json     : ${(totalBodyRaw / 1024).toFixed(1)} KB raw / ${(totalBodyGz / 1024).toFixed(1)} KB gz`
);
