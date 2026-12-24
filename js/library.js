/* Course Library: subject chooser & smooth accordion chapters (all closed by default) */
import { AVAILABLE_COURSES } from "./constants.js";
import { hooks, state } from "./state.js";
import { buildInlineLoaderHtml, fetchCourseChapter, openCourseUnit, prefetchCourseChapter } from "./loader.js";
import { bindChartTriggerButtons } from "./qchart.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";
import { playHandoff, playStagger } from "./motion.js";

function renderLessonRowsHtml(selectedCourse, unit, lessonList, mode, modeSuffix) {
  return `
    <div class="lesson-rows-grid">
      ${lessonList.map((l, idxL) => {
        const done = Boolean(state.profile.completed?.[`${l.lesson_id}__${modeSuffix}`]);
        return `
          <button type="button" class="lesson-row-btn ${done ? "done" : ""}" data-open-unit="${selectedCourse.id}|${unit.unit_id}|${mode}|${idxL}">
            <span class="lesson-row-num">${done ? "✓" : l.index || idxL + 1}</span>
            <span class="lesson-row-title">${escapeHtml(cleanTitle(l.title))}</span>
          </button>
        `;
      }).join("")}
    </div>
  `;
}

function bindLessonRowClicks(scopeEl) {
  scopeEl.querySelectorAll("[data-open-unit]").forEach((btn) => {
    btn.onclick = () => {
      const [courseId, unitId, mode, mIdx] = btn.dataset.openUnit.split("|");
      openCourseUnit(courseId, unitId, mode, Number(mIdx || 0), 0, true);
    };
  });
}

/* 3. Subject-First Course Library (Subject shows chapter count ONLY; Chapter shows topic count ONLY!) */
export function renderCourseLibrary(mode) {
  const isMicro = mode === "micro";
  const heading = isMicro ? "Flash" : "Deep";
  const modeSuffix = isMicro ? "micro" : "comp";
  const selectedCourse = state.selectedCourseId
    ? AVAILABLE_COURSES.find((c) => c.id === state.selectedCourseId)
    : null;

  if (!selectedCourse) {
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current" dir="ltr">${heading}</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title" dir="ltr">${heading}</h1>
        </div>
        <div class="segmented-ctrl">
          <button type="button" class="seg-btn ${!isMicro ? "active" : ""}" data-switch-mode="comprehensive" dir="ltr">Deep</button>
          <button type="button" class="seg-btn ${isMicro ? "active" : ""}" data-switch-mode="micro" dir="ltr">Flash</button>
        </div>
      </div>

      <div class="subject-grid">
        ${AVAILABLE_COURSES.map((course) => {
          const idx = state.courseIndexCache.get(course.id);
          const chCount = idx ? idx.total_chapters : 1;
          return `
            <div class="subject-card-shell">
              <button type="button" class="subject-card" data-select-course="${course.id}">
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

  const idx = state.courseIndexCache.get(selectedCourse.id);
  const chapters = idx?.chapters || [];

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackCourseSubjects">${heading}</button>
      <span>/</span>
      <span class="crumb-current">${escapeHtml(selectedCourse.titleFa)}</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnBackCourseSubjectsTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <span class="header-mini-art"><img src="${selectedCourse.art}" alt="" width="38" height="38" /></span>
        <h1 class="view-title">${escapeHtml(selectedCourse.titleFa)}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm chart-trigger-btn" data-open-course-chart="${selectedCourse.id}" title="نمودار فراوانی تست‌های فصل‌ها" aria-label="نمودار فراوانی تست‌های فصل‌های ${escapeHtml(selectedCourse.titleFa)}">
          <span class="ico-slot-sm" aria-hidden="true">${Ico("yieldChart")}</span>
          <span>نمودار تست‌ها</span>
        </button>
        <div class="segmented-ctrl">
          <button type="button" class="seg-btn ${!isMicro ? "active" : ""}" data-switch-mode="comprehensive">جامع</button>
          <button type="button" class="seg-btn ${isMicro ? "active" : ""}" data-switch-mode="micro">میکرو</button>
        </div>
      </div>
    </div>

    <div class="chapter-stations-list">
      ${chapters.length ? chapters.map((unit, uIdx) => {
        const unitData = state.courseChapterCache.get(`${selectedCourse.id}:${unit.unit_id}`);
        const lessonList = unitData ? (isMicro ? unitData.micro_lessons : unitData.comprehensive_lessons) : [];
        const doneInUnit = lessonList.filter((l) => state.profile.completed?.[`${l.lesson_id}__${modeSuffix}`]).length;
        const totalInUnit = unit.lesson_count || lessonList.length;
        const fullDone = totalInUnit > 0 && doneInUnit === totalInUnit;
        const isStarted = doneInUnit > 0 && !fullDone;
        const nodeState = fullDone ? "done" : (isStarted ? "current" : "untouched");
        const isExpanded = state.expandedUnitId === unit.unit_id;

        const amoSvg = window.SH_ICONS
          ? window.SH_ICONS.buildAmorphousNodeHtml(unit.number + uIdx, selectedCourse.art, selectedCourse.accent, nodeState, `${selectedCourse.id}_${unit.unit_id}`)
          : "";
        const cylSvg = window.SH_ICONS
          ? window.SH_ICONS.buildWaterCylinderHtml(totalInUnit, doneInUnit, isStarted, fullDone, selectedCourse.accent, `${selectedCourse.id}_${unit.unit_id}`)
          : "";

        return `
          <div class="card chapter-acc-card ${isExpanded ? "is-open" : ""}" data-acc-unit="${unit.unit_id}">
            <div class="chapter-acc-head-row">
              <button type="button" class="chapter-acc-head" data-expand-unit="${unit.unit_id}" aria-expanded="${isExpanded}">
                <div class="unified-chapter-start">
                  <div class="unified-chapter-node">
                    <div class="amorphous-wrap">${amoSvg}</div>
                    ${cylSvg}
                  </div>
                  <div style="min-width:0;text-align:right;">
                    <div style="font-size:12px;color:var(--teal);font-weight:600;">فصل ${unit.number}</div>
                    <div class="unified-chapter-title">${escapeHtml(cleanTitle(unit.title_fa))}</div>
                  </div>
                </div>
                <div class="chapter-acc-meta-end">
                  <span class="topic-count-tile" title="تعداد مباحث"><bdi dir="ltr">${totalInUnit}</bdi></span>
                  <span class="chapter-chevron" aria-hidden="true">▼</span>
                </div>
              </button>
              <button type="button" class="chart-row-btn" data-open-chapter-chart="${selectedCourse.id}|${unit.unit_id}" title="نمودار تست‌های مباحث فصل ${unit.number}" aria-label="نمودار تست‌های مباحث فصل ${unit.number}">
                <span class="ico-slot-sm" aria-hidden="true">${Ico("yieldChart")}</span>
              </button>
            </div>
            <div class="chapter-acc-body" data-acc-body="${unit.unit_id}">
              ${isExpanded
                ? (unitData && lessonList.length
                    ? renderLessonRowsHtml(selectedCourse, unit, lessonList, mode, modeSuffix)
                    : buildInlineLoaderHtml("در حال دریافت مباحث فصل..."))
                : ""}
            </div>
          </div>
        `;
      }).join("") : `<div class="card empty-state">فصلی برای این درس ثبت نشده است.</div>`}
    </div>
  `;
}

export function bindCourseLibraryEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  ["btnBackCourseSubjects", "btnBackCourseSubjectsTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => {
      state.selectedCourseId = null;
      state.expandedUnitId = null;
      hooks.render(true, true);
    };
  });
  document.querySelectorAll("[data-select-course]").forEach((card) => {
    card.onclick = () => {
      const cId = card.dataset.selectCourse;
      state.selectedCourseId = cId;
      state.expandedUnitId = null;
      hooks.render(true, true);
    };
  });

  const mode = state.view === "micro" ? "micro" : "comprehensive";
  const isMicro = mode === "micro";
  const modeSuffix = isMicro ? "micro" : "comp";
  const selectedCourse = state.selectedCourseId
    ? AVAILABLE_COURSES.find((c) => c.id === state.selectedCourseId)
    : null;

  document.querySelectorAll("[data-expand-unit]").forEach((btn) => {
    const uid = btn.dataset.expandUnit;
    // Prefetch silently on hover/touch so opening feels instantaneous
    btn.addEventListener("pointerenter", () => {
      if (state.selectedCourseId) prefetchCourseChapter(state.selectedCourseId, uid);
    }, { passive: true });
    btn.addEventListener("touchstart", () => {
      if (state.selectedCourseId) prefetchCourseChapter(state.selectedCourseId, uid);
    }, { passive: true });

    btn.onclick = async () => {
      if (!selectedCourse) return;
      const card = document.querySelector(`[data-acc-unit="${uid}"]`);
      const body = document.querySelector(`[data-acc-body="${uid}"]`);

      if (state.expandedUnitId === uid) {
        state.expandedUnitId = null;
        if (card) card.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
        if (body) body.innerHTML = "";
        return;
      }

      // Close previously open accordion smoothly without full-page re-render
      if (state.expandedUnitId) {
        const prevCard = document.querySelector(`[data-acc-unit="${state.expandedUnitId}"]`);
        const prevBtn = document.querySelector(`[data-expand-unit="${state.expandedUnitId}"]`);
        const prevBody = document.querySelector(`[data-acc-body="${state.expandedUnitId}"]`);
        if (prevCard) prevCard.classList.remove("is-open");
        if (prevBtn) prevBtn.setAttribute("aria-expanded", "false");
        if (prevBody) prevBody.innerHTML = "";
      }

      state.expandedUnitId = uid;
      if (card) card.classList.add("is-open");
      btn.setAttribute("aria-expanded", "true");

      const cacheKey = `${selectedCourse.id}:${uid}`;
      let unitData = state.courseChapterCache.get(cacheKey);
      if (!unitData && body) {
        body.innerHTML = buildInlineLoaderHtml("در حال دریافت مباحث فصل...");
        unitData = await fetchCourseChapter(selectedCourse.id, uid);
        if (state.expandedUnitId !== uid) return; // User switched while loading
      }

      if (!body) return;
      const lessonList = unitData ? (isMicro ? unitData.micro_lessons : unitData.comprehensive_lessons) : [];
      if (lessonList.length) {
        const idx = state.courseIndexCache.get(selectedCourse.id);
        const unit = idx?.chapters?.find((c) => c.unit_id === uid) || { unit_id: uid };
        body.innerHTML = renderLessonRowsHtml(selectedCourse, unit, lessonList, mode, modeSuffix);
        bindLessonRowClicks(body);
        playHandoff(body);
        playStagger(body, ".lesson-row-btn");
      } else {
        body.innerHTML = `<div class="md-loader-inline"><span style="color:var(--text-muted);font-size:13px;">خطا در دریافت مباحث فصل. دوباره تلاش کنید.</span></div>`;
      }
    };
  });

  document.querySelectorAll("[data-switch-mode]").forEach((btn) => {
    btn.onclick = () => {
      state.expandedUnitId = null;
      state.view = btn.dataset.switchMode;
      hooks.render(false, true);
    };
  });
  bindLessonRowClicks(document);
  bindChartTriggerButtons(document);
}
