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
    id: "hub-search",
    view: "hub",
    selectors: [".hub-search-shell", ".hub-search-bar"],
    label: "جستجو",
    title: "پرش مستقیم روی عنوان‌ها",
    description:
      "به‌جای گشتن در فهرست فصل‌ها، نام بیماری، نشانه یا دارو را اینجا بزنید (روی کیبورد با کلید /). نتایج مستقیم به همان عنوان می‌پرند."
  },
  {
    id: "learning-modes",
    view: "learning",
    selectors: [".learning-square-grid", "#appRoot"],
    label: "Deep و Flash",
    title: "دو نسخه برای هر فصل",
    description:
      "برای یادگیری بار اول وارد Deep شوید و برای مرور سریع شب امتحان به Flash بروید؛ پیشرفت و هایلایت‌های شما در هر دو یکپارچه می‌ماند.",
    prepare: () => {
      state.selectedCourseId = null;
      state.expandedUnitId = null;
    }
  },
  {
    id: "bank-highlight",
    view: "saved",
    selectors: [".segmented-ctrl", ".view-header-bar", "#appRoot"],
    label: "هایلایت",
    title: "دو بار لمس برای ذخیره در Bank",
    description:
      "در هر درسنامه یا پاسخنامه تست، روی پاراگراف یا ردیف جدول دو بار لمس کنید تا اینجا ذخیره شود. موارد پشت‌سرهم ادغام می‌شوند و با «مشاهده در درسنامه» دقیقاً به همان خط برمی‌گردید.",
    prepare: () => {
      state.savedCategory = null;
    }
  },
  {
    id: "settings-tools",
    view: "settings",
    selectors: [".font-dial", ".settings-guide-row", ".settings-sheet-wrap", "#appRoot"],
    label: "شخصی‌سازی",
    title: "فونت دقیق، آفلاین و اجرای دوباره",
    description:
      "اندازه متن مطالعه را همین‌جا با خط‌کش تنظیم کنید. دانلود بخش‌های آفلاین، پشتیبان‌گیری و اجرای دوباره همین راهنما هم از همین صفحه انجام می‌شود."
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
