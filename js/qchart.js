/* Question Distribution Charts (QB-style interactive course & chapter compass) */
import { AVAILABLE_COURSES } from "./constants.js";
import { hooks, state } from "./state.js";
import {
  buildInlineLoaderHtml,
  ensureAllCourseIndexes,
  fetchCourseChapter,
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseQuestions,
  openCourseLessonById,
  openCourseUnit
} from "./loader.js";
import { openModalFrom } from "./motion.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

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

function normalizeYear(y) {
  const n = Number(y);
  if (!n) return 0;
  if (n >= 1300 && n <= 1500) return n;
  if (n >= 60 && n <= 99) return 1300 + n;
  if (n >= 0 && n <= 25) return 1400 + n;
  return 0;
}

export function getQuestionExamYear(q) {
  if (!q) return 0;
  const direct = normalizeYear(q.exam_year);
  if (direct) return direct;
  const norm = toEnDigits(q.exam_label || "");
  const ym = norm.match(/\b(1[34]\d{2}|[6-9]\d)\b/);
  return ym ? normalizeYear(ym[1]) : 0;
}

export function filterQuestionsByYearRange(questions, yearFilter = "all") {
  const list = Array.isArray(questions) ? questions : [];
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

const chartState = {
  scope: "course", // "course" | "chapter"
  courseId: null,
  chapterId: null,
  sortBy: "count", // "count" | "order"
  yearFilter: "all", // "all" | "last3" | "from1399"
  selectedId: null,
  returnFocusEl: null,
  modalBound: false,
  lastRows: []
};

// Lightweight memo cache so toggling sort or rows never re-scans thousands of questions
const statsCache = new Map();

function getAnswersSignature(answers) {
  if (!answers) return 0;
  let count = 0;
  for (const k in answers) {
    if (typeof answers[k]?.selectedIndex === "number") count += 1;
  }
  return count;
}

function getCourseChartStats(courseId, yearFilter, answers) {
  const chartIdx = state.courseChartIndexCache.get(courseId);
  const qBundle = state.courseQuestionsCache.get(courseId);
  const ansSig = getAnswersSignature(answers);
  const srcTag = chartIdx ? `ci:${chartIdx.q?.length || 0}` : (qBundle ? `qb:${qBundle.questions?.length || 0}` : "");
  if (!srcTag) return null;

  const cacheKey = `${courseId}|${yearFilter}|${srcTag}|${ansSig}`;
  const cached = statsCache.get(cacheKey);
  if (cached) return cached;

  const byCh = new Map();
  const ansByCh = new Map();
  const byChLesson = new Map();
  const ansByChLesson = new Map();
  let maxYear = 0;
  let minYear = 0;

  if (chartIdx && Array.isArray(chartIdx.q)) {
    const chList = Array.isArray(chartIdx.chapters) ? chartIdx.chapters : [];
    maxYear = Number(chartIdx.maxYear) || 0;
    minYear = yearFilter === "from1399"
      ? 1399
      : (yearFilter === "last3" && maxYear > 0 ? maxYear - 2 : 0);

    for (let i = 0; i < chartIdx.q.length; i += 1) {
      const row = chartIdx.q[i];
      const y = row[3] || 0;
      if (minYear && y < minYear) continue;
      const chMeta = chList[row[1]];
      if (!chMeta) continue;
      const chId = chMeta[0];
      const lid = row[2] || "__unmapped__";
      const isAns = typeof answers?.[row[0]]?.selectedIndex === "number";

      byCh.set(chId, (byCh.get(chId) || 0) + 1);
      if (isAns) ansByCh.set(chId, (ansByCh.get(chId) || 0) + 1);

      const lk = `${chId}|${lid}`;
      byChLesson.set(lk, (byChLesson.get(lk) || 0) + 1);
      if (isAns) ansByChLesson.set(lk, (ansByChLesson.get(lk) || 0) + 1);
    }
  } else {
    const filtered = filterQuestionsByYearRange(qBundle.questions || [], yearFilter);
    maxYear = filtered.maxYear;
    minYear = filtered.minYear;
    for (const q of filtered.questions) {
      const chId = q.chapter_id;
      const lid = q.lesson_id || "__unmapped__";
      const isAns = typeof answers?.[q.q_id]?.selectedIndex === "number";

      byCh.set(chId, (byCh.get(chId) || 0) + 1);
      if (isAns) ansByCh.set(chId, (ansByCh.get(chId) || 0) + 1);

      const lk = `${chId}|${lid}`;
      byChLesson.set(lk, (byChLesson.get(lk) || 0) + 1);
      if (isAns) ansByChLesson.set(lk, (ansByChLesson.get(lk) || 0) + 1);
    }
  }

  // Keep memo cache bounded
  if (statsCache.size > 24) statsCache.clear();
  const result = { byCh, ansByCh, byChLesson, ansByChLesson, minYear, maxYear };
  statsCache.set(cacheKey, result);
  return result;
}

function getModalEls() {
  return {
    backdrop: document.getElementById("qchartModal"),
    titleText: document.getElementById("qchartTitleText"),
    subtitle: document.getElementById("qchartSubtitle"),
    body: document.getElementById("qchartModalBody"),
    closeBtn: document.getElementById("btnCloseQchartModal")
  };
}

export function closeQchartModal() {
  const { backdrop } = getModalEls();
  if (!backdrop) return;
  backdrop.classList.remove("open");
  if (chartState.returnFocusEl && typeof chartState.returnFocusEl.focus === "function") {
    try { chartState.returnFocusEl.focus(); } catch (_) {}
  }
  chartState.returnFocusEl = null;
}

function bindModalChromeOnce() {
  if (chartState.modalBound) return;
  const { backdrop, closeBtn } = getModalEls();
  if (!backdrop) return;
  chartState.modalBound = true;
  if (closeBtn) closeBtn.onclick = closeQchartModal;
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeQchartModal();
  });
}

async function launchQuizTarget(courseId, chapterId, lessonId = null) {
  let qBundle = state.courseChapterQuestionsCache.get(`${courseId}:${chapterId}`) || state.courseQuestionsCache.get(courseId);
  if (!qBundle) {
    const { body } = getModalEls();
    if (body) body.innerHTML = buildInlineLoaderHtml("در حال آماده‌سازی تست‌ها...");
    qBundle = await fetchCourseChapterQuestions(courseId, chapterId);
  }
  closeQchartModal();
  const filtered = (qBundle?.questions || []).filter((q) => {
    if (q.chapter_id !== chapterId) return false;
    if (lessonId && q.lesson_id !== lessonId) return false;
    return true;
  });

  // Start at first unanswered inside this exact scope (or 0 if all answered)
  const answers = state.profile?.quizAnswers || {};
  const nextUnanswered = filtered.findIndex((q) => typeof answers[q.q_id]?.selectedIndex !== "number");

  state.selectedQuizCourseId = courseId;
  state.quizMode = "chapter";
  state.quizExamGroup = null;
  state.quizChapterId = chapterId;
  state.quizLessonId = lessonId || null;
  state.quizIndex = nextUnanswered >= 0 ? nextUnanswered : 0;
  state.quizPalettePage = Math.floor(state.quizIndex / 20);
  state.quizPaletteOpen = false;
  state.quizShowMeta = false;
  state.quizCurrentPick = null;
  state.view = "quiz";
  hooks.render(true, true);
}

function getTierClass(ratio) {
  if (ratio >= 0.72) return "tier-high";
  if (ratio >= 0.36) return "tier-mid";
  return "tier-low";
}

function computeCourseRowsFromStats(stats, chaptersList, useFallbackCount = true) {
  const rows = chaptersList.map((ch) => {
    const id = Array.isArray(ch) ? ch[0] : ch.unit_id;
    const num = Array.isArray(ch) ? ch[1] : ch.number;
    const title = cleanTitle(Array.isArray(ch) ? ch[2] : (ch.title_fa || ch.title || id));
    const lessonCount = Array.isArray(ch) ? (ch[3] || 0) : (ch.lesson_count || 0);
    const fallbackCount = Array.isArray(ch) ? 0 : (ch.question_count || 0);
    return {
      id,
      num,
      title,
      count: stats.byCh.has(id) ? stats.byCh.get(id) : (useFallbackCount ? fallbackCount : 0),
      answered: stats.ansByCh.get(id) || 0,
      lessonCount
    };
  });

  if (chartState.sortBy === "count") {
    rows.sort((a, b) => (b.count - a.count) || (a.num - b.num));
  } else {
    rows.sort((a, b) => a.num - b.num);
  }
  return rows;
}

function computeChapterRowsFromStats(chapterId, lessonRowsRaw, stats) {
  const rows = lessonRowsRaw.map((l, i) => {
    const id = Array.isArray(l) ? l[0] : l.lesson_id;
    const num = Array.isArray(l) ? (l[1] || i + 1) : (l.index || i + 1);
    const title = cleanTitle(Array.isArray(l) ? l[2] : (l.title || `مبحث ${i + 1}`));
    const lk = `${chapterId}|${id}`;
    return {
      id,
      num,
      title,
      count: stats.byChLesson.get(lk) || 0,
      answered: stats.ansByChLesson.get(lk) || 0
    };
  });

  if (chartState.sortBy === "count") {
    rows.sort((a, b) => (b.count - a.count) || (a.num - b.num));
  } else {
    rows.sort((a, b) => a.num - b.num);
  }
  return rows;
}

function buildActionDockHtml(row, isChapterScope) {
  const hasQuiz = row.count > 0;
  return `
    <div class="qchart-action-dock" role="group" aria-label="انتخاب حالت مطالعه">
      <button type="button" class="qchart-act-btn is-deep" data-qchart-launch="deep" data-target-id="${escapeHtml(row.id)}">
        <span class="ico-slot-xs" aria-hidden="true">${Ico("comprehensive")}</span>
        <span dir="ltr">Deep</span>
      </button>
      <button type="button" class="qchart-act-btn is-flash" data-qchart-launch="flash" data-target-id="${escapeHtml(row.id)}">
        <span class="ico-slot-xs" aria-hidden="true">${Ico("micro")}</span>
        <span dir="ltr">Flash</span>
      </button>
      <button type="button" class="qchart-act-btn is-quiz" data-qchart-launch="quiz" data-target-id="${escapeHtml(row.id)}" ${hasQuiz ? "" : "disabled"} title="${hasQuiz ? "شروع تست‌های این بخش" : "برای این بخش هنوز تستی ثبت نشده"}">
        <span class="ico-slot-xs" aria-hidden="true">${Ico("quiz")}</span>
        <span dir="ltr">${hasQuiz ? "Quiz" : "Quiz"}</span>
        ${hasQuiz ? `<span class="qchart-act-count"><bdi dir="ltr">${row.count}</bdi></span>` : `<span class="qchart-act-none">تست ندارد</span>`}
      </button>
      ${!isChapterScope ? `
        <button type="button" class="qchart-act-btn is-drill" data-qchart-drill="${escapeHtml(row.id)}">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("yieldChart")}</span>
          <span>مباحث فصل</span>
        </button>
      ` : ""}
    </div>
  `;
}

function bindActionDockEvents(dockEl, isChapterScope) {
  if (!dockEl) return;
  dockEl.querySelectorAll("[data-qchart-drill]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const chId = btn.dataset.qchartDrill;
      await openChapterChartModal(chartState.courseId, chId, null);
    };
  });
  dockEl.querySelectorAll("[data-qchart-launch]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (btn.disabled) return;
      const mode = btn.dataset.qchartLaunch;
      const targetId = btn.dataset.targetId;
      if (mode === "quiz") {
        if (isChapterScope) await launchQuizTarget(chartState.courseId, chartState.chapterId, targetId);
        else await launchQuizTarget(chartState.courseId, targetId, null);
        return;
      }
      const lessonMode = mode === "flash" ? "micro" : "comprehensive";
      closeQchartModal();
      if (isChapterScope) {
        await openCourseLessonById(chartState.courseId, chartState.chapterId, targetId, lessonMode, 0);
      } else {
        await openCourseUnit(chartState.courseId, targetId, lessonMode, 0, 0, true);
      }
    };
  });
}

function renderModalBody() {
  const { titleText, subtitle, body } = getModalEls();
  if (!body) return;
  const courseMeta = AVAILABLE_COURSES.find((c) => c.id === chartState.courseId);
  const courseIdx = state.courseIndexCache.get(chartState.courseId);
  const chartIdx = state.courseChartIndexCache.get(chartState.courseId);
  const stats = getCourseChartStats(chartState.courseId, chartState.yearFilter, state.profile?.quizAnswers);
  if (!courseMeta || !stats) {
    body.innerHTML = buildInlineLoaderHtml("در حال محاسبه فراوانی تست‌ها...");
    return;
  }

  const { minYear, maxYear } = stats;
  const yearRangeBadge = chartState.yearFilter === "last3" && minYear && maxYear
    ? `${toFaDigits(minYear)} تا ${toFaDigits(maxYear)}`
    : (chartState.yearFilter === "from1399" ? "۱۳۹۹ به بعد" : "");

  const isChapterScope = chartState.scope === "chapter" && Boolean(chartState.chapterId);
  let rows = [];
  let chMeta = null;

  if (isChapterScope) {
    chMeta = courseIdx?.chapters?.find((c) => c.unit_id === chartState.chapterId)
      || (chartIdx?.chapters || []).find((c) => c[0] === chartState.chapterId)
      || null;
    const chNum = Array.isArray(chMeta) ? chMeta[1] : chMeta?.number;
    const chTitle = Array.isArray(chMeta) ? chMeta[2] : chMeta?.title_fa;
    const prebuiltLessons = chartIdx?.lessons?.[chartState.chapterId];
    const unitData = !prebuiltLessons ? state.courseChapterCache.get(`${chartState.courseId}:${chartState.chapterId}`) : null;
    const rawLessons = prebuiltLessons
      || (unitData?.comprehensive_lessons?.length ? unitData.comprehensive_lessons : unitData?.micro_lessons);
    if (!rawLessons) {
      if (titleText) titleText.textContent = chMeta ? `فصل ${chNum} · ${cleanTitle(chTitle)}` : "فراوانی تست‌های فصل";
      if (subtitle) subtitle.textContent = courseMeta.titleFa;
      body.innerHTML = buildInlineLoaderHtml("در حال دریافت مباحث فصل...");
      return;
    }
    rows = computeChapterRowsFromStats(chartState.chapterId, rawLessons, stats);
    if (titleText) titleText.textContent = chMeta ? `فصل ${chNum} · ${cleanTitle(chTitle)}` : "نمودار فصل";
    if (subtitle) subtitle.textContent = yearRangeBadge ? `${courseMeta.titleFa} · ${yearRangeBadge}` : courseMeta.titleFa;
  } else {
    const chList = courseIdx?.chapters || chartIdx?.chapters || [];
    rows = computeCourseRowsFromStats(stats, chList, chartState.yearFilter === "all");
    if (titleText) titleText.textContent = `نمودار ${courseMeta.titleFa}`;
    if (subtitle) subtitle.textContent = yearRangeBadge;
  }

  chartState.lastRows = rows;
  const rowsById = new Map(rows.map((r) => [r.id, r]));

  const totalQs = rows.reduce((s, r) => s + r.count, 0);
  const totalAns = rows.reduce((s, r) => s + r.answered, 0);
  const maxCount = Math.max(...rows.map((r) => r.count), 1);
  const topRow = rows.reduce((best, r) => (!best || r.count > best.count ? r : best), null);
  const topShare = totalQs > 0 && topRow ? Math.round((topRow.count / totalQs) * 100) : 0;

  const selectedExists = rows.some((r) => r.id === chartState.selectedId);
  if (!selectedExists) chartState.selectedId = null;

  body.innerHTML = `
    <div class="qchart-summary-strip">
      <div class="qchart-kpi">
        <span class="qchart-kpi-val"><bdi dir="ltr">${totalQs}</bdi></span>
        <span class="qchart-kpi-lbl">کل تست‌ها</span>
      </div>
      <div class="qchart-kpi">
        <span class="qchart-kpi-val"><bdi dir="ltr">${rows.length}</bdi></span>
        <span class="qchart-kpi-lbl">${isChapterScope ? "تعداد مبحث" : "تعداد فصل"}</span>
      </div>
      <div class="qchart-kpi">
        <span class="qchart-kpi-val"><bdi dir="ltr">${topShare}%</bdi></span>
        <span class="qchart-kpi-lbl">${isChapterScope ? "سهم بیشترین مبحث" : "سهم پرتست‌ترین فصل"}</span>
      </div>
      <div class="qchart-kpi">
        <span class="qchart-kpi-val"><bdi dir="ltr">${totalQs ? Math.round((totalAns / totalQs) * 100) : 0}%</bdi></span>
        <span class="qchart-kpi-lbl">پاسخ‌داده‌شده</span>
      </div>
    </div>

    <div class="qchart-toolbar">
      <div class="qchart-toolbar-start">
        ${isChapterScope ? `
          <button type="button" class="btn btn-sm qchart-back-btn" id="btnQchartBackCourse">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>نمودار کل درس</span>
          </button>
        ` : ""}
        <div class="qchart-sort-group qchart-year-group" role="group" aria-label="فیلتر بازه زمانی آزمون">
          <button type="button" class="qchart-sort-btn ${chartState.yearFilter === "last3" ? "active is-filter-active" : ""}" data-qchart-year="last3">۳ سال اخیر</button>
          <button type="button" class="qchart-sort-btn ${chartState.yearFilter === "from1399" ? "active is-filter-active" : ""}" data-qchart-year="from1399">۱۳۹۹ به بعد</button>
          ${chartState.yearFilter !== "all" ? `<button type="button" class="qchart-sort-btn qchart-year-reset" data-qchart-year="all" title="نمایش همه سال‌ها">همه</button>` : ""}
        </div>
      </div>
      <div class="qchart-sort-group" role="group" aria-label="مرتب‌سازی نمودار">
        <button type="button" class="qchart-sort-btn ${chartState.sortBy === "count" ? "active" : ""}" data-qchart-sort="count">پرتست‌ترین</button>
        <button type="button" class="qchart-sort-btn ${chartState.sortBy === "order" ? "active" : ""}" data-qchart-sort="order">${isChapterScope ? "ترتیب مبحث" : "ترتیب فصل"}</button>
      </div>
    </div>

    <div class="qchart-bars-list" role="list">
      ${rows.length ? rows.map((row) => {
        const widthPct = row.count > 0 ? Math.max(4, (row.count / maxCount) * 100) : 0;
        const ansPct = row.count > 0 ? Math.min(100, (row.answered / row.count) * 100) : 0;
        const sharePct = totalQs > 0 ? Math.round((row.count / totalQs) * 100) : 0;
        const tierCls = row.count > 0 ? getTierClass(row.count / maxCount) : "tier-zero";
        const isSelected = chartState.selectedId === row.id;

        return `
          <div class="qchart-item ${isSelected ? "is-selected" : ""}" role="listitem">
            <button type="button" class="qchart-row-btn" data-qchart-row="${escapeHtml(row.id)}" aria-expanded="${isSelected}">
              <div class="qchart-row-head">
                <span class="qchart-row-label">
                  <span class="qchart-row-num"><bdi dir="ltr">${row.num}</bdi></span>
                  <span class="qchart-row-title">${escapeHtml(row.title)}</span>
                </span>
                <span class="qchart-row-stats">
                  ${row.count > 0 ? `<span class="qchart-row-share"><bdi dir="ltr">${sharePct}%</bdi></span>` : ""}
                  <span class="qchart-row-count ${row.count === 0 ? "is-zero" : ""}"><bdi dir="ltr">${row.count}</bdi></span>
                </span>
              </div>
              <div class="qchart-track" aria-hidden="true">
                <span class="qchart-bar ${tierCls}" style="width:${widthPct.toFixed(1)}%">
                  ${row.answered > 0 ? `<span class="qchart-bar-done" style="width:${ansPct.toFixed(1)}%"></span>` : ""}
                </span>
              </div>
            </button>
            ${isSelected ? buildActionDockHtml(row, isChapterScope) : ""}
          </div>
        `;
      }).join("") : `<div class="empty-state">اطلاعاتی برای نمایش وجود ندارد.</div>`}
    </div>

    ${rows.some((r) => r.answered > 0) ? `
      <div class="qchart-legend-foot">
        <span class="qchart-leg-item"><i class="qchart-leg-swatch is-total"></i> تعداد تست</span>
        <span class="qchart-leg-item"><i class="qchart-leg-swatch is-done"></i> بخش پاسخ‌داده‌شده</span>
      </div>
    ` : ""}
  `;

  const backBtn = document.getElementById("btnQchartBackCourse");
  if (backBtn) {
    backBtn.onclick = () => {
      chartState.scope = "course";
      chartState.selectedId = chartState.chapterId;
      chartState.chapterId = null;
      renderModalBody();
    };
  }

  body.querySelectorAll("[data-qchart-year]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.qchartYear || "all";
      chartState.yearFilter = chartState.yearFilter === target ? "all" : target;
      renderModalBody();
    };
  });

  body.querySelectorAll("[data-qchart-sort]").forEach((btn) => {
    btn.onclick = () => {
      chartState.sortBy = btn.dataset.qchartSort === "order" ? "order" : "count";
      renderModalBody();
    };
  });

  // Surgical DOM update on row click (avoids rebuilding the entire chart modal)
  body.querySelectorAll("[data-qchart-row]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.qchartRow;
      const prevId = chartState.selectedId;
      const prevItem = prevId ? body.querySelector(".qchart-item.is-selected") : null;
      if (prevItem) {
        prevItem.classList.remove("is-selected");
        prevItem.querySelector("[data-qchart-row]")?.setAttribute("aria-expanded", "false");
        prevItem.querySelector(".qchart-action-dock")?.remove();
      }

      if (prevId === id) {
        chartState.selectedId = null;
        return;
      }

      chartState.selectedId = id;
      const nextItem = btn.closest(".qchart-item");
      const row = rowsById.get(id);
      if (nextItem && row) {
        nextItem.classList.add("is-selected");
        btn.setAttribute("aria-expanded", "true");
        nextItem.insertAdjacentHTML("beforeend", buildActionDockHtml(row, isChapterScope));
        bindActionDockEvents(nextItem.querySelector(".qchart-action-dock"), isChapterScope);
        if (typeof nextItem.scrollIntoView === "function") {
          nextItem.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    };
  });

  bindActionDockEvents(body, isChapterScope);
}

export async function openCourseChartModal(courseId, triggerEl = null) {
  bindModalChromeOnce();
  const { backdrop } = getModalEls();
  if (!backdrop || !courseId) return;

  chartState.scope = "course";
  chartState.courseId = courseId;
  chartState.chapterId = null;
  chartState.selectedId = null;
  if (triggerEl) chartState.returnFocusEl = triggerEl;

  if (!backdrop.classList.contains("open")) {
    openModalFrom(backdrop, triggerEl);
  }
  renderModalBody();

  // Fetch tiny chart_index.json (~10 KB gz) instead of multi-MB questions.json
  const needsIndex = !state.courseIndexCache.has(courseId);
  const [_, chartIdx] = await Promise.all([
    needsIndex ? ensureAllCourseIndexes() : null,
    state.courseQuestionsCache.has(courseId) ? null : fetchCourseChartIndex(courseId)
  ]);
  if (!chartIdx && !state.courseQuestionsCache.has(courseId)) {
    await fetchCourseQuestions(courseId);
  }
  if (chartState.scope === "course" && chartState.courseId === courseId && backdrop.classList.contains("open")) {
    renderModalBody();
  }
}

export async function openChapterChartModal(courseId, chapterId, triggerEl = null) {
  bindModalChromeOnce();
  const { backdrop } = getModalEls();
  if (!backdrop || !courseId || !chapterId) return;

  chartState.scope = "chapter";
  chartState.courseId = courseId;
  chartState.chapterId = chapterId;
  chartState.selectedId = null;
  if (triggerEl) chartState.returnFocusEl = triggerEl;

  if (!backdrop.classList.contains("open")) {
    openModalFrom(backdrop, triggerEl);
  }
  renderModalBody();

  const needsIndex = !state.courseIndexCache.has(courseId);
  const [_, chartIdx] = await Promise.all([
    needsIndex ? ensureAllCourseIndexes() : null,
    state.courseQuestionsCache.has(courseId) ? null : fetchCourseChartIndex(courseId)
  ]);
  const hasPrebuiltLessons = Boolean(chartIdx?.lessons?.[chapterId] || state.courseChartIndexCache.get(courseId)?.lessons?.[chapterId]);
  if (!hasPrebuiltLessons) {
    await Promise.all([
      fetchCourseChapter(courseId, chapterId),
      !chartIdx && !state.courseQuestionsCache.has(courseId) ? fetchCourseQuestions(courseId) : null
    ]);
  }
  if (
    chartState.scope === "chapter" &&
    chartState.courseId === courseId &&
    chartState.chapterId === chapterId &&
    backdrop.classList.contains("open")
  ) {
    renderModalBody();
  }
}

export function bindChartTriggerButtons(scope = document) {
  scope.querySelectorAll("[data-open-course-chart]").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCourseChartModal(btn.dataset.openCourseChart, btn);
    };
  });
  scope.querySelectorAll("[data-open-chapter-chart]").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const [courseId, chId] = String(btn.dataset.openChapterChart || "").split("|");
      if (courseId && chId) openChapterChartModal(courseId, chId, btn);
    };
  });
}
