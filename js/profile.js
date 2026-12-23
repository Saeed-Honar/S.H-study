/* Profile: dedicated personal identity, progress dashboard & 3-mode چارت پیشرفت (no settings clutter) */
import { AVAILABLE_COURSES, DAILY_MINUTES_GOAL, DAILY_SCORE_GOAL, PRACTICE_RESOURCES } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { getActiveBookIndex } from "./loader.js";
import { getSyncStatusSummary } from "./sync.js";
import {
  Ico,
  dateKey,
  dateKeyFromOffset,
  escapeHtml,
  getDayLog,
  getTodayMinutes,
  getTodayScore,
  toJalaliParts,
  todayKey
} from "./utils.js";

function buildDailyBuckets(profile, days = 14) {
  const list = [];
  for (let ago = days - 1; ago >= 0; ago--) {
    const key = dateKeyFromOffset(ago);
    const j = toJalaliParts(key);
    const log = getDayLog(profile, key);
    list.push({
      key,
      tick: String(j.day),
      tickSub: ago === 0 ? "امروز" : j.weekdayShort,
      title: j.fullLabel,
      shortLabel: j.shortLabel,
      badge: ago === 0 ? "امروز" : "روز انتخاب‌شده",
      isCurrent: ago === 0,
      ...log
    });
  }
  const monthNames = Array.from(new Set(list.map((d) => {
    const j = toJalaliParts(d.key);
    return `${j.monthName} ${j.year}`;
  })));
  return { list, subLabel: monthNames.join(" – ") };
}

function buildWeeklyBuckets(profile, weeks = 8) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const offsetToSat = (today.getDay() + 1) % 7;
  const currentWeekStart = new Date(today);
  currentWeekStart.setDate(today.getDate() - offsetToSat);

  const list = [];
  for (let wAgo = weeks - 1; wAgo >= 0; wAgo--) {
    const start = new Date(currentWeekStart);
    start.setDate(currentWeekStart.getDate() - wAgo * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);

    let puzzles = 0;
    let minutes = 0;
    let questions = 0;
    let lessons = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const log = getDayLog(profile, dateKey(d));
      puzzles += log.puzzles;
      minutes += log.minutes;
      questions += log.questions;
      lessons += log.lessons;
    }

    const js = toJalaliParts(start);
    const je = toJalaliParts(end);
    list.push({
      key: `w_${dateKey(start)}`,
      tick: String(js.day),
      tickSub: wAgo === 0 ? "این هفته" : js.monthName,
      title: `هفته ${js.day} ${js.monthName} تا ${je.day} ${je.monthName} ${je.year}`,
      shortLabel: `${js.day} ${js.monthName}`,
      badge: wAgo === 0 ? "این هفته" : "هفته انتخاب‌شده",
      isCurrent: wAgo === 0,
      puzzles,
      minutes,
      questions,
      lessons
    });
  }
  return { list, subLabel: `${weeks} هفته اخیر` };
}

function buildMonthlyBuckets(profile, months = 6) {
  const byMonth = new Map();
  const todayJ = toJalaliParts(todayKey());
  const seenOrder = [];
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  const maxDaysBack = months * 32 + 10;

  for (let ago = 0; ago < maxDaysBack; ago++) {
    const cur = new Date(d);
    cur.setDate(d.getDate() - ago);
    const k = dateKey(cur);
    const j = toJalaliParts(cur);
    const mk = `${j.year}-${String(j.month).padStart(2, "0")}`;
    if (!byMonth.has(mk)) {
      if (seenOrder.length >= months) continue;
      seenOrder.push(mk);
      byMonth.set(mk, {
        key: `m_${mk}`,
        tick: j.monthName,
        tickSub: String(j.year),
        title: `${j.monthName} ${j.year}`,
        shortLabel: j.monthName,
        badge: (j.year === todayJ.year && j.month === todayJ.month) ? "این ماه" : "ماه انتخاب‌شده",
        isCurrent: j.year === todayJ.year && j.month === todayJ.month,
        puzzles: 0,
        minutes: 0,
        questions: 0,
        lessons: 0
      });
    }
    const log = getDayLog(profile, k);
    const bucket = byMonth.get(mk);
    bucket.puzzles += log.puzzles;
    bucket.minutes += log.minutes;
    bucket.questions += log.questions;
    bucket.lessons += log.lessons;
  }

  const list = seenOrder.reverse().map((mk) => byMonth.get(mk));
  return { list, subLabel: `${list.length} ماه اخیر` };
}

function buildDualPulseRingsHtml(todayScore, todayMins) {
  const rOuter = 44;
  const rInner = 32;
  const cOuter = 2 * Math.PI * rOuter;
  const cInner = 2 * Math.PI * rInner;
  const scoreRatio = Math.min(1, todayScore / DAILY_SCORE_GOAL);
  const minsRatio = Math.min(1, todayMins / DAILY_MINUTES_GOAL);
  const scoreOff = (cOuter * (1 - scoreRatio)).toFixed(2);
  const minsOff = (cInner * (1 - minsRatio)).toFixed(2);
  const pctTotal = Math.round(((scoreRatio + minsRatio) / 2) * 100);

  return `
    <div class="pulse-rings-row">
      <div class="pulse-ring-visual" aria-label="پیشرفت امروز: ${pctTotal} درصد">
        <svg viewBox="0 0 112 112" class="pulse-ring-svg">
          <circle class="pulse-ring-track" cx="56" cy="56" r="${rOuter}" />
          <circle class="pulse-ring-fill is-score" cx="56" cy="56" r="${rOuter}"
            stroke-dasharray="${cOuter.toFixed(2)}" stroke-dashoffset="${scoreOff}" />
          <circle class="pulse-ring-track" cx="56" cy="56" r="${rInner}" />
          <circle class="pulse-ring-fill is-mins" cx="56" cy="56" r="${rInner}"
            stroke-dasharray="${cInner.toFixed(2)}" stroke-dashoffset="${minsOff}" />
        </svg>
        <div class="pulse-ring-center">
          <bdi dir="ltr" class="pulse-ring-pct">${pctTotal}%</bdi>
          <span class="pulse-ring-cap">امروز</span>
        </div>
      </div>

      <div class="pulse-ring-legend">
        <div class="pulse-leg-item">
          <span class="pulse-leg-dot is-score"></span>
          <div class="pulse-leg-copy">
            <span class="pulse-leg-label">امتیاز امروز</span>
            <span class="pulse-leg-val"><bdi dir="ltr">${todayScore} / ${DAILY_SCORE_GOAL}</bdi></span>
          </div>
        </div>
        <div class="pulse-leg-item">
          <span class="pulse-leg-dot is-mins"></span>
          <div class="pulse-leg-copy">
            <span class="pulse-leg-label">زمان مطالعه امروز</span>
            <span class="pulse-leg-val"><bdi dir="ltr">${todayMins} / ${DAILY_MINUTES_GOAL} min</bdi></span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildProgressChartCard(profile) {
  const mode = ["weekly", "monthly"].includes(state.profileChartRange) ? state.profileChartRange : "daily";
  const built = mode === "weekly"
    ? buildWeeklyBuckets(profile, 8)
    : (mode === "monthly" ? buildMonthlyBuckets(profile, 6) : buildDailyBuckets(profile, 14));
  const series = built.list;

  const selectedKey = series.some((d) => d.key === state.profileSelectedDay) ? state.profileSelectedDay : null;
  const activeItem = selectedKey ? series.find((d) => d.key === selectedKey) : null;

  const todayScore = getTodayScore(profile);
  const todayMins = getTodayMinutes(profile);

  const maxScore = Math.max(...series.map((d) => d.puzzles), mode === "daily" ? DAILY_SCORE_GOAL : (mode === "weekly" ? 200 : 500), 20);
  const maxMins = Math.max(...series.map((d) => d.minutes), mode === "daily" ? DAILY_MINUTES_GOAL : (mode === "weekly" ? 120 : 300), 15);
  const totalRangeScore = series.reduce((s, d) => s + d.puzzles, 0);
  const totalRangeMins = series.reduce((s, d) => s + d.minutes, 0);

  const colW = mode === "daily" ? 36 : (mode === "weekly" ? 56 : 74);
  const padX = 18;
  const padTop = 18;
  const plotH = 128;
  const padBot = 38;
  const svgW = padX * 2 + series.length * colW;
  const svgH = padTop + plotH + padBot;

  const yScore = (v) => padTop + plotH - (v / maxScore) * plotH;
  const yMins = (v) => padTop + plotH - (v / maxMins) * plotH;

  let pulsePath = "";
  series.forEach((d, i) => {
    const x = padX + i * colW + colW / 2;
    const y = yMins(d.minutes);
    if (i === 0) pulsePath = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
    else {
      const px = padX + (i - 1) * colW + colW / 2;
      const py = yMins(series[i - 1].minutes);
      const mx = (px + x) / 2;
      pulsePath += ` C ${mx.toFixed(1)} ${py.toFixed(1)}, ${mx.toFixed(1)} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  });

  const barW = mode === "daily" ? 14 : (mode === "weekly" ? 20 : 26);

  return `
    <section class="profile-card jalali-card" data-no-tab-swipe>
      <div class="profile-card-head jalali-card-head">
        <div>
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("pulseDoc")}</span>
            <span>چارت پیشرفت</span>
          </h2>
          <div class="jalali-month-sub">${escapeHtml(built.subLabel)}</div>
        </div>
        <div class="segmented-ctrl jalali-range-ctrl" role="group" aria-label="بازه زمانی">
          <button type="button" class="seg-btn ${mode === "daily" ? "active" : ""}" data-chart-range="daily">روزانه</button>
          <button type="button" class="seg-btn ${mode === "weekly" ? "active" : ""}" data-chart-range="weekly">هفتگی</button>
          <button type="button" class="seg-btn ${mode === "monthly" ? "active" : ""}" data-chart-range="monthly">ماهانه</button>
        </div>
      </div>

      ${buildDualPulseRingsHtml(todayScore, todayMins)}

      <div class="jalali-chart-legend">
        <span class="jleg"><i class="jleg-bar"></i> امتیاز</span>
        <span class="jleg"><i class="jleg-line"></i> زمان مطالعه (دقیقه)</span>
      </div>

      <div class="jalali-chart-scroll" id="jalaliChartScroll">
        <svg class="jalali-chart-svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" role="img" aria-label="چارت پیشرفت امتیاز و زمان مطالعه">
          <line class="jc-grid-line" x1="${padX}" y1="${padTop}" x2="${svgW - padX}" y2="${padTop}" />
          <line class="jc-grid-line" x1="${padX}" y1="${padTop + plotH / 2}" x2="${svgW - padX}" y2="${padTop + plotH / 2}" />
          <line class="jc-axis-line" x1="${padX}" y1="${padTop + plotH}" x2="${svgW - padX}" y2="${padTop + plotH}" />

          ${series.map((d, i) => {
            const cx = padX + i * colW + colW / 2;
            const bTop = yScore(d.puzzles);
            const bH = Math.max(d.puzzles > 0 ? 5 : 2, padTop + plotH - bTop);
            const isSel = d.key === selectedKey;
            return `
              <g class="jc-col ${isSel ? "is-selected" : ""} ${d.isCurrent ? "is-today" : ""}" data-select-day="${d.key}" tabindex="0" role="button" aria-label="${escapeHtml(d.title)}: ${d.puzzles} امتیاز، ${d.minutes} دقیقه">
                <rect class="jc-hit" x="${(padX + i * colW).toFixed(1)}" y="0" width="${colW}" height="${svgH}" rx="8" />
                <rect class="jc-bar ${d.puzzles === 0 ? "is-zero" : ""}" x="${(cx - barW / 2).toFixed(1)}" y="${bTop.toFixed(1)}" width="${barW}" height="${bH.toFixed(1)}" rx="${(barW / 2).toFixed(1)}" />
                <text class="jc-tick" x="${cx.toFixed(1)}" y="${padTop + plotH + 17}" text-anchor="middle">${escapeHtml(d.tick)}</text>
                <text class="jc-tick-sub" x="${cx.toFixed(1)}" y="${padTop + plotH + 31}" text-anchor="middle">${escapeHtml(d.tickSub)}</text>
              </g>
            `;
          }).join("")}

          <path class="jc-mins-line" d="${pulsePath}" fill="none" />
          ${series.map((d, i) => {
            const cx = padX + i * colW + colW / 2;
            const cy = yMins(d.minutes);
            const isSel = d.key === selectedKey;
            return `<circle class="jc-mins-dot ${isSel ? "is-selected" : ""} ${d.minutes === 0 ? "is-zero" : ""}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isSel ? 5 : 3.4}" />`;
          }).join("")}
        </svg>
      </div>

      ${activeItem ? `
        <div class="jalali-inspector" id="jalaliInspector">
          <div class="jalali-insp-date">
            <span class="jalali-insp-badge">${escapeHtml(activeItem.badge)}</span>
            <strong>${escapeHtml(activeItem.title)}</strong>
          </div>
          <div class="jalali-insp-metrics">
            <span class="jmet is-score"><bdi dir="ltr">${activeItem.puzzles}</bdi> امتیاز</span>
            <span class="jmet is-mins"><bdi dir="ltr">${activeItem.minutes} min</bdi> مطالعه</span>
            <span class="jmet"><bdi dir="ltr">${activeItem.questions}</bdi> تست</span>
            <span class="jmet"><bdi dir="ltr">${activeItem.lessons}</bdi> درس</span>
          </div>
        </div>
      ` : `
        <div class="jalali-tap-hint">برای دیدن تعداد تست‌ها و درس‌های هر ${mode === "weekly" ? "هفته" : (mode === "monthly" ? "ماه" : "روز")}، روی ستون آن بزنید.</div>
      `}

      <div class="jalali-summary-grid jalali-summary-two">
        <div class="jsum-box">
          <span class="jsum-val"><bdi dir="ltr">${totalRangeScore}</bdi></span>
          <span class="jsum-lbl">امتیاز این بازه</span>
        </div>
        <div class="jsum-box">
          <span class="jsum-val"><bdi dir="ltr">${totalRangeMins}min</bdi></span>
          <span class="jsum-lbl">زمان مطالعه این بازه</span>
        </div>
      </div>
    </section>
  `;
}

function buildResourcesProgressHtml(p) {
  const rows = [];
  const completedKeys = Object.keys(p.completed || {});
  const answeredKeys = Object.keys(p.quizAnswers || {});

  for (const c of AVAILABLE_COURSES) {
    const idx = state.courseIndexCache.get(c.id);
    const totalCh = idx?.total_chapters || 0;
    const totalQ = idx?.total_questions || 0;
    const prefix = c.id === "psychiatry" ? "psy_" : (c.id === "dermatology" ? "derm_" : `${c.id}_`);
    const qDone = answeredKeys.filter((k) => k.startsWith(prefix)).length;
    const pct = totalQ > 0 ? Math.min(100, Math.round((qDone / totalQ) * 100)) : 0;
    rows.push({
      art: c.art,
      title: c.titleFa,
      sub: `${totalCh} فصل · ${qDone}/${totalQ} تست`,
      pct,
      accent: c.accent
    });
  }

  for (const b of PRACTICE_RESOURCES) {
    const bIdx = getActiveBookIndex(b.id);
    const allMicros = (bIdx?.parts || []).flatMap((pt) => (pt.chapters || []).flatMap((ch) => ch.micro_titles || []));
    const doneCnt = allMicros.filter((m) => p.completed?.[m.id]).length;
    const pct = allMicros.length > 0 ? Math.min(100, Math.round((doneCnt / allMicros.length) * 100)) : 0;
    rows.push({
      art: b.art,
      title: b.titleFa,
      sub: `${bIdx?.total_chapters || 0} فصل · ${doneCnt}/${allMicros.length} مبحث`,
      pct,
      accent: b.accent
    });
  }

  return `
    <section class="profile-card prof-resources-card">
      <div class="profile-card-head" style="margin-bottom:10px;">
        <h2 class="profile-card-title">
          <span class="ico-slot-sm" aria-hidden="true">${Ico("learning")}</span>
          <span>پیشرفت منابع</span>
        </h2>
        <span class="prof-total-chip"><bdi dir="ltr">${completedKeys.length}</bdi> مبحث تکمیل‌شده</span>
      </div>
      <div class="prof-res-list">
        ${rows.map((r) => `
          <div class="prof-res-row">
            <img class="prof-res-art" src="${r.art}" alt="" width="34" height="34" />
            <div class="prof-res-main">
              <div class="prof-res-top">
                <span class="prof-res-title">${escapeHtml(r.title)}</span>
                <span class="prof-res-pct"><bdi dir="ltr">${r.pct}%</bdi></span>
              </div>
              <div class="progress-bar-wrap" style="height:5px;">
                <div class="progress-bar-fill" style="width:${r.pct}%;background:${r.accent};"></div>
              </div>
              <div class="prof-res-sub">${escapeHtml(r.sub)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    </section>
  `;
}

/* 2c. Dedicated Profile View: Personal Identity, Stats & چارت پیشرفت (ZERO settings controls) */
export function renderProfileView() {
  const p = state.profile;
  const savedCnt = Object.keys(p.savedChunks || {}).length + Object.keys(p.savedQuestions || {}).length;
  const syncText = getSyncStatusSummary();
  const initial = String(p.displayName || p.code || "S").trim().charAt(0).toUpperCase();
  const todayJ = toJalaliParts(todayKey());

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <span class="crumb-current">پنل کاربری</span>
    </div>

    <section class="profile-hero">
      <div class="profile-hero-id">
        <div class="profile-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
        <div class="profile-hero-text">
          <h1 class="profile-hero-name"><bdi dir="ltr">${escapeHtml(p.displayName || p.code)}</bdi></h1>
          <div class="profile-hero-meta">
            <span>${escapeHtml(todayJ.fullLabel)}</span>
            <span class="prof-meta-sep">·</span>
            <span><span class="sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}" aria-hidden="true"></span> ${syncText}</span>
          </div>
        </div>
      </div>

      <div class="profile-hero-kpis">
        <div class="hero-kpi">
          <img src="icons/sections/score_diamond.svg?v=41" alt="" width="28" height="28" />
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${p.puzzles || 0}</bdi></div>
            <div class="hero-kpi-lbl">امتیاز کل</div>
          </div>
        </div>
        <div class="hero-kpi">
          <img src="icons/sections/streak_pulse.svg?v=40" alt="" width="28" height="28" />
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${p.streak?.count || 0}</bdi></div>
            <div class="hero-kpi-lbl">روز پیوسته</div>
          </div>
        </div>
        <div class="hero-kpi">
          <span class="hero-kpi-ico" aria-hidden="true">${Ico("timer")}</span>
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${p.totalMinutes || 0}min</bdi></div>
            <div class="hero-kpi-lbl">کل مطالعه</div>
          </div>
        </div>
        <div class="hero-kpi">
          <span class="hero-kpi-ico" aria-hidden="true">${Ico("bookmarkFilled")}</span>
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${savedCnt}</bdi></div>
            <div class="hero-kpi-lbl">ذخیره‌های Bank</div>
          </div>
        </div>
      </div>
    </section>

    <div class="profile-body-stack">
      ${buildProgressChartCard(p)}
      ${buildResourcesProgressHtml(p)}
    </div>
  `;
}

export function bindProfileViewEvents() {
  const goHub = document.getElementById("btnGoHub");
  if (goHub) goHub.onclick = () => { state.view = "hub"; hooks.render(true, true); };

  const scroller = document.getElementById("jalaliChartScroll");
  if (scroller) {
    requestAnimationFrame(() => {
      if (scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = scroller.scrollWidth;
      }
    });
  }

  document.querySelectorAll("[data-chart-range]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.chartRange;
      state.profileChartRange = ["weekly", "monthly"].includes(next) ? next : "daily";
      state.profileSelectedDay = null;
      hooks.render(false, false);
    };
  });
  document.querySelectorAll("[data-select-day]").forEach((el) => {
    const pick = () => {
      const key = el.dataset.selectDay;
      state.profileSelectedDay = state.profileSelectedDay === key ? null : key;
      hooks.render(false, false);
    };
    el.onclick = pick;
    if (el.tagName !== "BUTTON") {
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      };
    }
  });
}
