/* Practice Books Roadmap (McGee & Bates): collapsible parts & clean Deep-matched chapter rows */
import { PART_WEB_ICONS } from "./constants.js";
import { hooks, state } from "./state.js";
import { getActiveBookIndex, getActiveBookMeta, getContinueTarget, openBookChapter } from "./loader.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

function buildPartStageHtml(part, matched, activeChId) {
  return `
    <div class="mcgee-part-body">
      <div class="lesson-rows-grid">
        ${matched.map((ch) => {
          const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
          const totalCnt = ch.micro_count || ch.micro_titles.length || 1;
          const fullDone = doneCnt >= totalCnt && totalCnt > 0;
          const isCurr = ch.id === activeChId && !fullDone;
          const pct = Math.min(100, Math.round((doneCnt / totalCnt) * 100));
          const chTitleText = cleanTitle(ch.title_fa || ch.title);

          return `
            <button type="button" class="lesson-row-btn mcgee-ch-row ${fullDone ? "done" : ""} ${isCurr ? "is-current" : ""}" data-open-ch="${ch.id}">
              <span class="lesson-row-num">${fullDone ? "✓" : ch.number}</span>
              <span class="mcgee-ch-main">
                <span class="lesson-row-title">${escapeHtml(chTitleText)}</span>
                <span class="mcgee-ch-meta">
                  <span class="mcgee-ch-prog-track"><span class="mcgee-ch-prog-fill" style="width:${pct}%"></span></span>
                  <bdi dir="ltr">${doneCnt}/${totalCnt}</bdi>
                </span>
              </span>
            </button>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function getMatchedChaptersForPart(part, q, filter) {
  return part.chapters.filter((ch) => {
    const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
    const fullDone = doneCnt === ch.micro_count;
    if (filter === "incomplete" && fullDone) return false;
    if (filter === "done" && !fullDone) return false;
    if (!q) return true;
    const tAll = `${ch.title} ${ch.title_fa || ""} ${part.title} ${part.title_fa || ""}`.toLowerCase();
    return tAll.includes(q) || ch.micro_titles.some((m) => m.title.toLowerCase().includes(q));
  });
}

function renderRoadmapPartsHtml(q) {
  const idxObj = getActiveBookIndex(state.activeBookId);
  if (!idxObj || !Array.isArray(idxObj.parts)) return "";
  const cont = getContinueTarget();
  const activeChId = cont.isCourse ? null : (cont.bookId === state.activeBookId ? cont.chId : null);
  const filter = state.roadmapFilter;

  return idxObj.parts.map((part) => {
    const partDisplayTitle = cleanTitle(part.title_fa || part.title);
    const matched = getMatchedChaptersForPart(part, q, filter);
    if (!matched.length) return "";

    const isOpen = q.length > 0 || filter !== "all" || state.openParts.has(part.id);

    return `
      <section class="part-section ${isOpen ? "is-open" : ""}" id="partSection_${part.id}">
        <button type="button" class="part-banner-pill ${isOpen ? "active-part" : ""}" data-toggle-part="${part.id}">
          <div class="part-banner-left">
            <div class="part-sys-icon"><img src="${PART_WEB_ICONS[part.id] || "icons/systems/intro.webp"}" alt="" width="42" height="42" loading="lazy" /></div>
            <div>
              <div class="part-pill-tag">بخش ${part.index} · <bdi dir="ltr">${part.chapters.length}</bdi> فصل</div>
              <div class="part-pill-title">${escapeHtml(partDisplayTitle)}</div>
            </div>
          </div>
          <span class="part-chevron" style="color:var(--text-muted);font-size:11px;" aria-hidden="true">${isOpen ? "▲" : "▼"}</span>
        </button>
        <div class="part-stage-slot" data-part-slot="${part.id}">
          ${isOpen ? buildPartStageHtml(part, matched, activeChId) : ""}
        </div>
      </section>
    `;
  }).join("");
}

export function renderRoadmap() {
  const bookMeta = getActiveBookMeta(state.activeBookId);
  const q = state.searchQuery.trim().toLowerCase();
  const partsHtml = renderRoadmapPartsHtml(q);

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackPractice" dir="ltr">M.D</button>
      <span>/</span>
      <span class="crumb-current" dir="ltr">${escapeHtml(bookMeta.titleFa)}</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnBackPracticeTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <span class="header-mini-art"><img src="${bookMeta.art}" alt="" width="38" height="38" /></span>
        <h1 class="view-title" dir="ltr">${escapeHtml(bookMeta.titleFa)}</h1>
      </div>
      <div class="search-expand-wrap ${state.searchQuery ? "has-value" : ""}">
        <span class="search-expand-ico" aria-hidden="true">${Ico("search")}</span>
        <label class="sr-only" for="searchInput">جستجو در فصل‌ها</label>
        <input class="search-input" id="searchInput" placeholder="جستجو در فصل‌ها" value="${escapeHtml(state.searchQuery)}" />
      </div>
    </div>

    <div class="roadmap-filter-bar" role="group" aria-label="فیلتر فصل‌ها">
      <button type="button" class="filter-pill ${state.roadmapFilter === "all" ? "active" : ""}" data-rm-filter="all">همه فصل‌ها</button>
      <button type="button" class="filter-pill ${state.roadmapFilter === "incomplete" ? "active" : ""}" data-rm-filter="incomplete">ناتمام</button>
      <button type="button" class="filter-pill ${state.roadmapFilter === "done" ? "active" : ""}" data-rm-filter="done">تکمیل‌شده</button>
    </div>

    <div id="roadmapPartsContainer">
      ${partsHtml || `<div class="card empty-state"><div>فصلی با این فیلتر پیدا نشد.</div><div class="empty-cta-wrap"><button type="button" class="btn btn-sm" data-clear-rm-filter>نمایش همه فصل‌ها</button></div></div>`}
    </div>
  `;
}

function bindOpenChapterClicks(scope) {
  scope.querySelectorAll("[data-open-ch]").forEach((el) => {
    el.onclick = () => openBookChapter(state.activeBookId || "mcgee", el.dataset.openCh, 0, 0, true);
  });
}

function bindRoadmapPartsListeners() {
  const container = document.getElementById("roadmapPartsContainer");
  if (!container) return;
  container.querySelectorAll("[data-toggle-part]").forEach((btn) => {
    btn.onclick = () => {
      const pid = btn.dataset.togglePart;
      const slot = container.querySelector(`[data-part-slot="${pid}"]`);
      const chev = btn.querySelector(".part-chevron");
      const q = state.searchQuery.trim().toLowerCase();
      const filter = state.roadmapFilter;

      if (state.openParts.has(pid)) {
        state.openParts.delete(pid);
        btn.classList.remove("active-part");
        btn.closest(".part-section")?.classList.remove("is-open");
        if (chev) chev.textContent = "▼";
        if (slot) slot.innerHTML = "";
      } else {
        state.openParts.add(pid);
        btn.classList.add("active-part");
        btn.closest(".part-section")?.classList.add("is-open");
        if (chev) chev.textContent = "▲";
        const idxObj = getActiveBookIndex(state.activeBookId);
        const part = idxObj?.parts?.find((p) => p.id === pid);
        if (part && slot) {
          const cont = getContinueTarget();
          const activeChId = cont.isCourse ? null : (cont.bookId === state.activeBookId ? cont.chId : null);
          const matched = getMatchedChaptersForPart(part, q, filter);
          slot.innerHTML = buildPartStageHtml(part, matched, activeChId);
          bindOpenChapterClicks(slot);
        }
      }
    };
  });
  container.querySelectorAll("[data-clear-rm-filter]").forEach((btn) => {
    btn.onclick = () => {
      state.searchQuery = "";
      state.roadmapFilter = "all";
      hooks.render(false, false);
    };
  });
  bindOpenChapterClicks(container);
}

export function bindRoadmapEvents() {
  const btnHub = document.getElementById("btnGoHub");
  if (btnHub) btnHub.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  ["btnBackPractice", "btnBackPracticeTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "practice"; hooks.render(true, true); };
  });
  const search = document.getElementById("searchInput");
  if (search) {
    search.oninput = () => {
      state.searchQuery = search.value;
      search.closest(".search-expand-wrap")?.classList.toggle("has-value", Boolean(search.value.trim()));
      const container = document.getElementById("roadmapPartsContainer");
      if (container) {
        container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state"><div>فصلی پیدا نشد.</div><div class="empty-cta-wrap"><button type="button" class="btn btn-sm" data-clear-rm-filter>نمایش همه فصل‌ها</button></div></div>`;
        bindRoadmapPartsListeners();
      }
    };
  }
  document.querySelectorAll("[data-rm-filter]").forEach((pill) => {
    pill.onclick = () => {
      state.roadmapFilter = pill.dataset.rmFilter;
      document.querySelectorAll("[data-rm-filter]").forEach((p) => p.classList.toggle("active", p === pill));
      const container = document.getElementById("roadmapPartsContainer");
      if (container) {
        container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state"><div>فصلی پیدا نشد.</div><div class="empty-cta-wrap"><button type="button" class="btn btn-sm" data-clear-rm-filter>نمایش همه فصل‌ها</button></div></div>`;
        bindRoadmapPartsListeners();
      }
    };
  });
  bindRoadmapPartsListeners();
}
