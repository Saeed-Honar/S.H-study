/* Question Distribution Charts (QB-style interactive course & chapter compass) */
import { AVAILABLE_COURSES } from "./constants.js";
import { hooks, state } from "./state.js";
import {
  buildInlineLoaderHtml,
  ensureAllCourseIndexes,
  fetchCourseChapter,
  fetchCourseQuestions,
  openCourseLessonById,
  openCourseUnit
} from "./loader.js";
import { openModalFrom } from "./motion.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

const chartState = {
  scope: "course", // "course" | "chapter"
  courseId: null,
  chapterId: null,
  sortBy: "count", // "count" | "order"
  selectedId: null,
  returnFocusEl: null,
  modalBound: false
};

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

function launchQuizTarget(courseId, chapterId, lessonId = null) {
  closeQchartModal();
  const qBundle = state.courseQuestionsCache.get(courseId);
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

function computeCourseRows(courseId, qBundle, courseIdx) {
  const chapters = courseIdx?.chapters || [];
  const answers = state.profile?.quizAnswers || {};
  const byCh = new Map();
  const answeredByCh = new Map();
  for (const q of (qBundle?.questions || [])) {
    byCh.set(q.chapter_id, (byCh.get(q.chapter_id) || 0) + 1);
    if (typeof answers[q.q_id]?.selectedIndex === "number") {
      answeredByCh.set(q.chapter_id, (answeredByCh.get(q.chapter_id) || 0) + 1);
    }
  }

  const rows = chapters.map((ch) => ({
    id: ch.unit_id,
    num: ch.number,
    title: cleanTitle(ch.title_fa || ch.title || ch.unit_id),
    count: byCh.has(ch.unit_id) ? byCh.get(ch.unit_id) : (ch.question_count || 0),
    answered: answeredByCh.get(ch.unit_id) || 0,
    lessonCount: ch.lesson_count || 0
  }));

  if (chartState.sortBy === "count") {
    rows.sort((a, b) => (b.count - a.count) || (a.num - b.num));
  } else {
    rows.sort((a, b) => a.num - b.num);
  }
  return rows;
}

function computeChapterRows(chapterId, unitData, qBundle) {
  const answers = state.profile?.quizAnswers || {};
  const byLesson = new Map();
  const answeredByLesson = new Map();
  for (const q of (qBundle?.questions || [])) {
    if (q.chapter_id !== chapterId) continue;
    const lid = q.lesson_id || "__unmapped__";
    byLesson.set(lid, (byLesson.get(lid) || 0) + 1);
    if (typeof answers[q.q_id]?.selectedIndex === "number") {
      answeredByLesson.set(lid, (answeredByLesson.get(lid) || 0) + 1);
    }
  }

  const rawLessons = unitData?.comprehensive_lessons?.length
    ? unitData.comprehensive_lessons
    : (unitData?.micro_lessons || []);

  const rows = rawLessons.map((l, i) => ({
    id: l.lesson_id,
    num: l.index || i + 1,
    title: cleanTitle(l.title || `مبحث ${i + 1}`),
    count: byLesson.get(l.lesson_id) || 0,
    answered: answeredByLesson.get(l.lesson_id) || 0
  }));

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

function renderModalBody() {
  const { titleText, subtitle, body } = getModalEls();
  if (!body) return;
  const courseMeta = AVAILABLE_COURSES.find((c) => c.id === chartState.courseId);
  const courseIdx = state.courseIndexCache.get(chartState.courseId);
  const qBundle = state.courseQuestionsCache.get(chartState.courseId);
  if (!courseMeta || !qBundle) {
    body.innerHTML = buildInlineLoaderHtml("در حال محاسبه فراوانی تست‌ها...");
    return;
  }

  const isChapterScope = chartState.scope === "chapter" && Boolean(chartState.chapterId);
  let rows = [];
  let chMeta = null;

  if (isChapterScope) {
    chMeta = courseIdx?.chapters?.find((c) => c.unit_id === chartState.chapterId) || null;
    const unitData = state.courseChapterCache.get(`${chartState.courseId}:${chartState.chapterId}`);
    if (!unitData) {
      if (titleText) titleText.textContent = chMeta ? `فصل ${chMeta.number} · ${cleanTitle(chMeta.title_fa)}` : "فراوانی تست‌های فصل";
      if (subtitle) subtitle.textContent = courseMeta.titleFa;
      body.innerHTML = buildInlineLoaderHtml("در حال دریافت مباحث فصل...");
      return;
    }
    rows = computeChapterRows(chartState.chapterId, unitData, qBundle);
    if (titleText) titleText.textContent = chMeta ? `فصل ${chMeta.number} · ${cleanTitle(chMeta.title_fa)}` : "فراوانی تست‌های فصل";
    if (subtitle) subtitle.textContent = `${courseMeta.titleFa} — توزیع تست‌ها در هر مبحث`;
  } else {
    rows = computeCourseRows(chartState.courseId, qBundle, courseIdx);
    if (titleText) titleText.textContent = `نمودار فراوانی تست‌های ${courseMeta.titleFa}`;
    if (subtitle) subtitle.textContent = "سهم هر فصل در کل تست‌های درس · روی هر فصل بزنید";
  }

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
      ${isChapterScope ? `
        <button type="button" class="btn btn-sm qchart-back-btn" id="btnQchartBackCourse">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>نمودار کل درس</span>
        </button>
      ` : `<span class="qchart-hint-inline">برای انتخاب Deep / Flash / Quiz روی هر ردیف بزنید</span>`}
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

  body.querySelectorAll("[data-qchart-sort]").forEach((btn) => {
    btn.onclick = () => {
      chartState.sortBy = btn.dataset.qchartSort === "order" ? "order" : "count";
      renderModalBody();
    };
  });

  body.querySelectorAll("[data-qchart-row]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.qchartRow;
      chartState.selectedId = chartState.selectedId === id ? null : id;
      renderModalBody();
      if (chartState.selectedId) {
        const selectedEl = body.querySelector(".qchart-item.is-selected");
        if (selectedEl && typeof selectedEl.scrollIntoView === "function") {
          selectedEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    };
  });

  body.querySelectorAll("[data-qchart-drill]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const chId = btn.dataset.qchartDrill;
      await openChapterChartModal(chartState.courseId, chId, null);
    };
  });

  body.querySelectorAll("[data-qchart-launch]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (btn.disabled) return;
      const mode = btn.dataset.qchartLaunch;
      const targetId = btn.dataset.targetId;
      if (mode === "quiz") {
        if (isChapterScope) launchQuizTarget(chartState.courseId, chartState.chapterId, targetId);
        else launchQuizTarget(chartState.courseId, targetId, null);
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

  await Promise.all([
    state.courseIndexCache.has(courseId) ? null : ensureAllCourseIndexes(),
    fetchCourseQuestions(courseId)
  ]);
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

  await Promise.all([
    state.courseIndexCache.has(courseId) ? null : ensureAllCourseIndexes(),
    fetchCourseQuestions(courseId),
    fetchCourseChapter(courseId, chapterId)
  ]);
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
