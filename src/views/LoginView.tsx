import { type FormEvent, useState } from "react";
import { ACTIVE_USER_KEY } from "../core/constants";
import { hashPassword, randomSaltHex } from "../core/crypto";
import { ensureAllCourseIndexes } from "../core/loader";
import { hooks, state, syncMeta } from "../core/store";
import { loadLocalProfile, saveLocalOnly } from "../core/storage";
import {
  getSupabaseConfig,
  mergeProfiles,
  supabaseFetchProfile,
  supabaseUpsertProfile
} from "../core/sync";
import { getActiveLogoSrc, showToast } from "../core/utils";

export function LoginView() {
  const [username, setUsername] = useState(state.authDraftUser || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isReg = state.authMode === "register";

  const switchMode = (mode: "login" | "register") => {
    state.authDraftUser = username;
    state.authMode = mode;
    state.authError = "";
    hooks.render(false, false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const code = username.trim();
    state.authDraftUser = code;

    if (!code || code.length < 2) {
      state.authError = "نام کاربری حداقل باید ۲ کاراکتر باشد.";
      hooks.render(false, false);
      return;
    }
    if (!password || password.length < 4) {
      state.authError = "رمز عبور حداقل باید ۴ کاراکتر باشد.";
      hooks.render(false, false);
      return;
    }
    if (isReg && password !== confirm) {
      state.authError = "تکرار رمز عبور یکسان نیست.";
      hooks.render(false, false);
      return;
    }

    setSubmitting(true);
    state.authError = "";

    try {
      let remoteRow = null;
      const cfg = getSupabaseConfig();
      if (cfg.enabled && navigator.onLine !== false) {
        remoteRow = await supabaseFetchProfile(code);
      }
      const localP = await loadLocalProfile(code);
      const existing = remoteRow?.data ? mergeProfiles(localP, remoteRow.data) : localP;
      const hasRemote = Boolean(remoteRow?.data);

      if (isReg) {
        if (hasRemote && existing.pwHash) {
          state.authError = "این نام کاربری قبلاً ثبت شده است. از تب ورود استفاده کنید.";
          hooks.render(false, false);
          return;
        }
        const salt = randomSaltHex();
        existing.pwSalt = salt;
        existing.pwHash = await hashPassword(password, salt);
        existing.updatedAt = new Date().toISOString();
        await saveLocalOnly(existing);
        if (cfg.enabled && navigator.onLine !== false) {
          await supabaseUpsertProfile(existing, false);
        }
      } else {
        if (existing.pwHash && existing.pwSalt) {
          const candidate = await hashPassword(password, existing.pwSalt);
          if (candidate !== existing.pwHash) {
            state.authError = "نام کاربری یا رمز عبور نادرست است.";
            hooks.render(false, false);
            return;
          }
        } else if (!hasRemote && !localP.pwHash) {
          state.authError = "حساب کاربری پیدا نشد. ابتدا از تب «ساخت حساب» ثبت‌نام کنید.";
          hooks.render(false, false);
          return;
        } else {
          // Legacy account without password hash: set password smoothly on first login
          const salt = randomSaltHex();
          existing.pwSalt = salt;
          existing.pwHash = await hashPassword(password, salt);
          existing.updatedAt = new Date().toISOString();
          await saveLocalOnly(existing);
          if (cfg.enabled && navigator.onLine !== false) {
            await supabaseUpsertProfile(existing, false);
          }
        }
      }

      if (remoteRow?.updated_at) syncMeta.lastKnownRemoteUpdatedAt = remoteRow.updated_at;
      localStorage.setItem(ACTIVE_USER_KEY, code);
      state.userCode = code;
      state.profile = existing;
      state.isAuthenticated = true;
      state.authError = "";
      state.authDraftUser = "";
      await ensureAllCourseIndexes();
      state.view = "hub";
      hooks.render(true, true);
      showToast(isReg ? "حساب کاربری ساخته شد" : "خوش آمدید");
    } catch {
      state.authError = "خطا در ارتباط با سرور. اتصال اینترنت را بررسی کنید.";
      hooks.render(false, false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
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
              dir="ltr"
              maxLength={40}
              placeholder="your_username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="loginPassInput">
              رمز عبور
            </label>
            <input
              className="search-input"
              id="loginPassInput"
              type="password"
              autoComplete={isReg ? "new-password" : "current-password"}
              dir="ltr"
              maxLength={128}
              placeholder="حداقل ۴ کاراکتر"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {isReg && (
            <div className="form-field">
              <label className="form-label" htmlFor="loginPassConfirmInput">
                تکرار رمز عبور
              </label>
              <input
                className="search-input"
                id="loginPassConfirmInput"
                type="password"
                autoComplete="new-password"
                dir="ltr"
                maxLength={128}
                placeholder="تکرار رمز عبور"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
          )}

          {state.authError && (
            <div className="auth-error" role="alert">
              {state.authError}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", minHeight: 46, fontSize: 14.5, marginTop: 4 }}
            disabled={submitting}
          >
            {submitting ? "در حال بررسی..." : isReg ? "ساخت حساب و ورود" : "ورود"}
          </button>
        </form>
      </div>
    </div>
  );
}
