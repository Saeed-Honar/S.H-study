/* S.H Study Hub — McGee Ph/D Gamified Micro-Lesson Web App (v2) */
(() => {
  "use strict";

  const DAILY_GOAL_DEFAULT = 5;
  const XP_PER_MICRO = 15;
  const XP_CHAPTER_BONUS = 50;
  const XP_NOTE_BONUS = 10;
  const XP_HIGHLIGHT_BONUS = 5;
  const XP_MINUTE_BONUS = 2;

  const PART_COLORS = [
    "#4fd1c5", "#60a5fa", "#34d399", "#fbbf24", "#a78bfa",
    "#38bdf8", "#f472b6", "#fb7185", "#2dd4bf", "#818cf8",
    "#4ade80", "#facc15", "#c084fc", "#38bdf8", "#94a3b8"
  ];

  const LEVELS = [
    { level: 1, minXp: 0, title: "Medical Student" },
    { level: 2, minXp: 100, title: "Clinical Extern" },
    { level: 3, minXp: 280, title: "Junior Intern" },
    { level: 4, minXp: 550, title: "Senior Intern" },
    { level: 5, minXp: 950, title: "PGY-1 Resident" },
    { level: 6, minXp: 1500, title: "Chief Resident" },
    { level: 7, minXp: 2300, title: "Clinical Fellow" },
    { level: 8, minXp: 3400, title: "Attending Physician" },
    { level: 9, minXp: 4800, title: "Master Diagnostician" },
    { level: 10, minXp: 6800, title: "Sir William Osler" }
  ];

  const BADGES = [
    { id: "first_step", icon: "🩺", name: "اولین معاینه", desc: "تکمیل اولین میکرودرسنامه", check: (p) => Object.keys(p.completed).length >= 1 },
    { id: "ten_micro", icon: "⚡", name: "شروع پرقدرت", desc: "تکمیل ۱۰ میکرودرسنامه", check: (p) => Object.keys(p.completed).length >= 10 },
    { id: "fifty_micro", icon: "🔥", name: "ریتم بالینی", desc: "تکمیل ۵۰ میکرودرسنامه", check: (p) => Object.keys(p.completed).length >= 50 },
    { id: "hundred_micro", icon: "💯", name: "باشگاه ۱۰۰تایی", desc: "تکمیل ۱۰۰ میکرودرسنامه", check: (p) => Object.keys(p.completed).length >= 100 },
    { id: "chunk_saver", icon: "📌", name: "نکته‌چین دقیق", desc: "ذخیره ۵ نکته با دابل‌کلیک", check: (p) => Object.keys(p.savedChunks || {}).length >= 5 },
    { id: "first_chapter", icon: "📘", name: "فتح یک فصل", desc: "اتمام کامل یک فصل از کتاب", check: (p) => Object.keys(p.chapterBonuses).length >= 1 },
    { id: "five_chapters", icon: "📚", name: "فصل‌شکن", desc: "اتمام کامل ۵ فصل", check: (p) => Object.keys(p.chapterBonuses).length >= 5 },
    { id: "streak_3", icon: "🕯️", name: "استمرار ۳ روزه", desc: "۳ روز مطالعه پیاپی", check: (p) => (p.streak?.count || 0) >= 3 },
    { id: "streak_7", icon: "🏆", name: "هفته طلایی", desc: "۷ روز مطالعه پیاپی", check: (p) => (p.streak?.count || 0) >= 7 },
    { id: "note_taker", icon: "📝", name: "یادداشت‌بردار", desc: "ثبت ۵ یادداشت شخصی", check: (p) => Object.values(p.notes).filter((v) => v && v.trim()).length >= 5 },
    { id: "cardiac_pro", icon: "❤️", name: "متخصص قلب", desc: "اتمام یکی از فصل‌های بخش قلب", check: (p, idx) => hasPartChapterDone(p, idx, ["part_08", "part_09"]) }
  ];

  function hasPartChapterDone(profile, indexData, partIds) {
    if (!indexData) return false;
    for (const part of indexData.parts) {
      if (partIds.includes(part.id)) {
        for (const ch of part.chapters) {
          if (profile.chapterBonuses[ch.id]) return true;
        }
      }
    }
    return false;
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
      xp: 0,
      completed: {},
      confidence: {},
      bookmarks: {},
      notes: {},
      savedChunks: {}, // { chunkId: { id, text, partId, partTitle, chapterId, chapterNum, chapterTitle, microId, microTitle, slideIdx, savedAt } }
      daily: {},
      totalMinutes: 0,
      lastPosition: null, // { chapterId, microId, slideIdx }
      streak: { count: 0, lastDate: null },
      chapterBonuses: {},
      unlockedBadges: {},
      updatedAt: new Date().toISOString()
    };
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
      if (fromDb) {
        const merged = { ...defaultProfile(code, displayName), ...fromDb };
        if (displayName && !fromDb.displayName) merged.displayName = displayName;
        return merged;
      }
    }
    try {
      const raw = localStorage.getItem(`mcgee_profile_${code}`);
      if (raw) return { ...defaultProfile(code, displayName), ...JSON.parse(raw) };
    } catch (_) {}
    return defaultProfile(code, displayName);
  }

  async function saveProfile(profile) {
    profile.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(`mcgee_profile_${profile.code}`, JSON.stringify(profile));
      const known = JSON.parse(localStorage.getItem("mcgee_known_codes") || "[]");
      const entry = { code: profile.code, displayName: profile.displayName || profile.code, xp: profile.xp || 0 };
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

  function getKnownProfiles() {
    try {
      const known = JSON.parse(localStorage.getItem("mcgee_known_codes") || "[]");
      // Also pick up any legacy profile keys in localStorage
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("mcgee_profile_")) {
          const code = k.replace("mcgee_profile_", "");
          if (!known.some((x) => x.code === code)) {
            const parsed = JSON.parse(localStorage.getItem(k) || "{}");
            known.push({ code, displayName: parsed.displayName || code, xp: parsed.xp || 0 });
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
    view: "hub", // "login" | "hub" | "roadmap" | "reader" | "saved" | "review" | "analytics"
    searchQuery: "",
    savedSearch: "",
    openParts: new Set(["part_01", "part_03"]),
    activeChapter: null,
    activeMicroIndex: 0,
    activeSlides: [],
    activeSlideIndex: 0,
    showFullMicro: false,
    keyPointsOpen: true,
    refsOpen: false,
    timerRunning: false,
    timerSeconds: 0,
    timerInterval: null
  };

  /* ---------------- Date, XP & Badges Helpers ---------------- */
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function yesterdayKey() {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getLevelInfo(xp) {
    let curr = LEVELS[0];
    let next = LEVELS[1];
    for (let i = 0; i < LEVELS.length; i++) {
      if (xp >= LEVELS[i].minXp) {
        curr = LEVELS[i];
        next = LEVELS[i + 1] || null;
      }
    }
    const pct = next
      ? Math.min(100, Math.round(((xp - curr.minXp) / (next.minXp - curr.minXp)) * 100))
      : 100;
    return { curr, next, pct };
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
    const colors = ["#4fd1c5", "#34d399", "#fbbf24", "#fb7185", "#a78bfa"];
    for (let i = 0; i < 24; i++) {
      const p = document.createElement("div");
      p.className = "confetti-piece";
      p.style.left = `${15 + Math.random() * 70}vw`;
      p.style.top = `${15 + Math.random() * 25}vh`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 1600);
    }
  }

  function touchDailyActivity(xpDelta, microDelta = 0, minDelta = 0) {
    const today = todayKey();
    const yest = yesterdayKey();
    const p = state.profile;
    if (!p.daily[today]) p.daily[today] = { microCount: 0, minutes: 0, xp: 0 };
    p.daily[today].xp += xpDelta;
    p.daily[today].microCount += microDelta;
    p.daily[today].minutes += minDelta;

    if (microDelta > 0 || minDelta > 0) {
      if (p.streak.lastDate === today) {
        // already counted today
      } else if (p.streak.lastDate === yest) {
        p.streak.count = (p.streak.count || 0) + 1;
        p.streak.lastDate = today;
      } else {
        p.streak.count = 1;
        p.streak.lastDate = today;
      }
    }
  }

  function addXp(amount, reason, microDelta = 0, minDelta = 0) {
    const prevLvl = getLevelInfo(state.profile.xp).curr.level;
    state.profile.xp += amount;
    touchDailyActivity(amount, microDelta, minDelta);
    const newLvl = getLevelInfo(state.profile.xp).curr;
    if (amount > 0) showToast(`+${amount} XP — ${reason}`);
    if (newLvl.level > prevLvl) {
      spawnConfetti();
      showToast(`🎉 ارتقا به سطح ${newLvl.level}: ${newLvl.title}`);
    }
    checkBadges();
  }

  function checkBadges() {
    const p = state.profile;
    for (const b of BADGES) {
      if (!p.unlockedBadges[b.id] && b.check(p, state.index)) {
        p.unlockedBadges[b.id] = Date.now();
        spawnConfetti();
        showToast(`🏆 نشان جدید باز شد: ${b.name}`);
      }
    }
  }

  /* ---------------- Smart Information-Unit Chunker (for Double-Click Save) ---------------- */
  function protectTextForSentenceSplit(text) {
    // Protect medical abbreviations, decimals, subheadings (**a.**, **1.**), initials, and parentheses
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

    // 1. Split into sentences safely
    const safe = protectTextForSentenceSplit(trimmed);
    const rawSentences = safe
      .split(/(?<=[.!?])\s+(?=[A-Z0-9(“"']|\*\*)/)
      .map((s) => s.replace(/\u0001/g, ".").trim())
      .filter(Boolean);

    // 2. Refine overly dense sentences (>38 words) by splitting on semicolons or major clause markers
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

    // 3. Group tiny adjacent sentences (<11 words) so chunks carry real information density (~12-36 words)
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
    // Do not chunk standalone images or pure short headings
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

  /* ---------------- Paged Slide Splitter (Page-by-Page inside Micro-Lesson) ---------------- */
  function splitMarkdownIntoSlides(md) {
    if (!md) return [""];
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        i++;
        continue;
      }
      // Heading: attach with the following block when possible
      if (/^#{1,4}\s+/.test(trimmed)) {
        const hLine = lines[i];
        i++;
        while (i < lines.length && !lines[i].trim()) i++;
        const nextLines = [hLine, ""];
        if (i < lines.length) {
          // Consume one block after heading
          if (lines[i].trim().startsWith("|")) {
            while (i < lines.length && lines[i].trim().startsWith("|")) {
              nextLines.push(lines[i]);
              i++;
            }
          } else {
            while (i < lines.length && lines[i].trim()) {
              nextLines.push(lines[i]);
              i++;
            }
          }
        }
        blocks.push({ text: nextLines.join("\n"), isTableOrImg: false });
        continue;
      }

      // Table
      if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
        const tLines = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          tLines.push(lines[i]);
          i++;
        }
        blocks.push({ text: tLines.join("\n"), isTableOrImg: true });
        continue;
      }

      // Image
      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        blocks.push({ text: trimmed, isTableOrImg: true });
        i++;
        continue;
      }

      // List or Paragraph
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

    // Group blocks into comfortable slides (~95 to 145 words per page)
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

  /* ---------------- Safe Textbook Markdown Renderer ---------------- */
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
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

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
          for (let c = 0; c < headers.length; c++) {
            tbl += `<td>${formatInline(r[c] || "")}</td>`;
          }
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
          const liText = lines[i].trim().replace(/^[-*+]\s+/, "");
          html.push(`<li>${renderChunkedInline(liText, `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
          i++;
        }
        html.push("</ul>");
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        html.push("<ol>");
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          blockCounter++;
          const liText = lines[i].trim().replace(/^\d+\.\s+/, "");
          html.push(`<li>${renderChunkedInline(liText, `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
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
        const pText = pLines.join(" ");
        html.push(`<p>${renderChunkedInline(pText, `${chunkPrefix}_b${blockCounter}`, enableChunks)}</p>`);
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
      if (!resp.ok) {
        showToast("خطا در بارگذاری فصل");
        return;
      }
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
    const lvl = getLevelInfo(p.xp);
    document.getElementById("hudUserCode").textContent = p.code;
    document.getElementById("hudXpText").textContent = `${p.xp} XP · Lv.${lvl.curr.level}`;
    document.getElementById("hudStreakText").textContent = `${p.streak?.count || 0} روز`;

    const mins = String(Math.floor(state.timerSeconds / 60)).padStart(2, "0");
    const secs = String(state.timerSeconds % 60).padStart(2, "0");
    const btnTimer = document.getElementById("btnTimer");
    document.getElementById("hudTimerText").textContent = `${mins}:${secs}`;
    btnTimer.classList.toggle("timer-running", state.timerRunning);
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
        addXp(XP_MINUTE_BONUS, "۱ دقیقه مطالعه متمرکز", 0, 1);
        await saveProfile(state.profile);
        if (state.view === "hub" || state.view === "analytics") render();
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
      case "review":
        root.innerHTML = renderReviewQueue();
        bindReviewEvents();
        break;
      case "analytics":
        root.innerHTML = renderAnalytics();
        bindAnalyticsEvents();
        break;
      case "hub":
      default:
        root.innerHTML = renderHub();
        bindHubEvents();
        break;
    }
  }

  /* ---------------- 1. Login Gate View ---------------- */
  function renderLogin() {
    const known = getKnownProfiles();
    return `
      <div class="login-shell">
        <div class="card login-card">
          <div class="login-logo-row">
            <div class="brand-logo" style="width:48px;height:48px;font-size:18px;">SH</div>
            <div>
              <h1 style="margin:0;font-size:20px;color:var(--text-bright);">ورود به دستیار مطالعه S.H</h1>
              <div style="font-size:12.5px;color:var(--text-muted);">پلتفرم میکرودرسنامه و مرور هوشمند پزشکی</div>
            </div>
          </div>

          <p style="font-size:13.5px;color:var(--text-muted);margin:0 0 16px;">
            کد کاربری اختصاصی خودت را وارد کن تا پیشرفت مطالعه، استریک، نکات دابل‌کلیک و یادداشت‌ها دقیقاً با همان کد ثبت و نگهداری شوند.
          </p>

          <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">کد کاربری (User Code)</label>
              <input class="search-input" id="loginCodeInput" placeholder="مثلاً: SAEED-01 یا DR-2026" value="${escapeHtml(localStorage.getItem("mcgee_last_code") || "SAEED-01")}" style="direction:ltr;text-align:left;" />
            </div>
            <div>
              <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">نام نمایشی (اختیاری)</label>
              <input class="search-input" id="loginNameInput" placeholder="مثلاً: سعید" />
            </div>
            <div style="display:flex;gap:8px;margin-top:4px;">
              <button class="btn btn-primary" id="btnLoginSubmit" style="flex:1;">ورود به داشبورد ←</button>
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
                    <span style="color:var(--amber);font-size:11px;">(${k.xp || 0} XP)</span>
                  </button>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  /* ---------------- 2. Medofast-Style Home Hub ---------------- */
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
    const today = p.daily[todayKey()] || { microCount: 0, minutes: 0, xp: 0 };
    const dailyPct = Math.min(100, Math.round((today.microCount / DAILY_GOAL_DEFAULT) * 100));
    const dashOffset = 176 - (176 * dailyPct) / 100;
    const lvl = getLevelInfo(p.xp);
    const cont = getContinueTarget();

    const savedCount = Object.keys(p.savedChunks || {}).length;
    const reviewCount = Object.values(p.confidence).filter((c) => c === "review" || c === "hard").length;
    const badgeCount = Object.keys(p.unlockedBadges).length;

    return `
      <section class="hub-welcome">
        <div class="card hub-banner">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
              <span class="pill-sm" style="background:var(--accent-soft);color:var(--accent);border-color:transparent;">
                👋 سلام ${escapeHtml(p.displayName || p.code)} · کد: <span style="direction:ltr;">${escapeHtml(p.code)}</span>
              </span>
              <span style="font-size:12px;color:var(--text-muted);">سطح ${lvl.curr.level}: ${lvl.curr.title}</span>
            </div>
            <h1 style="margin:10px 0 4px;font-size:21px;color:var(--text-bright);">داشبورد مطالعه بالینی</h1>
            <p style="margin:0;font-size:13px;color:var(--text-muted);">
              از اینجا بخش مورد نظرت رو انتخاب کن یا مستقیماً ادامه آخرین ایستگاه مطالعه‌ات رو باز کن.
            </p>
          </div>

          <div class="hub-stats-grid">
            <div class="mini-stat">
              <div class="mini-stat-val">${doneTotal}</div>
              <div class="mini-stat-lbl">ایستگاه تکمیل‌شده</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-val">${savedCount}</div>
              <div class="mini-stat-lbl">نکته ذخیره‌شده</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-val">${p.totalMinutes || 0}</div>
              <div class="mini-stat-lbl">دقیقه مطالعه</div>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <div style="font-size:12.5px;color:var(--text-muted);">
              آخرین ایستگاه: <strong style="color:var(--text-bright);direction:ltr;display:inline-block;">Ch.${cont.chNum}: ${escapeHtml(cont.microTitle)}</strong>
            </div>
            <button class="btn btn-primary" id="btnHubResume" data-mid="${cont.microId}" data-sidx="${cont.slideIdx || 0}">
              ▶ ادامه مطالعه
            </button>
          </div>
        </div>

        <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div class="quest-row">
            <div>
              <div style="font-size:12px;color:var(--text-muted);font-weight:700;">🎯 هدف روزانه امروز</div>
              <div style="font-size:18px;font-weight:800;color:var(--text-bright);margin-top:2px;">
                ${today.microCount} از ${DAILY_GOAL_DEFAULT} میکرودرسنامه
              </div>
              <div style="font-size:12.5px;color:var(--text-muted);">
                امروز: ${today.xp} XP · ${today.minutes} دقیقه · 🔥 استریک ${p.streak?.count || 0} روز
              </div>
            </div>
            <div class="ring-wrap">
              <svg width="68" height="68" viewBox="0 0 68 68">
                <circle cx="34" cy="34" r="28" fill="none" stroke="var(--border)" stroke-width="6"></circle>
                <circle cx="34" cy="34" r="28" fill="none" stroke="var(--emerald)" stroke-width="6"
                  stroke-linecap="round" stroke-dasharray="176" stroke-dashoffset="${dashOffset}"
                  transform="rotate(-90 34 34)"></circle>
              </svg>
              <div class="ring-text">${dailyPct}%</div>
            </div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
              <span>پیشرفت کل McGee Ph/D</span>
              <strong>${overallPct}% (${doneTotal}/${idx.total_micro_lessons})</strong>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar-fill" style="width:${overallPct}%"></div>
            </div>
          </div>

          <div class="level-box">
            <div class="level-top">
              <span>⚡ ${p.xp} XP کل</span>
              <span style="color:var(--amber);">${lvl.next ? `تا سطح بعدی: ${lvl.next.minXp - p.xp} XP` : "MAX"}</span>
            </div>
            <div class="progress-bar-wrap" style="height:7px;">
              <div class="progress-bar-fill" style="width:${lvl.pct}%;background:linear-gradient(90deg,var(--amber),#f59e0b);"></div>
            </div>
          </div>
        </div>
      </section>

      <h2 style="font-size:16px;margin:0 0 12px;color:var(--text-bright);">ماژول‌های آموزشی</h2>
      <section class="hub-modules-grid">
        <div class="hub-module-card primary-module" data-go="roadmap">
          <div>
            <div class="module-icon-badge" style="background:var(--accent-soft);color:var(--accent);">🗺️</div>
            <h3 class="module-title" style="margin-top:12px;">نقشه راه درسنامه McGee</h3>
            <p class="module-desc">
              مسیر مرحله‌به‌مرحله ۷۱ فصل و ۷۰۹ میکرودرسنامه به شکل Road Map، همراه با مطالعه صفحه‌به‌صفحه.
            </p>
          </div>
          <div class="module-foot">
            <span>${idx.total_parts} بخش · ${overallPct}% تکمیل</span>
            <span>ورود به نقشه ←</span>
          </div>
        </div>

        <div class="hub-module-card" data-go="saved">
          <div>
            <div class="module-icon-badge" style="background:var(--amber-soft);color:var(--amber);">📌</div>
            <h3 class="module-title" style="margin-top:12px;">بانک نکات ذخیره‌شده</h3>
            <p class="module-desc">
              جملات و نکات مهمی که با دابل‌کلیک ذخیره کردی، مرتب‌شده دقیقاً زیر نام فصل و سرفصل مربوطه.
            </p>
          </div>
          <div class="module-foot" style="color:var(--amber);">
            <span>${savedCount} نکته ذخیره شده</span>
            <span>مشاهده نکات ←</span>
          </div>
        </div>

        <div class="hub-module-card" data-go="review">
          <div>
            <div class="module-icon-badge" style="background:var(--rose-soft);color:var(--rose);">🔁</div>
            <h3 class="module-title" style="margin-top:12px;">دستیار مرور هوشمند</h3>
            <p class="module-desc">
              مرور ایستگاه‌هایی که برچسب «🟡 نیاز به مرور» یا «🔴 سخت» خورده‌اند برای تثبیت حافظه.
            </p>
          </div>
          <div class="module-foot" style="color:var(--rose);">
            <span>${reviewCount} ایستگاه در صف مرور</span>
            <span>شروع مرور ←</span>
          </div>
        </div>

        <div class="hub-module-card" data-go="analytics">
          <div>
            <div class="module-icon-badge" style="background:var(--lavender-soft);color:var(--lavender);">🏆</div>
            <h3 class="module-title" style="margin-top:12px;">گزارش عملکرد و دستاوردها</h3>
            <p class="module-desc">
              نمودار فعالیت ۷ روز اخیر، وضعیت نشان‌های دریافت‌شده (${badgeCount}/${BADGES.length}) و آمار یادداشت‌ها.
            </p>
          </div>
          <div class="module-foot" style="color:var(--lavender);">
            <span>${badgeCount} نشان باز شده</span>
            <span>مشاهده آمار ←</span>
          </div>
        </div>

        <div class="hub-module-card soon-module">
          <div>
            <div class="module-icon-badge" style="background:var(--emerald-soft);color:var(--emerald);">📝</div>
            <h3 class="module-title" style="margin-top:12px;">بانک تست و آزمون‌ساز (نسخه بعدی)</h3>
            <p class="module-desc">
              تست‌های طبقه‌بندی‌شده به همراه پاسخ‌نامه کوتاه و لینک مستقیم به درسنامه کامل همان مبحث.
            </p>
          </div>
          <div class="module-foot" style="color:var(--text-muted);">
            <span>آماده برای فاز دوم</span>
            <span>🔒 به‌زودی</span>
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
                  ${part.chapters.length} فصل · ${partDoneMicro} از ${partTotalMicro} ایستگاه تکمیل شده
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
                          ${ch.micro_count} میکرودرسنامه · ~${ch.read_minutes} دقیقه ${isCurr ? "· 📍 آخرین موقعیت" : ""}
                        </div>
                        <div class="micro-dots" title="وضعیت ایستگاه‌های فصل">
                          ${ch.micro_titles.map((m) => {
                            const done = Boolean(state.profile.completed[m.id]);
                            const conf = state.profile.confidence[m.id];
                            const cls = done ? "done" : (conf === "hard" ? "hard" : (conf === "review" ? "review" : ""));
                            return `<span class="micro-dot ${cls}" title="${escapeHtml(m.title)}"></span>`;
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
        <div style="display:flex;gap:8px;flex:1;max-width:360px;">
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
    const isDone = Boolean(p.completed[micro.id]);
    const conf = p.confidence[micro.id] || "";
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
          <div style="font-weight:800;font-size:13.5px;color:var(--text-bright);">
            ایستگاه‌های فصل (${ch.micro_lessons.length})
          </div>
          <div class="progress-bar-wrap" style="height:6px;margin-top:8px;">
            <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
          </div>
          <div class="stepper-list">
            ${ch.micro_lessons.map((m, idx) => {
              const done = Boolean(p.completed[m.id]);
              const c = p.confidence[m.id];
              const icon = done ? "✓" : (c === "hard" ? "!" : idx + 1);
              return `
                <button class="step-item ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                  <span class="step-status">${icon}</span>
                  <span class="step-title">${escapeHtml(m.title)}</span>
                </button>
              `;
            }).join("")}
          </div>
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
                ${isDone ? `<span>•</span><span style="color:var(--emerald);font-weight:700;">✅ Completed</span>` : ""}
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
                ${state.showFullMicro ? "📑 بازگشت به حالت صفحه‌به‌صفحه" : "📄 نمایش یکجا"}
              </button>
            </div>

            <div class="dblclick-tip">
              <span>💡 روی هر تکه جمله یا نکته مهم **Double-click (دابل‌کلیک)** کنی، کل اون تیکه اطلاعات با اسم فصل و سرفصلش ذخیره می‌شه!</span>
              <span id="readerSavedCountBadge" style="color:var(--amber);font-weight:700;">📌 ${Object.keys(p.savedChunks || {}).length} نکته ذخیره شده</span>
            </div>

            <div class="book-body" id="lessonBody">
              ${renderMarkdown(contentToRender, chunkPrefix, true)}
            </div>

            <!-- Paged / Next Navigation -->
            <div class="paged-nav-row">
              <button class="btn" id="btnSlidePrev" ${(!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0 ? "" : "disabled"}>
                → ${!state.showFullMicro && sIdx > 0 ? "صفحه قبل" : "ایستگاه قبلی"}
              </button>

              ${!state.showFullMicro && !isLastSlide ? `
                <button class="btn btn-primary" id="btnSlideNext">
                  Next · صفحه بعد (${sIdx + 2}/${slides.length}) ←
                </button>
              ` : `
                <button class="btn ${isDone ? "btn-success" : "btn-primary"}" id="btnCompleteMicro">
                  ${isDone ? "✅ ایستگاه تکمیل شده (ایستگاه بعدی ←)" : `✅ تکمیل ایستگاه و دریافت +${XP_PER_MICRO} XP`}
                </button>
              `}
            </div>

            <div class="lesson-actions">
              <div class="action-row">
                <div class="conf-group">
                  <button class="conf-btn ${conf === "mastered" ? "active-mastered" : ""}" data-conf="mastered">🟢 مسلط</button>
                  <button class="conf-btn ${conf === "review" ? "active-review" : ""}" data-conf="review">🟡 مرور لازم</button>
                  <button class="conf-btn ${conf === "hard" ? "active-hard" : ""}" data-conf="hard">🔴 سخت</button>
                  <button class="conf-btn" id="btnBookmarkMicro" style="${isBm ? "border-color:var(--amber);color:var(--amber);" : ""}">
                    ${isBm ? "⭐ نشان‌دار شد" : "☆ نشان‌دار"}
                  </button>
                </div>
                <button class="btn btn-ghost" id="btnSkipNextMicro" ${state.activeMicroIndex >= ch.micro_lessons.length - 1 ? "disabled" : ""}>
                  پرش به ایستگاه بعدی ⏭️
                </button>
              </div>

              <div>
                <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:4px;">📝 یادداشت شخصی روی این ایستگاه:</div>
                <textarea class="note-box" id="noteInput" placeholder="نکته یا جمع‌بندی خودت رو اینجا بنویس...">${escapeHtml(noteVal)}</textarea>
              </div>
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

    // Group strictly by Part -> Chapter -> MicroLesson Heading
    const tree = new Map();
    for (const item of filtered) {
      const pKey = item.partId || "part_00";
      if (!tree.has(pKey)) {
        tree.set(pKey, { partTitle: item.partTitle || "Book Part", chapters: new Map() });
      }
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
      if (!cNode.micros.has(mKey)) {
        cNode.micros.set(mKey, { microTitle: item.microTitle || "Section", items: [] });
      }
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
          <small>وقتی داخل درسنامه‌ها هستی، روی هر تیکه جمله مهم **Double-click** کن تا با نام فصل و سرفصلش اینجا ذخیره شود.</small>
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

  /* ---------------- 6. Review Queue & Analytics ---------------- */
  function renderReviewQueue() {
    const items = Object.entries(state.profile.confidence)
      .filter(([, v]) => v === "review" || v === "hard")
      .map(([mid, v]) => ({ mid, status: v, meta: state.microLookup.get(mid) }))
      .filter((x) => x.meta);

    return `
      <div class="subpage-bar">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">🔁 دستیار مرور هوشمند (${items.length})</h2>
        </div>
      </div>

      ${!items.length ? `
        <div class="card empty-state">صف مرور فعلاً خالی است! هنگام مطالعه ایستگاه‌ها می‌توانی دکمه «🟡 مرور لازم» یا «🔴 سخت» را بزنی تا اینجا لیست شوند.</div>
      ` : `
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px;">
          ${items.map((it) => `
            <div class="ch-node" data-open-mid="${it.mid}">
              <div class="ch-node-badge">${it.status === "hard" ? "🔴" : "🟡"}</div>
              <div class="ch-node-body">
                <div class="ch-node-title">${escapeHtml(it.meta.microTitle)}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
                  Ch.${it.meta.chNum} · ${escapeHtml(it.meta.chTitle)}
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      `}
    `;
  }

  function renderAnalytics() {
    const p = state.profile;
    const days = [];
    for (let d = 6; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400000);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const info = p.daily[key] || { microCount: 0, minutes: 0, xp: 0 };
      days.push({ label: `${dt.getMonth() + 1}/${dt.getDate()}`, xp: info.xp, count: info.microCount });
    }
    const maxXp = Math.max(20, ...days.map((x) => x.xp));

    return `
      <div class="subpage-bar">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="btn" id="btnGoHub">→ داشبورد اصلی</button>
          <h2 style="margin:0;font-size:18px;color:var(--text-bright);">🏆 گزارش عملکرد و دستاوردها</h2>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3 style="margin:0 0 8px;font-size:15px;">📊 روند کسب امتیاز (XP) در ۷ روز اخیر</h3>
        <div class="bar-chart">
          ${days.map((d) => {
            const h = Math.max(6, Math.round((d.xp / maxXp) * 86));
            return `
              <div class="bar-col" title="${d.xp} XP · ${d.count} ایستگاه">
                <span style="font-size:10.5px;color:var(--text-muted);">${d.xp}</span>
                <div class="bar-fill" style="height:${h}px;"></div>
                <span class="bar-lbl">${d.label}</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <h3 style="margin:0 0 12px;font-size:15.5px;">نشان‌ها و دستاوردها</h3>
      <div class="badges-grid">
        ${BADGES.map((b) => {
          const unlocked = Boolean(p.unlockedBadges[b.id]);
          return `
            <div class="badge-card ${unlocked ? "unlocked" : ""}">
              <div class="badge-icon">${b.icon}</div>
              <div>
                <div style="font-weight:800;font-size:14px;color:var(--text-bright);">${b.name}</div>
                <div style="font-size:12px;color:var(--text-muted);">${b.desc}</div>
                <div style="font-size:11px;margin-top:4px;color:${unlocked ? "var(--emerald)" : "var(--text-muted)"};font-weight:700;">
                  ${unlocked ? "✅ دریافت شده" : "🔒 قفل"}
                </div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  /* ---------------- Event Binders ---------------- */
  function bindLoginEvents() {
    const codeInput = document.getElementById("loginCodeInput");
    const nameInput = document.getElementById("loginNameInput");

    const doLogin = async (code, name = "") => {
      const cleanCode = code.trim();
      if (!cleanCode) {
        showToast("لطفاً یک کد کاربری وارد کن");
        return;
      }
      state.userCode = cleanCode;
      state.isAuthenticated = true;
      localStorage.setItem("mcgee_logged_in_code", cleanCode);
      localStorage.setItem("mcgee_last_code", cleanCode);
      state.profile = await loadProfile(cleanCode, name.trim());
      await saveProfile(state.profile);
      await fetchIndex();
      state.view = "hub";
      render();
    };

    document.getElementById("btnLoginSubmit").onclick = () => doLogin(codeInput.value, nameInput.value);
    codeInput.onkeydown = (e) => { if (e.key === "Enter") doLogin(codeInput.value, nameInput.value); };

    document.getElementById("btnGenCode").onclick = () => {
      const rand = Math.floor(1000 + Math.random() * 9000);
      codeInput.value = `SH-${rand}`;
    };

    document.querySelectorAll("[data-quick-code]").forEach((btn) => {
      btn.onclick = () => doLogin(btn.dataset.quickCode, btn.dataset.quickName);
    });
  }

  function bindHubEvents() {
    const btnRes = document.getElementById("btnHubResume");
    if (btnRes) {
      btnRes.onclick = () => openMicroById(btnRes.dataset.mid, Number(btnRes.dataset.sidx || 0));
    }
    document.querySelectorAll("[data-go]").forEach((card) => {
      card.onclick = () => {
        state.view = card.dataset.go;
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });
  }

  function bindRoadmapEvents() {
    document.getElementById("btnGoHub").onclick = () => {
      state.view = "hub";
      render();
    };
    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = () => {
        state.searchQuery = search.value;
        const pos = search.selectionStart;
        render();
        const fresh = document.getElementById("searchInput");
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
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

    document.querySelectorAll("[data-step-idx]").forEach((btn) => {
      btn.onclick = async () => {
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

    // Lightbox for images
    document.querySelectorAll("#lessonBody img[data-zoom]").forEach((img) => {
      img.onclick = () => {
        document.getElementById("imgModalTarget").src = img.dataset.zoom;
        document.getElementById("imgModal").classList.add("open");
      };
    });

    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];

    // Smart Double-Click Chunk Saver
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
          addXp(XP_HIGHLIGHT_BONUS, "ذخیره نکته مهم");
        }
        await saveProfile(state.profile);
        const badge = document.getElementById("readerSavedCountBadge");
        if (badge) badge.textContent = `📌 ${Object.keys(state.profile.savedChunks || {}).length} نکته ذخیره شده`;
        updateHud();
      };
    }

    // Paged Slide Prev / Next / Complete
    document.getElementById("btnSlidePrev").onclick = async () => {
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

    const btnSlideNext = document.getElementById("btnSlideNext");
    if (btnSlideNext) {
      btnSlideNext.onclick = async () => {
        if (state.activeSlideIndex < state.activeSlides.length - 1) {
          state.activeSlideIndex++;
          state.profile.lastPosition = { chapterId: ch.id, microId: micro.id, slideIdx: state.activeSlideIndex };
          await saveProfile(state.profile);
          render();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      };
    }

    const btnComplete = document.getElementById("btnCompleteMicro");
    if (btnComplete) {
      btnComplete.onclick = async () => {
        if (!state.profile.completed[micro.id]) {
          state.profile.completed[micro.id] = Date.now();
          addXp(XP_PER_MICRO, "تکمیل میکرودرسنامه", 1, 0);
          const allDone = ch.micro_lessons.every((m) => state.profile.completed[m.id]);
          if (allDone && !state.profile.chapterBonuses[ch.id]) {
            state.profile.chapterBonuses[ch.id] = true;
            addXp(XP_CHAPTER_BONUS, `اتمام کامل فصل ${ch.number}!`);
            spawnConfetti();
          }
          await saveProfile(state.profile);
        }
        if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
          setActiveMicro(state.activeMicroIndex + 1, 0);
          await saveProfile(state.profile);
          render();
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          render();
        }
      };
    }

    document.getElementById("btnSkipNextMicro").onclick = async () => {
      if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
        setActiveMicro(state.activeMicroIndex + 1, 0);
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    document.querySelectorAll("[data-conf]").forEach((btn) => {
      btn.onclick = async () => {
        const val = btn.dataset.conf;
        state.profile.confidence[micro.id] = state.profile.confidence[micro.id] === val ? "" : val;
        await saveProfile(state.profile);
        render();
      };
    });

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
        const hadNote = Boolean((state.profile.notes[micro.id] || "").trim());
        const nowText = noteInput.value;
        state.profile.notes[micro.id] = nowText;
        if (!hadNote && nowText.trim().length >= 5) {
          addXp(XP_NOTE_BONUS, "ثبت یادداشت بالینی");
        }
        await saveProfile(state.profile);
        const badge = document.getElementById("readerSavedCountBadge");
        if (badge) badge.textContent = `📌 ${Object.keys(state.profile.savedChunks || {}).length} نکته ذخیره شده`;
        updateHud();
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

  function bindReviewEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
    document.querySelectorAll("[data-open-mid]").forEach((el) => {
      el.onclick = () => openMicroById(el.dataset.openMid, 0);
    });
  }

  function bindAnalyticsEvents() {
    document.getElementById("btnGoHub").onclick = () => { state.view = "hub"; render(); };
  }

  /* ---------------- Global Init & Modals ---------------- */
  async function init() {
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
      if (state.isAuthenticated) {
        state.view = "hub";
        render();
      }
    };

    document.getElementById("btnTimer").onclick = toggleTimer;

    const userModal = document.getElementById("userModal");
    document.getElementById("btnUserCode").onclick = () => {
      document.getElementById("inputUserCode").value = state.userCode;
      document.getElementById("modalActiveCode").textContent = state.profile.code;
      document.getElementById("modalDisplayName").textContent = state.profile.displayName || state.profile.code;
      document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed).length;
      document.getElementById("modalSavedChunks").textContent = Object.keys(state.profile.savedChunks || {}).length;
      document.getElementById("modalMinutes").textContent = state.profile.totalMinutes || 0;
      userModal.classList.add("open");
    };
    document.getElementById("btnCloseUserModal").onclick = () => userModal.classList.remove("open");
    userModal.onclick = (e) => { if (e.target === userModal) userModal.classList.remove("open"); };

    document.getElementById("btnSwitchCode").onclick = async () => {
      const code = document.getElementById("inputUserCode").value.trim();
      if (!code) return;
      state.userCode = code;
      localStorage.setItem("mcgee_logged_in_code", code);
      localStorage.setItem("mcgee_last_code", code);
      state.profile = await loadProfile(code);
      await saveProfile(state.profile);
      userModal.classList.remove("open");
      showToast(`کد کاربری به ${code} تغییر کرد`);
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
        state.profile = { ...defaultProfile(targetCode), ...parsed };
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
    } else {
      state.view = "login";
    }
    render();
  }

  init().catch((err) => {
    document.getElementById("appRoot").innerHTML =
      `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}<br><small>لطفاً از طریق لینک آنلاین یا وب‌سرور اجرا کنید.</small></div>`;
  });
})();
