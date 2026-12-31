import { type FormEvent, useState } from "react";
import { ACTIVE_USER_KEY, AVAILABLE_COURSES } from "../core/constants";
import { toFaDigits } from "../core/quizLogic";
import { hashPassword, randomSaltHex, verifyPassword } from "../core/crypto";
import { ensureAllCourseIndexes } from "../core/loader";
import { hooks, state, syncMeta } from "../core/store";
import { loadLocalProfile, lsSet, saveLocalOnly } from "../core/storage";
import {
  getSupabaseConfig,
  mergeProfiles,
  supabaseAuthSignIn,
  supabaseAuthSignUp,
  supabaseFetchProfile,
  supabaseUpsertProfile
} from "../core/sync";
import { Icon } from "../components/Icon";
import { getActiveLogoSrc, showToast } from "../core/utils";

export function LoginView() {
  const [username, setUsername] = useState(state.authDraftUser || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ user?: string; pass?: string; confirm?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  const isReg = state.authMode === "register";

  const switchMode = (mode: "login" | "register") => {
    state.authDraftUser = username;
    state.authMode = mode;
    state.authError = "";
    setFieldErrors({});
    hooks.render(false, false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const code = username.trim();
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
      const localP = await loadLocalProfile(code);
      let existing = localP;

      if (isReg) {
        if (cfg.enabled && isOnline) {
          const regRes = await supabaseAuthSignUp(code, password);
          if (!regRes.ok) {
            state.authError = regRes.alreadyExists
              ? "این نام کاربری قبلاً ثبت شده است. از تب ورود استفاده کنید."
              : regRes.error === "confirm_email_enabled"
                ? "در تنظیمات Supabase گزینه Confirm email باید خاموش باشد."
                : "ساخت حساب انجام نشد. دوباره تلاش کنید.";
            hooks.render(false, false);
            return;
          }
          remoteRow = await supabaseFetchProfile(code);
          if (remoteRow?.data) existing = mergeProfiles(localP, remoteRow.data);
        }
        const salt = randomSaltHex();
        existing.pwSalt = salt;
        existing.pwHash = await hashPassword(password, salt).catch(() => "");
        existing.updatedAt = new Date().toISOString();
        await saveLocalOnly(existing);
        if (cfg.enabled && isOnline) {
          await supabaseUpsertProfile(existing, false);
        }
      } else {
        if (cfg.enabled && isOnline) {
          const signInRes = await supabaseAuthSignIn(code, password);
          if (signInRes.ok) {
            remoteRow = await supabaseFetchProfile(code);
            if (remoteRow?.data) existing = mergeProfiles(localP, remoteRow.data);
            // Keep local PBKDF2 hash refreshed for offline login later
            try {
              const salt = randomSaltHex();
              existing.pwSalt = salt;
              existing.pwHash = await hashPassword(password, salt);
            } catch {
              existing.pwSalt = "";
              existing.pwHash = "";
            }
            await saveLocalOnly(existing);
            // Ensure user_id is attached and pwHash/pwSalt stripped on remote row
            await supabaseUpsertProfile(existing, false);
            syncMeta.state = "synced";
            syncMeta.needsReauth = false;
            syncMeta.lastError = "";
          } else {
            // Seamless one-time migration for pre-Auth legacy accounts verified by existing pwHash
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
              if (!migRes.ok && !migRes.alreadyExists) {
                state.authError = "انتقال حساب به سیستم جدید انجام نشد. دوباره تلاش کنید.";
                hooks.render(false, false);
                return;
              }
              existing = candidateBase;
              existing.updatedAt = new Date().toISOString();
              await saveLocalOnly(existing);
              if (migRes.ok) await supabaseUpsertProfile(existing, false);
            } else {
              state.authError = "نام کاربری یا رمز عبور نادرست است.";
              hooks.render(false, false);
              return;
            }
          }
        } else {
          // Offline login verified against local profile hash
          if (localP.pwHash && localP.pwSalt) {
            const okLocal = await verifyPassword(password, localP.pwSalt, localP.pwHash);
            if (!okLocal) {
              state.authError = "نام کاربری یا رمز عبور نادرست است.";
              hooks.render(false, false);
              return;
            }
          } else {
            state.authError = "آفلاین هستید و این حساب روی این دستگاه ذخیره نشده است.";
            hooks.render(false, false);
            return;
          }
        }
      }

      if (remoteRow?.updated_at) syncMeta.lastKnownRemoteUpdatedAt = remoteRow.updated_at;
      lsSet(ACTIVE_USER_KEY, code);
      state.userCode = code;
      state.profile = existing;
      state.isAuthenticated = true;
      state.authError = "";
      state.authDraftUser = "";
      setFieldErrors({});
      state.view = "hub";
      hooks.render(true, true);
      showToast(isReg ? "حساب کاربری ساخته شد" : "خوش آمدید");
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
            {submitting ? "در حال بررسی..." : isReg ? "ساخت حساب و ورود" : "ورود"}
          </button>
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
