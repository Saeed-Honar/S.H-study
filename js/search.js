/* Full-Corpus Search Engine: Deep (comp), Flash (micro), Quiz, M.D + Fuzzy Typo Suggestions */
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

function buildSnippet(plainText, normQuery, maxLen = 104) {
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
        number: ch.number,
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
        for (const l of (list || [])) {
          const lTitle = cleanTitle(l.title || "");
          const titleNorm = normalizeSearchText(lTitle);
          const headings = extractHeadings(l.markdown);
          const headingsNorm = headings.map((h) => ({ raw: h, norm: normalizeSearchText(h) }));
          const plain = stripMarkdown(l.markdown);
          const plainNorm = normalizeSearchText(plain);
          addVocab(vocabMap, lTitle, 10);
          for (const h of headings) addVocab(vocabMap, h, 5);
          // Index body vocabulary sparsely for speed & typo coverage
          addVocab(vocabMap, plain.slice(0, 6000), 1);

          target.push({
            mode: modeKey,
            courseId: c.id,
            courseFa: c.titleFa,
            unitId: ch.unit_id,
            chapterNum: ch.number,
            chapterTitle: chTitle,
            lessonId: l.lesson_id,
            title: lTitle,
            titleNorm,
            ctxNorm: normalizeSearchText(`${lTitle} ${chTitle} ${c.titleFa}`),
            headings: headingsNorm,
            plain,
            plainNorm,
            art: c.art,
            qCount: qCountsByLesson.get(l.lesson_id) || 0
          });
        }
      };

      indexLessons(unitData.comprehensive_lessons, compLessons, "comp");
      indexLessons(unitData.micro_lessons, microLessons, "micro");
    }

    for (const q of allQs) {
      const chMeta = chMetaById.get(q.chapter_id);
      const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
      const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
      const opts = Array.isArray(q.options) ? q.options.map((o) => String(o || "").trim()).join(" ") : "";
      const expl = String(q.explanation_fa || "").replace(/\s+/g, " ").trim();
      const tagsStr = tags.join(" · ");
      addVocab(vocabMap, tagsStr, 7);
      addVocab(vocabMap, stem, 2);

      quizItems.push({
        courseId: c.id,
        courseFa: c.titleFa,
        chapterId: q.chapter_id,
        chapterNum: chMeta?.number || "?",
        lessonId: q.lesson_id || "",
        qId: q.q_id,
        art: c.art,
        stem,
        stemNorm: normalizeSearchText(stem),
        tagsStr,
        tagsNorm: normalizeSearchText(tagsStr),
        extraNorm: normalizeSearchText(`${opts} ${expl} ${q.exam_label || ""} ${q.exam_type || ""} ${c.titleFa}`),
        examLabel: q.exam_label || q.exam_type || "آزمون"
      });
    }
  }

  for (const book of PRACTICE_RESOURCES) {
    const bIdx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
    if (!Array.isArray(bIdx?.parts)) continue;
    for (const part of bIdx.parts) {
      const partName = cleanTitle(part.title_fa || part.title || "");
      const art = book.id === "mcgee" ? (PART_WEB_ICONS[part.id] || book.art) : book.art;
      for (const ch of (part.chapters || [])) {
        const chName = cleanTitle(ch.title_fa || ch.title || "");
        addVocab(vocabMap, chName, 7);
        practiceItems.push({
          isChapter: true,
          bookId: book.id,
          bookFa: book.titleFa,
          chId: ch.id,
          mid: "",
          partName,
          title: `فصل ${ch.number}: ${chName}`,
          titleNorm: normalizeSearchText(`${ch.title || ""} ${chName}`),
          ctxNorm: normalizeSearchText(`${ch.title || ""} ${chName} ${partName} ${book.titleFa}`),
          art,
          sub: `${book.titleFa} · ${partName}`
        });
        for (const m of (ch.micro_titles || [])) {
          const mTitle = cleanTitle(m.title || "");
          addVocab(vocabMap, mTitle, 6);
          practiceItems.push({
            isChapter: false,
            bookId: book.id,
            bookFa: book.titleFa,
            chId: ch.id,
            mid: m.id,
            partName,
            title: mTitle,
            titleNorm: normalizeSearchText(mTitle),
            ctxNorm: normalizeSearchText(`${mTitle} ${chName} ${partName} ${book.titleFa}`),
            art,
            sub: `${book.titleFa} · فصل ${ch.number}: ${chName}`
          });
        }
      }
    }
  }

  const vocab = [...vocabMap.values()].sort((a, b) => b.freq - a.freq);
  // Also bucket vocabulary by word length for fast typo lookup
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

/**
 * Bounded Damerau-Levenshtein edit distance (supports adjacent transpositions).
 * Returns maxDist + 1 early when strings exceed threshold.
 */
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

  // Prefer suggesting for the token(s) missing exact matches; fallback to longest token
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
        // Fast filter: first 2 chars mismatch & length > 5 is rarely a close match unless transposed
        const dist = damerauLevenshtein(target, entry.norm, maxDist);
        if (dist <= maxDist) {
          const prefixBonus = entry.norm[0] === target[0] ? 0.35 : 0;
          const rankScore = dist - prefixBonus - Math.min(0.6, Math.log10(entry.freq + 1) * 0.25);
          const termDisplay = tokens.length > 1
            ? rawQuery.trim().replace(new RegExp(target, "i"), entry.display)
            : entry.display;
          const key = normalizeSearchText(termDisplay);
          const prev = candidates.get(key);
          if (!prev || rankScore < prev.rankScore) {
            candidates.set(key, { term: entry.display, fullQuery: tokens.length > 1 ? entry.display : termDisplay, dist, freq: entry.freq, rankScore });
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
 * Searches across:
 * 1) Lessons (title) -> 2) Chapters -> 3) Subtopics/tags -> 4) Questions -> 5) Markdown headings -> 6) Lesson body text.
 * Returns grouped counts for: comp (درسنامه جامع), micro (میکرودرسنامه), quiz (تست), practice (M.D), plus typo suggestions.
 */
export function runFullSearch(rawQuery, filter = "all", limitPerGroup = 10) {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) {
    return {
      total: 0,
      counts: { comp: 0, micro: 0, quiz: 0, practice: 0 },
      groups: { comp: [], micro: [], quiz: [], practice: [] },
      suggestions: []
    };
  }

  const idx = searchIndex || buildSearchIndex();
  const tokens = qNorm.split(" ").filter(Boolean);
  const allMatch = (hay) => tokens.every((t) => hay.includes(t));

  const searchLessonList = (list, modeKey) => {
    const out = [];
    const seen = new Set();

    // 1) Lessons by title (priority 100) + 2) Lesson chapter match (priority 82) + 5) Headings (priority 46) + 6) Body (priority 26)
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
        snippet = buildSnippet(l.plain, qNorm, 96);
      }

      if (bestScore > 0) {
        const k = `${modeKey}:${l.courseId}:${l.unitId}:${l.lessonId}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({
            kind: modeKey,
            isChapter: false,
            score: bestScore,
            courseId: l.courseId,
            unitId: l.unitId,
            lessonId: l.lessonId,
            art: l.art,
            title: l.title,
            sub: `${l.courseFa} · فصل ${l.chapterNum}: ${l.chapterTitle}`,
            matchMeta,
            snippet,
            qCount: l.qCount
          });
        }
      }
    }

    // Chapter-level entries (only if matching chapter title directly, priority 85)
    for (const ch of idx.chapters) {
      const s = scoreField(ch.titleNorm, tokens, qNorm, 86) || scoreField(ch.norm, tokens, qNorm, 78);
      if (s > 0) {
        out.push({
          kind: modeKey,
          isChapter: true,
          score: s,
          courseId: ch.courseId,
          unitId: ch.unitId,
          lessonId: "",
          art: ch.art,
          title: `فصل ${ch.number}: ${ch.title}`,
          sub: `${ch.courseFa} · ${ch.lessonCount} مبحث`,
          matchMeta: "فصل",
          snippet: "",
          qCount: ch.qCount
        });
      }
    }

    out.sort((a, b) => b.score - a.score);
    return out;
  };

  const compHits = searchLessonList(idx.compLessons, "comp");
  const microHits = searchLessonList(idx.microLessons, "micro");

  // 3) Subtopics/tags + 4) Quiz stems/options/explanations
  const quizHits = [];
  for (const q of idx.quizItems) {
    let score = 0;
    let matchMeta = "";
    const tagScore = scoreField(q.tagsNorm, tokens, qNorm, 70);
    if (tagScore) {
      score = tagScore;
      matchMeta = "ریزمبحث";
    } else {
      const stemScore = scoreField(q.stemNorm, tokens, qNorm, 58);
      if (stemScore) {
        score = stemScore;
        matchMeta = "صورت سؤال";
      } else if (allMatch(q.extraNorm)) {
        score = 40;
        matchMeta = "گزینه/پاسخ";
      }
    }
    if (score > 0) {
      const snippet = q.stem.length > 98 ? `${q.stem.slice(0, 98)}…` : q.stem;
      quizHits.push({
        kind: "quiz",
        score,
        courseId: q.courseId,
        chapterId: q.chapterId,
        lessonId: q.lessonId,
        qId: q.qId,
        art: q.art,
        title: snippet,
        sub: `${q.courseFa} · فصل ${q.chapterNum} · ${q.examLabel}`,
        matchMeta
      });
    }
  }
  quizHits.sort((a, b) => b.score - a.score);

  // Practice books (McGee & Bates): chapters + micro_titles
  const practiceHits = [];
  for (const p of idx.practiceItems) {
    const s = p.isChapter
      ? (scoreField(p.titleNorm, tokens, qNorm, 84) || scoreField(p.ctxNorm, tokens, qNorm, 66))
      : (scoreField(p.titleNorm, tokens, qNorm, 94) || scoreField(p.ctxNorm, tokens, qNorm, 60));
    if (s > 0) {
      practiceHits.push({
        kind: "practice",
        score: s,
        bookId: p.bookId,
        chId: p.chId,
        mid: p.mid,
        art: p.art,
        title: p.title,
        sub: p.sub,
        matchMeta: p.isChapter ? "فصل" : "ریزمبحث"
      });
    }
  }
  practiceHits.sort((a, b) => b.score - a.score);

  const counts = {
    comp: compHits.length,
    micro: microHits.length,
    quiz: quizHits.length,
    practice: practiceHits.length
  };
  const total = counts.comp + counts.micro + counts.quiz + counts.practice;

  // Suggest corrections when there are zero hits OR query looks misspelled
  const hasUnknownToken = tokens.some((t) => t.length >= 3 && !idx.vocabMap.has(t));
  const suggestions = (total === 0 || (hasUnknownToken && total < 5))
    ? suggestTerms(rawQuery, 5)
    : [];

  const cap = filter === "all" ? limitPerGroup : 36;
  return {
    total,
    counts,
    groups: {
      comp: filter === "all" || filter === "comp" ? compHits.slice(0, cap) : [],
      micro: filter === "all" || filter === "micro" ? microHits.slice(0, cap) : [],
      quiz: filter === "all" || filter === "quiz" ? quizHits.slice(0, cap) : [],
      practice: filter === "all" || filter === "practice" ? practiceHits.slice(0, cap) : []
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

function renderItemHtml(h) {
  const metaChip = h.matchMeta ? `<span class="srch-match-tag">${escapeHtml(h.matchMeta)}</span>` : "";

  if (h.kind === "comp" || h.kind === "micro") {
    const modeRaw = h.kind === "micro" ? "micro" : "comp";
    const snippetHtml = h.snippet ? `<span class="srch-item-snippet">${escapeHtml(h.snippet)}</span>` : "";
    return `
      <button type="button" class="srch-item is-clickable" data-srch-open-lesson="${modeRaw}|${h.courseId}|${h.unitId}|${h.lessonId}">
        <img class="srch-item-art" src="${h.art || SECTION_ART.psychiatry}" alt="" width="28" height="28" loading="lazy" decoding="async" />
        <span class="srch-item-copy">
          <span class="srch-item-title-row">
            <span class="srch-item-title">${escapeHtml(h.title)}</span>
            ${metaChip}
          </span>
          <span class="srch-item-sub">${escapeHtml(h.sub)}</span>
          ${snippetHtml}
        </span>
      </button>
    `;
  }

  if (h.kind === "quiz") {
    return `
      <button type="button" class="srch-item is-clickable is-quiz-hit" data-srch-jump-q="${h.courseId}|${h.chapterId}|${h.lessonId}|${h.qId}">
        <span class="srch-q-badge" aria-hidden="true">${Ico("quiz")}</span>
        <span class="srch-item-copy">
          <span class="srch-item-title-row">
            <span class="srch-item-title">${escapeHtml(h.title)}</span>
            ${metaChip}
          </span>
          <span class="srch-item-sub">${escapeHtml(h.sub)}</span>
        </span>
      </button>
    `;
  }

  return `
    <button type="button" class="srch-item is-clickable" data-srch-open-book="${h.bookId}|${h.chId}|${h.mid}">
      <img class="srch-item-art" src="${h.art}" alt="" width="28" height="28" loading="lazy" decoding="async" />
      <span class="srch-item-copy">
        <span class="srch-item-title-row">
          <span class="srch-item-title">${escapeHtml(h.title)}</span>
          ${metaChip}
        </span>
        <span class="srch-item-sub">${escapeHtml(h.sub)}</span>
      </span>
    </button>
  `;
}

export function renderSearchResultsHtml(rawQuery, filter = "all") {
  if (!rawQuery.trim()) return "";

  const res = runFullSearch(rawQuery, filter, 6);
  const tabsHtml = `
    <div class="srch-filter-row" role="tablist" aria-label="فیلتر نتایج">
      <button type="button" role="tab" aria-selected="${filter === "all"}" class="srch-ftab ${filter === "all" ? "active" : ""}" data-srch-filter="all">همه <bdi dir="ltr">${res.total}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "comp"}" class="srch-ftab ${filter === "comp" ? "active" : ""}" data-srch-filter="comp">درسنامه جامع <bdi dir="ltr">${res.counts.comp}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "micro"}" class="srch-ftab ${filter === "micro" ? "active" : ""}" data-srch-filter="micro">میکرودرسنامه <bdi dir="ltr">${res.counts.micro}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "quiz"}" class="srch-ftab ${filter === "quiz" ? "active" : ""}" data-srch-filter="quiz">تست <bdi dir="ltr">${res.counts.quiz}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "practice"}" class="srch-ftab ${filter === "practice" ? "active" : ""}" data-srch-filter="practice">M.D <bdi dir="ltr">${res.counts.practice}</bdi></button>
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

  const groupMeta = [
    { key: "comp", label: "درسنامه جامع", total: res.counts.comp, items: res.groups.comp },
    { key: "micro", label: "میکرودرسنامه", total: res.counts.micro, items: res.groups.micro },
    { key: "quiz", label: "تست", total: res.counts.quiz, items: res.groups.quiz },
    { key: "practice", label: "M.D", total: res.counts.practice, items: res.groups.practice }
  ].filter((g) => g.items.length > 0);

  if (!groupMeta.length) {
    return `${tabsHtml}${suggestHtml}
      <div class="srch-empty-guide">
        <div class="srch-empty-title">نتیجه‌ای برای «${escapeHtml(rawQuery.trim())}» پیدا نشد.</div>
        ${res.suggestions.length ? "" : `<div class="srch-empty-sub">املای واژه را بررسی کنید یا عبارت کوتاه‌تری بنویسید.</div>`}
      </div>
    `;
  }

  const sectionsHtml = groupMeta.map((g) => {
    const moreBtn = filter === "all" && g.total > g.items.length
      ? `<button type="button" class="srch-group-more" data-srch-filter="${g.key}">مشاهده همه (${g.total})</button>`
      : "";
    return `
      <div class="srch-group">
        ${filter === "all" ? `
          <div class="srch-group-head">
            <span class="srch-group-title">${g.label}</span>
            ${moreBtn}
          </div>
        ` : ""}
        <div class="srch-results-stack">${g.items.map(renderItemHtml).join("")}</div>
      </div>
    `;
  }).join("");

  return `${tabsHtml}${suggestHtml}<div class="srch-groups-wrap">${sectionsHtml}</div>`;
}

export function bindSearchResultsActions(container, { onNavigate, onSuggestion, onFilter }) {
  if (!container) return;

  container.querySelectorAll("[data-srch-suggestion]").forEach((btn) => {
    btn.onclick = () => onSuggestion?.(btn.dataset.srchSuggestion);
  });
  container.querySelectorAll("[data-srch-filter]").forEach((btn) => {
    btn.onclick = () => onFilter?.(btn.dataset.srchFilter);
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
