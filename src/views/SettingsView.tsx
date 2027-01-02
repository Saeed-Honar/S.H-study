import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import {
  ACTIVE_USER_KEY,
  APP_VERSION,
  BOOK_SIZE_KEY,
  DAILY_MINUTES_GOAL_KEY,
  DAILY_MINUTES_PRESETS,
  DAILY_SCORE_GOAL_KEY,
  DAILY_SCORE_PRESETS,
  THEME_KEY,
  isLocalGuest
} from "../core/constants";
import { buildDiagnosticReport, clearClientErrors, readClientErrors } from "../core/errorLog";
import { transitionThemeCircular } from "../core/motion";
import { isNativeApp, saveOrShareTextFile, syncNativeStatusBar } from "../core/native";
import { formatMB, getStorageEstimate } from "../core/offlineLogic";
import { openSiteGuide } from "../core/siteGuide";
import { hooks, modalState, notify, state, syncMeta, ui } from "../core/store";
import { BACKUP_MAX_BYTES, lsRemove, lsSet, sanitizeImportedProfile, saveAndSync } from "../core/storage";
import {
  cancelAutoRetry,
  cancelScheduledPush,
  getSyncStatusSummary,
  retrySyncNow,
  supabaseAuthSignOut
} from "../core/sync";
import {
  applyAppUpdate,
  checkForAppUpdate,
  getCustomUpdateMirrorUrl,
  getOtaStatus,
  getPreferIranMirror,
  openDirectApkDownload,
  setCustomUpdateMirrorUrl,
  setPreferIranMirror,
  subscribeOtaStatus,
  type OtaUiStatus
} from "../core/updater";
import {
  BOOK_SIZE_MAX,
  BOOK_SIZE_MIN,
  BOOK_SIZE_STEP,
  enDigitsToFa,
  formatStudyDurationFa,
  getBookSizeLabelFa,
  getDefaultBookSize,
  isIOSBrowser,
  isStandalonePWA,
  parseBookSizePx,
  showToast
} from "../core/utils";
import { Icon } from "../components/Icon";

export default function SettingsView() {
  const p = state.profile;
  const [nameInput, setNameInput] = useState(p?.displayName || p?.code || "");
  const [usageBytes, setUsageBytes] = useState<number | null>(null);
  const [errorCount, setErrorCount] = useState(() => readClientErrors().length);
  const [ota, setOta] = useState<OtaUiStatus>(() => getOtaStatus());
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showMirrorCfg, setShowMirrorCfg] = useState(false);
  const [mirrorInput, setMirrorInput] = useState(() => getCustomUpdateMirrorUrl());
  const [savedMirror, setSavedMirror] = useState(() => getCustomUpdateMirrorUrl());
  const [preferIranMirror, setPreferIranMirrorState] = useState(() => getPreferIranMirror());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isDark = ui.theme === "dark";
  const showIosInstallRow = !isNativeApp() && isIOSBrowser() && !isStandalonePWA();

  useEffect(() => subscribeOtaStatus(setOta), []);

  useEffect(() => {
    setNameInput(p?.displayName || p?.code || "");
  }, [p?.displayName, p?.code]);

  useEffect(() => {
    void getStorageEstimate().then((est) => {
      if (est && est.usageBytes > 0) setUsageBytes(est.usageBytes);
    });
  }, []);
  const fontPx = parseBookSizePx(state.bookSize);
  const defaultFontPx = parseBookSizePx(getDefaultBookSize());
  const fontLabel = getBookSizeLabelFa(fontPx);
  const fontPct = Math.round(((fontPx - BOOK_SIZE_MIN) / (BOOK_SIZE_MAX - BOOK_SIZE_MIN)) * 100);
  const isDefaultFont = Math.abs(fontPx - defaultFontPx) < 0.01;

  const applyTheme = (mode: "light" | "dark", originEl: HTMLElement | null) => {
    const run = () => {
      const dark = mode === "dark";
      ui.theme = mode;
      document.body.classList.toggle("theme-dark", dark);
      document.documentElement.classList.toggle("theme-dark-boot", dark);
      lsSet(THEME_KEY, mode);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151514" : "#f6f4ef");
      document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute("content", dark ? "black" : "default");
      void syncNativeStatusBar(dark);
      notify();
    };
    transitionThemeCircular(originEl, run);
  };

  const applyFontPx = (rawPx: number) => {
    const px = parseBookSizePx(`${rawPx}`);
    const sz = `${px}px`;
    state.bookSize = sz;
    lsSet(BOOK_SIZE_KEY, sz);
    document.documentElement.style.setProperty("--book-size", sz);
    notify();
  };

  const resetFontToDeviceDefault = () => {
    lsRemove(BOOK_SIZE_KEY);
    const sz = getDefaultBookSize();
    state.bookSize = sz;
    document.documentElement.style.setProperty("--book-size", sz);
    showToast(`روی پیش‌فرض دستگاه (${parseBookSizePx(sz)}px) تنظیم شد`);
    notify();
  };

  const saveDisplayName = (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!state.profile) return;
    const clean = nameInput.trim();
    if (!clean) return;
    state.profile.displayName = clean;
    void saveAndSync(state.profile);
    showToast("نام نمایشی ذخیره شد");
    notify();
  };

  const exportBackup = async () => {
    if (!state.profile) return;
    // Strip local-only password hashes from exported JSON backups
    const safeBackup = { ...state.profile, pwHash: "", pwSalt: "" };
    const result = await saveOrShareTextFile(
      `scrub-backup-${isLocalGuest(state.profile.code) ? "local" : state.profile.code}.json`,
      JSON.stringify(safeBackup, null, 2),
      "application/json"
    );
    if (result === "shared") showToast("فایل پشتیبان آماده اشتراک‌گذاری/ذخیره شد");
    else if (result === "downloaded") showToast("فایل پشتیبان ذخیره شد");
    else if (result === "failed") showToast("ذخیره فایل پشتیبان انجام نشد");
  };

  const importBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !state.profile) return;
    if (file.size > BACKUP_MAX_BYTES) {
      showToast("حجم فایل پشتیبان بیش از سقف مجاز (۲ مگابایت) است");
      return;
    }
    try {
      const text = await file.text();
      if (text.length > BACKUP_MAX_BYTES) throw new Error("too_large");
      const parsed = JSON.parse(text);
      const restored = sanitizeImportedProfile(parsed, state.profile);
      if (!restored) throw new Error("invalid");
      state.profile = restored;
      await saveAndSync(state.profile, true);
      showToast("پشتیبان با موفقیت بازیابی شد");
      notify();
    } catch {
      showToast("فایل پشتیبان نامعتبر است");
    }
  };

  const logout = () => {
    const wasGuest = isLocalGuest(state.userCode);
    if (!wasGuest) void supabaseAuthSignOut();
    if (!isNativeApp() && typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
      try {
        navigator.serviceWorker.controller.postMessage({ type: "PURGE_ALL_CACHES" });
      } catch {
        // ignore SW messaging errors
      }
    }
    lsRemove(ACTIVE_USER_KEY);
    cancelAutoRetry();
    cancelScheduledPush();
    syncMeta.lastKnownRemoteUpdatedAt = "";
    syncMeta.needsReauth = false;
    syncMeta.lastError = "";
    syncMeta.pushDirty = false;
    syncMeta.state = "local";
    state.isAuthenticated = false;
    state.userCode = "";
    state.profile = null;
    state.authError = "";
    state.authMode = "login";
    state.openParts.clear();
    state.expandedUnitId = null;
    state.selectedCourseId = null;
    state.selectedQuizCourseId = null;
    state.quizMode = null;
    state.quizExamGroup = null;
    state.quizChapterId = null;
    state.quizLessonId = null;
    state.quizPaletteOpen = false;
    state.quizPeriodOpen = false;
    state.revealedSavedQs.clear();
    state.activeChapter = null;
    state.timerSecondsBuf = 0;
    state.view = "login";
    hooks.render(true, true);
    if (wasGuest) showToast("از حالت محلی خارج شدید؛ اطلاعات محلی روی این دستگاه محفوظ ماند");
  };

  const isGuest = isLocalGuest(state.userCode);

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
                    <span className="settings-val-pill tabular">
                      {fontLabel} · <bdi dir="ltr">{fontPx}px</bdi>
                    </span>
                  </div>
                </div>
                {!isDefaultFont && (
                  <button
                    type="button"
                    className="btn btn-sm font-dial-reset"
                    onClick={resetFontToDeviceDefault}
                  >
                    پیش‌فرض دستگاه
                  </button>
                )}
              </div>

              <div className="font-dial" dir="ltr" role="group" aria-label="تنظیم دقیق اندازه متن">
                <button
                  type="button"
                  className="font-dial-step"
                  aria-label="کوچک‌تر کردن متن"
                  disabled={fontPx <= BOOK_SIZE_MIN}
                  onClick={() => applyFontPx(fontPx - BOOK_SIZE_STEP)}
                >
                  <span aria-hidden="true">آ-</span>
                </button>
                <div className="font-dial-track-wrap">
                  <div className="font-dial-bar" aria-hidden="true">
                    <div className="font-dial-fill" style={{ width: `${fontPct}%` }} />
                  </div>
                  <input
                    type="range"
                    className="font-dial-range"
                    min={BOOK_SIZE_MIN}
                    max={BOOK_SIZE_MAX}
                    step={BOOK_SIZE_STEP}
                    value={fontPx}
                    aria-label="اندازه دقیق فونت به پیکسل"
                    aria-valuetext={`${fontLabel}، ${fontPx} پیکسل`}
                    onChange={(e) => applyFontPx(Number(e.target.value))}
                  />
                  <div className="font-dial-ticks" aria-hidden="true">
                    {[13, 14.5, 16.5, 19, 21.5, 24].map((t) => (
                      <button
                        key={t}
                        type="button"
                        tabIndex={-1}
                        className={`font-dial-tick ${Math.abs(fontPx - t) < 0.26 ? "is-near" : ""}`}
                        onClick={() => applyFontPx(t)}
                      >
                        <bdi dir="ltr">{t}</bdi>
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  className="font-dial-step is-lg"
                  aria-label="بزرگ‌تر کردن متن"
                  disabled={fontPx >= BOOK_SIZE_MAX}
                  onClick={() => applyFontPx(fontPx + BOOK_SIZE_STEP)}
                >
                  <span aria-hidden="true">آ+</span>
                </button>
              </div>

              <div className="settings-font-sample font-dial-preview">
                <span>معاینه دقیق بالینی پایه تشخیص است</span>
                <span className="font-dial-preview-en" dir="ltr">Heart failure · ECG</span>
              </div>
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
                  <span className="settings-val-pill tabular">
                    {enDigitsToFa(state.dailyScoreGoal)}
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
                      lsSet(DAILY_SCORE_GOAL_KEY, String(v));
                      notify();
                    }}
                  >
                    <span className="tabular">{enDigitsToFa(v)}</span>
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
                  <span className="settings-val-pill tabular">
                    {formatStudyDurationFa(state.dailyMinutesGoal)}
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
                      lsSet(DAILY_MINUTES_GOAL_KEY, String(v));
                      notify();
                    }}
                  >
                    <span className="tabular">{formatStudyDurationFa(v, true)}</span>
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
                <div className="settings-row-title-row">
                  <span className="settings-row-title">
                    {isNativeApp() ? "محتوای آفلاین" : "دانلود نسخه آفلاین"}
                  </span>
                  {isNativeApp() ? (
                    <span className="settings-val-pill">همه درس‌ها داخل اپ</span>
                  ) : (
                    usageBytes !== null && (
                      <span className="settings-val-pill">
                        <bdi dir="ltr">{formatMB(usageBytes)}</bdi>
                      </span>
                    )
                  )}
                </div>
              </div>
              {!isNativeApp() && (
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
              )}
            </div>

            {showIosInstallRow && (
              <div className="settings-row settings-row-stack">
                <div className="settings-row-top">
                  <div className="settings-row-info">
                    <span className="settings-row-ico">
                      <Icon name="install" />
                    </span>
                    <div className="settings-row-title-row">
                      <span className="settings-row-title">نصب روی آیفون و آیپد</span>
                      <span className="settings-val-pill">راهنما</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-expanded={showIosGuide}
                    onClick={() => setShowIosGuide((v) => !v)}
                  >
                    {showIosGuide ? "بستن" : "روش نصب"}
                  </button>
                </div>
                {showIosGuide && (
                  <p className="settings-ios-install-note">
                    مرورگرهای <bdi dir="ltr">iOS</bdi> (سافاری و کروم) دکمه نصب خودکار ندارند. دکمه <bdi dir="ltr">Share</bdi> (مربع با فلش رو به بالا) را بزنید و گزینه <bdi dir="ltr">Add to Home Screen</bdi> را انتخاب کنید.
                  </p>
                )}
              </div>
            )}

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
                  if (isGuest) {
                    state.authMode = "login";
                    state.authError = "";
                    state.view = "login";
                    hooks.render(true, true);
                    return;
                  }
                  void retrySyncNow(false);
                }}
              >
                {isGuest ? "اتصال به حساب اصلی" : "همگام‌سازی"}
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
                    <bdi dir="ltr">
                      {isNativeApp()
                        ? `v${ota.installedApkVersion} · ${ota.appliedWebVersion || APP_VERSION}`
                        : APP_VERSION}
                    </bdi>
                  </span>
                  {(ota.phase === "apk_available" || (ota.apkUpdateAvailable && ota.phase === "up_to_date")) &&
                    ota.remoteApkVersion && (
                      <span className="settings-val-pill">
                        نسخه <bdi dir="ltr">v{ota.remoteApkVersion}</bdi> آماده
                      </span>
                    )}
                  {ota.phase === "available" && ota.pendingBytes > 0 && (
                    <span className="settings-val-pill">
                      آپدیت <bdi dir="ltr">{formatMB(ota.pendingBytes)}</bdi>
                    </span>
                  )}
                  {ota.phase === "downloading" && ota.totalFiles > 0 && (
                    <span className="settings-val-pill">
                      {enDigitsToFa(ota.doneFiles)}/{enDigitsToFa(ota.totalFiles)}
                    </span>
                  )}
                  {ota.phase === "downloading" && ota.totalFiles === 0 && (
                    <span className="settings-val-pill">
                      {enDigitsToFa(ota.apkPct)}٪
                    </span>
                  )}
                  {ota.phase === "patching" && (
                    <span className="settings-val-pill">
                      ساخت بسته {enDigitsToFa(ota.apkPct)}٪
                    </span>
                  )}
                  {ota.phase === "installing" && (
                    <span className="settings-val-pill">آماده نصب</span>
                  )}
                  {ota.phase === "ready_reload" && (
                    <span className="settings-val-pill">آماده اعمال</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={ota.phase === "checking" || ota.phase === "downloading" || ota.phase === "patching"}
                onClick={() => {
                  if (
                    ota.phase === "major_required" ||
                    ota.phase === "apk_available" ||
                    ota.phase === "installing"
                  ) {
                    void applyAppUpdate();
                  } else {
                    void checkForAppUpdate(true);
                  }
                }}
              >
                {ota.phase === "checking"
                  ? "در حال بررسی..."
                  : ota.phase === "downloading"
                    ? "در حال دریافت..."
                    : ota.phase === "patching"
                      ? "در حال ساخت..."
                      : ota.phase === "installing" || ota.phase === "apk_available"
                        ? "دریافت نسخه جدید"
                        : ota.phase === "major_required"
                          ? "دریافت نسخه جدید"
                          : ota.phase === "ready_reload"
                            ? "اعمال آپدیت"
                            : ota.phase === "available"
                              ? "دریافت آپدیت"
                              : "بررسی بروزرسانی"}
              </button>
            </div>

            {isNativeApp() && (
              <div className="settings-row">
                <div className="settings-row-info">
                  <span className="settings-row-ico">
                    <Icon name="install" />
                  </span>
                  <div className="settings-row-title-row">
                    <span className="settings-row-title">دانلود فایل نصب (APK)</span>
                    <span className="settings-val-pill">
                      {ota.remoteApkVersion ? (
                        <bdi dir="ltr">v{ota.remoteApkVersion}</bdi>
                      ) : (
                        "نصب از مرورگر"
                      )}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    openDirectApkDownload();
                    showToast("لینک دانلود APK در مرورگر باز شد");
                  }}
                >
                  دریافت APK
                </button>
              </div>
            )}

            <div className="settings-row settings-row-stack">
              <div className="settings-row-top">
                <div className="settings-row-info">
                  <span className="settings-row-ico">
                    <Icon name="download" />
                  </span>
                  <div className="settings-row-title-row">
                    <span className="settings-row-title">منبع پشتیبان آپدیت (ایران)</span>
                    <span className="settings-val-pill">
                      {savedMirror ? "منبع فعال" : "پیش‌فرض"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-expanded={showMirrorCfg}
                  onClick={() => setShowMirrorCfg((v) => !v)}
                >
                  {showMirrorCfg ? "بستن" : "تنظیم"}
                </button>
              </div>
              {showMirrorCfg && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
                  <p className="settings-ios-install-note" style={{ margin: 0 }}>
                    در صورت محدودیت گیت‌هاب، می‌توانید آدرس <bdi dir="ltr">HTTPS</bdi> یک منبع داخلی (مثل آروان‌کلاد، لیارا، پارس‌پک یا دامنه <bdi dir="ltr">.ir</bdi>) را ثبت کنید. تمام فایل‌ها با <bdi dir="ltr">SHA-256</bdi> بررسی می‌شوند.
                  </p>
                  <div style={{ display: "flex", gap: 8, width: "100%" }}>
                    <input
                      type="url"
                      dir="ltr"
                      className="search-input"
                      aria-label="آدرس HTTPS منبع پشتیبان آپدیت"
                      placeholder="https://your-bucket.arvanstorage.ir/scrub/"
                      value={mirrorInput}
                      onChange={(e) => setMirrorInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        void setCustomUpdateMirrorUrl(mirrorInput).then((res) => {
                          if (!res.ok) {
                            showToast(res.error || "آدرس معتبر نیست");
                            return;
                          }
                          setSavedMirror(res.normalized);
                          setMirrorInput(res.normalized);
                          showToast(res.normalized ? "منبع پشتیبان ذخیره شد" : "منبع پشتیبان حذف شد");
                        });
                      }}
                    >
                      ذخیره
                    </button>
                    {savedMirror && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          void setCustomUpdateMirrorUrl("").then(() => {
                            setSavedMirror("");
                            setMirrorInput("");
                            showToast("منبع پشتیبان به حالت پیش‌فرض برگشت");
                          });
                        }}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={preferIranMirror}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPreferIranMirror(checked);
                        setPreferIranMirrorState(checked);
                        showToast(checked ? "اولویت دانلود روی منبع داخلی قرار گرفت" : "اولویت دانلود روی گیت‌هاب قرار گرفت");
                      }}
                    />
                    <span>اولویت با منبع داخلی (ایران) پیش از گیت‌هاب</span>
                  </label>
                </div>
              )}
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="pulseDoc" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">گزارش خطای محلی</span>
                  <span className="settings-val-pill">{enDigitsToFa(errorCount)} مورد</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const report = buildDiagnosticReport({
                      view: state.view,
                      syncState: syncMeta.state,
                      syncStatus: getSyncStatusSummary()
                    });
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard
                        .writeText(report)
                        .then(() => showToast("گزارش خطا کپی شد"))
                        .catch(() => showToast("کپی گزارش انجام نشد"));
                    } else {
                      showToast("کپی خودکار در این مرورگر پشتیبانی نمی‌شود");
                    }
                  }}
                >
                  کپی گزارش
                </button>
                {errorCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      clearClientErrors();
                      setErrorCount(0);
                      showToast("گزارش خطاها پاک شد");
                    }}
                  >
                    پاک کردن
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="sgGuide">
          <h2 className="settings-group-label" id="sgGuide">
            راهنما
          </h2>
          <div className="settings-list">
            <div className="settings-row settings-guide-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="compass" />
                </span>
                <div className="settings-row-title-row">
                  <span className="settings-row-title">راهنمای سایت</span>
                  <span className="settings-val-pill">راهنمای تعاملی</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={openSiteGuide}
              >
                مشاهده
              </button>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="sgAccount">
          <h2 className="settings-group-label" id="sgAccount">
            حساب کاربری
          </h2>
          <div className="settings-list">
            <form className="settings-row settings-row-stack" onSubmit={saveDisplayName}>
              <label className="settings-row-title" htmlFor="settingsDisplayName">
                نام نمایشی
              </label>
              <div style={{ display: "flex", gap: 8, width: "100%" }}>
                <input
                  id="settingsDisplayName"
                  name="displayName"
                  autoComplete="name"
                  className="search-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  ذخیره
                </button>
              </div>
            </form>

            <div className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-ico">
                  <Icon name="download" />
                </span>
                <span className="settings-row-title">پشتیبان محلی (JSON)</span>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => void exportBackup()}>
                  دریافت
                </button>
                <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                  بازیابی
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json,text/plain,*/*"
                  style={{ display: "none" }}
                  onChange={(e) => void importBackup(e)}
                />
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
