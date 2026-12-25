/* Settings: dedicated standalone grouped preference list (completely separate from Profile) */
import {
  ACTIVE_USER_KEY,
  APP_VERSION,
  BOOK_SIZE_KEY,
  DAILY_MINUTES_GOAL_KEY,
  DAILY_MINUTES_PRESETS,
  DAILY_SCORE_GOAL_KEY,
  DAILY_SCORE_PRESETS,
  THEME_KEY
} from "./constants.js";
import { hooks, state, syncMeta, ui } from "./state.js";
import { normalizeProfile, saveAndSync } from "./storage.js";
import { getSyncStatusSummary, pullAndMerge, pushProfileNow } from "./sync.js";
import { Ico, escapeHtml, formatStudyDuration, showToast, todayKey } from "./utils.js";
import { attachHoldConfirm, setButtonMorph, transitionThemeCircular } from "./motion.js";
import { checkForAppUpdate } from "./updater.js";
import { bindOfflineControls, refreshOfflinePackUI } from "./offline.js";
import { performLogout, triggerInstallPrompt } from "./modals.js";

export function renderSettingsView() {
  const p = state.profile;
  const isDark = document.body.classList.contains("theme-dark");
  const syncText = getSyncStatusSummary();
  const fontLabel = state.bookSize === "14.5px" ? "کوچک" : (state.bookSize === "19px" ? "درشت" : "عادی");

  return `
    <div class="breadcrumb-row">
      <button type="button" class="crumb-btn" id="btnGoHub">صفحه اصلی</button>
      <span>/</span>
      <span class="crumb-current">تنظیمات</span>
    </div>

    <div class="view-header-bar">
      <div class="view-header-start">
        <button type="button" class="btn btn-sm" id="btnGoHubTop">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("arrowRight")}</span>
          <span>بازگشت</span>
        </button>
        <h1 class="view-title">تنظیمات</h1>
      </div>
    </div>

    <div class="settings-sheet-wrap">
      <!-- Group 1: Appearance & Reading (with live inline values) -->
      <section class="settings-group" aria-labelledby="sgAppear">
        <h2 class="settings-group-label" id="sgAppear">ظاهر و خوانایی</h2>
        <div class="settings-list">
          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("palette")}</span>
              <div>
                <div class="settings-row-title-row">
                  <span class="settings-row-title">پوسته برنامه</span>
                  <span class="settings-val-pill">${isDark ? "شب" : "روشن"}</span>
                </div>
              </div>
            </div>
            <div class="segmented-ctrl" role="group" aria-label="انتخاب پوسته">
              <button type="button" class="seg-btn ${!isDark ? "active" : ""}" id="setThemeLight" data-settings-theme="light">روشن</button>
              <button type="button" class="seg-btn ${isDark ? "active" : ""}" id="setThemeDark" data-settings-theme="dark">شب</button>
            </div>
          </div>

          <div class="settings-row settings-row-stack">
            <div class="settings-row-top">
              <div class="settings-row-info">
                <span class="settings-row-ico" aria-hidden="true">${Ico("learning")}</span>
                <div>
                  <div class="settings-row-title-row">
                    <span class="settings-row-title">اندازه متن مطالعه</span>
                    <span class="settings-val-pill">${fontLabel} · <bdi dir="ltr">${escapeHtml(state.bookSize)}</bdi></span>
                  </div>
                </div>
              </div>
              <div class="segmented-ctrl" role="group" aria-label="انتخاب اندازه متن">
                <button type="button" class="seg-btn ${state.bookSize === "14.5px" ? "active" : ""}" data-settings-font="14.5px">کوچک</button>
                <button type="button" class="seg-btn ${state.bookSize === "16.5px" ? "active" : ""}" data-settings-font="16.5px">عادی</button>
                <button type="button" class="seg-btn ${state.bookSize === "19px" ? "active" : ""}" data-settings-font="19px">درشت</button>
              </div>
            </div>
            <div class="settings-font-sample">معاینه دقیق بالینی پایه تشخیص است.</div>
          </div>
        </div>
      </section>

      <!-- Group 2: Daily Goals -->
      <section class="settings-group" aria-labelledby="sgGoals">
        <h2 class="settings-group-label" id="sgGoals">اهداف روزانه</h2>
        <div class="settings-list">
          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("pulseDoc")}</span>
              <div>
                <div class="settings-row-title-row">
                  <span class="settings-row-title">امتیاز روزانه</span>
                  <span class="settings-val-pill"><bdi dir="ltr">${state.dailyScoreGoal}</bdi></span>
                </div>
              </div>
            </div>
            <div class="segmented-ctrl" role="group" aria-label="انتخاب هدف امتیاز روزانه">
              ${DAILY_SCORE_PRESETS.map((v) => `
                <button type="button" class="seg-btn ${state.dailyScoreGoal === v ? "active" : ""}" data-settings-score-goal="${v}"><bdi dir="ltr">${v}</bdi></button>
              `).join("")}
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("timer")}</span>
              <div>
                <div class="settings-row-title-row">
                  <span class="settings-row-title">ساعت مطالعه روزانه</span>
                  <span class="settings-val-pill"><bdi dir="ltr">${formatStudyDuration(state.dailyMinutesGoal)}</bdi></span>
                </div>
              </div>
            </div>
            <div class="segmented-ctrl" role="group" aria-label="انتخاب هدف ساعت مطالعه روزانه">
              ${DAILY_MINUTES_PRESETS.map((v) => `
                <button type="button" class="seg-btn ${state.dailyMinutesGoal === v ? "active" : ""}" data-settings-min-goal="${v}"><bdi dir="ltr">${formatStudyDuration(v)}</bdi></button>
              `).join("")}
            </div>
          </div>
        </div>
      </section>

      <!-- Group 3: Offline Study Pack -->
      <section class="settings-group" aria-labelledby="sgOffline">
        <h2 class="settings-group-label" id="sgOffline">مطالعه آفلاین</h2>
        <div class="settings-list">
          <div class="offline-pack-box settings-offline-flat" id="offlinePackBox">
            <div class="offline-pack-head">
              <span class="offline-pack-title">
                <span class="ico-slot-xs" aria-hidden="true">${Ico("download")}</span>
                <span>بسته آفلاین کامل</span>
              </span>
              <span class="offline-pack-badge" id="offlinePackBadge">در حال بررسی...</span>
            </div>
            <div class="offline-pack-status" id="offlinePackStatus"></div>
            <div class="offline-progress-wrap" id="offlineProgressWrap" hidden>
              <div class="offline-progress-track">
                <div class="offline-progress-bar" id="offlineProgressBar"></div>
              </div>
              <div class="offline-progress-row">
                <span class="offline-progress-label" id="offlineProgressLabel"></span>
                <button type="button" class="btn btn-sm offline-cancel-btn" id="btnOfflineCancel" hidden>لغو</button>
              </div>
            </div>
            <div class="offline-pack-actions">
              <button type="button" class="btn btn-sm btn-primary" id="btnOfflineFull">کامل با تصاویر</button>
              <button type="button" class="btn btn-sm" id="btnOfflineText">متن و تست</button>
              <button type="button" class="btn btn-sm btn-danger-ghost" id="btnOfflineClear" hidden>پاک‌کردن کش</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Group 3: App, Updates & Backup -->
      <section class="settings-group" aria-labelledby="sgSystem">
        <h2 class="settings-group-label" id="sgSystem">بروزرسانی و داده</h2>
        <div class="settings-list">
          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("refresh")}</span>
              <div>
                <div class="settings-row-title-row">
                  <span class="settings-row-title">نسخه برنامه</span>
                  <span class="settings-val-pill"><bdi dir="ltr" id="modalAppVersion">${APP_VERSION}</bdi></span>
                </div>
              </div>
            </div>
            <button type="button" class="btn btn-sm" id="btnCheckUpdate">بررسی</button>
          </div>

          ${ui.deferredInstallPrompt ? `
            <div class="settings-row">
              <div class="settings-row-info">
                <span class="settings-row-ico" aria-hidden="true">${Ico("install")}</span>
                <div>
                  <div class="settings-row-title">نصب وب‌اپ Scrub</div>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-amber" id="btnInstallFromSettings">نصب ‹</button>
            </div>
          ` : ""}

          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("archive")}</span>
              <div>
                <div class="settings-row-title">فایل پشتیبان محلی</div>
              </div>
            </div>
            <div class="settings-inline-actions">
              <button type="button" class="btn btn-sm" id="btnExportBackup">دانلود</button>
              <label class="btn btn-sm" style="cursor:pointer;">
                <span>بازیابی ‹</span>
                <input type="file" id="inputImportBackup" accept=".json" hidden />
              </label>
            </div>
          </div>
        </div>
      </section>

      <!-- Group 4: Account & Sync -->
      <section class="settings-group" aria-labelledby="sgAccount">
        <h2 class="settings-group-label" id="sgAccount">حساب و همگام‌سازی</h2>
        <div class="settings-list">
          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico" aria-hidden="true">${Ico("syncCloud")}</span>
              <div>
                <div class="settings-row-title-row">
                  <span class="settings-row-title"><bdi dir="ltr" class="code-mono">${escapeHtml(p.code)}</bdi></span>
                  <span class="settings-val-pill ${syncMeta.isOffline ? "is-warn" : (syncMeta.state === "synced" ? "is-ok" : "")}">${syncMeta.isOffline ? "آفلاین" : (syncMeta.state === "synced" ? "همگام" : "محلی")}</span>
                </div>
                <div class="settings-row-desc"><span class="sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}" aria-hidden="true"></span> ${syncText}</div>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="btnSyncNow">
              <span data-morph-lbl>همگام‌سازی</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Group 5: Separated Destructive Zone (no misleading arrows) -->
      <section class="settings-group settings-danger-zone" aria-labelledby="sgDanger">
        <h2 class="settings-group-label is-danger" id="sgDanger">منطقه حساس</h2>
        <div class="settings-list settings-list-danger">
          <div class="settings-row">
            <div class="settings-row-info">
              <span class="settings-row-ico is-danger" aria-hidden="true">${Ico("signOut")}</span>
              <div>
                <div class="settings-row-title is-danger">خروج از حساب</div>
                <div class="settings-row-desc">برای خروج دکمه را نگه دارید</div>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-danger-ghost" id="btnLogout">خروج</button>
          </div>
        </div>
      </section>
    </div>
  `;
}

export function bindSettingsViewEvents() {
  ["btnGoHub", "btnGoHubTop"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => { state.view = "hub"; hooks.render(true, true); };
  });

  document.querySelectorAll("[data-settings-theme]").forEach((btn) => {
    btn.onclick = () => {
      const isDark = btn.dataset.settingsTheme === "dark";
      const run = () => {
        document.documentElement.classList.add("theme-switching");
        document.body.classList.toggle("theme-dark", isDark);
        document.documentElement.classList.toggle("theme-dark-boot", isDark);
        localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute("content", isDark ? "#151514" : "#f6f4ef");
        const metaIosBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
        if (metaIosBar) metaIosBar.setAttribute("content", isDark ? "black" : "default");
        hooks.updateChrome();
        hooks.render(false, false);
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching")));
      };
      transitionThemeCircular(btn, run);
    };
  });

  document.querySelectorAll("[data-settings-font]").forEach((btn) => {
    btn.onclick = () => {
      const sz = btn.dataset.settingsFont;
      state.bookSize = sz;
      localStorage.setItem(BOOK_SIZE_KEY, sz);
      document.documentElement.style.setProperty("--book-size", sz);
      hooks.render(false, false);
    };
  });

  document.querySelectorAll("[data-settings-score-goal]").forEach((btn) => {
    btn.onclick = () => {
      const val = Number(btn.dataset.settingsScoreGoal);
      if (!DAILY_SCORE_PRESETS.includes(val)) return;
      state.dailyScoreGoal = val;
      try { localStorage.setItem(DAILY_SCORE_GOAL_KEY, String(val)); } catch (_) {}
      hooks.render(false, false);
    };
  });

  document.querySelectorAll("[data-settings-min-goal]").forEach((btn) => {
    btn.onclick = () => {
      const val = Number(btn.dataset.settingsMinGoal);
      if (!DAILY_MINUTES_PRESETS.includes(val)) return;
      state.dailyMinutesGoal = val;
      try { localStorage.setItem(DAILY_MINUTES_GOAL_KEY, String(val)); } catch (_) {}
      hooks.render(false, false);
    };
  });

  bindOfflineControls();
  refreshOfflinePackUI();

  const btnCheckUpdate = document.getElementById("btnCheckUpdate");
  if (btnCheckUpdate) {
    btnCheckUpdate.onclick = async () => {
      btnCheckUpdate.disabled = true;
      try { await checkForAppUpdate(true); }
      finally { btnCheckUpdate.disabled = false; }
    };
  }

  const btnInst = document.getElementById("btnInstallFromSettings");
  if (btnInst) btnInst.onclick = triggerInstallPrompt;

  const btnExport = document.getElementById("btnExportBackup");
  if (btnExport) {
    btnExport.onclick = () => {
      const blob = new Blob([JSON.stringify(state.profile, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `elitemd_${state.profile.code}_${todayKey()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("فایل بکاپ دانلود شد");
    };
  }

  const inpImport = document.getElementById("inputImportBackup");
  if (inpImport) {
    inpImport.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const targetCode = parsed.code || state.userCode;
        state.userCode = targetCode;
        state.isAuthenticated = true;
        localStorage.setItem(ACTIVE_USER_KEY, targetCode);
        state.profile = normalizeProfile(parsed, targetCode);
        await saveAndSync(state.profile, true);
        showToast("بکاپ بازیابی شد");
        hooks.render(true, true);
      } catch (_) {
        showToast("فایل بکاپ نامعتبر است");
      }
    };
  }

  const btnSync = document.getElementById("btnSyncNow");
  if (btnSync) {
    btnSync.onclick = async () => {
      setButtonMorph(btnSync, "loading", "در حال همگام‌سازی...");
      if (syncMeta.pushDirty) await pushProfileNow(false);
      await pullAndMerge(true, false);
      setButtonMorph(btnSync, "done", "همگام شد ✓");
      setTimeout(() => hooks.render(false, false), 420);
    };
  }

  const btnOut = document.getElementById("btnLogout");
  if (btnOut) attachHoldConfirm(btnOut, () => performLogout(), 800, "برای خروج دکمه را نگه دارید");
}
