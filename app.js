/* Elite MD — 5-Section Study Workspace, 3-Order Quiz Engine, Amorphous Roadmap & Auto Cloud Sync */
(() => {
  "use strict";

  const PUZZLES_COMPLETE = 10;
  const ACTIVE_USER_KEY = "sh_active_user";
  const OPT_KEYS_FA = ["الف", "ب", "ج", "د"];
  let deferredInstallPrompt = null;

  /* Registry of Content Factory synced courses */
  const AVAILABLE_COURSES = [
    {
      id: "psychiatry",
      titleFa: "روانپزشکی",
      titleEn: "Psychiatry",
      iconKey: "subjectPsychiatry",
      indexUrl: "data/courses/psychiatry/course_index.json",
      questionsUrl: "data/courses/psychiatry/questions.json",
      chapterUrl: (unitId) => `data/courses/psychiatry/chapters/${unitId}.json`,
      accent: "oklch(0.74 0.11 182)"
    }
  ];

  /* Registry of Beyond-Medicine / Practice clinical books */
  const PRACTICE_RESOURCES = [
    {
      id: "mcgee",
      titleFa: "McGee",
      titleEn: "Evidence-Based Physical Diagnosis",
      iconKey: "resourceMcGee",
      accent: "var(--emerald-bright)"
    }
  ];

  function cleanTitle(str) {
    return String(str || "")
      .replace(/`/g, "")
      .replace(/أمیکس/g, "اومیکس")
      .replace(/ك/g, "ک")
      .replace(/ي/g, "ی")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  const Ico = (name) => (window.SH_ICONS ? window.SH_ICONS.get(name) : "");

  function hasPersian(str) {
    return /[\u0600-\u06FF]/.test(String(str || ""));
  }

  function getActiveLogoSrc() {
    return localStorage.getItem("sh_custom_logo") || "icons/logo-96.png";
  }

  function estimateMinutes(wordCount) {
    const wc = Number(wordCount) || 0;
    return Math.max(1, Math.round(wc / 170));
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

  /* ---------------- Supabase Config & Non-Blocking Auto Cloud Sync ---------------- */
  function getSupabaseConfig() {
    const cleanBase = (u) => (u || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
    const lsUrl = cleanBase(localStorage.getItem("sh_supabase_url"));
    const lsKey = (localStorage.getItem("sh_supabase_key") || "").trim();
    const fileCfg = window.SH_SUPABASE_CONFIG || {};
    const url = lsUrl || cleanBase(fileCfg.url);
    const anonKey = lsKey || (fileCfg.anonKey || "").trim();
    return { url, anonKey, enabled: Boolean(url && anonKey) };
  }

  function supabaseHeaders(anonKey, extra = {}) {
    const h = { apikey: anonKey, ...extra };
    if (!anonKey.startsWith("sb_publishable_")) {
      h.Authorization = `Bearer ${anonKey}`;
    }
    return h;
  }

  let syncState = "local";
  let lastKnownRemoteUpdatedAt = "";
  let syncInFlight = false;
  let pushRunning = false;
  let pushDirty = false;
  let lastLocalMutationAt = 0;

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
    const opts = {
      method: "POST",
      headers: supabaseHeaders(cfg.anonKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      }),
      body: JSON.stringify(body)
    };
    if (useKeepalive) opts.keepalive = true;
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
      const delAt = mergedDeleted[cid] || 0;
      if ((chunk.savedAt || 0) > delAt) mergedChunks[cid] = chunk;
    }

    const mergedDelQ = { ...(localP.deletedQuestions || {}), ...(remoteP.deletedQuestions || {}) };
    const rawSavedQ = { ...(localP.savedQuestions || {}), ...(remoteP.savedQuestions || {}) };
    const mergedSavedQ = {};
    for (const [qid, item] of Object.entries(rawSavedQ)) {
      const delAt = mergedDelQ[qid] || 0;
      if ((item.savedAt || 0) > delAt) mergedSavedQ[qid] = item;
    }

    const mergedQuizAns = { ...(localP.quizAnswers || {}) };
    for (const [qid, ans] of Object.entries(remoteP.quizAnswers || {})) {
      const localAns = mergedQuizAns[qid];
      if (!localAns || (ans.answeredAt || 0) > (localAns.answeredAt || 0)) {
        mergedQuizAns[qid] = ans;
      }
    }

    const mergedNotes = remoteTime >= localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };

    const mergedBookmarks = { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) };
    const mergedSlideProg = { ...(localP.slideProgress || {}) };
    for (const [mid, val] of Object.entries(remoteP.slideProgress || {})) {
      mergedSlideProg[mid] = Math.max(mergedSlideProg[mid] || 0, Number(val) || 0);
    }

    const correctQuizCount = Object.values(mergedQuizAns).filter((a) => a && a.correctEver).length;
    const minPuzzles = (Object.keys(mergedCompleted).length + correctQuizCount) * PUZZLES_COMPLETE;

    return {
      ...newer,
      code: localP.code,
      displayName: newer.displayName || localP.displayName || localP.code,
      puzzles: Math.max(localP.puzzles || 0, remoteP.puzzles || 0, minPuzzles),
      completed: mergedCompleted,
      savedChunks: mergedChunks,
      deletedChunks: mergedDeleted,
      savedQuestions: mergedSavedQ,
      deletedQuestions: mergedDelQ,
      quizAnswers: mergedQuizAns,
      notes: mergedNotes,
      bookmarks: mergedBookmarks,
      slideProgress: mergedSlideProg,
      tourDone: Boolean(localP.tourDone || remoteP.tourDone),
      totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
      streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
      updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
    };
  }

  async function pullAndMerge(forceFull = false, quiet = true) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile || syncInFlight) return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      syncState = "local";
      updateChrome();
      return false;
    }
    if (pushRunning) return false;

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
          t: p.tourDone,
          n: p.notes,
          lp: p.lastPosition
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

  /* ---------------- IndexedDB + LocalStorage Persistence ---------------- */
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
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "code" });
        }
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
      puzzles: 0,
      completed: {},
      bookmarks: {},
      notes: {},
      savedChunks: {},
      deletedChunks: {},
      savedQuestions: {},
      deletedQuestions: {},
      quizAnswers: {},
      slideProgress: {},
      tourDone: false,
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
    if (!p.slideProgress) p.slideProgress = {};
    if (typeof p.tourDone !== "boolean") p.tourDone = false;
    if (typeof p.totalMinutes !== "number") p.totalMinutes = 0;
    if (typeof p.puzzles !== "number") {
      p.puzzles = Object.keys(p.completed || {}).length * PUZZLES_COMPLETE;
    }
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
    try {
      localStorage.setItem(`mcgee_profile_${profile.code}`, JSON.stringify(profile));
    } catch (_) {}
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

  async function saveAndSync(profile, useKeepalive = false) {
    lastLocalMutationAt = Date.now();
    profile.updatedAt = new Date().toISOString();
    await saveLocalOnly(profile);
    pushProfileNow(useKeepalive);
  }

  /* ---------------- App State ---------------- */
  const state = {
    index: null,
    chapterCache: new Map(),
    microLookup: new Map(),
    courseIndexCache: new Map(),
    courseChapterCache: new Map(),
    courseQuestionsCache: new Map(),
    isAuthenticated: Boolean(localStorage.getItem(ACTIVE_USER_KEY)),
    userCode: localStorage.getItem(ACTIVE_USER_KEY) || "",
    profile: null,
    view: "hub", // "login" | "hub" | "comprehensive" | "micro" | "quiz" | "practice" | "roadmap" | "reader" | "saved"
    selectedCourseId: null,
    selectedQuizCourseId: null,
    searchQuery: "",
    roadmapFilter: "all",
    savedTab: "chunks", // "chunks" | "questions"
    savedSearch: "",
    revealedSavedQs: new Set(),
    openParts: new Set(),
    openPartsInitialized: false,
    // Reader state (works for both McGee & Content Factory courses)
    activeSourceType: "mcgee", // "mcgee" | "course"
    activeCourseId: null,
    activeLessonMode: "comprehensive", // "comprehensive" | "micro"
    activeChapter: null,
    activeMicroIndex: 0,
    activeSlides: [],
    activeSlideIndex: 0,
    showFullMicro: false,
    mobileStepperOpen: window.innerWidth > 1024,
    // Quiz state
    quizCourseId: "psychiatry",
    quizOrder: "exam_desc", // "exam_desc" | "syllabus" | "mixed"
    quizMixedIds: [],
    quizIndex: 0,
    // Preferences
    bookSize: localStorage.getItem("sh_book_size") || "16px",
    timerRunning: true,
    timerPausedByUser: false,
    timerSecondsBuf: 0,
    timerInterval: null,
    tourStep: 0
  };

  /* ---------------- Hash / History Router ---------------- */
  function buildCurrentHash() {
    if (!state.isAuthenticated || state.view === "login") return "#login";
    if (state.view === "reader" && state.activeChapter) {
      if (state.activeSourceType === "course" && state.activeCourseId) {
        return `#course/${state.activeCourseId}/${state.activeLessonMode}/${state.activeChapter.unit_id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
      }
      return `#reader/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    if (state.view === "quiz") {
      return state.selectedQuizCourseId
        ? `#quiz/${state.selectedQuizCourseId}/${state.quizOrder}/${state.quizIndex}`
        : "#quiz";
    }
    if (state.view === "comprehensive" || state.view === "micro") {
      return state.selectedCourseId ? `#${state.view}/${state.selectedCourseId}` : `#${state.view}`;
    }
    if (["practice", "roadmap", "saved"].includes(state.view)) return `#${state.view}`;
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
      if (parts[1]) {
        await openChapter(parts[1], Number(parts[2] || 0), Number(parts[3] || 0), false);
        return;
      }
    }
    if (clean.startsWith("course/")) {
      const parts = clean.split("/");
      const [, cId, mode, unitId, mIdx, sIdx] = parts;
      if (cId && unitId) {
        await openCourseUnit(cId, unitId, mode === "micro" ? "micro" : "comprehensive", Number(mIdx || 0), Number(sIdx || 0), false);
        return;
      }
    }
    if (clean.startsWith("quiz/")) {
      const parts = clean.split("/");
      state.selectedQuizCourseId = parts[1] || "psychiatry";
      state.quizCourseId = state.selectedQuizCourseId;
      state.quizOrder = ["exam_desc", "syllabus", "mixed"].includes(parts[2]) ? parts[2] : "exam_desc";
      state.quizIndex = Math.max(0, Number(parts[3] || 0));
      await openQuizView(state.quizCourseId, state.quizOrder, state.quizIndex, false);
      return;
    }
    if (clean === "quiz") {
      await ensureAllCourseIndexes();
      state.selectedQuizCourseId = null;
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
    if (["practice", "roadmap", "saved", "comprehensive", "micro", "hub"].includes(clean)) {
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

  /* ---------------- Helpers ---------------- */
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
    const colors = ["#2ca89e", "#c99c49", "#34b887", "#6396d4", "#d96b78"];
    for (let i = 0; i < 20; i++) {
      const p = document.createElement("div");
      p.className = "confetti-piece";
      p.style.left = `${18 + Math.random() * 64}vw`;
      p.style.top = `${16 + Math.random() * 22}vh`;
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

  /* ---------------- Smart Double-Click Information Chunker ---------------- */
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
        const parts = sent.split(/,\s+(?=(?:whereas|however|although|therefore)\s+)/i).filter(Boolean);
        refined.push(...parts);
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
    if (!enableChunks) return formatInline(rawText);
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(rawText.trim())) return formatInline(rawText);

    const chunks = splitIntoInfoChunks(rawText);
    return chunks
      .map((chunkText, cIdx) => {
        const cid = `${chunkBaseId}_c${cIdx + 1}`;
        const isSaved = Boolean(state.profile?.savedChunks?.[cid]);
        const plainPreview = chunkText.replace(/<\/?[^>]+>/g, "").replace(/\*\*|_|`/g, "");
        return `<span class="info-chunk ${isSaved ? "saved" : ""}" data-chunk-id="${cid}" data-chunk-text="${escapeHtml(plainPreview)}">${formatInline(chunkText)}</span>`;
      })
      .join(" ");
  }

  /* ---------------- Viewport-Fit Slide Splitter ---------------- */
  function stripDecorativeChapterBanner(md, isFirstMicro) {
    if (!md) return "";
    if (!isFirstMicro) return md;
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

    // Tighter mobile cap (56 words) so slides fit cleanly in 390x844 without vertical scrolling
    const maxWords = window.innerWidth <= 640 ? 56 : 96;
    const slides = [];
    let buf = [];
    let bufWords = 0;

    for (const blk of blocks) {
      const wc = blk.text.replace(/!\[[^\]]*\]\([^)]+\)/g, "").split(/\s+/).filter(Boolean).length;
      if (blk.heavy && buf.length > 0 && bufWords > 28) {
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

  /* ---------------- Markdown & Callouts Renderer ---------------- */
  function formatInline(text) {
    const tokens = [];
    const safe = text.replace(/<\/?(?:sup|sub|u|mark)\b[^>]*>/gi, (m) => {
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
          const bodyInner = bq.slice(1).join("\n");
          html.push(`<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div>${renderMarkdown(bodyInner, `${chunkPrefix}_co${++blockCounter}`, enableChunks)}</div>`);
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
        i < lines.length &&
        lines[i].trim() &&
        lines[i].trim() !== "---" &&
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

  /* ---------------- Data Loading: McGee & Content Factory Courses ---------------- */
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
    const rawList = mode === "micro"
      ? (unitData.micro_lessons || [])
      : (unitData.comprehensive_lessons || []);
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

    if (state.activeSourceType === "mcgee") {
      state.profile.lastPosition = {
        sourceType: "mcgee",
        chapterId: ch.id,
        microId: micro.id,
        slideIdx: state.activeSlideIndex
      };
    } else {
      state.profile.lastPosition = {
        sourceType: "course",
        courseId: ch.courseId,
        unitId: ch.unit_id,
        lessonMode: ch.lessonMode,
        microIndex: state.activeMicroIndex,
        microId: micro.id,
        slideIdx: state.activeSlideIndex
      };
    }
    if (!state.profile.slideProgress) state.profile.slideProgress = {};
    state.profile.slideProgress[micro.id] = Math.max(
      state.profile.slideProgress[micro.id] || 0,
      state.activeSlideIndex + 1
    );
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
    state.showFullMicro = false;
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
    state.showFullMicro = false;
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

  async function openQuizView(courseId = "psychiatry", order = "exam_desc", qIdx = 0, pushHistory = true) {
    state.selectedQuizCourseId = courseId;
    state.quizCourseId = courseId;
    state.quizOrder = order;
    const qBundle = await fetchCourseQuestions(courseId);
    if (!qBundle) { showToast("خطا در بارگذاری بانک تست"); return; }
    if (order === "mixed" && !state.quizMixedIds.length) {
      state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
    }
    const maxIdx = Math.max(0, (qBundle.questions || []).length - 1);
    state.quizIndex = Math.max(0, Math.min(qIdx, maxIdx));
    state.view = "quiz";
    render(true, pushHistory);
  }

  function findNextChapterId(currChId) {
    const allChs = state.index.parts.flatMap((p) => p.chapters);
    const idx = allChs.findIndex((c) => c.id === currChId);
    return idx >= 0 && idx + 1 < allChs.length ? allChs[idx + 1].id : null;
  }

  /* ---------------- Chrome (Right Rail in RTL, Context Header, Mobile Nav, Minute Timer) ---------------- */
  function updateChrome() {
    const rail = document.getElementById("sideRail");
    const topbar = document.getElementById("topbar");
    const mNav = document.getElementById("mobileNav");
    const root = document.getElementById("appRoot");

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
    const savedTotal = Object.keys(p.savedChunks || {}).length + Object.keys(p.savedQuestions || {}).length;
    const mCode = document.getElementById("hudUserCodeMobile");
    if (mCode) mCode.textContent = p.code;

    const dot = document.getElementById("hudSyncDot");
    const mDot = document.getElementById("mobileSyncDot");
    [dot, mDot].forEach((d) => {
      if (!d) return;
      d.className = d === dot ? `sync-dot-badge ${syncState}` : `sync-dot-inline ${syncState}`;
    });

    const elPuzzle = document.getElementById("hudPuzzleText");
    const elStreak = document.getElementById("hudStreakText");
    if (elPuzzle) elPuzzle.textContent = `${p.puzzles || 0}`;
    if (elStreak) elStreak.textContent = `${p.streak?.count || 0}`;

    const elTimer = document.getElementById("hudTimerText");
    const btnTimer = document.getElementById("btnTimer");
    const totalMins = p.totalMinutes || 0;
    if (elTimer) elTimer.textContent = `${totalMins}min`;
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
      } else if (state.view === "practice") {
        ctxLabel.textContent = "فراتر از پزشکی";
      } else if (state.view === "roadmap") {
        ctxLabel.textContent = "فراتر از پزشکی · McGee";
      } else if (state.view === "comprehensive") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
        ctxLabel.textContent = c ? `درسنامه جامع · ${c.titleFa}` : "درسنامه جامع";
      } else if (state.view === "micro") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedCourseId);
        ctxLabel.textContent = c ? `میکرودرسنامه · ${c.titleFa}` : "میکرودرسنامه";
      } else if (state.view === "quiz") {
        const c = AVAILABLE_COURSES.find((x) => x.id === state.selectedQuizCourseId);
        ctxLabel.textContent = c ? `تست · ${c.titleFa}` : "تست";
      } else if (state.view === "saved") {
        ctxLabel.textContent = `هایلایت (${savedTotal})`;
      } else {
        ctxLabel.textContent = `Elite MD · ${p.code}`;
      }
    }

    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      const target = btn.dataset.railGo;
      const isAct = state.view === target
        || (target === "practice" && (state.view === "roadmap" || (state.view === "reader" && state.activeSourceType === "mcgee")));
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
      if (!state.isAuthenticated || !state.profile) return;
      if (!state.timerRunning || state.timerPausedByUser) return;
      if (document.visibilityState !== "visible") return;

      state.timerSecondsBuf++;
      if (state.timerSecondsBuf >= 60) {
        state.timerSecondsBuf = 0;
        state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
        touchStreak();
        saveAndSync(state.profile);
        updateChrome();
        const hubMin = document.getElementById("hubMinutesVal");
        if (hubMin) hubMin.textContent = `${state.profile.totalMinutes}min`;
      }
    }, 1000);
  }

  function toggleTimer() {
    state.timerPausedByUser = !state.timerPausedByUser;
    state.timerRunning = !state.timerPausedByUser;
    updateChrome();
    showToast(state.timerRunning ? "ثبت زمان مطالعه فعال شد" : "ثبت زمان مطالعه متوقف شد");
  }

  /* ---------------- Master Render ---------------- */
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
        if (!state.profile.tourDone) {
          openTourModal();
        }
        break;
    }

    if (pushHistory) pushAppRoute(false);
    if (scrollTop) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------------- 1. Login Gate ---------------- */
  function renderLogin() {
    return `
      <div class="login-shell">
        <div class="login-card">
          <div class="login-hero-stage">
            <div class="login-girih-ring">${Ico("loginHeroEmblem")}</div>
            <div class="login-emblem">
              <img src="${getActiveLogoSrc()}" alt="Elite MD" />
            </div>
          </div>
          <h1 class="login-title">Elite MD</h1>
          <p class="login-sub">
            نام یا شناسه کاربری خود را وارد کنید تا پیشرفت و هایلایت‌ها در همه دستگاه‌ها همگام بمانند.
          </p>

          <div style="display:flex;flex-direction:column;gap:12px;">
            <input class="search-input" id="loginCodeInput" placeholder="شناسه کاربری" autocomplete="username" dir="ltr" style="text-align:center;font-size:15px;padding:12px 16px;" />
            <button type="button" class="btn btn-primary" id="btnLoginSubmit" style="width:100%;min-height:46px;font-size:14.5px;">
              ورود به فضای مطالعه
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 2. 5-Section Home Hub ---------------- */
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
          if (!state.profile.completed[m.id]) {
            return { isCourse: false, ...state.microLookup.get(m.id), microId: m.id, slideIdx: 0 };
          }
        }
      }
    }
    const firstCh = state.index.parts[0].chapters[0];
    return { isCourse: false, ...state.microLookup.get(firstCh.micro_titles[0].id), microId: firstCh.micro_titles[0].id, slideIdx: 0 };
  }

  function getCourseSummaryStats() {
    let totalLessons = 0;
    let totalQuestions = 0;
    for (const c of AVAILABLE_COURSES) {
      const idx = state.courseIndexCache.get(c.id);
      if (idx) {
        totalLessons += (idx.chapters || []).reduce((s, u) => s + (u.lesson_count || 0), 0);
        totalQuestions += idx.total_questions || 0;
      }
    }
    return { totalLessons: totalLessons || 8, totalQuestions: totalQuestions || 7 };
  }

  function renderHub() {
    const p = state.profile;
    const idx = state.index;
    const mcgeeDone = Object.keys(p.completed || {}).filter((k) => !k.includes("__")).length;
    const savedChunksCnt = Object.keys(p.savedChunks || {}).length;
    const savedQsCnt = Object.keys(p.savedQuestions || {}).length;
    const savedTotal = savedChunksCnt + savedQsCnt;
    const answeredQsCnt = Object.keys(p.quizAnswers || {}).filter((k) => typeof p.quizAnswers[k]?.selectedIndex === "number").length;
    const cStats = getCourseSummaryStats();
    const cont = getContinueTarget();

    const rank = window.SH_ICONS
      ? window.SH_ICONS.getMasteryRank(mcgeeDone, idx.total_micro_lessons)
      : { title: "کارورز بالینی", color: "var(--text-muted)" };

    const syncLabel = syncState === "synced"
      ? "همگام با حساب ابری"
      : (syncState === "syncing" ? "در حال همگام‌سازی" : "ذخیره محلی");

    const resumeHeadline = cont.isCourse
      ? `ادامه ${cleanTitle((AVAILABLE_COURSES.find((c) => c.id === cont.courseId) || {}).titleFa || "روانپزشکی")}`
      : `فصل ${cont.chNum}: ${cleanTitle(cont.chTitle)}`;
    const resumeSub = cont.isCourse
      ? (cont.lessonMode === "micro" ? "میکرودرسنامه" : "درسنامه جامع")
      : cleanTitle(cont.microTitle);

    let heroDone = mcgeeDone;
    let heroTotal = idx.total_micro_lessons;
    if (cont.isCourse) {
      const modeSuffix = cont.lessonMode === "micro" ? "micro" : "comp";
      heroDone = Object.keys(p.completed || {}).filter((k) => k.endsWith(`__${modeSuffix}`)).length;
      heroTotal = cStats.totalLessons || 8;
    }
    const heroPct = Math.round((heroDone / Math.max(1, heroTotal)) * 100);

    return `
      <section class="hub-resume-hero">
        <div class="hub-resume-copy">
          <div class="hub-kicker">
            <bdi dir="ltr">${escapeHtml(p.code)}</bdi>
            <span>·</span>
            <span>${escapeHtml(rank.title)}</span>
            <span>·</span>
            <bdi dir="ltr" id="hubMinutesVal">${p.totalMinutes || 0}min</bdi>
          </div>
          <h1 class="hub-hero-title">${escapeHtml(resumeHeadline)}</h1>
          <p class="hub-hero-sub">${escapeHtml(resumeSub)}</p>
          <div class="hub-hero-prog">
            <div class="progress-bar-wrap">
              <div class="progress-bar-fill" style="width:${heroPct}%"></div>
            </div>
            <span class="hub-hero-prog-num"><bdi dir="ltr">${heroDone}/${heroTotal}</bdi></span>
          </div>
        </div>
        <div class="hub-resume-actions">
          <button type="button" class="btn btn-primary" id="btnHubResume">
            ادامه مطالعه
          </button>
        </div>
      </section>

      <div class="hub-ledger-head">
        <h2 class="section-heading">بخش‌های مطالعه</h2>
        <span class="section-meta">${AVAILABLE_COURSES.length} درس · ${PRACTICE_RESOURCES.length} منبع بالینی</span>
      </div>

      <section class="hub-ledger" aria-label="بخش‌های مطالعه">
        <button type="button" class="ledger-row ledger-primary" data-go-sec="comprehensive">
          <span class="ledger-ico">${Ico("comprehensive")}</span>
          <span class="ledger-main">
            <span class="ledger-title-line"><span class="ledger-title">درسنامه جامع</span></span>
            <span class="ledger-sub">درسنامه‌های کامل تطبیق‌شده با رفرنس</span>
          </span>
          <span class="ledger-stat"><bdi dir="ltr">${cStats.totalLessons}</bdi> مبحث</span>
          <span class="ledger-chevron">${Ico("arrowLeft")}</span>
        </button>

        <button type="button" class="ledger-row" data-go-sec="micro">
          <span class="ledger-ico">${Ico("micro")}</span>
          <span class="ledger-main">
            <span class="ledger-title-line"><span class="ledger-title">میکرودرسنامه</span></span>
            <span class="ledger-sub">خلاصه نکته‌محور برای مرور سریع</span>
          </span>
          <span class="ledger-stat"><bdi dir="ltr">${cStats.totalLessons}</bdi> میکرو</span>
          <span class="ledger-chevron">${Ico("arrowLeft")}</span>
        </button>

        <button type="button" class="ledger-row ledger-primary" data-go-sec="quiz">
          <span class="ledger-ico">${Ico("quiz")}</span>
          <span class="ledger-main">
            <span class="ledger-title-line"><span class="ledger-title">تست</span></span>
            <span class="ledger-sub">جدیدترین آزمون، ترتیب درسنامه یا مختلط</span>
          </span>
          <span class="ledger-stat"><bdi dir="ltr">${answeredQsCnt}/${cStats.totalQuestions}</bdi> تست</span>
          <span class="ledger-chevron">${Ico("arrowLeft")}</span>
        </button>

        <button type="button" class="ledger-row" data-go-sec="practice">
          <span class="ledger-ico">${Ico("practice")}</span>
          <span class="ledger-main">
            <span class="ledger-title-line"><span class="ledger-title">فراتر از پزشکی</span></span>
            <span class="ledger-sub">معاینه بالینی و مهارت‌های کنار تخت (McGee)</span>
          </span>
          <span class="ledger-stat"><bdi dir="ltr">${idx.total_chapters}</bdi> فصل</span>
          <span class="ledger-chevron">${Ico("arrowLeft")}</span>
        </button>

        <button type="button" class="ledger-row" data-go-sec="saved">
          <span class="ledger-ico">${Ico("highlightsVault")}</span>
          <span class="ledger-main">
            <span class="ledger-title-line"><span class="ledger-title">هایلایت</span></span>
            <span class="ledger-sub"><bdi dir="ltr">${savedChunksCnt}</bdi> نکته و <bdi dir="ltr">${savedQsCnt}</bdi> تست نشان‌دار</span>
          </span>
          <span class="ledger-stat"><bdi dir="ltr">${savedTotal}</bdi> مورد</span>
          <span class="ledger-chevron">${Ico("arrowLeft")}</span>
        </button>
      </section>

      <div class="hub-foot-meta">
        <button type="button" class="hub-sync-link" id="hubSyncBadge" title="بررسی وضعیت همگام‌سازی">
          <span class="sync-dot-inline ${syncState}"></span>
          <span>${syncLabel}</span>
        </button>
      </div>
    `;
  }

  /* ---------------- 3. Subject-First Course Library (Comprehensive / Micro) ---------------- */
  function renderCourseLibrary(mode) {
    const isMicro = mode === "micro";
    const heading = isMicro ? "میکرودرسنامه" : "درسنامه جامع";
    const modeSuffix = isMicro ? "micro" : "comp";
    const selectedCourse = state.selectedCourseId
      ? AVAILABLE_COURSES.find((c) => c.id === state.selectedCourseId)
      : null;

    // Level 1: Show Subject Cards FIRST (e.g., روانپزشکی with its character icon)
    if (!selectedCourse) {
      return `
        <div class="view-header-bar">
          <div class="view-header-start">
            <button type="button" class="btn btn-sm" id="btnGoHub">
              <span class="ico-slot-xs">${Ico("arrowRight")}</span>
              <span>صفحه اصلی</span>
            </button>
            <h2 class="view-title">${heading}</h2>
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
            const lessonTotal = idx
              ? (idx.chapters || []).reduce((s, u) => s + (u.lesson_count || 0), 0)
              : 8;
            return `
              <button type="button" class="subject-card" data-select-course="${course.id}" style="--subj-accent:${course.accent};">
                <div class="subject-card-head">
                  <div class="subject-char">${Ico(course.iconKey || "comprehensive")}</div>
                  <span class="pill-sm"><bdi dir="ltr">${chCount}</bdi> فصل</span>
                </div>
                <div>
                  <h3 class="subject-name">${escapeHtml(course.titleFa)}</h3>
                  <div class="subject-en">${escapeHtml(course.titleEn)}</div>
                </div>
                <div class="subject-meta-row">
                  <span><bdi dir="ltr">${lessonTotal}</bdi> ${isMicro ? "میکرودرسنامه" : "مبحث"}</span>
                  <span class="subject-enter-lbl">ورود ${Ico("arrowLeft")}</span>
                </div>
              </button>
            `;
          }).join("")}
        </div>
      `;
    }

    // Level 2: Inside chosen subject (e.g., روانپزشکی -> chapters & lessons)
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
            <span class="ico-slot-xs">${Ico("arrowRight")}</span>
            <span>همه بخش‌ها</span>
          </button>
          <div class="subject-char" style="width:42px;height:42px;">${Ico(selectedCourse.iconKey || "comprehensive")}</div>
          <h2 class="view-title">${escapeHtml(selectedCourse.titleFa)}</h2>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="segmented-ctrl">
            <button type="button" class="seg-btn ${!isMicro ? "active" : ""}" data-switch-mode="comprehensive">جامع</button>
            <button type="button" class="seg-btn ${isMicro ? "active" : ""}" data-switch-mode="micro">میکرو</button>
          </div>
          <button type="button" class="btn btn-sm" data-open-course-quiz="${selectedCourse.id}">
            <span class="ico-slot-xs">${Ico("quiz")}</span>
            <span>تست‌ها</span>
          </button>
        </div>
      </div>

      <section class="card course-card">
        ${chapters.length ? chapters.map((unit) => {
          const unitData = state.courseChapterCache.get(`${selectedCourse.id}:${unit.unit_id}`);
          const lessonList = unitData ? (isMicro ? unitData.micro_lessons : unitData.comprehensive_lessons) : [];
          const doneInUnit = lessonList.filter((l) => state.profile.completed?.[`${l.lesson_id}__${modeSuffix}`]).length;

          return `
            <div class="chapter-unit-box">
              <div class="chapter-unit-head">
                <div>
                  <div style="font-size:11.5px;color:var(--turquoise-bright);font-weight:500;">فصل ${unit.number}</div>
                  <div style="font-size:15px;font-weight:600;color:var(--text-bright);">${escapeHtml(cleanTitle(unit.title_fa))}</div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="pill-sm"><bdi dir="ltr">${doneInUnit}/${unit.lesson_count}</bdi></span>
                  <button type="button" class="btn btn-primary btn-sm" data-open-unit="${selectedCourse.id}|${unit.unit_id}|${mode}|0">
                    ${doneInUnit > 0 ? "ادامه فصل" : "شروع"}
                  </button>
                </div>
              </div>

              ${lessonList.length ? `
                <div class="lesson-rows-grid">
                  ${lessonList.map((l, idxL) => {
                    const done = Boolean(state.profile.completed?.[`${l.lesson_id}__${modeSuffix}`]);
                    return `
                      <button type="button" class="lesson-row-btn ${done ? "done" : ""}" data-open-unit="${selectedCourse.id}|${unit.unit_id}|${mode}|${idxL}">
                        <span class="lesson-row-num">${done ? "✓" : l.index || idxL + 1}</span>
                        <span class="lesson-row-meta">
                          <span class="lesson-row-title">${escapeHtml(cleanTitle(l.title))}</span>
                          <span class="lesson-row-sub"><bdi dir="ltr">~${estimateMinutes(l.word_count)} min</bdi></span>
                        </span>
                      </button>
                    `;
                  }).join("")}
                </div>
              ` : `
                <div style="font-size:12.5px;color:var(--text-muted);">
                  ${unit.lesson_count} مبحث · ${unit.question_count} تست مرتبط
                </div>
              `}
            </div>
          `;
        }).join("") : `<div class="empty-state" style="padding:16px;">محتوایی برای این بخش ثبت نشده است.</div>`}
      </section>
    `;
  }

  /* ---------------- 3b. Resource-First Practice Hub (فراتر از پزشکی -> McGee) ---------------- */
  function renderPracticeHub() {
    const idx = state.index;
    const mcgeeDone = Object.keys(state.profile.completed || {}).filter((k) => !k.includes("__")).length;

    return `
      <div class="breadcrumb-row">
        <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
        <span>/</span>
        <span class="crumb-current">فراتر از پزشکی</span>
      </div>

      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHubTop">
            <span class="ico-slot-xs">${Ico("arrowRight")}</span>
            <span>صفحه اصلی</span>
          </button>
          <h2 class="view-title">فراتر از پزشکی</h2>
        </div>
      </div>

      <div class="subject-grid">
        ${PRACTICE_RESOURCES.map((res) => `
          <button type="button" class="subject-card" data-open-practice="${res.id}" style="--subj-accent:${res.accent};">
            <div class="subject-card-head">
              <div class="subject-char">${Ico(res.iconKey)}</div>
              <span class="pill-sm"><bdi dir="ltr">${idx.total_chapters}</bdi> فصل</span>
            </div>
            <div>
              <h3 class="subject-name" dir="ltr" style="text-align:start;">${escapeHtml(res.titleFa)}</h3>
              <div class="subject-en">${escapeHtml(res.titleEn)}</div>
            </div>
            <div class="subject-meta-row">
              <span>پیشرفت: <bdi dir="ltr">${mcgeeDone}/${idx.total_micro_lessons}</bdi></span>
              <span class="subject-enter-lbl">نقشه راه ${Ico("arrowLeft")}</span>
            </div>
          </button>
        `).join("")}
      </div>
    `;
  }

  /* ---------------- 4. 3-Order Interactive Quiz Engine ---------------- */
  function getOrderedQuestions(qBundle) {
    if (!qBundle || !Array.isArray(qBundle.questions)) return [];
    const byId = new Map(qBundle.questions.map((q) => [q.q_id, q]));
    let ids = [];
    if (state.quizOrder === "exam_desc") {
      ids = qBundle.orders?.exam_desc || [];
    } else if (state.quizOrder === "syllabus") {
      ids = qBundle.orders?.syllabus || [];
    } else {
      if (state.quizMixedIds.length !== qBundle.questions.length) {
        state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
      }
      ids = state.quizMixedIds;
    }
    const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
    return ordered.length ? ordered : qBundle.questions;
  }

  function renderQuizView() {
    // Level 1: Show Subject Cards FIRST (e.g., روانپزشکی with its character icon)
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
              <span class="ico-slot-xs">${Ico("arrowRight")}</span>
              <span>صفحه اصلی</span>
            </button>
            <h2 class="view-title">تست</h2>
          </div>
        </div>

        <div class="subject-grid">
          ${AVAILABLE_COURSES.map((course) => {
            const idx = state.courseIndexCache.get(course.id);
            const qTotal = idx ? idx.total_questions : 7;
            const answered = Object.keys(state.profile.quizAnswers || {}).length;
            return `
              <button type="button" class="subject-card" data-select-quiz-course="${course.id}" style="--subj-accent:var(--amber);">
                <div class="subject-card-head">
                  <div class="subject-char">${Ico(course.iconKey || "quiz")}</div>
                  <span class="pill-sm"><bdi dir="ltr">${qTotal}</bdi> تست</span>
                </div>
                <div>
                  <h3 class="subject-name">${escapeHtml(course.titleFa)}</h3>
                  <div class="subject-en">${escapeHtml(course.titleEn)}</div>
                </div>
                <div class="subject-meta-row">
                  <span>پاسخ داده‌شده: <bdi dir="ltr">${answered}/${qTotal}</bdi></span>
                  <span class="subject-enter-lbl">شروع ${Ico("arrowLeft")}</span>
                </div>
              </button>
            `;
          }).join("")}
        </div>
      `;
    }

    const courseMeta = AVAILABLE_COURSES.find((c) => c.id === state.selectedQuizCourseId) || AVAILABLE_COURSES[0];
    const qBundle = state.courseQuestionsCache.get(courseMeta.id);
    if (!qBundle) {
      return `<div class="card empty-state">در حال بارگذاری تست‌ها...</div>`;
    }
    const list = getOrderedQuestions(qBundle);
    if (!list.length) {
      return `<div class="card empty-state">هنوز تستی برای این درس ثبت نشده است.</div>`;
    }

    const qIdx = Math.max(0, Math.min(state.quizIndex, list.length - 1));
    state.quizIndex = qIdx;
    const q = list[qIdx];
    const ansRecord = state.profile.quizAnswers?.[q.q_id] || null;
    const isAnswered = ansRecord !== null && typeof ansRecord.selectedIndex === "number";
    const isBookmarked = Boolean(state.profile.savedQuestions?.[q.q_id]);
    const answeredCount = list.filter((it) => state.profile.quizAnswers?.[it.q_id] && typeof state.profile.quizAnswers[it.q_id].selectedIndex === "number").length;
    const correctCount = list.filter((it) => {
      const a = state.profile.quizAnswers?.[it.q_id];
      return a && a.selectedIndex === it.correct_index;
    }).length;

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
            <span class="ico-slot-xs">${Ico("arrowRight")}</span>
            <span>همه بخش‌ها</span>
          </button>
          <div class="subject-char" style="width:40px;height:40px;">${Ico(courseMeta.iconKey || "quiz")}</div>
          <h2 class="view-title">${escapeHtml(courseMeta.titleFa)}</h2>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="pill-sm">پاسخ: <bdi dir="ltr">${answeredCount}/${list.length}</bdi></span>
          <span class="pill-sm" style="color:var(--emerald-bright);">صحیح: <bdi dir="ltr">${correctCount}</bdi></span>
          ${answeredCount > 0 ? `<button type="button" class="btn btn-ghost btn-sm" id="btnResetQuiz">شروع مجدد</button>` : ""}
        </div>
      </div>

      <div class="quiz-mode-bar">
        <div class="quiz-mode-tabs" role="tablist" aria-label="ترتیب تست‌ها">
          <button type="button" class="quiz-tab-btn ${state.quizOrder === "exam_desc" ? "active" : ""}" data-q-order="exam_desc" role="tab">
            <span class="ico-slot-xs">${Ico("calendar")}</span>
            <span>جدیدترین آزمون</span>
          </button>
          <button type="button" class="quiz-tab-btn ${state.quizOrder === "syllabus" ? "active" : ""}" data-q-order="syllabus" role="tab">
            <span class="ico-slot-xs">${Ico("listOrdered")}</span>
            <span>ترتیب درسنامه</span>
          </button>
          <button type="button" class="quiz-tab-btn ${state.quizOrder === "mixed" ? "active" : ""}" data-q-order="mixed" role="tab">
            <span class="ico-slot-xs">${Ico("shuffle")}</span>
            <span>مختلط</span>
          </button>
        </div>

        ${state.quizOrder === "mixed" ? `
          <button type="button" class="btn btn-sm" id="btnReshuffleQuiz">
            <span class="ico-slot-xs">${Ico("shuffle")}</span>
            <span>چینش دوباره</span>
          </button>
        ` : ""}
      </div>

      <div class="quiz-num-strip">
        ${list.map((it, idx) => {
          const a = state.profile.quizAnswers?.[it.q_id];
          const cls = idx === qIdx
            ? "current"
            : (a ? (a.selectedIndex === it.correct_index ? "q-ok" : "q-bad") : "");
          return `<button type="button" class="q-num-pill ${cls}" data-q-jump="${idx}">${idx + 1}</button>`;
        }).join("")}
      </div>

      <article class="card quiz-card">
        <div class="quiz-meta-row">
          <div class="quiz-badges">
            <span class="exam-badge">${escapeHtml(q.exam_label || q.exam_type || "آزمون")}</span>
            ${(q.topic_tags || []).slice(0, 3).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join("")}
            ${q.reference_verified ? `<span class="tag-chip" style="color:var(--emerald-bright);">تایید رفرنس</span>` : ""}
          </div>

          <button type="button" class="icon-btn ${isBookmarked ? "has-data" : ""}" id="btnToggleBookmarkQ" data-qid="${q.q_id}" title="${isBookmarked ? "حذف از هایلایت" : "نشان‌دار کردن تست"}" aria-label="نشان‌دار کردن تست">
            <span class="icon-swap ico-slot-sm" id="bookmarkQIcon">${Ico(isBookmarked ? "bookmarkFilled" : "bookmark")}</span>
          </button>
        </div>

        <div class="quiz-stem">${formatInline(q.stem)}</div>

        <div class="quiz-options">
          ${(q.options || []).map((optText, optIdx) => {
            let cls = "";
            let statusIcon = "";
            if (isAnswered) {
              if (optIdx === q.correct_index) {
                cls = "opt-correct";
                statusIcon = Ico("checkCircle");
              } else if (optIdx === ansRecord.selectedIndex && optIdx !== q.correct_index) {
                cls = "opt-wrong";
                statusIcon = Ico("xCircle");
              }
            }
            return `
              <button type="button" class="quiz-opt-btn ${cls}" data-q-opt="${optIdx}" ${isAnswered ? "disabled" : ""}>
                <span class="quiz-opt-key">${OPT_KEYS_FA[optIdx] || optIdx + 1}</span>
                <span>${formatInline(optText)}</span>
                ${statusIcon ? `<span class="quiz-opt-status ico-slot-sm">${statusIcon}</span>` : ""}
              </button>
            `;
          }).join("")}
        </div>

        ${isAnswered ? `
          <div class="quiz-explanation-box">
            <div class="quiz-exp-head">
              <span style="color:${ansRecord.selectedIndex === q.correct_index ? "var(--emerald-bright)" : "var(--rose-bright)"};">
                ${ansRecord.selectedIndex === q.correct_index ? "پاسخ صحیح" : `پاسخ نادرست · گزینه صحیح: ${OPT_KEYS_FA[q.correct_index]}`}
              </span>
              ${q.reference_verified ? `<span style="font-size:11.5px;color:var(--text-muted);font-weight:400;">تطبیق‌شده با رفرنس</span>` : ""}
            </div>
            <div class="quiz-exp-body">
              ${renderMarkdown(q.explanation_fa || "", "", false)}
            </div>
            <div class="quiz-jump-bar">
              <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|comprehensive">
                <span class="ico-slot-xs">${Ico("comprehensive")}</span>
                <span>مرور درسنامه جامع این مبحث</span>
              </button>
              <button type="button" class="btn btn-sm" data-jump-q-lesson="${q.course_id}|${q.chapter_id}|${q.lesson_id}|micro">
                <span class="ico-slot-xs">${Ico("micro")}</span>
                <span>مرور میکرودرسنامه</span>
              </button>
            </div>
          </div>
        ` : ""}

        <div class="quiz-nav-strip">
          <button type="button" class="btn nav-action-btn btn-prev-red" id="btnQuizPrev" ${qIdx > 0 ? "" : "disabled"}>
            قبلی
          </button>
          <div class="quiz-progress-nums">
            <bdi dir="ltr">${qIdx + 1} / ${list.length}</bdi>
          </div>
          <button type="button" class="btn nav-action-btn btn-next-green" id="btnQuizNext" ${qIdx < list.length - 1 ? "" : "disabled"}>
            بعدی
          </button>
        </div>
      </article>
    `;
  }

  /* ---------------- 5. Practice / McGee Roadmap (Amorphous + Water Cylinder) ---------------- */
  const PART_WEB_ICONS = {
    part_01: "icons/systems/intro.webp",
    part_02: "icons/systems/evidence.webp",
    part_03: "icons/systems/general.webp",
    part_04: "icons/systems/vital.webp",
    part_05: "icons/systems/head.webp",
    part_06: "icons/systems/lungs.webp",
    part_07: "icons/systems/lungs.webp",
    part_08: "icons/systems/heart.webp",
    part_09: "icons/systems/heart.webp",
    part_10: "icons/systems/abdomen.webp",
    part_11: "icons/systems/extremities.webp",
    part_12: "icons/systems/neuro.webp",
    part_13: "icons/systems/neuro.webp",
    part_14: "icons/systems/icu.webp",
    part_15: "icons/systems/appendix.webp"
  };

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
      const innerColor = chDone ? "oklch(0.74 0.13 160)" : (chStarted ? accentColor : "var(--border-strong)");
      const dash = chDone ? "" : (chStarted ? 'stroke-dasharray="9 6"' : 'stroke-dasharray="3 8"');
      segs.push(`<path d="${d}" fill="none" stroke="${innerColor}" stroke-width="${chDone ? 2.8 : 2}" stroke-linecap="round" ${dash} opacity="${chDone ? 0.9 : 0.72}" />`);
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
      const partDisplayTitle = part.title_fa || part.title;
      const partAccent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "oklch(0.74 0.11 182)";

      const matched = part.chapters.filter((ch) => {
        const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
        const fullDone = doneCnt === ch.micro_count;
        if (filter === "incomplete" && fullDone) return false;
        if (filter === "done" && !fullDone) return false;

        if (!q) return true;
        const tAll = `${ch.title} ${ch.title_fa || ""} ${part.title} ${part.title_fa || ""}`.toLowerCase();
        if (tAll.includes(q)) return true;
        return ch.micro_titles.some((m) => m.title.toLowerCase().includes(q));
      });
      if (!matched.length) return "";

      const partChDone = part.chapters.filter(
        (c) => c.micro_titles.every((m) => state.profile.completed?.[m.id])
      ).length;
      const isOpen = q.length > 0 || filter !== "all" || state.openParts.has(part.id);
      const offsets = matched.map((_, i) => sinPattern[i % sinPattern.length]);

      return `
        <section class="part-section" id="partSection_${part.id}">
          <button type="button" class="part-banner-pill ${isOpen ? "active-part" : ""}" data-toggle-part="${part.id}" style="--part-accent:${partAccent};">
            <div class="part-banner-left">
              <div class="part-sys-icon"><img src="${PART_WEB_ICONS[part.id] || "icons/systems/intro.webp"}" alt="" loading="lazy" /></div>
              <div>
                <div class="part-pill-tag">بخش ${part.index} · فصل ${part.chapters[0].number}${part.chapters.length > 1 ? ` تا ${part.chapters[part.chapters.length - 1].number}` : ""}</div>
                <div class="part-pill-title">${escapeHtml(cleanTitle(partDisplayTitle))}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="pill-sm"><bdi dir="ltr">${partChDone}/${part.chapters.length}</bdi></span>
              <span style="color:var(--text-muted);font-size:11px;">${isOpen ? "▲" : "▼"}</span>
            </div>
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
                        <div class="amorphous-station" data-open-ch="${ch.id}" tabindex="0" role="button" aria-label="فصل ${ch.number}: ${escapeHtml(chTitleText)}">
                          <div class="amorphous-wrap">
                            ${amoSvg}
                            ${isCurr ? `<span class="active-beacon-tag">ادامه</span>` : ""}
                          </div>
                          ${cylSvg}
                        </div>

                        <div class="node-label ${labelSide}" data-open-ch="${ch.id}">
                          <div class="node-ch-kicker" style="color:${partAccent};">فصل ${ch.number}</div>
                          <div class="node-ch-title">${escapeHtml(chTitleText)}</div>
                          <div class="node-ch-meta">${ch.micro_count} پارت · <bdi dir="ltr">~${ch.read_minutes} min</bdi></div>
                        </div>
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

      <div class="roadmap-top">
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" class="btn btn-sm" id="btnBackPracticeTop">
            <span class="ico-slot-xs">${Ico("arrowRight")}</span>
            <span>فراتر از پزشکی</span>
          </button>
          <div class="subject-char" style="width:40px;height:40px;">${Ico("resourceMcGee")}</div>
          <h2 class="view-title" dir="ltr">McGee</h2>
        </div>
        <div style="flex:1;max-width:320px;">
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

  /* ---------------- 6. Full-Viewport Reader (McGee & Course Lessons) ---------------- */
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
            <span class="ico-slot-xs">${Ico("hub")}</span>
            <span>صفحه اصلی</span>
          </button>
          ${isCourse ? `
            <button type="button" class="btn btn-sm" id="btnBackCourseList">
              <span class="ico-slot-xs">${Ico(state.activeLessonMode === "micro" ? "micro" : "comprehensive")}</span>
              <span>فهرست ${state.activeLessonMode === "micro" ? "میکرودرسنامه" : "درسنامه"}</span>
            </button>
            <button type="button" class="btn btn-sm" id="btnSwitchReaderMode">
              <span>نسخه ${state.activeLessonMode === "micro" ? "جامع" : "میکرو"}</span>
            </button>
          ` : `
            <button type="button" class="btn btn-sm" id="btnBackRoadmap">
              <span class="ico-slot-xs">${Ico("roadmap")}</span>
              <span>نقشه راه</span>
            </button>
          `}
        </div>
        <div class="pill-sm">
          پارت <bdi dir="ltr">${chDone} / ${ch.micro_lessons.length}</bdi>
        </div>
      </div>

      <div class="reader-layout">
        <aside class="card stepper-panel">
          <div class="stepper-toggle-head" id="btnToggleStepper">
            <span style="font-weight:600;font-size:13px;color:var(--text-bright);">
              مباحث فصل (<bdi dir="ltr">${micro.index} / ${ch.micro_lessons.length}</bdi>)
            </span>
            <span style="font-size:11px;color:var(--text-muted);">${window.innerWidth > 1024 ? "" : (state.mobileStepperOpen ? "▲" : "▼")}</span>
          </div>
          <div class="progress-bar-wrap" style="height:5px;margin-top:8px;">
            <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
          </div>
          ${(window.innerWidth > 1024 || state.mobileStepperOpen) ? `
            <div class="stepper-list">
              ${ch.micro_lessons.map((m, idx) => {
                const done = Boolean(p.completed?.[m.id]);
                const rtlStep = hasPersian(m.title);
                return `
                  <button type="button" class="step-item ${rtlStep ? "rtl-step" : ""} ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                    <span class="step-status">${done ? "✓" : idx + 1}</span>
                    <span class="step-title">${escapeHtml(cleanTitle(m.title))}</span>
                  </button>
                `;
              }).join("")}
            </div>
          ` : ""}
        </aside>

        <article class="card lesson-card ${state.showFullMicro ? "full-scroll-mode" : ""}">
          <!-- Subtle top-left corner toggle close to background hue -->
          <button type="button" class="btn-full-corner" id="btnToggleFullMicro">
            ${state.showFullMicro ? "صفحه‌به‌صفحه" : "نمایش یکجا"}
          </button>

          <div>
            <div class="lesson-header-row ${isPersianContent ? "rtl-head" : ""}">
              <div>
                <div class="lesson-kicker">
                  ${isCourse
                    ? `<span class="ico-slot-xs">${Ico(state.activeLessonMode === "micro" ? "micro" : "comprehensive")}</span>`
                    : `<img class="inline-sys-ico" src="${PART_WEB_ICONS[ch.part_id] || "icons/systems/intro.webp"}" alt="" />`
                  }
                  <span>${isCourse ? `${escapeHtml(ch.courseTitle)} · فصل ${ch.number}` : `فصل ${ch.number} · ${escapeHtml(chDisplayTitle)}`}</span>
                </div>
                <h1 class="lesson-h1">${escapeHtml(cleanTitle(micro.title))}</h1>
                <div class="lesson-chips">
                  <bdi dir="ltr">~${micro.read_minutes} min</bdi>
                  ${isDone ? `<span>•</span><span style="color:var(--emerald-bright);font-weight:500;">تکمیل شد</span>` : ""}
                </div>
              </div>
              <div class="lesson-header-tools">
                <button type="button" class="icon-btn ${hasNote ? "has-data" : ""}" id="btnOpenNote" title="یادداشت شخصی" aria-label="یادداشت شخصی">
                  <span class="ico-slot-sm">${Ico("note")}</span>
                </button>
                ${ch.references_md ? `<button type="button" class="icon-btn" id="btnOpenRefs" title="منابع فصل" aria-label="منابع فصل"><span class="ico-slot-sm">${Ico("refs")}</span></button>` : ""}
              </div>
            </div>

            <div class="book-body ${isPersianContent ? "rtl-body" : ""}" id="lessonBody">
              ${renderMarkdown(contentToRender, chunkPrefix, true)}
            </div>
          </div>

          <!-- Mandated Bottom Controls: Red قبلی | Center Slide Progress | Green بعدی -->
          <div class="paged-nav-row">
            <button type="button" class="btn nav-action-btn btn-prev-red" id="btnSlidePrev" ${canPrev ? "" : "disabled"}>
              قبلی
            </button>

            <div class="paged-center-bar">
              ${!state.showFullMicro && slides.length > 1 ? `
                <div class="slide-dots">
                  ${slides.map((_, idx) => `
                    <span class="slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}" data-jump-slide="${idx}" title="صفحه ${idx + 1}"></span>
                  `).join("")}
                </div>
                <div class="slide-count-lbl"><bdi dir="ltr">${sIdx + 1} / ${slides.length}</bdi></div>
              ` : `<div class="slide-count-lbl">${state.showFullMicro ? "نمای کامل" : `<bdi dir="ltr">1 / 1</bdi>`}</div>`}
            </div>

            ${!state.showFullMicro && !isLastSlide ? `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnSlideNext">
                بعدی
              </button>
            ` : (isDone ? `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnNextLesson">
                بعدی
              </button>
            ` : `
              <button type="button" class="btn nav-action-btn btn-next-green" id="btnCompleteMicro">
                بعدی
              </button>
            `)}
          </div>
        </article>
      </div>
    `;
  }

  /* ---------------- 7. Unified Highlights Vault (Text Highlights + Bookmarked Questions) ---------------- */
  function renderSavedTreeInner(q) {
    const allChunks = Object.values(state.profile.savedChunks || {});
    const filtered = allChunks.filter((c) => {
      if (!q) return true;
      return (
        (c.text || "").toLowerCase().includes(q) ||
        (c.chapterTitle || "").toLowerCase().includes(q) ||
        (c.microTitle || "").toLowerCase().includes(q) ||
        (c.partTitle || "").toLowerCase().includes(q)
      );
    });

    const tree = new Map();
    for (const item of filtered) {
      const pKey = item.partId || "part_00";
      if (!tree.has(pKey)) {
        tree.set(pKey, {
          partTitle: item.partTitle || "درس",
          isCourse: item.sourceType === "course",
          chapters: new Map()
        });
      }
      const pNode = tree.get(pKey);
      const cKey = item.chapterId || "ch_000";
      if (!pNode.chapters.has(cKey)) {
        pNode.chapters.set(cKey, {
          chapterNum: item.chapterNum || 0,
          chapterTitle: item.chapterTitle || "فصل",
          micros: new Map()
        });
      }
      const cNode = pNode.chapters.get(cKey);
      const mKey = item.microId || "m_00";
      if (!cNode.micros.has(mKey)) cNode.micros.set(mKey, { microTitle: item.microTitle || "پارت", items: [] });
      cNode.micros.get(mKey).items.push(item);
    }

    const sortedParts = [...tree.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    if (!sortedParts.length) {
      return `
        <div class="card empty-state">
          <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
          <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
            ${allChunks.length ? "موردی با این عبارت پیدا نشد" : "هنوز نکته‌ای ذخیره نشده است"}
          </div>
          <small>در درسنامه روی هر جمله مهم دو بار کلیک کنید تا زیر تیتر و فصلش اینجا ثبت شود.</small>
        </div>
      `;
    }

    return sortedParts.map(([pId, pNode]) => {
      const sortedChs = [...pNode.chapters.entries()].sort((a, b) => a[1].chapterNum - b[1].chapterNum);
      return `
        <section class="saved-tree-part">
          <div class="saved-part-head">
            ${pNode.isCourse
              ? `<span class="ico-slot-sm">${Ico("comprehensive")}</span>`
              : `<img class="inline-sys-ico" src="${PART_WEB_ICONS[pId] || "icons/systems/intro.webp"}" alt="" />`
            }
            <span>${escapeHtml(cleanTitle(pNode.partTitle))}</span>
          </div>
          ${sortedChs.map(([, cNode]) => `
            <div class="saved-tree-ch">
              <div class="saved-ch-head">فصل ${cNode.chapterNum}: ${escapeHtml(cleanTitle(cNode.chapterTitle))}</div>
              ${[...cNode.micros.entries()].map(([mId, mNode]) => `
                <div class="saved-tree-heading">
                  <div class="saved-micro-title">${escapeHtml(cleanTitle(mNode.microTitle))}</div>
                  ${mNode.items.map((it) => {
                    const jumpAttrs = it.sourceType === "course"
                      ? `data-jump-course="${escapeHtml(it.courseId || "")}|${escapeHtml(it.unitId || "")}|${escapeHtml(it.rawLessonId || "")}|${escapeHtml(it.lessonMode || "comprehensive")}|${it.slideIdx || 0}"`
                      : `data-jump-chunk-mid="${escapeHtml(mId)}" data-jump-chunk-sidx="${it.slideIdx || 0}"`;
                    return `
                      <div class="saved-quote-card">
                        <div>${escapeHtml(it.text)}</div>
                        <div class="saved-quote-actions">
                          <button type="button" class="pill-sm" ${jumpAttrs} style="cursor:pointer;color:var(--turquoise-bright);">
                            رفتن به صفحه
                          </button>
                          <button type="button" class="pill-sm" data-del-chunk="${escapeHtml(it.id)}" style="cursor:pointer;color:var(--rose-bright);">
                            <span class="ico-slot-xs">${Ico("trash")}</span>
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>
              `).join("")}
            </div>
          `).join("")}
        </section>
      `;
    }).join("");
  }

  function renderSavedQuestionsInner(q) {
    const items = Object.values(state.profile.savedQuestions || {})
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
      .filter((it) => {
        if (!q) return true;
        return (
          (it.stem || "").toLowerCase().includes(q) ||
          (it.exam_label || "").toLowerCase().includes(q) ||
          (it.topic_tags || []).join(" ").toLowerCase().includes(q)
        );
      });

    if (!items.length) {
      return `
        <div class="card empty-state">
          <div class="empty-scene-svg">${Ico("emptySavedScene")}</div>
          <div style="font-weight:600;color:var(--text-bright);margin-bottom:6px;">
            ${Object.keys(state.profile.savedQuestions || {}).length ? "تستی با این عبارت پیدا نشد" : "هنوز تستی نشان‌دار نشده است"}
          </div>
          <small>در بخش تست روی آیکون نشانک بزنید تا برای مرور دوباره اینجا ذخیره شود.</small>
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
          ${revealed && ansText ? `
            <div class="saved-q-ans">پاسخ صحیح: ${formatInline(ansText)}</div>
          ` : ""}
          <div class="saved-quote-actions">
            <button type="button" class="pill-sm" data-toggle-saved-q="${escapeHtml(it.q_id)}" style="cursor:pointer;">
              ${revealed ? "پنهان کردن پاسخ" : "نمایش پاسخ صحیح"}
            </button>
            <button type="button" class="pill-sm" data-open-saved-q="${escapeHtml(it.course_id || "psychiatry")}|${escapeHtml(it.q_id)}" style="cursor:pointer;color:var(--turquoise-bright);">
              حل در بانک تست
            </button>
            <button type="button" class="pill-sm" data-del-saved-q="${escapeHtml(it.q_id)}" style="cursor:pointer;color:var(--rose-bright);">
              <span class="ico-slot-xs">${Ico("trash")}</span>
              <span>حذف</span>
            </button>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderSavedVault() {
    const chunksCount = Object.keys(state.profile.savedChunks || {}).length;
    const qsCount = Object.keys(state.profile.savedQuestions || {}).length;
    const q = state.savedSearch.trim().toLowerCase();

    return `
      <div class="view-header-bar">
        <div class="view-header-start">
          <button type="button" class="btn btn-sm" id="btnGoHub">
            <span class="ico-slot-xs">${Ico("arrowRight")}</span>
            <span>صفحه اصلی</span>
          </button>
          <h2 class="view-title">هایلایت</h2>
        </div>
        <div style="flex:1;max-width:320px;">
          <input class="search-input" id="savedSearchInput" placeholder="جستجو در ذخیره‌ها" value="${escapeHtml(state.savedSearch)}" />
        </div>
      </div>

      <div class="vault-tabs" role="tablist">
        <button type="button" class="quiz-tab-btn ${state.savedTab === "chunks" ? "active" : ""}" data-vault-tab="chunks" role="tab">
          مباحث مهم (<bdi dir="ltr">${chunksCount}</bdi>)
        </button>
        <button type="button" class="quiz-tab-btn ${state.savedTab === "questions" ? "active" : ""}" data-vault-tab="questions" role="tab">
          تست‌های نشان‌دار (<bdi dir="ltr">${qsCount}</bdi>)
        </button>
      </div>

      <div id="savedVaultContainer">
        ${state.savedTab === "questions" ? renderSavedQuestionsInner(q) : renderSavedTreeInner(q)}
      </div>
    `;
  }

  /* ---------------- Onboarding Tour Modal ---------------- */
  const TOUR_STEPS = [
    {
      title: "۵ بخش اصلی در صفحه شروع",
      body: "درسنامه جامع، میکرودرسنامه، تست، فراتر از پزشکی و هایلایت. در هر بخش ابتدا نام درس یا منبع (مانند روانپزشکی یا McGee) را انتخاب می‌کنید."
    },
    {
      title: "هایلایت فقط با دو بار کلیک",
      body: "برای تمرکز بیشتر، انتخاب و کپی معمولی متن درسنامه غیرفعال است. روی هر جمله مهم دو بار کلیک یا لمس کنید تا با تیتر و فصلش ذخیره شود."
    },
    {
      title: "همگام‌سازی خودکار و زمان‌سنج دقیقه‌ای",
      body: "با دکمه‌های بعدی (سبز) و قبلی (قرمز) بین صفحه‌ها جابه‌جا شوید. پیشرفت و زمان مطالعه شما خودکار روی حساب کاربری ذخیره می‌شود."
    }
  ];

  function renderTourModal() {
    const step = TOUR_STEPS[state.tourStep] || TOUR_STEPS[0];
    document.getElementById("tourStepBody").innerHTML = `
      <div style="font-size:15.5px;font-weight:600;color:var(--turquoise-bright);margin-bottom:8px;">${step.title}</div>
      <div style="font-size:13.5px;color:var(--text);">${step.body}</div>
    `;
    document.getElementById("tourDots").innerHTML = TOUR_STEPS.map(
      (_, i) => `<span class="tour-dot ${i === state.tourStep ? "active" : ""}"></span>`
    ).join("");
    const prevBtn = document.getElementById("btnPrevTour");
    const nextBtn = document.getElementById("btnNextTour");
    prevBtn.style.display = state.tourStep === 0 ? "none" : "inline-flex";
    nextBtn.textContent = state.tourStep === TOUR_STEPS.length - 1 ? "شروع مطالعه" : "بعدی";
  }

  function openTourModal() {
    state.tourStep = 0;
    renderTourModal();
    document.getElementById("tourModal").classList.add("open");
  }

  async function finishTourModal() {
    document.getElementById("tourModal").classList.remove("open");
    if (state.profile && !state.profile.tourDone) {
      state.profile.tourDone = true;
      await saveAndSync(state.profile);
    }
  }

  /* ---------------- Event Binders ---------------- */
  function bindLoginEvents() {
    const codeInput = document.getElementById("loginCodeInput");
    const btn = document.getElementById("btnLoginSubmit");

    const doLogin = async () => {
      const cleanCode = codeInput.value.trim();
      if (!cleanCode) { showToast("شناسه کاربری را وارد کنید"); codeInput.focus(); return; }
      btn.disabled = true;
      btn.textContent = "در حال اتصال...";

      state.userCode = cleanCode;
      state.isAuthenticated = true;
      state.openPartsInitialized = false;
      localStorage.setItem(ACTIVE_USER_KEY, cleanCode);

      state.profile = await loadLocalProfile(cleanCode);
      await saveLocalOnly(state.profile);
      await Promise.all([fetchIndex(), ensureAllCourseIndexes()]);
      await pullAndMerge(true, true);
      state.view = "hub";
      render(true, true);
    };

    btn.onclick = doLogin;
    codeInput.onkeydown = (e) => { if (e.key === "Enter") doLogin(); };
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) {
      btnRes.onclick = () => {
        const cont = getContinueTarget();
        if (cont.isCourse) {
          openCourseUnit(cont.courseId, cont.unitId, cont.lessonMode, cont.microIndex, cont.slideIdx, true);
        } else {
          openMicroById(cont.microId, cont.slideIdx || 0);
        }
      };
    }

    const syncBadge = document.getElementById("hubSyncBadge");
    if (syncBadge) syncBadge.onclick = () => pullAndMerge(true, false);

    document.querySelectorAll("[data-font-size]").forEach((btn) => {
      btn.onclick = () => {
        const sz = btn.dataset.fontSize;
        state.bookSize = sz;
        localStorage.setItem("sh_book_size", sz);
        document.documentElement.style.setProperty("--book-size", sz);
        render(false, false);
      };
    });

    document.querySelectorAll("[data-go-sec]").forEach((card) => {
      card.onclick = async () => {
        const sec = card.dataset.goSec;
        if (sec === "quiz") {
          await ensureAllCourseIndexes();
          state.selectedQuizCourseId = null;
          state.view = "quiz";
          render(true, true);
          return;
        }
        if (sec === "comprehensive" || sec === "micro") {
          await ensureAllCourseIndexes();
          state.selectedCourseId = null;
        }
        state.view = sec;
        render(true, true);
      };
    });
  }

  function bindPracticeHubEvents() {
    const b1 = document.getElementById("btnGoHub");
    const b2 = document.getElementById("btnGoHubTop");
    if (b1) b1.onclick = () => { state.view = "hub"; render(true, true); };
    if (b2) b2.onclick = () => { state.view = "hub"; render(true, true); };
    document.querySelectorAll("[data-open-practice]").forEach((card) => {
      card.onclick = () => {
        state.view = "roadmap";
        render(true, true);
      };
    });
  }

  function bindCourseLibraryEvents() {
    const btnHub = document.getElementById("btnGoHub");
    if (btnHub) btnHub.onclick = () => { state.view = "hub"; render(true, true); };

    const backSubj1 = document.getElementById("btnBackCourseSubjects");
    const backSubj2 = document.getElementById("btnBackCourseSubjectsTop");
    const goBackSubj = () => { state.selectedCourseId = null; render(true, true); };
    if (backSubj1) backSubj1.onclick = goBackSubj;
    if (backSubj2) backSubj2.onclick = goBackSubj;

    document.querySelectorAll("[data-select-course]").forEach((card) => {
      card.onclick = async () => {
        const cId = card.dataset.selectCourse;
        await fetchCourseChapter(cId, "ch_001");
        state.selectedCourseId = cId;
        render(true, true);
      };
    });

    document.querySelectorAll("[data-switch-mode]").forEach((btn) => {
      btn.onclick = () => {
        state.view = btn.dataset.switchMode;
        render(false, true);
      };
    });

    document.querySelectorAll("[data-open-course-quiz]").forEach((btn) => {
      btn.onclick = () => openQuizView(btn.dataset.openCourseQuiz, state.quizOrder, 0, true);
    });

    document.querySelectorAll("[data-open-unit]").forEach((btn) => {
      btn.onclick = () => {
        const [courseId, unitId, mode, mIdx] = btn.dataset.openUnit.split("|");
        openCourseUnit(courseId, unitId, mode, Number(mIdx || 0), 0, true);
      };
    });
  }

  function bindQuizEvents() {
    const btnHub = document.getElementById("btnGoHub");
    if (btnHub) btnHub.onclick = () => { state.view = "hub"; render(true, true); };
    const btnHubTop = document.getElementById("btnGoHubTop");
    if (btnHubTop) btnHubTop.onclick = () => { state.view = "hub"; render(true, true); };

    const backQ1 = document.getElementById("btnBackQuizSubjects");
    const backQ2 = document.getElementById("btnBackQuizSubjectsTop");
    const goBackQ = () => { state.selectedQuizCourseId = null; render(true, true); };
    if (backQ1) backQ1.onclick = goBackQ;
    if (backQ2) backQ2.onclick = goBackQ;

    document.querySelectorAll("[data-select-quiz-course]").forEach((card) => {
      card.onclick = () => openQuizView(card.dataset.selectQuizCourse, state.quizOrder, 0, true);
    });

    if (!state.selectedQuizCourseId) return;

    const qBundle = state.courseQuestionsCache.get(state.selectedQuizCourseId);
    const list = getOrderedQuestions(qBundle);
    const currentQ = list[state.quizIndex];

    document.querySelectorAll("[data-q-order]").forEach((tab) => {
      tab.onclick = () => {
        const newOrd = tab.dataset.qOrder;
        if (newOrd === "mixed" && !state.quizMixedIds.length && qBundle) {
          state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        }
        state.quizOrder = newOrd;
        state.quizIndex = 0;
        render(false, true);
      };
    });

    const reshuffleBtn = document.getElementById("btnReshuffleQuiz");
    if (reshuffleBtn && qBundle) {
      reshuffleBtn.onclick = () => {
        state.quizMixedIds = shuffleArray(qBundle.questions.map((q) => q.q_id));
        state.quizIndex = 0;
        render(false, true);
      };
    }

    const resetBtn = document.getElementById("btnResetQuiz");
    if (resetBtn) {
      resetBtn.onclick = async () => {
        if (!qBundle) return;
        for (const it of qBundle.questions) {
          const prev = state.profile.quizAnswers?.[it.q_id];
          if (prev) {
            state.profile.quizAnswers[it.q_id] = {
              correctEver: Boolean(prev.correctEver || prev.selectedIndex === it.correct_index),
              selectedIndex: null,
              answeredAt: Date.now()
            };
            delete state.profile.quizAnswers[it.q_id].selectedIndex;
          }
        }
        await saveAndSync(state.profile);
        render(false, false);
        showToast("پاسخ‌ها پاک شد");
      };
    }

    document.querySelectorAll("[data-q-jump]").forEach((pill) => {
      pill.onclick = () => {
        state.quizIndex = Number(pill.dataset.qJump || 0);
        render(false, true);
      };
    });

    document.querySelectorAll("[data-q-opt]").forEach((btn) => {
      btn.onclick = async () => {
        if (!currentQ) return;
        const selected = Number(btn.dataset.qOpt);
        const isCorrect = selected === currentQ.correct_index;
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

    const bmBtn = document.getElementById("btnToggleBookmarkQ");
    if (bmBtn && currentQ) {
      bmBtn.onclick = async () => {
        const qid = currentQ.q_id;
        if (!state.profile.savedQuestions) state.profile.savedQuestions = {};
        if (!state.profile.deletedQuestions) state.profile.deletedQuestions = {};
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
        updateChrome();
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
    if (prevBtn) prevBtn.onclick = () => { if (state.quizIndex > 0) { state.quizIndex--; render(true, true); } };
    if (nextBtn) nextBtn.onclick = () => { if (state.quizIndex < list.length - 1) { state.quizIndex++; render(true, true); } };
  }

  function bindRoadmapPartsListeners() {
    const container = document.getElementById("roadmapPartsContainer");
    if (!container) return;
    container.querySelectorAll("[data-toggle-part]").forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.dataset.togglePart;
        if (state.openParts.has(pid)) state.openParts.delete(pid);
        else state.openParts.add(pid);
        container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی با این فیلتر پیدا نشد.</div>`;
        bindRoadmapPartsListeners();
      };
    });
    container.querySelectorAll("[data-open-ch]").forEach((el) => {
      const open = () => openChapter(el.dataset.openCh, 0, 0, true);
      el.onclick = open;
      el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    });
  }

  function bindRoadmapEvents() {
    const btnHub = document.getElementById("btnGoHub");
    if (btnHub) btnHub.onclick = () => { state.view = "hub"; render(true, true); };
    const bp1 = document.getElementById("btnBackPractice");
    const bp2 = document.getElementById("btnBackPracticeTop");
    const goPractice = () => { state.view = "practice"; render(true, true); };
    if (bp1) bp1.onclick = goPractice;
    if (bp2) bp2.onclick = goPractice;
    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = () => {
        state.searchQuery = search.value;
        const container = document.getElementById("roadmapPartsContainer");
        if (container) {
          container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی با این فیلتر پیدا نشد.</div>`;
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
          container.innerHTML = renderRoadmapPartsHtml(state.searchQuery.trim().toLowerCase()) || `<div class="card empty-state">فصلی با این فیلتر پیدا نشد.</div>`;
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
      document.getElementById("noteModalSubtitle").textContent = `فصل ${ch.number} · ${micro.title}`;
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

    // Lock selection/copy/right-click & enable ONLY double-click / double-tap highlight
    const lessonBody = document.getElementById("lessonBody");
    if (lessonBody) {
      const toggleChunkHighlight = async (chunkEl) => {
        if (!chunkEl) return;
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();

        const cid = chunkEl.dataset.chunkId;
        const cText = chunkEl.dataset.chunkText || chunkEl.textContent.trim();
        if (!state.profile.savedChunks) state.profile.savedChunks = {};
        if (!state.profile.deletedChunks) state.profile.deletedChunks = {};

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
        updateChrome();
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
        state.activeSlideIndex--;
        setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
        saveAndSync(state.profile);
        render(true, false);
      } else if (state.activeMicroIndex > 0) {
        setActiveMicro(state.activeMicroIndex - 1, 0);
        saveAndSync(state.profile);
        render(true, true);
      }
    };

    const btnSlideNext = document.getElementById("btnSlideNext");
    if (btnSlideNext) {
      btnSlideNext.onclick = () => {
        if (state.activeSlideIndex < state.activeSlides.length - 1) {
          state.activeSlideIndex++;
          setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
          saveAndSync(state.profile);
          render(true, false);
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
        if (ch.micro_lessons.every((m) => state.profile.completed[m.id])) {
          spawnConfetti();
        }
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
        if (!state.profile.deletedChunks) state.profile.deletedChunks = {};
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
        const idx = Math.max(0, ordList.indexOf(qId));
        await openQuizView(cId, "exam_desc", idx, true);
      };
    });

    container.querySelectorAll("[data-del-saved-q]").forEach((btn) => {
      btn.onclick = async () => {
        const qid = btn.dataset.delSavedQ;
        delete state.profile.savedQuestions[qid];
        if (!state.profile.deletedQuestions) state.profile.deletedQuestions = {};
        state.profile.deletedQuestions[qid] = Date.now();
        await saveAndSync(state.profile);
        render(false, false);
      };
    });
  }

  function bindSavedEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(true, true); };

    document.querySelectorAll("[data-vault-tab]").forEach((tab) => {
      tab.onclick = () => {
        state.savedTab = tab.dataset.vaultTab;
        render(false, false);
      };
    });

    const sIn = document.getElementById("savedSearchInput");
    if (sIn) {
      sIn.oninput = () => {
        state.savedSearch = sIn.value;
        const container = document.getElementById("savedVaultContainer");
        if (container) {
          const q = state.savedSearch.trim().toLowerCase();
          container.innerHTML = state.savedTab === "questions"
            ? renderSavedQuestionsInner(q)
            : renderSavedTreeInner(q);
          bindSavedVaultListeners();
        }
      };
    }
    bindSavedVaultListeners();
  }

  /* ---------------- Global Init, Install, Tour, Keyboard & Modals ---------------- */
  async function triggerInstallPrompt() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      deferredInstallPrompt = null;
      updateChrome();
    }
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
    document.getElementById("inputUserCode").value = "";
    document.getElementById("modalActiveCode").textContent = state.profile.code;
    document.getElementById("modalPuzzles").textContent = state.profile.puzzles || 0;
    document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed || {}).length;
    const savedTotal = Object.keys(state.profile.savedChunks || {}).length + Object.keys(state.profile.savedQuestions || {}).length;
    document.getElementById("modalSavedChunks").textContent = savedTotal;
    document.getElementById("modalMinutes").textContent = `${state.profile.totalMinutes || 0}min`;
    document.getElementById("modalSyncStatus").textContent =
      syncState === "synced" ? "همگام" : (syncState === "syncing" ? "در حال همگام‌سازی" : (syncState === "error" ? "خطا در اتصال" : "محلی"));
    syncSettingsUI();
    modal.classList.add("open");
  }

  function closeAllModals() {
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
  }

  async function init() {
    hydrateStaticIcons();
    document.documentElement.style.setProperty("--book-size", state.bookSize);
    if (localStorage.getItem("elitemd_theme_v2") === "dark") {
      document.body.classList.add("theme-dark");
    }

    const applyTheme = (mode) => {
      const isDark = mode === "dark";
      document.documentElement.classList.add("theme-switching");
      document.body.classList.toggle("theme-dark", isDark);
      localStorage.setItem("elitemd_theme_v2", isDark ? "dark" : "light");
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", isDark ? "#151514" : "#f6f4ef");
      syncSettingsUI();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching"));
      });
    };
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.onclick = () => applyTheme(btn.dataset.themeChoice);
    });
    document.querySelectorAll("#settingsModal [data-font-size]").forEach((btn) => {
      btn.onclick = () => {
        const sz = btn.dataset.fontSize;
        state.bookSize = sz;
        localStorage.setItem("sh_book_size", sz);
        document.documentElement.style.setProperty("--book-size", sz);
        syncSettingsUI();
        if (state.view === "hub") render(false, false);
      };
    });

    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      btn.onclick = () => {
        if (!state.isAuthenticated) return;
        state.view = btn.dataset.railGo;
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

    // Tour Modal handlers
    document.getElementById("btnSkipTour").onclick = finishTourModal;
    document.getElementById("btnPrevTour").onclick = () => {
      if (state.tourStep > 0) { state.tourStep--; renderTourModal(); }
    };
    document.getElementById("btnNextTour").onclick = () => {
      if (state.tourStep < TOUR_STEPS.length - 1) { state.tourStep++; renderTourModal(); }
      else finishTourModal();
    };
    document.getElementById("btnReplayTour").onclick = () => {
      document.getElementById("settingsModal").classList.remove("open");
      openTourModal();
    };

    document.getElementById("railSettingsBtn").onclick = openSettingsModal;
    document.getElementById("mobileSettingsBtn").onclick = openSettingsModal;
    const settingsModal = document.getElementById("settingsModal");
    document.getElementById("btnCloseSettingsModal").onclick = () => settingsModal.classList.remove("open");
    settingsModal.onclick = (e) => { if (e.target === settingsModal) settingsModal.classList.remove("open"); };

    document.getElementById("btnSyncNow").onclick = async () => {
      await pullAndMerge(true, false);
      openSettingsModal();
    };

    document.getElementById("btnSwitchCode").onclick = async () => {
      const code = document.getElementById("inputUserCode").value.trim();
      if (!code) return;
      state.userCode = code;
      state.openPartsInitialized = false;
      localStorage.setItem(ACTIVE_USER_KEY, code);
      lastKnownRemoteUpdatedAt = "";
      state.profile = await loadLocalProfile(code);
      await saveLocalOnly(state.profile);
      await pullAndMerge(true, true);
      settingsModal.classList.remove("open");
      showToast(`حساب فعال: ${code}`);
      render(true, true);
    };

    document.getElementById("btnLogout").onclick = () => {
      localStorage.removeItem(ACTIVE_USER_KEY);
      lastKnownRemoteUpdatedAt = "";
      state.isAuthenticated = false;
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
        await saveAndSync(state.profile);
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

      // Course lessons (e.g., Psychiatry)
      for (const c of AVAILABLE_COURSES) {
        const unitData = state.courseChapterCache.get(`${c.id}:ch_001`);
        if (unitData) {
          for (const l of (unitData.comprehensive_lessons || [])) {
            if (`${l.title} ${unitData.title_fa} ${c.titleFa}`.toLowerCase().includes(q)) {
              hits.push({
                type: "course",
                courseId: c.id,
                unitId: unitData.unit_id,
                lessonId: l.lesson_id,
                label: l.title,
                sub: `${c.titleFa} · فصل ${unitData.number}`
              });
            }
          }
        }
      }

      // McGee chapters & micro lessons
      for (const part of state.index.parts) {
        const partName = part.title_fa || part.title;
        for (const ch of part.chapters) {
          const chName = ch.title_fa || ch.title;
          if (`${ch.title} ${ch.title_fa || ""}`.toLowerCase().includes(q)) {
            hits.push({ type: "mcgee", partId: part.id, chId: ch.id, label: `فصل ${ch.number}: ${chName}`, sub: partName });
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
          ${h.type === "course"
            ? `<span class="ico-slot-sm" style="color:var(--turquoise-bright);flex-shrink:0;">${Ico("comprehensive")}</span>`
            : `<img class="inline-sys-ico" src="${PART_WEB_ICONS[h.partId] || "icons/systems/intro.webp"}" alt="" />`
          }
          <span class="step-title"><strong>${escapeHtml(cleanTitle(h.label))}</strong><br><small style="color:var(--text-muted);">${escapeHtml(cleanTitle(h.sub))}</small></span>
        </button>
      `).join("") || `<div class="empty-state" style="padding:14px;">موردی پیدا نشد.</div>`;

      box.querySelectorAll("[data-gs-type]").forEach((btn) => {
        btn.onclick = () => {
          searchModal.classList.remove("open");
          if (btn.dataset.gsType === "course") {
            const [cId, uId, lId] = btn.dataset.gsCourse.split("|");
            openCourseLessonById(cId, uId, lId, "comprehensive", 0);
          } else if (btn.dataset.gsMid) {
            openMicroById(btn.dataset.gsMid, 0);
          } else {
            openChapter(btn.dataset.gsChid, 0, 0, true);
          }
        };
      });
    };

    document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeAllModals(); return; }
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey && e.key.toLowerCase() === "k") || e.key === "/") {
        e.preventDefault();
        openSearchModal();
        return;
      }
      if (state.view === "reader" && !document.querySelector(".modal-backdrop.open")) {
        if (e.key === "ArrowLeft") {
          const nxt = document.getElementById("btnSlideNext") || document.getElementById("btnCompleteMicro") || document.getElementById("btnNextLesson");
          if (nxt) nxt.click();
        } else if (e.key === "ArrowRight") {
          const prv = document.getElementById("btnSlidePrev");
          if (prv && !prv.disabled) prv.click();
        }
      } else if (state.view === "quiz" && !document.querySelector(".modal-backdrop.open")) {
        if (e.key === "ArrowLeft") {
          const nxt = document.getElementById("btnQuizNext");
          if (nxt && !nxt.disabled) nxt.click();
        } else if (e.key === "ArrowRight") {
          const prv = document.getElementById("btnQuizPrev");
          if (prv && !prv.disabled) prv.click();
        }
      }
    });

    window.addEventListener("popstate", () => applyHashRoute(location.hash));

    document.addEventListener("visibilitychange", () => {
      if (!state.isAuthenticated) return;
      if (document.visibilityState === "hidden") {
        if (pushDirty || Date.now() - lastLocalMutationAt < 5000) pushProfileNow(true);
      } else if (document.visibilityState === "visible") {
        pullAndMerge(false, true);
      }
    });
    window.addEventListener("pagehide", () => {
      if (state.isAuthenticated && state.profile && pushDirty) pushProfileNow(true);
    });
    window.addEventListener("focus", () => {
      if (state.isAuthenticated) pullAndMerge(false, true);
    });
    window.addEventListener("online", () => {
      if (!state.isAuthenticated) return;
      if (pushDirty) pushProfileNow(false);
      pullAndMerge(true, true);
    });
    setInterval(() => {
      if (document.visibilityState === "visible" && state.isAuthenticated) {
        if (pushDirty) pushProfileNow(false);
        else pullAndMerge(false, true);
      }
    }, 8000);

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
    document.getElementById("appRoot").innerHTML =
      `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}</div>`;
  });
})();
