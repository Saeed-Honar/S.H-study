/* Profile: user panel, stats, theme/font controls & backup actions */
import { BOOK_SIZE_KEY } from "./constants.js";
import { hooks, state, syncMeta, ui } from "./state.js";
import { pullAndMerge, pushProfileNow } from "./sync.js";
import { Ico, escapeHtml } from "./utils.js";
import { openSettingsModal, performLogout, syncSettingsUI, triggerInstallPrompt } from "./modals.js";
import { attachHoldConfirm, setButtonMorph } from "./motion.js";

/* 2c. User Panel & Settings View (replaces top-bar gear button) */
export function renderProfileView() {
  const p = state.profile;
  const isDark = document.body.classList.contains("theme-dark");
  const doneCnt = Object.keys(p.completed || {}).length;
  const savedCnt = Object.keys(p.savedChunks || {}).length + Object.keys(p.savedQuestions || {}).length;
  const syncText = syncMeta.state === "synced"
    ? "همگام با سرور"
    : (syncMeta.state === "syncing" ? "در حال ذخیره" : (syncMeta.state === "error" ? "خطای اتصال" : "ذخیره محلی"));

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

    <div class="profile-panel-grid">
      <section class="profile-card">
        <div class="profile-card-head">
          <h2 class="profile-card-title">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("profile")}</span>
            <span>حساب و همگام‌سازی</span>
          </h2>
          <span class="pill-sm"><span class="sync-dot-inline ${syncMeta.state}" aria-hidden="true"></span> ${syncText}</span>
        </div>

        <div class="profile-stats-grid">
          <div class="profile-stat-box">
            <img class="badge-art-img-lg" src="icons/sections/score_diamond.svg" alt="" width="30" height="30" />
            <span class="profile-stat-val"><bdi dir="ltr">${p.puzzles || 0}</bdi></span>
            <span class="profile-stat-lbl">امتیاز کل</span>
          </div>
          <div class="profile-stat-box">
            <img class="badge-art-img-lg" src="icons/sections/streak_pulse.svg" alt="" width="30" height="30" />
            <span class="profile-stat-val"><bdi dir="ltr">${p.streak?.count || 0}</bdi></span>
            <span class="profile-stat-lbl">روز پیوسته</span>
          </div>
          <div class="profile-stat-box">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("timer")}</span>
            <span class="profile-stat-val"><bdi dir="ltr">${p.totalMinutes || 0}min</bdi></span>
            <span class="profile-stat-lbl">زمان مطالعه</span>
          </div>
        </div>

        <div class="level-box settings-kv">
          <div><span class="kv-k">نام کاربری</span><bdi dir="ltr">${escapeHtml(p.code)}</bdi></div>
          <div><span class="kv-k">مباحث تکمیل‌شده</span><bdi dir="ltr">${doneCnt}</bdi></div>
          <div><span class="kv-k">هایلایت و نشان‌دار</span><bdi dir="ltr">${savedCnt}</bdi></div>
        </div>

        <div class="settings-btn-row" style="margin-top:12px;">
          <button type="button" class="btn btn-primary" id="btnProfSync">
            <span class="ico-slot-xs" aria-hidden="true">${Ico("syncCloud")}</span>
            <span>همگام‌سازی</span>
          </button>
          <button type="button" class="btn btn-danger-ghost" id="btnProfLogout">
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
              <span>نصب وب‌اپ Elite MD</span>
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
