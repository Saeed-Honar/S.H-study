/* Fast Full-Corpus Search Engine: Prebuilt Compact Indexes, Zero-Waste Snippet, Lazy Accordion DOM */
import { AVAILABLE_COURSES, PART_WEB_ICONS, PRACTICE_RESOURCES, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import {
  ensureAllBookIndexes,
  ensureAllCourseIndexes,
  fetchCourseChapter,
  fetchCourseQuestions,
  openBookChapter,
  openBookMicroById,
  openChapter,
  openCourseLessonById,
  openCourseUnit,
  openMicroById
} from "./loader.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

let corpusWarmPromise = null;
let corpusFullyLoaded = false;
let indexDirty = true;
let searchIndex = null;
let lastIndexedCountsSig = "";

// Prebuilt compact index state (loaded from data/search/*.json)
let prebuiltTitles = null;
const prebuiltQuizByCourse = new Map();
const prebuiltBodyByCourse = new Map();
let prebuiltSigVersion = 0;

// Preserve accordion open/closed state & lazy-rendered subtree references
let lastTreeQuery = "";
let lastRawQuery = "";
const openTreeKeys = new Set();
const expandedLeafKeys = new Set();
const lastAccPayloads = new Map();
let lastActiveBindOpts = null;

const MAX_VISIBLE_LEAVES = 40;

// Reusable typed arrays for zero-allocation bounded Damerau-Levenshtein
let dlPrev2 = new Uint16Array(64);
let dlPrev1 = new Uint16Array(64);
let dlCurr = new Uint16Array(64);

// Per-object caches so rebuilding the index never re-parses unchanged markdown
const unitIndexCache = new WeakMap();
const qBundleIndexCache = new WeakMap();
const bookIndexCacheMeta = new WeakMap();
const prebuiltQuizParsedCache = new WeakMap();
const prebuiltBodyParsedCache = new WeakMap();

export const SEARCH_TABS = [
  { key: "comp", label: "Deep" },
  { key: "micro", label: "Flash" },
  { key: "quiz", label: "Quiz" },
  { key: "practice", label: "M.D" }
];

const STOP_WORDS = new Set([
  "در", "از", "به", "با", "که", "را", "این", "آن", "های", "ها", "است", "بود", "شود", "می", "برای", "تا", "بر", "یا", "هم", "اگر", "اما", "ولی", "پس", "چون", "چه", "کل", "یک", "دو", "سه",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "can", "into", "more", "than", "when", "who"
]);

const HEADING_RE = /^#{1,4}\s+(.+)$/gm;
const TOKEN_RE = /[\p{L}\p{N}]{3,}/gu;

export function normalizeSearchText(str) {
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

function stripMarkdownFast(md) {
  return String(md || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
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

// Reuses cached plainNorm so matching hits never re-run normalizeSearchText on full lessons
function buildSnippet(plainText, plainNorm, normQuery, maxLen = 84) {
  const raw = String(plainText || "");
  if (!raw) return "";
  const norm = plainNorm || normalizeSearchText(raw);
  const idx = norm.indexOf(normQuery);
  if (idx < 0) return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
  const approxRatio = raw.length / Math.max(1, norm.length);
  const center = Math.floor(idx * approxRatio);
  const half = Math.floor(maxLen / 2);
  let start = Math.max(0, center - half);
  let end = Math.min(raw.length, start + maxLen);
  if (start > 0) {
    const sp = raw.indexOf(" ", start);
    if (sp > start && sp < start + 14) start = sp + 1;
  }
  if (end < raw.length) {
    const sp = raw.lastIndexOf(" ", end);
    if (sp > end - 14 && sp > start) end = sp;
  }
  return `${start > 0 ? "…" : ""}${raw.slice(start, end).trim()}${end < raw.length ? "…" : ""}`;
}

function addVocab(vocabMap, rawText, weight = 1) {
  if (!rawText) return;
  const cleaned = String(rawText).replace(/[`*_#\[\]()]/g, " ");
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(cleaned)) !== null) {
    const display = m[0];
    if (/^\d+$/.test(display)) continue;
    const norm = normalizeSearchText(display).replace(/\s+/g, "");
    if (norm.length < 3 || STOP_WORDS.has(norm)) continue;
    const prev = vocabMap.get(norm);
    if (prev) {
      prev.freq += weight;
      if (weight > prev.maxW) {
        prev.maxW = weight;
        prev.display = display;
      }
    } else {
      vocabMap.set(norm, { norm, display, freq: weight, maxW: weight });
    }
  }
}

function getPreparsedUnit(unitData) {
  let cached = unitIndexCache.get(unitData);
  if (cached) return cached;

  const parseList = (list) => (list || []).map((l, li) => {
    const lTitle = cleanTitle(l.title || "");
    const titleNorm = normalizeSearchText(lTitle);
    const headingsRaw = extractHeadings(l.markdown);
    const headings = headingsRaw.map((h) => ({ raw: h, norm: normalizeSearchText(h) }));
    const plain = stripMarkdownFast(l.markdown);
    return {
      lessonId: l.lesson_id,
      lessonIndex: Number(l.index) || (li + 1),
      title: lTitle,
      titleNorm,
      headingsRaw,
      headings,
      plain,
      plainNorm: normalizeSearchText(plain)
    };
  });

  cached = {
    comp: parseList(unitData.comprehensive_lessons),
    micro: parseList(unitData.micro_lessons)
  };
  unitIndexCache.set(unitData, cached);
  return cached;
}

function getPreparsedQuestions(qBundle) {
  let cached = qBundleIndexCache.get(qBundle);
  if (cached) return cached;

  const list = Array.isArray(qBundle?.questions) ? qBundle.questions : [];
  cached = list.map((q) => {
    const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
    const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
    const tagsStr = tags.join(" · ");
    return {
      qId: q.q_id,
      chapterId: q.chapter_id,
      lessonId: q.lesson_id || "",
      stemShort: stem.length > 96 ? `${stem.slice(0, 96)}…` : stem,
      stemNorm: normalizeSearchText(stem),
      tags,
      tagsStr,
      tagsNorm: normalizeSearchText(tagsStr),
      examLabel: q.exam_label || q.exam_type || "آزمون"
    };
  });
  qBundleIndexCache.set(qBundle, cached);
  return cached;
}

function getPreparsedPrebuiltQuiz(rawQuizObj, chapters) {
  let cached = prebuiltQuizParsedCache.get(rawQuizObj);
  if (cached) return cached;

  const rows = Array.isArray(rawQuizObj?.q) ? rawQuizObj.q : [];
  cached = rows.map((r) => {
    const ch = chapters[r[0]];
    const tags = Array.isArray(r[4]) ? r[4] : [];
    const tagsStr = tags.join(" · ");
    const stemShort = String(r[3] || "");
    return {
      qId: r[2],
      chapterId: ch ? ch[0] : "",
      chapterNum: ch ? (Number(ch[1]) || 0) : 0,
      chapterTitle: ch ? ch[2] : "",
      lessonId: r[1] || "",
      stemShort,
      stemNorm: normalizeSearchText(stemShort),
      tags,
      tagsStr,
      tagsNorm: normalizeSearchText(tagsStr),
      examLabel: r[5] || "آزمون"
    };
  });
  prebuiltQuizParsedCache.set(rawQuizObj, cached);
  return cached;
}

function getPreparsedPrebuiltBody(rawBodyObj) {
  let cached = prebuiltBodyParsedCache.get(rawBodyObj);
  if (cached) return cached;

  const map = new Map();
  const rows = Array.isArray(rawBodyObj?.b) ? rawBodyObj.b : [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const plain = String(r[3] || "");
    if (!plain) continue;
    // Key strictly by mode:chIdx:lessonId so repeated IDs (like pediatrics lsn_01) never collide
    map.set(`${r[0]}:${r[1]}:${r[2]}`, { plain, plainNorm: normalizeSearchText(plain) });
  }
  prebuiltBodyParsedCache.set(rawBodyObj, map);
  return map;
}

function getPreparsedBook(bIdx) {
  let cached = bookIndexCacheMeta.get(bIdx);
  if (cached) return cached;

  const items = [];
  for (const part of (Array.isArray(bIdx?.parts) ? bIdx.parts : [])) {
    const partName = cleanTitle(part.title_fa || part.title || "");
    const partNum = Number(part.index) || 0;
    for (const ch of (part.chapters || [])) {
      const chName = cleanTitle(ch.title_fa || ch.title || "");
      const chNum = Number(ch.number) || 0;
      const chTitle = `فصل ${ch.number}: ${chName}`;
      items.push({
        isChapter: true,
        partId: part.id,
        partNum,
        partName,
        chId: ch.id,
        chNum,
        chName,
        mid: "",
        microIndex: 0,
        title: chTitle,
        titleNorm: normalizeSearchText(`${ch.title || ""} ${chName}`),
        ctxNorm: normalizeSearchText(`${ch.title || ""} ${chName} ${partName}`)
      });
      (ch.micro_titles || []).forEach((m, mi) => {
        const mTitle = cleanTitle(m.title || "");
        items.push({
          isChapter: false,
          partId: part.id,
          partNum,
          partName,
          chId: ch.id,
          chNum,
          chName,
          mid: m.id,
          microIndex: mi + 1,
          title: mTitle,
          titleNorm: normalizeSearchText(mTitle),
          ctxNorm: normalizeSearchText(`${mTitle} ${chName} ${partName}`)
        });
      });
    }
  }
  cached = items;
  bookIndexCacheMeta.set(bIdx, cached);
  return cached;
}

function computeCacheSignature() {
  const ci = state.courseIndexCache.size;
  const ch = state.courseChapterCache.size;
  const qb = state.courseQuestionsCache.size;
  const bi = state.bookIndexCache.size + (state.index?.parts?.length ? 1 : 0);
  return `${ci}:${ch}:${qb}:${bi}:p${prebuiltSigVersion}`;
}

export function buildSearchIndex() {
  const compLessons = [];
  const microLessons = [];
  const quizItems = [];
  const practiceItems = [];
  const vocabMap = new Map();
  const courseMetaById = new Map(AVAILABLE_COURSES.map((c) => [c.id, c]));
  const bookMetaById = new Map(PRACTICE_RESOURCES.map((b) => [b.id, b]));

  if (prebuiltTitles && Array.isArray(prebuiltTitles.courses)) {
    for (const tc of prebuiltTitles.courses) {
      const cMeta = courseMetaById.get(tc.id);
      if (!cMeta) continue;
      const chapters = Array.isArray(tc.chapters) ? tc.chapters : [];
      const bodyMap = prebuiltBodyByCourse.has(tc.id)
        ? getPreparsedPrebuiltBody(prebuiltBodyByCourse.get(tc.id))
        : null;
      const lessonMetaByUnitAndId = new Map();

      for (let i = 0; i < chapters.length; i += 1) {
        addVocab(vocabMap, chapters[i][2], 8);
      }

      const lessons = Array.isArray(tc.lessons) ? tc.lessons : [];
      for (let i = 0; i < lessons.length; i += 1) {
        const l = lessons[i];
        const modeRaw = l[0] === "m" ? "micro" : "comp";
        const chIdx = l[1];
        const ch = chapters[chIdx];
        if (!ch) continue;
        const unitId = ch[0];
        const chNum = Number(ch[1]) || 0;
        const chTitle = ch[2];
        const chTitleNorm = normalizeSearchText(chTitle);
        const lessonId = l[2];
        const lessonIndex = Number(l[3]) || 0;
        const title = cleanTitle(l[4] || "");
        const titleNorm = normalizeSearchText(title);
        const headsRaw = Array.isArray(l[5]) ? l[5] : [];
        const headings = headsRaw.map((h) => ({ raw: h, norm: normalizeSearchText(h) }));

        const lMetaKey = `${unitId}:${lessonId}`;
        if (!lessonMetaByUnitAndId.has(lMetaKey)) {
          lessonMetaByUnitAndId.set(lMetaKey, { title, titleNorm, index: lessonIndex });
        }
        addVocab(vocabMap, title, 10);
        for (let j = 0; j < headsRaw.length; j += 1) addVocab(vocabMap, headsRaw[j], 4);

        const bodyHit = bodyMap ? bodyMap.get(`${l[0]}:${chIdx}:${lessonId}`) : null;
        const item = {
          mode: modeRaw,
          isChapterStub: false,
          courseId: cMeta.id,
          courseFa: cMeta.titleFa,
          unitId,
          chapterNum: chNum,
          chapterTitle: chTitle,
          lessonId,
          lessonIndex,
          title,
          titleNorm,
          ctxNorm: `${titleNorm} ${chTitleNorm}`,
          headings,
          plain: bodyHit ? bodyHit.plain : "",
          plainNorm: bodyHit ? bodyHit.plainNorm : "",
          art: cMeta.art
        };
        if (modeRaw === "micro") microLessons.push(item);
        else compLessons.push(item);
      }

      // Quiz items: prefer compact prebuilt chunk, fallback to full courseQuestionsCache
      const pbQuiz = prebuiltQuizByCourse.get(cMeta.id);
      if (pbQuiz) {
        const parsedQs = getPreparsedPrebuiltQuiz(pbQuiz, chapters);
        for (let i = 0; i < parsedQs.length; i += 1) {
          const pq = parsedQs[i];
          const lessonMeta = pq.lessonId ? lessonMetaByUnitAndId.get(`${pq.chapterId}:${pq.lessonId}`) : null;
          const subtopicTitle = lessonMeta?.title || pq.tags[0] || "سوالات متفرقه";
          const subtopicKey = pq.lessonId || `tag:${normalizeSearchText(pq.tags[0] || "other")}`;
          const subtopicIndex = lessonMeta?.index || 999;
          if (pq.tagsStr) addVocab(vocabMap, pq.tagsStr, 7);

          quizItems.push({
            courseId: cMeta.id,
            courseFa: cMeta.titleFa,
            chapterId: pq.chapterId,
            chapterNum: pq.chapterNum,
            chapterTitle: pq.chapterTitle,
            lessonId: pq.lessonId,
            subtopicKey,
            subtopicTitle,
            subtopicIndex,
            qId: pq.qId,
            art: cMeta.art,
            title: pq.stemShort,
            stemNorm: pq.stemNorm,
            tagsNorm: pq.tagsNorm,
            lessonTitleNorm: lessonMeta?.titleNorm || "",
            examLabel: pq.examLabel
          });
        }
      } else {
        const qBundle = state.courseQuestionsCache.get(cMeta.id);
        if (qBundle) {
          const chMetaById = new Map(chapters.map((ch) => [ch[0], { number: ch[1], title_fa: ch[2] }]));
          const parsedQs = getPreparsedQuestions(qBundle);
          for (const pq of parsedQs) {
            const chMeta = chMetaById.get(pq.chapterId);
            const chTitle = cleanTitle(chMeta?.title_fa || "");
            const lessonMeta = pq.lessonId ? lessonMetaByUnitAndId.get(`${pq.chapterId}:${pq.lessonId}`) : null;
            const subtopicTitle = lessonMeta?.title || pq.tags[0] || "سوالات متفرقه";
            const subtopicKey = pq.lessonId || `tag:${normalizeSearchText(pq.tags[0] || "other")}`;
            const subtopicIndex = lessonMeta?.index || 999;
            if (pq.tagsStr) addVocab(vocabMap, pq.tagsStr, 7);

            quizItems.push({
              courseId: cMeta.id,
              courseFa: cMeta.titleFa,
              chapterId: pq.chapterId,
              chapterNum: Number(chMeta?.number) || 0,
              chapterTitle: chTitle,
              lessonId: pq.lessonId,
              subtopicKey,
              subtopicTitle,
              subtopicIndex,
              qId: pq.qId,
              art: cMeta.art,
              title: pq.stemShort,
              stemNorm: pq.stemNorm,
              tagsNorm: pq.tagsNorm,
              lessonTitleNorm: lessonMeta?.titleNorm || "",
              examLabel: pq.examLabel
            });
          }
        }
      }
    }

    for (const tb of (Array.isArray(prebuiltTitles.books) ? prebuiltTitles.books : [])) {
      const bMeta = bookMetaById.get(tb.id);
      if (!bMeta) continue;
      for (const r of (Array.isArray(tb.items) ? tb.items : [])) {
        const isChapter = r[0] === 1;
        const partId = r[1];
        const chName = r[6];
        const title = r[9];
        const rawEnTitle = r[10] || "";
        const art = bMeta.id === "mcgee" ? (PART_WEB_ICONS[partId] || bMeta.art) : bMeta.art;
        addVocab(vocabMap, isChapter ? chName : title, isChapter ? 7 : 6);
        practiceItems.push({
          isChapter,
          partId,
          partNum: Number(r[2]) || 0,
          partName: r[3],
          chId: r[4],
          chNum: Number(r[5]) || 0,
          chName,
          mid: r[7],
          microIndex: Number(r[8]) || 0,
          title,
          titleNorm: normalizeSearchText(isChapter ? `${rawEnTitle} ${chName}` : title),
          ctxNorm: normalizeSearchText(isChapter ? `${rawEnTitle} ${chName} ${r[3]}` : `${title} ${chName} ${r[3]}`),
          bookId: bMeta.id,
          bookFa: bMeta.titleFa,
          bookArt: bMeta.art,
          art
        });
      }
    }
  } else {
    // Fallback / unit-test path using state caches directly
    for (const c of AVAILABLE_COURSES) {
      const idx = state.courseIndexCache.get(c.id);
      const chList = Array.isArray(idx?.chapters) ? idx.chapters : [];
      const chMetaById = new Map();
      const lessonMetaByUnitAndId = new Map();

      for (const ch of chList) {
        chMetaById.set(ch.unit_id, ch);
        const chTitle = cleanTitle(ch.title_fa || ch.title || "");
        const chTitleNorm = normalizeSearchText(chTitle);
        addVocab(vocabMap, chTitle, 8);

        const unitData = state.courseChapterCache.get(`${c.id}:${ch.unit_id}`);
        if (!unitData) {
          const stub = {
            mode: "comp",
            isChapterStub: true,
            courseId: c.id,
            courseFa: c.titleFa,
            unitId: ch.unit_id,
            chapterNum: Number(ch.number) || 0,
            chapterTitle: chTitle,
            lessonId: "",
            lessonIndex: 0,
            title: `فصل ${ch.number}: ${chTitle}`,
            titleNorm: chTitleNorm,
            ctxNorm: normalizeSearchText(`${chTitle} ${c.titleFa}`),
            headings: [],
            plain: "",
            plainNorm: "",
            art: c.art
          };
          compLessons.push(stub);
          microLessons.push({ ...stub, mode: "micro" });
          continue;
        }

        const parsed = getPreparsedUnit(unitData);
        const pushParsed = (list, target, modeKey) => {
          for (const p of list) {
            const lMetaKey = `${ch.unit_id}:${p.lessonId}`;
            if (!lessonMetaByUnitAndId.has(lMetaKey)) {
              lessonMetaByUnitAndId.set(lMetaKey, { title: p.title, titleNorm: p.titleNorm, index: p.lessonIndex });
            }
            addVocab(vocabMap, p.title, 10);
            for (const h of p.headingsRaw) addVocab(vocabMap, h, 4);

            target.push({
              mode: modeKey,
              isChapterStub: false,
              courseId: c.id,
              courseFa: c.titleFa,
              unitId: ch.unit_id,
              chapterNum: Number(ch.number) || 0,
              chapterTitle: chTitle,
              lessonId: p.lessonId,
              lessonIndex: p.lessonIndex,
              title: p.title,
              titleNorm: p.titleNorm,
              ctxNorm: `${p.titleNorm} ${chTitleNorm}`,
              headings: p.headings,
              plain: p.plain,
              plainNorm: p.plainNorm,
              art: c.art
            });
          }
        };

        pushParsed(parsed.comp, compLessons, "comp");
        pushParsed(parsed.micro, microLessons, "micro");
      }

      const qBundle = state.courseQuestionsCache.get(c.id);
      if (qBundle) {
        const parsedQs = getPreparsedQuestions(qBundle);
        for (const pq of parsedQs) {
          const chMeta = chMetaById.get(pq.chapterId);
          const chTitle = cleanTitle(chMeta?.title_fa || chMeta?.title || "");
          const lessonMeta = pq.lessonId ? lessonMetaByUnitAndId.get(`${pq.chapterId}:${pq.lessonId}`) : null;
          const subtopicTitle = lessonMeta?.title || pq.tags[0] || "سوالات متفرقه";
          const subtopicKey = pq.lessonId || `tag:${normalizeSearchText(pq.tags[0] || "other")}`;
          const subtopicIndex = lessonMeta?.index || 999;
          if (pq.tagsStr) addVocab(vocabMap, pq.tagsStr, 7);

          quizItems.push({
            courseId: c.id,
            courseFa: c.titleFa,
            chapterId: pq.chapterId,
            chapterNum: Number(chMeta?.number) || 0,
            chapterTitle: chTitle,
            lessonId: pq.lessonId,
            subtopicKey,
            subtopicTitle,
            subtopicIndex,
            qId: pq.qId,
            art: c.art,
            title: pq.stemShort,
            stemNorm: pq.stemNorm,
            tagsNorm: pq.tagsNorm,
            lessonTitleNorm: lessonMeta?.titleNorm || "",
            examLabel: pq.examLabel
          });
        }
      }
    }

    for (const book of PRACTICE_RESOURCES) {
      const bIdx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
      if (!Array.isArray(bIdx?.parts)) continue;
      const parsedItems = getPreparsedBook(bIdx);
      for (const p of parsedItems) {
        const art = book.id === "mcgee" ? (PART_WEB_ICONS[p.partId] || book.art) : book.art;
        addVocab(vocabMap, p.isChapter ? p.chName : p.title, p.isChapter ? 7 : 6);
        practiceItems.push({
          ...p,
          bookId: book.id,
          bookFa: book.titleFa,
          bookArt: book.art,
          art
        });
      }
    }
  }

  // Keep curated medical vocab compact (titles, chapters, headings, quiz tags, micro titles)
  const vocab = [...vocabMap.values()].sort((a, b) => b.freq - a.freq);
  const vocabByLen = new Map();
  const vocabByFirstChar = new Map();
  for (const v of vocab) {
    const l = v.norm.length;
    let lBucket = vocabByLen.get(l);
    if (!lBucket) { lBucket = []; vocabByLen.set(l, lBucket); }
    lBucket.push(v);

    const fc = v.norm[0];
    let cBucket = vocabByFirstChar.get(fc);
    if (!cBucket) { cBucket = []; vocabByFirstChar.set(fc, cBucket); }
    cBucket.push(v);
  }

  lastIndexedCountsSig = computeCacheSignature();
  indexDirty = false;
  searchIndex = { compLessons, microLessons, quizItems, practiceItems, vocab, vocabMap, vocabByLen, vocabByFirstChar };
  return searchIndex;
}

function getFreshIndex() {
  if (!searchIndex || indexDirty || computeCacheSignature() !== lastIndexedCountsSig) {
    return buildSearchIndex();
  }
  return searchIndex;
}

export function rebuildSearchIndex() {
  indexDirty = true;
  return buildSearchIndex();
}

export function isSearchCorpusReady() {
  return corpusFullyLoaded;
}

export function isSearchCorpusWarming() {
  return Boolean(corpusWarmPromise);
}

async function fetchJsonSafe(url) {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    return await resp.json();
  } catch (_) {
    return null;
  }
}

/**
 * Fast progressive loader using prebuilt compact derived indexes under data/search/:
 * 1) Loads data/search/titles.json (~84 KB gz, 1 request) -> instant results!
 * 2) Streams quiz_<course>.json (~459 KB gz) & body_<course>.json (~877 KB gz) in small waves
 * Falls back cleanly to chapter/question files if prebuilt indexes are unavailable.
 */
export async function ensureSearchCorpus(onProgress = null) {
  if (corpusFullyLoaded) {
    getFreshIndex();
    return;
  }
  if (corpusWarmPromise) {
    if (typeof onProgress === "function") {
      corpusWarmPromise.then(() => onProgress(true)).catch(() => {});
    }
    return corpusWarmPromise;
  }

  corpusWarmPromise = (async () => {
    const titles = prebuiltTitles || await fetchJsonSafe("data/search/titles.json");
    if (titles && Array.isArray(titles.courses)) {
      prebuiltTitles = titles;
      prebuiltSigVersion += 1;
      indexDirty = true;
      onProgress?.(false);

      const courseIds = titles.courses.map((c) => c.id);

      // Wave 1: compact quiz indexes (parallel batches of 3)
      const qMissing = courseIds.filter((id) => !prebuiltQuizByCourse.has(id));
      for (let i = 0; i < qMissing.length; i += 3) {
        const slice = qMissing.slice(i, i + 3);
        const results = await Promise.all(slice.map((id) => fetchJsonSafe(`data/search/quiz_${id}.json`)));
        let added = 0;
        results.forEach((data, idx) => {
          if (data && Array.isArray(data.q)) {
            prebuiltQuizByCourse.set(slice[idx], data);
            added += 1;
          }
        });
        if (added > 0) {
          prebuiltSigVersion += 1;
          indexDirty = true;
          onProgress?.(false);
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      // Wave 2: compact pre-stripped lesson bodies (parallel batches of 2)
      const bMissing = courseIds.filter((id) => !prebuiltBodyByCourse.has(id));
      for (let i = 0; i < bMissing.length; i += 2) {
        const slice = bMissing.slice(i, i + 2);
        const results = await Promise.all(slice.map((id) => fetchJsonSafe(`data/search/body_${id}.json`)));
        let added = 0;
        results.forEach((data, idx) => {
          if (data && Array.isArray(data.b)) {
            prebuiltBodyByCourse.set(slice[idx], data);
            added += 1;
          }
        });
        if (added > 0) {
          prebuiltSigVersion += 1;
          indexDirty = true;
          if (i + 2 < bMissing.length) {
            onProgress?.(false);
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      }

      corpusFullyLoaded = true;
      indexDirty = true;
      buildSearchIndex();
      onProgress?.(true);
      return;
    }

    // Legacy fallback if prebuilt search indexes are absent
    await Promise.all([
      ensureAllCourseIndexes(),
      ensureAllBookIndexes(),
      ...AVAILABLE_COURSES.map((c) => fetchCourseQuestions(c.id).catch(() => null))
    ]);
    indexDirty = true;
    onProgress?.(false);

    const missing = [];
    for (const c of AVAILABLE_COURSES) {
      const idx = state.courseIndexCache.get(c.id);
      for (const ch of (Array.isArray(idx?.chapters) ? idx.chapters : [])) {
        if (!state.courseChapterCache.has(`${c.id}:${ch.unit_id}`)) {
          missing.push({ courseId: c.id, unitId: ch.unit_id });
        }
      }
    }

    const BATCH = 6;
    for (let i = 0; i < missing.length; i += BATCH) {
      const slice = missing.slice(i, i + BATCH);
      await Promise.all(slice.map((t) => fetchCourseChapter(t.courseId, t.unitId).catch(() => null)));
      indexDirty = true;
      if (i + BATCH < missing.length) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    corpusFullyLoaded = true;
    indexDirty = true;
    buildSearchIndex();
    onProgress?.(true);
  })().finally(() => {
    corpusWarmPromise = null;
  });

  return corpusWarmPromise;
}

/**
 * Zero-allocation bounded Damerau-Levenshtein using reusable Uint16Arrays.
 */
export function damerauLevenshtein(a, b, maxDist = 2) {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (!al) return bl;
  if (!bl) return al;

  if (bl + 1 > dlCurr.length) {
    const cap = bl + 32;
    dlPrev2 = new Uint16Array(cap);
    dlPrev1 = new Uint16Array(cap);
    dlCurr = new Uint16Array(cap);
  }

  for (let j = 0; j <= bl; j++) dlPrev1[j] = j;

  for (let i = 1; i <= al; i++) {
    dlCurr[0] = i;
    let rowMin = i;
    const ac = a.charCodeAt(i - 1);
    const ap = i > 1 ? a.charCodeAt(i - 2) : 0;

    for (let j = 1; j <= bl; j++) {
      const bc = b.charCodeAt(j - 1);
      const cost = ac === bc ? 0 : 1;
      let val = dlPrev1[j] + 1;
      const ins = dlCurr[j - 1] + 1;
      if (ins < val) val = ins;
      const sub = dlPrev1[j - 1] + cost;
      if (sub < val) val = sub;
      if (i > 1 && j > 1 && ac === b.charCodeAt(j - 2) && ap === bc) {
        const trans = dlPrev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      dlCurr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;
    const tmp = dlPrev2;
    dlPrev2 = dlPrev1;
    dlPrev1 = dlCurr;
    dlCurr = tmp;
  }
  return dlPrev1[bl];
}

function maxDistForLength(len) {
  if (len <= 3) return 0;
  if (len <= 5) return 1;
  return 2;
}

/**
 * Fast prefix completions (sub-ms) followed by bounded fuzzy typo suggestions ONLY when needed.
 */
export function suggestTerms(rawQuery, max = 5, allowFuzzy = true) {
  const idx = getFreshIndex();
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return [];
  const tokens = qNorm.split(" ").filter((t) => t.length >= 2);
  if (!tokens.length) return [];

  const target = tokens[tokens.length - 1];
  const out = [];
  const seen = new Set();

  if (target.length >= 2) {
    const bucket = idx.vocabByFirstChar.get(target[0]) || [];
    const prefixHits = [];
    for (let i = 0; i < bucket.length; i++) {
      const entry = bucket[i];
      if (entry.norm.length > target.length && entry.norm.startsWith(target)) {
        prefixHits.push(entry);
        if (prefixHits.length >= 16) break;
      }
    }
    for (const h of prefixHits) {
      if (!seen.has(h.norm)) {
        seen.add(h.norm);
        out.push(h.display);
        if (out.length >= max) return out;
      }
    }
  }

  if (!allowFuzzy || target.length < 4) return out;
  const maxDist = maxDistForLength(target.length);
  if (maxDist <= 0 || idx.vocabMap.has(target)) return out;

  const candidates = [];
  const minL = Math.max(3, target.length - maxDist);
  const maxL = target.length + maxDist;
  let scanned = 0;
  const MAX_SCAN = 450;

  for (let len = minL; len <= maxL && scanned < MAX_SCAN; len++) {
    const bucket = idx.vocabByLen.get(len);
    if (!bucket) continue;
    for (let i = 0; i < bucket.length && scanned < MAX_SCAN; i++) {
      const entry = bucket[i];
      if (entry.norm === target || seen.has(entry.norm)) continue;
      if (target.length > 5 && entry.norm[0] !== target[0]) continue;
      scanned++;
      const dist = damerauLevenshtein(target, entry.norm, maxDist);
      if (dist <= maxDist) {
        const prefixBonus = entry.norm[0] === target[0] ? 0.35 : 0;
        const rankScore = dist - prefixBonus - Math.min(0.6, Math.log10(entry.freq + 1) * 0.25);
        candidates.push({ term: entry.display, norm: entry.norm, rankScore, freq: entry.freq });
        if (candidates.length >= 12 && dist === 1) break;
      }
    }
  }

  candidates.sort((a, b) => a.rankScore - b.rankScore || b.freq - a.freq);
  for (const c of candidates) {
    if (!seen.has(c.norm)) {
      seen.add(c.norm);
      out.push(c.term);
      if (out.length >= max) break;
    }
  }
  return out;
}

function scoreField(normText, tokens, fullQuery, baseScore) {
  if (!normText) return 0;
  for (let i = 0; i < tokens.length; i++) {
    if (!normText.includes(tokens[i])) return 0;
  }
  let bonus = 0;
  if (normText === fullQuery) bonus = 24;
  else if (normText.startsWith(fullQuery)) bonus = 16;
  else if (normText.includes(` ${fullQuery}`)) bonus = 12;
  else if (normText.includes(fullQuery)) bonus = 8;
  return baseScore + bonus;
}

function allMatchFast(hay, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!hay.includes(tokens[i])) return false;
  }
  return true;
}

/**
 * High-speed search over already-indexed corpus with word-prefix support.
 */
export function runFullSearch(rawQuery, opts = {}) {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) {
    return {
      total: 0,
      counts: { comp: 0, micro: 0, quiz: 0, practice: 0 },
      groups: { comp: [], micro: [], quiz: [], practice: [] },
      trees: { comp: [], micro: [], quiz: [], practice: [] },
      suggestions: []
    };
  }

  const includeBody = opts.includeBody !== false && qNorm.length >= 2;
  const allowFuzzy = opts.allowFuzzy !== false;
  const idx = getFreshIndex();
  const tokens = qNorm.split(" ").filter(Boolean);

  const searchLessonList = (list, modeKey) => {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      let bestScore = 0;
      let matchMeta = "";
      let snippet = "";

      const tScore = scoreField(l.titleNorm, tokens, qNorm, l.isChapterStub ? 82 : 100);
      if (tScore) {
        bestScore = tScore;
        matchMeta = l.isChapterStub ? "فصل" : "مبحث";
      } else if (allMatchFast(l.ctxNorm, tokens)) {
        bestScore = 80;
        matchMeta = "فصل";
      }

      if (!bestScore && l.headings.length) {
        for (let j = 0; j < l.headings.length; j++) {
          const h = l.headings[j];
          const hs = scoreField(h.norm, tokens, qNorm, 48);
          if (hs > bestScore) {
            bestScore = hs;
            matchMeta = "سرتیتر";
            snippet = h.raw;
          }
        }
      }

      if (!bestScore && includeBody && l.plainNorm && allMatchFast(l.plainNorm, tokens)) {
        bestScore = 26 + (l.plainNorm.includes(qNorm) ? 6 : 0);
        matchMeta = "متن درس";
        snippet = buildSnippet(l.plain, l.plainNorm, qNorm, 84);
      }

      if (bestScore > 0) {
        out.push({
          kind: modeKey,
          score: bestScore,
          isChapterStub: l.isChapterStub,
          courseId: l.courseId,
          courseFa: l.courseFa,
          unitId: l.unitId,
          chapterNum: l.chapterNum,
          chapterTitle: l.chapterTitle,
          lessonId: l.lessonId,
          lessonIndex: l.lessonIndex,
          art: l.art,
          title: l.title,
          matchMeta,
          snippet
        });
      }
    }
    return out;
  };

  const buildCourseTree = (hits) => {
    const courseMap = new Map();
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      let cNode = courseMap.get(h.courseId);
      if (!cNode) {
        cNode = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() };
        courseMap.set(h.courseId, cNode);
      }
      cNode.count++;
      let chNode = cNode.chapters.get(h.unitId);
      if (!chNode) {
        chNode = { id: h.unitId, num: h.chapterNum, title: h.chapterTitle, count: 0, items: [] };
        cNode.chapters.set(h.unitId, chNode);
      }
      chNode.count++;
      chNode.items.push(h);
    }

    return [...courseMap.values()]
      .sort((a, b) => b.count - a.count)
      .map((cNode) => ({
        ...cNode,
        chapters: [...cNode.chapters.values()]
          .sort((a, b) => a.num - b.num)
          .map((ch) => ({
            ...ch,
            items: ch.items.sort((a, b) => a.lessonIndex - b.lessonIndex || b.score - a.score)
          }))
      }));
  };

  const compHits = searchLessonList(idx.compLessons, "comp");
  const microHits = searchLessonList(idx.microLessons, "micro");

  const quizHits = [];
  for (let i = 0; i < idx.quizItems.length; i++) {
    const q = idx.quizItems[i];
    const tagScore = scoreField(q.tagsNorm, tokens, qNorm, 80);
    const lessonScore = q.lessonTitleNorm ? scoreField(q.lessonTitleNorm, tokens, qNorm, 74) : 0;
    const stemScore = scoreField(q.stemNorm, tokens, qNorm, 60);

    let score = 0;
    let matchMeta = "";
    if (tagScore >= lessonScore && tagScore >= stemScore && tagScore > 0) {
      score = tagScore;
      matchMeta = "ریزمبحث";
    } else if (lessonScore >= stemScore && lessonScore > 0) {
      score = lessonScore;
      matchMeta = "مبحث";
    } else if (stemScore > 0) {
      score = stemScore;
      matchMeta = "صورت سؤال";
    }

    if (score > 0) {
      quizHits.push({
        kind: "quiz",
        score,
        courseId: q.courseId,
        courseFa: q.courseFa,
        chapterId: q.chapterId,
        chapterNum: q.chapterNum,
        chapterTitle: q.chapterTitle,
        lessonId: q.lessonId,
        subtopicKey: q.subtopicKey,
        subtopicTitle: q.subtopicTitle,
        subtopicIndex: q.subtopicIndex,
        qId: q.qId,
        art: q.art,
        title: q.title,
        examLabel: q.examLabel,
        matchMeta
      });
    }
  }

  const buildQuizTree = (hits) => {
    const courseMap = new Map();
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      let cNode = courseMap.get(h.courseId);
      if (!cNode) {
        cNode = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() };
        courseMap.set(h.courseId, cNode);
      }
      cNode.count++;
      let chNode = cNode.chapters.get(h.chapterId);
      if (!chNode) {
        chNode = { id: h.chapterId, num: h.chapterNum, title: h.chapterTitle, count: 0, subtopics: new Map() };
        cNode.chapters.set(h.chapterId, chNode);
      }
      chNode.count++;
      let sNode = chNode.subtopics.get(h.subtopicKey);
      if (!sNode) {
        sNode = { id: h.subtopicKey, title: h.subtopicTitle, index: h.subtopicIndex, items: [] };
        chNode.subtopics.set(h.subtopicKey, sNode);
      }
      sNode.items.push(h);
    }

    return [...courseMap.values()]
      .sort((a, b) => b.count - a.count)
      .map((cNode) => ({
        ...cNode,
        chapters: [...cNode.chapters.values()]
          .sort((a, b) => a.num - b.num)
          .map((ch) => ({
            ...ch,
            subtopics: [...ch.subtopics.values()]
              .sort((a, b) => a.index - b.index || b.items.length - a.items.length)
          }))
      }));
  };

  const practiceHits = [];
  for (let i = 0; i < idx.practiceItems.length; i++) {
    const p = idx.practiceItems[i];
    const s = p.isChapter
      ? scoreField(p.titleNorm, tokens, qNorm, 84)
      : (scoreField(p.titleNorm, tokens, qNorm, 94) || (allMatchFast(p.ctxNorm, tokens) ? 60 : 0));
    if (s > 0) {
      practiceHits.push({
        kind: "practice",
        score: s,
        bookId: p.bookId,
        bookFa: p.bookFa,
        bookArt: p.bookArt,
        partId: p.partId,
        partNum: p.partNum,
        partName: p.partName,
        chId: p.chId,
        chNum: p.chNum,
        chName: p.chName,
        mid: p.mid,
        microIndex: p.microIndex,
        art: p.art,
        title: p.title,
        isChapter: p.isChapter,
        matchMeta: p.isChapter ? "فصل" : "ریزمبحث"
      });
    }
  }

  const buildPracticeTree = (hits) => {
    const bookMap = new Map();
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      let bNode = bookMap.get(h.bookId);
      if (!bNode) {
        bNode = { id: h.bookId, title: h.bookFa, art: h.bookArt, count: 0, chapters: new Map() };
        bookMap.set(h.bookId, bNode);
      }
      bNode.count++;
      let chNode = bNode.chapters.get(h.chId);
      if (!chNode) {
        chNode = { id: h.chId, num: h.chNum, title: h.chName, art: h.art, count: 0, items: [] };
        bNode.chapters.set(h.chId, chNode);
      }
      chNode.count++;
      if (!h.isChapter) chNode.items.push(h);
    }

    return [...bookMap.values()]
      .sort((a, b) => b.count - a.count)
      .map((bNode) => ({
        ...bNode,
        chapters: [...bNode.chapters.values()]
          .sort((a, b) => a.num - b.num)
          .map((ch) => ({
            ...ch,
            items: ch.items.sort((a, b) => a.microIndex - b.microIndex)
          }))
      }));
  };

  const counts = {
    comp: compHits.length,
    micro: microHits.length,
    quiz: quizHits.length,
    practice: practiceHits.length
  };
  const total = counts.comp + counts.micro + counts.quiz + counts.practice;

  const needSuggestions = total === 0 || (tokens[tokens.length - 1].length >= 2 && tokens[tokens.length - 1].length <= 6);
  const suggestions = needSuggestions
    ? suggestTerms(rawQuery, 5, allowFuzzy && total === 0)
    : [];

  return {
    total,
    counts,
    groups: { comp: compHits, micro: microHits, quiz: quizHits, practice: practiceHits },
    trees: {
      comp: buildCourseTree(compHits),
      micro: buildCourseTree(microHits),
      quiz: buildQuizTree(quizHits),
      practice: buildPracticeTree(practiceHits)
    },
    suggestions
  };
}

async function launchQuestionDirectly(courseId, chapterId, lessonId, qId) {
  let qBundle = state.courseQuestionsCache.get(courseId);
  if (!qBundle) {
    qBundle = await fetchCourseQuestions(courseId);
  }
  const filtered = (qBundle?.questions || []).filter((q) => {
    if (chapterId && q.chapter_id !== chapterId) return false;
    if (lessonId && q.lesson_id !== lessonId) return false;
    return true;
  });
  const qIdx = Math.max(0, filtered.findIndex((q) => q.q_id === qId));
  state.selectedQuizCourseId = courseId;
  state.quizMode = "chapter";
  state.quizExamGroup = null;
  state.quizChapterId = chapterId;
  state.quizLessonId = lessonId || null;
  state.quizIndex = qIdx;
  state.quizPalettePage = Math.floor(qIdx / 20);
  state.quizPaletteOpen = false;
  state.quizShowMeta = false;
  state.quizCurrentPick = null;
  state.view = "quiz";
  hooks.render(true, true);
}

function resolveActiveTab(counts, requestedFilter) {
  const validKeys = SEARCH_TABS.map((t) => t.key);
  if (validKeys.includes(requestedFilter)) return requestedFilter;
  const firstWithHits = SEARCH_TABS.find((t) => counts[t.key] > 0);
  return firstWithHits ? firstWithHits.key : "comp";
}

function renderLessonNodeHtml(h, modeRaw) {
  if (h.isChapterStub) {
    return `
      <button type="button" class="srch-leaf-btn" data-srch-open-lesson="${modeRaw}|${h.courseId}|${h.unitId}|">
        <span class="srch-leaf-num"><bdi dir="ltr">${h.chapterNum || "•"}</bdi></span>
        <span class="srch-leaf-copy">
          <span class="srch-leaf-title">${escapeHtml(h.title)}</span>
        </span>
      </button>
    `;
  }
  const metaChip = h.matchMeta && h.matchMeta !== "مبحث" ? `<span class="srch-match-tag">${escapeHtml(h.matchMeta)}</span>` : "";
  const snippetHtml = h.snippet ? `<span class="srch-item-snippet">${escapeHtml(h.snippet)}</span>` : "";
  return `
    <button type="button" class="srch-leaf-btn" data-srch-open-lesson="${modeRaw}|${h.courseId}|${h.unitId}|${h.lessonId}">
      <span class="srch-leaf-num"><bdi dir="ltr">${h.lessonIndex || "•"}</bdi></span>
      <span class="srch-leaf-copy">
        <span class="srch-leaf-title-row">
          <span class="srch-leaf-title">${escapeHtml(h.title)}</span>
          ${metaChip}
        </span>
        ${snippetHtml}
      </span>
    </button>
  `;
}

function renderCappedList(key, items, renderItem) {
  const expanded = expandedLeafKeys.has(key);
  const shown = expanded || items.length <= MAX_VISIBLE_LEAVES ? items : items.slice(0, MAX_VISIBLE_LEAVES);
  const remain = items.length - shown.length;
  const moreBtn = remain > 0
    ? `<button type="button" class="srch-leaf-btn srch-more-btn" data-srch-show-all="${escapeHtml(key)}"><span class="srch-leaf-copy"><span class="srch-leaf-title">نمایش ${remain} مورد دیگر</span></span></button>`
    : "";
  return shown.map(renderItem).join("") + moreBtn;
}

function renderCourseChapterInner(ch, modeKey, chKey) {
  return renderCappedList(chKey, ch.items, (h) => renderLessonNodeHtml(h, modeKey));
}

function renderCourseChaptersHtml(cNode, modeKey, openKeys) {
  return cNode.chapters.map((ch) => {
    const chKey = `${modeKey}:ch:${cNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    lastAccPayloads.set(chKey, { kind: "course-ch", modeKey, ch });
    return `
      <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
        <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
          <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${ch.count}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner" data-srch-inner="${chKey}">
            ${chOpen ? renderCourseChapterInner(ch, modeKey, chKey) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderCourseTreeHtml(nodes, modeKey, openKeys) {
  const singleCourse = nodes.length === 1;
  return nodes.map((cNode) => {
    const cKey = `${modeKey}:c:${cNode.id}`;
    const cOpen = openKeys.has(cKey) || (singleCourse && !openKeys.has(`!${cKey}`));
    lastAccPayloads.set(cKey, { kind: "course", modeKey, cNode });
    return `
      <div class="srch-acc-course ${cOpen ? "is-open" : ""}" data-srch-acc="${cKey}">
        <button type="button" class="srch-acc-course-head" data-srch-toggle="${cKey}" aria-expanded="${cOpen}">
          <span class="srch-acc-course-start">
            <img class="srch-item-art" src="${cNode.art || SECTION_ART.psychiatry}" alt="" width="28" height="28" loading="lazy" decoding="async" />
            <span class="srch-acc-course-title">${escapeHtml(cNode.title)}</span>
          </span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${cNode.count}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner srch-acc-chapters" data-srch-inner="${cKey}">
            ${cOpen ? renderCourseChaptersHtml(cNode, modeKey, openKeys) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderQuizSubInner(sub, sKey) {
  return renderCappedList(sKey, sub.items, (q) => `
    <button type="button" class="srch-leaf-btn is-quiz-leaf" data-srch-jump-q="${q.courseId}|${q.chapterId}|${q.lessonId}|${q.qId}">
      <span class="srch-q-dot" aria-hidden="true">${Ico("quiz")}</span>
      <span class="srch-leaf-copy">
        <span class="srch-leaf-title">${escapeHtml(q.title)}</span>
        <span class="srch-leaf-meta">${escapeHtml(q.examLabel)}</span>
      </span>
    </button>
  `);
}

function renderQuizSubsHtml(cNode, ch, openKeys) {
  return ch.subtopics.map((sub) => {
    const sKey = `quiz:s:${cNode.id}:${ch.id}:${sub.id}`;
    const sOpen = openKeys.has(sKey);
    lastAccPayloads.set(sKey, { kind: "quiz-sub", sub });
    return `
      <div class="srch-acc-sub ${sOpen ? "is-open" : ""}" data-srch-acc="${sKey}">
        <button type="button" class="srch-acc-sub-head" data-srch-toggle="${sKey}" aria-expanded="${sOpen}">
          <span class="srch-acc-sub-title">${escapeHtml(sub.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${sub.items.length}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner" data-srch-inner="${sKey}">
            ${sOpen ? renderQuizSubInner(sub, sKey) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderQuizChaptersHtml(cNode, openKeys) {
  return cNode.chapters.map((ch) => {
    const chKey = `quiz:ch:${cNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    lastAccPayloads.set(chKey, { kind: "quiz-ch", cNode, ch });
    return `
      <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
        <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
          <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${ch.count}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner srch-acc-subs" data-srch-inner="${chKey}">
            ${chOpen ? renderQuizSubsHtml(cNode, ch, openKeys) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderQuizTreeHtml(nodes, openKeys) {
  const singleCourse = nodes.length === 1;
  return nodes.map((cNode) => {
    const cKey = `quiz:c:${cNode.id}`;
    const cOpen = openKeys.has(cKey) || (singleCourse && !openKeys.has(`!${cKey}`));
    lastAccPayloads.set(cKey, { kind: "quiz-course", cNode });
    return `
      <div class="srch-acc-course ${cOpen ? "is-open" : ""}" data-srch-acc="${cKey}">
        <button type="button" class="srch-acc-course-head" data-srch-toggle="${cKey}" aria-expanded="${cOpen}">
          <span class="srch-acc-course-start">
            <img class="srch-item-art" src="${cNode.art || SECTION_ART.psychiatry}" alt="" width="28" height="28" loading="lazy" decoding="async" />
            <span class="srch-acc-course-title">${escapeHtml(cNode.title)}</span>
          </span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${cNode.count}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner srch-acc-chapters" data-srch-inner="${cKey}">
            ${cOpen ? renderQuizChaptersHtml(cNode, openKeys) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderPracticeChapterInner(bNode, ch, chKey) {
  return renderCappedList(chKey, ch.items, (m) => `
    <button type="button" class="srch-leaf-btn" data-srch-open-book="${bNode.id}|${ch.id}|${m.mid}">
      <span class="srch-leaf-num"><bdi dir="ltr">${m.microIndex || "•"}</bdi></span>
      <span class="srch-leaf-copy">
        <span class="srch-leaf-title">${escapeHtml(m.title)}</span>
      </span>
    </button>
  `);
}

function renderPracticeChaptersHtml(bNode, openKeys) {
  return bNode.chapters.map((ch) => {
    const chKey = `practice:ch:${bNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    if (!ch.items.length) {
      return `
        <button type="button" class="srch-leaf-btn" data-srch-open-book="${bNode.id}|${ch.id}|">
          <span class="srch-leaf-num"><bdi dir="ltr">${ch.num}</bdi></span>
          <span class="srch-leaf-copy">
            <span class="srch-leaf-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
          </span>
        </button>
      `;
    }
    lastAccPayloads.set(chKey, { kind: "practice-ch", bNode, ch });
    return `
      <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
        <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
          <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${ch.items.length}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner" data-srch-inner="${chKey}">
            ${chOpen ? renderPracticeChapterInner(bNode, ch, chKey) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderPracticeTreeHtml(nodes, openKeys) {
  const singleBook = nodes.length === 1;
  return nodes.map((bNode) => {
    const bKey = `practice:b:${bNode.id}`;
    const bOpen = openKeys.has(bKey) || (singleBook && !openKeys.has(`!${bKey}`));
    lastAccPayloads.set(bKey, { kind: "practice-book", bNode });
    return `
      <div class="srch-acc-course ${bOpen ? "is-open" : ""}" data-srch-acc="${bKey}">
        <button type="button" class="srch-acc-course-head" data-srch-toggle="${bKey}" aria-expanded="${bOpen}">
          <span class="srch-acc-course-start">
            <img class="srch-item-art" src="${bNode.art}" alt="" width="28" height="28" loading="lazy" decoding="async" />
            <span class="srch-acc-course-title" dir="ltr">${escapeHtml(bNode.title)}</span>
          </span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${bNode.count}</bdi></span>
            <span class="srch-acc-chev" aria-hidden="true">▼</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner srch-acc-chapters" data-srch-inner="${bKey}">
            ${bOpen ? renderPracticeChaptersHtml(bNode, openKeys) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderPayloadInnerHtml(key, payload) {
  if (!payload) return "";
  if (payload.kind === "course") return renderCourseChaptersHtml(payload.cNode, payload.modeKey, openTreeKeys);
  if (payload.kind === "course-ch") return renderCourseChapterInner(payload.ch, payload.modeKey, key);
  if (payload.kind === "quiz-course") return renderQuizChaptersHtml(payload.cNode, openTreeKeys);
  if (payload.kind === "quiz-ch") return renderQuizSubsHtml(payload.cNode, payload.ch, openTreeKeys);
  if (payload.kind === "quiz-sub") return renderQuizSubInner(payload.sub, key);
  if (payload.kind === "practice-book") return renderPracticeChaptersHtml(payload.bNode, openTreeKeys);
  if (payload.kind === "practice-ch") return renderPracticeChapterInner(payload.bNode, payload.ch, key);
  return "";
}

export function renderSearchResultsHtml(rawQuery, filter = "", opts = {}) {
  const trimmed = rawQuery.trim();
  if (!trimmed) return "";

  const qNorm = normalizeSearchText(trimmed);
  lastRawQuery = trimmed;
  if (qNorm !== lastTreeQuery) {
    lastTreeQuery = qNorm;
    openTreeKeys.clear();
    expandedLeafKeys.clear();
  }
  lastAccPayloads.clear();

  const res = runFullSearch(trimmed, opts);
  const activeTab = resolveActiveTab(res.counts, filter);
  const warmingHtml = !corpusFullyLoaded && isSearchCorpusWarming()
    ? `<span class="srch-warm-line" aria-hidden="true"></span>`
    : "";

  const tabsHtml = `
    <div class="srch-filter-row" role="tablist" aria-label="نتایج بر اساس بخش">
      ${SEARCH_TABS.map((t) => `
        <button type="button" role="tab" aria-selected="${activeTab === t.key}" class="srch-ftab ${activeTab === t.key ? "active" : ""}" data-srch-filter="${t.key}">
          <span dir="ltr">${t.label}</span>
          <span class="srch-ftab-cnt"><bdi dir="ltr">${res.counts[t.key]}</bdi></span>
        </button>
      `).join("")}
    </div>
  `;

  const suggestHtml = res.suggestions.length
    ? `
      <div class="srch-suggest-row" role="list" aria-label="پیشنهاد واژه">
        ${res.suggestions.map((term) => `<button type="button" class="srch-chip" data-srch-suggestion="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}
      </div>
    `
    : "";

  const headHtml = `<div class="srch-panel-head">${warmingHtml}${tabsHtml}${suggestHtml}</div>`;

  const activeTree = res.trees[activeTab] || [];
  if (!activeTree.length) {
    const label = SEARCH_TABS.find((t) => t.key === activeTab)?.label || "";
    const statusText = !corpusFullyLoaded && isSearchCorpusWarming()
      ? `در حال تکمیل نتایج...`
      : `در <bdi dir="ltr">${label}</bdi> نتیجه‌ای پیدا نشد.`;
    return `${headHtml}
      <div class="srch-scroll-body">
        <div class="srch-empty-guide">
          <div class="srch-empty-title">${statusText}</div>
        </div>
      </div>
    `;
  }

  const treeHtml = activeTab === "quiz"
    ? renderQuizTreeHtml(activeTree, openTreeKeys)
    : (activeTab === "practice"
      ? renderPracticeTreeHtml(activeTree, openTreeKeys)
      : renderCourseTreeHtml(activeTree, activeTab, openTreeKeys));

  return `${headHtml}<div class="srch-scroll-body"><div class="srch-tree-wrap">${treeHtml}</div></div>`;
}

function bindSubtreeActions(scope, opts) {
  const { onNavigate, markPendingJump } = opts;

  scope.querySelectorAll("[data-srch-show-all]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const key = btn.dataset.srchShowAll;
      expandedLeafKeys.add(key);
      const inner = btn.closest("[data-srch-inner]");
      const payload = lastAccPayloads.get(key);
      if (inner && payload) {
        inner.innerHTML = renderPayloadInnerHtml(key, payload);
        bindSubtreeActions(inner, opts);
      }
    };
  });

  scope.querySelectorAll("[data-srch-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.srchToggle;
      const box = btn.closest("[data-srch-acc]");
      if (!box) return;
      const willOpen = !box.classList.contains("is-open");
      if (willOpen) {
        openTreeKeys.add(key);
        openTreeKeys.delete(`!${key}`);
        const safeKey = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(key) : key.replace(/"/g, '\\"');
        const inner = box.querySelector(`[data-srch-inner="${safeKey}"]`);
        if (inner && !inner.childElementCount) {
          const payload = lastAccPayloads.get(key);
          if (payload) {
            inner.innerHTML = renderPayloadInnerHtml(key, payload);
            bindSubtreeActions(inner, opts);
          }
        }
      } else {
        openTreeKeys.delete(key);
        openTreeKeys.add(`!${key}`);
      }
      box.classList.toggle("is-open", willOpen);
      btn.setAttribute("aria-expanded", String(willOpen));
    };
  });

  scope.querySelectorAll("[data-srch-open-lesson]").forEach((btn) => {
    btn.onclick = async () => {
      const [modeRaw, cId, uId, lId] = btn.dataset.srchOpenLesson.split("|");
      const mode = modeRaw === "micro" ? "micro" : "comprehensive";
      markPendingJump();
      onNavigate?.();
      if (lId) await openCourseLessonById(cId, uId, lId, mode, 0);
      else await openCourseUnit(cId, uId, mode, 0, 0, true);
    };
  });

  scope.querySelectorAll("[data-srch-jump-q]").forEach((btn) => {
    btn.onclick = async () => {
      const [cId, chId, lId, qId] = btn.dataset.srchJumpQ.split("|");
      state.pendingSearchJump = null;
      onNavigate?.();
      await launchQuestionDirectly(cId, chId, lId, qId);
    };
  });

  scope.querySelectorAll("[data-srch-open-book]").forEach((btn) => {
    btn.onclick = async () => {
      const [bId, chId, mid] = btn.dataset.srchOpenBook.split("|");
      markPendingJump();
      onNavigate?.();
      if (mid) {
        if (bId === "mcgee") await openMicroById(mid, 0);
        else await openBookMicroById(bId, mid, 0);
      } else {
        if (bId === "mcgee") await openChapter(chId, 0, 0, true);
        else await openBookChapter(bId, chId, 0, 0, true);
      }
    };
  });
}

export function bindSearchResultsActions(container, { onNavigate, onSuggestion, onFilter, query } = {}) {
  if (!container) return;
  const activeQuery = String(query ?? lastRawQuery ?? "").trim();
  const markPendingJump = () => {
    if (activeQuery) {
      state.pendingSearchJump = { query: activeQuery, ts: Date.now() };
    } else {
      state.pendingSearchJump = null;
    }
  };
  lastActiveBindOpts = { onNavigate, markPendingJump };

  container.querySelectorAll("[data-srch-suggestion]").forEach((btn) => {
    btn.onclick = () => onSuggestion?.(btn.dataset.srchSuggestion);
  });
  container.querySelectorAll("[data-srch-filter]").forEach((btn) => {
    btn.onclick = () => onFilter?.(btn.dataset.srchFilter);
  });

  bindSubtreeActions(container, lastActiveBindOpts);
}
