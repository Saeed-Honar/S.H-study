/* Hubs: main landing tiles, Learning hub & Beyond Medicine hub */
import { PRACTICE_RESOURCES, SECTION_ART } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { ensureAllBookIndexes, ensureAllCourseIndexes, fetchBookIndex, getActiveBookIndex, getContinueTarget, openBookMicroById, openCourseUnit, openMicroById } from "./loader.js";
import { bindSearchResultsActions, ensureSearchCorpus, isSearchCorpusReady, renderSearchResultsHtml, renderSearchSuggestionsHtml } from "./search.js";
import { getSyncStatusSummary, pullAndMerge } from "./sync.js";
import { Ico, escapeHtml } from "./utils.js";

let hubSearchFilter = "all";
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
    <div class="landing-top-row">
      <h1 class="landing-title" dir="ltr">Scrub</h1>
      ${hasHistory ? `
        <button type="button" class="btn-resume-compact" id="btnHubResume">
          ادامه مطالعه قبلی
        </button>
      ` : ""}
    </div>

    <section class="hub-search-shell" id="hubSearchShell" aria-label="جستجوی سریع">
      <div class="hub-search-bar" id="hubSearchBar">
        <span class="hub-search-char" aria-hidden="true">
          <img src="icons/sections/search_lens.svg?v=45" alt="" width="34" height="34" />
        </span>
        <label class="sr-only" for="hubSearchInput">جستجو در درسنامه، میکرودرسنامه و تست</label>
        <input
          type="search"
          id="hubSearchInput"
          class="hub-search-input"
          placeholder="جستجوی مبحث، فصل یا تست..."
          autocomplete="off"
          enterkeyhint="search"
          maxlength="80"
        />
        <button type="button" class="hub-search-clear" id="btnHubSearchClear" aria-label="پاک کردن جستجو" hidden>✕</button>
        <kbd class="hub-search-kbd" aria-hidden="true">/</kbd>
      </div>
      <div class="hub-search-panel" id="hubSearchPanel" hidden></div>
    </section>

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
    btnRes.onclick = () => {
      const cont = getContinueTarget();
      if (cont.isCourse) openCourseUnit(cont.courseId, cont.unitId, cont.lessonMode, cont.microIndex, cont.slideIdx, true);
      else if (cont.bookId && cont.bookId !== "mcgee") openBookMicroById(cont.bookId, cont.microId, cont.slideIdx || 0);
      else openMicroById(cont.microId, cont.slideIdx || 0);
    };
  }
  const syncBadge = document.getElementById("hubSyncBadge");
  if (syncBadge) syncBadge.onclick = () => pullAndMerge(true, false);

  // Bespoke Home Search Box (lazy-loads full corpus on first focus/input)
  const searchShell = document.getElementById("hubSearchShell");
  const searchInput = document.getElementById("hubSearchInput");
  const searchPanel = document.getElementById("hubSearchPanel");
  const clearBtn = document.getElementById("btnHubSearchClear");

  if (searchShell && searchInput && searchPanel) {
    const closePanel = () => {
      searchPanel.hidden = true;
      searchShell.classList.remove("is-active");
    };
    const paintResults = async (ensureFirst = false) => {
      const val = searchInput.value;
      if (clearBtn) clearBtn.hidden = !val.length;
      searchPanel.hidden = false;
      searchShell.classList.add("is-active");
      if (!val.trim()) {
        searchPanel.innerHTML = renderSearchSuggestionsHtml("");
      } else {
        if (ensureFirst && !isSearchCorpusReady()) {
          searchPanel.innerHTML = `<div class="srch-loading-row">در حال آماده‌سازی همه درس‌ها و تست‌ها...</div>`;
          await ensureSearchCorpus();
          if (searchInput.value !== val) return;
        }
        searchPanel.innerHTML = renderSearchResultsHtml(val, hubSearchFilter);
      }
      bindSearchResultsActions(searchPanel, {
        onNavigate: closePanel,
        onSample: (term) => {
          searchInput.value = term;
          hubSearchFilter = "all";
          paintResults(true);
        },
        onFilter: (nextFilter) => {
          hubSearchFilter = nextFilter;
          paintResults(false);
        }
      });
    };

    searchInput.addEventListener("focus", () => {
      ensureSearchCorpus().catch(() => {});
      paintResults(false);
    });
    searchInput.addEventListener("input", () => {
      if (hubSearchTimer) clearTimeout(hubSearchTimer);
      if (clearBtn) clearBtn.hidden = !searchInput.value.length;
      hubSearchTimer = setTimeout(() => paintResults(true), 120);
    });
    if (clearBtn) {
      clearBtn.onclick = () => {
        searchInput.value = "";
        hubSearchFilter = "all";
        clearBtn.hidden = true;
        searchInput.focus();
        paintResults(false);
      };
    }
    const onOutside = (e) => {
      if (!document.body.contains(searchShell)) {
        document.removeEventListener("pointerdown", onOutside);
        return;
      }
      if (!searchShell.contains(e.target)) closePanel();
    };
    document.addEventListener("pointerdown", onOutside);
  }

  document.querySelectorAll("[data-go-sec]").forEach((card) => {
    card.onclick = async () => {
      const sec = card.dataset.goSec;
      if (sec === "quiz") {
        await ensureAllCourseIndexes();
        state.selectedQuizCourseId = null;
        state.quizMode = null;
        state.quizExamGroup = null;
        state.quizChapterId = null;
        state.quizLessonId = null;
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
