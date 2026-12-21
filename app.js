/* Elite MD: Square Landing Hub, Salted-Hash Auth, Unified Chapter Gauges & 3-Branch Quiz */
(() => {
  "use strict";

  const PUZZLES_COMPLETE = 10;
  const ACTIVE_USER_KEY = "sh_active_user";
  const THEME_KEY = "elitemd_theme_v2";
  const BOOK_SIZE_KEY = "sh_book_size";
  const OPT_KEYS_FA = ["الف", "ب", "ج", "د"];
  let deferredInstallPrompt = null;

  const SECTION_ART = {
    comprehensive: "icons/sections/comprehensive.webp",
    micro: "icons/sections/micro.webp",
    quiz: "icons/sections/quiz.webp",
    practice: "icons/sections/practice.webp",
    highlights: "icons/sections/highlights.webp",
    psychiatry: "icons/sections/psychiatry.webp",
    mcgee: "icons/sections/mcgee.webp"
  };

  const AVAILABLE_COURSES = [
    {
      id: "psychiatry",
      titleFa: "روانپزشکی",
      titleEn: "Psychiatry",
      art: SECTION_ART.psychiatry,
      indexUrl: "data/courses/psychiatry/course_index.json",
      questionsUrl: "data/courses/psychiatry/questions.json",
      chapterUrl: (unitId) => `data/courses/psychiatry/chapters/${unitId}.json`,
      accent: "oklch(0.45 0.080 242)"
    }
  ];

  const PRACTICE_RESOURCES = [
    {
      id: "mcgee",
      titleFa: "McGee",
      titleEn: "Evidence-Based Physical Diagnosis",
      art: SECTION_ART.mcgee,
      accent: "var(--ok)"
    }
  ];

  const PART_WEB_ICONS = {
    part_01: "icons/systems/intro.webp",
    part_02: "icons/systems/evidence.webp",
    part_03: "icons/systems/general.svg",
    part_04: "icons/systems/vital.webp",
    part_05: "icons/systems/head.webp",
    part_06: "icons/systems/lungs.svg",
    part_07: "icons/systems/lungs.svg",
    part_08: "icons/systems/heart.svg",
    part_09: "icons/systems/heart.svg",
    part_10: "icons/systems/abdomen.svg",
    part_11: "icons/systems/extremities.svg",
    part_12: "icons/systems/neuro.svg",
    part_13: "icons/systems/neuro.svg",
    part_14: "icons/systems/icu.svg",
    part_15: "icons/systems/appendix.svg"
  };

  const Ico = (name) => (window.SH_ICONS ? window.SH_ICONS.get(name) : "");

  function hasPersian(str) {
    return /[\u0600-\u06FF]/.test(String(str || ""));
  }

  function cleanTitle(str) {
    return String(str || "")
      .replace(/`/g, "")
      .replace(/أمیکس/g, "اومیکس")
      .replace(/ك/g, "ک")
      .replace(/ي/g, "ی")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function getActiveLogoSrc() {
    return "icons/logo-96.png?v=25";
  }

  function estimateMinutes(wordCount) {
    return Math.max(1, Math.round((Number(wordCount) || 0) / 170));
  }

  function triggerIconSwap(el, newSvg) {
    if (!el) return;
    el.classList.add("swapping");
    setTimeout(() => {
      el.innerHTML = newSvg;
      el.classList.remove("swapping");
    }, 90);
  }

  function hydrateStaticIcons() {
    document.querySelectorAll("[data-ico]").forEach((el) => {
      const svg = Ico(el.dataset.ico);
      if (svg) el.innerHTML = svg;
    });
    const logoSrc = getActiveLogoSrc();
    ["railLogoBtn", "mobileLogoBtn"].forEach((id) => {
      const img = document.querySelector(`#${id} img`);
      if (img) img.src = logoSrc;
    });
  }

  /* Salted SHA-256 helper for cross-device username + password login on Supabase */
  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function randomSaltHex() {
    const arr = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(arr);
    else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return bytesToHex(arr);
  }

  async function hashPassword(password, saltHex) {
    const raw = new TextEncoder().encode(`${saltHex}:${password}`);
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", raw);
      return bytesToHex(new Uint8Array(buf));
    }
    // Fallback for rare non-HTTPS local preview without subtle crypto
    let h = 2166136261;
    for (const b of raw) { h ^= b; h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  /* Supabase REST client with debounced push to avoid aborted overlapping POSTs */
  function getSupabaseConfig() {
    const cleanBase = (u) => (u || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
    const fileCfg = window.SH_SUPABASE_CONFIG || {};
    const url = cleanBase(fileCfg.url);
    const anonKey = (fileCfg.anonKey || "").trim();
    return { url, anonKey, enabled: Boolean(url && anonKey) };
  }

  function supabaseHeaders(anonKey, extra = {}) {
    const h = { apikey: anonKey, ...extra };
    if (!anonKey.startsWith("sb_publishable_")) h.Authorization = `Bearer ${anonKey}`;
    return h;
  }

  let syncState = "local";
  let lastKnownRemoteUpdatedAt = "";
  let syncInFlight = false;
  let pushRunning = false;
  let pushDirty = false;
  let pushDebounceTimer = null;

  async function supabaseFetchProfile(code) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) return null;
    const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=*`;
    const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
    if (!resp.ok) throw new Error(`Supabase GET ${resp.status}`);
    const rows = await resp.json();
    return rows && rows.length ? rows[0] : null;
  }

  async function supabaseFetchUpdatedAt(code) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) return null;
    const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=updated_at`;
    const resp = await fetch(endpoint, { headers: supabaseHeaders(cfg.anonKey), cache: "no-store" });
    if (!resp.ok) return null;
    const rows = await resp.json();
    return rows && rows.length ? rows[0].updated_at : null;
  }

  async function supabaseUpsertProfile(profile, useKeepalive = false) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) return false;
    const endpoint = `${cfg.url}/rest/v1/study_profiles?on_conflict=code`;
    const body = {
      code: profile.code,
      display_name: profile.displayName || profile.code,
      puzzles: profile.puzzles || 0,
      data: profile,
      updated_at: profile.updatedAt || new Date().toISOString()
    };
    const payloadStr = JSON.stringify(body);
    const opts = {
      method: "POST",
      headers: supabaseHeaders(cfg.anonKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      }),
      body: payloadStr
    };
    if (useKeepalive || payloadStr.length < 60000) opts.keepalive = true;
    const resp = await fetch(endpoint, opts);
    if (!resp.ok) throw new Error(`Supabase UPSERT ${resp.status}`);
    lastKnownRemoteUpdatedAt = body.updated_at;
    return true;
  }

  function mergeProfiles(localP, remoteData) {
    if (!remoteData) return localP;
    const remoteP = normalizeProfile(remoteData, localP.code);
    const localTime = Date.parse(localP.updatedAt || 0) || 0;
    const remoteTime = Date.parse(remoteP.updatedAt || 0) || 0;
    const newer = remoteTime >= localTime ? remoteP : localP;

    const mergedCompleted = { ...(localP.completed || {}), ...(remoteP.completed || {}) };
    const mergedDeleted = { ...(localP.deletedChunks || {}), ...(remoteP.deletedChunks || {}) };
    const rawChunks = { ...(localP.savedChunks || {}), ...(remoteP.savedChunks || {}) };
    const mergedChunks = {};
    for (const [cid, chunk] of Object.entries(rawChunks)) {
      if ((chunk.savedAt || 0) > (mergedDeleted[cid] || 0)) mergedChunks[cid] = chunk;
    }

    const mergedDelQ = { ...(localP.deletedQuestions || {}), ...(remoteP.deletedQuestions || {}) };
    const rawSavedQ = { ...(localP.savedQuestions || {}), ...(remoteP.savedQuestions || {}) };
    const mergedSavedQ = {};
    for (const [qid, item] of Object.entries(rawSavedQ)) {
      if ((item.savedAt || 0) > (mergedDelQ[qid] || 0)) mergedSavedQ[qid] = item;
    }

    const mergedQuizAns = { ...(localP.quizAnswers || {}) };
    for (const [qid, ans] of Object.entries(remoteP.quizAnswers || {})) {
      const localAns = mergedQuizAns[qid];
      if (!localAns || (ans.answeredAt || 0) > (localAns.answeredAt || 0)) mergedQuizAns[qid] = ans;
    }

    const mergedNotes = remoteTime >= localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };

    const mergedSlideProg = { ...(localP.slideProgress || {}) };
    for (const [mid, val] of Object.entries(remoteP.slideProgress || {})) {
      mergedSlideProg[mid] = Math.max(mergedSlideProg[mid] || 0, Number(val) || 0);
    }

    const mergedQuizStats = { ...(localP.quizStats || {}) };
    for (const [qid, st] of Object.entries(remoteP.quizStats || {})) {
      const ls = mergedQuizStats[qid] || { ok: 0, err: 0, lastAt: 0 };
      mergedQuizStats[qid] = {
        ok: Math.max(ls.ok || 0, st?.ok || 0),
        err: Math.max(ls.err || 0, st?.err || 0),
        lastAt: Math.max(ls.lastAt || 0, st?.lastAt || 0)
      };
    }

    const correctQuizCount = Object.values(mergedQuizAns).filter((a) => a && a.correctEver).length;
    const minPuzzles = (Object.keys(mergedCompleted).length + correctQuizCount) * PUZZLES_COMPLETE;

    return {
      ...newer,
      code: localP.code,
      displayName: newer.displayName || localP.displayName || localP.code,
      pwHash: remoteP.pwHash || localP.pwHash || "",
      pwSalt: remoteP.pwSalt || localP.pwSalt || "",
      puzzles: Math.max(localP.puzzles || 0, remoteP.puzzles || 0, minPuzzles),
      completed: mergedCompleted,
      savedChunks: mergedChunks,
      deletedChunks: mergedDeleted,
      savedQuestions: mergedSavedQ,
      deletedQuestions: mergedDelQ,
      quizAnswers: mergedQuizAns,
      quizStats: mergedQuizStats,
      notes: mergedNotes,
      bookmarks: { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) },
      slideProgress: mergedSlideProg,
      totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
      streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
      updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
    };
  }

  async function pullAndMerge(forceFull = false, quiet = true) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile || syncInFlight || pushRunning) return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      syncState = "local";
      updateChrome();
      return false;
    }

    syncInFlight = true;
    try {
      syncState = "syncing";
      updateChrome();

      if (!forceFull && lastKnownRemoteUpdatedAt) {
        const remoteStamp = await supabaseFetchUpdatedAt(state.profile.code);
        if (remoteStamp && remoteStamp === lastKnownRemoteUpdatedAt) {
          syncState = "synced";
          updateChrome();
          return false;
        }
      }

      const row = await supabaseFetchProfile(state.profile.code);
      let changed = false;
      if (row && row.data) {
        const snap = (p) => JSON.stringify({
          c: Object.keys(p.completed || {}).length,
          s: Object.keys(p.savedChunks || {}).length,
          sq: Object.keys(p.savedQuestions || {}).length,
          qa: Object.keys(p.quizAnswers || {}).length,
          p: p.puzzles,
          m: p.totalMinutes,
          n: p.notes
        });
        const beforeStr = snap(state.profile);
        state.profile = mergeProfiles(state.profile, row.data);
        lastKnownRemoteUpdatedAt = row.updated_at || state.profile.updatedAt;
        await saveLocalOnly(state.profile);
        changed = beforeStr !== snap(state.profile);
      } else {
        await supabaseUpsertProfile(state.profile, false);
      }

      syncState = "synced";
      updateChrome();
      if (changed) render(false, false);
      if (!quiet) showToast("همگام‌سازی کامل شد");
      return changed;
    } catch (_) {
      syncState = typeof navigator !== "undefined" && navigator.onLine === false ? "local" : "error";
      updateChrome();
      if (!quiet) showToast("خطا در اتصال به سرور");
      return false;
    } finally {
      syncInFlight = false;
    }
  }

  function schedulePush(immediate = false, useKeepalive = false) {
    if (pushDebounceTimer) { clearTimeout(pushDebounceTimer); pushDebounceTimer = null; }
    if (immediate) {
      pushProfileNow(useKeepalive);
      return;
    }
    pushDirty = true;
    pushDebounceTimer = setTimeout(() => {
      pushDebounceTimer = null;
      pushProfileNow(false);
    }, 450);
  }

  async function pushProfileNow(useKeepalive = false) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile) {
      syncState = "local";
      updateChrome();
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      pushDirty = true;
      syncState = "local";
      updateChrome();
      return;
    }
    pushDirty = true;
    if (pushRunning) return;

    pushRunning = true;
    try {
      while (pushDirty && state.profile) {
        pushDirty = false;
        syncState = "syncing";
        updateChrome();
        await supabaseUpsertProfile(state.profile, useKeepalive);
      }
      syncState = "synced";
    } catch (_) {
      pushDirty = true;
      syncState = "error";
    } finally {
      pushRunning = false;
      updateChrome();
    }
  }

  /* IndexedDB + LocalStorage persistence */
  const DB_NAME = "mcgee_study_db";
  const STORE_NAME = "profiles";
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!("indexedDB" in window)) { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "code" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  function defaultProfile(code) {
    return {
      code,
      displayName: code,
      pwHash: "",
      pwSalt: "",
      puzzles: 0,
      completed: {},
      bookmarks: {},
      notes: {},
      savedChunks: {},
      deletedChunks: {},
      savedQuestions: {},
      deletedQuestions: {},
      quizAnswers: {},
      quizStats: {},
      slideProgress: {},
      totalMinutes: 0,
      lastPosition: null,
      streak: { count: 0, lastDate: null },
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeProfile(raw, code) {
    const p = { ...defaultProfile(code), ...raw };
    if (!p.deletedChunks) p.deletedChunks = {};
    if (!p.savedChunks) p.savedChunks = {};
    if (!p.savedQuestions) p.savedQuestions = {};
    if (!p.deletedQuestions) p.deletedQuestions = {};
    if (!p.quizAnswers) p.quizAnswers = {};
    if (!p.quizStats) p.quizStats = {};
    if (!p.slideProgress) p.slideProgress = {};
    if (typeof p.totalMinutes !== "number") p.totalMinutes = 0;
    if (typeof p.puzzles !== "number") p.puzzles = Object.keys(p.completed || {}).length * PUZZLES_COMPLETE;
    return p;
  }

  async function loadLocalProfile(code) {
    const db = await openDB();
    if (db) {
      const fromDb = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(code);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (fromDb) return normalizeProfile(fromDb, code);
    }
    try {
      const raw = localStorage.getItem(`mcgee_profile_${code}`);
      if (raw) return normalizeProfile(JSON.parse(raw), code);
    } catch (_) {}
    return defaultProfile(code);
  }

  async function saveLocalOnly(profile) {
    try { localStorage.setItem(`mcgee_profile_${profile.code}`, JSON.stringify(profile)); } catch (_) {}
    const db = await openDB();
    if (db) {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(profile);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  }

  async function saveAndSync(profile, immediate = false) {
    profile.updatedAt = new Date().toISOString();
    await saveLocalOnly(profile);
    schedulePush(immediate, false);
  }

  /* App State */
  const state = {
    index: null,
    chapterCache: new Map(),
    microLookup: new Map(),
    courseIndexCache: new Map(),
    courseChapterCache: new Map(),
    courseQuestionsCache: new Map(),
    isAuthenticated: Boolean(localStorage.getItem(ACTIVE_USER_KEY)),
    userCode: localStorage.getItem(ACTIVE_USER_KEY) || "",
    authMode: "login", // "login" | "register"
    authError: "",
    authDraftUser: "",
    profile: null,
    view: "hub", // "login" | "hub" | "comprehensive" | "micro" | "quiz" | "practice" | "roadmap" | "reader" | "saved"
    selectedCourseId: null,
    expandedUnitId: null,
    // Quiz navigation: null -> subjects | course chosen & quizMode null -> 3 modes | chapter mode & quizChapterId null -> chapters | active quiz
    selectedQuizCourseId: null,
    quizMode: null, // null | "chapter" | "exam_desc" | "mixed"
    quizChapterId: null,
    quizMixedIds: [],
    quizIndex: 0,
    quizPaletteOpen: false,
    quizPalettePage: 0,
    quizShowMeta: false,
    quizCurrentPick: null,
    searchQuery: "",
    roadmapFilter: "all",
    savedTab: "chunks",
    savedCategory: null, // null | "lessons" | "tests" | "practice"
    savedSearch: "",
    revealedSavedQs: new Set(),
    openParts: new Set(),
    openPartsInitialized: false,
    activeSourceType: "mcgee",
    activeCourseId: null,
    activeLessonMode: "comprehensive",
    activeChapter: null,
    activeMicroIndex: 0,
    activeSlides: [],
    activeSlideIndex: 0,
    lastSlideDir: "",
    showFullMicro: false,
    mobileStepperOpen: window.innerWidth > 1024,
    bookSize: localStorage.getItem(BOOK_SIZE_KEY) || "16.5px",
    timerRunning: true,
    timerPausedByUser: false,
    timerSecondsBuf: 0,
    timerInterval: null
  };

  /* Hash Router */
  function buildCurrentHash() {
    if (!state.isAuthenticated || state.view === "login") return "#login";
    if (state.view === "reader" && state.activeChapter) {
      if (state.activeSourceType === "course" && state.activeCourseId) {
        return `#course/${state.activeCourseId}/${state.activeLessonMode}/${state.activeChapter.unit_id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
      }
      return `#reader/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    if (state.view === "quiz") {
      if (!state.selectedQuizCourseId) return "#quiz";
      if (!state.quizMode) return `#quiz/${state.selectedQuizCourseId}`;
      if (state.quizMode === "chapter" && !state.quizChapterId) return `#quiz/${state.selectedQuizCourseId}/chapter`;
      if (state.quizMode === "chapter" && state.quizChapterId) return `#quiz/${state.selectedQuizCourseId}/chapter/${state.quizChapterId}/${state.quizIndex}`;
      return `#quiz/${state.selectedQuizCourseId}/${state.quizMode}/${state.quizIndex}`;
    }
    if (state.view === "comprehensive" || state.view === "micro") {
      return state.selectedCourseId ? `#${state.view}/${state.selectedCourseId}` : `#${state.view}`;
    }
    if (["learning", "profile", "practice", "roadmap", "saved"].includes(state.view)) return `#${state.view}`;
    return "#hub";
  }

  function pushAppRoute(replace = false) {
    const hash = buildCurrentHash();
    if (location.hash === hash) return;
    try {
      if (replace) history.replaceState({ view: state.view }, "", hash);
      else history.pushState({ view: state.view }, "", hash);
    } catch (_) {}
  }

  async function applyHashRoute(hashStr) {
    if (!state.isAuthenticated || !state.profile) {
      state.view = "login";
      render(true, false);
      return;
    }
    const clean = (hashStr || "#hub").replace(/^#/, "");
    if (clean.startsWith("reader/")) {
      const parts = clean.split("/");
      if (parts[1]) { await openChapter(parts[1], Number(parts[2] || 0), Number(parts[3] || 0), false); return; }
    }
    if (clean.startsWith("course/")) {
      const [, cId, mode, unitId, mIdx, sIdx] = clean.split("/");
      if (cId && unitId) {
        await openCourseUnit(cId, unitId, mode === "micro" ? "micro" : "comprehensive", Number(mIdx || 0), Number(sIdx || 0), false);
        return;
      }
    }
    if (clean.startsWith("quiz")) {
      await ensureAllCourseIndexes();
      const parts = clean.split("/");
      state.selectedQuizCourseId = parts[1] || null;
      state.quizMode = parts[2] || null;
      if (state.selectedQuizCourseId) await fetchCourseQuestions(state.selectedQuizCourseId);
      if (state.quizMode === "chapter") {
        state.quizChapterId = parts[3] || null;
        state.quizIndex = Math.max(0, Number(parts[4] || 0));
      } else {
        state.quizChapterId = null;
        state.quizIndex = Math.max(0, Number(parts[3] || 0));
      }
      state.view = "quiz";
      render(true, false);
      return;
    }
    if (clean.startsWith("comprehensive/") || clean.startsWith("micro/")) {
      const [mode, cId] = clean.split("/");
      await ensureAllCourseIndexes();
      if (cId) await fetchCourseChapter(cId, "ch_001");
      state.selectedCourseId = cId || null;
      state.view = mode;
      render(true, false);
      return;
    }
    if (["learning", "profile", "practice", "roadmap", "saved", "comprehensive", "micro", "hub"].includes(clean)) {
      if (clean === "comprehensive" || clean === "micro") {
        await ensureAllCourseIndexes();
        state.selectedCourseId = null;
      }
      state.view = clean;
      render(true, false);
      return;
    }
    state.view = "hub";
    render(true, false);
  }

  /* Helpers */
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function yesterdayKey() {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function touchStreak() {
    const today = todayKey();
    const yest = yesterdayKey();
    const p = state.profile;
    if (p.streak.lastDate === today) return;
    if (p.streak.lastDate === yest) p.streak.count = (p.streak.count || 0) + 1;
    else p.streak.count = 1;
    p.streak.lastDate = today;
  }

  function showToast(msg) {
    const wrap = document.getElementById("toastContainer");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  function spawnConfetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = ["#1f4d72", "#2e8a96", "#c4933b", "#2d7a55"];
    for (let i = 0; i < 18; i++) {
      const p = document.createElement("div");
      p.className = "confetti-piece";
      p.style.left = `${18 + Math.random() * 64}vw`;
      p.style.top = `${16 + Math.random() * 20}vh`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1400);
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /* Smart Double-Click Information Chunker */
  function protectTextForSentenceSplit(text) {
    return text
      .replace(/(\*\*[a-z0-9]{1,3})\./gi, "$1\u0001")
      .replace(/\b(e\.g|i\.e|vs|Fig|Figs|et al|Dr|Mr|Mrs|Prof|approx|ca|No|Ch|St|Inc|Ltd|U\.S)\./gi, (m) => m.replace(/\./g, "\u0001"))
      .replace(/(\d)\.(\d)/g, "$1\u0001$2")
      .replace(/\b([A-Z])\.([A-Z])\./g, "$1\u0001$2\u0001")
      .replace(/\(([^)]{1,180})\)/g, (m) => m.replace(/\./g, "\u0001"));
  }

  function splitIntoInfoChunks(plainText) {
    const trimmed = plainText.trim();
    if (!trimmed) return [];
    const safe = protectTextForSentenceSplit(trimmed);
    const rawSentences = safe
      .split(/(?<=[.!?؟])\s+/)
      .map((s) => s.replace(/\u0001/g, ".").trim())
      .filter(Boolean);

    const refined = [];
    for (const sent of rawSentences) {
      const wc = sent.split(/\s+/).length;
      if (wc > 36 && (sent.includes(";") || sent.includes("؛"))) {
        const parts = sent.split(/[;؛]\s+/).map((x, idx, arr) => (idx < arr.length - 1 ? `${x}؛` : x)).filter(Boolean);
        refined.push(...parts);
      } else if (wc > 44 && /,\s+(?:whereas|however|although|therefore)\s+/i.test(sent)) {
        refined.push(...sent.split(/,\s+(?=(?:whereas|however|although|therefore)\s+)/i).filter(Boolean));
      } else {
        refined.push(sent);
      }
    }

    const chunks = [];
    let buf = "";
    for (const piece of refined) {
      const pWords = piece.split(/\s+/).length;
      const bWords = buf ? buf.split(/\s+/).length : 0;
      if (!buf) buf = piece;
      else if ((bWords < 10 || pWords < 9) && bWords + pWords <= 32) buf = `${buf} ${piece}`;
      else { chunks.push(buf); buf = piece; }
    }
    if (buf) chunks.push(buf);
    return chunks.length ? chunks : [trimmed];
  }

  function renderChunkedInline(rawText, chunkBaseId, enableChunks) {
    if (!enableChunks || /^!\[[^\]]*\]\([^)]+\)$/.test(rawText.trim())) return formatInline(rawText);
    return splitIntoInfoChunks(rawText)
      .map((chunkText, cIdx) => {
        const cid = `${chunkBaseId}_c${cIdx + 1}`;
        const isSaved = Boolean(state.profile?.savedChunks?.[cid]);
        const plainPreview = chunkText.replace(/<\/?[^>]+>/g, "").replace(/\*\*|_|`/g, "");
        return `<span class="info-chunk ${isSaved ? "saved" : ""}" data-chunk-id="${cid}" data-chunk-text="${escapeHtml(plainPreview)}">${formatInline(chunkText)}</span>`;
      })
      .join(" ");
  }

  /* Viewport-Fit Slide Splitter: tighter mobile cap so normal slides never scroll on phones */
  function stripDecorativeChapterBanner(md, isFirstMicro) {
    if (!md || !isFirstMicro) return md || "";
    return md.replace(/^!\[[^\]]*\]\(images\/ch_\d+\/image_001\.webp\)\s*\n*/m, "");
  }

  function splitMarkdownIntoSlides(md) {
    if (!md) return [""];
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed === "---") { i++; continue; }

      if (/^#{1,4}\s+/.test(trimmed)) {
        const hLine = lines[i];
        i++;
        while (i < lines.length && !lines[i].trim()) i++;
        const nextLines = [hLine, ""];
        if (i < lines.length) {
          if (lines[i].trim().startsWith("|")) {
            while (i < lines.length && lines[i].trim().startsWith("|")) { nextLines.push(lines[i]); i++; }
          } else if (lines[i].trim().startsWith(">")) {
            while (i < lines.length && lines[i].trim().startsWith(">")) { nextLines.push(lines[i]); i++; }
          } else {
            while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") { nextLines.push(lines[i]); i++; }
          }
        }
        blocks.push({ text: nextLines.join("\n"), heavy: /\|/.test(nextLines.join("\n")) });
        continue;
      }

      if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
        const tLines = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) { tLines.push(lines[i]); i++; }
        blocks.push({ text: tLines.join("\n"), heavy: true });
        continue;
      }

      if (trimmed.startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) { qLines.push(lines[i]); i++; }
        blocks.push({ text: qLines.join("\n"), heavy: true });
        continue;
      }

      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        blocks.push({ text: trimmed, heavy: true });
        i++;
        continue;
      }

      const bLines = [];
      const isList = /^([-*+]|\d+\.)\s+/.test(trimmed);
      while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") {
        if (!isList && /^([-*+]|\d+\.|#{1,4}\s+|!\[|\||>)/.test(lines[i].trim()) && bLines.length > 0) break;
        bLines.push(lines[i]);
        i++;
      }
      blocks.push({ text: bLines.join("\n"), heavy: false });
    }

    if (!blocks.length) return [md];

    const sz = parseFloat(state.bookSize) || 16.5;
    const sizeScale = sz >= 18.5 ? 0.78 : (sz <= 15 ? 1.12 : 1);
    const maxWords = Math.round((window.innerWidth <= 640 ? 46 : 94) * sizeScale);
    const slides = [];
    let buf = [];
    let bufWords = 0;

    for (const blk of blocks) {
      const wc = blk.text.replace(/!\[[^\]]*\]\([^)]+\)/g, "").split(/\s+/).filter(Boolean).length;
      if (blk.heavy && buf.length > 0 && bufWords > 22) {
        slides.push(buf.join("\n\n"));
        buf = [blk.text];
        bufWords = wc;
      } else if (buf.length > 0 && bufWords + wc > maxWords) {
        slides.push(buf.join("\n\n"));
        buf = [blk.text];
        bufWords = wc;
      } else {
        buf.push(blk.text);
        bufWords += wc;
      }
    }
    if (buf.length) slides.push(buf.join("\n\n"));
    return slides.length ? slides : [md];
  }

  /* Markdown & Callouts Renderer */
  function formatInline(text) {
    const tokens = [];
    const safe = String(text || "").replace(/<\/?(?:sup|sub|u|mark)\b[^>]*>/gi, (m) => {
      const idx = tokens.length;
      tokens.push(m.toLowerCase().replace(/\s+[^>]+/, ""));
      return `@@TAG${idx}@@`;
    });

    let out = escapeHtml(safe);
    out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
      const cleanUrl = url.replace(/"/g, "%22");
      return `<div class="figure-frame"><img src="${cleanUrl}" alt="${alt}" loading="lazy" data-zoom="${cleanUrl}" /><div class="figure-zoom-hint">برای بزرگنمایی کلیک کنید</div></div>`;
    });
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\s(])_([^_]+)_([\s.,;:)!?]|$)/g, "$1<em>$2</em>$3");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/@@TAG(\d+)@@/g, (_, idx) => tokens[Number(idx)] || "");
    return out;
  }

  const CALLOUT_LABELS = {
    INTUITION: { title: "بینش بالینی", cls: "callout-intuition" },
    PEARL: { title: "نکته تشخیصی", cls: "callout-pearl" },
    STEPS: { title: "مراحل کلیدی", cls: "callout-steps" },
    CASE: { title: "سناریوی بالینی", cls: "callout-case" },
    GOLD: { title: "نکته امتحانی", cls: "callout-gold" },
    SUMMARY: { title: "جمع‌بندی", cls: "callout-intuition" }
  };

  function renderMarkdown(md, chunkPrefix = "", enableChunks = false) {
    if (!md) return "";
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let i = 0;
    let blockCounter = 0;

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) { i++; continue; }
      if (trimmed === "---") { html.push('<hr style="border:none;border-top:1px solid var(--border);margin:10px 0;">'); i++; continue; }

      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = Math.min(4, Math.max(2, hMatch[1].length));
        html.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
        i++;
        continue;
      }

      if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
        const headers = trimmed.split("|").slice(1, -1).map((c) => c.trim());
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(lines[i].trim().split("|").slice(1, -1).map((c) => c.trim()));
          i++;
        }
        let tbl = '<div class="table-wrap"><table><thead><tr>';
        for (const h of headers) tbl += `<th>${formatInline(h)}</th>`;
        tbl += "</tr></thead><tbody>";
        for (const r of rows) {
          tbl += "<tr>";
          for (let c = 0; c < headers.length; c++) tbl += `<td>${formatInline(r[c] || "")}</td>`;
          tbl += "</tr>";
        }
        tbl += "</tbody></table></div>";
        html.push(tbl);
        continue;
      }

      if (/^[-*+]\s+/.test(trimmed)) {
        html.push("<ul>");
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          blockCounter++;
          html.push(`<li>${renderChunkedInline(lines[i].trim().replace(/^[-*+]\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
          i++;
        }
        html.push("</ul>");
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        html.push("<ol>");
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          blockCounter++;
          html.push(`<li>${renderChunkedInline(lines[i].trim().replace(/^\d+\.\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
          i++;
        }
        html.push("</ol>");
        continue;
      }

      if (trimmed.startsWith(">")) {
        const bq = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bq.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        const firstLine = bq[0] || "";
        const calloutMatch = firstLine.match(/^\[!([A-Z]+)\]\s*(.*)$/);
        if (calloutMatch) {
          const kind = calloutMatch[1];
          const info = CALLOUT_LABELS[kind] || { title: kind, cls: "" };
          const customHead = (calloutMatch[2] || "").replace(/[🔎💎🩺📌]/g, "").trim();
          html.push(`<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div>${renderMarkdown(bq.slice(1).join("\n"), `${chunkPrefix}_co${++blockCounter}`, enableChunks)}</div>`);
        } else {
          blockCounter++;
          html.push(`<blockquote>${renderChunkedInline(bq.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</blockquote>`);
        }
        continue;
      }

      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        html.push(formatInline(trimmed));
        i++;
        continue;
      }

      const pLines = [];
      while (
        i < lines.length && lines[i].trim() && lines[i].trim() !== "---" &&
        !/^(#{1,4}\s+|[-*+]\s+|\d+\.\s+|>\s?|!\[[^\]]*\]\([^)]+\)$)/.test(lines[i].trim()) &&
        !(lines[i].trim().startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim()))
      ) {
        pLines.push(lines[i].trim());
        i++;
      }
      if (pLines.length) {
        blockCounter++;
        html.push(`<p>${renderChunkedInline(pLines.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</p>`);
      }
    }
    return html.join("\n");
  }

  /* Structure rich quiz explanation into highlightable core takeaway + per-distractor cards */
  function renderRichExplanation(rawMd, qObj = null) {
    const lines = String(rawMd || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
    const coreLines = [];
    const optRows = [];
    for (const ln of lines) {
      if (/^[-*+]\s+/.test(ln)) {
        const body = ln.replace(/^[-*+]\s+/, "");
        const keyMatch = body.match(/رد گزینه\s*(الف|ب|ج|د)/);
        const badge = keyMatch ? keyMatch[1] : "•";
        optRows.push({ badge, body });
      } else {
        coreLines.push(ln);
      }
    }
    const qPrefix = qObj ? `qexp_${qObj.q_id}` : "";
    let html = "";
    if (coreLines.length) {
      html += `<div class="quiz-exp-core">${coreLines.map((l, i) => qPrefix ? renderChunkedInline(l, `${qPrefix}_c${i}`, true) : formatInline(l)).join("<br>")}</div>`;
    }
    if (optRows.length) {
      html += `<div class="exp-options-list">${optRows.map((row, i) => `
        <div class="exp-opt-row">
          <span class="exp-opt-badge">${escapeHtml(row.badge)}</span>
          <span class="exp-opt-text">${qPrefix ? renderChunkedInline(row.body, `${qPrefix}_o${i}`, true) : formatInline(row.body)}</span>
        </div>
      `).join("")}</div>`;
    }
    return html || renderMarkdown(rawMd, qPrefix, Boolean(qPrefix));
  }

  /* Data loaders */
  async function fetchIndex() {
    if (state.index) return;
    const resp = await fetch("data/index.json");
    if (!resp.ok) throw new Error("Failed to load data/index.json");
    const data = await resp.json();
    state.index = data;
    state.microLookup.clear();
    for (const part of data.parts) {
      for (const ch of part.chapters) {
        for (const m of ch.micro_titles) {
          state.microLookup.set(m.id, {
            chId: ch.id,
            chTitle: ch.title_fa || ch.title,
            chNum: ch.number,
            microTitle: m.title,
            readMinutes: m.read_minutes,
            partId: part.id,
            partTitle: part.title_fa || part.title
          });
        }
      }
    }
  }

  async function fetchCourseIndex(courseId) {
    if (state.courseIndexCache.has(courseId)) return state.courseIndexCache.get(courseId);
    const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
    if (!meta) return null;
    try {
      const resp = await fetch(meta.indexUrl);
      if (!resp.ok) return null;
      const data = await resp.json();
      state.courseIndexCache.set(courseId, data);
      return data;
    } catch (_) {
      return null;
    }
  }

  async function ensureAllCourseIndexes() {
    await Promise.all(AVAILABLE_COURSES.map((c) => fetchCourseIndex(c.id)));
  }

  async function fetchCourseChapter(courseId, unitId) {
    const key = `${courseId}:${unitId}`;
    if (state.courseChapterCache.has(key)) return state.courseChapterCache.get(key);
    const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
    if (!meta) return null;
    const resp = await fetch(meta.chapterUrl(unitId));
    if (!resp.ok) return null;
    const data = await resp.json();
    state.courseChapterCache.set(key, data);
    return data;
  }

  async function fetchCourseQuestions(courseId) {
    if (state.courseQuestionsCache.has(courseId)) return state.courseQuestionsCache.get(courseId);
    const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
    if (!meta) return null;
    const resp = await fetch(meta.questionsUrl);
    if (!resp.ok) return null;
    const data = await resp.json();
    state.courseQuestionsCache.set(courseId, data);
    return data;
  }

  function normalizeCourseChapterForReader(courseMeta, unitData, mode) {
    const rawList = mode === "micro" ? (unitData.micro_lessons || []) : (unitData.comprehensive_lessons || []);
    const modePrefix = mode === "micro" ? "micro" : "comp";
    return {
      sourceType: "course",
      courseId: courseMeta.id,
      courseTitle: courseMeta.titleFa,
      lessonMode: mode,
      unit_id: unitData.unit_id,
      id: `${courseMeta.id}_${unitData.unit_id}_${modePrefix}`,
      part_id: courseMeta.id,
      part_title_fa: `${courseMeta.titleFa} · ${mode === "micro" ? "میکرودرسنامه" : "درسنامه جامع"}`,
      number: unitData.number || 1,
      title_fa: unitData.title_fa,
      title: unitData.title_fa,
      lang: "fa",
      question_count: unitData.question_count || 0,
      micro_lessons: rawList.map((l, idx) => ({
        id: `${l.lesson_id}__${modePrefix}`,
        raw_lesson_id: l.lesson_id,
        index: l.index || idx + 1,
        title: l.title,
        markdown: l.markdown,
        read_minutes: estimateMinutes(l.word_count)
      }))
    };
  }

  function setActiveMicro(microIdx, slideIdx = 0) {
    const ch = state.activeChapter;
    state.activeMicroIndex = Math.max(0, Math.min(microIdx, ch.micro_lessons.length - 1));
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const cleanMd = state.activeSourceType === "mcgee"
      ? stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0)
      : (micro.markdown || "");
    state.activeSlides = splitMarkdownIntoSlides(cleanMd);
    state.activeSlideIndex = Math.max(0, Math.min(slideIdx, state.activeSlides.length - 1));

    state.profile.lastPosition = state.activeSourceType === "mcgee"
      ? { sourceType: "mcgee", chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex }
      : {
          sourceType: "course",
          courseId: ch.courseId,
          unitId: ch.unit_id,
          lessonMode: ch.lessonMode,
          microIndex: state.activeMicroIndex,
          microId: micro.id,
          slideIdx: state.activeSlideIndex
        };

    if (!state.profile.slideProgress) state.profile.slideProgress = {};
    state.profile.slideProgress[micro.id] = Math.max(state.profile.slideProgress[micro.id] || 0, state.activeSlideIndex + 1);
  }

  async function openChapter(chId, microIndex = 0, slideIdx = 0, pushHistory = true) {
    let ch = state.chapterCache.get(chId);
    if (!ch) {
      const resp = await fetch(`data/chapters/${chId}.json`);
      if (!resp.ok) { showToast("خطا در بارگذاری فصل"); return; }
      ch = await resp.json();
      state.chapterCache.set(chId, ch);
    }
    state.activeSourceType = "mcgee";
    state.activeCourseId = null;
    state.activeChapter = ch;
    state.lastSlideDir = "";
    state.showFullMicro = false;
    state.mobileStepperOpen = window.innerWidth > 1024;
    state.view = "reader";
    setActiveMicro(microIndex, slideIdx);
    saveAndSync(state.profile);
    render(true, pushHistory);
  }

  async function openCourseUnit(courseId, unitId, mode = "comprehensive", microIndex = 0, slideIdx = 0, pushHistory = true) {
    const meta = AVAILABLE_COURSES.find((c) => c.id === courseId);
    if (!meta) return;
    const unitData = await fetchCourseChapter(courseId, unitId);
    if (!unitData) { showToast("خطا در بارگذاری درس"); return; }
    state.activeSourceType = "course";
    state.activeCourseId = courseId;
    state.activeLessonMode = mode;
    state.activeChapter = normalizeCourseChapterForReader(meta, unitData, mode);
    state.lastSlideDir = "";
    state.showFullMicro = false;
    state.mobileStepperOpen = window.innerWidth > 1024;
    state.view = "reader";
    setActiveMicro(microIndex, slideIdx);
    saveAndSync(state.profile);
    render(true, pushHistory);
  }

  async function openCourseLessonById(courseId, unitId, lessonId, mode = "comprehensive", slideIdx = 0) {
    const unitData = await fetchCourseChapter(courseId, unitId);
    if (!unitData) { showToast("درس پیدا نشد"); return; }
    const list = mode === "micro" ? (unitData.micro_lessons || []) : (unitData.comprehensive_lessons || []);
    const cleanTarget = String(lessonId || "").replace(/__(comp|micro)$/, "");
    const idx = Math.max(0, list.findIndex((l) => l.lesson_id === cleanTarget));
    await openCourseUnit(courseId, unitId, mode, idx, slideIdx, true);
  }

  async function openMicroById(microId, slideIdx = 0) {
    const meta = state.microLookup.get(microId);
    if (!meta) return;
    await openChapter(meta.chId, 0, 0, false);
    const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
    if (idx >= 0) {
      setActiveMicro(idx, slideIdx);
      saveAndSync(state.profile);
      render(true, true);
    }
  }

  function findNextChapterId(currChId) {
    const allChs = state.index.parts.flatMap((p) => p.chapters);
    const idx = allChs.findIndex((c) => c.id === currChId);
    return idx >= 0 && idx + 1 < allChs.length ? allChs[idx + 1].id : null;
  }

  /* Chrome & Mobile Reader Lock */
  function updateChrome() {
    const rail = document.getElementById("sideRail");
    const topbar = document.getElementById("topbar");
    const mNav = document.getElementById("mobileNav");
    const root = document.getElementById("appRoot");

    const lockMobile = state.view === "reader" && !state.showFullMicro && state.isAuthenticated;
    document.body.classList.toggle("reader-mobile-locked", lockMobile);

    if (!state.isAuthenticated || !state.profile || state.view === "login") {
      if (rail) rail.style.display = "none";
      if (topbar) topbar.style.display = "none";
      if (mNav) mNav.style.display = "none";
      if (root) root.className = "container";
      return;
    }

    if (rail) rail.style.display = "";
    if (topbar) topbar.style.display = "";
    if (mNav) mNav.style.display = state.view === "reader" ? "none" : "";
    if (root) root.className = state.view === "reader" ? "container reader-container" : "container";

    const p = state.profile;
    const isDarkTheme = document.body.classList.contains("theme-dark");
    const themeToggleArt = document.getElementById("themeToggleArt");
    const btnThemeToggle = document.getElementById("btnThemeToggle");
    if (themeToggleArt) themeToggleArt.src = isDarkTheme ? "icons/sections/lamp_light.webp" : "icons/sections/lamp_night.webp";
    if (btnThemeToggle) {
      btnThemeToggle.title = isDarkTheme ? "روشن کردن چراغ مطالعه (حالت روشن)" : "حالت مطالعه شب (حالت تیره)";
      btnThemeToggle.setAttribute("aria-label", btnThemeToggle.title);
    }

    const dot = document.getElementById("hudSyncDot");
    if (dot) dot.className = `sync-dot-badge ${syncState}`;

    const elPuzzle = document.getElementById("hudPuzzleText");
    const elStreak = document.getElementById("hudStreakText");
    if (elPuzzle) elPuzzle.textContent = `${p.puzzles || 0}`;
    if (elStreak) elStreak.textContent = `${p.streak?.count || 0}`;

    const elTimer = document.getElementById("hudTimerText");
    const btnTimer = document.getElementById("btnTimer");
    if (elTimer) elTimer.textContent = `${p.totalMinutes || 0}min`;
    if (btnTimer) btnTimer.classList.toggle("timer-running", state.timerRunning && !state.timerPausedByUser);

    const ctxLabel = document.getElementById("contextLabel");
    if (ctxLabel) {
      if (state.view === "reader" && state.activeChapter) {
        const chName = cleanTitle(state.activeChapter.title_fa || state.activeChapter.title);
        if (state.activeSourceType === "course") {
          const modeLbl = state.activeLessonMode === "micro" ? "میکرودرسنامه" : "درسنامه جامع";
          ctxLabel.textContent = `${state.activeChapter.courseTitle} · ${modeLbl} · ${chName}`;
        } else {
          ctxLabel.textContent = `McGee · فصل ${state.activeChapter.number} · ${chName}`;
        }
      } else if (state.view === "learning") ctxLabel.textContent = "Learning";
      else if (state.view === "profile") ctxLabel.textContent = "پنل کاربری";
      else if (state.view === "practice") ctxLabel.textContent = "فراتر از پزشکی";
      else if (state.view === "roadmap") ctxLabel.textContent = "فراتر از پزشکی · McGee";
      else if (state.view === "comprehensive") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
        ctxLabel.textContent = c ? `درسنامه جامع · ${c.titleFa}` : "درسنامه جامع";
      } else if (state.view === "micro") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
        ctxLabel.textContent = c ? `میکرودرسنامه · ${c.titleFa}` : "میکرودرسنامه";
      } else if (state.view === "quiz") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedQuizCourseId);
        ctxLabel.textContent = c ? `تست · ${c.titleFa}` : "تست";
      } else if (state.view === "saved") ctxLabel.textContent = "هایلایت";
      else ctxLabel.textContent = "Elite MD";
    }

    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      const target = btn.dataset.railGo;
      const isAct = state.view === target
        || (target === "learning" && ["comprehensive", "micro"].includes(state.view))
        || (target === "learning" && state.view === "reader" && state.activeSourceType === "course")
        || (target === "hub" && ["practice", "roadmap", "saved"].includes(state.view));
      btn.classList.toggle("active", isAct);
    });

    const railInst = document.getElementById("railInstallBtn");
    const modalInst = document.getElementById("btnInstallFromModal");
    if (railInst) railInst.style.display = deferredInstallPrompt ? "grid" : "none";
    if (modalInst) modalInst.style.display = deferredInstallPrompt ? "inline-flex" : "none";
  }

  function startStudyTicker() {
    if (state.timerInterval) return;
    state.timerInterval = setInterval(() => {
      if (!state.isAuthenticated || !state.profile || !state.timerRunning || state.timerPausedByUser) return;
      if (document.visibilityState !== "visible") return;
      state.timerSecondsBuf++;
      if (state.timerSecondsBuf >= 60) {
        state.timerSecondsBuf = 0;
        state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
        touchStreak();
        saveAndSync(state.profile);
        updateChrome();
      }
    }, 1000);
  }

  function toggleTimer() {
    state.timerPausedByUser = !state.timerPausedByUser;
    state.timerRunning = !state.timerPausedByUser;
    updateChrome();
    showToast(state.timerRunning ? "ثبت زمان مطالعه فعال شد" : "ثبت زمان مطالعه متوقف شد");
  }

  /* Master Render */
  function render(scrollTop = true, pushHistory = true) {
    updateChrome();
    const root = document.getElementById("appRoot");

    if (!state.isAuthenticated || !state.profile || state.view === "login") {
      root.innerHTML = renderLogin();
      bindLoginEvents();
      if (pushHistory) pushAppRoute(true);
      return;
    }

    if (!state.index) return;

    switch (state.view) {
      case "learning":
        root.innerHTML = renderLearningHub();
        bindLearningHubEvents();
        break;
      case "profile":
        root.innerHTML = renderProfileView();
        bindProfileViewEvents();
        break;
      case "comprehensive":
        root.innerHTML = renderCourseLibrary("comprehensive");
        bindCourseLibraryEvents();
        break;
      case "micro":
        root.innerHTML = renderCourseLibrary("micro");
        bindCourseLibraryEvents();
        break;
      case "quiz":
        root.innerHTML = renderQuizView();
        bindQuizEvents();
        break;
      case "practice":
        root.innerHTML = renderPracticeHub();
        bindPracticeHubEvents();
        break;
      case "roadmap":
        root.innerHTML = renderRoadmap();
        bindRoadmapEvents();
        break;
      case "reader":
        if (state.activeChapter) {
          root.innerHTML = renderReader();
          bindReaderEvents();
        } else {
          state.view = "hub";
          root.innerHTML = renderHub();
          bindHubEvents();
        }
        break;
      case "saved":
        root.innerHTML = renderSavedVault();
        bindSavedEvents();
        break;
      case "hub":
      default:
        root.innerHTML = renderHub();
        bindHubEvents();
        break;
    }

    if (pushHistory) pushAppRoute(false);
    if (scrollTop && !document.body.classList.contains("reader-mobile-locked")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  /* 1. Username + Password Login & Registration Gate */
  function renderLogin() {
    const isReg = state.authMode === "register";
    return `
      <div class="login-shell">
        <div class="login-card">
          <div class="login-brand-head">
            <div class="login-emblem">
              <img src="${getActiveLogoSrc()}" alt="Elite MD" width="64" height="64" />
            </div>
            <h1 class="login-title">Elite MD</h1>
          </div>

          <div class="auth-tabs" role="tablist" aria-label="ورود یا ساخت حساب">
            <button type="button" class="auth-tab ${!isReg ? "active" : ""}" data-auth-mode="login" role="tab" aria-selected="${!isReg}">ورود</button>
            <button type="button" class="auth-tab ${isReg ? "active" : ""}" data-auth-mode="register" role="tab" aria-selected="${isReg}">ساخت حساب</button>
          </div>

          <form id="authForm" novalidate>
            <div class="form-field">
              <label class="form-label" for="loginCodeInput">نام کاربری</label>
              <input class="search-input" id="loginCodeInput" autocomplete="username" dir="ltr" placeholder="your_username" value="${escapeHtml(state.authDraftUser || "")}" required />
            </div>

            <div class="form-field">
              <label class="form-label" for="loginPassInput">رمز عبور</label>
              <input class="search-input" id="loginPassInput" type="password" autocomplete="${isReg ? "new-password" : "current-password"}" dir="ltr" placeholder="حداقل ۴ کاراکتر" required />
            </div>

            ${isReg ? `
              <div class="form-field">
                <label class="form-label" for="loginPassConfirmInput">تکرار رمز عبور</label>
                <input class="search-input" id="loginPassConfirmInput" type="password" autocomplete="new-password" dir="ltr" placeholder="تکرار رمز عبور" required />
              </div>
            ` : ""}

            ${state.authError ? `<div class="auth-error" role="alert">${escapeHtml(state.authError)}</div>` : ""}

            <button type="submit" class="btn btn-primary" id="btnLoginSubmit" style="width:100%;min-height:46px;font-size:14.5px;margin-top:4px;">
              ${isReg ? "ساخت حساب و ورود" : "ورود"}
            </button>
          </form>

          <div class="auth-sync-note">
            اطلاعات حساب روی سرور همگام می‌شود تا در همه دستگاه‌ها ادامه دهید.
          </div>
        </div>
      </div>
    `;
  }

  /* 2. Clean Square-Tile Landing Hub (title + large bespoke emblem, NO counts or subtitles!) */
  function getContinueTarget() {
    const lp = state.profile.lastPosition;
    if (lp && lp.sourceType === "course" && lp.courseId && lp.unitId) {
      return {
        isCourse: true,
        courseId: lp.courseId,
        unitId: lp.unitId,
        lessonMode: lp.lessonMode || "comprehensive",
        microIndex: lp.microIndex || 0,
        slideIdx: lp.slideIdx || 0
      };
    }
    if (lp && state.microLookup.has(lp.microId)) {
      return { isCourse: false, ...state.microLookup.get(lp.microId), microId: lp.microId, slideIdx: lp.slideIdx || 0 };
    }
    for (const part of state.index.parts) {
      for (const ch of part.chapters) {
        for (const m of ch.micro_titles) {
          if (!state.profile.completed[m.id]) return { isCourse: false, ...state.microLookup.get(m.id), microId: m.id, slideIdx: 0 };
        }
      }
    }
    const firstCh = state.index.parts[0].chapters[0];
    return { isCourse: false, ...state.microLookup.get(firstCh.micro_titles[0].id), microId: firstCh.micro_titles[0].id, slideIdx: 0 };
  }

  function renderHub() {
    const hasHistory = Boolean(state.profile.lastPosition);
    const syncLabel = syncState === "synced"
      ? "همگام با سرور"
      : (syncState === "syncing" ? "در حال همگام‌سازی" : (syncState === "error" ? "خطای اتصال سرور" : "ذخیره محلی"));

    const tiles = [
      { key: "comprehensive", title: "درسنامه جامع", art: SECTION_ART.comprehensive },
      { key: "micro", title: "میکرودرسنامه", art: SECTION_ART.micro },
      { key: "quiz", title: "تست", art: SECTION_ART.quiz },
      { key: "practice", title: "فراتر از پزشکی", art: SECTION_ART.practice },
      { key: "saved", title: "هایلایت", art: SECTION_ART.highlights }
    ];

    return `
      <div class="landing-top-row">
        <h1 class="landing-title">Elite MD</h1>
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
            <span class="hub-sq-title">${t.title}</span>
          </button>
        `).join("")}
      </section>

      <div class="hub-foot-meta">
        <button type="button" class="hub-sync-link" id="hubSyncBadge" title="همگام‌سازی با سرور">
          <span class="sync-dot-inline ${syncState}" aria-hidden="true"></span>
          <span>${syncLabel}</span>
        </button>
      </div>
    `;
  }

  /* 2b. Learning Tab (Comprehensive + Micro Square Tiles) */
  function renderLearningHub() {
    const learningTiles = [
      { key: "comprehensive", title: "درسنامه جامع", art: SECTION_ART.comprehensive },
      { key: "micro", title: "میکرودرسنامه", art: SECTION_ART.micro }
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
            <span class="hub-sq-title">${t.title}</span>
          </button>
        `).join("")}
      </section>
    `;
  }

  /* 2c. User Panel & Settings View (replaces top-bar gear button) */
  function renderProfileView() {
    const p = state.profile;
    const isDark = document.body.classList.contains("theme-dark");
    const doneCnt = Object.keys(p.completed || {}).length;
    const savedCnt = Object.keys(p.savedChunks || {}).length + Object.keys(p.savedQuestions || {}).length;
    const syncText = syncState === "synced"
      ? "همگام با سرور"
      : (syncState === "syncing" ? "در حال ذخیره" : (syncState === "error" ? "خطای اتصال" : "ذخیره محلی"));

    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current">پنل کاربری</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title">پنل کاربری</h1>
        </div>
        <button type="button" class="btn btn-sm" id="btnProfileSettingsModal" title="تنظیمات تکمیلی">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("settings")}</span>
          <span>پنجره تنظیمات</span>
        </button>
      </div>

      <div class="profile-panel-grid">
        <section class="profile-card">
          <div class="profile-card-head">
            <h2 class="profile-card-title">
              <span class="ico-slot-sm" aria-hidden="true">${Ico("profile")}</span>
              <span>حساب و همگام‌سازی</span>
            </h2>
            <span class="pill-sm"><span class="sync-dot-inline ${syncState}" aria-hidden="true"></span> ${syncText}</span>
          </div>

          <div class="profile-stats-grid">
            <div class="profile-stat-box">
              <img class="badge-art-img-lg" src="icons/sections/score_diamond.svg" alt="" width="30" height="30" />
              <span class="profile-stat-val"><bdi dir="ltr">${p.puzzles || 0}</bdi></span>
              <span class="profile-stat-lbl">امتیاز کل</span>
            </div>
            <div class="profile-stat-box">
              <img class="badge-art-img-lg" src="icons/sections/streak_pulse.svg" alt="" width="30" height="30" />
              <span class="profile-stat-val"><bdi dir="ltr">${p.streak?.count || 0}</bdi></span>
              <span class="profile-stat-lbl">روز پیوسته</span>
            </div>
            <div class="profile-stat-box">
              <span class="ico-slot-sm" aria-hidden="true">${Ico("timer")}</span>
              <span class="profile-stat-val"><bdi dir="ltr">${p.totalMinutes || 0}min</bdi></span>
              <span class="profile-stat-lbl">زمان مطالعه</span>
            </div>
          </div>

          <div class="level-box settings-kv">
            <div><span class="kv-k">نام کاربری</span><bdi dir="ltr">${escapeHtml(p.code)}</bdi></div>
            <div><span class="kv-k">مباحث تکمیل‌شده</span><bdi dir="ltr">${doneCnt}</bdi></div>
            <div><span class="kv-k">هایلایت و نشان‌دار</span><bdi dir="ltr">${savedCnt}</bdi></div>
          </div>

          <div class="settings-btn-row" style="margin-top:12px;">
            <button type="button" class="btn btn-primary" id="btnProfSync">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("syncCloud")}</span>
              <span>همگام‌سازی</span>
            </button>
            <button type="button" class="btn btn-danger-ghost" id="btnProfLogout">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("signOut")}</span>
              <span>خروج</span>
            </button>
          </div>
        </section>

        <section class="profile-card">
          <div class="profile-card-head">
            <h2 class="profile-card-title">
              <span class="ico-slot-sm" aria-hidden="true">${Ico("palette")}</span>
              <span>ظاهر، فونت و پشتیبان‌گیری</span>
            </h2>
          </div>

          <div class="setting-row">
            <span class="setting-label">پوسته</span>
            <div class="segmented-ctrl" role="group" aria-label="انتخاب پوسته">
              <button type="button" class="seg-btn ${!isDark ? "active" : ""}" data-prof-theme="light">روشن (کاغذی)</button>
              <button type="button" class="seg-btn ${isDark ? "active" : ""}" data-prof-theme="dark">شب (گرافیت)</button>
            </div>
          </div>

          <div class="setting-row" style="margin-top:12px;">
            <span class="setting-label">اندازه متن مطالعه</span>
            <div class="segmented-ctrl" role="group" aria-label="انتخاب اندازه متن">
              <button type="button" class="seg-btn ${state.bookSize === "14.5px" ? "active" : ""}" data-prof-size="14.5px">کوچک</button>
              <button type="button" class="seg-btn ${state.bookSize === "16.5px" ? "active" : ""}" data-prof-size="16.5px">عادی</button>
              <button type="button" class="seg-btn ${state.bookSize === "19px" ? "active" : ""}" data-prof-size="19px">درشت</button>
            </div>
          </div>

          <div class="font-size-preview" id="profFontSizePreview">
            نمونه متن مطالعه: معاینه دقیق بالینی پایه تشخیص است.
          </div>

          <div class="settings-tools-grid" style="margin-top:14px;">
            ${deferredInstallPrompt ? `
              <button type="button" class="btn btn-amber" id="btnProfInstall" style="grid-column:1 / -1;">
                <span class="ico-slot-xs" aria-hidden="true">${Ico("install")}</span>
                <span>نصب وب‌اپ Elite MD</span>
              </button>
            ` : ""}
            <button type="button" class="btn" id="btnProfExport">دانلود بکاپ</button>
            <label class="btn" style="cursor:pointer;">
              بازیابی بکاپ
              <input type="file" id="inputProfImport" accept=".json" hidden />
            </label>
          </div>
        </section>
      </div>
    `;
  }

  /* 3. Subject-First Course Library (Subject shows chapter count ONLY; Chapter shows topic count ONLY!) */
  function renderCourseLibrary(mode) {
    const isMicro = mode === "micro";
    const heading = isMicro ? "میکرودرسنامه" : "درسنامه جامع";
    const modeSuffix = isMicro ? "micro" : "comp";
    const selectedCourse = state.selectedCourseId
      ? AVAILABLE_COURSES.find((c) => c.id === state.selectedCourseId)
      : null;

    if (!selectedCourse) {
      return `
        <div class="breadcrumb-row">
          <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
          <span>/</span>
          <span class="crumb-current">${heading}</span>
        </div>

        <div class="view-header-bar">
          <div class="view-header-start">
            <button type="button" class="btn btn-sm" id="btnGoHubTop">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
              <span>بازگشت</span>
            </button>
            <h1 class="view-title">${heading}</h1>
          </div>
          <div class="segmented-ctrl">
            <button type="button" class="seg-btn ${!isMicro ? "active" : ""}" data-switch-mode="comprehensive">جامع</button>
            <button type="button" class="seg-btn ${isMicro ? "active" : ""}" data-switch-mode="micro">میکرو</button>
          </div>
        </div>

        <div class="subject-grid">
          ${AVAILABLE_COURSES.map((course) => {
            const idx = state.courseIndexCache.get(course.id);
            const chCount = idx ? idx.total_chapters : 1;
            return `
              <button type="button" class="subject-card" data-select-course="${course.id}">
                <span class="subject-art">
                  <img src="${course.art}" alt="${escapeHtml(course.titleFa)}" width="104" height="104" />
                </span>
                <span class="subject-name">${escapeHtml(course.titleFa)}</span>
                <span class="subject-count-pill"><bdi dir="ltr">${chCount}</bdi> فصل</span>
              </button>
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
        <div class="segmented-ctrl">
          <button type="button" class="seg-btn ${!isMicro ? "active" : ""}" data-switch-mode="comprehensive">جامع</button>
          <button type="button" class="seg-btn ${isMicro ? "active" : ""}" data-switch-mode="micro">میکرو</button>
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
          const isExpanded = state.expandedUnitId === unit.unit_id || chapters.length === 1;

          const amoSvg = window.SH_ICONS
            ? window.SH_ICONS.buildAmorphousNodeHtml(unit.number + uIdx, selectedCourse.art, selectedCourse.accent, nodeState, `${selectedCourse.id}_${unit.unit_id}`)
            : "";
          const cylSvg = window.SH_ICONS
            ? window.SH_ICONS.buildWaterCylinderHtml(totalInUnit, doneInUnit, isStarted, fullDone, selectedCourse.accent, `${selectedCourse.id}_${unit.unit_id}`)
            : "";

          return `
            <div class="card chapter-acc-card ${isExpanded ? "is-open" : ""}">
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

              ${isExpanded && lessonList.length ? `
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
              ` : ""}
            </div>
          `;
        }).join("") : `<div class="card empty-state">فصلی برای این درس ثبت نشده است.</div>`}
      </div>
    `;
  }

  /* 4. Beyond Medicine Hub (McGee shows chapter count ONLY) */
  function renderPracticeHub() {
    const idx = state.index;
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current">فراتر از پزشکی</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title">فراتر از پزشکی</h1>
        </div>
      </div>

      <div class="subject-grid">
        ${PRACTICE_RESOURCES.map((res) => `
          <button type="button" class="subject-card" data-open-practice="${res.id}">
            <span class="subject-art">
              <img src="${res.art}" alt="${escapeHtml(res.titleFa)}" width="104" height="104" />
            </span>
            <span class="subject-name" dir="ltr">${escapeHtml(res.titleFa)}</span>
            <span class="subject-count-pill"><bdi dir="ltr">${idx.total_chapters}</bdi> فصل</span>
          </button>
        `).join("")}
      </div>
    `;
  }

  /* 5. Quiz 3-Branch Flow: Subject -> [فصل به فصل | طبق آزمون | مختلط] -> Chapters/Questions */
  function getActiveQuizQuestions(qBundle) {
    if (!qBundle || !Array.isArray(qBundle.questions)) return [];
    const byId = new Map(qBundle.questions.map((q) => [q.q_id, q]));
    if (state.quizMode === "chapter" && state.quizChapterId) {
      return qBundle.questions.filter((q) => q.chapter_id === state.quizChapterId);
    }
    if (state.quizMode === "exam_desc") {
      const ids = qBundle.orders?.exam_desc || [];
      const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
      return ordered.length ? ordered : qBundle.questions;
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

  function renderQuizView() {
    // Stage 1: Subject picker (shows chapter count ONLY)
    if (!state.selectedQuizCourseId) {
      return `
        <div class="breadcrumb-row">
          <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
          <span>/</span>
          <span class="crumb-current">تست</span>
        </div>

        <div class="view-header-bar">
          <div class="view-header-start">
            <button type="button" class="btn btn-sm" id="btnGoHubTop">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
              <span>بازگشت</span>
            </button>
            <h1 class="view-title">تست</h1>
          </div>
        </div>

        <div class="subject-grid">
          ${AVAILABLE_COURSES.map((course) => {
            const idx = state.courseIndexCache.get(course.id);
            const chCount = idx ? idx.total_chapters : 1;
            return `
              <button type="button" class="subject-card" data-select-quiz-course="${course.id}">
                <span class="subject-art">
                  <img src="${course.art}" alt="${escapeHtml(course.titleFa)}" width="104" height="104" />
                </span>
                <span class="subject-name">${escapeHtml(course.titleFa)}</span>
                <span class="subject-count-pill"><bdi dir="ltr">${chCount}</bdi> فصل</span>
              </button>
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
          <button type="button" class="crumb-btn" id="btnBackQuizSubjects">تست</button>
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
        </div>

        <div class="quiz-modes-grid">
          <button type="button" class="quiz-mode-card" data-pick-qmode="chapter">
            <span class="quiz-mode-ico" aria-hidden="true">${Ico("listOrdered")}</span>
            <h2 class="quiz-mode-title">فصل به فصل</h2>
            <p class="quiz-mode-sub">انتخاب فصل و مرور تست‌های همان فصل</p>
          </button>

          <button type="button" class="quiz-mode-card" data-pick-qmode="exam_desc">
            <span class="quiz-mode-ico mode-exam" aria-hidden="true">${Ico("calendar")}</span>
            <h2 class="quiz-mode-title">طبق آزمون</h2>
            <p class="quiz-mode-sub">مرتب‌شده از جدیدترین آزمون به قدیمی‌ترین</p>
          </button>

          <button type="button" class="quiz-mode-card" data-pick-qmode="mixed">
            <span class="quiz-mode-ico mode-mixed" aria-hidden="true">${Ico("shuffle")}</span>
            <h2 class="quiz-mode-title">مختلط</h2>
            <p class="quiz-mode-sub">چینش تصادفی برای مرور ترکیبی</p>
          </button>
        </div>
      `;
    }

    const qBundle = state.courseQuestionsCache.get(courseMeta.id);
    if (!qBundle) return `<div class="card empty-state">در حال بارگذاری تست‌ها...</div>`;

    // Stage 3a: Chapter picker inside "فصل به فصل"
    if (state.quizMode === "chapter" && !state.quizChapterId) {
      const chapters = courseIdx?.chapters || [];
      return `
        <div class="breadcrumb-row">
          <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
          <span>/</span>
          <button type="button" class="crumb-btn" id="btnBackQuizSubjects">تست</button>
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
                    <div class="unified-chapter-meta"><bdi dir="ltr">${chQs.length}</bdi> تست</div>
                  </div>
                </div>
                <span class="ico-slot-sm" style="color:var(--text-muted);" aria-hidden="true">${Ico("arrowLeft")}</span>
              </button>
            `;
          }).join("")}
        </div>
      `;
    }

    // Stage 3b: Active Quiz Runner (repeatable review mode, paginated 20/page palette, exam-only header + ok/err counters)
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
    const modeLabel = state.quizMode === "exam_desc" ? "طبق آزمون" : (state.quizMode === "mixed" ? "مختلط" : "فصل به فصل");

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
        <button type="button" class="crumb-btn" id="btnBackQuizSubjects">تست</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackQuizModes">${escapeHtml(courseMeta.titleFa)}</button>
        <span>/</span>
        <span class="crumb-current">${modeLabel}</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="${state.quizMode === "chapter" ? "btnBackQuizChapters" : "btnBackQuizModesTop"}">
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

      <article class="card quiz-card">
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
              ${q.reference_verified ? `<span class="quiz-exp-ref-pill">تطبیق‌شده با رفرنس</span>` : ""}
            </div>
            <div class="quiz-exp-content" id="quizExpContent">
              ${renderRichExplanation(q.explanation_fa || "", q)}
            </div>
            <div class="quiz-jump-bar">
              <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|comprehensive">
                <span class="ico-slot-xs" aria-hidden="true">${Ico("comprehensive")}</span>
                <span>مرور درسنامه جامع</span>
              </button>
              <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|micro">
                <span class="ico-slot-xs" aria-hidden="true">${Ico("micro")}</span>
                <span>مرور میکرودرسنامه</span>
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

  /* 6. McGee Roadmap (Unified amorphous nodes & water cylinders, ONLY topic count per chapter!) */
  function ensureDefaultOpenPart() {
    if (state.openPartsInitialized || !state.index || !state.profile) return;
    const cont = getContinueTarget();
    state.openParts = new Set([!cont.isCourse && cont.partId ? cont.partId : "part_01"]);
    state.openPartsInitialized = true;
  }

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

  function renderRoadmapPartsHtml(q) {
    ensureDefaultOpenPart();
    const cont = getContinueTarget();
    const activeChId = cont.isCourse ? null : cont.chId;
    const isNarrow = window.innerWidth <= 580;
    const sinPattern = isNarrow ? [0, 12, 18, 12, 0, -12, -18, -12] : [0, 56, 82, 56, 0, -56, -82, -56];
    const filter = state.roadmapFilter;

    return state.index.parts.map((part) => {
      const partDisplayTitle = cleanTitle(part.title_fa || part.title);
      const partAccent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "var(--accent)";

      const matched = part.chapters.filter((ch) => {
        const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
        const fullDone = doneCnt === ch.micro_count;
        if (filter === "incomplete" && fullDone) return false;
        if (filter === "done" && !fullDone) return false;
        if (!q) return true;
        const tAll = `${ch.title} ${ch.title_fa || ""} ${part.title} ${part.title_fa || ""}`.toLowerCase();
        return tAll.includes(q) || ch.micro_titles.some((m) => m.title.toLowerCase().includes(q));
      });
      if (!matched.length) return "";

      const isOpen = q.length > 0 || filter !== "all" || state.openParts.has(part.id);
      const offsets = matched.map((_, i) => sinPattern[i % sinPattern.length]);

      return `
        <section class="part-section" id="partSection_${part.id}">
          <button type="button" class="part-banner-pill ${isOpen ? "active-part" : ""}" data-toggle-part="${part.id}">
            <div class="part-banner-left">
              <div class="part-sys-icon"><img src="${PART_WEB_ICONS[part.id] || "icons/systems/intro.webp"}" alt="" width="42" height="42" loading="lazy" /></div>
              <div>
                <div class="part-pill-tag">بخش ${part.index} · <bdi dir="ltr">${part.chapters.length}</bdi> فصل</div>
                <div class="part-pill-title">${escapeHtml(partDisplayTitle)}</div>
              </div>
            </div>
            <span style="color:var(--text-muted);font-size:11px;" aria-hidden="true">${isOpen ? "▲" : "▼"}</span>
          </button>

          ${isOpen ? `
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
          ` : ""}
        </section>
      `;
    }).join("");
  }

  function renderRoadmap() {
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
        <div style="flex:1;max-width:300px;">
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
        ${partsHtml || `<div class="card empty-state">فصلی با این فیلتر پیدا نشد.</div>`}
      </div>
    `;
  }

  /* 7. Full-Viewport Reader (pinned bottom red/green buttons & true mobile zero-page-scroll!) */
  function renderReader() {
    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const p = state.profile;
    const chDone = ch.micro_lessons.filter((m) => p.completed?.[m.id]).length;
    const isDone = Boolean(p.completed?.[micro.id]);
    const hasNote = Boolean((p.notes?.[micro.id] || "").trim());
    const isCourse = state.activeSourceType === "course";

    const slides = state.activeSlides.length ? state.activeSlides : [micro.markdown];
    const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));
    const isLastSlide = sIdx >= slides.length - 1;
    const cleanFullMd = isCourse ? (micro.markdown || "") : stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
    const contentToRender = state.showFullMicro ? cleanFullMd : slides[sIdx];
    const isPersianContent = ch.lang === "fa" || hasPersian(contentToRender) || hasPersian(micro.title);
    const chunkPrefix = state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`;
    const chDisplayTitle = cleanTitle(ch.title_fa || ch.title);
    const canPrev = (!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0;

    return `
      <div class="reader-top-strip">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="btnBackHub">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("hub")}</span>
            <span>خانه</span>
          </button>
          ${isCourse ? `
            <button type="button" class="btn btn-sm" id="btnBackCourseList">
              <span>فهرست فصل</span>
            </button>
            <button type="button" class="btn btn-sm" id="btnSwitchReaderMode">
              <span>${state.activeLessonMode === "micro" ? "جامع" : "میکرو"}</span>
            </button>
          ` : `
            <button type="button" class="btn btn-sm" id="btnBackRoadmap">
              <span>McGee</span>
            </button>
          `}
        </div>
        <div class="pill-sm"><bdi dir="ltr">${chDone}/${ch.micro_lessons.length}</bdi></div>
      </div>

      <div class="reader-layout">
        <aside class="card stepper-panel">
          <button type="button" class="stepper-toggle-head" id="btnToggleStepper" style="width:100%;background:transparent;border:none;padding:0;text-align:start;">
            <span style="font-weight:600;font-size:13px;color:var(--text-bright);">
              مبحث <bdi dir="ltr">${micro.index}/${ch.micro_lessons.length}</bdi>
            </span>
            <span style="font-size:11px;color:var(--text-muted);" aria-hidden="true">${window.innerWidth > 1024 ? "" : (state.mobileStepperOpen ? "▲" : "▼")}</span>
          </button>
          <div class="progress-bar-wrap" style="height:4px;margin-top:7px;">
            <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
          </div>
          ${(window.innerWidth > 1024 || state.mobileStepperOpen) ? `
            <div class="stepper-list">
              ${ch.micro_lessons.map((m, idx) => {
                const done = Boolean(p.completed?.[m.id]);
                return `
                  <button type="button" class="step-item ${hasPersian(m.title) ? "rtl-step" : ""} ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                    <span class="step-status">${done ? "✓" : idx + 1}</span>
                    <span class="step-title">${escapeHtml(cleanTitle(m.title))}</span>
                  </button>
                `;
              }).join("")}
            </div>
          ` : ""}
        </aside>

        <article class="card lesson-card ${state.showFullMicro ? "full-scroll-mode" : ""}">
          <div class="lesson-header-row ${isPersianContent ? "rtl-head" : ""}">
            <div style="min-width:0;width:100%;">
              <div class="lesson-kicker">
                ${isCourse
                  ? `<img class="inline-sys-ico" src="${SECTION_ART.psychiatry}" alt="" width="22" height="22" />`
                  : `<img class="inline-sys-ico" src="${PART_WEB_ICONS[ch.part_id] || "icons/systems/intro.webp"}" alt="" width="22" height="22" />`
                }
                <span>${isCourse ? `${escapeHtml(ch.courseTitle)} · فصل ${ch.number}` : `McGee · فصل ${ch.number}`}</span>
              </div>
              <h1 class="lesson-h1">${escapeHtml(cleanTitle(micro.title))}</h1>
              ${isDone ? `<div class="lesson-chips"><span style="color:var(--ok-text);font-weight:500;">تکمیل شد</span></div>` : ""}
            </div>
          </div>

          <div class="lesson-body-scroll">
            <div class="book-body ${isPersianContent ? "rtl-body" : ""} ${state.lastSlideDir === "next" ? "slide-anim-next" : (state.lastSlideDir === "prev" ? "slide-anim-prev" : "")}" id="lessonBody">
              ${renderMarkdown(contentToRender, chunkPrefix, true)}
            </div>
          </div>

          <div class="reader-thumb-tools">
            <button type="button" class="thumb-tool-btn ${hasNote ? "has-data" : ""}" id="btnOpenNote" title="یادداشت شخصی" aria-label="یادداشت شخصی">
              <span class="ico-slot-sm" aria-hidden="true">${Ico("note")}</span>
              <span>یادداشت</span>
            </button>

            ${ch.references_md ? `
              <button type="button" class="thumb-tool-btn" id="btnOpenRefs" title="منابع فصل" aria-label="منابع فصل">
                <span class="ico-slot-sm" aria-hidden="true">${Ico("refs")}</span>
              </button>
            ` : `<span></span>`}

            <button type="button" class="thumb-tool-btn ${state.showFullMicro ? "is-active-mode" : ""}" id="btnToggleFullMicro" title="${state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}" aria-label="${state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}">
              <img class="thumb-tool-art" src="icons/sections/scroll_full.webp" alt="" width="20" height="20" />
              <span>${state.showFullMicro ? "اسلاید" : "یکجا"}</span>
            </button>
          </div>

          <div class="paged-nav-row">
            <button type="button" class="btn nav-action-btn btn-prev-red" id="btnSlidePrev" ${canPrev ? "" : "disabled"}>قبلی</button>

            <div class="paged-center-bar">
              ${!state.showFullMicro && slides.length > 1 ? `
                <div class="slide-dots">
                  ${slides.map((_, idx) => `<span class="slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}" data-jump-slide="${idx}" title="صفحه ${idx + 1}"></span>`).join("")}
                </div>
                <div class="slide-count-lbl"><bdi dir="ltr">${sIdx + 1} / ${slides.length}</bdi></div>
              ` : `<div class="slide-count-lbl">${state.showFullMicro ? "نمای کامل" : `<bdi dir="ltr">1 / 1</bdi>`}</div>`}
            </div>

            ${!state.showFullMicro && !isLastSlide ? `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnSlideNext">بعدی</button>
            ` : (isDone ? `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnNextLesson">بعدی</button>
            ` : `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnCompleteMicro">بعدی</button>
            `)}
          </div>
        </article>
      </div>
    `;
  }

  /* 8. Unified 3-Category Highlights Vault (درسنامه | تست | فراتر از پزشکی) — grouped by Subject & Chapter ONLY */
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
      if (!tree.has(pKey)) tree.set(pKey, { partTitle: item.partTitle || (item.sourceType === "course" ? "روانپزشکی" : "McGee"), isCourse: item.sourceType === "course", chapters: new Map() });
      const pNode = tree.get(pKey);
      const cKey = item.chapterId || item.unitId || "ch_000";
      if (!pNode.chapters.has(cKey)) pNode.chapters.set(cKey, { chapterNum: item.chapterNum || 0, chapterTitle: item.chapterTitle || "فصل", items: [] });
      pNode.chapters.get(cKey).items.push(item);
    }

    const sortedParts = [...tree.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    if (!sortedParts.length) {
      return `
        <div class="card empty-state">
          <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
          <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
            ${allChunks.length ? "موردی پیدا نشد" : "هنوز نکته‌ای اینجا ذخیره نشده است"}
          </div>
          <small>${isPracticeCat ? "در بخش McGee روی هر جمله مهم دو بار کلیک یا لمس کنید." : "در درسنامه جامع، میکرودرسنامه یا پاسخنامه تست روی هر جمله دو بار کلیک یا لمس کنید."}</small>
        </div>
      `;
    }

    return sortedParts.map(([pId, pNode]) => {
      const sortedChs = [...pNode.chapters.entries()].sort((a, b) => a[1].chapterNum - b[1].chapterNum);
      return `
        <section class="saved-tree-part">
          <div class="saved-part-head">
            <img class="inline-sys-ico" src="${pNode.isCourse ? SECTION_ART.psychiatry : (PART_WEB_ICONS[pId] || "icons/systems/intro.webp")}" alt="" width="22" height="22" />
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
                  : `data-jump-chunk-mid="${escapeHtml(it.microId || "")}" data-jump-chunk-sidx="${it.slideIdx || 0}"`;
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
      return `
        <div class="card empty-state">
          <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
          <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
            ${Object.keys(state.profile.savedQuestions || {}).length ? "تستی پیدا نشد" : "هنوز تستی نشان‌دار نشده است"}
          </div>
          <small>در بخش تست روی آیکون نشانک بزنید تا اینجا ذخیره شود.</small>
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
            <button type="button" class="pill-sm" data-open-saved-q="${escapeHtml(it.course_id || "psychiatry")}|${escapeHtml(it.q_id)}" style="color:var(--accent-text);">حل در تست</button>
            <button type="button" class="pill-sm" data-del-saved-q="${escapeHtml(it.q_id)}" style="color:var(--err-text);">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("trash")}</span>
              <span>حذف</span>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderSavedVault() {
    const q = state.savedSearch.trim().toLowerCase();

    if (!state.savedCategory) {
      const catTiles = [
        { key: "lessons", title: "درسنامه", art: SECTION_ART.comprehensive },
        { key: "tests", title: "تست", art: SECTION_ART.quiz },
        { key: "practice", title: "فراتر از پزشکی", art: SECTION_ART.practice }
      ];
      return `
        <div class="breadcrumb-row">
          <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
          <span>/</span>
          <span class="crumb-current">هایلایت</span>
        </div>

        <div class="view-header-bar">
          <div class="view-header-start">
            <button type="button" class="btn btn-sm" id="btnGoHubTop">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
              <span>بازگشت</span>
            </button>
            <h1 class="view-title">هایلایت</h1>
          </div>
        </div>

        <section class="vault-cat-grid" aria-label="دسته‌های هایلایت">
          ${catTiles.map((t) => `
            <button type="button" class="hub-sq-tile" data-vault-cat="${t.key}">
              <span class="hub-sq-art">
                <img src="${t.art}" alt="" width="112" height="112" />
              </span>
              <span class="hub-sq-title">${t.title}</span>
            </button>
          `).join("")}
        </section>
      `;
    }

    const catTitle = state.savedCategory === "tests" ? "تست" : (state.savedCategory === "practice" ? "فراتر از پزشکی" : "درسنامه");
    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <button type="button" class="crumb-btn" id="btnBackVaultCats">هایلایت</button>
        <span>/</span>
        <span class="crumb-current">${catTitle}</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnBackVaultCatsTop">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
            <span>بازگشت</span>
          </button>
          <h1 class="view-title">هایلایت · ${catTitle}</h1>
        </div>
        <div style="flex:1;max-width:300px;">
          <label class="sr-only" for="savedSearchInput">جستجو در هایلایت</label>
          <input class="search-input" id="savedSearchInput" placeholder="جستجو در ذخیره‌ها" value="${escapeHtml(state.savedSearch)}" />
        </div>
      </div>

      <div id="savedVaultContainer">
        ${state.savedCategory === "tests" ? renderSavedQuestionsInner(q) : renderSavedTreeInner(q, state.savedCategory)}
      </div>
    `;
  }

  /* Event Binders */
  function bindLoginEvents() {
    document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
      tab.onclick = () => {
        const inp = document.getElementById("loginCodeInput");
        if (inp) state.authDraftUser = inp.value;
        state.authMode = tab.dataset.authMode;
        state.authError = "";
        render(false, false);
      };
    });

    const form = document.getElementById("authForm");
    if (!form) return;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const code = document.getElementById("loginCodeInput").value.trim();
      state.authDraftUser = code;
      const pass = document.getElementById("loginPassInput").value;
      const confEl = document.getElementById("loginPassConfirmInput");
      const btn = document.getElementById("btnLoginSubmit");

      if (!code || code.length < 2) { state.authError = "نام کاربری حداقل باید ۲ کاراکتر باشد."; render(false, false); return; }
      if (!pass || pass.length < 4) { state.authError = "رمز عبور حداقل باید ۴ کاراکتر باشد."; render(false, false); return; }
      if (state.authMode === "register" && confEl && pass !== confEl.value) {
        state.authError = "تکرار رمز عبور یکسان نیست.";
        render(false, false);
        return;
      }

      btn.disabled = true;
      btn.textContent = "در حال بررسی...";
      state.authError = "";

      try {
        let remoteRow = null;
        const cfg = getSupabaseConfig();
        if (cfg.enabled && navigator.onLine !== false) {
          remoteRow = await supabaseFetchProfile(code);
        }

        const localP = await loadLocalProfile(code);
        const existing = remoteRow && remoteRow.data ? mergeProfiles(localP, remoteRow.data) : localP;
        const hasRemote = Boolean(remoteRow && remoteRow.data);

        if (state.authMode === "register") {
          if (hasRemote && existing.pwHash) {
            state.authError = "این نام کاربری قبلاً ثبت شده است. از تب ورود استفاده کنید.";
            render(false, false);
            return;
          }
          const salt = randomSaltHex();
          existing.pwSalt = salt;
          existing.pwHash = await hashPassword(pass, salt);
          existing.updatedAt = new Date().toISOString();
          await saveLocalOnly(existing);
          if (cfg.enabled && navigator.onLine !== false) {
            await supabaseUpsertProfile(existing, false);
          }
        } else {
          if (existing.pwHash && existing.pwSalt) {
            const candidate = await hashPassword(pass, existing.pwSalt);
            if (candidate !== existing.pwHash) {
              state.authError = "رمز عبور نادرست است.";
              render(false, false);
              return;
            }
          } else if (hasRemote || Object.keys(existing.completed || {}).length || Object.keys(existing.savedChunks || {}).length) {
            // Upgrade legacy passwordless account smoothly on first sign-in with password
            const salt = randomSaltHex();
            existing.pwSalt = salt;
            existing.pwHash = await hashPassword(pass, salt);
            existing.updatedAt = new Date().toISOString();
            await saveLocalOnly(existing);
            if (cfg.enabled && navigator.onLine !== false) {
              await supabaseUpsertProfile(existing, false);
            }
            showToast("رمز عبور روی حساب شما ثبت شد");
          } else {
            state.authError = "حسابی با این نام کاربری پیدا نشد. از تب ساخت حساب اقدام کنید.";
            render(false, false);
            return;
          }
        }

        state.userCode = code;
        state.authDraftUser = "";
        state.isAuthenticated = true;
        state.openPartsInitialized = false;
        state.profile = existing;
        localStorage.setItem(ACTIVE_USER_KEY, code);
        if (remoteRow?.updated_at) lastKnownRemoteUpdatedAt = remoteRow.updated_at;
        syncState = cfg.enabled ? "synced" : "local";
        await Promise.all([fetchIndex(), ensureAllCourseIndexes()]);
        state.view = "hub";
        render(true, true);
      } catch (_) {
        state.authError = "خطا در اتصال به سرور. اتصال اینترنت را بررسی کنید.";
        render(false, false);
      }
    };
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) {
      btnRes.onclick = () => {
        const cont = getContinueTarget();
        if (cont.isCourse) openCourseUnit(cont.courseId, cont.unitId, cont.lessonMode, cont.microIndex, cont.slideIdx, true);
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
          state.quizChapterId = null;
        } else if (sec === "comprehensive" || sec === "micro") {
          await ensureAllCourseIndexes();
          state.selectedCourseId = null;
        }
        state.view = sec;
        render(true, true);
      };
    });
  }

  function bindLearningHubEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    document.querySelectorAll("[data-open-learn]").forEach((btn) => {
      btn.onclick = async () => {
        await ensureAllCourseIndexes();
        state.selectedCourseId = null;
        state.view = btn.dataset.openLearn;
        render(true, true);
      };
    });
  }

  function bindProfileViewEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    const openModalBtn = document.getElementById("btnProfileSettingsModal");
    if (openModalBtn) openModalBtn.onclick = openSettingsModal;

    const btnSync = document.getElementById("btnProfSync");
    if (btnSync) {
      btnSync.onclick = async () => {
        if (pushDirty) await pushProfileNow(false);
        await pullAndMerge(true, false);
        render(false, false);
      };
    }
    const btnOut = document.getElementById("btnProfLogout");
    if (btnOut) btnOut.onclick = () => document.getElementById("btnLogout").click();

    document.querySelectorAll("[data-prof-theme]").forEach((b) => {
      b.onclick = () => {
        const target = b.dataset.profTheme === "dark" ? document.getElementById("setThemeDark") : document.getElementById("setThemeLight");
        if (target) target.click();
        render(false, false);
      };
    });
    document.querySelectorAll("[data-prof-size]").forEach((b) => {
      b.onclick = () => {
        const sz = b.dataset.profSize;
        state.bookSize = sz;
        localStorage.setItem(BOOK_SIZE_KEY, sz);
        document.documentElement.style.setProperty("--book-size", sz);
        syncSettingsUI();
        render(false, false);
      };
    });
    const btnExp = document.getElementById("btnProfExport");
    if (btnExp) btnExp.onclick = () => document.getElementById("btnExportBackup").click();
    const inpImp = document.getElementById("inputProfImport");
    if (inpImp) {
      inpImp.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const hiddenImp = document.getElementById("inputImportBackup");
        if (hiddenImp) {
          const dt = new DataTransfer();
          dt.items.add(file);
          hiddenImp.files = dt.files;
          hiddenImp.dispatchEvent(new Event("change"));
        }
      };
    }
    const btnInst = document.getElementById("btnProfInstall");
    if (btnInst) btnInst.onclick = triggerInstallPrompt;
  }

  function bindPracticeHubEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    document.querySelectorAll("[data-open-practice]").forEach((card) => {
      card.onclick = () => { state.view = "roadmap"; render(true, true); };
    });
  }

  function bindCourseLibraryEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    ["btnBackCourseSubjects", "btnBackCourseSubjectsTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.selectedCourseId = null; render(true, true); };
    });
    document.querySelectorAll("[data-select-course]").forEach((card) => {
      card.onclick = async () => {
        const cId = card.dataset.selectCourse;
        await fetchCourseChapter(cId, "ch_001");
        state.selectedCourseId = cId;
        state.expandedUnitId = "ch_001";
        render(true, true);
      };
    });
    document.querySelectorAll("[data-expand-unit]").forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.dataset.expandUnit;
        if (state.expandedUnitId === uid) {
          state.expandedUnitId = null;
        } else {
          if (state.selectedCourseId) await fetchCourseChapter(state.selectedCourseId, uid);
          state.expandedUnitId = uid;
        }
        render(false, false);
      };
    });
    document.querySelectorAll("[data-switch-mode]").forEach((btn) => {
      btn.onclick = () => { state.view = btn.dataset.switchMode; render(false, true); };
    });
    document.querySelectorAll("[data-open-unit]").forEach((btn) => {
      btn.onclick = () => {
        const [courseId, unitId, mode, mIdx] = btn.dataset.openUnit.split("|");
        openCourseUnit(courseId, unitId, mode, Number(mIdx || 0), 0, true);
      };
    });
  }

  function bindQuizEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    ["btnBackQuizSubjects", "btnBackQuizSubjectsTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.selectedQuizCourseId = null; state.quizMode = null; state.quizChapterId = null; render(true, true); };
    });
    ["btnBackQuizModes", "btnBackQuizModesTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.quizMode = null; state.quizChapterId = null; state.quizIndex = 0; render(true, true); };
    });
    const backQCh = document.getElementById("btnBackQuizChapters");
    if (backQCh) backQCh.onclick = () => { state.quizChapterId = null; state.quizIndex = 0; render(true, true); };

    document.querySelectorAll("[data-select-quiz-course]").forEach((card) => {
      card.onclick = async () => {
        const cId = card.dataset.selectQuizCourse;
        await fetchCourseQuestions(cId);
        state.selectedQuizCourseId = cId;
        state.quizMode = null;
        state.quizChapterId = null;
        render(true, true);
      };
    });

    document.querySelectorAll("[data-pick-qmode]").forEach((card) => {
      card.onclick = async () => {
        const mode = card.dataset.pickQmode;
        const qBundle = await fetchCourseQuestions(state.selectedQuizCourseId);
        state.quizMode = mode;
        state.quizChapterId = null;
        state.quizIndex = 0;
        if (mode === "mixed" && qBundle) state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        render(true, true);
      };
    });

    document.querySelectorAll("[data-pick-qch]").forEach((card) => {
      card.onclick = () => {
        state.quizChapterId = card.dataset.pickQch;
        state.quizIndex = 0;
        render(true, true);
      };
    });

    if (!state.selectedQuizCourseId || !state.quizMode || (state.quizMode === "chapter" && !state.quizChapterId)) return;

    const qBundle = state.courseQuestionsCache.get(state.selectedQuizCourseId);
    const list = getActiveQuizQuestions(qBundle);
    const currentQ = list[state.quizIndex];

    const reshuffleBtn = document.getElementById("btnReshuffleQuiz");
    if (reshuffleBtn && qBundle) {
      reshuffleBtn.onclick = () => {
        state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        state.quizIndex = 0;
        state.quizPalettePage = 0;
        state.quizCurrentPick = null;
        render(false, true);
      };
    }

    const palToggle = document.getElementById("btnToggleQuizPalette");
    if (palToggle) {
      palToggle.onclick = () => {
        state.quizPaletteOpen = !state.quizPaletteOpen;
        if (state.quizPaletteOpen) state.quizPalettePage = Math.floor(state.quizIndex / 20);
        render(false, false);
      };
    }
    const palClose = document.getElementById("btnCloseQuizPalette");
    if (palClose) palClose.onclick = () => { state.quizPaletteOpen = false; render(false, false); };

    const palPrev = document.getElementById("btnPalettePrev");
    const palNext = document.getElementById("btnPaletteNext");
    if (palPrev) palPrev.onclick = () => { if (state.quizPalettePage > 0) { state.quizPalettePage--; render(false, false); } };
    if (palNext) palNext.onclick = () => { state.quizPalettePage++; render(false, false); };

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
          render(true, true);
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
        render(true, true);
      };
    });

    const toggleMeta = document.getElementById("btnToggleQuizMeta");
    if (toggleMeta) {
      toggleMeta.onclick = () => {
        state.quizShowMeta = !state.quizShowMeta;
        render(false, false);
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
        touchStreak();
        if (firstCorrect) {
          state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
          showToast(`+${PUZZLES_COMPLETE} امتیاز`);
        }
        await saveAndSync(state.profile);
        render(false, false);
      };
    });

    // Double-click / double-tap highlight inside Quiz Explanation -> saves snippet into Lessons Vault (NOT bookmarking the question!)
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
        }
        await saveAndSync(state.profile);
      };
      expEl.ondblclick = (e) => {
        const chunkEl = e.target.closest(".info-chunk");
        if (chunkEl) saveExpChunk(chunkEl);
      };
      let lt = 0; let lc = "";
      expEl.addEventListener("touchend", (e) => {
        const chunkEl = e.target.closest(".info-chunk");
        if (!chunkEl) return;
        const now = Date.now(); const cid = chunkEl.dataset.chunkId;
        if (cid === lc && now - lt < 340) { e.preventDefault(); lt = 0; lc = ""; saveExpChunk(chunkEl); }
        else { lt = now; lc = cid; }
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
    if (prevBtn) prevBtn.onclick = () => { if (state.quizIndex > 0) { state.quizIndex--; state.quizCurrentPick = null; render(true, true); } };
    if (nextBtn) nextBtn.onclick = () => { if (state.quizIndex < list.length - 1) { state.quizIndex++; state.quizCurrentPick = null; render(true, true); } };
  }

  function bindRoadmapPartsListeners() {
    const container = document.getElementById("roadmapPartsContainer");
    if (!container) return;
    container.querySelectorAll("[data-toggle-part]").forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.dataset.togglePart;
        if (state.openParts.has(pid)) state.openParts.delete(pid);
        else state.openParts.add(pid);
        container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی پیدا نشد.</div>`;
        bindRoadmapPartsListeners();
      };
    });
    container.querySelectorAll("[data-open-ch]").forEach((el) => {
      el.onclick = () => openChapter(el.dataset.openCh, 0, 0, true);
    });
  }

  function bindRoadmapEvents() {
    const btnHub = document.getElementById("btnGoHub");
    if (btnHub) btnHub.onclick = () => { state.view = "hub"; render(true, true); };
    ["btnBackPractice", "btnBackPracticeTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "practice"; render(true, true); };
    });
    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = () => {
        state.searchQuery = search.value;
        const container = document.getElementById("roadmapPartsContainer");
        if (container) {
          container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی پیدا نشد.</div>`;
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
          container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی پیدا نشد.</div>`;
          bindRoadmapPartsListeners();
        }
      };
    });
    bindRoadmapPartsListeners();
  }

  function bindReaderEvents() {
    document.getElementById("btnBackHub").onclick = () => { state.view = "hub"; render(true, true); };
    const backRm = document.getElementById("btnBackRoadmap");
    if (backRm) backRm.onclick = () => { state.view = "roadmap"; render(true, true); };
    const backCourse = document.getElementById("btnBackCourseList");
    if (backCourse) {
      backCourse.onclick = () => {
        state.selectedCourseId = state.activeCourseId;
        state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
        render(true, true);
      };
    }
    const switchMode = document.getElementById("btnSwitchReaderMode");
    if (switchMode) {
      switchMode.onclick = () => {
        const nextMode = state.activeLessonMode === "micro" ? "comprehensive" : "micro";
        openCourseUnit(state.activeCourseId, state.activeChapter.unit_id, nextMode, state.activeMicroIndex, 0, true);
      };
    }

    const toggleStepperBtn = document.getElementById("btnToggleStepper");
    if (toggleStepperBtn && window.innerWidth <= 1024) {
      toggleStepperBtn.onclick = () => { state.mobileStepperOpen = !state.mobileStepperOpen; render(false, false); };
    }
    document.querySelectorAll("[data-step-idx]").forEach((btn) => {
      btn.onclick = () => {
        if (window.innerWidth <= 1024) state.mobileStepperOpen = false;
        setActiveMicro(Number(btn.dataset.stepIdx), 0);
        saveAndSync(state.profile);
        render(true, true);
      };
    });
    document.querySelectorAll("[data-jump-slide]").forEach((dot) => {
      dot.onclick = () => {
        state.activeSlideIndex = Number(dot.dataset.jumpSlide);
        setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
        saveAndSync(state.profile);
        render(true, false);
      };
    });
    document.getElementById("btnToggleFullMicro").onclick = () => {
      state.lastSlideDir = "";
      state.showFullMicro = !state.showFullMicro;
      render(false, false);
    };
    document.querySelectorAll("#lessonBody img[data-zoom]").forEach((img) => {
      img.onclick = () => {
        document.getElementById("imgModalTarget").src = img.dataset.zoom;
        document.getElementById("imgModal").classList.add("open");
      };
    });

    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    document.getElementById("btnOpenNote").onclick = () => {
      document.getElementById("noteModalSubtitle").textContent = `فصل ${ch.number} · ${cleanTitle(micro.title)}`;
      document.getElementById("modalNoteInput").value = state.profile.notes?.[micro.id] || "";
      document.getElementById("noteModal").classList.add("open");
    };
    const btnRefs = document.getElementById("btnOpenRefs");
    if (btnRefs) {
      btnRefs.onclick = () => {
        document.getElementById("refsModalBody").innerHTML = renderMarkdown(ch.references_md);
        document.getElementById("refsModal").classList.add("open");
      };
    }

    // Lock selection/copy/right-click & allow only double-click / double-tap highlight
    const lessonBody = document.getElementById("lessonBody");
    if (lessonBody) {
      const toggleChunkHighlight = async (chunkEl) => {
        if (!chunkEl) return;
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();
        const cid = chunkEl.dataset.chunkId;
        const cText = chunkEl.dataset.chunkText || chunkEl.textContent.trim();
        if (state.profile.savedChunks[cid]) {
          delete state.profile.savedChunks[cid];
          state.profile.deletedChunks[cid] = Date.now();
          chunkEl.classList.remove("saved");
        } else {
          delete state.profile.deletedChunks[cid];
          state.profile.savedChunks[cid] = {
            id: cid,
            text: cText,
            sourceType: state.activeSourceType,
            courseId: ch.courseId || null,
            unitId: ch.unit_id || null,
            lessonMode: ch.lessonMode || null,
            rawLessonId: micro.raw_lesson_id || null,
            partId: ch.part_id,
            partTitle: ch.part_title_fa || ch.part_title,
            chapterId: ch.id,
            chapterNum: ch.number,
            chapterTitle: ch.title_fa || ch.title,
            microId: micro.id,
            microTitle: micro.title,
            slideIdx: state.activeSlideIndex,
            savedAt: Date.now()
          };
          chunkEl.classList.add("saved");
        }
        await saveAndSync(state.profile);
      };

      ["copy", "cut", "contextmenu", "selectstart"].forEach((evt) => {
        lessonBody.addEventListener(evt, (e) => e.preventDefault());
      });
      lessonBody.ondblclick = (e) => {
        const chunkEl = e.target.closest(".info-chunk");
        if (chunkEl) toggleChunkHighlight(chunkEl);
      };
      let lastTapTime = 0;
      let lastTapCid = "";
      lessonBody.addEventListener("touchend", (e) => {
        const chunkEl = e.target.closest(".info-chunk");
        if (!chunkEl) return;
        const now = Date.now();
        const cid = chunkEl.dataset.chunkId;
        if (cid === lastTapCid && now - lastTapTime < 340) {
          e.preventDefault();
          lastTapTime = 0;
          lastTapCid = "";
          toggleChunkHighlight(chunkEl);
        } else {
          lastTapTime = now;
          lastTapCid = cid;
        }
      }, { passive: false });
    }

    document.getElementById("btnSlidePrev").onclick = () => {
      if (!state.showFullMicro && state.activeSlideIndex > 0) {
        state.lastSlideDir = "prev";
        state.activeSlideIndex--;
        setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
        saveAndSync(state.profile);
        render(false, false);
      } else if (state.activeMicroIndex > 0) {
        state.lastSlideDir = "prev";
        setActiveMicro(state.activeMicroIndex - 1, 0);
        saveAndSync(state.profile);
        render(true, true);
      }
    };
    const btnSlideNext = document.getElementById("btnSlideNext");
    if (btnSlideNext) {
      btnSlideNext.onclick = () => {
        if (state.activeSlideIndex < state.activeSlides.length - 1) {
          state.lastSlideDir = "next";
          state.activeSlideIndex++;
          setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
          saveAndSync(state.profile);
          render(false, false);
        }
      };
    }

    const advanceToNextLesson = async () => {
      if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
        setActiveMicro(state.activeMicroIndex + 1, 0);
        await saveAndSync(state.profile);
        render(true, true);
      } else if (state.activeSourceType === "course") {
        state.selectedCourseId = state.activeCourseId;
        state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
        render(true, true);
      } else {
        const nextChId = findNextChapterId(ch.id);
        if (nextChId) await openChapter(nextChId, 0, 0, true);
        else { state.view = "roadmap"; render(true, true); }
      }
    };

    const btnComplete = document.getElementById("btnCompleteMicro");
    if (btnComplete) {
      btnComplete.onclick = async () => {
        touchStreak();
        if (!state.profile.completed[micro.id]) {
          state.profile.completed[micro.id] = Date.now();
          state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
          showToast(`+${PUZZLES_COMPLETE} امتیاز`);
        }
        if (ch.micro_lessons.every((m) => state.profile.completed[m.id])) spawnConfetti();
        await advanceToNextLesson();
      };
    }
    const btnNextLesson = document.getElementById("btnNextLesson");
    if (btnNextLesson) btnNextLesson.onclick = advanceToNextLesson;
  }

  function bindSavedVaultListeners() {
    const container = document.getElementById("savedVaultContainer");
    if (!container) return;
    container.querySelectorAll("[data-jump-chunk-mid]").forEach((btn) => {
      btn.onclick = () => openMicroById(btn.dataset.jumpChunkMid, Number(btn.dataset.jumpChunkSidx || 0));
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
        delete state.profile.savedChunks[cid];
        state.profile.deletedChunks[cid] = Date.now();
        await saveAndSync(state.profile);
        render(false, false);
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
        state.quizChapterId = null;
        state.quizCurrentPick = null;
        state.quizIndex = Math.max(0, ordList.indexOf(qId));
        state.view = "quiz";
        render(true, true);
      };
    });
    container.querySelectorAll("[data-del-saved-q]").forEach((btn) => {
      btn.onclick = async () => {
        const qid = btn.dataset.delSavedQ;
        delete state.profile.savedQuestions[qid];
        state.profile.deletedQuestions[qid] = Date.now();
        await saveAndSync(state.profile);
        render(false, false);
      };
    });
  }

  function bindSavedEvents() {
    ["btnGoHub", "btnGoHubTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.view = "hub"; render(true, true); };
    });
    ["btnBackVaultCats", "btnBackVaultCatsTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => { state.savedCategory = null; state.savedSearch = ""; render(true, true); };
    });
    document.querySelectorAll("[data-vault-cat]").forEach((tile) => {
      tile.onclick = () => {
        state.savedCategory = tile.dataset.vaultCat;
        state.savedSearch = "";
        render(true, true);
      };
    });
    const sIn = document.getElementById("savedSearchInput");
    if (sIn) {
      sIn.oninput = () => {
        state.savedSearch = sIn.value;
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

  /* Settings, Search, Modals & Boot */
  async function triggerInstallPrompt() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") { deferredInstallPrompt = null; updateChrome(); }
  }

  function syncSettingsUI() {
    const isDark = document.body.classList.contains("theme-dark");
    const dBtn = document.getElementById("setThemeDark");
    const lBtn = document.getElementById("setThemeLight");
    if (dBtn) dBtn.classList.toggle("active", isDark);
    if (lBtn) lBtn.classList.toggle("active", !isDark);
    document.querySelectorAll("#settingsModal [data-font-size]").forEach((b) => {
      b.classList.toggle("active", b.dataset.fontSize === state.bookSize);
    });
  }

  function openSettingsModal() {
    const modal = document.getElementById("settingsModal");
    document.getElementById("modalActiveCode").textContent = state.profile.code;
    document.getElementById("modalPuzzles").textContent = state.profile.puzzles || 0;
    document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed || {}).length;
    const savedTotal = Object.keys(state.profile.savedChunks || {}).length + Object.keys(state.profile.savedQuestions || {}).length;
    document.getElementById("modalSavedChunks").textContent = savedTotal;
    document.getElementById("modalMinutes").textContent = `${state.profile.totalMinutes || 0}min`;
    document.getElementById("modalSyncStatus").textContent =
      syncState === "synced" ? "همگام" : (syncState === "syncing" ? "در حال ذخیره" : (syncState === "error" ? "خطای اتصال" : "آفلاین / محلی"));
    syncSettingsUI();
    modal.classList.add("open");
  }

  function closeAllModals() {
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
  }

  async function init() {
    hydrateStaticIcons();
    document.documentElement.style.setProperty("--book-size", state.bookSize);
    if (localStorage.getItem(THEME_KEY) === "dark") document.body.classList.add("theme-dark");

    const applyTheme = (mode) => {
      const isDark = mode === "dark";
      document.documentElement.classList.add("theme-switching");
      document.body.classList.toggle("theme-dark", isDark);
      localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", isDark ? "#151514" : "#f6f4ef");
      syncSettingsUI();
      updateChrome();
      requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching")));
    };
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.onclick = () => applyTheme(btn.dataset.themeChoice);
    });
    const btnThemeToggle = document.getElementById("btnThemeToggle");
    if (btnThemeToggle) {
      btnThemeToggle.onclick = () => {
        applyTheme(document.body.classList.contains("theme-dark") ? "light" : "dark");
        if (state.view === "profile") render(false, false);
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
          render(false, false);
        } else if (state.view === "quiz") {
          render(false, false);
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
          state.quizChapterId = null;
        }
        state.view = dest;
        render(true, true);
      };
    });
    document.getElementById("railLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; render(true, true); } };
    document.getElementById("mobileLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; render(true, true); } };
    document.getElementById("btnTimer").onclick = toggleTimer;

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateChrome();
    });
    document.getElementById("railInstallBtn").onclick = triggerInstallPrompt;
    document.getElementById("btnInstallFromModal").onclick = triggerInstallPrompt;

    const railSettingsBtn = document.getElementById("railSettingsBtn");
    if (railSettingsBtn) railSettingsBtn.onclick = openSettingsModal;
    const mobileSettingsBtn = document.getElementById("mobileSettingsBtn");
    if (mobileSettingsBtn) mobileSettingsBtn.onclick = openSettingsModal;
    const settingsModal = document.getElementById("settingsModal");
    document.getElementById("btnCloseSettingsModal").onclick = () => settingsModal.classList.remove("open");
    settingsModal.onclick = (e) => { if (e.target === settingsModal) settingsModal.classList.remove("open"); };

    document.getElementById("btnSyncNow").onclick = async () => {
      if (pushDirty) await pushProfileNow(false);
      await pullAndMerge(true, false);
      openSettingsModal();
    };

    document.getElementById("btnLogout").onclick = () => {
      localStorage.removeItem(ACTIVE_USER_KEY);
      lastKnownRemoteUpdatedAt = "";
      state.isAuthenticated = false;
      state.authError = "";
      state.authMode = "login";
      state.openPartsInitialized = false;
      state.activeChapter = null;
      state.timerSecondsBuf = 0;
      state.view = "login";
      settingsModal.classList.remove("open");
      render(true, true);
    };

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
        render(true, true);
      } catch (_) {
        showToast("فایل بکاپ نامعتبر است");
      }
    };

    const noteModal = document.getElementById("noteModal");
    document.getElementById("btnCloseNoteModal").onclick = () => noteModal.classList.remove("open");
    noteModal.onclick = (e) => { if (e.target === noteModal) noteModal.classList.remove("open"); };
    document.getElementById("btnSaveNoteModal").onclick = async () => {
      if (state.activeChapter) {
        const micro = state.activeChapter.micro_lessons[state.activeMicroIndex];
        state.profile.notes[micro.id] = document.getElementById("modalNoteInput").value;
        await saveAndSync(state.profile);
      }
      noteModal.classList.remove("open");
      render(false, false);
    };

    const refsModal = document.getElementById("refsModal");
    document.getElementById("btnCloseRefsModal").onclick = () => refsModal.classList.remove("open");
    refsModal.onclick = (e) => { if (e.target === refsModal) refsModal.classList.remove("open"); };

    const searchModal = document.getElementById("searchModal");
    const openSearchModal = async () => {
      if (!state.isAuthenticated) return;
      await fetchCourseChapter("psychiatry", "ch_001").catch(() => {});
      searchModal.classList.add("open");
      document.getElementById("globalSearchInput").focus();
    };
    document.getElementById("railSearchBtn").onclick = openSearchModal;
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

    window.addEventListener("popstate", () => applyHashRoute(location.hash));
    document.addEventListener("visibilitychange", () => {
      if (!state.isAuthenticated) return;
      if (document.visibilityState === "hidden" && pushDirty) schedulePush(true, true);
      else if (document.visibilityState === "visible") pullAndMerge(false, true);
    });
    window.addEventListener("pagehide", () => {
      if (state.isAuthenticated && state.profile && pushDirty) pushProfileNow(true);
    });
    window.addEventListener("online", () => {
      if (!state.isAuthenticated) return;
      if (pushDirty) pushProfileNow(false);
      pullAndMerge(true, true);
    });

    startStudyTicker();

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    if (state.isAuthenticated && state.userCode) {
      state.profile = await loadLocalProfile(state.userCode);
      await Promise.all([fetchIndex(), ensureAllCourseIndexes()]);
      await applyHashRoute(location.hash);
      await pullAndMerge(true, true);
    } else {
      state.view = "login";
      render(true, true);
    }
  }

  init().catch((err) => {
    document.getElementById("appRoot").innerHTML = `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}</div>`;
  });
})();
