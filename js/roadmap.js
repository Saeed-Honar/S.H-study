/* McGee Roadmap: accordion parts (all closed by default), winding path SVG & chapter nodes */
import { PART_WEB_ICONS, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import { getContinueTarget, openChapter } from "./loader.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

function buildWindingPathSvg(chapters, offsets, accentColor) {
  if (chapters.length < 2) return "";
  const rowHeight = 104;
  const gap = 28;
  const centerX = 350;
  const totalH = chapters.length * rowHeight + (chapters.length - 1) * gap + 36;
  const segs = [];
  for (let i = 0; i < chapters.length - 1; i++) {
    const x1 = centerX + offsets[i];
    const y1 = 18 + i * (rowHeight + gap) + rowHeight / 2;
    const x2 = centerX + offsets[i + 1];
    const y2 = 18 + (i + 1) * (rowHeight + gap) + rowHeight / 2;
    const midY = (y1 + y2) / 2;
    const chCurr = chapters[i];
    const chDone = chCurr.micro_titles.filter((m) => state.profile.completed?.[m.id]).length === chCurr.micro_count;
    const chStarted = chCurr.micro_titles.some((m) => state.profile.completed?.[m.id]);
    const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
    segs.push(`<path d="${d}" fill="none" stroke="var(--border)" stroke-width="6" stroke-linecap="round" />`);
    const innerColor = chDone ? "var(--ok)" : (chStarted ? accentColor : "var(--border-strong)");
    const dash = chDone ? "" : (chStarted ? 'stroke-dasharray="9 6"' : 'stroke-dasharray="3 8"');
    segs.push(`<path d="${d}" fill="none" stroke="${innerColor}" stroke-width="${chDone ? 2.6 : 1.9}" stroke-linecap="round" ${dash} opacity="${chDone ? 0.9 : 0.72}" />`);
  }
  return `<svg class="winding-svg" viewBox="0 0 700 ${totalH}" preserveAspectRatio="xMidYMin meet">${segs.join("")}</svg>`;
}

function buildPartStageHtml(part, matched, activeChId, partAccent) {
  const isNarrow = window.innerWidth <= 580;
  const sinPattern = isNarrow ? [0, 12, 18, 12, 0, -12, -18, -12] : [0, 56, 82, 56, 0, -56, -82, -56];
  const offsets = matched.map((_, i) => sinPattern[i % sinPattern.length]);

  return `
    <div class="winding-stage">
      ${buildWindingPathSvg(matched, offsets, partAccent)}
      <div class="winding-nodes">
        ${matched.map((ch, idx) => {
          const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
          const fullDone = doneCnt === ch.micro_count;
          const isCurr = ch.id === activeChId && !fullDone;
          const ox = offsets[idx];
          const labelSide = ox >= 0 ? "on-left" : "on-right";
          const nodeState = fullDone ? "done" : (isCurr ? "current" : (doneCnt > 0 ? "started" : "untouched"));
          const chTitleText = cleanTitle(ch.title_fa || ch.title);
          const imgSrc = PART_WEB_ICONS[part.id] || "icons/systems/intro.webp";

          const amoSvg = window.SH_ICONS
            ? window.SH_ICONS.buildAmorphousNodeHtml(ch.number + idx, imgSrc, partAccent, nodeState, ch.id)
            : "";
          const cylSvg = window.SH_ICONS
            ? window.SH_ICONS.buildWaterCylinderHtml(ch.micro_count, doneCnt, isCurr, fullDone, partAccent, ch.id)
            : "";

          return `
            <div class="path-node-row">
              <div class="node-anchor" style="--offset-x:${ox}px;">
                <button type="button" class="amorphous-station" data-open-ch="${ch.id}" aria-label="فصل ${ch.number}: ${escapeHtml(chTitleText)}">
                  <span class="amorphous-wrap">
                    ${amoSvg}
                    ${isCurr ? `<span class="active-beacon-tag">ادامه</span>` : ""}
                  </span>
                  ${cylSvg}
                </button>
                <button type="button" class="node-label ${labelSide}" data-open-ch="${ch.id}">
                  <div class="node-ch-kicker">فصل ${ch.number}</div>
                  <div class="node-ch-title">${escapeHtml(chTitleText)}</div>
                  <div class="node-ch-meta"><bdi dir="ltr">${ch.micro_count}</bdi> مبحث</div>
                </button>
              </div>
            </div>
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
  const cont = getContinueTarget();
  const activeChId = cont.isCourse ? null : cont.chId;
  const filter = state.roadmapFilter;

  return state.index.parts.map((part) => {
    const partDisplayTitle = cleanTitle(part.title_fa || part.title);
    const partAccent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "var(--accent)";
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
          ${isOpen ? buildPartStageHtml(part, matched, activeChId, partAccent) : ""}
        </div>
      </section>
    `;
  }).join("");
}

export function renderRoadmap() {
  const q = state.searchQuery.trim().toLowerCase();
  const partsHtml = renderRoadmapPartsHtml(q);

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackPractice">فراتر از پزشکی</button>
      <span>/</span>
      <span class="crumb-current" dir="ltr">McGee</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnBackPracticeTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <span class="header-mini-art"><img src="${SECTION_ART.mcgee}" alt="" width="38" height="38" /></span>
        <h1 class="view-title" dir="ltr">McGee</h1>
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
    el.onclick = () => openChapter(el.dataset.openCh, 0, 0, true);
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
        const part = state.index.parts.find((p) => p.id === pid);
        if (part && slot) {
          const cont = getContinueTarget();
          const activeChId = cont.isCourse ? null : cont.chId;
          const partAccent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "var(--accent)";
          const matched = getMatchedChaptersForPart(part, q, filter);
          slot.innerHTML = buildPartStageHtml(part, matched, activeChId, partAccent);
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
