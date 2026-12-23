/* Modals & Global Controls: theme, font size, rail nav, settings, backup, note, refs, search & keyboard */
import { ACTIVE_USER_KEY, AVAILABLE_COURSES, BOOK_SIZE_KEY, PART_WEB_ICONS, SECTION_ART, THEME_KEY } from "./constants.js";
import { hooks, state, syncMeta, ui } from "./state.js";
import { toggleTimer } from "./chrome.js";
import { normalizeProfile, saveAndSync } from "./storage.js";
import { cancelAutoRetry, getSyncStatusSummary, pullAndMerge, pushProfileNow } from "./sync.js";
import { ensureAllCourseIndexes, fetchCourseChapter, openChapter, openCourseLessonById, openMicroById, setActiveMicro } from "./loader.js";
import { cleanTitle, escapeHtml, getTodayMinutes, getTodayScore, showToast, todayKey } from "./utils.js";
import { attachHoldConfirm, openModalFrom, playLampTap, setButtonMorph, transitionThemeCircular } from "./motion.js";
import { checkForAppUpdate } from "./updater.js";
import { bindOfflineControls, refreshOfflinePackUI } from "./offline.js";
import { setNextTabSlideDir } from "./swipe.js";

const RAIL_EXPANDED_KEY = "elitemd_rail_expanded";

export function performLogout() {
  localStorage.removeItem(ACTIVE_USER_KEY);
  cancelAutoRetry();
  syncMeta.lastKnownRemoteUpdatedAt = "";
  state.isAuthenticated = false;
  state.authError = "";
  state.authMode = "login";
  state.openPartsInitialized = false;
  state.openParts.clear();
  state.expandedUnitId = null;
  state.activeChapter = null;
  state.timerSecondsBuf = 0;
  state.view = "login";
  const settingsModal = document.getElementById("settingsModal");
  if (settingsModal) settingsModal.classList.remove("open");
  hooks.render(true, true);
}

/* Settings, Search, Modals & Boot */
export async function triggerInstallPrompt() {
  if (!ui.deferredInstallPrompt) return;
  ui.deferredInstallPrompt.prompt();
  const { outcome } = await ui.deferredInstallPrompt.userChoice;
  if (outcome === "accepted") { ui.deferredInstallPrompt = null; hooks.updateChrome(); }
}

export function syncSettingsUI() {
  const isDark = document.body.classList.contains("theme-dark");
  const dBtn = document.getElementById("setThemeDark");
  const lBtn = document.getElementById("setThemeLight");
  if (dBtn) dBtn.classList.toggle("active", isDark);
  if (lBtn) lBtn.classList.toggle("active", !isDark);
  document.querySelectorAll("#settingsModal [data-font-size]").forEach((b) => {
    b.classList.toggle("active", b.dataset.fontSize === state.bookSize);
  });
}

export function openSettingsModal(originEl = null) {
  const modal = document.getElementById("settingsModal");
  document.getElementById("modalActiveCode").textContent = state.profile.code;
  document.getElementById("modalPuzzles").textContent = `${getTodayScore(state.profile)} (کل: ${state.profile.puzzles || 0})`;
  document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed || {}).length;
  const savedTotal = Object.keys(state.profile.savedChunks || {}).length + Object.keys(state.profile.savedQuestions || {}).length;
  document.getElementById("modalSavedChunks").textContent = savedTotal;
  document.getElementById("modalMinutes").textContent = `${getTodayMinutes(state.profile)}min (کل: ${state.profile.totalMinutes || 0}min)`;
  document.getElementById("modalSyncStatus").textContent = getSyncStatusSummary();
  syncSettingsUI();
  refreshOfflinePackUI();
  openModalFrom(modal, originEl);
}

export function closeAllModals() {
  document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
}


export function bindGlobalControls() {
  const applyTheme = (mode, originEl = null) => {
    const run = () => {
      const isDark = mode === "dark";
      document.documentElement.classList.add("theme-switching");
      document.body.classList.toggle("theme-dark", isDark);
      document.documentElement.classList.toggle("theme-dark-boot", isDark);
      localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", isDark ? "#151514" : "#f6f4ef");
      const metaIosBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
      if (metaIosBar) metaIosBar.setAttribute("content", isDark ? "black" : "default");
      syncSettingsUI();
      hooks.updateChrome();
      if (state.view === "profile") hooks.render(false, false);
      requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching")));
    };
    if (originEl) transitionThemeCircular(originEl, run);
    else run();
  };
  document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
    btn.onclick = () => applyTheme(btn.dataset.themeChoice, btn);
  });
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  if (btnThemeToggle) {
    btnThemeToggle.onclick = () => {
      playLampTap(btnThemeToggle);
      applyTheme(document.body.classList.contains("theme-dark") ? "light" : "dark", btnThemeToggle);
    };
  }

  // Expandable Glassmorphic Side Rail toggle (desktop/tablet)
  const sideRail = document.getElementById("sideRail");
  const railExpandBtn = document.getElementById("railExpandBtn");
  if (sideRail && railExpandBtn) {
    const applyRail = (expanded) => {
      sideRail.classList.toggle("is-expanded", expanded);
      railExpandBtn.setAttribute("aria-expanded", String(expanded));
    };
    applyRail(localStorage.getItem(RAIL_EXPANDED_KEY) === "1");
    railExpandBtn.onclick = () => {
      const next = !sideRail.classList.contains("is-expanded");
      localStorage.setItem(RAIL_EXPANDED_KEY, next ? "1" : "0");
      applyRail(next);
    };
  }

  // Apply font size to CSS root token, live preview, and re-split active Reader slides immediately
  document.querySelectorAll("#settingsModal [data-font-size]").forEach((btn) => {
    btn.onclick = () => {
      const sz = btn.dataset.fontSize;
      state.bookSize = sz;
      localStorage.setItem(BOOK_SIZE_KEY, sz);
      document.documentElement.style.setProperty("--book-size", sz);
      syncSettingsUI();
      if (state.view === "reader" && state.activeChapter) {
        setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
        hooks.render(false, false);
      } else if (state.view === "quiz") {
        hooks.render(false, false);
      }
    };
  });

  document.querySelectorAll("[data-rail-go]").forEach((btn) => {
    btn.onclick = async () => {
      if (!state.isAuthenticated) return;
      const dest = btn.dataset.railGo;
      if (dest === "quiz") {
        await ensureAllCourseIndexes();
        state.selectedQuizCourseId = null;
        state.quizMode = null;
        state.quizExamGroup = null;
        state.quizChapterId = null;
        state.quizPaletteOpen = false;
        state.quizShowMeta = false;
      } else if (dest === "comprehensive" || dest === "micro" || dest === "learning") {
        state.expandedUnitId = null;
      } else if (dest === "roadmap") {
        state.openParts.clear();
      }
      setNextTabSlideDir(state.view, dest);
      state.view = dest;
      hooks.render(true, true);
    };
  });
  document.getElementById("railLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; hooks.render(true, true); } };
  document.getElementById("mobileLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; hooks.render(true, true); } };
  document.getElementById("btnTimer").onclick = toggleTimer;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
    hooks.updateChrome();
  });
  document.getElementById("railInstallBtn").onclick = triggerInstallPrompt;
  document.getElementById("btnInstallFromModal").onclick = triggerInstallPrompt;
  const btnCheckUpdate = document.getElementById("btnCheckUpdate");
  if (btnCheckUpdate) {
    btnCheckUpdate.onclick = async () => {
      btnCheckUpdate.disabled = true;
      try {
        await checkForAppUpdate(true);
      } finally {
        btnCheckUpdate.disabled = false;
      }
    };
  }
  bindOfflineControls();

  const railSettingsBtn = document.getElementById("railSettingsBtn");
  if (railSettingsBtn) railSettingsBtn.onclick = () => openSettingsModal(railSettingsBtn);
  const mobileSettingsBtn = document.getElementById("mobileSettingsBtn");
  if (mobileSettingsBtn) mobileSettingsBtn.onclick = () => openSettingsModal(mobileSettingsBtn);
  const settingsModal = document.getElementById("settingsModal");
  document.getElementById("btnCloseSettingsModal").onclick = () => settingsModal.classList.remove("open");
  settingsModal.onclick = (e) => { if (e.target === settingsModal) settingsModal.classList.remove("open"); };

  const btnSyncNow = document.getElementById("btnSyncNow");
  btnSyncNow.onclick = async () => {
    setButtonMorph(btnSyncNow, "loading", "در حال همگام‌سازی...");
    if (syncMeta.pushDirty) await pushProfileNow(false);
    await pullAndMerge(true, false);
    setButtonMorph(btnSyncNow, "done", "همگام شد ✓");
    openSettingsModal();
  };

  attachHoldConfirm(document.getElementById("btnLogout"), performLogout, 800, "برای خروج دکمه را نگه دارید");

  document.getElementById("btnExportBackup").onclick = () => {
    const blob = new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `elitemd_${state.profile.code}_${todayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  document.getElementById("inputImportBackup").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const targetCode = parsed.code || state.userCode;
      state.userCode = targetCode;
      state.isAuthenticated = true;
      localStorage.setItem(ACTIVE_USER_KEY, targetCode);
      state.profile = normalizeProfile(parsed, targetCode);
      await saveAndSync(state.profile, true);
      settingsModal.classList.remove("open");
      showToast("بکاپ بازیابی شد");
      hooks.render(true, true);
    } catch (_) {
      showToast("فایل بکاپ نامعتبر است");
    }
  };

  const noteModal = document.getElementById("noteModal");
  document.getElementById("btnCloseNoteModal").onclick = () => noteModal.classList.remove("open");
  noteModal.onclick = (e) => { if (e.target === noteModal) noteModal.classList.remove("open"); };
  const btnSaveNote = document.getElementById("btnSaveNoteModal");
  btnSaveNote.onclick = async () => {
    setButtonMorph(btnSaveNote, "loading", "در حال ذخیره...");
    if (state.activeChapter) {
      const micro = state.activeChapter.micro_lessons[state.activeMicroIndex];
      state.profile.notes[micro.id] = document.getElementById("modalNoteInput").value;
      await saveAndSync(state.profile);
    }
    setButtonMorph(btnSaveNote, "done", "ذخیره شد ✓");
    setTimeout(() => {
      noteModal.classList.remove("open");
      hooks.render(false, false);
    }, 360);
  };

  const refsModal = document.getElementById("refsModal");
  document.getElementById("btnCloseRefsModal").onclick = () => refsModal.classList.remove("open");
  refsModal.onclick = (e) => { if (e.target === refsModal) refsModal.classList.remove("open"); };

  const searchModal = document.getElementById("searchModal");
  const openSearchModal = async (originEl = null) => {
    if (!state.isAuthenticated) return;
    await fetchCourseChapter("psychiatry", "ch_001").catch(() => {});
    openModalFrom(searchModal, originEl);
    document.getElementById("globalSearchInput").focus();
  };
  document.getElementById("railSearchBtn").onclick = (e) => openSearchModal(e.currentTarget);
  document.getElementById("btnCloseSearchModal").onclick = () => searchModal.classList.remove("open");
  searchModal.onclick = (e) => { if (e.target === searchModal) searchModal.classList.remove("open"); };
  document.getElementById("globalSearchInput").oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    const box = document.getElementById("globalSearchResults");
    if (!q || !state.index) { box.innerHTML = ""; return; }
    const hits = [];
    for (const c of AVAILABLE_COURSES) {
      const unitData = state.courseChapterCache.get(`${c.id}:ch_001`);
      if (unitData) {
        for (const l of (unitData.comprehensive_lessons || [])) {
          if (`${l.title} ${unitData.title_fa} ${c.titleFa}`.toLowerCase().includes(q)) {
            hits.push({ type: "course", courseId: c.id, unitId: unitData.unit_id, lessonId: l.lesson_id, label: l.title, sub: `${c.titleFa} · فصل ${unitData.number}` });
          }
        }
      }
    }
    for (const part of state.index.parts) {
      const partName = part.title_fa || part.title;
      for (const ch of part.chapters) {
        const chName = ch.title_fa || ch.title;
        if (`${ch.title} ${ch.title_fa || ""}`.toLowerCase().includes(q)) {
          hits.push({ type: "mcgee", partId: part.id, chId: ch.id, label: `فصل ${ch.number}: ${chName}`, sub: `McGee · ${partName}` });
        }
        for (const m of ch.micro_titles) {
          if (m.title.toLowerCase().includes(q)) {
            hits.push({ type: "mcgee", partId: part.id, mid: m.id, label: m.title, sub: `فصل ${ch.number}: ${chName}` });
          }
        }
      }
    }
    box.innerHTML = hits.slice(0, 20).map((h) => `
      <button type="button" class="step-item rtl-step" data-gs-type="${h.type}" data-gs-chid="${h.chId || ""}" data-gs-mid="${h.mid || ""}" data-gs-course="${h.courseId || ""}|${h.unitId || ""}|${h.lessonId || ""}">
        <img class="inline-sys-ico" src="${h.type === "course" ? SECTION_ART.psychiatry : (PART_WEB_ICONS[h.partId] || "icons/systems/intro.webp")}" alt="" width="22" height="22" />
        <span class="step-title"><strong>${escapeHtml(cleanTitle(h.label))}</strong><br><small style="color:var(--text-muted);">${escapeHtml(cleanTitle(h.sub))}</small></span>
      </button>
    `).join("") || `<div class="empty-state" style="padding:14px;">موردی پیدا نشد.</div>`;

    box.querySelectorAll("[data-gs-type]").forEach((btn) => {
      btn.onclick = () => {
        searchModal.classList.remove("open");
        if (btn.dataset.gsType === "course") {
          const [cId, uId, lId] = btn.dataset.gsCourse.split("|");
          openCourseLessonById(cId, uId, lId, "comprehensive", 0);
        } else if (btn.dataset.gsMid) openMicroById(btn.dataset.gsMid, 0);
        else openChapter(btn.dataset.gsChid, 0, 0, true);
      };
    });
  };

  document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeAllModals(); return; }
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if ((e.ctrlKey && e.key.toLowerCase() === "k") || e.key === "/") { e.preventDefault(); openSearchModal(); return; }
    if (state.view === "reader" && !document.querySelector(".modal-backdrop.open")) {
      if (e.key === "ArrowLeft") (document.getElementById("btnSlideNext") || document.getElementById("btnCompleteMicro") || document.getElementById("btnNextLesson"))?.click();
      else if (e.key === "ArrowRight") { const prv = document.getElementById("btnSlidePrev"); if (prv && !prv.disabled) prv.click(); }
    } else if (state.view === "quiz" && !document.querySelector(".modal-backdrop.open")) {
      if (e.key === "ArrowLeft") { const nxt = document.getElementById("btnQuizNext"); if (nxt && !nxt.disabled) nxt.click(); }
      else if (e.key === "ArrowRight") { const prv = document.getElementById("btnQuizPrev"); if (prv && !prv.disabled) prv.click(); }
    }
  });

}
