/* Hubs: main landing tiles, Learning hub & Beyond Medicine hub */
import { AVAILABLE_COURSES, PRACTICE_RESOURCES, SECTION_ART } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { ensureAllBookIndexes, ensureAllCourseIndexes, fetchBookIndex, fetchIndex, getActiveBookIndex, getContinueTarget, openBookMicroById, openCourseUnit, openMicroById } from "./loader.js";
import { getLoadedChunk, loadChunk } from "./chunks.js";
import { getSyncStatusSummary, pullAndMerge } from "./sync.js";
import { Ico, escapeHtml } from "./utils.js";

let hubSearchFilter = "";
let hubSearchTimer = null;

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
    <div class="landing-top-row" id="landingTopRow">
      <h1 class="landing-title" dir="ltr">Scrub</h1>
      <div class="landing-top-actions">
        ${hasHistory ? `
          <button type="button" class="btn-resume-compact" id="btnHubResume">
            ادامه مطالعه قبلی
          </button>
        ` : ""}
        <div class="hub-search-shell" id="hubSearchShell">
          <div class="hub-search-bar" id="hubSearchBar">
            <button type="button" class="hub-search-char" id="btnHubSearchToggle" aria-label="جستجو" aria-expanded="false">
              <img src="icons/sections/search_lens.svg?v=60" alt="" width="30" height="30" />
            </button>
            <label class="sr-only" for="hubSearchInput">جستجو</label>
            <input
              type="search"
              id="hubSearchInput"
              class="hub-search-input"
              placeholder="جستجو"
              dir="auto"
              autocomplete="off"
              enterkeyhint="search"
              maxlength="80"
              tabindex="-1"
            />
            <button type="button" class="hub-search-clear-text" id="btnHubSearchClearText" hidden>پاک کردن</button>
            <button type="button" class="hub-search-close" id="btnHubSearchClose" aria-label="بستن جستجو" tabindex="-1"><span class="ico-slot-xs" aria-hidden="true">${Ico("close")}</span></button>
          </div>
          <div class="hub-search-panel" id="hubSearchPanel" hidden></div>
        </div>
      </div>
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
            <img src="${t.art}" alt="" width="112" height="112" loading="lazy" decoding="async" />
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
              <img src="${res.art}" alt="${escapeHtml(res.titleFa)}" width="104" height="104" loading="lazy" decoding="async" />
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
    btnRes.onclick = async () => {
      const cont = getContinueTarget();
      if (cont.isCourse) openCourseUnit(cont.courseId, cont.unitId, cont.lessonMode, cont.microIndex, cont.slideIdx, true);
      else if (cont.bookId && cont.bookId !== "mcgee") openBookMicroById(cont.bookId, cont.microId, cont.slideIdx || 0);
      else {
        if (!state.index) await fetchIndex();
        const nextCont = getContinueTarget();
        openMicroById(nextCont.microId, nextCont.slideIdx || 0);
      }
    };
  }
  const syncBadge = document.getElementById("hubSyncBadge");
  if (syncBadge) syncBadge.onclick = () => pullAndMerge(true, false);

  // Smooth expandable search icon -> full bar with Clear & red Close button
  const topRow = document.getElementById("landingTopRow");
  const searchShell = document.getElementById("hubSearchShell");
  const searchToggle = document.getElementById("btnHubSearchToggle");
  const searchInput = document.getElementById("hubSearchInput");
  const searchPanel = document.getElementById("hubSearchPanel");
  const clearTextBtn = document.getElementById("btnHubSearchClearText");
  const closeBtn = document.getElementById("btnHubSearchClose");

  if (searchShell && searchInput && searchPanel && searchToggle) {
    const syncBarControls = () => {
      const hasText = Boolean(searchInput.value.length);
      if (clearTextBtn) clearTextBtn.hidden = !hasText;
    };

    let hubSearchSeq = 0;
    const paintResults = () => {
      const val = searchInput.value;
      syncBarControls();
      if (!val.trim()) {
        hubSearchSeq += 1;
        searchPanel.hidden = true;
        searchPanel.innerHTML = "";
        return;
      }
      const seq = ++hubSearchSeq;
      searchPanel.hidden = false;
      const runPaint = (mod) => {
        if (seq !== hubSearchSeq || !searchInput.value.trim()) return;
        mod.renderSearchInto(searchPanel, searchInput.value, hubSearchFilter, {
          onNavigate: () => closeSearch(true),
          onSuggestion: (term) => {
            searchInput.value = term;
            hubSearchFilter = "";
            paintResults();
          },
          onFilter: (nextFilter) => {
            hubSearchFilter = nextFilter;
            paintResults();
          }
        });
      };
      const ready = getLoadedChunk("search");
      if (ready) runPaint(ready);
      else {
        searchPanel.innerHTML = `<div class="srch-loading-bar"></div>`;
        loadChunk("search").then(runPaint).catch(() => {
          if (seq === hubSearchSeq) {
            searchPanel.innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--text-muted);text-align:center;">خطا در بارگذاری جستجو</div>`;
          }
        });
      }
    };

    const warmCorpusLive = () => {
      loadChunk("search").then((mod) => mod.ensureSearchMeta()).catch(() => {});
    };

    const expandSearch = () => {
      searchShell.classList.add("is-expanded");
      topRow?.classList.add("is-searching");
      searchToggle.setAttribute("aria-expanded", "true");
      searchInput.tabIndex = 0;
      if (closeBtn) closeBtn.tabIndex = 0;
      warmCorpusLive();
      syncBarControls();
      requestAnimationFrame(() => searchInput.focus());
      if (searchInput.value.trim()) paintResults(true);
    };

    const closeSearch = (clearQuery = true) => {
      hubSearchSeq += 1;
      if (hubSearchTimer) clearTimeout(hubSearchTimer);
      searchPanel.hidden = true;
      searchPanel.innerHTML = "";
      if (clearQuery) {
        searchInput.value = "";
        hubSearchFilter = "";
      }
      searchShell.classList.remove("is-expanded");
      topRow?.classList.remove("is-searching");
      searchToggle.setAttribute("aria-expanded", "false");
      searchInput.tabIndex = -1;
      if (closeBtn) closeBtn.tabIndex = -1;
      searchInput.blur();
      syncBarControls();
    };

    searchToggle.onclick = () => {
      if (!searchShell.classList.contains("is-expanded")) expandSearch();
      else searchInput.focus();
    };

    searchInput.addEventListener("input", () => {
      if (hubSearchTimer) clearTimeout(hubSearchTimer);
      syncBarControls();
      const val = searchInput.value.trim();
      if (!val) {
        hubSearchFilter = "";
        searchPanel.hidden = true;
        searchPanel.innerHTML = "";
        return;
      }
      warmCorpusLive();
      // Instant snappy feedback: titles/tags/prefixes immediately at 75ms
      hubSearchTimer = setTimeout(() => paintResults(true), 75);
    });

    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (hubSearchTimer) clearTimeout(hubSearchTimer);
        paintResults(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeSearch(true);
      }
    });

    if (clearTextBtn) {
      clearTextBtn.onclick = () => {
        if (hubSearchTimer) clearTimeout(hubSearchTimer);
        searchInput.value = "";
        hubSearchFilter = "";
        searchPanel.hidden = true;
        searchPanel.innerHTML = "";
        searchInput.focus();
        syncBarControls();
      };
    }

    if (closeBtn) {
      closeBtn.onclick = () => closeSearch(true);
    }

    const onOutside = (e) => {
      if (!document.body.contains(searchShell)) {
        document.removeEventListener("pointerdown", onOutside);
        return;
      }
      if (searchShell.classList.contains("is-expanded") && !searchShell.contains(e.target)) {
        closeSearch(!searchInput.value.trim());
      }
    };
    document.addEventListener("pointerdown", onOutside);
  }

  document.querySelectorAll("[data-go-sec]").forEach((card) => {
    card.onclick = async () => {
      const sec = card.dataset.goSec;
      const coursesReady = AVAILABLE_COURSES.every((c) => state.courseIndexCache.has(c.id));
      const booksReady = PRACTICE_RESOURCES.every((b) => b.id === "mcgee" ? Boolean(state.index) : state.bookIndexCache.has(b.id));
      if (sec === "quiz") {
        if (!coursesReady) await ensureAllCourseIndexes();
        state.selectedQuizCourseId = null;
        state.quizMode = null;
        state.quizExamGroup = null;
        state.quizChapterId = null;
        state.quizLessonId = null;
        state.quizPaletteOpen = false;
        state.quizShowMeta = false;
      } else if (sec === "comprehensive" || sec === "micro") {
        if (!coursesReady) await ensureAllCourseIndexes();
        state.selectedCourseId = null;
        state.expandedUnitId = null;
      } else if (sec === "practice") {
        if (!booksReady) await ensureAllBookIndexes();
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
