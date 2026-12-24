/* Auth: username + password login & registration gate */
import { ACTIVE_USER_KEY } from "./constants.js";
import { hooks, state, syncMeta } from "./state.js";
import { hashPassword, randomSaltHex } from "./crypto.js";
import { loadLocalProfile, saveLocalOnly } from "./storage.js";
import { getSupabaseConfig, mergeProfiles, supabaseFetchProfile, supabaseUpsertProfile } from "./sync.js";
import { ensureAllCourseIndexes, fetchIndex } from "./loader.js";
import { escapeHtml, getActiveLogoSrc, showToast } from "./utils.js";

/* 1. Username + Password Login & Registration Gate */
export function renderLogin() {
  const isReg = state.authMode === "register";
  return `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-brand-head">
          <div class="login-emblem">
            <img src="${getActiveLogoSrc()}" alt="Scrub" width="64" height="64" />
          </div>
          <h1 class="login-title" dir="ltr">Scrub</h1>
        </div>

        <div class="auth-tabs" role="tablist" aria-label="ورود یا ساخت حساب">
          <button type="button" class="auth-tab ${!isReg ? "active" : ""}" data-auth-mode="login" role="tab" aria-selected="${!isReg}">ورود</button>
          <button type="button" class="auth-tab ${isReg ? "active" : ""}" data-auth-mode="register" role="tab" aria-selected="${isReg}">ساخت حساب</button>
        </div>

        <form id="authForm" novalidate>
          <div class="form-field">
            <label class="form-label" for="loginCodeInput">نام کاربری</label>
            <input class="search-input code-mono" id="loginCodeInput" autocomplete="username" dir="ltr" maxlength="40" placeholder="your_username" value="${escapeHtml(state.authDraftUser || "")}" required />
          </div>

          <div class="form-field">
            <label class="form-label" for="loginPassInput">رمز عبور</label>
            <input class="search-input" id="loginPassInput" type="password" autocomplete="${isReg ? "new-password" : "current-password"}" dir="ltr" maxlength="128" placeholder="حداقل ۴ کاراکتر" required />
          </div>

          ${isReg ? `
            <div class="form-field">
              <label class="form-label" for="loginPassConfirmInput">تکرار رمز عبور</label>
              <input class="search-input" id="loginPassConfirmInput" type="password" autocomplete="new-password" dir="ltr" maxlength="128" placeholder="تکرار رمز عبور" required />
            </div>
          ` : ""}

          ${state.authError ? `<div class="auth-error" role="alert">${escapeHtml(state.authError)}</div>` : ""}

          <button type="submit" class="btn btn-primary" id="btnLoginSubmit" style="width:100%;min-height:46px;font-size:14.5px;margin-top:4px;">
            ${isReg ? "ساخت حساب و ورود" : "ورود"}
          </button>
        </form>

        <div class="auth-sync-note">
          اطلاعات حساب روی سرور همگام می‌شود تا در همه دستگاه‌ها ادامه دهید.
        </div>
      </div>
    </div>
  `;
}


/* Event Binders */
export function bindLoginEvents() {
  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    tab.onclick = () => {
      const inp = document.getElementById("loginCodeInput");
      if (inp) state.authDraftUser = inp.value;
      state.authMode = tab.dataset.authMode;
      state.authError = "";
      hooks.render(false, false);
    };
  });

  const form = document.getElementById("authForm");
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const code = document.getElementById("loginCodeInput").value.trim();
    state.authDraftUser = code;
    const pass = document.getElementById("loginPassInput").value;
    const confEl = document.getElementById("loginPassConfirmInput");
    const btn = document.getElementById("btnLoginSubmit");

    if (!code || code.length < 2) { state.authError = "نام کاربری حداقل باید ۲ کاراکتر باشد."; hooks.render(false, false); return; }
    if (!pass || pass.length < 4) { state.authError = "رمز عبور حداقل باید ۴ کاراکتر باشد."; hooks.render(false, false); return; }
    if (state.authMode === "register" && confEl && pass !== confEl.value) {
      state.authError = "تکرار رمز عبور یکسان نیست.";
      hooks.render(false, false);
      return;
    }

    btn.disabled = true;
    btn.textContent = "در حال بررسی...";
    state.authError = "";

    try {
      let remoteRow = null;
      const cfg = getSupabaseConfig();
      if (cfg.enabled && navigator.onLine !== false) {
        remoteRow = await supabaseFetchProfile(code);
      }

      const localP = await loadLocalProfile(code);
      const existing = remoteRow && remoteRow.data ? mergeProfiles(localP, remoteRow.data) : localP;
      const hasRemote = Boolean(remoteRow && remoteRow.data);

      if (state.authMode === "register") {
        if (hasRemote && existing.pwHash) {
          state.authError = "این نام کاربری قبلاً ثبت شده است. از تب ورود استفاده کنید.";
          hooks.render(false, false);
          return;
        }
        const salt = randomSaltHex();
        existing.pwSalt = salt;
        existing.pwHash = await hashPassword(pass, salt);
        existing.updatedAt = new Date().toISOString();
        await saveLocalOnly(existing);
        if (cfg.enabled && navigator.onLine !== false) {
          await supabaseUpsertProfile(existing, false);
        }
      } else {
        if (existing.pwHash && existing.pwSalt) {
          const candidate = await hashPassword(pass, existing.pwSalt);
          if (candidate !== existing.pwHash) {
            state.authError = "رمز عبور نادرست است.";
            hooks.render(false, false);
            return;
          }
        } else if (hasRemote || Object.keys(existing.completed || {}).length || Object.keys(existing.savedChunks || {}).length) {
          // Upgrade legacy passwordless account smoothly on first sign-in with password
          const salt = randomSaltHex();
          existing.pwSalt = salt;
          existing.pwHash = await hashPassword(pass, salt);
          existing.updatedAt = new Date().toISOString();
          await saveLocalOnly(existing);
          if (cfg.enabled && navigator.onLine !== false) {
            await supabaseUpsertProfile(existing, false);
          }
          showToast("رمز عبور روی حساب شما ثبت شد");
        } else {
          state.authError = "حسابی با این نام کاربری پیدا نشد. از تب ساخت حساب اقدام کنید.";
          hooks.render(false, false);
          return;
        }
      }

      state.userCode = code;
      state.authDraftUser = "";
      state.isAuthenticated = true;
      state.openPartsInitialized = false;
      state.profile = existing;
      localStorage.setItem(ACTIVE_USER_KEY, code);
      if (remoteRow?.updated_at) syncMeta.lastKnownRemoteUpdatedAt = remoteRow.updated_at;
      syncMeta.state = cfg.enabled ? "synced" : "local";
      await Promise.all([fetchIndex(), ensureAllCourseIndexes()]);
      state.view = "hub";
      hooks.render(true, true);
    } catch (_) {
      state.authError = "خطا در اتصال به سرور. اتصال اینترنت را بررسی کنید.";
      hooks.render(false, false);
    }
  };
}
