/* S.H Study — Organic Winding Roadmap, Instant Cloud Sync & Micro-Lesson Reader */
(() => {
  "use strict";

  const PUZZLES_COMPLETE = 10;
  let deferredInstallPrompt = null;

  /* ---------------- Supabase Config & Instant Cloud Sync ---------------- */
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
  let lastKnownRemoteUpdatedAt = "";
  let syncInFlight = false;
  let pushChain = Promise.resolve();
  let pendingPush = false;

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
      keepalive: true,
      headers: supabaseHeaders(cfg.anonKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      }),
      body: JSON.stringify(body)
    });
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

    // Merge saved chunks honoring deleted tombstones
    const mergedDeleted = { ...(localP.deletedChunks || {}), ...(remoteP.deletedChunks || {}) };
    const rawChunks = { ...(localP.savedChunks || {}), ...(remoteP.savedChunks || {}) };
    const mergedChunks = {};
    for (const [cid, chunk] of Object.entries(rawChunks)) {
      const delAt = mergedDeleted[cid] || 0;
      if ((chunk.savedAt || 0) > delAt) {
        mergedChunks[cid] = chunk;
      }
    }

    const mergedNotes = remoteTime >= localTime
      ? { ...(localP.notes || {}), ...(remoteP.notes || {}) }
      : { ...(remoteP.notes || {}), ...(localP.notes || {}) };

    const mergedBookmarks = { ...(localP.bookmarks || {}), ...(remoteP.bookmarks || {}) };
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
      totalMinutes: Math.max(localP.totalMinutes || 0, remoteP.totalMinutes || 0),
      streak: (remoteP.streak?.count || 0) >= (localP.streak?.count || 0) ? remoteP.streak : localP.streak,
      updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString()
    };
  }

  async function pullAndMerge(forceFull = false, quiet = true) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile || syncInFlight) return false;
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
        const beforeStr = JSON.stringify({
          c: Object.keys(state.profile.completed || {}).length,
          s: Object.keys(state.profile.savedChunks || {}).length,
          p: state.profile.puzzles,
          n: state.profile.notes,
          lp: state.profile.lastPosition
        });
        state.profile = mergeProfiles(state.profile, row.data);
        lastKnownRemoteUpdatedAt = row.updated_at || state.profile.updatedAt;
        await saveLocalOnly(state.profile);
        const afterStr = JSON.stringify({
          c: Object.keys(state.profile.completed || {}).length,
          s: Object.keys(state.profile.savedChunks || {}).length,
          p: state.profile.puzzles,
          n: state.profile.notes,
          lp: state.profile.lastPosition
        });
        changed = beforeStr !== afterStr;
      } else {
        await supabaseUpsertProfile(state.profile);
      }

      syncState = "synced";
      updateChrome();
      if (changed) {
        // If another device updated current chapter state, refresh view gently
        render(false);
      }
      if (!quiet) showToast("اطلاعات با موفقیت همگام‌سازی شد ☁️");
      return changed;
    } catch (_) {
      syncState = "error";
      updateChrome();
      if (!quiet) showToast("خطا در اتصال به سرور همگام‌سازی");
      return false;
    } finally {
      syncInFlight = false;
    }
  }

  async function pushProfileNow() {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !state.profile) {
      syncState = "local";
      updateChrome();
      return;
    }
    if (pendingPush) return;
    pendingPush = true;
    pushChain = pushChain.then(async () => {
      pendingPush = false;
      try {
        syncState = "syncing";
        updateChrome();
        await supabaseUpsertProfile(state.profile);
        syncState = "synced";
      } catch (_) {
        syncState = "error";
      }
      updateChrome();
    });
    return pushChain;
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
      totalMinutes: 0,
      lastPosition: null,
      streak: { count: 0, lastDate: null },
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeProfile(raw, code) {
    const p = { ...defaultProfile(code), ...raw };
    if (!p.deletedChunks) p.deletedChunks = {};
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

  async function saveAndSync(profile) {
    profile.updatedAt = new Date().toISOString();
    await saveLocalOnly(profile);
    pushProfileNow(); // Immediate background push with keepalive
  }

  /* ---------------- App State ---------------- */
  const ACTIVE_USER_KEY = "sh_active_user";

  const state = {
    index: null,
    chapterCache: new Map(),
    microLookup: new Map(),
    isAuthenticated: Boolean(localStorage.getItem(ACTIVE_USER_KEY)),
    userCode: localStorage.getItem(ACTIVE_USER_KEY) || "",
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
    mobileStepperOpen: window.innerWidth > 1024,
    keyPointsOpen: true,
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
    setTimeout(() => el.remove(), 2600);
  }

  function spawnConfetti() {
    const colors = ["#7c86ff", "#f5b841", "#34d399", "#fb7185"];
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
      if (!buf) buf = piece;
      else if ((bWords < 11 || pWords < 10) && bWords + pWords <= 34) buf = `${buf} ${piece}`;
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

  /* ---------------- Paged Slide Splitter & Banner Stripper ---------------- */
  function stripDecorativeChapterBanner(md, isFirstMicro) {
    if (!md) return "";
    if (!isFirstMicro) return md;
    // Remove decorative 900x138 chapter header image_001.webp so chapters begin with crisp typography
    return md.replace(/^!\[[^\]]*\]\(images\/ch_\d+\/image_001\.webp\)\s*\n*/m, "");
  }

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
      if (blk.isTableOrImg && buf.length > 0 && bufWords > 65) {
        slides.push(buf.join("\n\n"));
        buf = [blk.text];
        bufWords = wc;
      } else if (buf.length > 0 && bufWords + wc > 140) {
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
      return `<div class="figure-frame"><img src="${cleanUrl}" alt="${alt}" loading="lazy" data-zoom="${cleanUrl}" /><div class="figure-zoom-hint">برای بزرگنمایی روی تصویر کلیک کنید</div></div>`;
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
        html.push(formatInline(trimmed));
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
    const cleanMd = stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
    state.activeSlides = splitMarkdownIntoSlides(cleanMd);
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
    setActiveMicro(microIndex, slideIdx);
    saveAndSync(state.profile);
    render();
  }

  async function openMicroById(microId, slideIdx = 0) {
    const meta = state.microLookup.get(microId);
    if (!meta) return;
    await openChapter(meta.chId, 0, 0);
    const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
    if (idx >= 0) {
      setActiveMicro(idx, slideIdx);
      saveAndSync(state.profile);
      render();
    }
  }

  function findNextChapterId(currChId) {
    const allChs = state.index.parts.flatMap((p) => p.chapters);
    const idx = allChs.findIndex((c) => c.id === currChId);
    return idx >= 0 && idx + 1 < allChs.length ? allChs[idx + 1].id : null;
  }

  /* ---------------- Chrome (Left Rail, Context Bar, Mobile Nav) ---------------- */
  function updateChrome() {
    const rail = document.getElementById("sideRail");
    const topbar = document.getElementById("topbar");
    const mNav = document.getElementById("mobileNav");

    if (!state.isAuthenticated || !state.profile || state.view === "login") {
      if (rail) rail.style.display = "none";
      if (topbar) topbar.style.display = "none";
      if (mNav) mNav.style.display = "none";
      return;
    }

    if (rail) rail.style.display = "";
    if (topbar) topbar.style.display = "";
    // Show mobile nav on Hub / Roadmap / Saved; hide inside Reader so screen is distraction-free
    if (mNav) mNav.style.display = state.view === "reader" ? "none" : "";

    const p = state.profile;
    const savedCount = Object.keys(p.savedChunks || {}).length;
    const railBadge = document.getElementById("railSavedBadge");
    if (railBadge) {
      railBadge.style.display = savedCount > 0 ? "grid" : "none";
      railBadge.textContent = savedCount;
    }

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

    const mins = String(Math.floor(state.timerSeconds / 60)).padStart(2, "0");
    const secs = String(state.timerSeconds % 60).padStart(2, "0");
    const elTimer = document.getElementById("hudTimerText");
    const btnTimer = document.getElementById("btnTimer");
    if (elTimer) elTimer.textContent = `${mins}:${secs}`;
    if (btnTimer) btnTimer.classList.toggle("timer-running", state.timerRunning);

    // Context label
    const ctxLabel = document.getElementById("contextLabel");
    if (ctxLabel) {
      if (state.view === "reader" && state.activeChapter) {
        ctxLabel.textContent = `CH ${state.activeChapter.number} · McGEE | ${state.activeChapter.title}`;
      } else if (state.view === "roadmap") {
        ctxLabel.textContent = "McGEE Ph/D · Learning Path";
      } else if (state.view === "saved") {
        ctxLabel.textContent = `Saved Highlights (${savedCount})`;
      } else {
        ctxLabel.textContent = `S.H Study · ${p.code}`;
      }
    }

    // Active states on rail & mobile nav
    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      const target = btn.dataset.railGo;
      const isAct = state.view === target || (state.view === "reader" && target === "roadmap");
      btn.classList.toggle("active", isAct);
    });

    // Install buttons
    const railInst = document.getElementById("railInstallBtn");
    const modalInst = document.getElementById("btnInstallFromModal");
    if (railInst) railInst.style.display = deferredInstallPrompt ? "grid" : "none";
    if (modalInst) modalInst.style.display = deferredInstallPrompt ? "inline-flex" : "none";
  }

  function toggleTimer() {
    if (state.timerRunning) {
      clearInterval(state.timerInterval);
      state.timerRunning = false;
      updateChrome();
      return;
    }
    state.timerRunning = true;
    state.timerInterval = setInterval(async () => {
      state.timerSeconds++;
      if (state.timerSeconds % 60 === 0 && state.profile) {
        state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
        touchStreak();
        saveAndSync(state.profile);
        if (state.view === "hub") render(false);
      }
      updateChrome();
    }, 1000);
    updateChrome();
  }

  /* ---------------- Master Render ---------------- */
  function render(scrollTop = true) {
    updateChrome();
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

    if (scrollTop) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------------- 1. Clean Single-Time Empty Login Gate ---------------- */
  function renderLogin() {
    return `
      <div class="login-shell">
        <div class="login-card">
          <div class="login-emblem">
            <img src="icons/logo-96.png" alt="S.H Study" />
          </div>
          <h1 style="margin:0 0 6px;font-size:21px;color:var(--text-bright);">خوش آمدی به S.H Study</h1>
          <p style="margin:0 0 22px;font-size:13.5px;color:var(--text-muted);line-height:1.7;">
            یک نام یا شناسه کاربری منحصربه‌فرد بنویس. همین نام روی گوشی، تبلت و لپ‌تاپ پیشرفت مطالعه‌ات را یکپارچه بالا می‌آورد.
          </p>

          <div style="display:flex;flex-direction:column;gap:12px;">
            <input class="search-input" id="loginCodeInput" placeholder="نام یا کد اختصاصی خودت را بنویس..." autocomplete="username" style="direction:ltr;text-align:center;font-size:15px;padding:13px 16px;" />
            <button class="btn btn-primary" id="btnLoginSubmit" style="width:100%;min-height:48px;font-size:15px;">
              ورود به فضای مطالعه ←
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 2. Home Hub ---------------- */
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
    const doneTotal = Object.keys(p.completed || {}).length;
    const overallPct = Math.round((doneTotal / idx.total_micro_lessons) * 100);
    const savedCount = Object.keys(p.savedChunks || {}).length;
    const cont = getContinueTarget();

    return `
      <section class="card hub-banner">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <span class="pill-sm" style="background:var(--indigo-soft);color:var(--indigo);border-color:transparent;">
            👋 سلام <strong style="direction:ltr;display:inline-block;">${escapeHtml(p.code)}</strong>
          </span>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${deferredInstallPrompt ? `<button class="pill-sm" id="btnInstallHub" style="cursor:pointer;background:var(--amber-soft);color:var(--amber);border-color:transparent;">📲 نصب اپلیکیشن</button>` : ""}
            <span class="pill-sm" id="hubSyncBadge" style="cursor:pointer;">
              ${syncState === "synced" ? "🟢 همگام‌سازی ابری فعال" : (syncState === "syncing" ? "🟡 در حال همگام‌سازی..." : "⚪ ذخیره محلی")}
            </span>
          </div>
        </div>

        <div>
          <h1 style="margin:0 0 4px;font-size:21px;color:var(--text-bright);">داشبورد مطالعه بالینی</h1>
          <p style="margin:0;font-size:13.5px;color:var(--text-muted);">
            مسیر فصل‌های McGee به شکل نقشه راه چیده شده و با اتمام هر میکرودرسنامه <strong style="color:var(--amber);">۱۰ 🧩</strong> دریافت می‌کنی.
          </p>
        </div>

        <div class="hub-stats-grid">
          <div class="mini-stat">
            <div class="mini-stat-val" style="color:var(--amber);">${p.puzzles || 0} 🧩</div>
            <div class="mini-stat-lbl">امتیاز کل</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${doneTotal} / ${idx.total_micro_lessons}</div>
            <div class="mini-stat-lbl">ایستگاه تکمیل‌شده</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${savedCount}</div>
            <div class="mini-stat-lbl">نکات ذخیره‌شده</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-val">${p.totalMinutes || 0}</div>
            <div class="mini-stat-lbl">دقیقه مطالعه</div>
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
            <button class="btn btn-amber" id="btnHubResume" data-mid="${cont.microId}" data-sidx="${cont.slideIdx || 0}">
              ▶ ادامه مطالعه
            </button>
          </div>
        </div>
      </section>

      <section class="hub-modules-grid">
        <div class="hub-module-card primary-module" data-go="roadmap">
          <div>
            <div class="module-icon-badge" style="background:transparent;overflow:hidden;border:1px solid var(--border);">
              <img src="icons/systems/intro.webp" alt="McGee Roadmap" style="width:100%;height:100%;object-fit:cover;" />
            </div>
            <h2 class="module-title" style="margin-top:14px;">نقشه راه درسنامه McGee</h2>
            <p class="module-desc">
              مسیر پیوسته و مارپیچ ۱۵ بخش و ۷۱ فصل با گره‌های پیشرفت و مطالعه صفحه‌به‌صفحه.
            </p>
          </div>
          <div class="module-foot">
            <span>${overallPct}% تکمیل‌شده</span>
            <span>ورود به نقشه ←</span>
          </div>
        </div>

        <div class="hub-module-card" data-go="saved">
          <div>
            <div class="module-icon-badge" style="background:transparent;overflow:hidden;border:1px solid var(--border);">
              <img src="icons/systems/evidence.webp" alt="Saved Highlights" style="width:100%;height:100%;object-fit:cover;" />
            </div>
            <h2 class="module-title" style="margin-top:14px;">بانک نکات ذخیره‌شده</h2>
            <p class="module-desc">
              نکات مهمی که با دابل‌کلیک ذخیره کردی، مرتب‌شده دقیقاً زیر نام فصل و سرفصل مربوطه.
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

  /* ---------------- 3. S-Curve Winding Path Roadmap + System Icons ---------------- */
  const PART_WEB_ICONS = {
    part_01: "icons/systems/intro.webp",
    part_02: "icons/systems/evidence.webp",
    part_03: "icons/systems/general.webp",
    part_05: "icons/systems/head.webp",
    part_06: "icons/systems/lungs.webp",
    part_07: "icons/systems/lungs.webp",
    part_08: "icons/systems/heart.webp",
    part_09: "icons/systems/heart.webp",
    part_11: "icons/systems/extremities.webp"
  };

  function getPartFallbackSvg(partId) {
    // Matched custom multi-tone vector icons (#7c86ff + #f5b841 + #34d399) for systems pending Nano Banana generation
    if (partId === "part_04") {
      // Vital Signs: Thermometer + Pulse
      return `<svg viewBox="0 0 64 64" fill="none"><rect width="64" height="64" fill="#1a1e2e"/><path d="M24 14v24a6 6 0 1 0 8 0V14a4 4 0 0 0-8 0z" stroke="#7c86ff" stroke-width="3"/><circle cx="28" cy="43" r="3.5" fill="#f5b841"/><path d="M36 33h5l3-7 4 12 3-5h5" stroke="#f5b841" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="48" cy="18" r="2.5" fill="#34d399"/></svg>`;
    }
    if (partId === "part_10") {
      // Abdomen: Quadrants + Liver/Stomach contour
      return `<svg viewBox="0 0 64 64" fill="none"><rect width="64" height="64" fill="#1a1e2e"/><path d="M18 16c0 0 2 22 2 28 0 4 4 6 12 6s12-2 12-6c0-6 2-28 2-28" stroke="#7c86ff" stroke-width="3" stroke-linecap="round"/><path d="M22 28c4-4 14-4 18 0" stroke="#f5b841" stroke-width="2.8" stroke-linecap="round"/><line x1="32" y1="22" x2="32" y2="44" stroke="#7c86ff" stroke-width="2" stroke-dasharray="3 3"/><circle cx="38" cy="24" r="2.5" fill="#34d399"/></svg>`;
    }
    if (partId === "part_12" || partId === "part_13") {
      // Neurologic: Brain + Reflex arc
      return `<svg viewBox="0 0 64 64" fill="none"><rect width="64" height="64" fill="#1a1e2e"/><path d="M26 20a8 8 0 0 0-8 8c-2 2-2 8 2 10 0 4 5 6 10 6h2V20c0-2-3-2-6 0zm12 0a8 8 0 0 1 8 8c2 2 2 8-2 10 0 4-5 6-10 6h-2V20c0-2 3-2 6 0z" stroke="#7c86ff" stroke-width="2.8" stroke-linejoin="round"/><path d="M22 31h7l3-5 4 9 3-4h5" stroke="#f5b841" stroke-width="2.5" stroke-linecap="round"/><circle cx="45" cy="18" r="2.5" fill="#34d399"/></svg>`;
    }
    if (partId === "part_14") {
      // ICU: Monitor screen + waveform
      return `<svg viewBox="0 0 64 64" fill="none"><rect width="64" height="64" fill="#1a1e2e"/><rect x="13" y="16" width="38" height="28" rx="5" stroke="#7c86ff" stroke-width="3"/><path d="M18 32h7l3-8 4 14 4-9 3 3h7" stroke="#f5b841" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 49h12" stroke="#7c86ff" stroke-width="3" stroke-linecap="round"/><circle cx="44" cy="22" r="2.5" fill="#34d399"/></svg>`;
    }
    // part_15 Appendix: Nomogram
    return `<svg viewBox="0 0 64 64" fill="none"><rect width="64" height="64" fill="#1a1e2e"/><line x1="18" y1="16" x2="18" y2="48" stroke="#7c86ff" stroke-width="3" stroke-linecap="round"/><line x1="32" y1="16" x2="32" y2="48" stroke="#7c86ff" stroke-width="3" stroke-linecap="round"/><line x1="46" y1="16" x2="46" y2="48" stroke="#7c86ff" stroke-width="3" stroke-linecap="round"/><line x1="18" y1="38" x2="46" y2="22" stroke="#f5b841" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="30" r="3" fill="#34d399"/></svg>`;
  }

  function renderPartSystemIcon(partId, forOrb = false) {
    const src = PART_WEB_ICONS[partId];
    if (src) {
      return `<img class="${forOrb ? "node-sys-img" : ""}" src="${src}" alt="${partId}" loading="lazy" />`;
    }
    return getPartFallbackSvg(partId);
  }

  function buildWindingPathSvg(chapters, offsets) {
    if (chapters.length < 2) return "";
    const rowHeight = 92;
    const gap = 26;
    const centerX = 330; // center of 660px viewBox
    const totalH = chapters.length * rowHeight + (chapters.length - 1) * gap + 32;
    const segs = [];

    for (let i = 0; i < chapters.length - 1; i++) {
      const x1 = centerX + offsets[i];
      const y1 = 16 + i * (rowHeight + gap) + rowHeight / 2;
      const x2 = centerX + offsets[i + 1];
      const y2 = 16 + (i + 1) * (rowHeight + gap) + rowHeight / 2;
      const midY = (y1 + y2) / 2;
      const chCurr = chapters[i];
      const chDone = chCurr.micro_titles.filter((m) => state.profile.completed?.[m.id]).length === chCurr.micro_count;
      const stroke = chDone ? "#7c86ff" : "#303752";
      const dash = chDone ? "" : 'stroke-dasharray="4 9"';
      segs.push(`<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="${chDone ? 4.5 : 3.5}" stroke-linecap="round" ${dash} opacity="${chDone ? 0.72 : 0.85}" />`);
    }
    return `<svg class="winding-svg" viewBox="0 0 660 ${totalH}" preserveAspectRatio="xMidYMin meet">${segs.join("")}</svg>`;
  }

  function renderRoadmap() {
    const q = state.searchQuery.trim().toLowerCase();
    const cont = getContinueTarget();
    const activeChId = cont.chId;
    const isNarrow = window.innerWidth <= 560;
    const sinPattern = isNarrow ? [0, 16, 22, 16, 0, -16, -22, -16] : [0, 56, 82, 56, 0, -56, -82, -56];

    const partsHtml = state.index.parts.map((part) => {
      const matched = part.chapters.filter((ch) => {
        if (!q) return true;
        if (ch.title.toLowerCase().includes(q) || part.title.toLowerCase().includes(q)) return true;
        return ch.micro_titles.some((m) => m.title.toLowerCase().includes(q));
      });
      if (!matched.length) return "";

      const partChDone = part.chapters.filter(
        (c) => c.micro_titles.every((m) => state.profile.completed?.[m.id])
      ).length;
      const isOpen = q.length > 0 || state.openParts.has(part.id);
      const offsets = matched.map((_, i) => sinPattern[i % sinPattern.length]);

      return `
        <section class="part-section">
          <button class="part-banner-pill ${isOpen ? "active-part" : ""}" data-toggle-part="${part.id}">
            <div class="part-banner-left">
              <div class="part-sys-icon">${renderPartSystemIcon(part.id, false)}</div>
              <div>
                <div class="part-pill-tag">PART ${part.index} · Ch ${part.chapters[0].number}${part.chapters.length > 1 ? `–${part.chapters[part.chapters.length - 1].number}` : ""}</div>
                <div class="part-pill-title">${escapeHtml(part.title)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="pill-sm">${partChDone}/${part.chapters.length}</span>
              <span style="color:var(--text-muted);font-size:12px;">${isOpen ? "▲" : "▼"}</span>
            </div>
          </button>

          ${isOpen ? `
            <div class="winding-stage">
              ${buildWindingPathSvg(matched, offsets)}
              <div class="winding-nodes">
                ${matched.map((ch, idx) => {
                  const doneCnt = ch.micro_titles.filter((m) => state.profile.completed?.[m.id]).length;
                  const fullDone = doneCnt === ch.micro_count;
                  const isCurr = ch.id === activeChId && !fullDone;
                  const pct = ch.micro_count ? Math.round((doneCnt / ch.micro_count) * 100) : 0;
                  const r = 34;
                  const circ = 2 * Math.PI * r;
                  const dashOffset = circ - (circ * pct) / 100;
                  const ox = offsets[idx];
                  const labelSide = ox >= 0 ? "on-left" : "on-right";
                  const orbCls = fullDone ? "done" : (isCurr ? "current" : "");
                  const ringStroke = fullDone ? "#7c86ff" : (isCurr ? "#f5b841" : "#343b57");

                  const iconSvg = fullDone
                    ? `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`
                    : (isCurr
                      ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
                      : renderPartSystemIcon(part.id, true));

                  return `
                    <div class="path-node-row">
                      <div class="node-anchor" style="--offset-x:${ox}px;">
                        ${isCurr ? `<div class="continue-float-pill">CONTINUE</div>` : ""}
                        <div class="node-orb-wrap" data-open-ch="${ch.id}">
                          <svg class="node-ring-svg" viewBox="0 0 78 78">
                            <circle cx="39" cy="39" r="${r}" fill="none" stroke="rgba(124,134,255,0.14)" stroke-width="4.5"/>
                            ${pct > 0 ? `<circle cx="39" cy="39" r="${r}" fill="none" stroke="${ringStroke}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${dashOffset}"/>` : ""}
                          </svg>
                          <div class="node-orb ${orbCls}">${iconSvg}</div>
                        </div>

                        <div class="node-label ${labelSide}" data-open-ch="${ch.id}">
                          <div class="node-ch-kicker">CHAPTER ${ch.number}</div>
                          <div class="node-ch-title">${escapeHtml(ch.title)}</div>
                          ${fullDone
                            ? `<span class="read-badge">Read</span>`
                            : `<div class="node-ch-meta">${doneCnt > 0 ? `${doneCnt} of ${ch.micro_count} units` : `${ch.micro_count} units`} · ~${ch.read_minutes} min</div>`
                          }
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

    return `
      <div class="roadmap-top">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">🗺️ نقشه راه McGee</h2>
        </div>
        <div style="flex:1;max-width:340px;">
          <input class="search-input" id="searchInput" placeholder="🔍 جستجو در فصل‌ها..." value="${escapeHtml(state.searchQuery)}" />
        </div>
      </div>

      ${partsHtml || `<div class="card empty-state">فصلی با این عبارت پیدا نشد.</div>`}
    `;
  }

  /* ---------------- 4. Clean Reader (No bottom bar, ✏️ & 📚 icons, Next Lesson / Home) ---------------- */
  function renderReader() {
    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const p = state.profile;
    const chDone = ch.micro_lessons.filter((m) => p.completed?.[m.id]).length;
    const isDone = Boolean(p.completed?.[micro.id]);
    const hasNote = Boolean((p.notes?.[micro.id] || "").trim());
    const savedCount = Object.keys(p.savedChunks || {}).length;

    const slides = state.activeSlides.length ? state.activeSlides : [micro.markdown];
    const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));
    const isLastSlide = sIdx >= slides.length - 1;
    const cleanFullMd = stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
    const contentToRender = state.showFullMicro ? cleanFullMd : slides[sIdx];
    const chunkPrefix = state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`;
    const hasNextLesson = state.activeMicroIndex < ch.micro_lessons.length - 1 || Boolean(findNextChapterId(ch.id));

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" id="btnBackHub">🏠 صفحه اصلی</button>
          <button class="btn" id="btnBackRoadmap">🗺️ نقشه راه</button>
        </div>
        <div class="pill-sm">
          پیشرفت فصل: ${chDone} / ${ch.micro_lessons.length}
        </div>
      </div>

      <div class="reader-layout">
        <aside class="card stepper-panel">
          <div class="stepper-toggle-head" id="btnToggleStepper">
            <span style="font-weight:800;font-size:13.5px;color:var(--text-bright);">
              ایستگاه‌های فصل (${micro.index} از ${ch.micro_lessons.length})
            </span>
            <span style="font-size:12px;color:var(--text-muted);">${window.innerWidth > 1024 ? "" : (state.mobileStepperOpen ? "▲" : "▼")}</span>
          </div>
          <div class="progress-bar-wrap" style="height:6px;margin-top:8px;">
            <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
          </div>
          ${(window.innerWidth > 1024 || state.mobileStepperOpen) ? `
            <div class="stepper-list">
              ${ch.micro_lessons.map((m, idx) => {
                const done = Boolean(p.completed?.[m.id]);
                return `
                  <button class="step-item ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                    <span class="step-status">${done ? "✓" : idx + 1}</span>
                    <span class="step-title">${escapeHtml(m.title)}</span>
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
            <div class="lesson-header-row">
              <div>
                <div class="lesson-kicker">Chapter ${ch.number} · ${escapeHtml(ch.title)} · Unit ${micro.index}/${ch.micro_lessons.length}</div>
                <h1 class="lesson-h1">${escapeHtml(micro.title)}</h1>
                <div class="lesson-chips">
                  <span>⏱️ ~${micro.read_minutes} min</span>
                  <span>•</span>
                  <span>${micro.word_count} words</span>
                  ${isDone ? `<span>•</span><span style="color:var(--indigo);font-weight:700;">✓ خوانده شد</span>` : ""}
                  ${savedCount > 0 ? `<span>•</span><span id="readerSavedCountBadge" style="color:var(--amber);font-weight:700;">📌 ${savedCount}</span>` : ""}
                </div>
              </div>
              <div class="lesson-header-tools">
                <button class="icon-btn ${hasNote ? "has-data" : ""}" id="btnOpenNote" title="یادداشت شخصی">✏️</button>
                ${ch.references_md ? `<button class="icon-btn" id="btnOpenRefs" title="منابع فصل">📚</button>` : ""}
              </div>
            </div>

            <div class="slide-bar">
              <div style="font-size:12.5px;font-weight:700;color:var(--text-bright);">
                ${state.showFullMicro ? "📄 نمایش یکجا" : `📖 صفحه ${sIdx + 1} از ${slides.length}`}
              </div>
              ${!state.showFullMicro && slides.length > 1 ? `
                <div class="slide-dots">
                  ${slides.map((_, idx) => `
                    <span class="slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}" data-jump-slide="${idx}" title="صفحه ${idx + 1}"></span>
                  `).join("")}
                </div>
              ` : ""}
              <button class="pill-sm" id="btnToggleFullMicro" style="cursor:pointer;">
                ${state.showFullMicro ? "📑 صفحه‌به‌صفحه" : "📄 نمایش یکجا"}
              </button>
            </div>

            ${savedCount === 0 ? `
              <div class="dblclick-tip">
                💡 روی هر تکه جمله مهم <strong>Double-click</strong> کن تا بدون شلوغی با تیتر فصلش ذخیره شود.
              </div>
            ` : ""}

            <div class="book-body" id="lessonBody">
              ${renderMarkdown(contentToRender, chunkPrefix, true)}
            </div>

            <!-- Large Comfortable Navigation Buttons (No mobile bottom bar!) -->
            <div class="paged-nav-row">
              <button class="btn nav-big-btn" id="btnSlidePrev" ${(!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0 ? "" : "disabled"}>
                → ${!state.showFullMicro && sIdx > 0 ? "صفحه قبلی" : "درس قبلی"}
              </button>

              ${!state.showFullMicro && !isLastSlide ? `
                <button class="btn btn-primary nav-big-btn" id="btnSlideNext">
                  صفحه بعدی (${sIdx + 2}/${slides.length}) ←
                </button>
              ` : (isDone ? `
                ${hasNextLesson ? `
                  <button class="btn btn-primary nav-big-btn" id="btnNextLesson">
                    ورود به درس بعدی ←
                  </button>
                ` : ""}
                <button class="btn nav-big-btn" id="btnGoHomeAfter">
                  🏠 برگشت به صفحه اصلی
                </button>
              ` : `
                <button class="btn btn-amber nav-big-btn" id="btnCompleteMicro">
                  ✅ اتمام و درس بعدی (+${PUZZLES_COMPLETE} 🧩) ←
                </button>
              `)}
            </div>
          </article>
        </div>
      </div>
    `;
  }

  /* ---------------- 5. Hierarchical Saved Highlights ---------------- */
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
      <div class="roadmap-top">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">📌 بانک نکات ذخیره‌شده (${allChunks.length})</h2>
        </div>
        <div style="flex:1;max-width:340px;">
          <input class="search-input" id="savedSearchInput" placeholder="🔍 جستجو در نکات..." value="${escapeHtml(state.savedSearch)}" />
        </div>
      </div>

      ${!sortedParts.length ? `
        <div class="card empty-state">
          هنوز نکته‌ای ذخیره نشده است.<br>
          <small>داخل درسنامه روی هر تکه جمله مهم <strong>Double-click</strong> کن تا زیر تیتر و فصلش اینجا ذخیره شود.</small>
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
                          <button class="pill-sm" data-jump-chunk-mid="${escapeHtml(mId)}" data-jump-chunk-sidx="${it.slideIdx || 0}" style="cursor:pointer;color:var(--indigo);">
                            ↗ رفتن به همین صفحه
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
    const btn = document.getElementById("btnLoginSubmit");

    const doLogin = async () => {
      const cleanCode = codeInput.value.trim();
      if (!cleanCode) { showToast("لطفاً یک نام یا کد بنویس"); codeInput.focus(); return; }
      btn.disabled = true;
      btn.textContent = "در حال اتصال و بررسی...";

      state.userCode = cleanCode;
      state.isAuthenticated = true;
      localStorage.setItem(ACTIVE_USER_KEY, cleanCode);

      state.profile = await loadLocalProfile(cleanCode);
      await saveLocalOnly(state.profile);
      await fetchIndex();
      // Pull cloud immediately on login so existing device data loads right away!
      await pullAndMerge(true, true);
      state.view = "hub";
      render();
    };

    btn.onclick = doLogin;
    codeInput.onkeydown = (e) => { if (e.key === "Enter") doLogin(); };
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) btnRes.onclick = () => openMicroById(btnRes.dataset.mid, Number(btnRes.dataset.sidx || 0));
    const syncBadge = document.getElementById("hubSyncBadge");
    if (syncBadge) syncBadge.onclick = () => pullAndMerge(true, false);
    const instHub = document.getElementById("btnInstallHub");
    if (instHub) instHub.onclick = triggerInstallPrompt;

    document.querySelectorAll("[data-font-size]").forEach((btn) => {
      btn.onclick = () => {
        const sz = btn.dataset.fontSize;
        state.bookSize = sz;
        localStorage.setItem("sh_book_size", sz);
        document.documentElement.style.setProperty("--book-size", sz);
        render(false);
      };
    });

    document.querySelectorAll("[data-go]").forEach((card) => {
      card.onclick = () => { state.view = card.dataset.go; render(); };
    });
  }

  function bindRoadmapEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = () => {
        state.searchQuery = search.value;
        const pos = search.selectionStart;
        render(false);
        const fresh = document.getElementById("searchInput");
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      };
    }
    document.querySelectorAll("[data-toggle-part]").forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.dataset.togglePart;
        if (state.openParts.has(pid)) state.openParts.delete(pid);
        else state.openParts.add(pid);
        render(false);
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
    if (toggleStepperBtn && window.innerWidth <= 1024) {
      toggleStepperBtn.onclick = () => { state.mobileStepperOpen = !state.mobileStepperOpen; render(false); };
    }

    document.querySelectorAll("[data-step-idx]").forEach((btn) => {
      btn.onclick = () => {
        if (window.innerWidth <= 1024) state.mobileStepperOpen = false;
        setActiveMicro(Number(btn.dataset.stepIdx), 0);
        saveAndSync(state.profile);
        render();
      };
    });

    document.querySelectorAll("[data-jump-slide]").forEach((dot) => {
      dot.onclick = () => {
        state.activeSlideIndex = Number(dot.dataset.jumpSlide);
        state.profile.lastPosition = {
          chapterId: state.activeChapter.id,
          microId: state.activeChapter.micro_lessons[state.activeMicroIndex].id,
          slideIdx: state.activeSlideIndex
        };
        saveAndSync(state.profile);
        render();
      };
    });

    document.getElementById("btnToggleFullMicro").onclick = () => {
      state.showFullMicro = !state.showFullMicro;
      render(false);
    };

    const kpBtn = document.getElementById("btnToggleKeyPoints");
    if (kpBtn) kpBtn.onclick = () => { state.keyPointsOpen = !state.keyPointsOpen; render(false); };

    document.querySelectorAll("#lessonBody img[data-zoom]").forEach((img) => {
      img.onclick = () => {
        document.getElementById("imgModalTarget").src = img.dataset.zoom;
        document.getElementById("imgModal").classList.add("open");
      };
    });

    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];

    // ✏️ Note icon modal
    document.getElementById("btnOpenNote").onclick = () => {
      document.getElementById("noteModalSubtitle").textContent = `Ch.${ch.number} · ${micro.title}`;
      document.getElementById("modalNoteInput").value = state.profile.notes?.[micro.id] || "";
      document.getElementById("noteModal").classList.add("open");
    };

    // 📚 References icon modal
    const btnRefs = document.getElementById("btnOpenRefs");
    if (btnRefs) {
      btnRefs.onclick = () => {
        document.getElementById("refsModalBody").innerHTML = renderMarkdown(ch.references_md);
        document.getElementById("refsModal").classList.add("open");
      };
    }

    // Silent Double-Click Save (no popup toast!)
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
        }

        const totalSaved = Object.keys(state.profile.savedChunks).length;
        const badge = document.getElementById("readerSavedCountBadge");
        if (badge) badge.textContent = `📌 ${totalSaved}`;
        const tip = document.querySelector(".dblclick-tip");
        if (tip && totalSaved > 0) tip.style.display = "none";

        await saveAndSync(state.profile);
        updateChrome();
      };
    }

    // Prev
    document.getElementById("btnSlidePrev").onclick = () => {
      if (!state.showFullMicro && state.activeSlideIndex > 0) {
        state.activeSlideIndex--;
        state.profile.lastPosition = { chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex };
        saveAndSync(state.profile);
        render();
      } else if (state.activeMicroIndex > 0) {
        setActiveMicro(state.activeMicroIndex - 1, 0);
        saveAndSync(state.profile);
        render();
      }
    };

    // Next Slide
    const btnSlideNext = document.getElementById("btnSlideNext");
    if (btnSlideNext) {
      btnSlideNext.onclick = () => {
        if (state.activeSlideIndex < state.activeSlides.length - 1) {
          state.activeSlideIndex++;
          state.profile.lastPosition = { chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex };
          saveAndSync(state.profile);
          render();
        }
      };
    }

    const advanceToNextLesson = async () => {
      if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
        setActiveMicro(state.activeMicroIndex + 1, 0);
        await saveAndSync(state.profile);
        render();
      } else {
        const nextChId = findNextChapterId(ch.id);
        if (nextChId) await openChapter(nextChId, 0, 0);
        else { state.view = "roadmap"; render(); }
      }
    };

    // Complete (+10 🧩) & Next
    const btnComplete = document.getElementById("btnCompleteMicro");
    if (btnComplete) {
      btnComplete.onclick = async () => {
        touchStreak();
        if (!state.profile.completed[micro.id]) {
          state.profile.completed[micro.id] = Date.now();
          state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
          showToast(`+${PUZZLES_COMPLETE} 🧩`);
        }
        if (ch.micro_lessons.every((m) => state.profile.completed[m.id])) {
          spawnConfetti();
        }
        await advanceToNextLesson();
      };
    }

    // Already completed -> Next Lesson / Back Home
    const btnNextLesson = document.getElementById("btnNextLesson");
    if (btnNextLesson) btnNextLesson.onclick = advanceToNextLesson;
    const btnGoHomeAfter = document.getElementById("btnGoHomeAfter");
    if (btnGoHomeAfter) btnGoHomeAfter.onclick = () => { state.view = "hub"; render(); };
  }

  function bindSavedEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    const sIn = document.getElementById("savedSearchInput");
    if (sIn) {
      sIn.oninput = () => {
        state.savedSearch = sIn.value;
        const pos = sIn.selectionStart;
        render(false);
        const fresh = document.getElementById("savedSearchInput");
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      };
    }
    document.querySelectorAll("[data-jump-chunk-mid]").forEach((btn) => {
      btn.onclick = () => openMicroById(btn.dataset.jumpChunkMid, Number(btn.dataset.jumpChunkSidx || 0));
    });
    document.querySelectorAll("[data-del-chunk]").forEach((btn) => {
      btn.onclick = async () => {
        const cid = btn.dataset.delChunk;
        delete state.profile.savedChunks[cid];
        if (!state.profile.deletedChunks) state.profile.deletedChunks = {};
        state.profile.deletedChunks[cid] = Date.now();
        await saveAndSync(state.profile);
        render(false);
      };
    });
  }

  /* ---------------- Global Init, Install & Modals ---------------- */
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
    document.getElementById("modalMinutes").textContent = state.profile.totalMinutes || 0;
    document.getElementById("modalSyncStatus").textContent =
      syncState === "synced" ? "🟢 همگام و به‌روز" : (syncState === "syncing" ? "🟡 در حال همگام‌سازی" : (syncState === "error" ? "🔴 خطا در اتصال" : "⚪ محلی"));
    syncSettingsUI();
    modal.classList.add("open");
  }

  async function init() {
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
        if (state.view === "hub") render(false);
      };
    });

    // Rail & Mobile Nav
    document.querySelectorAll("[data-rail-go]").forEach((btn) => {
      btn.onclick = () => {
        if (!state.isAuthenticated) return;
        state.view = btn.dataset.railGo;
        render();
      };
    });
    document.getElementById("railLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; render(); } };
    document.getElementById("mobileLogoBtn").onclick = () => { if (state.isAuthenticated) { state.view = "hub"; render(); } };
    document.getElementById("btnTimer").onclick = toggleTimer;

    // Install PWA listeners
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateChrome();
      if (state.view === "hub") render(false);
    });
    document.getElementById("railInstallBtn").onclick = triggerInstallPrompt;
    document.getElementById("btnInstallFromModal").onclick = triggerInstallPrompt;

    // Settings & Account modal (⚙️)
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
      localStorage.setItem(ACTIVE_USER_KEY, code);
      lastKnownRemoteUpdatedAt = "";
      state.profile = await loadLocalProfile(code);
      await saveLocalOnly(state.profile);
      await pullAndMerge(true, true);
      settingsModal.classList.remove("open");
      showToast(`حساب فعال: ${code}`);
      render();
    };

    document.getElementById("btnLogout").onclick = () => {
      localStorage.removeItem(ACTIVE_USER_KEY);
      lastKnownRemoteUpdatedAt = "";
      state.isAuthenticated = false;
      state.view = "login";
      settingsModal.classList.remove("open");
      render();
    };

    document.getElementById("btnExportBackup").onclick = () => {
      const blob = new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `sh_study_${state.profile.code}_${todayKey()}.json`;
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
        localStorage.setItem(ACTIVE_USER_KEY, targetCode);
        state.profile = normalizeProfile(parsed, targetCode);
        await saveAndSync(state.profile);
        settingsModal.classList.remove("open");
        showToast("بکاپ بازیابی شد ✅");
        render();
      } catch (_) {
        showToast("فایل بکاپ نامعتبر است");
      }
    };

    // Note modal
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
      render(false);
    };

    // Refs modal
    const refsModal = document.getElementById("refsModal");
    document.getElementById("btnCloseRefsModal").onclick = () => refsModal.classList.remove("open");
    refsModal.onclick = (e) => { if (e.target === refsModal) refsModal.classList.remove("open"); };

    // Quick Search modal
    const searchModal = document.getElementById("searchModal");
    document.getElementById("railSearchBtn").onclick = () => {
      if (!state.isAuthenticated) return;
      searchModal.classList.add("open");
      document.getElementById("globalSearchInput").focus();
    };
    document.getElementById("btnCloseSearchModal").onclick = () => searchModal.classList.remove("open");
    searchModal.onclick = (e) => { if (e.target === searchModal) searchModal.classList.remove("open"); };
    document.getElementById("globalSearchInput").oninput = (e) => {
      const q = e.target.value.trim().toLowerCase();
      const box = document.getElementById("globalSearchResults");
      if (!q || !state.index) { box.innerHTML = ""; return; }
      const hits = [];
      for (const part of state.index.parts) {
        for (const ch of part.chapters) {
          if (ch.title.toLowerCase().includes(q)) {
            hits.push({ chId: ch.id, label: `Ch.${ch.number}: ${ch.title}`, sub: part.title });
          }
          for (const m of ch.micro_titles) {
            if (m.title.toLowerCase().includes(q)) {
              hits.push({ mid: m.id, label: m.title, sub: `Ch.${ch.number}: ${ch.title}` });
            }
          }
        }
      }
      box.innerHTML = hits.slice(0, 18).map((h) => `
        <button class="step-item" data-gs-chid="${h.chId || ""}" data-gs-mid="${h.mid || ""}">
          <span class="step-title"><strong>${escapeHtml(h.label)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(h.sub)}</small></span>
        </button>
      `).join("") || `<div class="empty-state" style="padding:14px;">موردی پیدا نشد.</div>`;
      box.querySelectorAll("[data-gs-chid]").forEach((btn) => {
        btn.onclick = () => {
          searchModal.classList.remove("open");
          if (btn.dataset.gsMid) openMicroById(btn.dataset.gsMid, 0);
          else openChapter(btn.dataset.gsChid, 0, 0);
        };
      });
    };

    document.getElementById("imgModal").onclick = () => document.getElementById("imgModal").classList.remove("open");

    // Automatic background sync on focus / visibility / interval
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.isAuthenticated) {
        pullAndMerge(false, true);
      }
    });
    window.addEventListener("focus", () => {
      if (state.isAuthenticated) pullAndMerge(false, true);
    });
    setInterval(() => {
      if (document.visibilityState === "visible" && state.isAuthenticated) {
        pullAndMerge(false, true);
      }
    }, 12000);

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    if (state.isAuthenticated && state.userCode) {
      state.profile = await loadLocalProfile(state.userCode);
      await fetchIndex();
      state.view = "hub";
      render();
      await pullAndMerge(true, true);
    } else {
      state.view = "login";
      render();
    }
  }

  init().catch((err) => {
    document.getElementById("appRoot").innerHTML =
      `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}</div>`;
  });
})();
