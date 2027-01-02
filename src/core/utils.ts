import type { DailyLogEntry, JumpHint, Profile, Question } from "../types";
import { getIcon } from "./icons";
import { pushToast, state } from "./store";

export const Ico = (name: string): string => getIcon(name);

export function hasPersian(str: unknown): boolean {
  return /[\u0600-\u06FF]/.test(String(str || ""));
}

export function cleanTitle(str: unknown): string {
  return String(str || "")
    .replace(/`/g, "")
    .replace(/أمیکس/g, "اومیکس")
    .replace(/ك/g, "ک")
    .replace(/ي/g, "ی")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function getActiveLogoSrc(): string {
  return "icons/icon-192.png?v=98";
}

export function estimateMinutes(wordCount: unknown): number {
  return Math.max(1, Math.round((Number(wordCount) || 0) / 170));
}

export function dateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function todayKey(): string {
  return dateKey(new Date());
}

export function dateKeyFromOffset(daysAgo = 0): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return dateKey(d);
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = String(key || "").split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function yesterdayKey(): string {
  return dateKeyFromOffset(1);
}

const FA_PERSIAN_MONTHS = [
  "",
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند"
] as const;

const FA_WEEKDAYS_SHORT = ["یک", "دو", "سه", "چهار", "پنج", "جمعه", "شنبه"] as const;
const FA_WEEKDAYS_FULL = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه", "شنبه"] as const;

export function getCourseTitleFa(courseId?: string): string {
  if (!courseId) return "";
  const map: Record<string, string> = {
    psychiatry: "روانپزشکی",
    dermatology: "پوست",
    cardiology: "قلب",
    pediatrics: "اطفال",
    pulmonology: "ریه",
    rheumatology: "روماتولوژی",
    endocrinology: "غدد",
    pharmacology: "فارماکولوژی",
    nephrology: "کلیه",
    gastroenterology: "گوارش و کبد",
    hematology: "خون",
    orthopedics: "ارتوپدی",
    obgyn: "زنان",
    surgery: "جراحی",
    ent: "گوش، حلق و بینی"
  };
  return map[courseId] || courseId;
}

export function faDigitsToEn(str: unknown): string {
  return String(str || "")
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function enDigitsToFa(str: unknown): string {
  return String(str ?? "").replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
}

export function formatPersianNumber(n: number | string): string {
  const num = Number(n);
  if (!Number.isFinite(num)) return enDigitsToFa(n);
  try {
    return new Intl.NumberFormat("fa-IR").format(num);
  } catch {
    return enDigitsToFa(num.toLocaleString("en-US"));
  }
}

export function formatJalaliDate(dateInput: Date | string | number = new Date(), withTime = false): string {
  const d =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === "number"
        ? new Date(dateInput)
        : parseDateKey(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  const j = toJalaliParts(d);
  const dateStr = `${enDigitsToFa(j.day)} ${j.monthName} ${enDigitsToFa(j.year)}`;
  if (!withTime) return dateStr;
  const hh = enDigitsToFa(String(d.getHours()).padStart(2, "0"));
  const mm = enDigitsToFa(String(d.getMinutes()).padStart(2, "0"));
  return `${dateStr}، ${hh}:${mm}`;
}

export function formatRelativePersianTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "همین الان";
  if (diffSec < 3600) return `${enDigitsToFa(Math.floor(diffSec / 60))} دقیقه پیش`;
  if (diffSec < 86400) {
    try {
      return new Date(ms).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }
  return formatJalaliDate(ms, true);
}

export interface JalaliParts {
  year: number;
  month: number;
  day: number;
  monthName: string;
  weekdayShort: string;
  weekdayFull: string;
  shortLabel: string;
  fullLabel: string;
}

let cachedPersianDtf: Intl.DateTimeFormat | null | undefined;
const jalaliPartsCache = new Map<string, JalaliParts>();
const JALALI_CACHE_MAX = 400;

function getPersianDtf(): Intl.DateTimeFormat | null {
  if (cachedPersianDtf !== undefined) return cachedPersianDtf;
  try {
    cachedPersianDtf = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "numeric",
      day: "numeric"
    });
  } catch {
    cachedPersianDtf = null;
  }
  return cachedPersianDtf;
}

export function toJalaliParts(dateInput: Date | string = new Date()): JalaliParts {
  const d = typeof dateInput === "string" ? parseDateKey(dateInput) : dateInput;
  const cacheKey = `${dateKey(d)}`;
  const hit = jalaliPartsCache.get(cacheKey);
  if (hit) return hit;
  const weekdayIdx = d.getDay();
  let jy = 1400;
  let jm = 1;
  let jd = 1;
  const dtf = getPersianDtf();
  if (dtf) {
    try {
      const parts = dtf.formatToParts(d);
      let rawY = 0;
      let rawM = 0;
      let rawD = 0;
      for (let i = 0; i < parts.length; i += 1) {
        const pt = parts[i];
        if (pt.type === "year") rawY = Number(faDigitsToEn(pt.value));
        else if (pt.type === "month") rawM = Number(faDigitsToEn(pt.value));
        else if (pt.type === "day") rawD = Number(faDigitsToEn(pt.value));
      }
      jy = rawY;
      jm = rawM;
      jd = rawD;
    } catch {
      // use fallback below
    }
  }
  if (!jy || !jm || !jd) {
    const gy = d.getFullYear();
    const gm = d.getMonth() + 1;
    const gd = d.getDate();
    const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    const gy2 = gm > 2 ? gy + 1 : gy;
    let days =
      355666 +
      365 * gy +
      Math.floor((gy2 + 3) / 4) -
      Math.floor((gy2 + 99) / 100) +
      Math.floor((gy2 + 399) / 400) +
      gd +
      gdm[gm - 1];
    jy = -1595 + 33 * Math.floor(days / 12053);
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) {
      jy += Math.floor((days - 1) / 365);
      days = (days - 1) % 365;
    }
    if (days < 186) {
      jm = 1 + Math.floor(days / 31);
      jd = 1 + (days % 31);
    } else {
      jm = 7 + Math.floor((days - 186) / 30);
      jd = 1 + ((days - 186) % 30);
    }
  }
  const monthName = FA_PERSIAN_MONTHS[jm] || "";
  const weekdayShort = FA_WEEKDAYS_SHORT[weekdayIdx] || "";
  const weekdayFull = FA_WEEKDAYS_FULL[weekdayIdx] || "";
  const result: JalaliParts = {
    year: jy,
    month: jm,
    day: jd,
    monthName,
    weekdayShort,
    weekdayFull,
    shortLabel: `${jd} ${monthName}`,
    fullLabel: `${weekdayFull} ${jd} ${monthName} ${jy}`
  };
  if (jalaliPartsCache.size >= JALALI_CACHE_MAX) {
    const oldest = jalaliPartsCache.keys().next().value;
    if (oldest) jalaliPartsCache.delete(oldest);
  }
  jalaliPartsCache.set(cacheKey, result);
  return result;
}

export function getDayLog(profile: Profile | null | undefined, key = todayKey()): DailyLogEntry {
  const entry = profile?.dailyLog?.[key];
  return {
    puzzles: Number(entry?.puzzles) || 0,
    minutes: Number(entry?.minutes) || 0,
    questions: Number(entry?.questions) || 0,
    lessons: Number(entry?.lessons) || 0
  };
}

export function getTodayScore(profile: Profile | null | undefined): number {
  return getDayLog(profile, todayKey()).puzzles;
}

export function getTodayMinutes(profile: Profile | null | undefined): number {
  return getDayLog(profile, todayKey()).minutes;
}

export function formatStudyDuration(totalMinutes: unknown): string {
  const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
}

export function formatStudyDurationFa(totalMinutes: unknown, compact = false): string {
  const m = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (compact) {
    if (h > 0 && rem > 0) return enDigitsToFa(`${h}س ${rem}د`);
    if (h > 0) return enDigitsToFa(`${h} ساعت`);
    return enDigitsToFa(`${m} دقیقه`);
  }
  if (h > 0 && rem > 0) return enDigitsToFa(`${h} ساعت و ${rem} دقیقه`);
  if (h > 0) return enDigitsToFa(`${h} ساعت`);
  return enDigitsToFa(`${m} دقیقه`);
}

export function getDynamicChartMax(rawMax: unknown, isMinutes = false): number {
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

import {
  BOOK_SIZE_DEFAULT_LARGE,
  BOOK_SIZE_DEFAULT_PHONE,
  BOOK_SIZE_MAX,
  BOOK_SIZE_MIN,
  BOOK_SIZE_STEP,
  getDefaultBookSize
} from "./constants";
export {
  BOOK_SIZE_DEFAULT_LARGE,
  BOOK_SIZE_DEFAULT_PHONE,
  BOOK_SIZE_MAX,
  BOOK_SIZE_MIN,
  BOOK_SIZE_STEP,
  getDefaultBookSize
};

export function parseBookSizePx(raw?: string | null): number {
  const fallback = parseFloat(getDefaultBookSize());
  const num = parseFloat(String(raw ?? ""));
  if (!Number.isFinite(num)) return fallback;
  const snapped = Math.round(num / BOOK_SIZE_STEP) * BOOK_SIZE_STEP;
  return Math.max(BOOK_SIZE_MIN, Math.min(BOOK_SIZE_MAX, snapped));
}

export function getBookSizeLabelFa(px: number): string {
  if (px <= 13.5) return "فشرده";
  if (px <= 15) return "کوچک";
  if (px <= 17) return "عادی";
  if (px <= 18.5) return "راحت";
  if (px <= 20.5) return "درشت";
  return "خیلی درشت";
}

export function normalizeForMatch(str: unknown): string {
  return faDigitsToEn(String(str || ""))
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
  "کدام", "گزینه", "مورد", "بیشتر", "کمتر", "احتمال", "محتمل", "ترین", "زیر", "بالا", "صحیح", "درست", "غلط", "نادرست", "نیست", "هست", "دارد", "دارند", "باشد", "باشند", "شوند", "استفاده", "باعث", "موجب",
  "بیمار", "ساله", "مرد", "زن", "آقا", "خانم", "کودک", "نوزاد", "دختر", "پسر", "مراجعه", "مراجعه‌کننده", "معاینه", "شرح", "حال", "درمان", "تشخیص", "علائم", "نشانه", "یافته", "سؤال", "سوال", "آزمون", "دستیاری", "پرانترنی", "پیش", "کارورزی", "بورد", "توضیح", "پاسخ",
  "تعریف", "ویژگی", "اصلی", "بهترین", "اولین", "اقدام", "بعدی", "گام", "علت", "شایع", "روش", "همه", "هیچ", "به‌طور", "معمول", "معمولاً", "مثال", "مثلا", "تفاوت", "مقایسه", "مشاهده", "دیده", "وجود", "عدم", "بدون", "هنگام", "سپس", "قبل", "بعد", "بین", "روی", "نسبت", "درباره", "راجع", "نوع", "حالت", "میزان", "سطح", "دوز",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "had", "not", "but", "can", "into", "more", "than", "when", "who", "which", "what", "most", "likely", "best", "next", "step", "management", "diagnosis", "treatment", "patient", "year", "old", "man", "woman", "child"
]);

function splitDistinctPhrases(rawText: string): string[] {
  const s = String(rawText || "").replace(/`/g, "").trim();
  if (!s) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const norm = normalizeForMatch(val);
    if (norm.length < 3 || JUMP_STOP_WORDS.has(norm) || seen.has(norm)) return;
    seen.add(norm);
    out.push(norm);
  };
  const parens = s.match(/\(([^()]{2,80})\)/g) || [];
  for (const p of parens) push(p.slice(1, -1));
  push(s.replace(/\([^()]*\)/g, " ").trim());
  return out;
}

function extractDistinctTokens(rawText: string, limit = 16): string[] {
  const norm = normalizeForMatch(rawText);
  if (!norm) return [];
  const parts = norm.split(" ").filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of parts) {
    if (t.length < 3 || /^\d+$/.test(t) || JUMP_STOP_WORDS.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildQuestionJumpHint(q: Partial<Question> | null | undefined): JumpHint | null {
  if (!q) return null;
  const correctOpt =
    Array.isArray(q.options) && typeof q.correct_index === "number"
      ? String(q.options[q.correct_index] || "")
      : "";
  const optPhrases = splitDistinctPhrases(correctOpt);
  const tagPhrases: string[] = [];
  const seenTag = new Set<string>();
  for (const rawTag of Array.isArray(q.topic_tags) ? q.topic_tags : []) {
    for (const p of splitDistinctPhrases(rawTag)) {
      if (!seenTag.has(p)) {
        seenTag.add(p);
        tagPhrases.push(p);
      }
    }
  }
  const primaryPhrases = [...optPhrases, ...tagPhrases].slice(0, 10);
  const stemTokens = extractDistinctTokens(
    `${correctOpt} ${(q.topic_tags || []).join(" ")} ${q.stem || ""}`,
    18
  );
  const expTokens = extractDistinctTokens(q.explanation_fa || "", 14).filter(
    (t) => !stemTokens.includes(t)
  );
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

export function scoreTextMatch(
  rawText: string,
  jumpObj: JumpHint | null | undefined,
  opts: { isHeading?: boolean } = {}
): number {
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
    for (const tok of tokens) {
      if (tNorm.includes(tok)) matched += 1;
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
  for (const p of optPhrases) {
    if (p.length >= 3 && tNorm.includes(p)) {
      score += 180 + Math.min(p.length, 24) * 3;
      phraseHit = true;
    }
  }
  for (const p of tagPhrases) {
    if (p.length >= 3 && tNorm.includes(p)) {
      score += 140 + Math.min(p.length, 24) * 2;
      phraseHit = true;
    }
  }
  let stemHits = 0;
  for (const t of stemTokens) {
    if (tNorm.includes(t)) {
      stemHits += 1;
      score += t.length >= 5 ? 18 : 11;
    }
  }
  if (stemHits >= 3) score += 24;
  for (const t of expTokens) {
    if (tNorm.includes(t)) score += 5;
  }
  if (isHeading && (phraseHit || stemHits >= 1)) {
    score += phraseHit ? 110 : 40;
  }
  return score;
}

export function findBestSlideIndexSmart(
  slides: string[],
  jumpObj: JumpHint | null | undefined
): { index: number; score: number } {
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

export function findBestSlideIndex(slides: string[], rawQuery: string): number {
  if (!Array.isArray(slides) || slides.length <= 1) return 0;
  return findBestSlideIndexSmart(slides, { query: rawQuery }).index;
}

export function recordDailyActivity(profile: Profile | null, delta: Partial<DailyLogEntry> = {}): void {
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

export function touchStreak(): void {
  const p = state.profile;
  if (!p) return;
  const today = todayKey();
  const yest = yesterdayKey();
  if (p.streak.lastDate === today) return;
  if (p.streak.lastDate === yest) p.streak.count = (p.streak.count || 0) + 1;
  else p.streak.count = 1;
  p.streak.lastDate = today;
}

export function showToast(msg: string): void {
  pushToast(msg, 2400);
}

export function showUndoToast(msg: string, onUndo: () => void, durationMs = 4500): void {
  pushToast(msg, durationMs, onUndo);
}

export function spawnConfetti(): void {
  /* Intentionally disabled for calm clinical UI */
}

export function escapeHtml(str: unknown): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function shuffleArray<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** True on iPhone, iPad, or iPod browsers (Safari, Chrome iOS, etc. — all WebKit). */
export function isIOSBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ desktop mode reports MacIntel with touch points
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
}

/** True when launched from Home Screen as an installed standalone PWA. */
export function isStandalonePWA(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches)
  );
}
