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
  formatStudyDuration,
  getDayLog,
  getDynamicChartMax,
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

function buildTodayMetersHtml(todayScore, todayMins) {
  const scoreGoal = Number(state.dailyScoreGoal) || DAILY_SCORE_GOAL;
  const minsGoal = Number(state.dailyMinutesGoal) || DAILY_MINUTES_GOAL;
  const scorePct = Math.min(100, Math.round((todayScore / scoreGoal) * 100));
  const minsPct = Math.min(100, Math.round((todayMins / minsGoal) * 100));

  return `
    <div class="pr-today-row">
      <div class="pr-meter">
        <div class="pr-meter-head">
          <span class="pr-meter-label"><i class="pr-swatch is-score"></i>امتیاز امروز</span>
          <span class="pr-meter-num"><bdi dir="ltr"><strong>${todayScore}</strong><span class="pr-meter-goal"> / ${scoreGoal}</span></bdi></span>
        </div>
        <div class="pr-meter-track" role="progressbar" aria-valuenow="${todayScore}" aria-valuemin="0" aria-valuemax="${scoreGoal}">
          <span class="pr-meter-fill is-score" style="width:${scorePct}%"></span>
        </div>
      </div>

      <div class="pr-meter">
        <div class="pr-meter-head">
          <span class="pr-meter-label"><i class="pr-swatch is-mins"></i>زمان مطالعه امروز</span>
          <span class="pr-meter-num"><bdi dir="ltr"><strong>${formatStudyDuration(todayMins)}</strong><span class="pr-meter-goal"> / ${formatStudyDuration(minsGoal)}</span></bdi></span>
        </div>
        <div class="pr-meter-track" role="progressbar" aria-valuenow="${todayMins}" aria-valuemin="0" aria-valuemax="${minsGoal}">
          <span class="pr-meter-fill is-mins" style="width:${minsPct}%"></span>
        </div>
      </div>
    </div>
  `;
}

function buildProgressChartCard(profile) {
  const mode = ["weekly", "monthly"].includes(state.profileChartRange) ? state.profileChartRange : "daily";
  const metric = state.profileChartMetric === "minutes" ? "minutes" : "score";
  const isScorePrimary = metric === "score";

  const built = mode === "weekly"
    ? buildWeeklyBuckets(profile, 8)
    : (mode === "monthly" ? buildMonthlyBuckets(profile, 6) : buildDailyBuckets(profile, 14));
  const series = built.list;

  const fallbackCurrent = series[series.length - 1] || null;
  const selectedKey = series.some((d) => d.key === state.profileSelectedDay)
    ? state.profileSelectedDay
    : (fallbackCurrent ? fallbackCurrent.key : null);
  const activeItem = series.find((d) => d.key === selectedKey) || fallbackCurrent;

  const todayScore = getTodayScore(profile);
  const todayMins = getTodayMinutes(profile);

  const totalRangeScore = series.reduce((s, d) => s + d.puzzles, 0);
  const totalRangeMins = series.reduce((s, d) => s + d.minutes, 0);
  const totalRangeQs = series.reduce((s, d) => s + d.questions, 0);
  const totalRangeLessons = series.reduce((s, d) => s + d.lessons, 0);

  const primaryVals = series.map((d) => (isScorePrimary ? d.puzzles : d.minutes));
  const secondaryVals = series.map((d) => (isScorePrimary ? d.minutes : d.puzzles));

  const primaryMax = getDynamicChartMax(Math.max(...primaryVals, 0), !isScorePrimary);
  const secondaryMax = Math.max(...secondaryVals, 1);

  const primaryAvg = primaryVals.length ? (primaryVals.reduce((s, v) => s + v, 0) / primaryVals.length) : 0;
  const activeIdx = Math.max(0, series.findIndex((d) => d.key === selectedKey));
  const activeDaysCount = series.filter((d) => d.puzzles > 0 || d.minutes > 0 || d.questions > 0 || d.lessons > 0).length;

  const fmtPrimary = (v) => (isScorePrimary ? `${Math.round(v)}` : formatStudyDuration(v));
  const unitLabel = mode === "weekly" ? "هفته" : (mode === "monthly" ? "ماه" : "روز");
  const primaryLabel = isScorePrimary ? "امتیاز" : "زمان مطالعه";
  const secondaryLabel = isScorePrimary ? "زمان مطالعه" : "امتیاز";
  const primaryColorCls = isScorePrimary ? "is-score" : "is-mins";
  const secondaryColorCls = isScorePrimary ? "is-mins" : "is-score";

  return `
    <section class="profile-card pr-report-card">
      <div class="pr-report-head">
        <div>
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("pulseDoc")}</span>
            <span>چارت پیشرفت</span>
          </h2>
          <div class="pr-date-sub">${escapeHtml(built.subLabel)}</div>
        </div>
        <div class="segmented-ctrl jalali-range-ctrl" role="group" aria-label="بازه زمانی">
          <button type="button" class="seg-btn ${mode === "daily" ? "active" : ""}" data-chart-range="daily">روزانه</button>
          <button type="button" class="seg-btn ${mode === "weekly" ? "active" : ""}" data-chart-range="weekly">هفتگی</button>
          <button type="button" class="seg-btn ${mode === "monthly" ? "active" : ""}" data-chart-range="monthly">ماهانه</button>
        </div>
      </div>

      ${buildTodayMetersHtml(todayScore, todayMins)}

      <div class="pr-chart-shell">
        <div class="pr-chart-controls">
          <div class="pr-metric-tabs" role="tablist" aria-label="معیار نمودار">
            <button type="button" role="tab" aria-selected="${isScorePrimary}" class="pr-metric-tab ${isScorePrimary ? "active is-score" : ""}" data-chart-metric="score">
              <i class="pr-swatch is-score"></i>
              <span>امتیاز</span>
            </button>
            <button type="button" role="tab" aria-selected="${!isScorePrimary}" class="pr-metric-tab ${!isScorePrimary ? "active is-mins" : ""}" data-chart-metric="minutes">
              <i class="pr-swatch is-mins"></i>
              <span>زمان مطالعه</span>
            </button>
          </div>
          <div class="pr-avg-meta">
            <span>میانگین:</span>
            <bdi dir="ltr"><strong>${fmtPrimary(primaryAvg)}</strong></bdi>
          </div>
        </div>

        <div class="pr-plot-area ${isScorePrimary ? "" : "is-mins-axis"}" dir="ltr" role="img" aria-label="نمودار ${primaryLabel} در ${built.subLabel}">
          <div class="pr-y-axis" aria-hidden="true">
            <span>${fmtPrimary(primaryMax)}</span>
            <span>${fmtPrimary(primaryMax / 2)}</span>
            <span>0</span>
          </div>

          <div class="pr-cols-frame">
            <div class="pr-gridlines" aria-hidden="true">
              <span class="pr-grid-line"></span>
              <span class="pr-grid-line"></span>
              <span class="pr-grid-line is-base"></span>
            </div>
            ${primaryAvg > 0 ? `
              <div class="pr-avg-line" style="bottom:${Math.min(94, (primaryAvg / primaryMax) * 92).toFixed(1)}%" aria-hidden="true"></div>
            ` : ""}

            <div class="pr-bars-grid" style="--pr-cols:${series.length};">
              ${series.map((d, i) => {
                const val = primaryVals[i];
                const hPct = val > 0 ? Math.max(5, Math.min(92, (val / primaryMax) * 92)) : 0;
                const isSel = i === activeIdx;
                return `
                  <button type="button" class="pr-col-btn ${isSel ? "is-selected" : ""} ${d.isCurrent ? "is-today" : ""}" data-select-day="${d.key}" aria-label="${escapeHtml(d.title)}: ${d.puzzles} امتیاز، ${formatStudyDuration(d.minutes)}">
                    <span class="pr-col-slot">
                      ${isSel && val > 0 ? `<span class="pr-val-chip"><bdi dir="ltr">${fmtPrimary(val)}</bdi></span>` : ""}
                      <span class="pr-bar ${primaryColorCls} ${val === 0 ? "is-zero" : ""}" style="height:${val === 0 ? 3 : hPct.toFixed(1)}%"></span>
                    </span>
                    <span class="pr-tick">${escapeHtml(d.tick)}</span>
                    <span class="pr-tick-sub">${escapeHtml(mode === "daily" && series.length > 10 && !d.isCurrent && i % 2 === 1 ? "" : d.tickSub)}</span>
                  </button>
                `;
              }).join("")}
            </div>
          </div>
        </div>

        <div class="pr-companion-row" dir="ltr">
          <div class="pr-companion-label" dir="rtl" title="${secondaryLabel}">
            <i class="pr-swatch ${secondaryColorCls}"></i>
            <span>${secondaryLabel}</span>
          </div>
          <div class="pr-companion-strip" dir="ltr" style="--pr-cols:${series.length};">
            ${series.map((d, i) => {
              const sVal = secondaryVals[i];
              const lvl = sVal <= 0 ? 0 : Math.min(4, Math.ceil((sVal / secondaryMax) * 4));
              const isSel = i === activeIdx;
              return `<button type="button" class="pr-comp-cell ${secondaryColorCls} lvl-${lvl} ${isSel ? "is-selected" : ""}" data-select-day="${d.key}" title="${escapeHtml(d.title)}: ${isScorePrimary ? formatStudyDuration(d.minutes) : `${d.puzzles} امتیاز`}" aria-label="${escapeHtml(d.title)}"></button>`;
            }).join("")}
          </div>
        </div>
      </div>

      ${activeItem ? `
        <div class="pr-inspector" id="jalaliInspector">
          <div class="pr-insp-head">
            <span class="pr-insp-badge ${activeItem.isCurrent ? "is-current" : ""}">${escapeHtml(activeItem.badge)}</span>
            <strong class="pr-insp-title">${escapeHtml(activeItem.title)}</strong>
          </div>
          <div class="pr-insp-grid">
            <div class="pr-insp-cell">
              <span class="pr-insp-val is-score"><bdi dir="ltr">${activeItem.puzzles}</bdi></span>
              <span class="pr-insp-lbl">امتیاز</span>
            </div>
            <div class="pr-insp-cell">
              <span class="pr-insp-val is-mins"><bdi dir="ltr">${formatStudyDuration(activeItem.minutes)}</bdi></span>
              <span class="pr-insp-lbl">زمان مطالعه</span>
            </div>
            <div class="pr-insp-cell">
              <span class="pr-insp-val"><bdi dir="ltr">${activeItem.questions}</bdi></span>
              <span class="pr-insp-lbl">تست</span>
            </div>
            <div class="pr-insp-cell">
              <span class="pr-insp-val"><bdi dir="ltr">${activeItem.lessons}</bdi></span>
              <span class="pr-insp-lbl">درس</span>
            </div>
          </div>
        </div>
      ` : ""}

      <div class="pr-range-footer">
        <div class="pr-foot-stat">
          <span class="pr-foot-lbl">جمع امتیاز (${series.length} ${unitLabel})</span>
          <span class="pr-foot-val"><bdi dir="ltr">${totalRangeScore}</bdi></span>
        </div>
        <span class="pr-foot-sep" aria-hidden="true"></span>
        <div class="pr-foot-stat">
          <span class="pr-foot-lbl">جمع زمان مطالعه</span>
          <span class="pr-foot-val"><bdi dir="ltr">${formatStudyDuration(totalRangeMins)}</bdi></span>
        </div>
        <span class="pr-foot-sep pr-hide-sm" aria-hidden="true"></span>
        <div class="pr-foot-stat pr-hide-sm">
          <span class="pr-foot-lbl">${unitLabel} فعال</span>
          <span class="pr-foot-val"><bdi dir="ltr">${activeDaysCount} / ${series.length}</bdi></span>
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
            <img class="prof-res-art" src="${r.art}" alt="" width="34" height="34" loading="lazy" decoding="async" />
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
  const todayScore = getTodayScore(p);
  const todayMins = getTodayMinutes(p);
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
      <div class="profile-hero-top">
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
        <div class="profile-hero-streak" title="روزهای پیوسته مطالعه">
          <img src="icons/sections/streak_pulse.svg?v=40" alt="" width="24" height="24" />
          <div class="profile-streak-copy">
            <span class="profile-streak-val"><bdi dir="ltr">${p.streak?.count || 0}</bdi></span>
            <span class="profile-streak-lbl">روز پیوسته</span>
          </div>
        </div>
      </div>

      <div class="profile-hero-kpis">
        <div class="hero-kpi">
          <img src="icons/sections/score_diamond.svg?v=41" alt="" width="28" height="28" />
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${todayScore}</bdi></div>
            <div class="hero-kpi-lbl">امتیاز امروز</div>
          </div>
        </div>
        <div class="hero-kpi">
          <img src="icons/sections/score_diamond.svg?v=41" alt="" width="28" height="28" />
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${p.puzzles || 0}</bdi></div>
            <div class="hero-kpi-lbl">امتیاز کل</div>
          </div>
        </div>
        <div class="hero-kpi">
          <span class="hero-kpi-ico" aria-hidden="true">${Ico("timer")}</span>
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${formatStudyDuration(todayMins)}</bdi></div>
            <div class="hero-kpi-lbl">مطالعه امروز</div>
          </div>
        </div>
        <div class="hero-kpi">
          <span class="hero-kpi-ico" aria-hidden="true">${Ico("timer")}</span>
          <div>
            <div class="hero-kpi-val"><bdi dir="ltr">${formatStudyDuration(p.totalMinutes || 0)}</bdi></div>
            <div class="hero-kpi-lbl">مطالعه کل</div>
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

  document.querySelectorAll("[data-chart-range]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.chartRange;
      state.profileChartRange = ["weekly", "monthly"].includes(next) ? next : "daily";
      state.profileSelectedDay = null;
      hooks.render(false, false);
    };
  });
  document.querySelectorAll("[data-chart-metric]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.chartMetric;
      state.profileChartMetric = next === "minutes" ? "minutes" : "score";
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
  });
}
