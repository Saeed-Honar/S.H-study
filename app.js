/* S.H Study — Clean Micro-Lesson & Supabase Sync App (v3) */
(() => {
  "use strict";

  const PUZZLES_COMPLETE = 10;
  const PUZZLES_REVIEW = 5;

  const PART_COLORS = [
    "#4fd1c5", "#60a5fa", "#34d399", "#fbbf24", "#a78bfa",
    "#38bdf8", "#f472b6", "#fb7185", "#2dd4bf", "#818cf8",
    "#4ade80", "#facc15", "#c084fc", "#38bdf8", "#94a3b8"
  ];

  /* ---------------- Supabase Config & Cloud Sync ---------------- */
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

  let syncState = "local"; // "local" | "syncing" | "synced" | "error"
  let syncTimer = null;

  async function supabaseFetchProfile(code) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) return null;
    const endpoint = `${cfg.url}/rest/v1/study_profiles?code=eq.${encodeURIComponent(code)}&select=*`;
    const resp = await fetch(endpoint, {
      headers: supabaseHeaders(cfg.anonKey)
    });
    if (!resp.ok) throw new Error(`Supabase GET ${resp.status}`);
    const rows = await resp.json();
    return rows && rows.length ? rows[0] : null;
  }

  async function supabaseUpsertProfile(profile) {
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
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: supabaseHeaders(cfg.anonKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      }),
      body: JSON.stringify(body)
    });
    if (!resp.ok) throw new Error(`Supabase UPSERT ${resp.status}`);
    return true;
  }

  function mergeProfiles(localP, remoteData) {
    if (!remoteData) return localP;
    const remoteP = { ...defaultProfile(localP.code, localP.displayName), ...remoteData };
    const localTime = Date.parse(localP.updatedAt || 0) || 0;
    const remoteTime = Date.parse(remoteP.updatedAt || 0) || 0;
    const newer = remoteTime > localTime ? remoteP : localP;

    const mergedCompleted = { ...localP.completed, ...remoteP.completed };
    const mergedReviews = { ...localP.reviews };
    for (const [k, v] of Object.entries(remoteP.reviews || {})) {
      mergedReviews[k] = Math.max(mergedReviews[k] || 0, v || 0);
    }
    const mergedChunks = { ...(localP.savedChunks || {}), ...(remoteP.savedChunks || {}) };
    const mergedNotes = remoteTime > localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };
    const mergedBookmarks = { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) };

    return {
      ...newer,
      code: localP.code,
      displayName: newer.displayName || localP.displayName || localP.code,
      puzzles: Math.max(localP.puzzles || 0, remoteP.puzzles || 0),
      completed: mergedCompleted,
      reviews: mergedReviews,
      savedChunks: mergedChunks,
      notes: mergedNotes,
      bookmarks: mergedBookmarks,
      totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
      streak: (remoteP.streak?.count || 0) > (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
      updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
    };
  }

  async function syncWithSupabase(quiet = true) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile) {
      syncState = "local";
      updateHud();
      return;
    }
    try {
      syncState = "syncing";
      updateHud();
      const row = await supabaseFetchProfile(state.profile.code);
      if (row && row.data) {
        state.profile = mergeProfiles(state.profile, row.data);
        await saveLocalOnly(state.profile);
      }
      await supabaseUpsertProfile(state.profile);
      syncState = "synced";
      updateHud();
      if (!quiet) showToast("همگام‌سازی ابری با موفقیت انجام شد ☁️");
    } catch (_) {
      syncState = "error";
      updateHud();
      if (!quiet) showToast("خطا در اتصال به Supabase (تنظیمات یا اینترنت را چک کنید)");
    }
  }

  function scheduleCloudPush() {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile) return;
    syncState = "syncing";
    updateHud();
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      try {
        await supabaseUpsertProfile(state.profile);
        syncState = "synced";
      } catch (_) {
        syncState = "error";
      }
      updateHud();
    }, 700);
  }

  /* ---------------- IndexedDB + LocalStorage Persistence ---------------- */
  const DB_NAME = "mcgee_study_db";
  const STORE_NAME = "profiles";
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!("indexedDB" in window)) {
        resolve(null);
        return;
      }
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

  function defaultProfile(code, displayName = "") {
    return {
      code,
      displayName: displayName || code,
      puzzles: 0,
      completed: {},
      reviews: {}, // { microId: count }
      bookmarks: {},
      notes: {},
      savedChunks: {},
      totalMinutes: 0,
      lastPosition: null,
      streak: { count: 0, lastDate: null },
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeProfile(raw, code, displayName = "") {
    const p = { ...defaultProfile(code, displayName), ...raw };
    if (displayName && !raw.displayName) p.displayName = displayName;
    // Migrate legacy profiles cleanly
    if (!p.reviews) p.reviews = {};
    for (const mid of Object.keys(p.completed || {})) {
      if (!p.reviews[mid]) p.reviews[mid] = 1;
    }
    if (typeof p.puzzles !== "number") {
      p.puzzles = Object.keys(p.completed || {}).length * PUZZLES_COMPLETE;
    }
    return p;
  }

  async function loadProfile(code, displayName = "") {
    const db = await openDB();
    if (db) {
      const fromDb = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(code);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (fromDb) return normalizeProfile(fromDb, code, displayName);
    }
    try {
      const raw = localStorage.getItem(`mcgee_profile_${code}`);
      if (raw) return normalizeProfile(JSON.parse(raw), code, displayName);
    } catch (_) {}
    return defaultProfile(code, displayName);
  }

  async function saveLocalOnly(profile) {
    try {
      localStorage.setItem(`mcgee_profile_${profile.code}`, JSON.stringify(profile));
      const known = JSON.parse(localStorage.getItem("mcgee_known_codes") || "[]");
      const entry = {
        code: profile.code,
        displayName: profile.displayName || profile.code,
        puzzles: profile.puzzles || 0
      };
      const nextKnown = [entry, ...known.filter((k) => k.code !== profile.code)].slice(0, 8);
      localStorage.setItem("mcgee_known_codes", JSON.stringify(nextKnown));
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

  async function saveProfile(profile) {
    profile.updatedAt = new Date().toISOString();
    await saveLocalOnly(profile);
    scheduleCloudPush();
  }

  function getKnownProfiles() {
    try {
      const known = JSON.parse(localStorage.getItem("mcgee_known_codes") || "[]");
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("mcgee_profile_")) {
          const code = k.replace("mcgee_profile_", "");
          if (!known.some((x) => x.code === code)) {
            const parsed = JSON.parse(localStorage.getItem(k) || "{}");
            known.push({
              code,
              displayName: parsed.displayName || code,
              puzzles: parsed.puzzles ?? (Object.keys(parsed.completed || {}).length * PUZZLES_COMPLETE)
            });
          }
        }
      }
      return known;
    } catch (_) {
      return [];
    }
  }

  /* ---------------- App State ---------------- */
  const state = {
    index: null,
    chapterCache: new Map(),
    microLookup: new Map(),
    isAuthenticated: Boolean(localStorage.getItem("mcgee_logged_in_code")),
    userCode: localStorage.getItem("mcgee_logged_in_code") || "",
    profile: null,
    view: "hub", // "login" | "hub" | "roadmap" | "reader" | "saved"
    searchQuery: "",
    savedSearch: "",
    openParts: new Set(["part_01", "part_03"]),
    activeChapter: null,
    activeMicroIndex: 0,
    activeSlides: [],
    activeSlideIndex: 0,
    showFullMicro: false,
    mobileStepperOpen: window.innerWidth > 960,
    keyPointsOpen: true,
    refsOpen: false,
    bookSize: localStorage.getItem("sh_book_size") || "16px",
    timerRunning: false,
    timerSeconds: 0,
    timerInterval: null
  };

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
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function spawnConfetti() {
    const colors = ["#4fd1c5", "#34d399", "#fbbf24", "#60a5fa"];
    for (let i = 0; i < 20; i++) {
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

  function totalReviewsCount(profile) {
    return Object.values(profile.reviews || {}).reduce((acc, n) => acc + (Number(n) || 0), 0);
  }

  /* ---------------- Smart Information-Unit Chunker (Double-Click Save) ---------------- */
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
      .split(/(?<=[.!?])\s+(?=[A-Z0-9(“"']|\*\*)/)
      .map((s) => s.replace(/\u0001/g, ".").trim())
      .filter(Boolean);

    const refined = [];
    for (const sent of rawSentences) {
      const wc = sent.split(/\s+/).length;
      if (wc > 38 && sent.includes(";")) {
        const parts = sent.split(/;\s+/).map((x, idx, arr) => (idx < arr.length - 1 ? `${x};` : x)).filter(Boolean);
        refined.push(...parts);
      } else if (wc > 45 && /,\s+(?:whereas|however|although|therefore)\s+/i.test(sent)) {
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
      if (!buf) {
        buf = piece;
      } else if ((bWords < 11 || pWords < 10) && bWords + pWords <= 34) {
        buf = `${buf} ${piece}`;
      } else {
        chunks.push(buf);
        buf = piece;
      }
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
        return `<span class="info-chunk ${isSaved ? "saved" : ""}" data-chunk-id="${cid}" data-chunk-text="${escapeHtml(plainPreview)}" title="دابل‌کلیک برای ذخیره/حذف این نکته">${formatInline(chunkText)}</span>`;
      })
      .join(" ");
  }

  /* ---------------- Paged Slide Splitter ---------------- */
  function splitMarkdownIntoSlides(md) {
    if (!md) return [""];
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) { i++; continue; }

      if (/^#{1,4}\s+/.test(trimmed)) {
        const hLine = lines[i];
        i++;
        while (i < lines.length && !lines[i].trim()) i++;
        const nextLines = [hLine, ""];
        if (i < lines.length) {
          if (lines[i].trim().startsWith("|")) {
            while (i < lines.length && lines[i].trim().startsWith("|")) { nextLines.push(lines[i]); i++; }
          } else {
            while (i < lines.length && lines[i].trim()) { nextLines.push(lines[i]); i++; }
          }
        }
        blocks.push({ text: nextLines.join("\n"), isTableOrImg: false });
        continue;
      }

      if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
        const tLines = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) { tLines.push(lines[i]); i++; }
        blocks.push({ text: tLines.join("\n"), isTableOrImg: true });
        continue;
      }

      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        blocks.push({ text: trimmed, isTableOrImg: true });
        i++;
        continue;
      }

      const bLines = [];
      const isList = /^([-*+]|\d+\.)\s+/.test(trimmed);
      while (i < lines.length && lines[i].trim()) {
        if (!isList && /^([-*+]|\d+\.|#{1,4}\s+|!\[|\|)/.test(lines[i].trim()) && bLines.length > 0) break;
        bLines.push(lines[i]);
        i++;
      }
      blocks.push({ text: bLines.join("\n"), isTableOrImg: false });
    }

    if (!blocks.length) return [md];

    const slides = [];
    let buf = [];
    let bufWords = 0;

    for (const blk of blocks) {
      const wc = blk.text.replace(/!\[[^\]]*\]\([^)]+\)/g, "").split(/\s+/).filter(Boolean).length;
      if (blk.isTableOrImg && buf.length > 0 && bufWords > 70) {
        slides.push(buf.join("\n\n"));
        buf = [blk.text];
        bufWords = wc;
      } else if (buf.length > 0 && bufWords + wc > 145) {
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

  /* ---------------- Safe Markdown Renderer ---------------- */
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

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
      return `<img src="${cleanUrl}" alt="${alt}" loading="lazy" data-zoom="${cleanUrl}" />`;
    });
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\s(])_([^_]+)_([\s.,;:)!?]|$)/g, "$1<em>$2</em>$3");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/@@TAG(\d+)@@/g, (_, idx) => tokens[Number(idx)] || "");
    return out;
  }

  function renderMarkdown(md, chunkPrefix = "", enableChunks = false) {
    if (!md) return "";
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let i = 0;
    let blockCounter = 0;

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) { i++; continue; }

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
        blockCounter++;
        html.push(`<blockquote>${renderChunkedInline(bq.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</blockquote>`);
        continue;
      }

      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        html.push(`<div>${formatInline(trimmed)}</div>`);
        i++;
        continue;
      }

      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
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
            chTitle: ch.title,
            chNum: ch.number,
            microTitle: m.title,
            readMinutes: m.read_minutes,
            partId: part.id,
            partTitle: part.title
          });
        }
      }
    }
  }

  function setActiveMicro(microIdx, slideIdx = 0) {
    const ch = state.activeChapter;
    state.activeMicroIndex = Math.max(0, Math.min(microIdx, ch.micro_lessons.length - 1));
    state.keyPointsOpen = state.activeMicroIndex === 0;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    state.activeSlides = splitMarkdownIntoSlides(micro.markdown);
    state.activeSlideIndex = Math.max(0, Math.min(slideIdx, state.activeSlides.length - 1));
    state.profile.lastPosition = {
      chapterId: ch.id,
      microId: micro.id,
      slideIdx: state.activeSlideIndex
    };
  }

  async function openChapter(chId, microIndex = 0, slideIdx = 0) {
    let ch = state.chapterCache.get(chId);
    if (!ch) {
      const resp = await fetch(`data/chapters/${chId}.json`);
      if (!resp.ok) { showToast("خطا در بارگذاری فصل"); return; }
      ch = await resp.json();
      state.chapterCache.set(chId, ch);
    }
    state.activeChapter = ch;
    state.view = "reader";
    state.refsOpen = false;
    setActiveMicro(microIndex, slideIdx);
    await saveProfile(state.profile);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function openMicroById(microId, slideIdx = 0) {
    const meta = state.microLookup.get(microId);
    if (!meta) return;
    await openChapter(meta.chId, 0, 0);
    const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
    if (idx >= 0) {
      setActiveMicro(idx, slideIdx);
      await saveProfile(state.profile);
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  /* ---------------- HUD & Timer ---------------- */
  function updateHud() {
    const topbar = document.getElementById("topbar");
    if (!state.isAuthenticated || !state.profile) {
      topbar.style.display = "none";
      return;
    }
    topbar.style.display = "";
    const p = state.profile;
    const elCode = document.getElementById("hudUserCode");
    const elPuzzle = document.getElementById("hudPuzzleText");
    const elStreak = document.getElementById("hudStreakText");
    if (elCode) elCode.textContent = p.code;
    if (elPuzzle) elPuzzle.textContent = `${p.puzzles || 0}`;
    if (elStreak) elStreak.textContent = `${p.streak?.count || 0} روز`;

    const dotMap = { local: "⚪", syncing: "🟡", synced: "🟢", error: "🔴" };
    const dotTitle = {
      local: "ذخیره محلی (برای سینک ابری روی دکمه کد کاربری بزن)",
      syncing: "در حال همگام‌سازی ابری...",
      synced: "همگام‌سازی ابری متصل و به‌روز",
      error: "خطا در همگام‌سازی ابری"
    };
    const dotEl = document.getElementById("hudSyncDot");
    if (dotEl) {
      dotEl.textContent = dotMap[syncState] || "⚪";
      dotEl.title = dotTitle[syncState] || "";
    }

    const mins = String(Math.floor(state.timerSeconds / 60)).padStart(2, "0");
    const secs = String(state.timerSeconds % 60).padStart(2, "0");
    const btnTimer = document.getElementById("btnTimer");
    const elTimer = document.getElementById("hudTimerText");
    if (elTimer) elTimer.textContent = `${mins}:${secs}`;
    if (btnTimer) btnTimer.classList.toggle("timer-running", state.timerRunning);
  }

  function toggleTimer() {
    if (state.timerRunning) {
      clearInterval(state.timerInterval);
      state.timerRunning = false;
      updateHud();
      return;
    }
    state.timerRunning = true;
    state.timerInterval = setInterval(async () => {
      state.timerSeconds++;
      if (state.timerSeconds % 60 === 0 && state.profile) {
        state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
        touchStreak();
        await saveProfile(state.profile);
        if (state.view === "hub") render();
      }
      updateHud();
    }, 1000);
    updateHud();
  }

  /* ---------------- Master Render ---------------- */
  function render() {
    updateHud();
    const root = document.getElementById("appRoot");

    if (!state.isAuthenticated || !state.profile || state.view === "login") {
      root.innerHTML = renderLogin();
      bindLoginEvents();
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
        break;
    }
  }

  /* ---------------- 1. Login Gate ---------------- */
  function renderLogin() {
    const known = getKnownProfiles();
    return `
      <div class="login-shell">
        <div class="card login-card">
          <div class="login-logo-row">
            <div class="brand-logo" style="width:48px;height:48px;font-size:18px;">SH</div>
            <div>
              <h1 style="margin:0;font-size:20px;color:var(--text-bright);">ورود به دستیار مطالعه S.H</h1>
              <div style="font-size:12.5px;color:var(--text-muted);">میکرودرسنامه بالینی با همگام‌سازی کد کاربری</div>
            </div>
          </div>

          <p style="font-size:13.5px;color:var(--text-muted);margin:0 0 16px;">
            کد کاربری اختصاصی خودت را وارد کن تا امتیازهای 🧩، تعداد مرورها، پیشرفت صفحات و نکات دابل‌کلیک دقیقاً برای همان کد ثبت شوند.
          </p>

          <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">کد کاربری (User Code)</label>
              <input class="search-input" id="loginCodeInput" placeholder="مثلاً: SAEED-01" value="${escapeHtml(localStorage.getItem("mcgee_last_code") || "SAEED-01")}" style="direction:ltr;text-align:left;" />
            </div>
            <div>
              <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">نام نمایشی (اختیاری)</label>
              <input class="search-input" id="loginNameInput" placeholder="مثلاً: سعید" />
            </div>
            <div style="display:flex;gap:8px;margin-top:4px;">
              <button class="btn btn-primary" id="btnLoginSubmit" style="flex:1;">ورود ←</button>
              <button class="btn" id="btnGenCode" title="ساخت کد جدید">🎲 کد تصادفی</button>
            </div>
          </div>

          ${known.length ? `
            <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">
              <div style="font-size:12px;color:var(--text-muted);font-weight:700;">کدهای ذخیره‌شده روی این دستگاه:</div>
              <div class="login-chips">
                ${known.map((k) => `
                  <button class="profile-chip" data-quick-code="${escapeHtml(k.code)}" data-quick-name="${escapeHtml(k.displayName || k.code)}">
                    <span>👤</span>
                    <span style="direction:ltr;">${escapeHtml(k.code)}</span>
                    <span style="color:var(--accent);font-size:11px;">(${k.puzzles || 0} 🧩)</span>
                  </button>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  /* ---------------- 2. Clean Medofast-Style Home Hub ---------------- */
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

  function renderHub() {
    const p = state.profile;
    const idx = state.index;
    const doneTotal = Object.keys(p.completed).length;
    const overallPct = Math.round((doneTotal / idx.total_micro_lessons) * 100);
    const totalRevs = totalReviewsCount(p);
    const savedCount = Object.keys(p.savedChunks || {}).length;
    const cont = getContinueTarget();
    const cfg = getSupabaseConfig();

    return `
      <section class="card hub-banner">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div>
            <span class="pill-sm" style="background:var(--accent-soft);color:var(--accent);border-color:transparent;">
              👋 سلام ${escapeHtml(p.displayName || p.code)} · کد: <span style="direction:ltr;">${escapeHtml(p.code)}</span>
            </span>
          </div>
          <span class="pill-sm" id="hubSyncBadge" style="cursor:pointer;">
            ${cfg.enabled ? (syncState === "synced" ? "🟢 همگام‌سازی ابری فعال" : "☁️ اتصال ابری آماده") : "⚪ ذخیره محلی (تنظیم Supabase)"}
          </span>
        </div>

        <div>
          <h1 style="margin:0 0 4px;font-size:21px;color:var(--text-bright);">پنل مطالعه بالینی</h1>
          <p style="margin:0;font-size:13.5px;color:var(--text-muted);">
            با اتمام هر میکرودرسنامه <strong style="color:var(--accent);">۱۰ 🧩</strong> و با هر مرور مجدد <strong style="color:var(--accent);">۵ 🧩</strong> بگیر.
          </p>
        </div>

        <div class="hub-stats-grid">
          <div class="mini-stat">
            <div class="mini-stat-val" style="color:var(--accent);">${p.puzzles || 0} 🧩</div>
            <div class="mini-stat-lbl">امتیاز کل</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${doneTotal} / ${idx.total_micro_lessons}</div>
            <div class="mini-stat-lbl">ایستگاه خوانده‌شده</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${totalRevs}</div>
            <div class="mini-stat-lbl">مجموع مرورها</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${savedCount}</div>
            <div class="mini-stat-lbl">نکات ذخیره‌شده</div>
          </div>
        </div>

        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;">
            <span>پیشرفت کل درسنامه McGee</span>
            <strong>${overallPct}%</strong>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar-fill" style="width:${overallPct}%"></div>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
          <div style="font-size:12.5px;color:var(--text-muted);">
            آخرین ایستگاه: <strong style="color:var(--text-bright);direction:ltr;display:inline-block;">Ch.${cont.chNum}: ${escapeHtml(cont.microTitle)}</strong>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="font-size-bar" title="اندازه فونت متن درسنامه">
              <span style="font-size:11.5px;color:var(--text-muted);padding:0 6px;">Aa</span>
              <button class="font-opt ${state.bookSize === "14.5px" ? "active" : ""}" data-font-size="14.5px">کوچک</button>
              <button class="font-opt ${state.bookSize === "16px" ? "active" : ""}" data-font-size="16px">استاندارد</button>
              <button class="font-opt ${state.bookSize === "18px" ? "active" : ""}" data-font-size="18px">درشت</button>
            </div>
            <button class="btn btn-primary" id="btnHubResume" data-mid="${cont.microId}" data-sidx="${cont.slideIdx || 0}">
              ▶ ادامه مطالعه
            </button>
          </div>
        </div>
      </section>

      <section class="hub-modules-grid">
        <div class="hub-module-card primary-module" data-go="roadmap">
          <div>
            <div class="module-icon-badge" style="background:var(--accent-soft);color:var(--accent);">🗺️</div>
            <h2 class="module-title" style="margin-top:14px;">نقشه راه درسنامه McGee</h2>
            <p class="module-desc">
              مسیر مرحله‌به‌مرحله ۱۵ بخش و ۷۱ فصل با مطالعه صفحه‌به‌صفحه و ثبت خودکار تعداد مرور هر درس.
            </p>
          </div>
          <div class="module-foot">
            <span>${overallPct}% تکمیل‌شده</span>
            <span>ورود به نقشه ←</span>
          </div>
        </div>

        <div class="hub-module-card" data-go="saved">
          <div>
            <div class="module-icon-badge" style="background:var(--amber-soft);color:var(--amber);">📌</div>
            <h2 class="module-title" style="margin-top:14px;">بانک نکات ذخیره‌شده</h2>
            <p class="module-desc">
              نکات مهمی که با دابل‌کلیک ذخیره کردی، دسته‌بندی‌شده دقیقاً زیر نام فصل و سرفصل مربوطه.
            </p>
          </div>
          <div class="module-foot" style="color:var(--amber);">
            <span>${savedCount} نکته ذخیره شده</span>
            <span>مشاهده نکات ←</span>
          </div>
        </div>
      </section>
    `;
  }

  /* ---------------- 3. Roadmap View ---------------- */
  function renderRoadmap() {
    const q = state.searchQuery.trim().toLowerCase();
    const lastChId = state.profile.lastPosition?.chapterId || "";

    const partsHtml = state.index.parts.map((part, pIdx) => {
      const partColor = PART_COLORS[pIdx % PART_COLORS.length];
      const matchedChapters = part.chapters.filter((ch) => {
        if (!q) return true;
        if (ch.title.toLowerCase().includes(q) || part.title.toLowerCase().includes(q)) return true;
        return ch.micro_titles.some((m) => m.title.toLowerCase().includes(q));
      });
      if (!matchedChapters.length) return "";

      const partTotalMicro = part.chapters.reduce((acc, c) => acc + c.micro_count, 0);
      const partDoneMicro = part.chapters.reduce(
        (acc, c) => acc + c.micro_titles.filter((m) => state.profile.completed[m.id]).length,
        0
      );
      const partDone = partTotalMicro > 0 && partDoneMicro === partTotalMicro;
      const isOpen = q.length > 0 || state.openParts.has(part.id);

      return `
        <div class="roadmap-part" style="--part-color:${partColor};">
          <div class="roadmap-part-node ${partDone ? "done" : ""}">${partDone ? "✓" : part.index}</div>
          <div class="roadmap-part-card">
            <button class="part-header" data-toggle-part="${part.id}">
              <div>
                <div class="part-title-en">Part ${part.index} · ${escapeHtml(part.title)}</div>
                <div style="font-size:12px;color:var(--text-muted);text-align:right;margin-top:2px;">
                  ${part.chapters.length} فصل · ${partDoneMicro} از ${partTotalMicro} ایستگاه خوانده شده
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="pill-sm ${partDone ? "done" : ""}">
                  ${partTotalMicro ? Math.round((partDoneMicro / partTotalMicro) * 100) : 0}%
                </span>
                <span>${isOpen ? "▲" : "▼"}</span>
              </div>
            </button>

            ${isOpen ? `
              <div class="roadmap-chapters-path">
                ${matchedChapters.map((ch) => {
                  const chDone = ch.micro_titles.filter((m) => state.profile.completed[m.id]).length;
                  const chReviews = ch.micro_titles.reduce((acc, m) => acc + (state.profile.reviews?.[m.id] || 0), 0);
                  const fullDone = chDone === ch.micro_count;
                  const isCurr = ch.id === lastChId;
                  return `
                    <div class="ch-node ${fullDone ? "done" : ""} ${isCurr ? "current" : ""}" data-open-ch="${ch.id}">
                      <div class="ch-node-badge">${fullDone ? "✓" : `C${ch.number}`}</div>
                      <div class="ch-node-body">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                          <div class="ch-node-title">${ch.number}. ${escapeHtml(ch.title)}</div>
                          <span class="pill-sm ${fullDone ? "done" : ""}">${chDone}/${ch.micro_count}</span>
                        </div>
                        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">
                          ${ch.micro_count} میکرودرسنامه · ~${ch.read_minutes} دقیقه ${chReviews ? `· 🔁 ${chReviews} مرور` : ""} ${isCurr ? "· 📍 آخرین موقعیت" : ""}
                        </div>
                        <div class="micro-dots">
                          ${ch.micro_titles.map((m) => {
                            const rev = state.profile.reviews?.[m.id] || 0;
                            const cls = rev >= 2 ? "reviewed" : (state.profile.completed[m.id] ? "done" : "");
                            return `<span class="micro-dot ${cls}" title="${escapeHtml(m.title)}${rev ? ` (مرور: ${rev} بار)` : ""}"></span>`;
                          }).join("")}
                        </div>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            ` : ""}
          </div>
        </div>
      `;
    }).join("");

    return `
      <div class="subpage-bar">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">🗺️ نقشه راه McGee Ph/D</h2>
        </div>
        <div style="display:flex;gap:8px;flex:1;max-width:340px;">
          <input class="search-input" id="searchInput" placeholder="🔍 جستجو در فصل‌ها و مباحث..." value="${escapeHtml(state.searchQuery)}" />
        </div>
      </div>

      <div class="roadmap-wrap">
        <div class="roadmap-spine"></div>
        ${partsHtml || `<div class="card empty-state">فصلی با این عبارت پیدا نشد.</div>`}
      </div>
    `;
  }

  /* ---------------- 4. Paged Micro-Lesson Reader ---------------- */
  function renderReader() {
    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const p = state.profile;
    const chDone = ch.micro_lessons.filter((m) => p.completed[m.id]).length;
    const revCount = p.reviews?.[micro.id] || 0;
    const isDone = Boolean(p.completed[micro.id]);
    const isBm = Boolean(p.bookmarks[micro.id]);
    const noteVal = p.notes[micro.id] || "";

    const slides = state.activeSlides.length ? state.activeSlides : [micro.markdown];
    const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));
    const isLastSlide = sIdx >= slides.length - 1;
    const contentToRender = state.showFullMicro ? micro.markdown : slides[sIdx];
    const chunkPrefix = state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`;

    return `
      <div class="subpage-bar">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" id="btnBackHub">→ داشبورد</button>
          <button class="btn" id="btnBackRoadmap">🗺️ نقشه راه</button>
        </div>
        <div style="font-size:13px;color:var(--text-muted);direction:ltr;">
          ${escapeHtml(ch.part_title)} · <strong>Ch.${ch.number}: ${escapeHtml(ch.title)}</strong>
        </div>
        <div class="pill-sm ${chDone === ch.micro_lessons.length ? "done" : ""}">
          پیشرفت فصل: ${chDone}/${ch.micro_lessons.length}
        </div>
      </div>

      <div class="reader-layout">
        <aside class="card stepper-panel">
          <div class="stepper-toggle-head" id="btnToggleStepper">
            <span style="font-weight:800;font-size:13.5px;color:var(--text-bright);">
              ایستگاه‌های فصل (${micro.index} از ${ch.micro_lessons.length})
            </span>
            <span style="font-size:12px;color:var(--text-muted);">${window.innerWidth > 960 ? "" : (state.mobileStepperOpen ? "▲" : "▼")}</span>
          </div>
          <div class="progress-bar-wrap" style="height:6px;margin-top:8px;">
            <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
          </div>
          ${(window.innerWidth > 960 || state.mobileStepperOpen) ? `
            <div class="stepper-list">
              ${ch.micro_lessons.map((m, idx) => {
                const done = Boolean(p.completed[m.id]);
                const r = p.reviews?.[m.id] || 0;
                return `
                  <button class="step-item ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                    <span class="step-left">
                      <span class="step-status">${done ? "✓" : idx + 1}</span>
                      <span class="step-title">${escapeHtml(m.title)}</span>
                    </span>
                    ${r > 0 ? `<span class="step-rev-badge">×${r}</span>` : ""}
                  </button>
                `;
              }).join("")}
            </div>
          ` : ""}
        </aside>

        <div class="reader-main">
          ${ch.key_points && ch.key_points.length ? `
            <div class="key-points-box">
              <div class="key-points-header" id="btnToggleKeyPoints">
                <span>🎯 نکات کلیدی فصل (Key Teaching Points)</span>
                <span>${state.keyPointsOpen ? "▲" : "▼"}</span>
              </div>
              ${state.keyPointsOpen ? `
                <ul class="key-points-list">
                  ${ch.key_points.map((kp) => `<li>${formatInline(kp)}</li>`).join("")}
                </ul>
              ` : ""}
            </div>
          ` : ""}

          <article class="card lesson-card">
            <div class="lesson-header-ltr">
              <div class="lesson-kicker">Chapter ${ch.number} · Micro-Lesson ${micro.index} of ${ch.micro_lessons.length}</div>
              <h1 class="lesson-h1">${escapeHtml(micro.title)}</h1>
              <div class="lesson-chips">
                <span>⏱️ ~${micro.read_minutes} min total</span>
                <span>•</span>
                <span>${micro.word_count} words</span>
                ${revCount > 0 ? `<span>•</span><span style="color:var(--accent);font-weight:700;">🔁 مرور شده: ${revCount} بار</span>` : ""}
                ${Object.keys(p.savedChunks || {}).length > 0 ? `<span>•</span><span id="readerSavedCountBadge" style="color:var(--amber);font-weight:700;">📌 ${Object.keys(p.savedChunks || {}).length} نکته</span>` : ""}
              </div>
            </div>

            <div class="slide-bar">
              <div style="font-size:12.5px;font-weight:700;color:var(--text-bright);">
                ${state.showFullMicro ? "📄 نمایش یکجای کل ایستگاه" : `📖 صفحه ${sIdx + 1} از ${slides.length}`}
              </div>
              ${!state.showFullMicro && slides.length > 1 ? `
                <div class="slide-dots">
                  ${slides.map((_, idx) => `
                    <span class="slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}" data-jump-slide="${idx}" title="صفحه ${idx + 1}"></span>
                  `).join("")}
                </div>
              ` : ""}
              <button class="pill-sm" id="btnToggleFullMicro" style="cursor:pointer;">
                ${state.showFullMicro ? "📑 حالت صفحه‌به‌صفحه" : "📄 نمایش یکجا"}
              </button>
            </div>

            ${Object.keys(p.savedChunks || {}).length === 0 ? `
              <div class="dblclick-tip">
                <span>💡 روی هر تکه جمله مهم <strong>Double-click</strong> کن تا کل همان نکته ذخیره شود.</span>
                <span id="readerSavedCountBadge" style="color:var(--amber);font-weight:700;">📌 0 نکته</span>
              </div>
            ` : ""}

            <div class="book-body" id="lessonBody">
              ${renderMarkdown(contentToRender, chunkPrefix, true)}
            </div>

            <!-- Paged / Next / Complete / Re-Review Navigation -->
            <div class="paged-nav-row">
              <button class="btn" id="btnSlidePrev" ${(!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0 ? "" : "disabled"}>
                → ${!state.showFullMicro && sIdx > 0 ? "صفحه قبل" : "ایستگاه قبلی"}
              </button>

              ${!state.showFullMicro && !isLastSlide ? `
                <button class="btn btn-primary" id="btnSlideNext">
                  Next · صفحه بعد (${sIdx + 2}/${slides.length}) ←
                </button>
              ` : `
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${isDone ? `
                    <button class="btn btn-review" id="btnCompleteMicro">
                      🔁 ثبت مرور مجدد (+${PUZZLES_REVIEW} 🧩 · بار ${revCount + 1}م)
                    </button>
                    <button class="btn" id="btnSkipNextMicro" ${state.activeMicroIndex >= ch.micro_lessons.length - 1 ? "disabled" : ""}>
                      بعدی ←
                    </button>
                  ` : `
                    <button class="btn btn-primary" id="btnCompleteMicro">
                      ✅ اتمام ایستگاه (+${PUZZLES_COMPLETE} 🧩)
                    </button>
                  `}
                </div>
              `}
            </div>

            <div class="lesson-actions">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <span style="font-size:12.5px;color:var(--text-muted);">📝 یادداشت شخصی (ذخیره خودکار):</span>
                <button class="pill-sm" id="btnBookmarkMicro" style="cursor:pointer;${isBm ? "border-color:var(--amber);color:var(--amber);" : ""}">
                  ${isBm ? "⭐ نشان‌دار شد" : "☆ نشان‌دار"}
                </button>
              </div>
              <textarea class="note-box" id="noteInput" placeholder="نکته یا جمع‌بندی خودت رو اینجا بنویس...">${escapeHtml(noteVal)}</textarea>
            </div>
          </article>

          ${ch.references_md ? `
            <div class="card">
              <div class="key-points-header" id="btnToggleRefs" style="color:var(--text-muted);">
                <span>📑 منابع فصل (References)</span>
                <span>${state.refsOpen ? "▲" : "▼"}</span>
              </div>
              ${state.refsOpen ? `<div class="refs-body">${renderMarkdown(ch.references_md)}</div>` : ""}
            </div>
          ` : ""}
        </div>
      </div>

      <!-- Sticky Mobile Bottom Bar -->
      <div class="mobile-bottom-bar">
        <button class="btn" id="btnMobilePrev" ${(!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0 ? "" : "disabled"} style="padding:8px 13px;font-size:13px;">
          → قبلی
        </button>
        <span style="font-size:12px;font-weight:700;color:var(--text-muted);">
          ${state.showFullMicro ? `ایستگاه ${micro.index}/${ch.micro_lessons.length}` : `${sIdx + 1} / ${slides.length}`}
        </span>
        ${!state.showFullMicro && !isLastSlide ? `
          <button class="btn btn-primary" id="btnMobileNext" style="padding:8px 16px;font-size:13px;">
            Next ←
          </button>
        ` : `
          <button class="btn ${isDone ? "btn-review" : "btn-primary"}" id="btnMobileComplete" style="padding:8px 14px;font-size:13px;">
            ${isDone ? `🔁 مرور (+${PUZZLES_REVIEW} 🧩)` : `✅ اتمام (+${PUZZLES_COMPLETE} 🧩)`}
          </button>
        `}
      </div>
    `;
  }

  /* ---------------- 5. Hierarchical Saved Highlights View ---------------- */
  function renderSavedHighlights() {
    const allChunks = Object.values(state.profile.savedChunks || {});
    const q = state.savedSearch.trim().toLowerCase();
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
      if (!tree.has(pKey)) tree.set(pKey, { partTitle: item.partTitle || "Book Part", chapters: new Map() });
      const pNode = tree.get(pKey);
      const cKey = item.chapterId || "ch_000";
      if (!pNode.chapters.has(cKey)) {
        pNode.chapters.set(cKey, {
          chapterNum: item.chapterNum || 0,
          chapterTitle: item.chapterTitle || "Chapter",
          micros: new Map()
        });
      }
      const cNode = pNode.chapters.get(cKey);
      const mKey = item.microId || "m_00";
      if (!cNode.micros.has(mKey)) cNode.micros.set(mKey, { microTitle: item.microTitle || "Section", items: [] });
      cNode.micros.get(mKey).items.push(item);
    }

    const sortedParts = [...tree.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    return `
      <div class="subpage-bar">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">📌 بانک نکات ذخیره‌شده (${allChunks.length})</h2>
        </div>
        <div style="flex:1;max-width:340px;">
          <input class="search-input" id="savedSearchInput" placeholder="🔍 جستجو در نکات ذخیره‌شده..." value="${escapeHtml(state.savedSearch)}" />
        </div>
      </div>

      ${!sortedParts.length ? `
        <div class="card empty-state">
          هنوز نکته‌ای ذخیره نشده است.<br>
          <small>وقتی داخل درسنامه‌ها هستی، روی هر تیکه جمله مهم <strong>Double-click</strong> کن تا با نام فصل و سرفصلش اینجا ذخیره شود.</small>
        </div>
      ` : sortedParts.map(([, pNode]) => {
        const sortedChs = [...pNode.chapters.entries()].sort((a, b) => a[1].chapterNum - b[1].chapterNum);
        return `
          <section class="saved-tree-part">
            <div class="saved-part-head">📂 ${escapeHtml(pNode.partTitle)}</div>
            ${sortedChs.map(([, cNode]) => `
              <div class="saved-tree-ch">
                <div class="saved-ch-head">📘 Chapter ${cNode.chapterNum}: ${escapeHtml(cNode.chapterTitle)}</div>
                ${[...cNode.micros.entries()].map(([mId, mNode]) => `
                  <div class="saved-tree-heading">
                    <div class="saved-micro-title">🔖 ${escapeHtml(mNode.microTitle)}</div>
                    ${mNode.items.map((it) => `
                      <div class="saved-quote-card">
                        <div>${escapeHtml(it.text)}</div>
                        <div class="saved-quote-actions">
                          <button class="pill-sm" data-jump-chunk-mid="${escapeHtml(mId)}" data-jump-chunk-sidx="${it.slideIdx || 0}" style="cursor:pointer;color:var(--accent);">
                            ↗ پرش به همین صفحه در درسنامه
                          </button>
                          <button class="pill-sm" data-del-chunk="${escapeHtml(it.id)}" style="cursor:pointer;color:var(--rose);">
                            🗑️ حذف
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
      }).join("")}
    `;
  }

  /* ---------------- Event Binders ---------------- */
  function bindLoginEvents() {
    const codeInput = document.getElementById("loginCodeInput");
    const nameInput = document.getElementById("loginNameInput");

    const doLogin = async (code, name = "") => {
      const cleanCode = code.trim();
      if (!cleanCode) { showToast("لطفاً یک کد کاربری وارد کن"); return; }
      state.userCode = cleanCode;
      state.isAuthenticated = true;
      localStorage.setItem("mcgee_logged_in_code", cleanCode);
      localStorage.setItem("mcgee_last_code", cleanCode);
      state.profile = await loadProfile(cleanCode, name.trim());
      await saveLocalOnly(state.profile);
      await fetchIndex();
      state.view = "hub";
      render();
      syncWithSupabase(true).then(() => { if (state.view === "hub") render(); });
    };

    document.getElementById("btnLoginSubmit").onclick = () => doLogin(codeInput.value, nameInput.value);
    codeInput.onkeydown = (e) => { if (e.key === "Enter") doLogin(codeInput.value, nameInput.value); };
    document.getElementById("btnGenCode").onclick = () => {
      codeInput.value = `SH-${Math.floor(1000 + Math.random() * 9000)}`;
    };
    document.querySelectorAll("[data-quick-code]").forEach((btn) => {
      btn.onclick = () => doLogin(btn.dataset.quickCode, btn.dataset.quickName);
    });
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) btnRes.onclick = () => openMicroById(btnRes.dataset.mid, Number(btnRes.dataset.sidx || 0));
    const syncBadge = document.getElementById("hubSyncBadge");
    if (syncBadge) syncBadge.onclick = () => document.getElementById("btnUserCode").click();
    document.querySelectorAll("[data-font-size]").forEach((btn) => {
      btn.onclick = () => {
        const sz = btn.dataset.fontSize;
        state.bookSize = sz;
        localStorage.setItem("sh_book_size", sz);
        document.documentElement.style.setProperty("--book-size", sz);
        render();
      };
    });
    document.querySelectorAll("[data-go]").forEach((card) => {
      card.onclick = () => {
        state.view = card.dataset.go;
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });
  }

  function bindRoadmapEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = () => {
        state.searchQuery = search.value;
        const pos = search.selectionStart;
        render();
        const fresh = document.getElementById("searchInput");
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      };
    }
    document.querySelectorAll("[data-toggle-part]").forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.dataset.togglePart;
        if (state.openParts.has(pid)) state.openParts.delete(pid);
        else state.openParts.add(pid);
        render();
      };
    });
    document.querySelectorAll("[data-open-ch]").forEach((el) => {
      el.onclick = () => openChapter(el.dataset.openCh, 0, 0);
    });
  }

  function bindReaderEvents() {
    document.getElementById("btnBackHub").onclick = () => { state.view = "hub"; render(); };
    document.getElementById("btnBackRoadmap").onclick = () => { state.view = "roadmap"; render(); };

    const toggleStepperBtn = document.getElementById("btnToggleStepper");
    if (toggleStepperBtn && window.innerWidth <= 960) {
      toggleStepperBtn.onclick = () => {
        state.mobileStepperOpen = !state.mobileStepperOpen;
        render();
      };
    }

    document.querySelectorAll("[data-step-idx]").forEach((btn) => {
      btn.onclick = async () => {
        if (window.innerWidth <= 960) state.mobileStepperOpen = false;
        setActiveMicro(Number(btn.dataset.stepIdx), 0);
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });

    document.querySelectorAll("[data-jump-slide]").forEach((dot) => {
      dot.onclick = async () => {
        state.activeSlideIndex = Number(dot.dataset.jumpSlide);
        state.profile.lastPosition = {
          chapterId: state.activeChapter.id,
          microId: state.activeChapter.micro_lessons[state.activeMicroIndex].id,
          slideIdx: state.activeSlideIndex
        };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });

    document.getElementById("btnToggleFullMicro").onclick = () => {
      state.showFullMicro = !state.showFullMicro;
      render();
    };

    const kpBtn = document.getElementById("btnToggleKeyPoints");
    if (kpBtn) kpBtn.onclick = () => { state.keyPointsOpen = !state.keyPointsOpen; render(); };

    const refBtn = document.getElementById("btnToggleRefs");
    if (refBtn) refBtn.onclick = () => { state.refsOpen = !state.refsOpen; render(); };

    document.querySelectorAll("#lessonBody img[data-zoom]").forEach((img) => {
      img.onclick = () => {
        document.getElementById("imgModalTarget").src = img.dataset.zoom;
        document.getElementById("imgModal").classList.add("open");
      };
    });

    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];

    const lessonBody = document.getElementById("lessonBody");
    if (lessonBody) {
      lessonBody.ondblclick = async (e) => {
        const chunkEl = e.target.closest(".info-chunk");
        if (!chunkEl) return;
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();

        const cid = chunkEl.dataset.chunkId;
        const cText = chunkEl.dataset.chunkText || chunkEl.textContent.trim();
        if (!state.profile.savedChunks) state.profile.savedChunks = {};

        if (state.profile.savedChunks[cid]) {
          delete state.profile.savedChunks[cid];
          chunkEl.classList.remove("saved");
          showToast("از نکات ذخیره‌شده حذف شد");
        } else {
          state.profile.savedChunks[cid] = {
            id: cid,
            text: cText,
            partId: ch.part_id,
            partTitle: ch.part_title,
            chapterId: ch.id,
            chapterNum: ch.number,
            chapterTitle: ch.title,
            microId: micro.id,
            microTitle: micro.title,
            slideIdx: state.activeSlideIndex,
            savedAt: Date.now()
          };
          chunkEl.classList.add("saved");
          showToast("📌 نکته مهم ذخیره شد");
        }
        await saveProfile(state.profile);
        const badge = document.getElementById("readerSavedCountBadge");
        const totalSaved = Object.keys(state.profile.savedChunks || {}).length;
        if (badge) badge.textContent = `📌 ${totalSaved} نکته`;
        if (totalSaved === 1) {
          // Hide tip banner cleanly after first saved chunk
          const tip = document.querySelector(".dblclick-tip");
          if (tip) tip.style.display = "none";
        }
        updateHud();
      };
    }

    const handlePrev = async () => {
      if (!state.showFullMicro && state.activeSlideIndex > 0) {
        state.activeSlideIndex--;
        state.profile.lastPosition = { chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (state.activeMicroIndex > 0) {
        setActiveMicro(state.activeMicroIndex - 1, 0);
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    document.getElementById("btnSlidePrev").onclick = handlePrev;
    const mPrev = document.getElementById("btnMobilePrev");
    if (mPrev) mPrev.onclick = handlePrev;

    const handleNext = async () => {
      if (state.activeSlideIndex < state.activeSlides.length - 1) {
        state.activeSlideIndex++;
        state.profile.lastPosition = { chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    const btnSlideNext = document.getElementById("btnSlideNext");
    if (btnSlideNext) btnSlideNext.onclick = handleNext;
    const mNext = document.getElementById("btnMobileNext");
    if (mNext) mNext.onclick = handleNext;

    const handleComplete = async () => {
      if (!state.profile.reviews) state.profile.reviews = {};
      const firstTime = !state.profile.completed[micro.id];
      touchStreak();

      if (firstTime) {
        state.profile.completed[micro.id] = Date.now();
        state.profile.reviews[micro.id] = 1;
        state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
        showToast(`+${PUZZLES_COMPLETE} 🧩 — ایستگاه تکمیل شد!`);
      } else {
        state.profile.reviews[micro.id] = (state.profile.reviews[micro.id] || 1) + 1;
        state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_REVIEW;
        showToast(`+${PUZZLES_REVIEW} 🧩 — مرور بار ${state.profile.reviews[micro.id]}م ثبت شد!`);
      }

      if (ch.micro_lessons.every((m) => state.profile.completed[m.id]) && firstTime) {
        spawnConfetti();
      }

      await saveProfile(state.profile);

      if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
        setActiveMicro(state.activeMicroIndex + 1, 0);
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        render();
      }
    };
    const btnComplete = document.getElementById("btnCompleteMicro");
    if (btnComplete) btnComplete.onclick = handleComplete;
    const mComplete = document.getElementById("btnMobileComplete");
    if (mComplete) mComplete.onclick = handleComplete;

    const btnSkip = document.getElementById("btnSkipNextMicro");
    if (btnSkip) {
      btnSkip.onclick = async () => {
        if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
          setActiveMicro(state.activeMicroIndex + 1, 0);
          await saveProfile(state.profile);
          render();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      };
    }

    document.getElementById("btnBookmarkMicro").onclick = async () => {
      if (state.profile.bookmarks[micro.id]) delete state.profile.bookmarks[micro.id];
      else state.profile.bookmarks[micro.id] = true;
      await saveProfile(state.profile);
      render();
    };

    let noteTimer = null;
    const noteInput = document.getElementById("noteInput");
    noteInput.oninput = () => {
      clearTimeout(noteTimer);
      noteTimer = setTimeout(async () => {
        state.profile.notes[micro.id] = noteInput.value;
        await saveProfile(state.profile);
      }, 450);
    };
  }

  function bindSavedEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    const sIn = document.getElementById("savedSearchInput");
    if (sIn) {
      sIn.oninput = () => {
        state.savedSearch = sIn.value;
        const pos = sIn.selectionStart;
        render();
        const fresh = document.getElementById("savedSearchInput");
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      };
    }
    document.querySelectorAll("[data-jump-chunk-mid]").forEach((btn) => {
      btn.onclick = () => openMicroById(btn.dataset.jumpChunkMid, Number(btn.dataset.jumpChunkSidx || 0));
    });
    document.querySelectorAll("[data-del-chunk]").forEach((btn) => {
      btn.onclick = async () => {
        delete state.profile.savedChunks[btn.dataset.delChunk];
        await saveProfile(state.profile);
        render();
      };
    });
  }

  /* ---------------- Global Init & Modals ---------------- */
  async function init() {
    document.documentElement.style.setProperty("--book-size", state.bookSize);
    if (localStorage.getItem("mcgee_theme") === "light") {
      document.body.classList.add("theme-light");
      document.getElementById("btnTheme").textContent = "🌙";
    }

    document.getElementById("btnTheme").onclick = () => {
      const isLight = document.body.classList.toggle("theme-light");
      localStorage.setItem("mcgee_theme", isLight ? "light" : "dark");
      document.getElementById("btnTheme").textContent = isLight ? "🌙" : "☀️";
    };

    document.getElementById("btnHomeLogo").onclick = () => {
      if (state.isAuthenticated) { state.view = "hub"; render(); }
    };

    document.getElementById("btnTimer").onclick = toggleTimer;

    const userModal = document.getElementById("userModal");
    document.getElementById("btnUserCode").onclick = () => {
      const cfg = getSupabaseConfig();
      document.getElementById("inputUserCode").value = state.userCode;
      document.getElementById("modalActiveCode").textContent = state.profile.code;
      document.getElementById("modalDisplayName").textContent = state.profile.displayName || state.profile.code;
      document.getElementById("modalPuzzles").textContent = state.profile.puzzles || 0;
      document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed).length;
      document.getElementById("modalReviewsCount").textContent = totalReviewsCount(state.profile);
      document.getElementById("modalSavedChunks").textContent = Object.keys(state.profile.savedChunks || {}).length;
      document.getElementById("modalMinutes").textContent = state.profile.totalMinutes || 0;
      document.getElementById("inputSbUrl").value = cfg.url;
      document.getElementById("inputSbKey").value = cfg.anonKey;
      document.getElementById("modalSyncStatus").textContent = cfg.enabled
        ? (syncState === "synced" ? "🟢 متصل" : (syncState === "error" ? "🔴 خطا" : "🟡 آماده"))
        : "⚪ غیرفعال (محلی)";
      userModal.classList.add("open");
    };
    document.getElementById("btnCloseUserModal").onclick = () => userModal.classList.remove("open");
    userModal.onclick = (e) => { if (e.target === userModal) userModal.classList.remove("open"); };

    document.getElementById("btnSaveSupabase").onclick = async () => {
      const url = document.getElementById("inputSbUrl").value.trim().replace(/\/+$/, "");
      const key = document.getElementById("inputSbKey").value.trim();
      localStorage.setItem("sh_supabase_url", url);
      localStorage.setItem("sh_supabase_key", key);
      await syncWithSupabase(false);
      render();
    };

    document.getElementById("btnSyncNow").onclick = async () => {
      await syncWithSupabase(false);
      render();
    };

    document.getElementById("btnSwitchCode").onclick = async () => {
      const code = document.getElementById("inputUserCode").value.trim();
      if (!code) return;
      state.userCode = code;
      localStorage.setItem("mcgee_logged_in_code", code);
      localStorage.setItem("mcgee_last_code", code);
      state.profile = await loadProfile(code);
      await saveLocalOnly(state.profile);
      userModal.classList.remove("open");
      showToast(`کد کاربری به ${code} تغییر کرد`);
      await syncWithSupabase(true);
      render();
    };

    document.getElementById("btnLogout").onclick = () => {
      localStorage.removeItem("mcgee_logged_in_code");
      state.isAuthenticated = false;
      state.view = "login";
      userModal.classList.remove("open");
      render();
    };

    document.getElementById("btnExportBackup").onclick = () => {
      const blob = new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `sh_study_backup_${state.profile.code}_${todayKey()}.json`;
      a.click();
    };

    document.getElementById("inputImportBackup").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const targetCode = parsed.code || state.userCode;
        state.userCode = targetCode;
        state.isAuthenticated = true;
        localStorage.setItem("mcgee_logged_in_code", targetCode);
        state.profile = normalizeProfile(parsed, targetCode);
        await saveProfile(state.profile);
        userModal.classList.remove("open");
        showToast("بکاپ با موفقیت بازیابی شد ✅");
        render();
      } catch (_) {
        showToast("فایل بکاپ نامعتبر است");
      }
    };

    document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    if (state.isAuthenticated && state.userCode) {
      state.profile = await loadProfile(state.userCode);
      await fetchIndex();
      state.view = "hub";
      render();
      syncWithSupabase(true).then(() => { if (state.view === "hub") render(); });
    } else {
      state.view = "login";
      render();
    }
  }

  init().catch((err) => {
    document.getElementById("appRoot").innerHTML =
      `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}<br><small>لطفاً از طریق لینک آنلاین یا وب‌سرور اجرا کنید.</small></div>`;
  });
})();
