import type { AppView, Profile } from "../types";
import { lsGet, lsSet, saveAndSync } from "./storage";
import { hooks, modalState, notify, state } from "./store";

export interface SiteGuideStep {
  id: string;
  view: AppView;
  selectors: string[];
  title: string;
  description: string;
  label: string;
  prepare?: () => void;
}

export const SITE_GUIDE_SEEN_KEY_PREFIX = "elitemd_site_guide_seen_v1:";

export const SITE_GUIDE_STEPS: readonly SiteGuideStep[] = [
  {
    id: "hub-sections",
    view: "hub",
    selectors: [".hub-square-grid"],
    label: "بخش‌ها",
    title: "بخش‌های اصلی برنامه",
    description:
      "از اینجا مستقیم به درسنامه‌های کامل (Deep)، مرور سریع (Flash)، تست‌ها (Quiz)، کتاب‌های بالینی (M.D) و بانک ذخیره (Bank) می‌روید."
  },
  {
    id: "hub-search",
    view: "hub",
    selectors: [".hub-search-shell", ".hub-search-bar"],
    label: "جستجو",
    title: "جستجوی سریع مباحث",
    description:
      "با لمس ذره‌بین یا زدن کلید / روی کیبورد، نام درس، فصل یا مبحث را جستجو کنید و همان لحظه به صفحه موردنظر بروید."
  },
  {
    id: "hub-resume",
    view: "hub",
    selectors: [".btn-resume-compact"],
    label: "ادامه",
    title: "ادامه از آخرین نقطه",
    description:
      "آخرین درس و صفحه‌ای که می‌خواندید اینجا نگه داشته می‌شود تا بدون گشتن در فهرست، دقیقاً از همان‌جا ادامه دهید."
  },
  {
    id: "topbar-stats",
    view: "hub",
    selectors: [".context-stats"],
    label: "نوار بالا",
    title: "پیوستگی، امتیاز، تایمر و پوسته",
    description:
      "روزهای پیوسته مطالعه، امتیاز امروز، شمارنده زمان مطالعه و دکمه تغییر حالت روشن و شب همیشه در نوار بالای صفحه در دسترس هستند."
  },
  {
    id: "learning-modes",
    view: "learning",
    selectors: [".learning-square-grid", "#appRoot"],
    label: "یادگیری",
    title: "انتخاب Deep یا Flash",
    description:
      "در Deep متن کامل و عمیق هر فصل را می‌خوانید و در Flash خلاصه سریع پیش از امتحان را مرور می‌کنید. با دو بار لمس هر پاراگراف یا ردیف جدول، آن نکته در Bank ذخیره می‌شود.",
    prepare: () => {
      state.selectedCourseId = null;
      state.expandedUnitId = null;
    }
  },
  {
    id: "quiz-hub",
    view: "quiz",
    selectors: [".quiz-active-shell", ".view-header-bar", "#appRoot"],
    label: "تست",
    title: "تست‌ها و هایلایت پاسخنامه",
    description:
      "تست‌ها را فصل‌به‌فصل، ترکیبی یا به شکل آزمون حل کنید. پس از انتخاب گزینه، پاسخنامه چهارکارته نمایش داده می‌شود و با دو بار لمس نکات مهم آن هم قابل ذخیره است.",
    prepare: () => {
      state.selectedQuizCourseId = null;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizPeriodOpen = false;
      state.quizCurrentPick = null;
    }
  },
  {
    id: "bank-vault",
    view: "saved",
    selectors: [".segmented-ctrl", ".view-header-bar", "#appRoot"],
    label: "بانک",
    title: "بانک ذخیره شخصی (Bank)",
    description:
      "هایلایت‌های پشت‌سرهم به‌صورت یکجا ادغام می‌شوند و زیر درس، فصل و مبحث خودشان قرار می‌گیرند. با دکمه «مشاهده در درسنامه» دقیقاً به همان بخش برمی‌گردید.",
    prepare: () => {
      state.savedCategory = null;
    }
  },
  {
    id: "profile-stats",
    view: "profile",
    selectors: [".profile-hero-card", ".view-header-bar", "#appRoot"],
    label: "پروفایل",
    title: "آمار و نمودار پیشرفت",
    description:
      "در این صفحه روند روزانه، هفتگی و ماهانه امتیاز و ساعت مطالعه همراه با درصد پیشرفت درس‌ها نمایش داده می‌شود."
  },
  {
    id: "settings-panel",
    view: "settings",
    selectors: [".settings-guide-row", ".settings-sheet-wrap", "#appRoot"],
    label: "تنظیمات",
    title: "شخصی‌سازی و اجرای دوباره راهنما",
    description:
      "اندازه دقیق متن، پوسته، اهداف روزانه، بروزرسانی برنامه و پشتیبان‌گیری اینجا قرار دارند. هر زمان خواستید می‌توانید همین راهنما را از ردیف «راهنمای سایت» دوباره اجرا کنید."
  }
];

export function hasSeenSiteGuidePrompt(profile: Profile | null | undefined, userCode: string): boolean {
  const code = userCode || profile?.code || "";
  if (!code) return true;
  if (profile?.uiFlags?.siteGuidePromptSeen) return true;
  return Boolean(lsGet(`${SITE_GUIDE_SEEN_KEY_PREFIX}${code}`));
}

export function markSiteGuidePromptSeen(): void {
  const code = state.userCode || state.profile?.code || "";
  if (code) lsSet(`${SITE_GUIDE_SEEN_KEY_PREFIX}${code}`, "1");
  if (state.profile) {
    state.profile.uiFlags = {
      ...(state.profile.uiFlags || {}),
      siteGuidePromptSeen: true
    };
    void saveAndSync(state.profile);
  }
}

export function navigateToGuideStep(stepIdx: number): void {
  const safeIdx = Math.max(0, Math.min(SITE_GUIDE_STEPS.length - 1, stepIdx));
  const step = SITE_GUIDE_STEPS[safeIdx];
  modalState.siteGuideStep = safeIdx;
  if (step.prepare) step.prepare();
  state.view = step.view;
  hooks.render(true, false);
}

export function startSiteGuide(returnView?: AppView): void {
  markSiteGuidePromptSeen();
  modalState.siteGuideReturnView = returnView ?? (state.view === "settings" ? "settings" : null);
  modalState.siteGuideOpen = true;
  navigateToGuideStep(0);
}

export function closeSiteGuide(restoreReturnView = true): void {
  const backView = restoreReturnView ? modalState.siteGuideReturnView : null;
  modalState.siteGuideOpen = false;
  modalState.siteGuideStep = 0;
  modalState.siteGuideReturnView = null;
  if (backView && state.view !== backView) {
    state.view = backView;
    hooks.render(true, false);
    return;
  }
  notify();
}
