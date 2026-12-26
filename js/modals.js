/* Modals & Global Controls: rail/mobile nav, theme toggle, note, refs, search, lightbox & keyboard */
import { ACTIVE_USER_KEY, THEME_KEY } from "./constants.js";
import { hooks, state, syncMeta, ui } from "./state.js";
import { toggleTimer } from "./chrome.js";
import { saveAndSync } from "./storage.js";
import { cancelAutoRetry } from "./sync.js";
import { ensureAllCourseIndexes } from "./loader.js";
import { getLoadedChunk, loadChunk } from "./chunks.js";
import { openModalFrom, playLampTap, setButtonMorph, transitionThemeCircular } from "./motion.js";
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
  hooks.render(true, true);
}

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
}

export function openSettingsModal() {
  state.view = "settings";
  hooks.render(true, true);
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
      if (state.view === "settings" || state.view === "profile") hooks.render(false, false);
      requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching")));
    };
    if (originEl) transitionThemeCircular(originEl, run);
    else run();
  };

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
        state.quizLessonId = null;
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

  const railLogoBtn = document.getElementById("railLogoBtn");
  if (railLogoBtn) railLogoBtn.onclick = () => { if (state.isAuthenticated) { state.view = "hub"; hooks.render(true, true); } };
  const mobileLogoBtn = document.getElementById("mobileLogoBtn");
  if (mobileLogoBtn) mobileLogoBtn.onclick = () => { if (state.isAuthenticated) { state.view = "hub"; hooks.render(true, true); } };
  const btnTimer = document.getElementById("btnTimer");
  if (btnTimer) btnTimer.onclick = toggleTimer;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
    hooks.updateChrome();
    if (state.view === "settings") hooks.render(false, false);
  });
  const railInstallBtn = document.getElementById("railInstallBtn");
  if (railInstallBtn) railInstallBtn.onclick = triggerInstallPrompt;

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
    setButtonMorph(btnSaveNote, "done", "ذخیره شد");
    setTimeout(() => {
      noteModal.classList.remove("open");
      hooks.render(false, false);
    }, 360);
  };

  const refsModal = document.getElementById("refsModal");
  document.getElementById("btnCloseRefsModal").onclick = () => refsModal.classList.remove("open");
  refsModal.onclick = (e) => { if (e.target === refsModal) refsModal.classList.remove("open"); };

  const searchModal = document.getElementById("searchModal");
  const gSearchInput = document.getElementById("globalSearchInput");
  const gSearchBox = document.getElementById("globalSearchResults");
  const gClearTextBtn = document.getElementById("btnGlobalSearchClearText");
  let gSearchFilter = "";
  let gSearchTimer = null;
  let gSearchSeq = 0;

  const paintGlobalSearch = () => {
    if (!gSearchInput || !gSearchBox) return;
    const val = gSearchInput.value;
    if (gClearTextBtn) gClearTextBtn.hidden = !val.length;
    if (!val.trim()) {
      gSearchSeq += 1;
      gSearchBox.innerHTML = "";
      return;
    }
    const seq = ++gSearchSeq;
    const runPaint = (mod) => {
      if (seq !== gSearchSeq || !gSearchInput.value.trim()) return;
      mod.renderSearchInto(gSearchBox, gSearchInput.value, gSearchFilter, {
        onNavigate: () => searchModal.classList.remove("open"),
        onSuggestion: (term) => {
          gSearchInput.value = term;
          gSearchFilter = "";
          paintGlobalSearch();
        },
        onFilter: (nextFilter) => {
          gSearchFilter = nextFilter;
          paintGlobalSearch();
        }
      });
    };
    const ready = getLoadedChunk("search");
    if (ready) runPaint(ready);
    else {
      gSearchBox.innerHTML = `<div class="srch-loading-bar"></div>`;
      loadChunk("search").then(runPaint).catch(() => {
        if (seq === gSearchSeq) {
          gSearchBox.innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--text-muted);text-align:center;">خطا در بارگذاری جستجو</div>`;
        }
      });
    }
  };

  const openSearchModal = async (originEl = null) => {
    if (!state.isAuthenticated) return;
    openModalFrom(searchModal, originEl);
    loadChunk("search").then((mod) => mod.ensureSearchMeta()).catch(() => {});
    paintGlobalSearch();
    gSearchInput.focus();
  };
  document.getElementById("railSearchBtn").onclick = (e) => openSearchModal(e.currentTarget);
  document.getElementById("btnCloseSearchModal").onclick = () => searchModal.classList.remove("open");
  searchModal.onclick = (e) => { if (e.target === searchModal) searchModal.classList.remove("open"); };
  if (gClearTextBtn) {
    gClearTextBtn.onclick = () => {
      if (gSearchTimer) clearTimeout(gSearchTimer);
      gSearchInput.value = "";
      gSearchFilter = "";
      gClearTextBtn.hidden = true;
      gSearchBox.innerHTML = "";
      gSearchInput.focus();
    };
  }
  gSearchInput.oninput = () => {
    if (gSearchTimer) clearTimeout(gSearchTimer);
    if (gClearTextBtn) gClearTextBtn.hidden = !gSearchInput.value.length;
    if (!gSearchInput.value.trim()) {
      gSearchFilter = "";
      gSearchBox.innerHTML = "";
      return;
    }
    gSearchTimer = setTimeout(() => paintGlobalSearch(true), 75);
  };
  gSearchInput.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (gSearchTimer) clearTimeout(gSearchTimer);
      paintGlobalSearch(true);
    }
  };

  document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");
  // Global click-to-zoom delegation so images inside Reader, Quiz, Vault, and Refs all open the lightbox cleanly
  document.addEventListener("click", (e) => {
    const img = e.target && e.target.closest ? e.target.closest("img[data-zoom]") : null;
    if (!img) return;
    const modal = document.getElementById("imgModal");
    const target = document.getElementById("imgModalTarget");
    if (!modal || !target) return;
    e.preventDefault();
    e.stopPropagation();
    target.src = img.dataset.zoom;
    target.alt = img.alt || "";
    modal.classList.add("open");
  });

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
