/* Highlights Vault: 3-category highlights & saved questions */
import { AVAILABLE_COURSES, OPT_KEYS_FA, PART_WEB_ICONS, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import { saveAndSync } from "./storage.js";
import { formatInline } from "./markdown.js";
import { fetchCourseQuestions, openBookMicroById, openCourseLessonById } from "./loader.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";
import { showUndoToast } from "./motion.js";

/* 8. Unified 3-Category Bank Vault (Deep / Flash | Quiz | M.D) — grouped by Subject & Chapter ONLY */
function renderSavedTreeInner(q, category = "lessons") {
  const isPracticeCat = category === "practice";
  const allChunks = Object.values(state.profile.savedChunks || {}).filter((c) =>
    isPracticeCat ? c.sourceType !== "course" : c.sourceType === "course"
  );
  const filtered = allChunks.filter((c) => {
    if (!q) return true;
    return `${c.text || ""} ${c.chapterTitle || ""} ${c.partTitle || ""}`.toLowerCase().includes(q);
  });

  const tree = new Map();
  for (const item of filtered) {
    const pKey = item.partId || (item.sourceType === "course" ? item.courseId || "psychiatry" : "part_00");
    if (!tree.has(pKey)) tree.set(pKey, { bookId: item.bookId || "mcgee", partTitle: item.partTitle || (item.sourceType === "course" ? "روانپزشکی" : (item.bookId === "bates" ? "Bates" : "McGee")), isCourse: item.sourceType === "course", chapters: new Map() });
    const pNode = tree.get(pKey);
    const cKey = item.chapterId || item.unitId || "ch_000";
    if (!pNode.chapters.has(cKey)) pNode.chapters.set(cKey, { chapterNum: item.chapterNum || 0, chapterTitle: item.chapterTitle || "فصل", items: [] });
    pNode.chapters.get(cKey).items.push(item);
  }

  const sortedParts = [...tree.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!sortedParts.length) {
    const ctaHtml = allChunks.length
      ? `<button type="button" class="btn btn-sm empty-cta-btn" data-clear-vault-search>پاک کردن جستجو</button>`
      : `<button type="button" class="btn btn-primary btn-sm empty-cta-btn" data-empty-go="${isPracticeCat ? "roadmap" : "comprehensive"}">${isPracticeCat ? "رفتن به McGee" : "رفتن به Deep"}</button>`;
    return `
      <div class="card empty-state">
        <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
        <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
          ${allChunks.length ? "موردی پیدا نشد" : "هنوز نکته‌ای اینجا ذخیره نشده است"}
        </div>
        <small>${isPracticeCat ? "در بخش M.D روی هر جمله مهم دو بار کلیک یا لمس کنید." : "در Deep، Flash یا پاسخنامه Quiz روی هر جمله دو بار کلیک یا لمس کنید."}</small>
        <div class="empty-cta-wrap">${ctaHtml}</div>
      </div>
    `;
  }

  return sortedParts.map(([pId, pNode]) => {
    const sortedChs = [...pNode.chapters.entries()].sort((a, b) => a[1].chapterNum - b[1].chapterNum);
    return `
      <section class="saved-tree-part">
        <div class="saved-part-head">
          <img class="inline-sys-ico" src="${pNode.isCourse ? (AVAILABLE_COURSES.find((c) => c.id === pId)?.art || SECTION_ART.psychiatry) : (pNode.bookId === "bates" ? SECTION_ART.bates : (PART_WEB_ICONS[pId] || "icons/systems/intro.webp"))}" alt="" width="22" height="22" />
          <span>${escapeHtml(cleanTitle(pNode.partTitle))}</span>
        </div>
        ${sortedChs.map(([, cNode]) => `
          <div class="saved-tree-ch">
            <div class="saved-ch-head">فصل ${cNode.chapterNum}${cNode.chapterTitle ? `: ${escapeHtml(cleanTitle(cNode.chapterTitle))}` : ""}</div>
            ${cNode.items.map((it) => {
              const jumpAttrs = it.sourceType === "course"
                ? (it.rawLessonId
                  ? `data-jump-course="${escapeHtml(it.courseId || "")}|${escapeHtml(it.unitId || "")}|${escapeHtml(it.rawLessonId || "")}|${escapeHtml(it.lessonMode || "comprehensive")}|${it.slideIdx || 0}"`
                  : "")
                : `data-jump-chunk-book="${escapeHtml(it.bookId || "mcgee")}" data-jump-chunk-mid="${escapeHtml(it.microId || "")}" data-jump-chunk-sidx="${it.slideIdx || 0}"`;
              return `
                <div class="saved-quote-card">
                  <div>${escapeHtml(it.text)}</div>
                  <div class="saved-quote-actions">
                    ${jumpAttrs ? `<button type="button" class="pill-sm" ${jumpAttrs} style="color:var(--accent-text);">رفتن به صفحه</button>` : ""}
                    <button type="button" class="pill-sm" data-del-chunk="${escapeHtml(it.id)}" style="color:var(--err-text);">
                      <span class="ico-slot-xs" aria-hidden="true">${Ico("trash")}</span>
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `).join("")}
      </section>
    `;
  }).join("");
}

function renderSavedQuestionsInner(q) {
  const items = Object.values(state.profile.savedQuestions || {})
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
    .filter((it) => !q || `${it.stem || ""} ${it.exam_label || ""} ${(it.topic_tags || []).join(" ")}`.toLowerCase().includes(q));

  if (!items.length) {
    const hasAnyQ = Object.keys(state.profile.savedQuestions || {}).length > 0;
    const ctaHtml = hasAnyQ
      ? `<button type="button" class="btn btn-sm empty-cta-btn" data-clear-vault-search>پاک کردن جستجو</button>`
      : `<button type="button" class="btn btn-primary btn-sm empty-cta-btn" data-empty-go="quiz">رفتن به Quiz</button>`;
    return `
      <div class="card empty-state">
        <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
        <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
          ${hasAnyQ ? "موردی پیدا نشد" : "هنوز سؤالی نشان‌دار نشده است"}
        </div>
        <small>در بخش Quiz روی آیکون نشانک بزنید تا در Bank ذخیره شود.</small>
        <div class="empty-cta-wrap">${ctaHtml}</div>
      </div>
    `;
  }

  return items.map((it) => {
    const revealed = state.revealedSavedQs.has(it.q_id);
    const ansText = Array.isArray(it.options) && typeof it.correct_index === "number"
      ? `${OPT_KEYS_FA[it.correct_index]}: ${it.options[it.correct_index]}`
      : "";
    return `
      <div class="saved-q-card">
        <div class="quiz-badges">
          <span class="exam-badge">${escapeHtml(it.exam_label || "آزمون")}</span>
          ${(it.topic_tags || []).slice(0, 3).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join("")}
        </div>
        <div class="saved-q-stem">${formatInline(it.stem || "")}</div>
        ${revealed && ansText ? `<div class="saved-q-ans">پاسخ صحیح: ${formatInline(ansText)}</div>` : ""}
        <div class="saved-quote-actions">
          <button type="button" class="pill-sm" data-toggle-saved-q="${escapeHtml(it.q_id)}">${revealed ? "پنهان کردن پاسخ" : "نمایش پاسخ"}</button>
          <button type="button" class="pill-sm" data-open-saved-q="${escapeHtml(it.course_id || "psychiatry")}|${escapeHtml(it.q_id)}" style="color:var(--accent-text);">حل در Quiz</button>
          <button type="button" class="pill-sm" data-del-saved-q="${escapeHtml(it.q_id)}" style="color:var(--err-text);">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("trash")}</span>
            <span>حذف</span>
          </button>
        </div>
      </div>
    `;
  }).join("");
}

export function renderSavedVault() {
  const q = state.savedSearch.trim().toLowerCase();

  if (!state.savedCategory) {
    const catTiles = [
      { key: "lessons", title: "Deep / Flash", art: SECTION_ART.comprehensive },
      { key: "tests", title: "Quiz", art: SECTION_ART.quiz },
      { key: "practice", title: "M.D", art: SECTION_ART.practice }
    ];
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current" dir="ltr">Bank</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title" dir="ltr">Bank</h1>
        </div>
      </div>

      <section class="vault-cat-grid" aria-label="دسته‌های Bank">
        ${catTiles.map((t) => `
          <button type="button" class="hub-sq-tile" data-vault-cat="${t.key}">
            <span class="hub-sq-art">
              <img src="${t.art}" alt="" width="112" height="112" />
            </span>
            <span class="hub-sq-title" dir="ltr">${t.title}</span>
          </button>
        `).join("")}
      </section>
    `;
  }

  const catTitle = state.savedCategory === "tests" ? "Quiz" : (state.savedCategory === "practice" ? "M.D" : "Deep / Flash");
  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <button type="button" class="crumb-btn" id="btnBackVaultCats" dir="ltr">Bank</button>
      <span>/</span>
      <span class="crumb-current" dir="ltr">${catTitle}</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnBackVaultCatsTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title" dir="ltr">Bank · ${catTitle}</h1>
      </div>
      <div class="search-expand-wrap ${state.savedSearch ? "has-value" : ""}">
        <span class="search-expand-ico" aria-hidden="true">${Ico("search")}</span>
        <label class="sr-only" for="savedSearchInput">جستجو در Bank</label>
        <input class="search-input" id="savedSearchInput" placeholder="جستجو در ذخیره‌ها" value="${escapeHtml(state.savedSearch)}" />
      </div>
    </div>

    <div id="savedVaultContainer">
      ${state.savedCategory === "tests" ? renderSavedQuestionsInner(q) : renderSavedTreeInner(q, state.savedCategory)}
    </div>
  `;
}


function bindSavedVaultListeners() {
  const container = document.getElementById("savedVaultContainer");
  if (!container) return;
  container.querySelectorAll("[data-jump-chunk-mid]").forEach((btn) => {
    btn.onclick = () => openBookMicroById(btn.dataset.jumpChunkBook || "mcgee", btn.dataset.jumpChunkMid, Number(btn.dataset.jumpChunkSidx || 0));
  });
  container.querySelectorAll("[data-jump-course]").forEach((btn) => {
    btn.onclick = () => {
      const [cId, unitId, rawLessonId, mode, sIdx] = btn.dataset.jumpCourse.split("|");
      openCourseLessonById(cId, unitId, rawLessonId, mode || "comprehensive", Number(sIdx || 0));
    };
  });
  container.querySelectorAll("[data-del-chunk]").forEach((btn) => {
    btn.onclick = async () => {
      const cid = btn.dataset.delChunk;
      const backup = state.profile.savedChunks[cid];
      if (!backup) return;
      delete state.profile.savedChunks[cid];
      state.profile.deletedChunks[cid] = Date.now();
      await saveAndSync(state.profile);
      hooks.render(false, false);
      showUndoToast("از Bank حذف شد", async () => {
        delete state.profile.deletedChunks[cid];
        state.profile.savedChunks[cid] = { ...backup, savedAt: Date.now() };
        await saveAndSync(state.profile);
        hooks.render(false, false);
      }, 4500);
    };
  });
  container.querySelectorAll("[data-toggle-saved-q]").forEach((btn) => {
    btn.onclick = () => {
      const qid = btn.dataset.toggleSavedQ;
      if (state.revealedSavedQs.has(qid)) state.revealedSavedQs.delete(qid);
      else state.revealedSavedQs.add(qid);
      container.innerHTML = renderSavedQuestionsInner(state.savedSearch.trim().toLowerCase());
      bindSavedVaultListeners();
    };
  });
  container.querySelectorAll("[data-open-saved-q]").forEach((btn) => {
    btn.onclick = async () => {
      const [cId, qId] = btn.dataset.openSavedQ.split("|");
      const qBundle = await fetchCourseQuestions(cId);
      if (!qBundle) return;
      const ordList = qBundle.orders?.exam_desc || qBundle.questions.map((x) => x.q_id);
      state.selectedQuizCourseId = cId;
      state.quizMode = "exam_desc";
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizCurrentPick = null;
      state.quizIndex = Math.max(0, ordList.indexOf(qId));
      state.view = "quiz";
      hooks.render(true, true);
    };
  });
  container.querySelectorAll("[data-clear-vault-search]").forEach((btn) => {
    btn.onclick = () => {
      state.savedSearch = "";
      const sIn = document.getElementById("savedSearchInput");
      if (sIn) {
        sIn.value = "";
        sIn.closest(".search-expand-wrap")?.classList.remove("has-value");
      }
      container.innerHTML = state.savedCategory === "tests"
        ? renderSavedQuestionsInner("")
        : renderSavedTreeInner("", state.savedCategory || "lessons");
      bindSavedVaultListeners();
    };
  });
  container.querySelectorAll("[data-empty-go]").forEach((btn) => {
    btn.onclick = () => {
      state.view = btn.dataset.emptyGo;
      hooks.render(true, true);
    };
  });
  container.querySelectorAll("[data-del-saved-q]").forEach((btn) => {
    btn.onclick = async () => {
      const qid = btn.dataset.delSavedQ;
      const backup = state.profile.savedQuestions[qid];
      if (!backup) return;
      delete state.profile.savedQuestions[qid];
      state.profile.deletedQuestions[qid] = Date.now();
      await saveAndSync(state.profile);
      hooks.render(false, false);
      showUndoToast("سؤال نشان‌دار از Bank حذف شد", async () => {
        delete state.profile.deletedQuestions[qid];
        state.profile.savedQuestions[qid] = { ...backup, savedAt: Date.now() };
        await saveAndSync(state.profile);
        hooks.render(false, false);
      }, 4500);
    };
  });
}

export function bindSavedEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  ["btnBackVaultCats", "btnBackVaultCatsTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.savedCategory = null; state.savedSearch = ""; hooks.render(true, true); };
  });
  document.querySelectorAll("[data-vault-cat]").forEach((tile) => {
    tile.onclick = () => {
      state.savedCategory = tile.dataset.vaultCat;
      state.savedSearch = "";
      hooks.render(true, true);
    };
  });
  const sIn = document.getElementById("savedSearchInput");
  if (sIn) {
    sIn.oninput = () => {
      state.savedSearch = sIn.value;
      sIn.closest(".search-expand-wrap")?.classList.toggle("has-value", Boolean(sIn.value.trim()));
      const container = document.getElementById("savedVaultContainer");
      if (container) {
        const q = state.savedSearch.trim().toLowerCase();
        container.innerHTML = state.savedCategory === "tests"
          ? renderSavedQuestionsInner(q)
          : renderSavedTreeInner(q, state.savedCategory || "lessons");
        bindSavedVaultListeners();
      }
    };
  }
  bindSavedVaultListeners();
}

