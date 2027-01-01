import { type FormEvent, useEffect, useState } from "react";
import {
  ACTIVE_USER_KEY,
  AVAILABLE_COURSES,
  LOCAL_GUEST_CODE,
  LOCAL_GUEST_DISPLAY_NAME,
  isLocalGuest
} from "../core/constants";
import { toFaDigits } from "../core/quizLogic";
import { hashPassword, randomSaltHex, verifyPassword } from "../core/crypto";
import { ensureAllCourseIndexes } from "../core/loader";
import { hooks, state, syncMeta } from "../core/store";
import { deleteLocalProfile, loadLocalProfile, lsSet, saveLocalOnly } from "../core/storage";
import {
  getSupabaseConfig,
  hasGuestStudyData,
  isNetworkUnreachableError,
  mergeGuestIntoAccount,
  mergeProfiles,
  supabaseAuthSignIn,
  supabaseAuthSignUp,
  supabaseFetchProfile,
  supabaseUpsertProfile
} from "../core/sync";
import { Icon } from "../components/Icon";
import { faDigitsToEn, getActiveLogoSrc, showToast } from "../core/utils";

function pushProfileInBackground(profile: Parameters<typeof supabaseUpsertProfile>[0]): void {
  void supabaseUpsertProfile(profile, false).catch((err) => {
    syncMeta.pushDirty = true;
    if (isNetworkUnreachableError(err)) syncMeta.state = "local";
  });
}

export function LoginView() {
  const [username, setUsername] = useState(state.authDraftUser || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ user?: string; pass?: string; confirm?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [hasPendingLocal, setHasPendingLocal] = useState(false);

  const isReg = state.authMode === "register";
  const inLocalMode = state.isAuthenticated && isLocalGuest(state.userCode);

  useEffect(() => {
    // Warm the TLS/DNS connection to the auth server while the user types credentials
    const cfg = getSupabaseConfig();
    if (cfg.enabled && typeof document !== "undefined" && !document.querySelector('link[data-sb-preconnect]')) {
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = cfg.url;
      link.crossOrigin = "anonymous";
      link.setAttribute("data-sb-preconnect", "1");
      document.head.appendChild(link);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void loadLocalProfile(LOCAL_GUEST_CODE)
      .then((gp) => {
        if (alive) setHasPendingLocal(hasGuestStudyData(gp));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const enterLocalMode = async () => {
    setSubmitting(true);
    try {
      const guestP = await loadLocalProfile(LOCAL_GUEST_CODE);
      if (!guestP.displayName || guestP.displayName === LOCAL_GUEST_CODE) {
        guestP.displayName = LOCAL_GUEST_DISPLAY_NAME;
      }
      await saveLocalOnly(guestP);
      lsSet(ACTIVE_USER_KEY, LOCAL_GUEST_CODE);
      state.userCode = LOCAL_GUEST_CODE;
      state.profile = guestP;
      state.isAuthenticated = true;
      state.authError = "";
      state.authDraftUser = "";
      syncMeta.state = "local";
      syncMeta.needsReauth = false;
      syncMeta.lastError = "";
      syncMeta.pushDirty = false;
      state.view = "hub";
      hooks.render(true, true);
      showToast(
        hasGuestStudyData(guestP)
          ? "ادامه مطالعه در حالت محلی"
          : "ورود محلی فعال شد — هر زمان خواستید می‌توانید به حساب اصلی متصل شوید"
      );
      void ensureAllCourseIndexes().then(() => hooks.updateChrome()).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (mode: "login" | "register") => {
    state.authDraftUser = username;
    state.authMode = mode;
    state.authError = "";
    setFieldErrors({});
    hooks.render(false, false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // Postel's Law: accept Persian/Arabic digits and surrounding whitespace gently
    const code = faDigitsToEn(username).trim();
    if (code !== username) setUsername(code);
    state.authDraftUser = code;
    const errs: { user?: string; pass?: string; confirm?: string } = {};

    if (!code || code.length < 2) errs.user = "نام کاربری حداقل باید ۲ کاراکتر باشد.";
    if (!password || password.length < (isReg ? 6 : 4)) {
      errs.pass = isReg ? "رمز عبور حداقل باید ۶ کاراکتر باشد." : "رمز عبور حداقل باید ۴ کاراکتر باشد.";
    }
    if (isReg && password !== confirm) errs.confirm = "تکرار رمز عبور یکسان نیست.";

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      state.authError = "";
      hooks.render(false, false);
      return;
    }

    setSubmitting(true);
    state.authError = "";

    try {
      let remoteRow = null;
      const cfg = getSupabaseConfig();
      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      // Start local IndexedDB read and remote auth request at the same time to cut login latency
      const localProfilePromise = loadLocalProfile(code);
      const earlyAuthPromise =
        !isReg && cfg.enabled && isOnline ? supabaseAuthSignIn(code, password) : null;
      const localP = await localProfilePromise;
      let existing = localP;

      let localAuthFallback = false;
      let isLocalRegistration = false;

      const tryOfflineLogin = async (): Promise<boolean> => {
        if (localP.pwHash && localP.pwSalt) {
          const okLocal = await verifyPassword(password, localP.pwSalt, localP.pwHash);
          if (!okLocal) {
            state.authError = "نام کاربری یا رمز عبور نادرست است.";
            hooks.render(false, false);
            return false;
          }
          localAuthFallback = true;
          syncMeta.state = "local";
          syncMeta.lastError = "";
          return true;
        }
        state.authError = isOnline
          ? "سرور ابری در دسترس نیست و این حساب روی این دستگاه ذخیره نشده است. برای استفاده آفلاین، از تب «ساخت حساب» یک حساب محلی بسازید."
          : "آفلاین هستید و این حساب روی این دستگاه ذخیره نشده است. برای استفاده آفلاین، از تب «ساخت حساب» یک حساب محلی بسازید.";
        hooks.render(false, false);
        return false;
      };

      const registerLocally = async (): Promise<boolean> => {
        if (localP.pwHash && localP.pwSalt) {
          state.authError = "این نام کاربری قبلاً روی این دستگاه ثبت شده است. از تب ورود استفاده کنید.";
          hooks.render(false, false);
          return false;
        }
        const salt = randomSaltHex();
        let hashed = "";
        try {
          hashed = await hashPassword(password, salt);
        } catch {
          state.authError = "این مرورگر از رمزنگاری محلی پشتیبانی نمی‌کند. از دکمه «ورود محلی» استفاده کنید.";
          hooks.render(false, false);
          return false;
        }
        existing.pwSalt = salt;
        existing.pwHash = hashed;
        existing.updatedAt = new Date().toISOString();
        await saveLocalOnly(existing);
        isLocalRegistration = true;
        syncMeta.state = "local";
        syncMeta.lastError = "";
        syncMeta.pushDirty = true;
        return true;
      };

      if (isReg) {
        let regRemoteDone = false;
        let regLocalCreds: { salt: string; hash: string } | null = null;
        if (cfg.enabled && isOnline) {
          try {
            const [regRes, creds] = await Promise.all([
              supabaseAuthSignUp(code, password),
              (async () => {
                try {
                  const salt = randomSaltHex();
                  return { salt, hash: await hashPassword(password, salt) };
                } catch {
                  return { salt: "", hash: "" };
                }
              })()
            ]);
            regLocalCreds = creds;
            if (!regRes.ok) {
              state.authError = regRes.alreadyExists
                ? "این نام کاربری قبلاً ثبت شده است. از تب ورود استفاده کنید."
                : regRes.error === "confirm_email_enabled"
                  ? "در تنظیمات Supabase گزینه Confirm email باید خاموش باشد."
                  : "ساخت حساب انجام نشد. دوباره تلاش کنید.";
              hooks.render(false, false);
              return;
            }
            remoteRow = await supabaseFetchProfile(code).catch((err) => {
              if (isNetworkUnreachableError(err)) return null;
              throw err;
            });
            if (remoteRow?.data) existing = mergeProfiles(localP, remoteRow.data);
            regRemoteDone = true;
          } catch (err) {
            if (!isNetworkUnreachableError(err)) throw err;
            const ok = await registerLocally();
            if (!ok) return;
          }
        } else {
          const ok = await registerLocally();
          if (!ok) return;
        }
        if (regRemoteDone) {
          if (regLocalCreds) {
            existing.pwSalt = regLocalCreds.salt;
            existing.pwHash = regLocalCreds.hash;
          } else {
            const salt = randomSaltHex();
            existing.pwSalt = salt;
            existing.pwHash = await hashPassword(password, salt).catch(() => "");
          }
          existing.updatedAt = new Date().toISOString();
          await saveLocalOnly(existing);
          pushProfileInBackground(existing);
        }
      } else {
        if (cfg.enabled && isOnline) {
          try {
            const signInRes = await (earlyAuthPromise || supabaseAuthSignIn(code, password));
            if (signInRes.ok) {
              // Fetch the cloud profile and derive the offline PBKDF2 hash in parallel (was sequential)
              const [fetchedRow, localCreds] = await Promise.all([
                supabaseFetchProfile(code).catch((err) => {
                  if (isNetworkUnreachableError(err)) return null;
                  throw err;
                }),
                (async () => {
                  try {
                    const salt = randomSaltHex();
                    return { salt, hash: await hashPassword(password, salt) };
                  } catch {
                    return { salt: "", hash: "" };
                  }
                })()
              ]);
              remoteRow = fetchedRow;
              if (remoteRow?.data) existing = mergeProfiles(localP, remoteRow.data);
              existing.pwSalt = localCreds.salt;
              existing.pwHash = localCreds.hash;
              await saveLocalOnly(existing);
              // Attach user_id in the background so login does not wait for a second server round trip
              pushProfileInBackground(existing);
              if (syncMeta.state !== "local") syncMeta.state = "synced";
              syncMeta.needsReauth = false;
              syncMeta.lastError = "";
            } else {
              // Seamless one-time migration for pre-Auth or offline-created local accounts verified by existing pwHash
              remoteRow = await supabaseFetchProfile(code).catch(() => null);
              const candidateBase = remoteRow?.data ? mergeProfiles(localP, remoteRow.data) : localP;
              if (candidateBase.pwHash && candidateBase.pwSalt) {
                const okLegacy = await verifyPassword(password, candidateBase.pwSalt, candidateBase.pwHash);
                if (!okLegacy) {
                  state.authError = "نام کاربری یا رمز عبور نادرست است.";
                  hooks.render(false, false);
                  return;
                }
                if (password.length < 6) {
                  state.authError = "برای ارتقای امنیتی حساب، رمز عبور باید حداقل ۶ کاراکتر باشد.";
                  hooks.render(false, false);
                  return;
                }
                const migRes = await supabaseAuthSignUp(code, password);
                if (!migRes.ok) {
                  state.authError = migRes.alreadyExists
                    ? "نام کاربری یا رمز عبور نادرست است."
                    : "انتقال حساب به سیستم جدید انجام نشد. دوباره تلاش کنید.";
                  hooks.render(false, false);
                  return;
                }
                existing = candidateBase;
                existing.updatedAt = new Date().toISOString();
                await saveLocalOnly(existing);
                await supabaseUpsertProfile(existing, false).catch((err) => {
                  if (isNetworkUnreachableError(err)) {
                    syncMeta.pushDirty = true;
                    syncMeta.state = "local";
                    return;
                  }
                  throw err;
                });
              } else {
                state.authError = "نام کاربری یا رمز عبور نادرست است.";
                hooks.render(false, false);
                return;
              }
            }
          } catch (err) {
            if (!isNetworkUnreachableError(err)) throw err;
            const ok = await tryOfflineLogin();
            if (!ok) return;
          }
        } else {
          const ok = await tryOfflineLogin();
          if (!ok) return;
        }
      }

      // Merge any local guest progress collected on this device into the authenticated main account
      let mergedLocalGuest = false;
      if (!isLocalGuest(code) && hasPendingLocal) {
        const guestP = await loadLocalProfile(LOCAL_GUEST_CODE).catch(() => null);
        if (guestP && hasGuestStudyData(guestP)) {
          existing = mergeGuestIntoAccount(existing, guestP);
          await saveLocalOnly(existing);
          mergedLocalGuest = true;
          if (cfg.enabled && isOnline && !localAuthFallback && !isLocalRegistration) {
            pushProfileInBackground(existing);
          } else {
            syncMeta.pushDirty = true;
          }
          // Remove local guest bucket only after main account saved successfully
          await deleteLocalProfile(LOCAL_GUEST_CODE);
          setHasPendingLocal(false);
        }
      }

      if (remoteRow?.updated_at && !mergedLocalGuest) syncMeta.lastKnownRemoteUpdatedAt = remoteRow.updated_at;
      lsSet(ACTIVE_USER_KEY, code);
      state.userCode = code;
      state.profile = existing;
      state.isAuthenticated = true;
      state.authError = "";
      state.authDraftUser = "";
      setFieldErrors({});
      state.view = "hub";
      hooks.render(true, true);
      showToast(
        mergedLocalGuest
          ? "ورود انجام شد و اطلاعات محلی با حساب اصلی ادغام شد"
          : isLocalRegistration
            ? "حساب محلی ساخته شد (قابل استفاده آفلاین)"
            : localAuthFallback
              ? "ورود آفلاین انجام شد"
              : isReg
                ? "حساب کاربری ساخته شد"
                : "خوش آمدید"
      );
      void ensureAllCourseIndexes().then(() => hooks.updateChrome()).catch(() => {});
    } catch (err) {
      console.error("[Scrub Auth]", err);
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const detail = err instanceof Error ? err.message : "";
      const isTimeout = /timeout|abort/i.test(detail);
      const isNetwork = /failed to fetch|network|load failed/i.test(detail);
      state.authError = offline
        ? "آفلاین هستید؛ ورود بدون اینترنت فقط برای حساب‌هایی که قبلاً روی این دستگاه وارد شده‌اند ممکن است."
        : isTimeout
          ? "پاسخ سرور بیش از حد طول کشید. چند لحظه دیگر دوباره تلاش کنید."
          : isNetwork
            ? "ارتباط با سرور برقرار نشد. اینترنت یا فیلترشکن خود را بررسی کنید."
            : detail && /^Supabase\s/i.test(detail)
              ? "سرور موقتاً در دسترس نیست. چند لحظه دیگر دوباره امتحان کنید."
              : "ورود انجام نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.";
      hooks.render(false, false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-grid">
        <div className="login-card">
        <div className="login-brand-head">
          <div className="login-emblem">
            <img src={getActiveLogoSrc()} alt="Scrub" width="64" height="64" />
          </div>
          <h1 className="login-title" dir="ltr">
            Scrub
          </h1>
        </div>

        <div className="auth-tabs" role="tablist" aria-label="ورود یا ساخت حساب">
          <button
            type="button"
            className={`auth-tab ${!isReg ? "active" : ""}`}
            role="tab"
            aria-selected={!isReg}
            onClick={() => switchMode("login")}
          >
            ورود
          </button>
          <button
            type="button"
            className={`auth-tab ${isReg ? "active" : ""}`}
            role="tab"
            aria-selected={isReg}
            onClick={() => switchMode("register")}
          >
            ساخت حساب
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="loginCodeInput">
              نام کاربری
            </label>
            <input
              className="search-input code-mono"
              id="loginCodeInput"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              maxLength={40}
              placeholder="your_username"
              aria-invalid={Boolean(fieldErrors.user)}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (fieldErrors.user) setFieldErrors((prev) => ({ ...prev, user: undefined }));
              }}
              required
            />
            {fieldErrors.user && <div className="field-error-msg">{fieldErrors.user}</div>}
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="loginPassInput">
              رمز عبور
            </label>
            <div className="pass-input-wrap">
              <input
                className="search-input"
                id="loginPassInput"
                name="password"
                type={showPass ? "text" : "password"}
                autoComplete={isReg ? "new-password" : "current-password"}
                dir="ltr"
                maxLength={128}
                placeholder={isReg ? "حداقل ۶ کاراکتر" : "رمز عبور"}
                aria-invalid={Boolean(fieldErrors.pass)}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.pass) setFieldErrors((prev) => ({ ...prev, pass: undefined }));
                }}
                required
              />
              <button
                type="button"
                className="pass-toggle-btn pass-toggle-ico"
                aria-label={showPass ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
                aria-pressed={showPass}
                title={showPass ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
                onClick={() => setShowPass((v) => !v)}
              >
                <Icon name={showPass ? "eyeOff" : "eye"} className="ico-slot-sm" />
              </button>
            </div>
            {fieldErrors.pass && <div className="field-error-msg">{fieldErrors.pass}</div>}
          </div>

          {isReg && (
            <div className="form-field">
              <label className="form-label" htmlFor="loginPassConfirmInput">
                تکرار رمز عبور
              </label>
              <input
                className="search-input"
                id="loginPassConfirmInput"
                name="confirmPassword"
                type={showPass ? "text" : "password"}
                autoComplete="new-password"
                dir="ltr"
                maxLength={128}
                placeholder="تکرار رمز عبور"
                aria-invalid={Boolean(fieldErrors.confirm)}
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                  if (fieldErrors.confirm) setFieldErrors((prev) => ({ ...prev, confirm: undefined }));
                }}
                required
              />
              {fieldErrors.confirm && <div className="field-error-msg">{fieldErrors.confirm}</div>}
            </div>
          )}

          {state.authError && (
            <div className="auth-error" role="alert">
              {state.authError}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary login-submit-btn"
            style={{ width: "100%", minHeight: 46, fontSize: 14.5, marginTop: 4 }}
            disabled={submitting}
          >
            {submitting ? "در حال بررسی…" : isReg ? "ساخت حساب و ورود" : "ورود"}
          </button>

          {hasPendingLocal && (
            <div className="login-local-notice" role="status">
              اطلاعات محلی ذخیره‌شده آماده ادغام با حساب اصلی شماست.
            </div>
          )}

          <div className="login-local-divider" aria-hidden="true">
            <span>یا</span>
          </div>

          <button
            type="button"
            className="btn login-local-btn"
            disabled={submitting}
            onClick={() => void enterLocalMode()}
          >
            {hasPendingLocal ? "ادامه حالت محلی" : "ورود محلی (بدون حساب)"}
          </button>

          <p className="login-local-hint">
            اطلاعات فعلاً روی همین دستگاه ذخیره می‌شود و بعداً با ورود به حساب اصلی روی کل حساب ادغام می‌گردد.
          </p>

          {inLocalMode && (
            <button
              type="button"
              className="btn btn-sm login-cancel-local"
              onClick={() => {
                state.authError = "";
                state.view = "hub";
                hooks.render(true, true);
              }}
            >
              بازگشت به برنامه
            </button>
          )}
        </form>
        </div>

        <aside className="login-showcase" aria-label="آشنایی با امکانات Scrub">
          <div className="login-showcase-head">
            <h2 className="login-showcase-title">مطالعه و تست‌زنی یکپارچه بالینی</h2>
            <p className="login-showcase-sub">
              درسنامه جامع و خلاصه، تست شناسنامه‌دار و مرور هماهنگ روی گوشی و لپ‌تاپ.
            </p>
          </div>

          <div className="login-bento-grid">
            <div className="login-preview-card">
              <div className="lp-card-title">پاسخنامه ۴ کارته</div>
              <div className="lp-mock-qcard" aria-hidden="true">
                <div className="lp-bar lp-bar-ok">
                  <span className="lp-dot ok" />
                  <span className="lp-sample-text">آمیگدال: پردازش ترس و هیجان</span>
                </div>
                <div className="lp-bar">
                  <span className="lp-dot muted" />
                  <span className="lp-sample-text is-muted">هیپوکامپ: تثبیت حافظه جدید</span>
                </div>
                <div className="lp-bar">
                  <span className="lp-dot muted" />
                  <span className="lp-sample-text is-muted">رد گزینه‌ها + جدول جمع‌بندی</span>
                </div>
              </div>
            </div>

            <div className="login-preview-card">
              <div className="lp-card-title">هایلایت لمسی دوتپ</div>
              <div className="lp-mock-reader" aria-hidden="true">
                <span className="lp-line w-90" />
                <span className="lp-highlight-band">
                  نکته کلیدی تشخیص افتراقی
                </span>
                <span className="lp-line w-60" />
              </div>
            </div>

            <div className="login-preview-card is-wide">
              <div className="lp-card-title">بانک تست و همگام‌سازی ابری</div>
              <div className="lp-mock-courses" aria-hidden="true">
                <span className="lp-chip">قلب</span>
                <span className="lp-chip">کلیه</span>
                <span className="lp-chip">گوارش و کبد</span>
                <span className="lp-chip">روانپزشکی</span>
                <span className="lp-chip">اطفال</span>
                <span className="lp-chip is-accent">{toFaDigits(AVAILABLE_COURSES.length)} درس فعال</span>
              </div>
            </div>
          </div>

          <ol className="login-steps-strip">
            <li className="login-step-card">
              <span className="login-step-wm" aria-hidden="true">۰۱</span>
              <span className="login-step-title">انتخاب درس</span>
              <span className="login-step-desc">شروع از فصل‌بندی استاندارد</span>
            </li>
            <li className="login-step-card">
              <span className="login-step-wm" aria-hidden="true">۰۲</span>
              <span className="login-step-title">مطالعه و هایلایت</span>
              <span className="login-step-desc">نسخه جامع یا مرور سریع</span>
            </li>
            <li className="login-step-card">
              <span className="login-step-wm" aria-hidden="true">۰۳</span>
              <span className="login-step-title">تست و تثبیت</span>
              <span className="login-step-desc">ذخیره خودکار پیشرفت</span>
            </li>
          </ol>
        </aside>
      </div>
    </div>
  );
}
