/* Profile: user panel, daily-reset metrics, creative Jalali (Shamsi) pulse chart & backup actions */
import { BOOK_SIZE_KEY, DAILY_MINUTES_GOAL, DAILY_SCORE_GOAL } from "./constants.js";
import { hooks, state, syncMeta, ui } from "./state.js";
import { getSyncStatusSummary, pullAndMerge, pushProfileNow } from "./sync.js";
import {
  Ico,
  dateKeyFromOffset,
  escapeHtml,
  getDayLog,
  getTodayMinutes,
  getTodayScore,
  toJalaliParts,
  todayKey
} from "./utils.js";
import { openSettingsModal, performLogout, syncSettingsUI, triggerInstallPrompt } from "./modals.js";
import { attachHoldConfirm, setButtonMorph } from "./motion.js";

function buildJalaliSeries(profile, days = 14) {
  const list = [];
  for (let ago = days - 1; ago >= 0; ago--) {
    const key = dateKeyFromOffset(ago);
    const j = toJalaliParts(key);
    const log = getDayLog(profile, key);
    list.push({ key, ...j, ...log, isToday: ago === 0 });
  }
  return list;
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
          <span class="pulse-ring-cap">هدف امروز</span>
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
        <div class="pulse-reset-hint">امتیاز و زمان مطالعه هر شب ساعت ۰۰:۰۰ به شکل خودکار ریست می‌شوند و سوابق در نمودار شمسی می‌مانند.</div>
      </div>
    </div>
  `;
}

function buildJalaliChartCard(profile) {
  const range = state.profileChartRange === 30 ? 30 : 14;
  const series = buildJalaliSeries(profile, range);
  const todayK = todayKey();
  const activeKey = series.some((d) => d.key === state.profileSelectedDay) ? state.profileSelectedDay : todayK;
  const activeDay = series.find((d) => d.key === activeKey) || series[series.length - 1];

  const todayScore = getTodayScore(profile);
  const todayMins = getTodayMinutes(profile);

  const maxScore = Math.max(DAILY_SCORE_GOAL, ...series.map((d) => d.puzzles), 20);
  const maxMins = Math.max(DAILY_MINUTES_GOAL, ...series.map((d) => d.minutes), 15);
  const totalRangeScore = series.reduce((s, d) => s + d.puzzles, 0);
  const totalRangeMins = series.reduce((s, d) => s + d.minutes, 0);
  const activeDays = series.filter((d) => d.puzzles > 0 || d.minutes > 0 || d.questions > 0 || d.lessons > 0).length;
  const peakDay = series.reduce((best, d) => ((d.puzzles + d.minutes) > (best.puzzles + best.minutes) ? d : best), series[0]);

  const monthNames = Array.from(new Set(series.map((d) => `${d.monthName} ${d.year}`)));
  const monthBadge = monthNames.join(" – ");

  // SVG layout (RTL-friendly chronological flow: oldest on RIGHT, today on LEFT? Standard chart time axis goes left->right or right->left; in RTL Persian charts right->left feels super native, OR left->right with clear labels — let's use left->right with explicit Shamsi day ticks and scroll-end aligned to today on right!)
  const colW = range === 30 ? 22 : 34;
  const padX = 18;
  const padTop = 18;
  const plotH = 128;
  const padBot = 36;
  const svgW = padX * 2 + series.length * colW;
  const svgH = padTop + plotH + padBot;

  const yScore = (v) => padTop + plotH - (v / maxScore) * plotH;
  const yMins = (v) => padTop + plotH - (v / maxMins) * plotH;

  const linePts = series.map((d, i) => {
    const cx = padX + i * colW + colW / 2;
    const cy = yMins(d.minutes);
    return `${cx.toFixed(1)},${cy.toFixed(1)}`;
  });

  // Smooth monotone-ish quadratic spline path for study minutes ECG/pulse curve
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

  const barW = range === 30 ? 9 : 14;
  const showEvery = range === 30 ? 5 : 2;

  return `
    <section class="profile-card jalali-card" data-no-tab-swipe>
      <div class="profile-card-head jalali-card-head">
        <div>
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("pulseDoc")}</span>
            <span>نبض مطالعه (تقویم شمسی)</span>
          </h2>
          <div class="jalali-month-sub">${escapeHtml(monthBadge)}</div>
        </div>
        <div class="segmented-ctrl jalali-range-ctrl" role="group" aria-label="بازه نمودار">
          <button type="button" class="seg-btn ${range === 14 ? "active" : ""}" data-chart-range="14">۱۴ روز</button>
          <button type="button" class="seg-btn ${range === 30 ? "active" : ""}" data-chart-range="30">۳۰ روز</button>
        </div>
      </div>

      ${buildDualPulseRingsHtml(todayScore, todayMins)}

      <div class="jalali-chart-legend">
        <span class="jleg"><i class="jleg-bar"></i> امتیاز روزانه</span>
        <span class="jleg"><i class="jleg-line"></i> خط زمان مطالعه (دقیقه)</span>
      </div>

      <div class="jalali-chart-scroll" id="jalaliChartScroll">
        <svg class="jalali-chart-svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" role="img" aria-label="نمودار روزانه امتیاز و زمان مطالعه بر اساس تاریخ شمسی">
          <line class="jc-grid-line" x1="${padX}" y1="${padTop}" x2="${svgW - padX}" y2="${padTop}" />
          <line class="jc-grid-line" x1="${padX}" y1="${padTop + plotH / 2}" x2="${svgW - padX}" y2="${padTop + plotH / 2}" />
          <line class="jc-axis-line" x1="${padX}" y1="${padTop + plotH}" x2="${svgW - padX}" y2="${padTop + plotH}" />

          ${series.map((d, i) => {
            const cx = padX + i * colW + colW / 2;
            const bTop = yScore(d.puzzles);
            const bH = Math.max(d.puzzles > 0 ? 5 : 2, padTop + plotH - bTop);
            const isSel = d.key === activeKey;
            const showTick = d.isToday || i === 0 || i % showEvery === 0;
            return `
              <g class="jc-col ${isSel ? "is-selected" : ""} ${d.isToday ? "is-today" : ""}" data-select-day="${d.key}" tabindex="0" role="button" aria-label="${escapeHtml(d.fullLabel)}: ${d.puzzles} امتیاز، ${d.minutes} دقیقه">
                <rect class="jc-hit" x="${(padX + i * colW).toFixed(1)}" y="0" width="${colW}" height="${svgH}" rx="6" />
                <rect class="jc-bar ${d.puzzles === 0 ? "is-zero" : ""}" x="${(cx - barW / 2).toFixed(1)}" y="${bTop.toFixed(1)}" width="${barW}" height="${bH.toFixed(1)}" rx="${(barW / 2).toFixed(1)}" />
                ${showTick ? `<text class="jc-tick" x="${cx.toFixed(1)}" y="${padTop + plotH + 17}" text-anchor="middle">${d.day}</text>` : ""}
                ${d.isToday ? `<text class="jc-tick-sub" x="${cx.toFixed(1)}" y="${padTop + plotH + 30}" text-anchor="middle">امروز</text>` : (showTick && range === 14 ? `<text class="jc-tick-sub" x="${cx.toFixed(1)}" y="${padTop + plotH + 30}" text-anchor="middle">${escapeHtml(d.weekdayShort)}</text>` : "")}
              </g>
            `;
          }).join("")}

          <path class="jc-mins-line" d="${pulsePath}" fill="none" />
          ${series.map((d, i) => {
            const cx = padX + i * colW + colW / 2;
            const cy = yMins(d.minutes);
            const isSel = d.key === activeKey;
            return `<circle class="jc-mins-dot ${isSel ? "is-selected" : ""} ${d.minutes === 0 ? "is-zero" : ""}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isSel ? 4.8 : (range === 30 ? 2.4 : 3.2)}" />`;
          }).join("")}
        </svg>
      </div>

      <div class="jalali-inspector" id="jalaliInspector">
        <div class="jalali-insp-date">
          <span class="jalali-insp-badge">${activeDay.isToday ? "امروز" : "روز انتخاب‌شده"}</span>
          <strong>${escapeHtml(activeDay.fullLabel)}</strong>
        </div>
        <div class="jalali-insp-metrics">
          <span class="jmet is-score"><bdi dir="ltr">${activeDay.puzzles}</bdi> امتیاز</span>
          <span class="jmet is-mins"><bdi dir="ltr">${activeDay.minutes} min</bdi> مطالعه</span>
          <span class="jmet"><bdi dir="ltr">${activeDay.questions}</bdi> تست</span>
          <span class="jmet"><bdi dir="ltr">${activeDay.lessons}</bdi> درس</span>
        </div>
      </div>

      <div class="jalali-rhythm-strip" aria-label="الگوی حضور روزانه">
        ${series.map((d) => {
          const load = d.puzzles + d.minutes * 2;
          const lvl = load === 0 ? 0 : (load < 35 ? 1 : (load < 90 ? 2 : (load < 160 ? 3 : 4)));
          return `<button type="button" class="rhythm-cell lvl-${lvl} ${d.key === activeKey ? "is-selected" : ""}" data-select-day="${d.key}" title="${escapeHtml(d.shortLabel)}: ${d.puzzles} امتیاز · ${d.minutes}min" aria-label="${escapeHtml(d.shortLabel)}"></button>`;
        }).join("")}
      </div>

      <div class="jalali-summary-grid">
        <div class="jsum-box">
          <span class="jsum-val"><bdi dir="ltr">${totalRangeScore}</bdi></span>
          <span class="jsum-lbl">امتیاز ${range} روز</span>
        </div>
        <div class="jsum-box">
          <span class="jsum-val"><bdi dir="ltr">${totalRangeMins}min</bdi></span>
          <span class="jsum-lbl">مطالعه ${range} روز</span>
        </div>
        <div class="jsum-box">
          <span class="jsum-val"><bdi dir="ltr">${activeDays}/${range}</bdi></span>
          <span class="jsum-lbl">روزهای فعال</span>
        </div>
        <div class="jsum-box">
          <span class="jsum-val">${(peakDay.puzzles + peakDay.minutes) > 0 ? escapeHtml(peakDay.shortLabel) : "—"}</span>
          <span class="jsum-lbl">اوج عملکرد</span>
        </div>
      </div>
    </section>
  `;
}

/* 2c. User Panel & Settings View */
export function renderProfileView() {
  const p = state.profile;
  const isDark = document.body.classList.contains("theme-dark");
  const doneCnt = Object.keys(p.completed || {}).length;
  const savedCnt = Object.keys(p.savedChunks || {}).length + Object.keys(p.savedQuestions || {}).length;
  const syncText = getSyncStatusSummary();
  const todayScore = getTodayScore(p);
  const todayMins = getTodayMinutes(p);

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <span class="crumb-current">پنل کاربری</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnGoHubTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title">پنل کاربری</h1>
      </div>
      <button type="button" class="btn btn-sm" id="btnProfileSettingsModal" title="تنظیمات تکمیلی">
        <span class="ico-slot-xs" aria-hidden="true">${Ico("settings")}</span>
        <span>پنجره تنظیمات</span>
      </button>
    </div>

    ${buildJalaliChartCard(p)}

    <div class="profile-panel-grid" style="margin-top:14px;">
      <section class="profile-card">
        <div class="profile-card-head">
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("profile")}</span>
            <span>حساب و همگام‌سازی</span>
          </h2>
          <span class="pill-sm"><span class="sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}" aria-hidden="true"></span> ${syncText}</span>
        </div>

        <div class="profile-stats-grid">
          <div class="profile-stat-box">
            <img class="badge-art-img-lg" src="icons/sections/score_diamond.svg?v=40" alt="" width="30" height="30" />
            <span class="profile-stat-val"><bdi dir="ltr">${todayScore}</bdi></span>
            <span class="profile-stat-lbl">امتیاز امروز</span>
          </div>
          <div class="profile-stat-box">
            <img class="badge-art-img-lg" src="icons/sections/streak_pulse.svg?v=40" alt="" width="30" height="30" />
            <span class="profile-stat-val"><bdi dir="ltr">${p.streak?.count || 0}</bdi></span>
            <span class="profile-stat-lbl">روز پیوسته</span>
          </div>
          <div class="profile-stat-box">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("timer")}</span>
            <span class="profile-stat-val"><bdi dir="ltr">${todayMins}min</bdi></span>
            <span class="profile-stat-lbl">مطالعه امروز</span>
          </div>
        </div>

        <div class="level-box settings-kv">
          <div><span class="kv-k">نام کاربری</span><bdi dir="ltr" class="code-mono">${escapeHtml(p.code)}</bdi></div>
          <div><span class="kv-k">امتیاز کل</span><bdi dir="ltr">${p.puzzles || 0}</bdi></div>
          <div><span class="kv-k">زمان مطالعه کل</span><bdi dir="ltr">${p.totalMinutes || 0}min</bdi></div>
          <div><span class="kv-k">مباحث تکمیل‌شده</span><bdi dir="ltr">${doneCnt}</bdi></div>
          <div><span class="kv-k">ذخیره‌های Bank</span><bdi dir="ltr">${savedCnt}</bdi></div>
        </div>

        <div class="settings-btn-row" style="margin-top:12px;">
          <button type="button" class="btn btn-primary" id="btnProfSync">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("syncCloud")}</span>
            <span>همگام‌سازی</span>
          </button>
          <button type="button" class="btn btn-danger-ghost" id="btnProfLogout" style="margin-inline-start:auto;">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("signOut")}</span>
            <span>خروج</span>
          </button>
        </div>
      </section>

      <section class="profile-card">
        <div class="profile-card-head">
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("palette")}</span>
            <span>ظاهر، فونت و پشتیبان‌گیری</span>
          </h2>
        </div>

        <div class="setting-row">
          <span class="setting-label">پوسته</span>
          <div class="segmented-ctrl" role="group" aria-label="انتخاب پوسته">
            <button type="button" class="seg-btn ${!isDark ? "active" : ""}" data-prof-theme="light">روشن (کاغذی)</button>
            <button type="button" class="seg-btn ${isDark ? "active" : ""}" data-prof-theme="dark">شب (گرافیت)</button>
          </div>
        </div>

        <div class="setting-row" style="margin-top:12px;">
          <span class="setting-label">اندازه متن مطالعه</span>
          <div class="segmented-ctrl" role="group" aria-label="انتخاب اندازه متن">
            <button type="button" class="seg-btn ${state.bookSize === "14.5px" ? "active" : ""}" data-prof-size="14.5px">کوچک</button>
            <button type="button" class="seg-btn ${state.bookSize === "16.5px" ? "active" : ""}" data-prof-size="16.5px">عادی</button>
            <button type="button" class="seg-btn ${state.bookSize === "19px" ? "active" : ""}" data-prof-size="19px">درشت</button>
          </div>
        </div>

        <div class="font-size-preview" id="profFontSizePreview">
          نمونه متن مطالعه: معاینه دقیق بالینی پایه تشخیص است.
        </div>

        <div class="settings-tools-grid" style="margin-top:14px;">
          ${ui.deferredInstallPrompt ? `
            <button type="button" class="btn btn-amber" id="btnProfInstall" style="grid-column:1 / -1;">
              <span class="ico-slot-xs" aria-hidden="true">${Ico("install")}</span>
              <span>نصب وب‌اپ Scrub</span>
            </button>
          ` : ""}
          <button type="button" class="btn" id="btnProfExport">دانلود بکاپ</button>
          <label class="btn" style="cursor:pointer;">
            بازیابی بکاپ
            <input type="file" id="inputProfImport" accept=".json" hidden />
          </label>
        </div>
      </section>
    </div>
  `;
}


export function bindProfileViewEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });
  const openModalBtn = document.getElementById("btnProfileSettingsModal");
  if (openModalBtn) openModalBtn.onclick = openSettingsModal;

  // Scroll chart container to the newest (today) end on initial render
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
      state.profileChartRange = Number(btn.dataset.chartRange) === 30 ? 30 : 14;
      hooks.render(false, false);
    };
  });
  document.querySelectorAll("[data-select-day]").forEach((el) => {
    const pick = () => {
      state.profileSelectedDay = el.dataset.selectDay;
      hooks.render(false, false);
    };
    el.onclick = pick;
    if (el.tagName !== "BUTTON") {
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      };
    }
  });

  const btnSync = document.getElementById("btnProfSync");
  if (btnSync) {
    btnSync.onclick = async () => {
      setButtonMorph(btnSync, "loading", "در حال همگام‌سازی...");
      if (syncMeta.pushDirty) await pushProfileNow(false);
      await pullAndMerge(true, false);
      setButtonMorph(btnSync, "done", "همگام شد ✓");
      setTimeout(() => hooks.render(false, false), 420);
    };
  }
  const btnOut = document.getElementById("btnProfLogout");
  if (btnOut) {
    attachHoldConfirm(btnOut, () => performLogout(), 800, "برای خروج دکمه را نگه دارید");
  }

  document.querySelectorAll("[data-prof-theme]").forEach((b) => {
    b.onclick = () => {
      const target = b.dataset.profTheme === "dark" ? document.getElementById("setThemeDark") : document.getElementById("setThemeLight");
      if (target) target.click();
      hooks.render(false, false);
    };
  });
  document.querySelectorAll("[data-prof-size]").forEach((b) => {
    b.onclick = () => {
      const sz = b.dataset.profSize;
      state.bookSize = sz;
      localStorage.setItem(BOOK_SIZE_KEY, sz);
      document.documentElement.style.setProperty("--book-size", sz);
      syncSettingsUI();
      hooks.render(false, false);
    };
  });
  const btnExp = document.getElementById("btnProfExport");
  if (btnExp) btnExp.onclick = () => document.getElementById("btnExportBackup").click();
  const inpImp = document.getElementById("inputProfImport");
  if (inpImp) {
    inpImp.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const hiddenImp = document.getElementById("inputImportBackup");
      if (hiddenImp) {
        const dt = new DataTransfer();
        dt.items.add(file);
        hiddenImp.files = dt.files;
        hiddenImp.dispatchEvent(new Event("change"));
      }
    };
  }
  const btnInst = document.getElementById("btnProfInstall");
  if (btnInst) btnInst.onclick = triggerInstallPrompt;
}
