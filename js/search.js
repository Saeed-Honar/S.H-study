/* Fast Full-Corpus Search Engine: Deep, Flash, Quiz, McGee & Bates */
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

const SAMPLE_QUERIES = ["آمیگدال", "پسوریازیس", "اسکیزوفرنی", "کهیر", "معاینه قلب"];

let corpusWarmPromise = null;
let corpusReady = false;

export function normalizeSearchText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[`\u200c\u200f\u200e]/g, " ")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/أ|إ|آ/g, "ا")
    .replace(/\s+/g, " ")
    .trim();
}

export function isSearchCorpusReady() {
  return corpusReady;
}

/**
 * Lazily warms all course chapter lessons, question banks, and book indexes once in parallel.
 * Zero startup penalty; subsequent searches run in-memory in <2ms.
 */
export async function ensureSearchCorpus() {
  if (corpusReady) return;
  if (corpusWarmPromise) return corpusWarmPromise;

  corpusWarmPromise = (async () => {
    await Promise.all([ensureAllCourseIndexes(), ensureAllBookIndexes()]);

    const tasks = [];
    for (const c of AVAILABLE_COURSES) {
      tasks.push(fetchCourseQuestions(c.id).catch(() => null));
      const idx = state.courseIndexCache.get(c.id);
      for (const ch of (idx?.chapters || [])) {
        if (!state.courseChapterCache.has(`${c.id}:${ch.unit_id}`)) {
          tasks.push(fetchCourseChapter(c.id, ch.unit_id).catch(() => null));
        }
      }
    }
    await Promise.all(tasks);
    corpusReady = true;
  })().finally(() => {
    corpusWarmPromise = null;
  });

  return corpusWarmPromise;
}

function getLessonQuestionCount(courseId, lessonId) {
  const qBundle = state.courseQuestionsCache.get(courseId);
  if (!qBundle?.questions) return 0;
  let cnt = 0;
  for (const q of qBundle.questions) {
    if (q.lesson_id === lessonId) cnt += 1;
  }
  return cnt;
}

function getChapterQuestionCount(courseId, chapterId) {
  const qBundle = state.courseQuestionsCache.get(courseId);
  if (!qBundle?.questions) return 0;
  let cnt = 0;
  for (const q of qBundle.questions) {
    if (q.chapter_id === chapterId) cnt += 1;
  }
  return cnt;
}

export function runFullSearch(rawQuery, filter = "all", limit = 24) {
  const q = normalizeSearchText(rawQuery);
  if (!q) return { total: 0, counts: { lesson: 0, quiz: 0, practice: 0 }, items: [] };

  const tokens = q.split(" ").filter(Boolean);
  const matchesAll = (haystack) => tokens.every((t) => haystack.includes(t));

  const lessonHits = [];
  const quizHits = [];
  const practiceHits = [];

  // 1. Courses: Chapters + Lessons (Deep / Flash / Quiz)
  for (const c of AVAILABLE_COURSES) {
    const idx = state.courseIndexCache.get(c.id);
    const chapters = idx?.chapters || [];
    for (const ch of chapters) {
      const chHay = normalizeSearchText(`${ch.title_fa} ${ch.title || ""} ${c.titleFa} ${c.titleEn} فصل ${ch.number}`);
      if (matchesAll(chHay)) {
        const qCount = getChapterQuestionCount(c.id, ch.unit_id) || ch.question_count || 0;
        lessonHits.push({
          kind: "lesson",
          isChapter: true,
          score: 3,
          courseId: c.id,
          unitId: ch.unit_id,
          lessonId: "",
          art: c.art,
          title: `فصل ${ch.number}: ${cleanTitle(ch.title_fa)}`,
          sub: `${c.titleFa} · ${ch.lesson_count || 0} مبحث`,
          qCount
        });
      }

      const unitData = state.courseChapterCache.get(`${c.id}:${ch.unit_id}`);
      if (unitData) {
        const lessons = unitData.comprehensive_lessons?.length
          ? unitData.comprehensive_lessons
          : (unitData.micro_lessons || []);
        for (const l of lessons) {
          const titleClean = cleanTitle(l.title);
          const lHay = normalizeSearchText(`${titleClean} ${ch.title_fa} ${c.titleFa}`);
          if (matchesAll(lHay)) {
            const titleHit = matchesAll(normalizeSearchText(titleClean));
            const qCount = getLessonQuestionCount(c.id, l.lesson_id);
            lessonHits.push({
              kind: "lesson",
              isChapter: false,
              score: titleHit ? 4 : 2,
              courseId: c.id,
              unitId: ch.unit_id,
              lessonId: l.lesson_id,
              art: c.art,
              title: titleClean,
              sub: `${c.titleFa} · فصل ${ch.number}: ${cleanTitle(ch.title_fa)}`,
              qCount
            });
          }
        }
      }
    }

    // 2. Questions (by stem, tags, exam label)
    const qBundle = state.courseQuestionsCache.get(c.id);
    if (qBundle?.questions) {
      let localQHits = 0;
      for (const item of qBundle.questions) {
        if (localQHits >= 30 && filter !== "quiz") break;
        const tagsStr = Array.isArray(item.topic_tags) ? item.topic_tags.join(" ") : "";
        const qHay = normalizeSearchText(`${item.stem || ""} ${tagsStr} ${item.exam_label || ""} ${item.exam_type || ""} ${c.titleFa}`);
        if (matchesAll(qHay)) {
          const tagHit = tagsStr && matchesAll(normalizeSearchText(tagsStr));
          const chMeta = chapters.find((x) => x.unit_id === item.chapter_id);
          const rawStem = String(item.stem || "").replace(/\s+/g, " ").trim();
          const snippet = rawStem.length > 96 ? `${rawStem.slice(0, 96)}…` : rawStem;
          quizHits.push({
            kind: "quiz",
            score: tagHit ? 3 : 1,
            courseId: c.id,
            chapterId: item.chapter_id,
            lessonId: item.lesson_id || "",
            qId: item.q_id,
            art: c.art,
            title: snippet,
            sub: `${c.titleFa} · فصل ${chMeta?.number || "?"} · ${item.exam_label || item.exam_type || "آزمون"}`
          });
          localQHits += 1;
        }
      }
    }
  }

  // 3. Practice Books (McGee & Bates)
  for (const book of PRACTICE_RESOURCES) {
    const bIdx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
    if (!bIdx?.parts) continue;
    for (const part of bIdx.parts) {
      const partName = cleanTitle(part.title_fa || part.title || "");
      for (const ch of (part.chapters || [])) {
        const chName = cleanTitle(ch.title_fa || ch.title || "");
        const chHay = normalizeSearchText(`${ch.title} ${ch.title_fa || ""} ${partName} ${book.titleFa}`);
        if (matchesAll(chHay)) {
          practiceHits.push({
            kind: "practice",
            score: 3,
            bookId: book.id,
            chId: ch.id,
            mid: "",
            art: book.id === "mcgee" ? (PART_WEB_ICONS[part.id] || book.art) : book.art,
            title: `فصل ${ch.number}: ${chName}`,
            sub: `${book.titleFa} · ${partName}`
          });
        }
        for (const m of (ch.micro_titles || [])) {
          const mHay = normalizeSearchText(`${m.title} ${chName} ${book.titleFa}`);
          if (matchesAll(mHay)) {
            practiceHits.push({
              kind: "practice",
              score: 2,
              bookId: book.id,
              chId: ch.id,
              mid: m.id,
              art: book.id === "mcgee" ? (PART_WEB_ICONS[part.id] || book.art) : book.art,
              title: cleanTitle(m.title),
              sub: `${book.titleFa} · فصل ${ch.number}: ${chName}`
            });
          }
        }
      }
    }
  }

  lessonHits.sort((a, b) => b.score - a.score);
  quizHits.sort((a, b) => b.score - a.score);
  practiceHits.sort((a, b) => b.score - a.score);

  let pool = [];
  if (filter === "lesson") pool = lessonHits;
  else if (filter === "quiz") pool = quizHits;
  else if (filter === "practice") pool = practiceHits;
  else pool = [...lessonHits.slice(0, 12), ...quizHits.slice(0, 8), ...practiceHits.slice(0, 8)];

  return {
    total: lessonHits.length + quizHits.length + practiceHits.length,
    counts: { lesson: lessonHits.length, quiz: quizHits.length, practice: practiceHits.length },
    items: pool.slice(0, limit)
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

export function renderSearchSuggestionsHtml(rawQuery = "") {
  if (!rawQuery.trim()) {
    return `
      <div class="srch-empty-guide">
        <div class="srch-empty-title">جستجوی سریع در درس‌ها، میکرودرسنامه‌ها و تست‌ها</div>
        <div class="srch-chips-row">
          ${SAMPLE_QUERIES.map((term) => `<button type="button" class="srch-chip" data-srch-sample="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}
        </div>
      </div>
    `;
  }
  return "";
}

export function renderSearchResultsHtml(rawQuery, filter = "all") {
  const res = runFullSearch(rawQuery, filter, 24);
  if (!rawQuery.trim()) return renderSearchSuggestionsHtml("");

  const tabsHtml = `
    <div class="srch-filter-row" role="tablist" aria-label="فیلتر نتایج">
      <button type="button" role="tab" aria-selected="${filter === "all"}" class="srch-ftab ${filter === "all" ? "active" : ""}" data-srch-filter="all">همه <bdi dir="ltr">${res.total}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "lesson"}" class="srch-ftab ${filter === "lesson" ? "active" : ""}" data-srch-filter="lesson">درسنامه <bdi dir="ltr">${res.counts.lesson}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "quiz"}" class="srch-ftab ${filter === "quiz" ? "active" : ""}" data-srch-filter="quiz">تست <bdi dir="ltr">${res.counts.quiz}</bdi></button>
      <button type="button" role="tab" aria-selected="${filter === "practice"}" class="srch-ftab ${filter === "practice" ? "active" : ""}" data-srch-filter="practice">M.D <bdi dir="ltr">${res.counts.practice}</bdi></button>
    </div>
  `;

  if (!res.items.length) {
    return `${tabsHtml}
      <div class="srch-empty-guide">
        <div class="srch-empty-title">موردی برای «${escapeHtml(rawQuery.trim())}» پیدا نشد.</div>
        <div class="srch-empty-sub">کلیدواژه کوتاه‌تر یا یکی از پیشنهادهای زیر را امتحان کنید:</div>
        <div class="srch-chips-row">
          ${SAMPLE_QUERIES.map((term) => `<button type="button" class="srch-chip" data-srch-sample="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}
        </div>
      </div>
    `;
  }

  const listHtml = res.items.map((h) => {
    if (h.kind === "lesson") {
      const hasQuiz = h.qCount > 0;
      return `
        <div class="srch-item is-lesson">
          <div class="srch-item-head">
            <img class="srch-item-art" src="${h.art || SECTION_ART.psychiatry}" alt="" width="28" height="28" loading="lazy" decoding="async" />
            <div class="srch-item-copy">
              <div class="srch-item-title">${escapeHtml(h.title)}</div>
              <div class="srch-item-sub">${escapeHtml(h.sub)}</div>
            </div>
          </div>
          <div class="srch-item-actions">
            <button type="button" class="srch-act is-deep" data-srch-open-lesson="comp|${h.courseId}|${h.unitId}|${h.lessonId}" dir="ltr">Deep</button>
            <button type="button" class="srch-act is-flash" data-srch-open-lesson="micro|${h.courseId}|${h.unitId}|${h.lessonId}" dir="ltr">Flash</button>
            <button type="button" class="srch-act is-quiz" data-srch-open-quiz="${h.courseId}|${h.unitId}|${h.lessonId}" ${hasQuiz ? "" : "disabled"} title="${hasQuiz ? `شروع ${h.qCount} تست` : "برای این بخش تستی ثبت نشده"}">
              <span dir="ltr">Quiz</span>${hasQuiz ? ` <bdi dir="ltr">${h.qCount}</bdi>` : ""}
            </button>
          </div>
        </div>
      `;
    }

    if (h.kind === "quiz") {
      return `
        <button type="button" class="srch-item is-clickable is-quiz-hit" data-srch-jump-q="${h.courseId}|${h.chapterId}|${h.lessonId}|${h.qId}">
          <span class="srch-q-badge" aria-hidden="true">${Ico("quiz")}</span>
          <span class="srch-item-copy">
            <span class="srch-item-title">${escapeHtml(h.title)}</span>
            <span class="srch-item-sub">${escapeHtml(h.sub)}</span>
          </span>
        </button>
      `;
    }

    return `
      <button type="button" class="srch-item is-clickable" data-srch-open-book="${h.bookId}|${h.chId}|${h.mid}">
        <img class="srch-item-art" src="${h.art}" alt="" width="28" height="28" loading="lazy" decoding="async" />
        <span class="srch-item-copy">
          <span class="srch-item-title">${escapeHtml(h.title)}</span>
          <span class="srch-item-sub">${escapeHtml(h.sub)}</span>
        </span>
      </button>
    `;
  }).join("");

  return `${tabsHtml}<div class="srch-results-stack">${listHtml}</div>`;
}

export function bindSearchResultsActions(container, { onNavigate, onSample, onFilter }) {
  if (!container) return;

  container.querySelectorAll("[data-srch-sample]").forEach((btn) => {
    btn.onclick = () => onSample?.(btn.dataset.srchSample);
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
  container.querySelectorAll("[data-srch-open-quiz]").forEach((btn) => {
    btn.onclick = () => {
      if (btn.disabled) return;
      const [cId, uId, lId] = btn.dataset.srchOpenQuiz.split("|");
      const qBundle = state.courseQuestionsCache.get(cId);
      const list = (qBundle?.questions || []).filter((q) => {
        if (q.chapter_id !== uId) return false;
        if (lId && q.lesson_id !== lId) return false;
        return true;
      });
      const answers = state.profile?.quizAnswers || {};
      const nextIdx = list.findIndex((q) => typeof answers[q.q_id]?.selectedIndex !== "number");
      onNavigate?.();
      state.selectedQuizCourseId = cId;
      state.quizMode = "chapter";
      state.quizExamGroup = null;
      state.quizChapterId = uId;
      state.quizLessonId = lId || null;
      state.quizIndex = nextIdx >= 0 ? nextIdx : 0;
      state.quizPalettePage = Math.floor(state.quizIndex / 20);
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      state.view = "quiz";
      hooks.render(true, true);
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
