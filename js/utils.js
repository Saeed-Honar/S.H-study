/* Utilities: icons, Persian/title formatting, dates, streak, toast, confetti, escape */
import { state } from "./state.js";

export const Ico = (name) => (window.SH_ICONS ? window.SH_ICONS.get(name) : "");

export function hasPersian(str) {
  return /[\u0600-\u06FF]/.test(String(str || ""));
}

export function cleanTitle(str) {
  return String(str || "")
    .replace(/`/g, "")
    .replace(/أمیکس/g, "اومیکس")
    .replace(/ك/g, "ک")
    .replace(/ي/g, "ی")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function getActiveLogoSrc() {
  return "icons/logo-96.png?v=35";
}

export function estimateMinutes(wordCount) {
  return Math.max(1, Math.round((Number(wordCount) || 0) / 170));
}

export function triggerIconSwap(el, newSvg) {
  if (!el) return;
  el.classList.add("swapping");
  setTimeout(() => {
    el.innerHTML = newSvg;
    el.classList.remove("swapping");
  }, 90);
}

export function hydrateStaticIcons() {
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



/* Helpers */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function todayKey() {
  return dateKey(new Date());
}
export function dateKeyFromOffset(daysAgo = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return dateKey(d);
}
export function parseDateKey(key) {
  const [y, m, d] = String(key || "").split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}
function yesterdayKey() {
  return dateKeyFromOffset(1);
}

const FA_PERSIAN_MONTHS = [
  "", "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"
];
const FA_WEEKDAYS_SHORT = ["یک", "دو", "سه", "چهار", "پنج", "جمعه", "شنبه"];
const FA_WEEKDAYS_FULL = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه", "شنبه"];

function faDigitsToEn(str) {
  return String(str || "")
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function toJalaliParts(dateInput = new Date()) {
  const d = typeof dateInput === "string" ? parseDateKey(dateInput) : dateInput;
  const weekdayIdx = d.getDay();
  let jy = 1400;
  let jm = 1;
  let jd = 1;
  try {
    const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "numeric",
      day: "numeric"
    }).formatToParts(d);
    const get = (t) => Number(faDigitsToEn(parts.find((p) => p.type === t)?.value || "0"));
    jy = get("year");
    jm = get("month");
    jd = get("day");
  } catch (_) {}
  if (!jy || !jm || !jd) {
    // Pure arithmetic fallback (Gregorian -> Jalali, Kazimierz Borkowski algorithm)
    const gy = d.getFullYear();
    const gm = d.getMonth() + 1;
    const gd = d.getDate();
    const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    const gy2 = gm > 2 ? gy + 1 : gy;
    let days = 355666 + (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + g_d_m[gm - 1];
    jy = -1595 + (33 * Math.floor(days / 12053));
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    if (days < 186) { jm = 1 + Math.floor(days / 31); jd = 1 + (days % 31); }
    else { jm = 7 + Math.floor((days - 186) / 30); jd = 1 + ((days - 186) % 30); }
  }
  const monthName = FA_PERSIAN_MONTHS[jm] || "";
  const weekdayShort = FA_WEEKDAYS_SHORT[weekdayIdx] || "";
  const weekdayFull = FA_WEEKDAYS_FULL[weekdayIdx] || "";
  return {
    year: jy,
    month: jm,
    day: jd,
    monthName,
    weekdayShort,
    weekdayFull,
    shortLabel: `${jd} ${monthName}`,
    fullLabel: `${weekdayFull} ${jd} ${monthName} ${jy}`
  };
}

export function getDayLog(profile, key = todayKey()) {
  const entry = profile?.dailyLog?.[key];
  return {
    puzzles: Number(entry?.puzzles) || 0,
    minutes: Number(entry?.minutes) || 0,
    questions: Number(entry?.questions) || 0,
    lessons: Number(entry?.lessons) || 0
  };
}
export function getTodayScore(profile) {
  return getDayLog(profile, todayKey()).puzzles;
}
export function getTodayMinutes(profile) {
  return getDayLog(profile, todayKey()).minutes;
}
export function formatStudyDuration(totalMinutes) {
  const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
}
export function getDynamicChartMax(rawMax, isMinutes = false) {
  const v = Math.max(0, Number(rawMax) || 0);
  if (v <= 0) return 2;
  if (v <= 10) return Math.ceil(v / 2) * 2;
  if (v <= 60) return Math.ceil(v / 10) * 10;
  if (isMinutes) {
    if (v <= 360) return Math.ceil(v / 60) * 60;
    return Math.ceil(v / 120) * 120;
  }
  if (v <= 120) return Math.ceil(v / 20) * 20;
  if (v <= 300) return Math.ceil(v / 50) * 50;
  if (v <= 600) return Math.ceil(v / 100) * 100;
  if (v <= 1200) return Math.ceil(v / 200) * 200;
  return Math.ceil(v / 500) * 500;
}
export function normalizeForMatch(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[`\u200c\u200f\u200e\u064b-\u065f\u0670]/g, " ")
    .replace(/[#>*_~|[\]()]+/g, " ")
    .replace(/[يیى]/g, "ی")
    .replace(/[كک]/g, "ک")
    .replace(/[ةهۀ]/g, "ه")
    .replace(/[أإآا]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/\s+/g, " ")
    .trim();
}
const JUMP_STOP_WORDS = new Set([
  "در", "از", "به", "با", "که", "را", "این", "آن", "های", "ها", "است", "بود", "شود", "شده", "می", "برای", "تا", "بر", "یا", "هم", "اگر", "اما", "ولی", "پس", "چون", "چه", "کل", "یک", "دو", "سه", "چهار",
  "کدام", "گزینه", "مورد", "بیشتر", "کمتر", "احتمال", "محتمل", "ترین", "زیر", "بالا", "صحیح", "درست", "غلط", "نادرست", "نیست", "هست", "دارد", "دارند", "باشد", "باشند", "شود", "شوند", "استفاده", "باعث", "موجب",
  "بیمار", "ساله", "مرد", "زن", "آقا", "خانم", "کودک", "نوزاد", "دختر", "پسر", "مراجعه", "مراجعه‌کننده", "معاینه", "شرح", "حال", "درمان", "تشخیص", "علائم", "نشانه", "یافته", "سؤال", "سوال", "آزمون", "دستیاری", "پرانترنی", "پیش", "کارورزی", "بورد", "توضیح", "پاسخ",
  "تعریف", "ویژگی", "اصلی", "بهترین", "اولین", "اقدام", "بعدی", "گام", "علت", "شایع", "روش", "همه", "هیچ", "به‌طور", "معمول", "معمولاً", "مثال", "مثلا", "تفاوت", "مقایسه", "مشاهده", "دیده", "وجود", "عدم", "بدون", "هنگام", "سپس", "قبل", "بعد", "بین", "روی", "نسبت", "درباره", "راجع", "نوع", "حالت", "میزان", "سطح", "دوز",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "had", "not", "but", "can", "into", "more", "than", "when", "who", "which", "what", "most", "likely", "best", "next", "step", "management", "diagnosis", "treatment", "patient", "year", "old", "man", "woman", "child"
]);

function splitDistinctPhrases(rawText) {
  const s = String(rawText || "").replace(/`/g, "").trim();
  if (!s) return [];
  const out = [];
  const seen = new Set();
  const push = (val) => {
    const norm = normalizeForMatch(val);
    if (norm.length < 3 || JUMP_STOP_WORDS.has(norm) || seen.has(norm)) return;
    seen.add(norm);
    out.push(norm);
  };
  // Pull parenthetical English/medical terms separately (very high precision)
  const parens = s.match(/\(([^()]{2,80})\)/g) || [];
  for (const p of parens) {
    push(p.slice(1, -1));
  }
  const withoutParens = s.replace(/\([^()]*\)/g, " ").trim();
  push(withoutParens);
  return out;
}

function extractDistinctTokens(rawText, limit = 16) {
  const norm = normalizeForMatch(rawText);
  if (!norm) return [];
  const parts = norm.split(" ").filter(Boolean);
  const out = [];
  const seen = new Set();
  for (let i = 0; i < parts.length; i += 1) {
    const t = parts[i];
    if (t.length < 3 || /^\d+$/.test(t) || JUMP_STOP_WORDS.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildQuestionJumpHint(q) {
  if (!q) return null;
  const correctOpt = Array.isArray(q.options) && typeof q.correct_index === "number"
    ? String(q.options[q.correct_index] || "")
    : "";
  const optPhrases = splitDistinctPhrases(correctOpt);
  const tagPhrases = [];
  const seenTag = new Set();
  for (const rawTag of (Array.isArray(q.topic_tags) ? q.topic_tags : [])) {
    for (const p of splitDistinctPhrases(rawTag)) {
      if (!seenTag.has(p)) {
        seenTag.add(p);
        tagPhrases.push(p);
      }
    }
  }
  const primaryPhrases = [...optPhrases, ...tagPhrases].slice(0, 10);
  const stemTokens = extractDistinctTokens(`${correctOpt} ${(q.topic_tags || []).join(" ")} ${q.stem || ""}`, 18);
  const expTokens = extractDistinctTokens(q.explanation_fa || "", 14)
    .filter((t) => !stemTokens.includes(t));
  const fallbackQuery = optPhrases[0] || tagPhrases[0] || stemTokens.slice(0, 3).join(" ");
  if (!primaryPhrases.length && !stemTokens.length && !fallbackQuery) return null;
  return {
    mode: "quiz",
    query: fallbackQuery,
    optPhrases,
    tagPhrases,
    primaryPhrases,
    stemTokens,
    expTokens
  };
}

export function scoreTextMatch(rawText, jumpObj, opts = {}) {
  if (!rawText || !jumpObj) return 0;
  const tNorm = normalizeForMatch(rawText);
  if (!tNorm) return 0;
  const isHeading = Boolean(opts.isHeading);

  if (jumpObj.mode !== "quiz") {
    const qNorm = normalizeForMatch(jumpObj.query || "");
    if (!qNorm) return 0;
    const tokens = qNorm.split(" ").filter(Boolean);
    if (tNorm.includes(qNorm)) return 1000 + (isHeading ? 120 : 0);
    let matched = 0;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tNorm.includes(tokens[i])) matched += 1;
    }
    if (tokens.length > 0 && matched === tokens.length) return 500 + matched + (isHeading ? 60 : 0);
    return matched * 10;
  }

  let score = 0;
  const optPhrases = jumpObj.optPhrases || [];
  const tagPhrases = jumpObj.tagPhrases || [];
  const stemTokens = jumpObj.stemTokens || [];
  const expTokens = jumpObj.expTokens || [];

  let phraseHit = false;
  for (let i = 0; i < optPhrases.length; i += 1) {
    const p = optPhrases[i];
    if (p.length >= 3 && tNorm.includes(p)) {
      score += 180 + Math.min(p.length, 24) * 3;
      phraseHit = true;
    }
  }
  for (let i = 0; i < tagPhrases.length; i += 1) {
    const p = tagPhrases[i];
    if (p.length >= 3 && tNorm.includes(p)) {
      score += 140 + Math.min(p.length, 24) * 2;
      phraseHit = true;
    }
  }
  let stemHits = 0;
  for (let i = 0; i < stemTokens.length; i += 1) {
    if (tNorm.includes(stemTokens[i])) {
      stemHits += 1;
      score += stemTokens[i].length >= 5 ? 18 : 11;
    }
  }
  if (stemHits >= 3) score += 24;
  for (let i = 0; i < expTokens.length; i += 1) {
    if (tNorm.includes(expTokens[i])) {
      score += 5;
    }
  }
  if (isHeading && (phraseHit || stemHits >= 1)) {
    score += phraseHit ? 110 : 40;
  }
  return score;
}

export function findBestSlideIndexSmart(slides, jumpObj) {
  if (!Array.isArray(slides) || slides.length <= 1 || !jumpObj) return { index: 0, score: 0 };
  let bestIdx = 0;
  let bestScore = 0;
  for (let i = 0; i < slides.length; i += 1) {
    const s = slides[i] || "";
    const bodyScore = scoreTextMatch(s, jumpObj, { isHeading: false });
    const heads = (s.match(/^#{1,4}\s+.+$/gm) || []).join(" ");
    const headScore = heads ? scoreTextMatch(heads, jumpObj, { isHeading: true }) : 0;
    const total = bodyScore + (headScore > 0 ? Math.round(headScore * 0.55) : 0);
    if (total > bestScore) {
      bestScore = total;
      bestIdx = i;
    }
  }
  return { index: bestIdx, score: bestScore };
}

export function findBestSlideIndex(slides, rawQuery) {
  if (!Array.isArray(slides) || slides.length <= 1) return 0;
  return findBestSlideIndexSmart(slides, { query: rawQuery }).index;
}
export function recordDailyActivity(profile, delta = {}) {
  if (!profile) return;
  const key = todayKey();
  if (!profile.dailyLog) profile.dailyLog = {};
  const curr = profile.dailyLog[key] || { puzzles: 0, minutes: 0, questions: 0, lessons: 0 };
  profile.dailyLog[key] = {
    puzzles: (Number(curr.puzzles) || 0) + (Number(delta.puzzles) || 0),
    minutes: (Number(curr.minutes) || 0) + (Number(delta.minutes) || 0),
    questions: (Number(curr.questions) || 0) + (Number(delta.questions) || 0),
    lessons: (Number(curr.lessons) || 0) + (Number(delta.lessons) || 0)
  };
}

export function touchStreak() {
  const today = todayKey();
  const yest = yesterdayKey();
  const p = state.profile;
  if (p.streak.lastDate === today) return;
  if (p.streak.lastDate === yest) p.streak.count = (p.streak.count || 0) + 1;
  else p.streak.count = 1;
  p.streak.lastDate = today;
}

export function showToast(msg) {
  const wrap = document.getElementById("toastContainer");
  if (!wrap) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 2400);
}

export function spawnConfetti() {
  /* Intentionally disabled for calm clinical UI */
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
