/* Hubs: main landing tiles, Learning hub & Beyond Medicine hub */
import { PRACTICE_RESOURCES, SECTION_ART } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { ensureAllBookIndexes, ensureAllCourseIndexes, fetchBookIndex, getActiveBookIndex, getContinueTarget, openBookMicroById, openCourseUnit, openMicroById } from "./loader.js";
import { getSyncStatusSummary, pullAndMerge } from "./sync.js";
import { Ico, escapeHtml } from "./utils.js";

/* 2. Clean Square-Tile Landing Hub (title + large bespoke emblem, NO counts or subtitles!) */

export function renderHub() {
  const hasHistory = Boolean(state.profile.lastPosition);
  const syncLabel = getSyncStatusSummary();

  const tiles = [
    { key: "comprehensive", title: "Deep", art: SECTION_ART.comprehensive },
    { key: "micro", title: "Flash", art: SECTION_ART.micro },
    { key: "quiz", title: "Quiz", art: SECTION_ART.quiz },
    { key: "practice", title: "M.D", art: SECTION_ART.practice },
    { key: "saved", title: "Bank", art: SECTION_ART.highlights }
  ];

  return `
    <div class="landing-top-row">
      <h1 class="landing-title" dir="ltr">Scrub</h1>
      ${hasHistory ? `
        <button type="button" class="btn-resume-compact" id="btnHubResume">
          ادامه مطالعه قبلی
        </button>
      ` : ""}
    </div>

    <section class="hub-square-grid" aria-label="بخش‌های اصلی">
      ${tiles.map((t) => `
        <button type="button" class="hub-sq-tile" data-go-sec="${t.key}">
          <span class="hub-sq-art">
            <img src="${t.art}" alt="" width="112" height="112" fetchpriority="high" />
          </span>
          <span class="hub-sq-title" dir="ltr">${t.title}</span>
        </button>
      `).join("")}
    </section>

    <div class="hub-foot-meta">
      <button type="button" class="hub-sync-link" id="hubSyncBadge" title="همگام‌سازی با سرور">
        <span class="sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}" aria-hidden="true"></span>
        <span id="hubSyncText">${syncLabel}</span>
      </button>
    </div>
  `;
}

/* 2b. Learning Tab (Comprehensive + Micro Square Tiles) */
export function renderLearningHub() {
  const learningTiles = [
    { key: "comprehensive", title: "Deep", art: SECTION_ART.comprehensive },
    { key: "micro", title: "Flash", art: SECTION_ART.micro }
  ];
  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <span class="crumb-current" dir="ltr">Learning</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnGoHubTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title" dir="ltr">Learning</h1>
      </div>
    </div>

    <section class="learning-square-grid" aria-label="بخش‌های یادگیری">
      ${learningTiles.map((t) => `
        <button type="button" class="hub-sq-tile" data-open-learn="${t.key}">
          <span class="hub-sq-art">
            <img src="${t.art}" alt="" width="112" height="112" />
          </span>
          <span class="hub-sq-title" dir="ltr">${t.title}</span>
        </button>
      `).join("")}
    </section>
  `;
}


/* 4. Beyond Medicine Hub (McGee + Bates show chapter counts ONLY) */
export function renderPracticeHub() {
  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <span class="crumb-current" dir="ltr">M.D</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnGoHubTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title" dir="ltr">M.D</h1>
      </div>
    </div>

    <div class="subject-grid">
      ${PRACTICE_RESOURCES.map((res) => {
        const bIdx = getActiveBookIndex(res.id);
        const chCount = bIdx ? (bIdx.total_chapters || (bIdx.parts || []).reduce((s, p) => s + (p.chapters || []).length, 0)) : 1;
        return `
          <button type="button" class="subject-card" data-open-practice="${res.id}">
            <span class="subject-art">
              <img src="${res.art}" alt="${escapeHtml(res.titleFa)}" width="104" height="104" />
            </span>
            <span class="subject-name" dir="ltr">${escapeHtml(res.titleFa)}</span>
            <span class="subject-count-pill"><bdi dir="ltr">${chCount}</bdi> فصل</span>
          </button>
        `;
      }).join("")}
    </div>
  `;
}



export function bindHubEvents() {
  const btnRes = document.getElementById("btnHubResume");
  if (btnRes) {
    btnRes.onclick = () => {
      const cont = getContinueTarget();
      if (cont.isCourse) openCourseUnit(cont.courseId, cont.unitId, cont.lessonMode, cont.microIndex, cont.slideIdx, true);
      else if (cont.bookId && cont.bookId !== "mcgee") openBookMicroById(cont.bookId, cont.microId, cont.slideIdx || 0);
      else openMicroById(cont.microId, cont.slideIdx || 0);
    };
  }
  const syncBadge = document.getElementById("hubSyncBadge");
  if (syncBadge) syncBadge.onclick = () => pullAndMerge(true, false);

  document.querySelectorAll("[data-go-sec]").forEach((card) => {
    card.onclick = async () => {
      const sec = card.dataset.goSec;
      if (sec === "quiz") {
        await ensureAllCourseIndexes();
        state.selectedQuizCourseId = null;
        state.quizMode = null;
        state.quizExamGroup = null;
        state.quizChapterId = null;
        state.quizPaletteOpen = false;
        state.quizShowMeta = false;
      } else if (sec === "comprehensive" || sec === "micro") {
        await ensureAllCourseIndexes();
        state.selectedCourseId = null;
        state.expandedUnitId = null;
      } else if (sec === "practice") {
        await ensureAllBookIndexes();
      } else if (sec === "roadmap") {
        state.openParts.clear();
      }
      state.view = sec;
      hooks.render(true, true);
    };
  });
}

export function bindLearningHubEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  document.querySelectorAll("[data-open-learn]").forEach((btn) => {
    btn.onclick = async () => {
      await ensureAllCourseIndexes();
      state.selectedCourseId = null;
      state.expandedUnitId = null;
      state.view = btn.dataset.openLearn;
      hooks.render(true, true);
    };
  });
}


export function bindPracticeHubEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  document.querySelectorAll("[data-open-practice]").forEach((card) => {
    card.onclick = async () => {
      const bookId = card.dataset.openPractice || "mcgee";
      await fetchBookIndex(bookId);
      state.activeBookId = bookId;
      state.openParts.clear();
      state.searchQuery = "";
      state.roadmapFilter = "all";
      state.view = "roadmap";
      hooks.render(true, true);
    };
  });
}
