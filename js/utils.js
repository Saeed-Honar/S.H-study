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
export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function yesterdayKey() {
  const d = new Date(Date.now() - 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
