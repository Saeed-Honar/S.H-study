/* Elite MD — Amorphous Clinical Roadmap, Graduated Cylinders, Full-Viewport Reader & Auto Sync */
(() => {
  "use strict";

  const PUZZLES_COMPLETE = 10;
  const ACTIVE_USER_KEY = "sh_active_user";
  let deferredInstallPrompt = null;

  const Ico = (name) => (window.SH_ICONS ? window.SH_ICONS.get(name) : "");

  function hasPersian(str) {
    return /[\u0600-\u06FF]/.test(String(str || ""));
  }

  function getActiveLogoSrc() {
    return localStorage.getItem("sh_custom_logo") || "icons/logo-96.png";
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

    const mergedNotes = remoteTime >= localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };

    const mergedBookmarks = { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) };
    const mergedSlideProg = { ...(localP.slideProgress || {}) };
    for (const [mid, val] of Object.entries(remoteP.slideProgress || {})) {
      mergedSlideProg[mid] = Math.max(mergedSlideProg[mid] || 0, Number(val) || 0);
    }

    const minPuzzles = Object.keys(mergedCompleted).length * PUZZLES_COMPLETE;

    return {
      ...newer,
      code: localP.code,
      displayName: newer.displayName || localP.displayName || localP.code,
      puzzles: Math.max(localP.puzzles || 0, remoteP.puzzles || 0, minPuzzles),
      completed: mergedCompleted,
      savedChunks: mergedChunks,
      deletedChunks: mergedDeleted,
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
      if (!quiet) showToast("همگام‌سازی خودکار با سرور کامل شد");
      return changed;
    } catch (_) {
      syncState = typeof navigator !== "undefined" && navigator.onLine === false ? "local" : "error";
      updateChrome();
      if (!quiet) showToast("خطا در اتصال به سرور همگام‌سازی");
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
    isAuthenticated: Boolean(localStorage.getItem(ACTIVE_USER_KEY)),
    userCode: localStorage.getItem(ACTIVE_USER_KEY) || "",
    profile: null,
    view: "hub", // "login" | "hub" | "roadmap" | "reader" | "saved"
    searchQuery: "",
    roadmapFilter: "all", // "all" | "incomplete" | "done"
    savedSearch: "",
    openParts: new Set(),
    openPartsInitialized: false,
    activeChapter: null,
    activeMicroIndex: 0,
    activeSlides: [],
    activeSlideIndex: 0,
    showFullMicro: false,
    mobileStepperOpen: window.innerWidth > 1024,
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
      return `#reader/${state.activeChapter.id}/${state.activeMicroIndex}/${state.activeSlideIndex}`;
    }
    if (state.view === "roadmap" || state.view === "saved") return `#${state.view}`;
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
      const chId = parts[1];
      const mIdx = Number(parts[2] || 0);
      const sIdx = Number(parts[3] || 0);
      if (chId) {
        await openChapter(chId, mIdx, sIdx, false);
        return;
      }
    }
    if (clean === "roadmap" || clean === "saved" || clean === "hub") {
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
    setTimeout(() => el.remove(), 2500);
  }

  function spawnConfetti() {
    const colors = ["#14b8a6", "#f5b841", "#34d399", "#60a5fa", "#fb7185"];
    for (let i = 0; i < 22; i++) {
      const p = document.createElement("div");
      p.className = "confetti-piece";
      p.style.left = `${15 + Math.random() * 70}vw`;
      p.style.top = `${15 + Math.random() * 25}vh`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1500);
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
        const plainPreview = chunkText.replace(/<\/?[^>]+>/g, "").replace(/\*\*|_/g, "");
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

    // Tighter target (~95 words per slide) so slides fill one viewport cleanly without vertical scrolling
    const maxWords = window.innerWidth <= 640 ? 78 : 98;
    const slides = [];
    let buf = [];
    let bufWords = 0;

    for (const blk of blocks) {
      const wc = blk.text.replace(/!\[[^\]]*\]\([^)]+\)/g, "").split(/\s+/).filter(Boolean).length;
      if (blk.heavy && buf.length > 0 && bufWords > 35) {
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
    STEPS: { title: "گام‌های معاینه", cls: "callout-steps" },
    CASE: { title: "سناریوی بالینی", cls: "callout-case" },
    GOLD: { title: "نکات طلایی", cls: "callout-gold" },
    SUMMARY: { title: "جمع‌بندی یکپارچه", cls: "callout-intuition" }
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

  /* ---------------- Data Loading & Navigation ---------------- */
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

  function setActiveMicro(microIdx, slideIdx = 0) {
    const ch = state.activeChapter;
    state.activeMicroIndex = Math.max(0, Math.min(microIdx, ch.micro_lessons.length - 1));
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const cleanMd = stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
    state.activeSlides = splitMarkdownIntoSlides(cleanMd);
    state.activeSlideIndex = Math.max(0, Math.min(slideIdx, state.activeSlides.length - 1));
    state.profile.lastPosition = {
      chapterId: ch.id,
      microId: micro.id,
      slideIdx: state.activeSlideIndex
    };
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
    state.activeChapter = ch;
    state.view = "reader";
    setActiveMicro(microIndex, slideIdx);
    saveAndSync(state.profile);
    render(true, pushHistory);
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

  /* ---------------- Chrome (Left Rail, Context Bar, Mobile Nav, 61min Timer) ---------------- */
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
    const savedCount = Object.keys(p.savedChunks || {}).length;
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
    if (elTimer) {
      elTimer.style.direction = "ltr";
      elTimer.textContent = `${totalMins}min`;
    }
    if (btnTimer) btnTimer.classList.toggle("timer-running", state.timerRunning && !state.timerPausedByUser);

    const ctxLabel = document.getElementById("contextLabel");
    if (ctxLabel) {
      if (state.view === "reader" && state.activeChapter) {
        const chName = state.activeChapter.title_fa || state.activeChapter.title;
        ctxLabel.textContent = `فصل ${state.activeChapter.number} · ${chName}`;
      } else if (state.view === "roadmap") {
        ctxLabel.textContent = "Elite MD · نقشه راه بالینی";
      } else if (state.view === "saved") {
        ctxLabel.textContent = `بانک مباحث مهم (${savedCount})`;
      } else {
        ctxLabel.textContent = `Elite MD · ${p.code}`;
      }
    }

    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      const target = btn.dataset.railGo;
      const isAct = state.view === target || (state.view === "reader" && target === "roadmap");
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
    showToast(state.timerRunning ? "ثبت خودکار دقایق مطالعه فعال شد" : "ثبت دقایق مطالعه متوقف شد");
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
        root.innerHTML = renderSavedHighlights();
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
          <h1 style="margin:0 0 6px;font-size:22px;color:var(--text-bright);">خوش آمدی به Elite MD</h1>
          <p style="margin:0 0 22px;font-size:13.5px;color:var(--text-muted);line-height:1.75;">
            شناسه کاربری اختصاصی خودت را وارد کن تا پیشرفت و مباحث مهم در همه دستگاه‌ها به‌صورت خودکار ذخیره بماند.
          </p>

          <div style="display:flex;flex-direction:column;gap:12px;">
            <input class="search-input" id="loginCodeInput" placeholder="نام یا کد کاربری..." autocomplete="username" style="direction:ltr;text-align:center;font-size:15px;padding:13px 16px;" />
            <button type="button" class="btn btn-primary" id="btnLoginSubmit" style="width:100%;min-height:48px;font-size:15px;">
              ورود به Elite MD ←
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 2. Compact, Icon-Only Home Hub ---------------- */
  function getContinueTarget() {
    const lp = state.profile.lastPosition;
    if (lp && state.microLookup.has(lp.microId)) {
      return { ...state.microLookup.get(lp.microId), microId: lp.microId, slideIdx: lp.slideIdx || 0 };
    }
    for (const part of state.index.parts) {
      for (const ch of part.chapters) {
        for (const m of ch.micro_titles) {
          if (!state.profile.completed[m.id]) {
            return { ...state.microLookup.get(m.id), microId: m.id, slideIdx: 0 };
          }
        }
      }
    }
    const firstCh = state.index.parts[0].chapters[0];
    return { ...state.microLookup.get(firstCh.micro_titles[0].id), microId: firstCh.micro_titles[0].id, slideIdx: 0 };
  }

  function shortenPartTitle(part) {
    const t = part.title_fa || part.title || "";
    return t.replace(/^بخش\s*[۰-۹0-9]+\s*:\s*/, "").trim();
  }

  function renderHub() {
    const p = state.profile;
    const idx = state.index;
    const doneTotal = Object.keys(p.completed || {}).length;
    const overallPct = Math.round((doneTotal / idx.total_micro_lessons) * 100);
    const savedCount = Object.keys(p.savedChunks || {}).length;
    const cont = getContinueTarget();
    const rank = window.SH_ICONS ? window.SH_ICONS.getMasteryRank(doneTotal, idx.total_micro_lessons) : { title: "کارورز بالینی", color: "#2dd4bf" };
    const syncLabel = syncState === "synced"
      ? "همگام‌سازی خودکار فعال"
      : (syncState === "syncing" ? "در حال همگام‌سازی..." : "آماده");

    return `
      <section class="card hub-banner">
        <div class="hub-top-strip">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="pill-sm" style="background:var(--turquoise-soft);color:var(--turquoise-glow);border-color:transparent;">
              <strong style="direction:ltr;display:inline-block;">${escapeHtml(p.code)}</strong>
            </span>
            <span class="hub-rank-badge" style="color:${rank.color};">
              <span class="ico-slot-xs">${Ico("stethoscope")}</span>
              <span>${escapeHtml(rank.title)}</span>
            </span>
            <span class="pill-sm" id="hubSyncBadge" style="cursor:pointer;">
              <span class="sync-dot-inline ${syncState}"></span>
              <span>${syncLabel}</span>
            </span>
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <div class="font-size-bar" title="اندازه فونت">
              <span style="font-size:11px;color:var(--text-muted);padding:0 5px;">Aa</span>
              <button type="button" class="font-opt ${state.bookSize === "14.5px" ? "active" : ""}" data-font-size="14.5px">کوچک</button>
              <button type="button" class="font-opt ${state.bookSize === "16px" ? "active" : ""}" data-font-size="16px">عادی</button>
              <button type="button" class="font-opt ${state.bookSize === "18px" ? "active" : ""}" data-font-size="18px">درشت</button>
            </div>
            <button type="button" class="btn btn-amber" id="btnHubResume" data-mid="${cont.microId}" data-sidx="${cont.slideIdx || 0}" style="padding:8px 16px;">
              ادامه مطالعه ←
            </button>
          </div>
        </div>

        <div class="hub-action-row">
          <div style="display:flex;flex-direction:column;justify-content:center;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;">
              <span>پیشرفت کل Elite MD (${doneTotal}/${idx.total_micro_lessons})</span>
              <strong style="color:var(--amber);font-variant-numeric:tabular-nums;">${overallPct}% · <span id="hubMinutesVal" style="direction:ltr;display:inline-block;">${p.totalMinutes || 0}min</span></strong>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar-fill" style="width:${overallPct}%"></div>
            </div>
          </div>

          <!-- Dedicated Highlights Vault Entry on Home Hub ONLY -->
          <div class="hub-vault-tile" data-go="saved" tabindex="0" role="button" aria-label="بانک مباحث مهم">
            <div class="hub-vault-left">
              <div class="hub-vault-icon">${Ico("highlightsVault")}</div>
              <div>
                <div style="font-weight:800;font-size:14.5px;color:var(--text-bright);">مباحث مهم</div>
                <div style="font-size:12px;color:var(--amber);font-weight:700;">${savedCount} مورد</div>
              </div>
            </div>
            <span style="color:var(--amber);font-weight:800;">←</span>
          </div>
        </div>
      </section>

      <!-- Compact Icon-Only Parts Grid (Zero descriptions, instant access!) -->
      <section class="hub-parts-grid">
        ${idx.parts.map((part) => {
          const accent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "#2dd4bf";
          const shortTitle = shortenPartTitle(part);
          return `
            <div class="hub-part-tile" data-hub-part="${part.id}" style="--part-accent:${accent};" tabindex="0" role="button">
              <div class="hub-part-thumb">
                <img src="${PART_WEB_ICONS[part.id] || "icons/systems/intro.webp"}" alt="${escapeHtml(shortTitle)}" loading="lazy" />
              </div>
              <div class="hub-part-num">بخش ${part.index}</div>
              <div class="hub-part-name">${escapeHtml(shortTitle)}</div>
            </div>
          `;
        }).join("")}
      </section>
    `;
  }

  /* ---------------- 3. Roadmap: Default Last Part Open + Filter + Amorphous & Water Cylinder ---------------- */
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
    state.openParts = new Set([cont.partId || "part_01"]);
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
      segs.push(`<path d="${d}" fill="none" stroke="rgba(22, 43, 77, 0.72)" stroke-width="9" stroke-linecap="round" />`);
      const innerColor = chDone ? "#34d399" : (chStarted ? accentColor : "#2b4674");
      const dash = chDone ? "" : (chStarted ? 'stroke-dasharray="10 6"' : 'stroke-dasharray="4 9"');
      segs.push(`<path d="${d}" fill="none" stroke="${innerColor}" stroke-width="${chDone ? 3.5 : 2.5}" stroke-linecap="round" ${dash} opacity="${chDone ? 0.92 : 0.78}" />`);
    }
    return `<svg class="winding-svg" viewBox="0 0 700 ${totalH}" preserveAspectRatio="xMidYMin meet">${segs.join("")}</svg>`;
  }

  function renderRoadmapPartsHtml(q) {
    ensureDefaultOpenPart();
    const cont = getContinueTarget();
    const activeChId = cont.chId;
    const isNarrow = window.innerWidth <= 580;
    const sinPattern = isNarrow ? [0, 12, 18, 12, 0, -12, -18, -12] : [0, 56, 82, 56, 0, -56, -82, -56];
    const filter = state.roadmapFilter;

    return state.index.parts.map((part) => {
      const partDisplayTitle = part.title_fa || part.title;
      const partAccent = window.SH_ICONS ? window.SH_ICONS.getPartAccent(part.id) : "#2dd4bf";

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
                <div class="part-pill-title">${escapeHtml(partDisplayTitle)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="pill-sm">${partChDone}/${part.chapters.length}</span>
              <span style="color:var(--text-muted);font-size:12px;">${isOpen ? "▲" : "▼"}</span>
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
                  const chTitleText = ch.title_fa || ch.title;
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
                          <div class="node-ch-meta">${ch.micro_count} پارت · ~${ch.read_minutes} min</div>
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
      <div class="roadmap-top">
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" class="btn" id="btnGoHub">→ صفحه اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">نقشه راه بالینی Elite MD</h2>
        </div>
        <div style="flex:1;max-width:340px;">
          <input class="search-input" id="searchInput" placeholder="جستجو در فصل‌ها..." value="${escapeHtml(state.searchQuery)}" />
        </div>
      </div>

      <div class="roadmap-filter-bar" role="group" aria-label="فیلتر مبحثی">
        <button type="button" class="filter-pill ${state.roadmapFilter === "all" ? "active" : ""}" data-rm-filter="all">همه فصل‌ها</button>
        <button type="button" class="filter-pill ${state.roadmapFilter === "incomplete" ? "active" : ""}" data-rm-filter="incomplete">در حال مطالعه / ناتمام</button>
        <button type="button" class="filter-pill ${state.roadmapFilter === "done" ? "active" : ""}" data-rm-filter="done">تکمیل‌شده</button>
      </div>

      <div id="roadmapPartsContainer">
        ${partsHtml || `<div class="card empty-state">فصلی با این فیلتر پیدا نشد.</div>`}
      </div>
    `;
  }

  /* ---------------- 4. Full-Viewport Reader (Green Next / Red Prev, Corner Toggle, Lock Copy) ---------------- */
  function renderReader() {
    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const p = state.profile;
    const chDone = ch.micro_lessons.filter((m) => p.completed?.[m.id]).length;
    const isDone = Boolean(p.completed?.[micro.id]);
    const hasNote = Boolean((p.notes?.[micro.id] || "").trim());

    const slides = state.activeSlides.length ? state.activeSlides : [micro.markdown];
    const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));
    const isLastSlide = sIdx >= slides.length - 1;
    const cleanFullMd = stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
    const contentToRender = state.showFullMicro ? cleanFullMd : slides[sIdx];
    const isPersianContent = ch.lang === "fa" || hasPersian(contentToRender) || hasPersian(micro.title);
    const chunkPrefix = state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`;
    const chDisplayTitle = ch.title_fa || ch.title;

    const canPrev = (!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0;

    return `
      <div class="reader-top-strip">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn" id="btnBackHub" style="padding:7px 14px;">
            <span class="ico-slot-xs">${Ico("hub")}</span>
            <span>صفحه اصلی</span>
          </button>
          <button type="button" class="btn" id="btnBackRoadmap" style="padding:7px 14px;">
            <span class="ico-slot-xs">${Ico("roadmap")}</span>
            <span>نقشه راه</span>
          </button>
        </div>
        <div class="pill-sm">
          پارت ${chDone} / ${ch.micro_lessons.length}
        </div>
      </div>

      <div class="reader-layout">
        <aside class="card stepper-panel">
          <div class="stepper-toggle-head" id="btnToggleStepper">
            <span style="font-weight:800;font-size:13px;color:var(--text-bright);">
              پارت‌های فصل (${micro.index} از ${ch.micro_lessons.length})
            </span>
            <span style="font-size:12px;color:var(--text-muted);">${window.innerWidth > 1024 ? "" : (state.mobileStepperOpen ? "▲" : "▼")}</span>
          </div>
          <div class="progress-bar-wrap" style="height:5px;margin-top:7px;">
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
                    <span class="step-title">${escapeHtml(m.title)}</span>
                  </button>
                `;
              }).join("")}
            </div>
          ` : ""}
        </aside>

        <article class="card lesson-card ${state.showFullMicro ? "full-scroll-mode" : ""}">
          <!-- Small Top-Left Corner Toggle (subtle tone close to background) -->
          <button type="button" class="btn-full-corner" id="btnToggleFullMicro">
            ${state.showFullMicro ? "صفحه‌به‌صفحه" : "نمایش یکجا"}
          </button>

          <div>
            <div class="lesson-header-row ${isPersianContent ? "rtl-head" : ""}">
              <div>
                <div class="lesson-kicker" style="${isPersianContent ? "font-family:var(--font-ui);" : ""}">
                  <img class="inline-sys-ico" src="${PART_WEB_ICONS[ch.part_id] || "icons/systems/intro.webp"}" alt="" />
                  <span>فصل ${ch.number} · ${escapeHtml(chDisplayTitle)}</span>
                </div>
                <h1 class="lesson-h1">${escapeHtml(micro.title)}</h1>
                <div class="lesson-chips">
                  <span>~${micro.read_minutes} min</span>
                  ${isDone ? `<span>•</span><span style="color:var(--emerald-bright);font-weight:700;">تکمیل شد</span>` : ""}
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

          <!-- Clean Bottom Controls: Red قبلی | Center Slide Progress | Green بعدی -->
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
                <div class="slide-count-lbl">${sIdx + 1} / ${slides.length}</div>
              ` : `<div class="slide-count-lbl">${state.showFullMicro ? "نمای کامل" : "1 / 1"}</div>`}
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

  /* ---------------- 5. Hierarchical Saved Highlights ---------------- */
  function renderSavedTreeInner(q) {
    const allChunks = Object.values(state.profile.savedChunks || {});
    const filtered = allChunks.filter((c) => {
      if (!q) return true;
      return (
        c.text.toLowerCase().includes(q) ||
        c.chapterTitle.toLowerCase().includes(q) ||
        c.microTitle.toLowerCase().includes(q) ||
        c.partTitle.toLowerCase().includes(q)
      );
    });

    const tree = new Map();
    for (const item of filtered) {
      const pKey = item.partId || "part_00";
      if (!tree.has(pKey)) tree.set(pKey, { partTitle: item.partTitle || "بخش کتاب", chapters: new Map() });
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
          <div style="font-weight:700;color:var(--text-bright);margin-bottom:6px;">
            ${allChunks.length ? "موردی با این عبارت پیدا نشد" : "هنوز مبحث مهمی ذخیره نشده است"}
          </div>
          <small>داخل درسنامه روی هر جمله مهم Double-click کن تا با تیتر و فصلش اینجا دسته‌بندی شود.</small>
        </div>
      `;
    }

    return sortedParts.map(([pId, pNode]) => {
      const sortedChs = [...pNode.chapters.entries()].sort((a, b) => a[1].chapterNum - b[1].chapterNum);
      return `
        <section class="saved-tree-part">
          <div class="saved-part-head" style="display:flex;align-items:center;gap:10px;${hasPersian(pNode.partTitle) ? "direction:rtl;text-align:right;font-family:var(--font-ui);" : ""}">
            <img class="inline-sys-ico" src="${PART_WEB_ICONS[pId] || "icons/systems/intro.webp"}" alt="" />
            <span>${escapeHtml(pNode.partTitle)}</span>
          </div>
          ${sortedChs.map(([, cNode]) => `
            <div class="saved-tree-ch">
              <div class="saved-ch-head" style="${hasPersian(cNode.chapterTitle) ? "direction:rtl;text-align:right;font-family:var(--font-ui);" : ""}">فصل ${cNode.chapterNum}: ${escapeHtml(cNode.chapterTitle)}</div>
              ${[...cNode.micros.entries()].map(([mId, mNode]) => `
                <div class="saved-tree-heading" style="${hasPersian(mNode.microTitle) ? "direction:rtl;text-align:right;border-left:none;border-right:3px solid var(--hl-line);padding-left:0;padding-right:10px;" : ""}">
                  <div class="saved-micro-title">${escapeHtml(mNode.microTitle)}</div>
                  ${mNode.items.map((it) => `
                    <div class="saved-quote-card" style="${hasPersian(it.text) ? "direction:rtl;text-align:right;font-family:var(--font-fa-book);" : ""}">
                      <div>${escapeHtml(it.text)}</div>
                      <div class="saved-quote-actions">
                        <button type="button" class="pill-sm" data-jump-chunk-mid="${escapeHtml(mId)}" data-jump-chunk-sidx="${it.slideIdx || 0}" style="cursor:pointer;color:var(--indigo);">
                          ↗ رفتن به این صفحه
                        </button>
                        <button type="button" class="pill-sm" data-del-chunk="${escapeHtml(it.id)}" style="cursor:pointer;color:var(--rose-bright);">
                          <span class="ico-slot-xs">${Ico("trash")}</span>
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  `).join("")}
                </div>
              `).join("")}
            </div>
          `).join("")}
        </section>
      `;
    }).join("");
  }

  function renderSavedHighlights() {
    const allChunks = Object.values(state.profile.savedChunks || {});
    const q = state.savedSearch.trim().toLowerCase();

    return `
      <div class="roadmap-top">
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" class="btn" id="btnGoHub">→ صفحه اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">مباحث مهم ذخیره‌شده (${allChunks.length})</h2>
        </div>
        <div style="flex:1;max-width:340px;">
          <input class="search-input" id="savedSearchInput" placeholder="جستجو در مباحث مهم..." value="${escapeHtml(state.savedSearch)}" />
        </div>
      </div>

      <div id="savedTreeContainer">
        ${renderSavedTreeInner(q)}
      </div>
    `;
  }

  /* ---------------- Onboarding Tour Modal ---------------- */
  const TOUR_STEPS = [
    {
      title: "به Elite MD خوش آمدی",
      body: "مسیر کل کتاب مک‌گی به‌صورت بخش‌به‌بخش با آیکون‌های آمورف و استوانه‌های مدرج آب چیده شده تا دقیق ببینی از هر فصل چند پارت کامل شده است."
    },
    {
      title: "هایلایت و ذخیره فقط با Double-Click",
      body: "در محیط مطالعه، انتخاب و کپی معمولی متن برای تمرکز بیشتر بسته شده است. روی هر جمله یا نکته مهم Double-click (یا دو بار لمس) کن تا بدون شلوغی، زیر تیتر و فصلش به «مباحث مهم» منتقل شود."
    },
    {
      title: "صفحه‌به‌صفحه و همگام‌سازی خودکار",
      body: "مطالب کوتاه و در قد یک صفحه نمایش داده می‌شوند؛ با «بعدی» (سبز) و «قبلی» (قرمز) جلو برو، زمان مطالعه دقیقه‌ای (`min`) و پیشرفتت خودکار در حساب کاربری‌ات سینک می‌شود."
    }
  ];

  function renderTourModal() {
    const step = TOUR_STEPS[state.tourStep] || TOUR_STEPS[0];
    document.getElementById("tourStepBody").innerHTML = `
      <div style="font-size:16px;font-weight:800;color:var(--turquoise-glow);margin-bottom:8px;">${step.title}</div>
      <div style="font-size:13.5px;color:var(--text);">${step.body}</div>
    `;
    document.getElementById("tourDots").innerHTML = TOUR_STEPS.map(
      (_, i) => `<span class="tour-dot ${i === state.tourStep ? "active" : ""}"></span>`
    ).join("");
    const prevBtn = document.getElementById("btnPrevTour");
    const nextBtn = document.getElementById("btnNextTour");
    prevBtn.style.display = state.tourStep === 0 ? "none" : "inline-flex";
    nextBtn.textContent = state.tourStep === TOUR_STEPS.length - 1 ? "شروع مطالعه ←" : "بعدی ←";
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
      if (!cleanCode) { showToast("لطفاً شناسه کاربری بنویس"); codeInput.focus(); return; }
      btn.disabled = true;
      btn.textContent = "در حال اتصال و بارگذاری...";

      state.userCode = cleanCode;
      state.isAuthenticated = true;
      state.openPartsInitialized = false;
      localStorage.setItem(ACTIVE_USER_KEY, cleanCode);

      state.profile = await loadLocalProfile(cleanCode);
      await saveLocalOnly(state.profile);
      await fetchIndex();
      await pullAndMerge(true, true);
      state.view = "hub";
      render(true, true);
    };

    btn.onclick = doLogin;
    codeInput.onkeydown = (e) => { if (e.key === "Enter") doLogin(); };
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) btnRes.onclick = () => openMicroById(btnRes.dataset.mid, Number(btnRes.dataset.sidx || 0));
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

    document.querySelectorAll("[data-go]").forEach((card) => {
      const go = () => { state.view = card.dataset.go; render(); };
      card.onclick = go;
      card.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
    });

    document.querySelectorAll("[data-hub-part]").forEach((tile) => {
      const goPart = () => {
        const pid = tile.dataset.hubPart;
        state.openPartsInitialized = true;
        state.openParts = new Set([pid]);
        state.roadmapFilter = "all";
        state.view = "roadmap";
        render(false, true);
        setTimeout(() => {
          const sec = document.getElementById(`partSection_${pid}`);
          if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
      };
      tile.onclick = goPart;
      tile.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goPart(); } };
    });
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
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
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
    document.getElementById("btnBackHub").onclick = () => { state.view = "hub"; render(); };
    document.getElementById("btnBackRoadmap").onclick = () => { state.view = "roadmap"; render(); };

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

      // Reliable touch double-tap support on mobile/tablet even with user-select: none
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
          showToast(`+${PUZZLES_COMPLETE} امتیاز جدید`);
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

  function bindSavedTreeListeners() {
    const container = document.getElementById("savedTreeContainer");
    if (!container) return;
    container.querySelectorAll("[data-jump-chunk-mid]").forEach((btn) => {
      btn.onclick = () => openMicroById(btn.dataset.jumpChunkMid, Number(btn.dataset.jumpChunkSidx || 0));
    });
    container.querySelectorAll("[data-del-chunk]").forEach((btn) => {
      btn.onclick = async () => {
        const cid = btn.dataset.delChunk;
        delete state.profile.savedChunks[cid];
        if (!state.profile.deletedChunks) state.profile.deletedChunks = {};
        state.profile.deletedChunks[cid] = Date.now();
        await saveAndSync(state.profile);
        container.innerHTML = renderSavedTreeInner(state.savedSearch.trim().toLowerCase());
        bindSavedTreeListeners();
        updateChrome();
      };
    });
  }

  function bindSavedEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    const sIn = document.getElementById("savedSearchInput");
    if (sIn) {
      sIn.oninput = () => {
        state.savedSearch = sIn.value;
        const container = document.getElementById("savedTreeContainer");
        if (container) {
          container.innerHTML = renderSavedTreeInner(state.savedSearch.trim().toLowerCase());
          bindSavedTreeListeners();
        }
      };
    }
    bindSavedTreeListeners();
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
    const isLight = document.body.classList.contains("theme-light");
    const dBtn = document.getElementById("setThemeDark");
    const lBtn = document.getElementById("setThemeLight");
    if (dBtn) dBtn.classList.toggle("active", !isLight);
    if (lBtn) lBtn.classList.toggle("active", isLight);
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
    document.getElementById("modalSavedChunks").textContent = Object.keys(state.profile.savedChunks || {}).length;
    document.getElementById("modalMinutes").textContent = `${state.profile.totalMinutes || 0}min`;
    document.getElementById("modalSyncStatus").textContent =
      syncState === "synced" ? "همگام و به‌روز (خودکار)" : (syncState === "syncing" ? "در حال همگام‌سازی" : (syncState === "error" ? "خطا در اتصال" : "محلی آماده"));
    syncSettingsUI();
    modal.classList.add("open");
  }

  function closeAllModals() {
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
  }

  async function init() {
    hydrateStaticIcons();
    document.documentElement.style.setProperty("--book-size", state.bookSize);
    if (localStorage.getItem("mcgee_theme") === "light") {
      document.body.classList.add("theme-light");
    }

    const applyTheme = (mode) => {
      const isLight = mode === "light";
      document.body.classList.toggle("theme-light", isLight);
      localStorage.setItem("mcgee_theme", isLight ? "light" : "dark");
      syncSettingsUI();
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
    const openSearchModal = () => {
      if (!state.isAuthenticated) return;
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
      for (const part of state.index.parts) {
        const partName = part.title_fa || part.title;
        for (const ch of part.chapters) {
          const chName = ch.title_fa || ch.title;
          if (`${ch.title} ${ch.title_fa || ""}`.toLowerCase().includes(q)) {
            hits.push({ partId: part.id, chId: ch.id, label: `فصل ${ch.number}: ${chName}`, sub: partName });
          }
          for (const m of ch.micro_titles) {
            if (m.title.toLowerCase().includes(q)) {
              hits.push({ partId: part.id, mid: m.id, label: m.title, sub: `فصل ${ch.number}: ${chName}` });
            }
          }
        }
      }
      box.innerHTML = hits.slice(0, 18).map((h) => `
        <button type="button" class="step-item ${hasPersian(h.label) ? "rtl-step" : ""}" data-gs-chid="${h.chId || ""}" data-gs-mid="${h.mid || ""}">
          <img class="inline-sys-ico" src="${PART_WEB_ICONS[h.partId] || "icons/systems/intro.webp"}" alt="" />
          <span class="step-title"><strong>${escapeHtml(h.label)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(h.sub)}</small></span>
        </button>
      `).join("") || `<div class="empty-state" style="padding:14px;">موردی پیدا نشد.</div>`;
      box.querySelectorAll("[data-gs-chid]").forEach((btn) => {
        btn.onclick = () => {
          searchModal.classList.remove("open");
          if (btn.dataset.gsMid) openMicroById(btn.dataset.gsMid, 0);
          else openChapter(btn.dataset.gsChid, 0, 0, true);
        };
      });
    };

    document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");

    // Keyboard ergonomics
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
      await fetchIndex();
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
