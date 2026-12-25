/* Quiz: 3-branch flow, residency/pre-internship split, smart unanswered resume, locked highlight & stats */
import { AVAILABLE_COURSES, OPT_KEYS_FA, PUZZLES_COMPLETE } from "./constants.js";
import { hooks, state } from "./state.js";
import { playBookmarkLiquid } from "./motion.js";
import { saveAndSync } from "./storage.js";
import { formatInline, renderRichExplanation } from "./markdown.js";
import { fetchCourseQuestions, openCourseLessonById, showScreenLoader } from "./loader.js";
import { bindChartTriggerButtons } from "./qchart.js";
import { Ico, cleanTitle, escapeHtml, recordDailyActivity, showToast, shuffleArray, touchStreak, triggerIconSwap } from "./utils.js";

export function isResidencyQuestion(q) {
  if (!q) return false;
  if (String(q.exam_type || "").includes("دستیاری")) return true;
  if (String(q.exam_label || "").includes("دستیاری")) return true;
  if (Array.isArray(q.topic_tags) && q.topic_tags.some((t) => String(t).includes("آزمون دستیاری") || String(t).trim() === "دستیاری")) return true;
  return false;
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

function getQuizScopeKey() {
  if (!state.selectedQuizCourseId || !state.quizMode) return "";
  if (state.quizMode === "chapter" && state.quizChapterId) {
    return state.quizLessonId
      ? `lesson:${state.selectedQuizCourseId}:${state.quizChapterId}:${state.quizLessonId}`
      : `chapter:${state.selectedQuizCourseId}:${state.quizChapterId}`;
  }
  if (state.quizMode === "exam_desc" && state.quizExamGroup) return `exam:${state.selectedQuizCourseId}:${state.quizExamGroup}`;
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

function recordQuizScopeProgress(scopeKey, list, qIdx, qId) {
  if (!scopeKey || !state.profile || !Array.isArray(list) || !list.length) return;
  if (!state.profile.quizProgress) state.profile.quizProgress = {};
  const prev = state.profile.quizProgress[scopeKey] || { lastIndex: -1, seenIds: [], round: 1, updatedAt: 0 };
  const allAnswered = list.every((q) => typeof state.profile.quizAnswers?.[q.q_id]?.selectedIndex === "number");

  let nextSeen = Array.isArray(prev.seenIds) ? [...prev.seenIds] : [];
  let nextRound = Number(prev.round) || 1;
  if (allAnswered) {
    if (nextSeen.length >= list.length) {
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

function getExamGroupQuestions(qBundle, group) {
  if (!qBundle || !Array.isArray(qBundle.questions)) return [];
  const byId = new Map(qBundle.questions.map((q) => [q.q_id, q]));
  const ids = qBundle.orders?.exam_desc || [];
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const base = ordered.length ? ordered : qBundle.questions;
  if (group === "residency") return base.filter(isResidencyQuestion);
  if (group === "pre_internship") return base.filter((q) => !isResidencyQuestion(q));
  return base;
}

/* 5. Quiz 3-Branch Flow: Subject -> [فصل به فصل | طبق آزمون (دستیاری / پیش‌کارورزی) | مختلط] -> Questions */
function getActiveQuizQuestions(qBundle) {
  if (!qBundle || !Array.isArray(qBundle.questions)) return [];
  const byId = new Map(qBundle.questions.map((q) => [q.q_id, q]));
  if (state.quizMode === "chapter" && state.quizChapterId) {
    const chQs = qBundle.questions.filter((q) => q.chapter_id === state.quizChapterId);
    return state.quizLessonId ? chQs.filter((q) => q.lesson_id === state.quizLessonId) : chQs;
  }
  if (state.quizMode === "exam_desc") {
    return getExamGroupQuestions(qBundle, state.quizExamGroup);
  }
  if (state.quizMode === "mixed") {
    if (state.quizMixedIds.length !== qBundle.questions.length) {
      state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
    }
    const ordered = state.quizMixedIds.map((id) => byId.get(id)).filter(Boolean);
    return ordered.length ? ordered : qBundle.questions;
  }
  return qBundle.questions;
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
                  <img src="${course.art}" alt="${escapeHtml(course.titleFa)}" width="104" height="104" loading="lazy" decoding="async" />
                </span>
                <span class="subject-name">${escapeHtml(course.titleFa)}</span>
                <span class="subject-count-pill"><bdi dir="ltr">${chCount}</bdi> فصل</span>
              </button>
              <button type="button" class="chart-fab-btn" data-open-course-chart="${course.id}" title="نمودار فراوانی تست‌های ${escapeHtml(course.titleFa)}" aria-label="نمودار فراوانی تست‌های ${escapeHtml(course.titleFa)}">
                <span class="ico-slot-sm" aria-hidden="true">${Ico("yieldChart")}</span>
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
  if (!qBundle) return `<div class="card empty-state">در حال بارگذاری تست‌ها...</div>`;

  // Stage 3a: Exam group picker inside "طبق آزمون" (دستیاری / پیش‌کارورزی)
  if (state.quizMode === "exam_desc" && !state.quizExamGroup) {
    const resStats = getExamGroupStats(getExamGroupQuestions(qBundle, "residency"));
    const preStats = getExamGroupStats(getExamGroupQuestions(qBundle, "pre_internship"));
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
      </div>
    `;
  }

  // Stage 3b: Chapter picker inside "فصل به فصل"
  if (state.quizMode === "chapter" && !state.quizChapterId) {
    const chapters = courseIdx?.chapters || [];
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
          const chQs = qBundle.questions.filter((q) => q.chapter_id === unit.unit_id);
          const answeredInCh = chQs.filter((q) => typeof state.profile.quizAnswers?.[q.q_id]?.selectedIndex === "number").length;
          const fullDone = chQs.length > 0 && answeredInCh === chQs.length;
          const nodeState = fullDone ? "done" : (answeredInCh > 0 ? "current" : "untouched");
          const amoSvg = window.SH_ICONS
            ? window.SH_ICONS.buildAmorphousNodeHtml(unit.number + uIdx, courseMeta.art, courseMeta.accent, nodeState, `q_${courseMeta.id}_${unit.unit_id}`)
            : "";
          const cylSvg = window.SH_ICONS
            ? window.SH_ICONS.buildWaterCylinderHtml(chQs.length || 1, answeredInCh, answeredInCh > 0 && !fullDone, fullDone, courseMeta.accent, `q_${courseMeta.id}_${unit.unit_id}`)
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
                  <div class="unified-chapter-meta"><bdi dir="ltr">${answeredInCh} / ${chQs.length}</bdi> تست</div>
                </div>
              </div>
              <span class="ico-slot-sm" style="color:var(--text-muted);" aria-hidden="true">${Ico("arrowLeft")}</span>
            </button>
          `;
        }).join("")}
      </div>
    `;
  }

  // Stage 4: Active Quiz Runner (repeatable review mode, paginated 20/page palette, exam-only header + ok/err counters)
  const list = getActiveQuizQuestions(qBundle);
  if (!list.length) return `<div class="card empty-state">هنوز تستی برای این بخش ثبت نشده است.</div>`;

  const qIdx = Math.max(0, Math.min(state.quizIndex, list.length - 1));
  state.quizIndex = qIdx;
  const q = list[qIdx];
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

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pPage = Math.max(0, Math.min(state.quizPalettePage, totalPages - 1));
  state.quizPalettePage = pPage;
  const pageStart = pPage * PAGE_SIZE;
  const pageSlice = list.slice(pageStart, pageStart + PAGE_SIZE);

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
      <button type="button" class="btn-palette-toggle ${state.quizPaletteOpen ? "is-open" : ""}" id="btnToggleQuizPalette" aria-expanded="${state.quizPaletteOpen}">
        <img src="icons/sections/quiz_list.svg" alt="" width="18" height="18" />
        <span>${state.quizPaletteOpen ? "بستن لیست تست‌ها" : "لیست تست‌ها"}</span>
      </button>
      <span class="pill-sm"><bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi></span>
    </div>

    ${state.quizPaletteOpen ? `
      <div class="quiz-palette-drawer" id="quizPaletteDrawer">
        <div class="quiz-palette-head">
          <form class="quiz-goto-form" id="quizGotoForm">
            <label class="setting-label" for="quizGotoInput" style="font-size:12px;">برو به</label>
            <input class="quiz-goto-input" id="quizGotoInput" type="number" min="1" max="${list.length}" inputmode="numeric" placeholder="${qIdx + 1}" />
            <button type="submit" class="btn btn-primary btn-sm">برو</button>
          </form>
          <button type="button" class="btn btn-ghost btn-sm" id="btnCloseQuizPalette">✕ بستن</button>
        </div>
        <div class="quiz-palette-grid">
          ${pageSlice.map((it, localI) => {
            const idx = pageStart + localI;
            const st = state.profile.quizStats?.[it.q_id];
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
            ${renderRichExplanation(q.explanation_fa || "", q)}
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

      <div class="quiz-nav-strip">
        <button type="button" class="btn nav-action-btn btn-prev-red" id="btnQuizPrev" ${qIdx > 0 ? "" : "disabled"}>قبلی</button>
        <div class="quiz-progress-nums"><bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi></div>
        <button type="button" class="btn nav-action-btn btn-next-green" id="btnQuizNext" ${qIdx < list.length - 1 ? "" : "disabled"}>بعدی</button>
      </div>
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
    if (el) el.onclick = () => { state.selectedQuizCourseId = null; state.quizMode = null; state.quizExamGroup = null; state.quizChapterId = null; state.quizLessonId = null; hooks.render(true, true); };
  });
  ["btnBackQuizModes", "btnBackQuizModesTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.quizMode = null; state.quizExamGroup = null; state.quizChapterId = null; state.quizLessonId = null; state.quizIndex = 0; hooks.render(true, true); };
  });
  ["btnBackExamGroups", "btnBackExamGroupsCrumb"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.quizExamGroup = null; state.quizLessonId = null; state.quizIndex = 0; state.quizCurrentPick = null; hooks.render(true, true); };
  });
  const backQCh = document.getElementById("btnBackQuizChapters");
  if (backQCh) backQCh.onclick = () => { state.quizChapterId = null; state.quizLessonId = null; state.quizIndex = 0; state.quizCurrentPick = null; hooks.render(true, true); };

  document.querySelectorAll("[data-select-quiz-course]").forEach((card) => {
    card.onclick = async () => {
      const cId = card.dataset.selectQuizCourse;
      if (!state.courseQuestionsCache.has(cId)) showScreenLoader("در حال دریافت تست‌ها...");
      await fetchCourseQuestions(cId);
      state.selectedQuizCourseId = cId;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-qmode]").forEach((card) => {
    card.onclick = async () => {
      const mode = card.dataset.pickQmode;
      if (!state.courseQuestionsCache.has(state.selectedQuizCourseId)) showScreenLoader("در حال آماده‌سازی تست‌ها...");
      const qBundle = await fetchCourseQuestions(state.selectedQuizCourseId);
      state.quizMode = mode;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      if (mode === "mixed" && qBundle) {
        state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        const list = getActiveQuizQuestions(qBundle);
        state.quizIndex = getNextUnansweredIndex(list, `mixed:${state.selectedQuizCourseId}`);
        state.quizPalettePage = Math.floor(state.quizIndex / 20);
      } else {
        state.quizIndex = 0;
      }
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-exam-group]").forEach((card) => {
    card.onclick = () => {
      const group = card.dataset.pickExamGroup;
      state.quizExamGroup = group;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      const qBundle = state.courseQuestionsCache.get(state.selectedQuizCourseId);
      const list = getExamGroupQuestions(qBundle, group);
      state.quizIndex = getNextUnansweredIndex(list, `exam:${state.selectedQuizCourseId}:${group}`);
      state.quizPalettePage = Math.floor(state.quizIndex / 20);
      hooks.render(true, true);
    };
  });

  document.querySelectorAll("[data-pick-qch]").forEach((card) => {
    card.onclick = () => {
      const chId = card.dataset.pickQch;
      state.quizChapterId = chId;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      const qBundle = state.courseQuestionsCache.get(state.selectedQuizCourseId);
      const list = qBundle ? qBundle.questions.filter((q) => q.chapter_id === chId) : [];
      state.quizIndex = getNextUnansweredIndex(list, `chapter:${state.selectedQuizCourseId}:${chId}`);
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

  const qBundle = state.courseQuestionsCache.get(state.selectedQuizCourseId);
  const list = getActiveQuizQuestions(qBundle);
  const currentQ = list[state.quizIndex];
  const scopeKey = getQuizScopeKey();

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
  if (reshuffleBtn && qBundle) {
    reshuffleBtn.onclick = () => {
      state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
      state.quizIndex = 0;
      state.quizPalettePage = 0;
      state.quizCurrentPick = null;
      hooks.render(false, true);
    };
  }

  const palToggle = document.getElementById("btnToggleQuizPalette");
  if (palToggle) {
    palToggle.onclick = () => {
      state.quizPaletteOpen = !state.quizPaletteOpen;
      if (state.quizPaletteOpen) state.quizPalettePage = Math.floor(state.quizIndex / 20);
      hooks.render(false, false);
    };
  }
  const palClose = document.getElementById("btnCloseQuizPalette");
  if (palClose) palClose.onclick = () => { state.quizPaletteOpen = false; hooks.render(false, false); };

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
        state.quizIndex = num - 1;
        state.quizPalettePage = Math.floor((num - 1) / 20);
        state.quizCurrentPick = null;
        state.quizPaletteOpen = false;
        hooks.render(true, true);
      } else {
        showToast(`عدد بین ۱ تا ${list.length} وارد کنید`);
      }
    };
  }

  document.querySelectorAll("[data-q-jump]").forEach((pill) => {
    pill.onclick = () => {
      state.quizIndex = Number(pill.dataset.qJump || 0);
      state.quizCurrentPick = null;
      state.quizPaletteOpen = false;
      hooks.render(true, true);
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
      recordQuizScopeProgress(scopeKey, list, state.quizIndex, currentQ.q_id);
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
      openCourseLessonById(cId, unitId, lessonId, mode, 0);
    };
  });

  const prevBtn = document.getElementById("btnQuizPrev");
  const nextBtn = document.getElementById("btnQuizNext");
  if (prevBtn) prevBtn.onclick = () => { if (state.quizIndex > 0) { state.quizIndex--; state.quizCurrentPick = null; hooks.render(true, true); } };
  if (nextBtn) nextBtn.onclick = () => { if (state.quizIndex < list.length - 1) { state.quizIndex++; state.quizCurrentPick = null; hooks.render(true, true); } };
}
