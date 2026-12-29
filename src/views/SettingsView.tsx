import { useState } from "react";
import {
  ACTIVE_USER_KEY,
  APP_VERSION,
  BOOK_SIZE_KEY,
  DAILY_MINUTES_GOAL_KEY,
  DAILY_MINUTES_PRESETS,
  DAILY_SCORE_GOAL_KEY,
  DAILY_SCORE_PRESETS,
  THEME_KEY
} from "../core/constants";
import { transitionThemeCircular } from "../core/motion";
import { hooks, modalState, notify, state, syncMeta, ui } from "../core/store";
import { saveAndSync } from "../core/storage";
import { cancelAutoRetry, getSyncStatusSummary, pullAndMerge, pushProfileNow } from "../core/sync";
import { checkForAppUpdate } from "../core/updater";
import { formatStudyDuration, showToast } from "../core/utils";
import { Icon } from "../components/Icon";

export default function SettingsView() {
  const p = state.profile;
  const [nameInput, setNameInput] = useState(p?.displayName || p?.code || "");
  const isDark = ui.theme === "dark";
  const fontLabel =
    state.bookSize === "14.5px" ? "کوچک" : state.bookSize === "19px" ? "درشت" : "عادی";

  const applyTheme = (mode: "light" | "dark", originEl: HTMLElement | null) => {
    const run = () => {
      const dark = mode === "dark";
      ui.theme = mode;
      document.body.classList.toggle("theme-dark", dark);
      document.documentElement.classList.toggle("theme-dark-boot", dark);
      localStorage.setItem(THEME_KEY, mode);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151514" : "#f6f4ef");
      document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute("content", dark ? "black" : "default");
      notify();
    };
    transitionThemeCircular(originEl, run);
  };

  const applyFont = (sz: string) => {
    state.bookSize = sz;
    localStorage.setItem(BOOK_SIZE_KEY, sz);
    document.documentElement.style.setProperty("--book-size", sz);
    notify();
  };

  const saveDisplayName = () => {
    if (!state.profile) return;
    const clean = nameInput.trim();
    if (!clean) return;
    state.profile.displayName = clean;
    void saveAndSync(state.profile);
    showToast("نام نمایشی ذخیره شد");
    notify();
  };

  const logout = () => {
    localStorage.removeItem(ACTIVE_USER_KEY);
    cancelAutoRetry();
    syncMeta.lastKnownRemoteUpdatedAt = "";
    state.isAuthenticated = false;
    state.authError = "";
    state.authMode = "login";
    state.openParts.clear();
    state.expandedUnitId = null;
    state.activeChapter = null;
    state.timerSecondsBuf = 0;
    state.view = "login";
    hooks.render(true, true);
  };

  return (
    <>
      <div className="breadcrumb-row">
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.view = "hub";
            hooks.render(true, true);
          }}
        >
          صفحه اصلی
        </button>
        <span>/</span>
        <span className="crumb-current">تنظیمات</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.view = "hub";
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title">تنظیمات</h1>
        </div>
      </div>

      <div className="settings-sheet-wrap">
        <section className="settings-group" aria-labelledby="sgAppear">
          <h2 className="settings-group-label" id="sgAppear">
            ظاهر و خوانایی
          </h2>
          <div className="settings-list">
            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="palette" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">پوسته برنامه</span>
                  <span className="settings-val-pill">{isDark ? "شب" : "روشن"}</span>
                </div>
              </div>
              <div className="segmented-ctrl" role="group" aria-label="انتخاب پوسته">
                <button
                  type="button"
                  className={`seg-btn ${!isDark ? "active" : ""}`}
                  onClick={(e) => applyTheme("light", e.currentTarget)}
                >
                  روشن
                </button>
                <button
                  type="button"
                  className={`seg-btn ${isDark ? "active" : ""}`}
                  onClick={(e) => applyTheme("dark", e.currentTarget)}
                >
                  شب
                </button>
              </div>
            </div>

            <div className="settings-row settings-row-stack">
              <div className="settings-row-top">
                <div className="settings-row-info">
                  <span className="settings-row-ico">
                    <Icon name="learning" />
                  </span>
                  <div className="settings-row-title-row">
                    <span className="settings-row-title">اندازه متن مطالعه</span>
                    <span className="settings-val-pill">
                      {fontLabel} · <bdi dir="ltr">{state.bookSize}</bdi>
                    </span>
                  </div>
                </div>
                <div className="segmented-ctrl" role="group" aria-label="اندازه متن">
                  <button
                    type="button"
                    className={`seg-btn ${state.bookSize === "14.5px" ? "active" : ""}`}
                    onClick={() => applyFont("14.5px")}
                  >
                    کوچک
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${state.bookSize === "16.5px" ? "active" : ""}`}
                    onClick={() => applyFont("16.5px")}
                  >
                    عادی
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${state.bookSize === "19px" ? "active" : ""}`}
                    onClick={() => applyFont("19px")}
                  >
                    درشت
                  </button>
                </div>
              </div>
              <div className="settings-font-sample">معاینه دقیق بالینی پایه تشخیص است.</div>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="sgGoals">
          <h2 className="settings-group-label" id="sgGoals">
            اهداف روزانه
          </h2>
          <div className="settings-list">
            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="pulseDoc" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">امتیاز روزانه</span>
                  <span className="settings-val-pill">
                    <bdi dir="ltr">{state.dailyScoreGoal}</bdi>
                  </span>
                </div>
              </div>
              <div className="segmented-ctrl" role="group" aria-label="هدف امتیاز">
                {DAILY_SCORE_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`seg-btn ${state.dailyScoreGoal === v ? "active" : ""}`}
                    onClick={() => {
                      state.dailyScoreGoal = v;
                      localStorage.setItem(DAILY_SCORE_GOAL_KEY, String(v));
                      notify();
                    }}
                  >
                    <bdi dir="ltr">{v}</bdi>
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="timer" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">ساعت مطالعه روزانه</span>
                  <span className="settings-val-pill">
                    <bdi dir="ltr">{formatStudyDuration(state.dailyMinutesGoal)}</bdi>
                  </span>
                </div>
              </div>
              <div className="segmented-ctrl" role="group" aria-label="هدف ساعت مطالعه">
                {DAILY_MINUTES_PRESETS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`seg-btn ${state.dailyMinutesGoal === v ? "active" : ""}`}
                    onClick={() => {
                      state.dailyMinutesGoal = v;
                      localStorage.setItem(DAILY_MINUTES_GOAL_KEY, String(v));
                      notify();
                    }}
                  >
                    <bdi dir="ltr">{formatStudyDuration(v)}</bdi>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="sgOffline">
          <h2 className="settings-group-label" id="sgOffline">
            آفلاین و همگام‌سازی
          </h2>
          <div className="settings-list">
            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="download" />
                </span>
                <span className="settings-row-title">دانلود نسخه آفلاین</span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  modalState.offlineOpen = true;
                  notify();
                }}
              >
                انتخاب بخش
              </button>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="syncCloud" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">همگام‌سازی ابری</span>
                  <span className="settings-val-pill">{getSyncStatusSummary()}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  void pushProfileNow(false).then(() => pullAndMerge(true, false));
                }}
              >
                همگام‌سازی
              </button>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="refresh" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">نسخه برنامه</span>
                  <span className="settings-val-pill">
                    <bdi dir="ltr">{APP_VERSION}</bdi>
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void checkForAppUpdate(true)}
              >
                بررسی آپدیت
              </button>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="sgAccount">
          <h2 className="settings-group-label" id="sgAccount">
            حساب کاربری
          </h2>
          <div className="settings-list">
            <div className="settings-row settings-row-stack">
              <label className="settings-row-title" htmlFor="settingsDisplayName">
                نام نمایشی
              </label>
              <div style={{ display: "flex", gap: 8, width: "100%" }}>
                <input
                  id="settingsDisplayName"
                  className="search-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={saveDisplayName}>
                  ذخیره
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="signOut" />
                </span>
                <span className="settings-row-title">خروج از حساب</span>
              </div>
              <button type="button" className="btn btn-sm btn-danger-ghost" onClick={logout}>
                خروج
              </button>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
