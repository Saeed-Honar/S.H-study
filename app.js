/* McGee Ph/D Gamified Micro-Lesson Web App */
(() => {
  "use strict";

  const DAILY_GOAL_DEFAULT = 5;
  const XP_PER_MICRO = 15;
  const XP_CHAPTER_BONUS = 50;
  const XP_NOTE_BONUS = 10;
  const XP_MINUTE_BONUS = 2;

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

  function defaultProfile(code) {
    return {
      code,
      xp: 0,
      completed: {},
      confidence: {},
      bookmarks: {},
      notes: {},
      daily: {},
      totalMinutes: 0,
      lastPosition: null,
      streak: { count: 0, lastDate: null },
      chapterBonuses: {},
      unlockedBadges: {},
      updatedAt: new Date().toISOString()
    };
  }

  async function loadProfile(code) {
    const db = await openDB();
    if (db) {
      const fromDb = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(code);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (fromDb) return { ...defaultProfile(code), ...fromDb };
    }
    try {
      const raw = localStorage.getItem(`mcgee_profile_${code}`);
      if (raw) return { ...defaultProfile(code), ...JSON.parse(raw) };
    } catch (_) {}
    return defaultProfile(code);
  }

  async function saveProfile(profile) {
    profile.updatedAt = new Date().toISOString();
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

  /* ---------------- App State ---------------- */
  const state = {
    index: null,
    chapterCache: new Map(),
    microLookup: new Map(), // microId -> { chId, chTitle, microTitle, partId }
    userCode: localStorage.getItem("mcgee_active_code") || "DR-2026",
    profile: null,
    view: "home", // "home" | "reader"
    homeTab: "parts", // "parts" | "review" | "bookmarks" | "badges"
    searchQuery: "",
    openParts: new Set(["part_01", "part_03"]),
    activeChapter: null,
    activeMicroIndex: 0,
    keyPointsOpen: true,
    refsOpen: false,
    timerRunning: false,
    timerSeconds: 0,
    timerInterval: null
  };

  /* ---------------- Helpers ---------------- */
  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function yesterdayKey() {
    const d = new Date(Date.now() - 86400000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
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
    setTimeout(() => el.remove(), 3200);
  }

  function spawnConfetti() {
    const colors = ["#38bdf8", "#10b981", "#f59e0b", "#f43f5e", "#a855f7"];
    for (let i = 0; i < 26; i++) {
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
    if (amount > 0) {
      showToast(`+${amount} XP — ${reason}`);
    }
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

  /* ---------------- Safe Textbook Markdown Renderer ---------------- */
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(text) {
    // Allow safe inline textbook tags <sup>, <sub>, <u>, <mark>
    const tokens = [];
    const safe = text.replace(/<\/?(?:sup|sub|u|mark)\b[^>]*>/gi, (m) => {
      const idx = tokens.length;
      tokens.push(m.toLowerCase().replace(/\s+[^>]+/, ""));
      return `@@TAG${idx}@@`;
    });

    let out = escapeHtml(safe);
    // Images: ![alt](url)
    out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
      const cleanUrl = url.replace(/"/g, "%22");
      return `<img src="${cleanUrl}" alt="${alt}" loading="lazy" data-zoom="${cleanUrl}" />`;
    });
    // Links: [text](url)
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    // Inline code
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Italic (_text_ or *text*)
    out = out.replace(/(^|[\s(])_([^_]+)_([\s.,;:)!?]|$)/g, "$1<em>$2</em>$3");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");

    out = out.replace(/@@TAG(\d+)@@/g, (_, idx) => tokens[Number(idx)] || "");
    return out;
  }

  function renderMarkdown(md) {
    if (!md) return "";
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = Math.min(4, Math.max(2, hMatch[1].length));
        html.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // Markdown table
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

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        html.push("<ul>");
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          html.push(`<li>${formatInline(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
          i++;
        }
        html.push("</ul>");
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        html.push("<ol>");
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          html.push(`<li>${formatInline(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i++;
        }
        html.push("</ol>");
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const bq = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bq.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        html.push(`<blockquote>${formatInline(bq.join(" "))}</blockquote>`);
        continue;
      }

      // Standalone image line
      if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
        html.push(`<div>${formatInline(trimmed)}</div>`);
        i++;
        continue;
      }

      // Paragraph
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
        html.push(`<p>${formatInline(pLines.join(" "))}</p>`);
      }
    }

    return html.join("\n");
  }

  /* ---------------- Data Loading ---------------- */
  async function fetchIndex() {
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

  async function openChapter(chId, microIndex = 0) {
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
    state.activeMicroIndex = Math.max(0, Math.min(microIndex, ch.micro_lessons.length - 1));
    state.view = "reader";
    state.refsOpen = false;
    const activeM = ch.micro_lessons[state.activeMicroIndex];
    state.profile.lastPosition = { chapterId: chId, microId: activeM.id };
    await saveProfile(state.profile);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function openMicroById(microId) {
    const meta = state.microLookup.get(microId);
    if (!meta) return;
    await openChapter(meta.chId, 0);
    const idx = state.activeChapter.micro_lessons.findIndex((m) => m.id === microId);
    if (idx >= 0) {
      state.activeMicroIndex = idx;
      state.profile.lastPosition = { chapterId: meta.chId, microId };
      await saveProfile(state.profile);
      render();
    }
  }

  /* ---------------- HUD & Modals ---------------- */
  function updateHud() {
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
      if (state.timerSeconds % 60 === 0) {
        state.profile.totalMinutes = (state.profile.totalMinutes || 0) + 1;
        addXp(XP_MINUTE_BONUS, "۱ دقیقه مطالعه متمرکز", 0, 1);
        await saveProfile(state.profile);
        if (state.view === "home") render();
      }
      updateHud();
    }, 1000);
    updateHud();
  }

  /* ---------------- Rendering Views ---------------- */
  function render() {
    updateHud();
    const root = document.getElementById("appRoot");
    if (!state.index) return;

    if (state.view === "reader" && state.activeChapter) {
      root.innerHTML = renderReader();
      bindReaderEvents();
    } else {
      root.innerHTML = renderHome();
      bindHomeEvents();
    }
  }

  function getContinueTarget() {
    const lp = state.profile.lastPosition;
    if (lp && state.microLookup.has(lp.microId)) {
      return state.microLookup.get(lp.microId);
    }
    // First unread micro-lesson
    for (const part of state.index.parts) {
      for (const ch of part.chapters) {
        for (const m of ch.micro_titles) {
          if (!state.profile.completed[m.id]) {
            return { ...state.microLookup.get(m.id), microId: m.id };
          }
        }
      }
    }
    const firstCh = state.index.parts[0].chapters[0];
    return { ...state.microLookup.get(firstCh.micro_titles[0].id), microId: firstCh.micro_titles[0].id };
  }

  function renderHome() {
    const p = state.profile;
    const idx = state.index;
    const doneTotal = Object.keys(p.completed).length;
    const overallPct = Math.round((doneTotal / idx.total_micro_lessons) * 100);
    const today = p.daily[todayKey()] || { microCount: 0, minutes: 0, xp: 0 };
    const dailyPct = Math.min(100, Math.round((today.microCount / DAILY_GOAL_DEFAULT) * 100));
    const lvl = getLevelInfo(p.xp);
    const cont = getContinueTarget();
    const reviewCount = Object.values(p.confidence).filter((c) => c === "review" || c === "hard").length;
    const bmCount = Object.keys(p.bookmarks).length;
    const badgeCount = Object.keys(p.unlockedBadges).length;

    const dashOffset = 176 - (176 * dailyPct) / 100;

    return `
      <section class="hero-grid">
        <div class="card hero-card">
          <div>
            <span class="hero-badge">📖 ادامه مطالعه کتاب McGee</span>
            <h1 class="hero-title" style="margin-top:10px;">
              ${escapeHtml(cont.chTitle)}
            </h1>
            <div class="hero-meta">
              ایستگاه پیشنهادی: <strong style="color:var(--text-bright);direction:ltr;display:inline-block;">${escapeHtml(cont.microTitle)}</strong>
            </div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;">
              <span>پیشرفت کل کتاب (${doneTotal} از ${idx.total_micro_lessons} میکرودرسنامه)</span>
              <strong>${overallPct}%</strong>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar-fill" style="width:${overallPct}%"></div>
            </div>
            <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-primary" id="btnContinueStudy" data-mid="${state.profile.lastPosition?.microId || cont.microId || ""}" data-chid="${cont.chId}">
                ▶ ادامه از همین‌جا
              </button>
              <button class="btn" id="btnRandomMicro">🎲 یک ایستگاه تصادفی</button>
            </div>
          </div>
        </div>

        <div class="card quest-card">
          <div class="quest-row">
            <div>
              <div style="font-size:12px;color:var(--text-muted);font-weight:700;">🎯 مأموریت امروز</div>
              <div style="font-size:18px;font-weight:800;color:var(--text-bright);margin-top:2px;">
                ${today.microCount} از ${DAILY_GOAL_DEFAULT} میکرودرسنامه
              </div>
              <div style="font-size:12.5px;color:var(--text-muted);">
                امروز: ${today.xp} XP · ${today.minutes} دقیقه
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
          <div class="level-box">
            <div class="level-top">
              <span>سطح ${lvl.curr.level}: ${lvl.curr.title}</span>
              <span style="color:var(--amber);">${lvl.next ? `${p.xp} / ${lvl.next.minXp} XP` : "MAX"}</span>
            </div>
            <div class="progress-bar-wrap" style="height:7px;">
              <div class="progress-bar-fill" style="width:${lvl.pct}%;background:linear-gradient(90deg,var(--amber),#f97316);"></div>
            </div>
          </div>
        </div>
      </section>

      <div class="toolbar">
        <div class="tabs">
          <button class="tab-btn ${state.homeTab === "parts" ? "active" : ""}" data-tab="parts">📚 فصول کتاب (${idx.total_chapters})</button>
          <button class="tab-btn ${state.homeTab === "review" ? "active" : ""}" data-tab="review">🔁 صف مرور (${reviewCount})</button>
          <button class="tab-btn ${state.homeTab === "bookmarks" ? "active" : ""}" data-tab="bookmarks">⭐ نشان‌دار و یادداشت (${bmCount})</button>
          <button class="tab-btn ${state.homeTab === "badges" ? "active" : ""}" data-tab="badges">🏆 دستاوردها (${badgeCount}/${BADGES.length})</button>
        </div>
        <div class="search-box">
          <input class="search-input" id="searchInput" placeholder="🔍 جستجوی فصل یا مبحث (مثلاً Jaundice, Murmur...)" value="${escapeHtml(state.searchQuery)}" />
        </div>
      </div>

      ${renderHomeTabContent()}
    `;
  }

  function renderHomeTabContent() {
    if (state.homeTab === "badges") {
      return `
        <div class="badges-grid">
          ${BADGES.map((b) => {
            const unlocked = Boolean(state.profile.unlockedBadges[b.id]);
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

    if (state.homeTab === "review") {
      const items = Object.entries(state.profile.confidence)
        .filter(([, v]) => v === "review" || v === "hard")
        .map(([mid, v]) => ({ mid, status: v, meta: state.microLookup.get(mid) }))
        .filter((x) => x.meta);
      if (!items.length) {
        return `<div class="card empty-state">فعلاً هیچ میکرودرسنامه‌ای در صف مرور نیست. هنگام مطالعه دکمه «🟡 نیاز به مرور» یا «🔴 سخت» را بزنید تا اینجا جمع شوند.</div>`;
      }
      return `
        <div class="chapters-grid" style="padding:0;">
          ${items.map((it) => `
            <div class="chapter-tile" data-open-mid="${it.mid}">
              <div class="chapter-title-en">${escapeHtml(it.meta.microTitle)}</div>
              <div class="chapter-foot">
                <span>Ch.${it.meta.chNum} · ${escapeHtml(it.meta.chTitle)}</span>
                <span class="pill-sm">${it.status === "hard" ? "🔴 سخت" : "🟡 مرور لازم"}</span>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    }

    if (state.homeTab === "bookmarks") {
      const ids = new Set([
        ...Object.keys(state.profile.bookmarks),
        ...Object.entries(state.profile.notes).filter(([, v]) => v && v.trim()).map(([k]) => k)
      ]);
      const items = [...ids].map((mid) => ({ mid, meta: state.microLookup.get(mid) })).filter((x) => x.meta);
      if (!items.length) {
        return `<div class="card empty-state">هنوز میکرودرسنامه‌ای نشان‌دار نشده یا یادداشتی ثبت نکرده‌اید.</div>`;
      }
      return `
        <div class="chapters-grid" style="padding:0;">
          ${items.map((it) => {
            const note = state.profile.notes[it.mid] || "";
            return `
              <div class="chapter-tile" data-open-mid="${it.mid}">
                <div class="chapter-title-en">${escapeHtml(it.meta.microTitle)}</div>
                ${note ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(note.slice(0, 90))}${note.length > 90 ? "..." : ""}</div>` : ""}
                <div class="chapter-foot">
                  <span>Ch.${it.meta.chNum} · ${escapeHtml(it.meta.chTitle)}</span>
                  <span class="pill-sm">${state.profile.bookmarks[it.mid] ? "⭐ نشان‌دار" : "📝 یادداشت"}</span>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    // Parts & Chapters view (with optional search filter)
    const q = state.searchQuery.trim().toLowerCase();
    const partsHtml = state.index.parts.map((part) => {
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
      const isOpen = q.length > 0 || state.openParts.has(part.id);

      return `
        <div class="part-card">
          <button class="part-header" data-toggle-part="${part.id}">
            <div class="part-left">
              <div class="part-num">${part.index}</div>
              <div>
                <div class="part-title-en">${escapeHtml(part.title)}</div>
                <div style="font-size:12px;color:var(--text-muted);text-align:right;">
                  ${part.chapters.length} فصل · ${partDoneMicro}/${partTotalMicro} ایستگاه تکمیل‌شده
                </div>
              </div>
            </div>
            <div class="part-meta">
              <span class="pill-sm ${partDoneMicro === partTotalMicro && partTotalMicro > 0 ? "done" : ""}">
                ${partTotalMicro ? Math.round((partDoneMicro / partTotalMicro) * 100) : 0}%
              </span>
              <span>${isOpen ? "▲" : "▼"}</span>
            </div>
          </button>
          ${isOpen ? `
            <div class="chapters-grid">
              ${matchedChapters.map((ch) => {
                const chDone = ch.micro_titles.filter((m) => state.profile.completed[m.id]).length;
                const fullDone = chDone === ch.micro_count;
                return `
                  <div class="chapter-tile ${fullDone ? "completed" : ""}" data-open-ch="${ch.id}">
                    <div class="chapter-title-en">${ch.number}. ${escapeHtml(ch.title)}</div>
                    <div class="chapter-foot">
                      <span>${ch.micro_count} میکرودرسنامه · ~${ch.read_minutes} دقیقه</span>
                      <span class="pill-sm ${fullDone ? "done" : ""}">${chDone}/${ch.micro_count}</span>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          ` : ""}
        </div>
      `;
    }).join("");

    return `<div class="parts-list">${partsHtml || `<div class="card empty-state">موردی با این عبارت پیدا نشد.</div>`}</div>`;
  }

  function renderReader() {
    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];
    const p = state.profile;
    const chDone = ch.micro_lessons.filter((m) => p.completed[m.id]).length;
    const isDone = Boolean(p.completed[micro.id]);
    const conf = p.confidence[micro.id] || "";
    const isBm = Boolean(p.bookmarks[micro.id]);
    const noteVal = p.notes[micro.id] || "";

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <button class="btn" id="btnBackHome">→ بازگشت به فصول</button>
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
                <span>⏱️ ~${micro.read_minutes} min read</span>
                <span>•</span>
                <span>${micro.word_count} words</span>
                ${isDone ? `<span>•</span><span style="color:var(--emerald);font-weight:700;">✅ Completed</span>` : ""}
              </div>
            </div>

            <div class="book-body" id="lessonBody">
              ${renderMarkdown(micro.markdown)}
            </div>

            <div class="lesson-actions">
              <div class="action-row">
                <button class="btn ${isDone ? "btn-success" : "btn-primary"}" id="btnCompleteMicro">
                  ${isDone ? "✅ مطالعه شده (رفتن به ایستگاه بعدی ←)" : `✅ خواندم و دریافت +${XP_PER_MICRO} XP`}
                </button>
                <div class="conf-group">
                  <button class="conf-btn ${conf === "mastered" ? "active-mastered" : ""}" data-conf="mastered">🟢 مسلط</button>
                  <button class="conf-btn ${conf === "review" ? "active-review" : ""}" data-conf="review">🟡 مرور لازم</button>
                  <button class="conf-btn ${conf === "hard" ? "active-hard" : ""}" data-conf="hard">🔴 سخت</button>
                  <button class="conf-btn" id="btnBookmarkMicro" style="${isBm ? "border-color:var(--amber);color:var(--amber);" : ""}">
                    ${isBm ? "⭐ نشان‌دار شد" : "☆ نشان‌دار"}
                  </button>
                </div>
              </div>

              <div>
                <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:4px;">📝 یادداشت شخصی روی این ایستگاه (ذخیره خودکار):</div>
                <textarea class="note-box" id="noteInput" placeholder="نکته یا جمع‌بندی خودت رو اینجا بنویس...">${escapeHtml(noteVal)}</textarea>
              </div>

              <div class="action-row">
                <button class="btn" id="btnPrevMicro" ${state.activeMicroIndex === 0 ? "disabled" : ""}>→ ایستگاه قبلی</button>
                <button class="btn" id="btnNextMicro" ${state.activeMicroIndex === ch.micro_lessons.length - 1 ? "disabled" : ""}>ایستگاه بعدی ←</button>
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

  /* ---------------- Event Binding ---------------- */
  function bindHomeEvents() {
    const btnCont = document.getElementById("btnContinueStudy");
    if (btnCont) {
      btnCont.onclick = () => {
        const mid = btnCont.dataset.mid;
        if (mid) openMicroById(mid);
        else openChapter(btnCont.dataset.chid, 0);
      };
    }

    const btnRand = document.getElementById("btnRandomMicro");
    if (btnRand) {
      btnRand.onclick = () => {
        const keys = [...state.microLookup.keys()];
        const pick = keys[Math.floor(Math.random() * keys.length)];
        openMicroById(pick);
      };
    }

    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.homeTab = btn.dataset.tab;
        render();
      };
    });

    const search = document.getElementById("searchInput");
    if (search) {
      search.oninput = (e) => {
        state.searchQuery = e.target.value;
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
      el.onclick = () => openChapter(el.dataset.openCh, 0);
    });

    document.querySelectorAll("[data-open-mid]").forEach((el) => {
      el.onclick = () => openMicroById(el.dataset.openMid);
    });
  }

  function bindReaderEvents() {
    document.getElementById("btnBackHome").onclick = () => {
      state.view = "home";
      render();
    };

    document.querySelectorAll("[data-step-idx]").forEach((btn) => {
      btn.onclick = async () => {
        state.activeMicroIndex = Number(btn.dataset.stepIdx);
        const m = state.activeChapter.micro_lessons[state.activeMicroIndex];
        state.profile.lastPosition = { chapterId: state.activeChapter.id, microId: m.id };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    });

    const kpBtn = document.getElementById("btnToggleKeyPoints");
    if (kpBtn) {
      kpBtn.onclick = () => {
        state.keyPointsOpen = !state.keyPointsOpen;
        render();
      };
    }

    const refBtn = document.getElementById("btnToggleRefs");
    if (refBtn) {
      refBtn.onclick = () => {
        state.refsOpen = !state.refsOpen;
        render();
      };
    }

    // Lightbox for images
    document.querySelectorAll("#lessonBody img[data-zoom]").forEach((img) => {
      img.onclick = () => {
        document.getElementById("imgModalTarget").src = img.dataset.zoom;
        document.getElementById("imgModal").classList.add("open");
      };
    });

    const ch = state.activeChapter;
    const micro = ch.micro_lessons[state.activeMicroIndex];

    document.getElementById("btnCompleteMicro").onclick = async () => {
      const firstTime = !state.profile.completed[micro.id];
      if (firstTime) {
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
        state.activeMicroIndex++;
        const nextM = ch.micro_lessons[state.activeMicroIndex];
        state.profile.lastPosition = { chapterId: ch.id, microId: nextM.id };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        render();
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
        updateHud();
      }, 450);
    };

    document.getElementById("btnPrevMicro").onclick = async () => {
      if (state.activeMicroIndex > 0) {
        state.activeMicroIndex--;
        state.profile.lastPosition = { chapterId: ch.id, microId: ch.micro_lessons[state.activeMicroIndex].id };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    document.getElementById("btnNextMicro").onclick = async () => {
      if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
        state.activeMicroIndex++;
        state.profile.lastPosition = { chapterId: ch.id, microId: ch.micro_lessons[state.activeMicroIndex].id };
        await saveProfile(state.profile);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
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
      state.view = "home";
      render();
    };

    document.getElementById("btnTimer").onclick = toggleTimer;

    // User Modal
    const userModal = document.getElementById("userModal");
    document.getElementById("btnUserCode").onclick = () => {
      document.getElementById("inputUserCode").value = state.userCode;
      document.getElementById("modalActiveCode").textContent = state.profile.code;
      document.getElementById("modalDoneCount").textContent = Object.keys(state.profile.completed).length;
      document.getElementById("modalMinutes").textContent = state.profile.totalMinutes || 0;
      userModal.classList.add("open");
    };
    document.getElementById("btnCloseUserModal").onclick = () => userModal.classList.remove("open");
    userModal.onclick = (e) => { if (e.target === userModal) userModal.classList.remove("open"); };

    document.getElementById("btnSwitchCode").onclick = async () => {
      const code = document.getElementById("inputUserCode").value.trim();
      if (!code) return;
      state.userCode = code;
      localStorage.setItem("mcgee_active_code", code);
      state.profile = await loadProfile(code);
      userModal.classList.remove("open");
      showToast(`کد کاربری به ${code} تغییر کرد`);
      render();
    };

    document.getElementById("btnExportBackup").onclick = () => {
      const blob = new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mcgee_backup_${state.profile.code}_${todayKey()}.json`;
      a.click();
    };

    document.getElementById("inputImportBackup").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const targetCode = parsed.code || state.userCode;
        state.userCode = targetCode;
        localStorage.setItem("mcgee_active_code", targetCode);
        state.profile = { ...defaultProfile(targetCode), ...parsed };
        await saveProfile(state.profile);
        userModal.classList.remove("open");
        showToast("بکاپ با موفقیت بازیابی شد ✅");
        render();
      } catch (_) {
        showToast("فایل بکاپ نامعتبر است");
      }
    };

    // Image lightbox close
    const imgModal = document.getElementById("imgModal");
    imgModal.onclick = () => imgModal.classList.remove("open");

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    state.profile = await loadProfile(state.userCode);
    await fetchIndex();
    render();
  }

  init().catch((err) => {
    document.getElementById("appRoot").innerHTML =
      `<div class="card empty-state">خطا در اجرا: ${escapeHtml(String(err))}<br><small>لطفاً اپ را از طریق Start_App.bat یا وب‌سرور اجرا کنید.</small></div>`;
  });
})();
