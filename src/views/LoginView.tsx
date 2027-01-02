import { type FormEvent, useEffect, useState } from "react";
import {
  ACTIVE_USER_KEY,
  AVAILABLE_COURSES,
  LOCAL_GUEST_CODE,
  LOCAL_GUEST_DISPLAY_NAME,
  THEME_KEY,
  isLocalGuest
} from "../core/constants";
import { hashPassword, randomSaltHex, verifyPassword } from "../core/crypto";
import { ensureAllCourseIndexes } from "../core/loader";
import { transitionThemeCircular } from "../core/motion";
import { isNativeApp, syncNativeStatusBar } from "../core/native";
import { toFaDigits } from "../core/quizLogic";
import { ssGet, ssRemove, ssSet } from "../core/safeStorage";
import { deleteLocalProfile, loadLocalProfile, lsSet, saveLocalOnly } from "../core/storage";
import { hooks, notify, state, syncMeta, ui } from "../core/store";
import {
  getSupabaseConfig,
  hasGuestStudyData,
  isNetworkUnreachableError,
  isValidEmail,
  mergeGuestIntoAccount,
  mergeProfiles,
  normalizeAccountCode,
  supabaseAuthResendConfirmation,
  supabaseAuthSignIn,
  supabaseAuthSignUp,
  supabaseAuthVerifyEmailOtp,
  supabaseFetchProfile,
  supabaseUpsertProfile
} from "../core/sync";
import { enDigitsToFa, faDigitsToEn, getActiveLogoSrc, showToast } from "../core/utils";
import { Icon } from "../components/Icon";

/* Temporarily disabled until network conditions allow reliable SMTP confirmation.
 * Flip to true once Supabase "Confirm email" + custom SMTP are enabled. */
export const EMAIL_CONFIRMATION_ENABLED = false;

const WEAK_PASSWORDS = new Set([
  "123456",
  "1234567",
  "12345678",
  "123456789",
  "1234567890",
  "654321",
  "000000",
  "111111",
  "password",
  "qwerty",
  "abcdef",
  "scrub123"
]);
const AUTH_LOCKOUT_THRESHOLD = 5;

function lockoutKey(code: string): string {
  return `elitemd_auth_throttle:${code.toLowerCase()}`;
}

function readLockoutState(code: string): { fails: number; until: number } {
  try {
    const raw = ssGet(lockoutKey(code));
    if (!raw) return { fails: 0, until: 0 };
    const parsed = JSON.parse(raw) as { fails?: number; until?: number };
    return {
      fails: Number.isFinite(parsed.fails) ? Math.max(0, Number(parsed.fails)) : 0,
      until: Number.isFinite(parsed.until) ? Math.max(0, Number(parsed.until)) : 0
    };
  } catch {
    return { fails: 0, until: 0 };
  }
}

function recordAuthFailure(code: string): number {
  const prev = readLockoutState(code);
  const fails = prev.fails + 1;
  let waitSec = 0;
  if (fails >= AUTH_LOCKOUT_THRESHOLD) {
    const step = Math.min(fails - AUTH_LOCKOUT_THRESHOLD, 3);
    waitSec = [15, 30, 60, 120][step];
  }
  const until = waitSec > 0 ? Date.now() + waitSec * 1000 : 0;
  ssSet(lockoutKey(code), JSON.stringify({ fails, until }));
  return waitSec;
}

function clearAuthFailures(code: string): void {
  ssRemove(lockoutKey(code));
}

export interface PasswordRuleStatus {
  minLen: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
}

export function evaluatePasswordRules(password: string): PasswordRuleStatus {
  return {
    minLen: password.length >= 8,
    hasLower: /[a-z]/.test(password),
    hasUpper: /[A-Z]/.test(password),
    hasDigit: /\d/.test(password)
  };
}

export function validateRegistrationPassword(password: string, identifier: string): string | null {
  const r = evaluatePasswordRules(password);
  if (!r.minLen) return "رمز عبور حداقل باید ۸ کاراکتر باشد.";
  if (!r.hasLower || !r.hasUpper) return "رمز عبور باید هم حرف کوچک انگلیسی (a-z) و هم حرف بزرگ (A-Z) داشته باشد.";
  if (!r.hasDigit) return "رمز عبور باید حداقل یک عدد (۰ تا ۹) داشته باشد.";
  const lower = password.toLowerCase();
  if (WEAK_PASSWORDS.has(lower) || /^(.)\1+$/.test(password)) {
    return "رمز عبور خیلی ساده است؛ ترکیب مطمئن‌تری انتخاب کنید.";
  }
  const cleanId = identifier.trim().toLowerCase();
  const idLocal = cleanId.includes("@") ? cleanId.split("@")[0] : cleanId;
  if ((cleanId && lower === cleanId) || (idLocal && idLocal.length >= 3 && lower === idLocal)) {
    return "رمز عبور نباید دقیقاً هم‌نام ایمیل یا نام کاربری باشد.";
  }
  return null;
}

function pushProfileInBackground(profile: Parameters<typeof supabaseUpsertProfile>[0]): void {
  void supabaseUpsertProfile(profile, false).catch((err) => {
    syncMeta.pushDirty = true;
    if (isNetworkUnreachableError(err)) syncMeta.state = "local";
  });
}

type ShowcaseTab = "reader" | "quiz" | "catalog";

function LoginDeskShowcase() {
  const [tab, setTab] = useState<ShowcaseTab>("reader");
  const [readerMode, setReaderMode] = useState<"deep" | "flash">("deep");
  const featuredCourses = AVAILABLE_COURSES.slice(0, 8);
  const moreCount = Math.max(0, AVAILABLE_COURSES.length - featuredCourses.length);

  return (
    <aside className="login-showcase" aria-label="آشنایی با امکانات Scrub">
      <div className="login-showcase-head">
        <h2 className="login-showcase-title">میز مطالعهٔ یکپارچهٔ علوم بالینی</h2>
        <p className="login-showcase-sub">
          درسنامهٔ جامع و مرور سریع، بانک تست شناسنامه‌دار با پاسخنامهٔ چهارکارته و همگام‌سازی خودکار میان گوشی و رایانه.
        </p>
      </div>

      <div className="login-desk-frame">
        <div className="login-desk-topbar">
          <div className="login-desk-tabs" role="tablist" aria-label="پیش‌نمایش بخش‌های Scrub">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "reader"}
              className={`login-desk-tab ${tab === "reader" ? "active" : ""}`}
              onClick={() => setTab("reader")}
            >
              درسنامه و هایلایت
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "quiz"}
              className={`login-desk-tab ${tab === "quiz" ? "active" : ""}`}
              onClick={() => setTab("quiz")}
            >
              پاسخنامهٔ ۴کارته
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "catalog"}
              className={`login-desk-tab ${tab === "catalog" ? "active" : ""}`}
              onClick={() => setTab("catalog")}
            >
              دروس بالینی
            </button>
          </div>
          {tab === "reader" && (
            <div className="login-desk-mode-pills" aria-label="حالت مطالعه">
              <button
                type="button"
                className={`login-mode-pill ${readerMode === "deep" ? "active" : ""}`}
                onClick={() => setReaderMode("deep")}
              >
                Deep
              </button>
              <button
                type="button"
                className={`login-mode-pill ${readerMode === "flash" ? "active" : ""}`}
                onClick={() => setReaderMode("flash")}
              >
                Flash
              </button>
            </div>
          )}
        </div>

        <div className="login-desk-stage" role="tabpanel">
          {tab === "reader" && (
            <div className="login-sheet">
              <div className="login-sheet-meta">
                <span>ریه · فصل ۱ · معاینهٔ قفسهٔ سینه</span>
                <span className="login-sheet-tag">ذخیره با دو بار لمس</span>
              </div>
              <h3 className="login-sheet-h">دق، لمس و فریمیتوس قفسهٔ سینه</h3>
              {readerMode === "deep" ? (
                <>
                  <p className="login-sheet-p">
                    در معاینهٔ قفسهٔ سینه، دق برای افتراق تجمع مایع از هوا و تعیین سطح دیافراگم به‌کار می‌رود.
                  </p>
                  <p className="login-sheet-p is-hl">
                    دق مات در افیوژن پلور و تراکم پارانشیم شنیده می‌شود؛ در مقابل، دق هیپررزونانس نشانهٔ افزایش هوا در پنوموتوراکس است.
                  </p>
                </>
              ) : (
                <ul className="login-sheet-list">
                  <li>
                    <strong>دق مات:</strong> افیوژن پلور، تراکم پارانشیم و تودهٔ ریوی.
                  </li>
                  <li className="is-hl">
                    <strong>فریمیتوس:</strong> در تراکم افزایش و در افیوژن یا پنوموتوراکس کاهش می‌یابد.
                  </li>
                </ul>
              )}
              <div className="login-sheet-foot">
                <span>ذخیره‌شده در <bdi dir="ltr">Bank</bdi> با نشانی دقیق فصل و تیتر</span>
                <span className="login-sheet-jump">مشاهده در درسنامه</span>
              </div>
            </div>
          )}

          {tab === "quiz" && (
            <div className="login-sheet">
              <div className="login-sheet-meta">
                <span>روانپزشکی · آزمون پره‌انترنی</span>
                <span className="login-sheet-tag is-ok">پاسخ تشریحی ساختاریافته</span>
              </div>
              <div className="login-q-core">
                <strong>نکتهٔ پاسخ صحیح:</strong> آمیگدال هستهٔ اصلی پردازش ترس، واکنش‌های هیجانی فوری و شرطی‌سازی پاسخ به تهدید است.
              </div>
              <div className="login-q-wrongs">
                <div className="login-q-wrong">
                  <span className="login-q-key">الف</span>
                  <span>هیپوکامپ مسئول تثبیت حافظهٔ رویدادی و جهت‌یابی فضایی است، نه پردازش مستقیم ترس.</span>
                </div>
                <div className="login-q-wrong">
                  <span className="login-q-key">ج</span>
                  <span>تالاموس ایستگاه رلهٔ حسی به قشر مغز است و نقش اختصاصی در شرطی‌سازی ترس ندارد.</span>
                </div>
              </div>
            </div>
          )}

          {tab === "catalog" && (
            <div className="login-sheet">
              <div className="login-sheet-meta">
                <span>مجموعهٔ درسی و مهارت بالینی</span>
                <span className="login-sheet-tag">{toFaDigits(AVAILABLE_COURSES.length)} درس فعال</span>
              </div>
              <div className="login-catalog-grid">
                {featuredCourses.map((c) => (
                  <div key={c.id} className="login-catalog-item">
                    <span className="login-catalog-dot" aria-hidden="true" />
                    <span>{c.titleFa}</span>
                  </div>
                ))}
              </div>
              <div className="login-sheet-foot">
                <span>
                  {moreCount > 0 ? `و ${toFaDigits(moreCount)} درس دیگر` : "تمامی دروس فعال"} همراه با کتاب‌های بالینی{" "}
                  <bdi dir="ltr">McGee</bdi> و <bdi dir="ltr">Bates</bdi>
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <dl className="login-facts-bar">
        <div className="login-fact">
          <dt>{toFaDigits(AVAILABLE_COURSES.length)} درس بالینی</dt>
          <dd>درسنامهٔ عمیق و خلاصهٔ شب امتحان</dd>
        </div>
        <div className="login-fact">
          <dt>پاسخنامهٔ ۴کارته</dt>
          <dd>تفکیک پاسخ درست و رد سه گزینه</dd>
        </div>
        <div className="login-fact">
          <dt>آفلاین و ابری</dt>
          <dd>ادامهٔ مطالعه حتی بدون اینترنت</dd>
        </div>
      </dl>
    </aside>
  );
}

export function LoginView() {
  const [username, setUsername] = useState(state.authDraftUser || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ user?: string; pass?: string; confirm?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [hasPendingLocal, setHasPendingLocal] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  const isReg = state.authMode === "register";
  const inLocalMode = state.isAuthenticated && isLocalGuest(state.userCode);
  const isNative = isNativeApp();
  const isDark = ui.theme === "dark";
  const pwRules = evaluatePasswordRules(password);
  const pwScore =
    (pwRules.minLen ? 1 : 0) + (pwRules.hasLower && pwRules.hasUpper ? 1 : 0) + (pwRules.hasDigit ? 1 : 0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    // Warm the TLS/DNS connection to the auth server while the user types credentials
    const cfg = getSupabaseConfig();
    if (cfg.enabled && typeof document !== "undefined" && !document.querySelector("link[data-sb-preconnect]")) {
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

  const toggleTheme = (originEl: HTMLElement | null) => {
    const nextMode: "light" | "dark" = ui.theme === "dark" ? "light" : "dark";
    transitionThemeCircular(originEl, () => {
      const dark = nextMode === "dark";
      ui.theme = nextMode;
      document.body.classList.toggle("theme-dark", dark);
      document.documentElement.classList.toggle("theme-dark-boot", dark);
      lsSet(THEME_KEY, nextMode);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151514" : "#f6f4ef");
      document
        .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
        ?.setAttribute("content", dark ? "black" : "default");
      void syncNativeStatusBar(dark);
      notify();
    });
  };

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
      void ensureAllCourseIndexes()
        .then(() => hooks.updateChrome())
        .catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (mode: "login" | "register") => {
    state.authDraftUser = username;
    state.authMode = mode;
    state.authError = "";
    setFieldErrors({});
    setPendingVerifyEmail("");
    setOtpCode("");
    hooks.render(false, false);
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const cleanOtp = faDigitsToEn(otpCode).replace(/\s+/g, "");
    if (!cleanOtp || cleanOtp.length < 6) {
      state.authError = "کد فعال‌سازی ۶ رقمی ارسال‌شده به ایمیل را وارد کنید.";
      hooks.render(false, false);
      return;
    }
    setSubmitting(true);
    state.authError = "";
    try {
      const res = await supabaseAuthVerifyEmailOtp(pendingVerifyEmail, cleanOtp);
      if (!res.ok || !res.session) {
        state.authError = "کد فعال‌سازی نادرست یا منقضی شده است. دوباره امتحان کنید یا ایمیل جدید بگیرید.";
        hooks.render(false, false);
        return;
      }
      const accountCode = normalizeAccountCode(res.session.email || pendingVerifyEmail);
      let existing = await loadLocalProfile(accountCode);
      const remoteRow = await supabaseFetchProfile(accountCode).catch(() => null);
      if (remoteRow?.data) existing = mergeProfiles(existing, remoteRow.data);
      if (password) {
        try {
          const salt = randomSaltHex();
          existing.pwSalt = salt;
          existing.pwHash = await hashPassword(password, salt);
        } catch {
          // ignore offline hash failure
        }
      }
      if (!existing.displayName || existing.displayName === accountCode) {
        existing.displayName = accountCode.includes("@") ? accountCode.split("@")[0] : accountCode;
      }
      existing.updatedAt = new Date().toISOString();
      await saveLocalOnly(existing);
      pushProfileInBackground(existing);
      clearAuthFailures(accountCode);
      lsSet(ACTIVE_USER_KEY, accountCode);
      state.userCode = accountCode;
      state.profile = existing;
      state.isAuthenticated = true;
      state.authError = "";
      state.authDraftUser = "";
      setPendingVerifyEmail("");
      setOtpCode("");
      state.view = "hub";
      hooks.render(true, true);
      showToast("ایمیل تأیید شد؛ خوش آمدید");
      void ensureAllCourseIndexes()
        .then(() => hooks.updateChrome())
        .catch(() => {});
    } catch {
      state.authError = "بررسی کد انجام نشد؛ اتصال اینترنت را چک کنید.";
      hooks.render(false, false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendEmail = async () => {
    if (!pendingVerifyEmail || resendCooldown > 0 || submitting) return;
    setSubmitting(true);
    state.authError = "";
    try {
      const res = await supabaseAuthResendConfirmation(pendingVerifyEmail);
      if (res.ok) {
        setResendCooldown(60);
        showToast("لینک و کد فعال‌سازی دوباره به ایمیل شما ارسال شد");
      } else {
        state.authError = res.rateLimited
          ? "لطفاً یک دقیقه صبر کنید و دوباره درخواست ارسال ایمیل بدهید."
          : "ارسال مجدد ایمیل انجام نشد. چند لحظه بعد امتحان کنید.";
        hooks.render(false, false);
      }
    } catch {
      state.authError = "ارتباط با سرور برای ارسال ایمیل برقرار نشد.";
      hooks.render(false, false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const code = normalizeAccountCode(faDigitsToEn(username));
    if (code !== username) setUsername(code);
    state.authDraftUser = code;
    const errs: { user?: string; pass?: string; confirm?: string } = {};

    if (isReg) {
      if (!isValidEmail(code)) errs.user = "یک آدرس ایمیل معتبر وارد کنید (مثلاً name@gmail.com).";
      const pwErr = validateRegistrationPassword(password, code);
      if (pwErr) errs.pass = pwErr;
    } else {
      if (!code || code.length < 2) errs.user = "ایمیل یا نام کاربری را وارد کنید.";
      if (!password || password.length < 4) errs.pass = "رمز عبور حداقل باید ۴ کاراکتر باشد.";
    }
    if (isReg && password !== confirm) errs.confirm = "تکرار رمز عبور یکسان نیست.";

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      state.authError = "";
      hooks.render(false, false);
      return;
    }

    if (!isReg) {
      const lock = readLockoutState(code);
      if (lock.until > Date.now()) {
        const rem = Math.max(1, Math.ceil((lock.until - Date.now()) / 1000));
        state.authError = `تعداد تلاش‌های ناموفق زیاد بود؛ لطفاً ${enDigitsToFa(rem)} ثانیه دیگر امتحان کنید.`;
        hooks.render(false, false);
        return;
      }
    }

    setSubmitting(true);
    state.authError = "";

    try {
      let remoteRow = null;
      const cfg = getSupabaseConfig();
      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      const localProfilePromise = loadLocalProfile(code);
      const earlyAuthPromise = !isReg && cfg.enabled && isOnline ? supabaseAuthSignIn(code, password) : null;
      const localP = await localProfilePromise;
      let existing = localP;

      let localAuthFallback = false;
      let isLocalRegistration = false;

      const tryOfflineLogin = async (): Promise<boolean> => {
        if (localP.pwHash && localP.pwSalt) {
          const okLocal = await verifyPassword(password, localP.pwSalt, localP.pwHash);
          if (!okLocal) {
            const waitSec = recordAuthFailure(code);
            state.authError =
              waitSec > 0
                ? `نام کاربری یا رمز عبور نادرست است. لطفاً ${enDigitsToFa(waitSec)} ثانیه صبر کنید.`
                : "نام کاربری یا رمز عبور نادرست است.";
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
        if (!existing.displayName || existing.displayName === code) {
          existing.displayName = code.includes("@") ? code.split("@")[0] : code;
        }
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
                ? "این ایمیل قبلاً ثبت شده است. از تب ورود استفاده کنید."
                : regRes.error === "rate_limited"
                  ? "تعداد درخواست‌های ثبت‌نام زیاد بود؛ چند دقیقه دیگر دوباره امتحان کنید."
                  : "ساخت حساب انجام نشد. دوباره تلاش کنید.";
              hooks.render(false, false);
              return;
            }
            if (regRes.needsEmailConfirmation) {
              if (EMAIL_CONFIRMATION_ENABLED) {
                if (regLocalCreds?.hash && regLocalCreds.salt) {
                  existing.pwSalt = regLocalCreds.salt;
                  existing.pwHash = regLocalCreds.hash;
                  if (!existing.displayName || existing.displayName === code) {
                    existing.displayName = code.includes("@") ? code.split("@")[0] : code;
                  }
                  await saveLocalOnly(existing);
                }
                setPendingVerifyEmail(regRes.email || code);
                setResendCooldown(60);
                state.authError = "";
                showToast("لینک یا کد فعال‌سازی به ایمیل شما ارسال شد");
                hooks.render(false, false);
                return;
              }
              // When confirmation UI is paused, try signing in directly or save locally so registration stays unobstructed
              const directSignIn = await supabaseAuthSignIn(code, password).catch(() => null);
              if (!directSignIn?.ok) {
                const ok = await registerLocally();
                if (!ok) return;
              } else {
                regRemoteDone = true;
              }
            } else {
              remoteRow = await supabaseFetchProfile(code).catch((err) => {
                if (isNetworkUnreachableError(err)) return null;
                throw err;
              });
              if (remoteRow?.data) existing = mergeProfiles(localP, remoteRow.data);
              regRemoteDone = true;
            }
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
          if (!existing.displayName || existing.displayName === code) {
            existing.displayName = code.includes("@") ? code.split("@")[0] : code;
          }
          existing.updatedAt = new Date().toISOString();
          await saveLocalOnly(existing);
          pushProfileInBackground(existing);
        }
      } else {
        if (cfg.enabled && isOnline) {
          try {
            const signInRes = await (earlyAuthPromise || supabaseAuthSignIn(code, password));
            if (signInRes.emailNotConfirmed) {
              if (EMAIL_CONFIRMATION_ENABLED) {
                setPendingVerifyEmail(signInRes.email || code);
                state.authError = "ایمیل شما هنوز تأیید نشده است. روی لینک ارسال‌شده کلیک کنید یا کد ۶ رقمی را وارد کنید.";
              } else {
                state.authError = "تأیید ایمیل در سرور برای این حساب فعال است. روی لینک ایمیل بزنید یا از پشتیبانی بخواهید تأیید ایمیل را خاموش کند.";
              }
              hooks.render(false, false);
              return;
            }
            if (signInRes.ok) {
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
              pushProfileInBackground(existing);
              if (syncMeta.state !== "local") syncMeta.state = "synced";
              syncMeta.needsReauth = false;
              syncMeta.lastError = "";
            } else {
              remoteRow = await supabaseFetchProfile(code).catch(() => null);
              const candidateBase = remoteRow?.data ? mergeProfiles(localP, remoteRow.data) : localP;
              if (candidateBase.pwHash && candidateBase.pwSalt) {
                const okLegacy = await verifyPassword(password, candidateBase.pwSalt, candidateBase.pwHash);
                if (!okLegacy) {
                  const waitSec = recordAuthFailure(code);
                  state.authError =
                    waitSec > 0
                      ? `نام کاربری یا رمز عبور نادرست است. لطفاً ${enDigitsToFa(waitSec)} ثانیه صبر کنید.`
                      : "نام کاربری یا رمز عبور نادرست است.";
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
                const waitSec = recordAuthFailure(code);
                state.authError =
                  waitSec > 0
                    ? `نام کاربری یا رمز عبور نادرست است. لطفاً ${enDigitsToFa(waitSec)} ثانیه صبر کنید.`
                    : "نام کاربری یا رمز عبور نادرست است.";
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
          await deleteLocalProfile(LOCAL_GUEST_CODE);
          setHasPendingLocal(false);
        }
      }

      clearAuthFailures(code);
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
      void ensureAllCourseIndexes()
        .then(() => hooks.updateChrome())
        .catch(() => {});
    } catch (err) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const detail = err instanceof Error ? err.message : "";
      console.error("[Scrub Auth]", detail || "auth_error");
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

  const strengthLabel = !password ? "" : pwScore <= 1 ? "ضعیف" : pwScore === 2 ? "متوسط" : "مناسب";

  return (
    <div className="login-shell">
      <div className="login-topbar">
        <span className="login-topbar-note">
          {isNative ? "نسخهٔ اندروید · آمادهٔ مطالعهٔ آفلاین" : "میز مطالعهٔ بالینی Scrub"}
        </span>
        <button
          type="button"
          className="login-theme-btn"
          aria-label={isDark ? "تغییر به حالت روز" : "تغییر به حالت شب"}
          title={isDark ? "حالت روز" : "حالت شب"}
          onClick={(e) => toggleTheme(e.currentTarget)}
        >
          <img
            src={isDark ? "icons/sections/lamp_light.svg?v=84" : "icons/sections/lamp_night.svg?v=84"}
            alt=""
            width="18"
            height="18"
            aria-hidden="true"
          />
          <span>{isDark ? "حالت روز" : "حالت شب"}</span>
        </button>
      </div>

      <div className="login-grid">
        <div className="login-card">
          <div className="login-brand-head">
            <div className="login-emblem">
              <img src={getActiveLogoSrc()} alt="Scrub" width="60" height="60" />
            </div>
            <div className="login-brand-text">
              <h1 className="login-title" dir="ltr">
                Scrub
              </h1>
              <p className="login-tagline">درسنامه، تست و مرور بالینی در یک فضا</p>
            </div>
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

          {EMAIL_CONFIRMATION_ENABLED && pendingVerifyEmail ? (
            <form onSubmit={(e) => void handleVerifyOtp(e)} noValidate>
              <div className="login-local-notice" role="status">
                ایمیل فعال‌سازی به نشانی <bdi dir="ltr">{pendingVerifyEmail}</bdi> ارسال شد. روی لینک فعال‌سازی بزنید یا کد ۶ رقمی را وارد کنید.
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="loginOtpInput">
                  کد فعال‌سازی ایمیل
                </label>
                <input
                  className="search-input code-mono"
                  id="loginOtpInput"
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  dir="ltr"
                  maxLength={8}
                  placeholder="123456"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                />
              </div>

              {state.authError && (
                <div className="auth-error" role="alert">
                  {state.authError}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary login-submit-btn"
                disabled={submitting}
              >
                {submitting ? "در حال بررسی…" : "تأیید کد و ورود"}
              </button>

              <div className="login-otp-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={submitting || resendCooldown > 0}
                  onClick={() => void handleResendEmail()}
                >
                  {resendCooldown > 0 ? `ارسال مجدد (${enDigitsToFa(resendCooldown)} ثانیه)` : "ارسال مجدد ایمیل"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={submitting}
                  onClick={() => {
                    setPendingVerifyEmail("");
                    setOtpCode("");
                    state.authError = "";
                    state.authMode = "login";
                    hooks.render(false, false);
                  }}
                >
                  بازگشت به ورود
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="loginCodeInput">
                  {isReg ? "ایمیل" : "ایمیل یا نام کاربری"}
                </label>
                <input
                  className="search-input code-mono login-field-input"
                  id="loginCodeInput"
                  name={isReg ? "email" : "username"}
                  type={isReg ? "email" : "text"}
                  inputMode={isReg ? "email" : "text"}
                  autoComplete={isReg ? "email" : "username"}
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  maxLength={128}
                  placeholder="name@gmail.com"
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
                    className="search-input login-field-input"
                    id="loginPassInput"
                    name="password"
                    type={showPass ? "text" : "password"}
                    autoComplete={isReg ? "new-password" : "current-password"}
                    dir="ltr"
                    maxLength={128}
                    placeholder={isReg ? "حداقل ۸ کاراکتر (حرف بزرگ، کوچک و عدد)" : "رمز عبور"}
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

                {isReg && (
                  <div className="login-pw-meter" aria-live="polite">
                    <div className="login-pw-bars" aria-hidden="true">
                      <span className={`login-pw-seg ${pwScore >= 1 ? (pwScore === 1 ? "is-low" : pwScore === 2 ? "is-mid" : "is-ok") : ""}`} />
                      <span className={`login-pw-seg ${pwScore >= 2 ? (pwScore === 2 ? "is-mid" : "is-ok") : ""}`} />
                      <span className={`login-pw-seg ${pwScore >= 3 ? "is-ok" : ""}`} />
                      {strengthLabel && <span className={`login-pw-lvl is-s${pwScore}`}>{strengthLabel}</span>}
                    </div>
                    <div className="login-pw-rules">
                      <span className={pwRules.minLen ? "is-pass" : ""}>
                        {pwRules.minLen ? "✓" : "•"} ۸+ کاراکتر
                      </span>
                      <span className={pwRules.hasUpper && pwRules.hasLower ? "is-pass" : ""}>
                        {pwRules.hasUpper && pwRules.hasLower ? "✓" : "•"} حرف کوچک و بزرگ
                      </span>
                      <span className={pwRules.hasDigit ? "is-pass" : ""}>
                        {pwRules.hasDigit ? "✓" : "•"} حداقل یک عدد
                      </span>
                    </div>
                  </div>
                )}
                {fieldErrors.pass && <div className="field-error-msg">{fieldErrors.pass}</div>}
              </div>

              {isReg && (
                <div className="form-field">
                  <label className="form-label" htmlFor="loginPassConfirmInput">
                    تکرار رمز عبور
                  </label>
                  <input
                    className="search-input login-field-input"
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
                <span>یا بدون حساب شروع کنید</span>
              </div>

              <button
                type="button"
                className={`btn login-local-btn ${isNative ? "is-apk-ready" : ""}`}
                disabled={submitting}
                onClick={() => void enterLocalMode()}
              >
                {hasPendingLocal ? "ادامه حالت محلی" : "ورود محلی (بدون حساب)"}
              </button>

              <p className="login-local-hint">
                {isNative
                  ? "بدون نیاز به اینترنت وارد شوید؛ پیشرفت شما روی گوشی ذخیره می‌شود و هر زمان وصل شدید با حساب اصلی ادغام می‌گردد."
                  : "اطلاعات فعلاً روی همین دستگاه ذخیره می‌شود و بعداً با ورود به حساب اصلی روی کل حساب ادغام می‌گردد."}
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
          )}
        </div>

        <LoginDeskShowcase />
      </div>
    </div>
  );
}
