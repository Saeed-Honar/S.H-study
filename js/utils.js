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
