/* Full-Corpus Search Engine: Deep (comp), Flash (micro), Quiz, M.D + Hierarchical Collapsible Tree & Fuzzy Suggestions */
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
let corpusReady = false;
let searchIndex = null;

// Preserve accordion open/closed state while interacting with the same query
let lastTreeQuery = "";
const openTreeKeys = new Set();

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

function stripMarkdown(md) {
  return String(md || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~|]+/g, " ")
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

function buildSnippet(plainText, normQuery, maxLen = 88) {
  const raw = String(plainText || "");
  if (!raw) return "";
  const norm = normalizeSearchText(raw);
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

export function buildSearchIndex() {
  const chapters = [];
  const compLessons = [];
  const microLessons = [];
  const quizItems = [];
  const practiceItems = [];
  const vocabMap = new Map();

  for (const c of AVAILABLE_COURSES) {
    const idx = state.courseIndexCache.get(c.id);
    const chList = Array.isArray(idx?.chapters) ? idx.chapters : [];
    const chMetaById = new Map();
    const lessonMetaById = new Map();
    const qCountsByLesson = new Map();
    const qCountsByChapter = new Map();

    const qBundle = state.courseQuestionsCache.get(c.id);
    const allQs = Array.isArray(qBundle?.questions) ? qBundle.questions : [];
    for (const q of allQs) {
      qCountsByChapter.set(q.chapter_id, (qCountsByChapter.get(q.chapter_id) || 0) + 1);
      if (q.lesson_id) qCountsByLesson.set(q.lesson_id, (qCountsByLesson.get(q.lesson_id) || 0) + 1);
    }

    for (const ch of chList) {
      chMetaById.set(ch.unit_id, ch);
      const chTitle = cleanTitle(ch.title_fa || ch.title || "");
      const chNorm = normalizeSearchText(`${chTitle} ${c.titleFa} ${c.titleEn} فصل ${ch.number}`);
      const qCount = qCountsByChapter.get(ch.unit_id) || ch.question_count || 0;
      addVocab(vocabMap, chTitle, 8);
      chapters.push({
        courseId: c.id,
        courseFa: c.titleFa,
        unitId: ch.unit_id,
        number: Number(ch.number) || 0,
        title: chTitle,
        norm: chNorm,
        titleNorm: normalizeSearchText(chTitle),
        art: c.art,
        lessonCount: ch.lesson_count || 0,
        qCount
      });

      const unitData = state.courseChapterCache.get(`${c.id}:${ch.unit_id}`);
      if (!unitData) continue;

      const indexLessons = (list, target, modeKey) => {
        (list || []).forEach((l, li) => {
          const lTitle = cleanTitle(l.title || "");
          const lIndex = Number(l.index) || (li + 1);
          if (!lessonMetaById.has(l.lesson_id)) {
            lessonMetaById.set(l.lesson_id, {
              title: lTitle,
              titleNorm: normalizeSearchText(lTitle),
              index: lIndex
            });
          }
          const titleNorm = normalizeSearchText(lTitle);
          const headings = extractHeadings(l.markdown);
          const headingsNorm = headings.map((h) => ({ raw: h, norm: normalizeSearchText(h) }));
          const plain = stripMarkdown(l.markdown);
          const plainNorm = normalizeSearchText(plain);
          addVocab(vocabMap, lTitle, 10);
          for (const h of headings) addVocab(vocabMap, h, 5);
          addVocab(vocabMap, plain.slice(0, 6000), 1);

          target.push({
            mode: modeKey,
            courseId: c.id,
            courseFa: c.titleFa,
            unitId: ch.unit_id,
            chapterNum: Number(ch.number) || 0,
            chapterTitle: chTitle,
            lessonId: l.lesson_id,
            lessonIndex: lIndex,
            title: lTitle,
            titleNorm,
            ctxNorm: normalizeSearchText(`${lTitle} ${chTitle} ${c.titleFa}`),
            headings: headingsNorm,
            plain,
            plainNorm,
            art: c.art,
            qCount: qCountsByLesson.get(l.lesson_id) || 0
          });
        });
      };

      indexLessons(unitData.comprehensive_lessons, compLessons, "comp");
      indexLessons(unitData.micro_lessons, microLessons, "micro");
    }

    for (const q of allQs) {
      const chMeta = chMetaById.get(q.chapter_id);
      const chTitle = cleanTitle(chMeta?.title_fa || chMeta?.title || "");
      const lessonMeta = q.lesson_id ? lessonMetaById.get(q.lesson_id) : null;
      const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
      const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
      const tagsStr = tags.join(" · ");
      const subtopicTitle = lessonMeta?.title || tags[0] || "سوالات متفرقه";
      const subtopicKey = q.lesson_id || `tag:${normalizeSearchText(tags[0] || "other")}`;
      const subtopicIndex = lessonMeta?.index || 999;

      addVocab(vocabMap, tagsStr, 7);
      addVocab(vocabMap, stem, 2);

      // Intentionally excludes distractor options & explanation prose to keep quiz results focused and clean
      quizItems.push({
        courseId: c.id,
        courseFa: c.titleFa,
        chapterId: q.chapter_id,
        chapterNum: Number(chMeta?.number) || 0,
        chapterTitle: chTitle,
        lessonId: q.lesson_id || "",
        subtopicKey,
        subtopicTitle,
        subtopicIndex,
        qId: q.q_id,
        art: c.art,
        stem,
        stemNorm: normalizeSearchText(stem),
        tagsStr,
        tagsNorm: normalizeSearchText(tagsStr),
        lessonTitleNorm: lessonMeta?.titleNorm || "",
        examLabel: q.exam_label || q.exam_type || "آزمون"
      });
    }
  }

  for (const book of PRACTICE_RESOURCES) {
    const bIdx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
    if (!Array.isArray(bIdx?.parts)) continue;
    for (const part of bIdx.parts) {
      const partName = cleanTitle(part.title_fa || part.title || "");
      const partNum = Number(part.index) || 0;
      const art = book.id === "mcgee" ? (PART_WEB_ICONS[part.id] || book.art) : book.art;
      for (const ch of (part.chapters || [])) {
        const chName = cleanTitle(ch.title_fa || ch.title || "");
        const chNum = Number(ch.number) || 0;
        addVocab(vocabMap, chName, 7);
        practiceItems.push({
          isChapter: true,
          bookId: book.id,
          bookFa: book.titleFa,
          bookArt: book.art,
          partId: part.id,
          partNum,
          partName,
          chId: ch.id,
          chNum,
          chName,
          mid: "",
          microIndex: 0,
          title: `فصل ${ch.number}: ${chName}`,
          titleNorm: normalizeSearchText(`${ch.title || ""} ${chName}`),
          ctxNorm: normalizeSearchText(`${ch.title || ""} ${chName} ${partName} ${book.titleFa}`),
          art,
          sub: `${book.titleFa} · ${partName}`
        });
        (ch.micro_titles || []).forEach((m, mi) => {
          const mTitle = cleanTitle(m.title || "");
          addVocab(vocabMap, mTitle, 6);
          practiceItems.push({
            isChapter: false,
            bookId: book.id,
            bookFa: book.titleFa,
            bookArt: book.art,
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
            ctxNorm: normalizeSearchText(`${mTitle} ${chName} ${partName} ${book.titleFa}`),
            art,
            sub: `${book.titleFa} · فصل ${ch.number}: ${chName}`
          });
        });
      }
    }
  }

  const vocab = [...vocabMap.values()].sort((a, b) => b.freq - a.freq);
  const vocabByLen = new Map();
  for (const v of vocab) {
    const l = v.norm.length;
    let bucket = vocabByLen.get(l);
    if (!bucket) { bucket = []; vocabByLen.set(l, bucket); }
    bucket.push(v);
  }

  searchIndex = { chapters, compLessons, microLessons, quizItems, practiceItems, vocabMap, vocabByLen };
  return searchIndex;
}

export function rebuildSearchIndex() {
  searchIndex = null;
  return buildSearchIndex();
}

export function isSearchCorpusReady() {
  return corpusReady;
}

export async function ensureSearchCorpus() {
  if (corpusReady && searchIndex) return;
  if (corpusWarmPromise) return corpusWarmPromise;

  corpusWarmPromise = (async () => {
    await Promise.all([ensureAllCourseIndexes(), ensureAllBookIndexes()]);

    const tasks = [];
    for (const c of AVAILABLE_COURSES) {
      tasks.push(fetchCourseQuestions(c.id).catch(() => null));
      const idx = state.courseIndexCache.get(c.id);
      for (const ch of (Array.isArray(idx?.chapters) ? idx.chapters : [])) {
        if (!state.courseChapterCache.has(`${c.id}:${ch.unit_id}`)) {
          tasks.push(fetchCourseChapter(c.id, ch.unit_id).catch(() => null));
        }
      }
    }
    await Promise.all(tasks);
    corpusReady = true;
    buildSearchIndex();
  })().finally(() => {
    corpusWarmPromise = null;
  });

  return corpusWarmPromise;
}

export function damerauLevenshtein(a, b, maxDist = 3) {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (!al) return bl;
  if (!bl) return al;

  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;

  for (let i = 1; i <= al; i++) {
    let rowMin = maxDist + 1;
    const ac = a[i - 1];
    for (let j = 1; j <= bl; j++) {
      const bc = b[j - 1];
      const cost = ac === bc ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && ac === b[j - 2] && a[i - 2] === bc) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[al][bl];
}

function maxDistForLength(len) {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  if (len <= 7) return 2;
  return 3;
}

export function suggestTerms(rawQuery, max = 5) {
  const idx = searchIndex || buildSearchIndex();
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return [];
  const tokens = qNorm.split(" ").filter((t) => t.length >= 3);
  if (!tokens.length) return [];

  const missingTokens = tokens.filter((t) => !idx.vocabMap.has(t));
  const targets = missingTokens.length ? missingTokens : [tokens.sort((a, b) => b.length - a.length)[0]];

  const candidates = new Map();
  for (const target of targets) {
    const maxDist = maxDistForLength(target.length);
    if (maxDist <= 0) continue;
    const minL = Math.max(3, target.length - maxDist);
    const maxL = target.length + maxDist;

    for (let len = minL; len <= maxL; len++) {
      const bucket = idx.vocabByLen.get(len);
      if (!bucket) continue;
      for (const entry of bucket) {
        if (entry.norm === target) continue;
        const dist = damerauLevenshtein(target, entry.norm, maxDist);
        if (dist <= maxDist) {
          const prefixBonus = entry.norm[0] === target[0] ? 0.35 : 0;
          const rankScore = dist - prefixBonus - Math.min(0.6, Math.log10(entry.freq + 1) * 0.25);
          const key = normalizeSearchText(entry.display);
          const prev = candidates.get(key);
          if (!prev || rankScore < prev.rankScore) {
            candidates.set(key, { term: entry.display, dist, freq: entry.freq, rankScore });
          }
        }
      }
    }
  }

  return [...candidates.values()]
    .sort((a, b) => a.rankScore - b.rankScore || b.freq - a.freq)
    .slice(0, max)
    .map((x) => x.term);
}

function scoreField(normText, tokens, fullQuery, baseScore) {
  if (!normText) return 0;
  if (!tokens.every((t) => normText.includes(t))) return 0;
  let bonus = 0;
  if (normText === fullQuery) bonus += 24;
  else if (normText.startsWith(fullQuery)) bonus += 14;
  else if (normText.includes(fullQuery)) bonus += 8;
  return baseScore + bonus;
}

/**
 * Searches across Deep (comp), Flash (micro), Quiz (tags/lesson title/stem ONLY), and M.D (books).
 * Returns flat groups plus ordered hierarchical trees:
 *   - comp/micro: Course -> Chapter (ordered by chapter number) -> Lessons (ordered by lesson index)
 *   - quiz:       Course -> Chapter (ordered) -> Subtopics (ordered) -> Questions
 *   - practice:   Book -> Part (ordered) -> Chapter (ordered) -> Micro-topics (ordered)
 */
export function runFullSearch(rawQuery) {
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

  const idx = searchIndex || buildSearchIndex();
  const tokens = qNorm.split(" ").filter(Boolean);
  const allMatch = (hay) => tokens.every((t) => hay.includes(t));

  const searchLessonList = (list, modeKey) => {
    const out = [];
    const seen = new Set();

    for (const l of list) {
      let bestScore = 0;
      let matchMeta = "";
      let snippet = "";

      const tScore = scoreField(l.titleNorm, tokens, qNorm, 100);
      if (tScore) {
        bestScore = tScore;
        matchMeta = "مبحث";
      } else {
        const chScore = scoreField(l.ctxNorm, tokens, qNorm, 80);
        if (chScore) {
          bestScore = chScore;
          matchMeta = "فصل";
        }
      }

      if (!bestScore && l.headings.length) {
        for (const h of l.headings) {
          const hs = scoreField(h.norm, tokens, qNorm, 48);
          if (hs > bestScore) {
            bestScore = hs;
            matchMeta = "سرتیتر";
            snippet = h.raw;
          }
        }
      }

      if (!bestScore && l.plainNorm && allMatch(l.plainNorm)) {
        bestScore = 26 + (l.plainNorm.includes(qNorm) ? 6 : 0);
        matchMeta = "متن درس";
        snippet = buildSnippet(l.plain, qNorm, 84);
      }

      if (bestScore > 0) {
        const k = `${modeKey}:${l.courseId}:${l.unitId}:${l.lessonId}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({
            kind: modeKey,
            score: bestScore,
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
            snippet,
            qCount: l.qCount
          });
        }
      }
    }

    return out;
  };

  const buildCourseTree = (hits) => {
    const courseMap = new Map();
    for (const h of hits) {
      let cNode = courseMap.get(h.courseId);
      if (!cNode) {
        cNode = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() };
        courseMap.set(h.courseId, cNode);
      }
      cNode.count++;
      let chNode = cNode.chapters.get(h.unitId);
      if (!chNode) {
        chNode = {
          id: h.unitId,
          num: h.chapterNum,
          title: h.chapterTitle,
          count: 0,
          items: []
        };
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

  // Focused Quiz matching: ONLY tags/subtopic, mapped lesson title, or question stem (no distractors/explanation prose)
  const quizHits = [];
  for (const q of idx.quizItems) {
    let score = 0;
    let matchMeta = "";
    const tagScore = scoreField(q.tagsNorm, tokens, qNorm, 80);
    const lessonScore = scoreField(q.lessonTitleNorm, tokens, qNorm, 74);
    const stemScore = scoreField(q.stemNorm, tokens, qNorm, 60);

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
        title: q.stem.length > 96 ? `${q.stem.slice(0, 96)}…` : q.stem,
        examLabel: q.examLabel,
        matchMeta
      });
    }
  }

  const buildQuizTree = (hits) => {
    const courseMap = new Map();
    for (const h of hits) {
      let cNode = courseMap.get(h.courseId);
      if (!cNode) {
        cNode = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() };
        courseMap.set(h.courseId, cNode);
      }
      cNode.count++;
      let chNode = cNode.chapters.get(h.chapterId);
      if (!chNode) {
        chNode = {
          id: h.chapterId,
          num: h.chapterNum,
          title: h.chapterTitle,
          count: 0,
          subtopics: new Map()
        };
        cNode.chapters.set(h.chapterId, chNode);
      }
      chNode.count++;
      let sNode = chNode.subtopics.get(h.subtopicKey);
      if (!sNode) {
        sNode = {
          id: h.subtopicKey,
          title: h.subtopicTitle,
          index: h.subtopicIndex,
          items: []
        };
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

  // Practice books (McGee & Bates)
  const practiceHits = [];
  for (const p of idx.practiceItems) {
    const s = p.isChapter
      ? scoreField(p.titleNorm, tokens, qNorm, 84)
      : (scoreField(p.titleNorm, tokens, qNorm, 94) || scoreField(p.ctxNorm, tokens, qNorm, 60));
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
    for (const h of hits) {
      let bNode = bookMap.get(h.bookId);
      if (!bNode) {
        bNode = { id: h.bookId, title: h.bookFa, art: h.bookArt, count: 0, chapters: new Map() };
        bookMap.set(h.bookId, bNode);
      }
      bNode.count++;
      let chNode = bNode.chapters.get(h.chId);
      if (!chNode) {
        chNode = {
          id: h.chId,
          num: h.chNum,
          title: h.chName,
          art: h.art,
          count: 0,
          items: []
        };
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

  const hasUnknownToken = tokens.some((t) => t.length >= 3 && !idx.vocabMap.has(t));
  const suggestions = (total === 0 || (hasUnknownToken && total < 5))
    ? suggestTerms(rawQuery, 5)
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

function launchQuestionDirectly(courseId, chapterId, lessonId, qId) {
  const qBundle = state.courseQuestionsCache.get(courseId);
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
  if (validKeys.includes(requestedFilter) && (counts[requestedFilter] > 0 || requestedFilter === "comp" && !counts.micro && !counts.quiz && !counts.practice)) {
    return requestedFilter;
  }
  if (validKeys.includes(requestedFilter) && requestedFilter !== "all") {
    return requestedFilter;
  }
  const firstWithHits = SEARCH_TABS.find((t) => counts[t.key] > 0);
  return firstWithHits ? firstWithHits.key : "comp";
}

function renderLessonNodeHtml(h, modeRaw) {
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

function renderCourseTreeHtml(nodes, modeKey, openKeys) {
  const singleCourse = nodes.length === 1;
  return nodes.map((cNode) => {
    const cKey = `${modeKey}:c:${cNode.id}`;
    const cOpen = openKeys.has(cKey) || (singleCourse && !openKeys.has(`!${cKey}`));
    const chaptersHtml = cNode.chapters.map((ch) => {
      const chKey = `${modeKey}:ch:${cNode.id}:${ch.id}`;
      const chOpen = openKeys.has(chKey);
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
            <div class="srch-acc-inner">
              ${ch.items.map((h) => renderLessonNodeHtml(h, modeKey)).join("")}
            </div>
          </div>
        </div>
      `;
    }).join("");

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
          <div class="srch-acc-inner srch-acc-chapters">
            ${chaptersHtml}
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

    const chaptersHtml = cNode.chapters.map((ch) => {
      const chKey = `quiz:ch:${cNode.id}:${ch.id}`;
      const chOpen = openKeys.has(chKey);

      const subHtml = ch.subtopics.map((sub) => {
        const sKey = `quiz:s:${cNode.id}:${ch.id}:${sub.id}`;
        const sOpen = openKeys.has(sKey);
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
              <div class="srch-acc-inner">
                ${sub.items.map((q) => `
                  <button type="button" class="srch-leaf-btn is-quiz-leaf" data-srch-jump-q="${q.courseId}|${q.chapterId}|${q.lessonId}|${q.qId}">
                    <span class="srch-q-dot" aria-hidden="true">${Ico("quiz")}</span>
                    <span class="srch-leaf-copy">
                      <span class="srch-leaf-title">${escapeHtml(q.title)}</span>
                      <span class="srch-leaf-meta">${escapeHtml(q.examLabel)}</span>
                    </span>
                  </button>
                `).join("")}
              </div>
            </div>
          </div>
        `;
      }).join("");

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
            <div class="srch-acc-inner srch-acc-subs">
              ${subHtml}
            </div>
          </div>
        </div>
      `;
    }).join("");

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
          <div class="srch-acc-inner srch-acc-chapters">
            ${chaptersHtml}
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

    const chaptersHtml = bNode.chapters.map((ch) => {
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
            <div class="srch-acc-inner">
              ${ch.items.map((m) => `
                <button type="button" class="srch-leaf-btn" data-srch-open-book="${bNode.id}|${ch.id}|${m.mid}">
                  <span class="srch-leaf-num"><bdi dir="ltr">${m.microIndex || "•"}</bdi></span>
                  <span class="srch-leaf-copy">
                    <span class="srch-leaf-title">${escapeHtml(m.title)}</span>
                  </span>
                </button>
              `).join("")}
            </div>
          </div>
        </div>
      `;
    }).join("");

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
          <div class="srch-acc-inner srch-acc-chapters">
            ${chaptersHtml}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

export function renderSearchResultsHtml(rawQuery, filter = "") {
  const trimmed = rawQuery.trim();
  if (!trimmed) return "";

  const qNorm = normalizeSearchText(trimmed);
  if (qNorm !== lastTreeQuery) {
    lastTreeQuery = qNorm;
    openTreeKeys.clear();
  }

  const res = runFullSearch(trimmed);
  const activeTab = resolveActiveTab(res.counts, filter);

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
      <div class="srch-suggest-box">
        <div class="srch-suggest-label">آیا منظور شما این واژه‌ها بود؟</div>
        <div class="srch-chips-row">
          ${res.suggestions.map((term) => `<button type="button" class="srch-chip" data-srch-suggestion="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}
        </div>
      </div>
    `
    : "";

  const activeTree = res.trees[activeTab] || [];
  if (!activeTree.length) {
    const label = SEARCH_TABS.find((t) => t.key === activeTab)?.label || "";
    return `${tabsHtml}${suggestHtml}
      <div class="srch-empty-guide">
        <div class="srch-empty-title">در <bdi dir="ltr">${label}</bdi> نتیجه‌ای پیدا نشد.</div>
      </div>
    `;
  }

  const treeHtml = activeTab === "quiz"
    ? renderQuizTreeHtml(activeTree, openTreeKeys)
    : (activeTab === "practice"
      ? renderPracticeTreeHtml(activeTree, openTreeKeys)
      : renderCourseTreeHtml(activeTree, activeTab, openTreeKeys));

  return `${tabsHtml}${suggestHtml}<div class="srch-tree-wrap">${treeHtml}</div>`;
}

export function bindSearchResultsActions(container, { onNavigate, onSuggestion, onFilter }) {
  if (!container) return;

  container.querySelectorAll("[data-srch-suggestion]").forEach((btn) => {
    btn.onclick = () => onSuggestion?.(btn.dataset.srchSuggestion);
  });
  container.querySelectorAll("[data-srch-filter]").forEach((btn) => {
    btn.onclick = () => onFilter?.(btn.dataset.srchFilter);
  });
  container.querySelectorAll("[data-srch-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.srchToggle;
      const box = btn.closest("[data-srch-acc]");
      if (!box) return;
      const willOpen = !box.classList.contains("is-open");
      box.classList.toggle("is-open", willOpen);
      btn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) {
        openTreeKeys.add(key);
        openTreeKeys.delete(`!${key}`);
      } else {
        openTreeKeys.delete(key);
        openTreeKeys.add(`!${key}`);
      }
    };
  });
  container.querySelectorAll("[data-srch-open-lesson]").forEach((btn) => {
    btn.onclick = async () => {
      const [modeRaw, cId, uId, lId] = btn.dataset.srchOpenLesson.split("|");
      const mode = modeRaw === "micro" ? "micro" : "comprehensive";
      onNavigate?.();
      if (lId) await openCourseLessonById(cId, uId, lId, mode, 0);
      else await openCourseUnit(cId, uId, mode, 0, 0, true);
    };
  });
  container.querySelectorAll("[data-srch-jump-q]").forEach((btn) => {
    btn.onclick = () => {
      const [cId, chId, lId, qId] = btn.dataset.srchJumpQ.split("|");
      onNavigate?.();
      launchQuestionDirectly(cId, chId, lId, qId);
    };
  });
  container.querySelectorAll("[data-srch-open-book]").forEach((btn) => {
    btn.onclick = async () => {
      const [bId, chId, mid] = btn.dataset.srchOpenBook.split("|");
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
