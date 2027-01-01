import type { IconName } from "./icons";
import { isNativeApp } from "./native";
import type { Profile } from "../types";
import { lsGet, lsSet, saveAndSync } from "./storage";
import { hooks, modalState, notify, state } from "./store";

export type SiteGuideSectionId = "overview" | "study" | "bank" | "quiz" | "search" | "settings";

export interface SiteGuideSection {
  id: SiteGuideSectionId;
  icon: IconName;
  tabLabel: string;
  title: string;
  lead: string;
  action?: {
    label: string;
    run: () => void;
  };
}

export const SITE_GUIDE_SEEN_KEY_PREFIX = "elitemd_site_guide_seen_v1:";

export function getSiteGuideSections(): SiteGuideSection[] {
  return [
    {
      id: "overview",
      icon: "compass",
      tabLabel: "نقشه برنامه",
      title: "ساختار Scrub در یک نگاه",
      lead: "پنج بخش اصلی بدون شلوغی؛ از مطالعه عمیق تا مرور شب امتحان و تست‌زنی همه در یک مسیر پیوسته قرار دارند."
    },
    {
      id: "study",
      icon: "learning",
      tabLabel: "مطالعه",
      title: "Deep و Flash با پیشرفت مشترک",
      lead: "یک مبحث را بار اول در Deep کامل بخوانید و شب امتحان همان مبحث را در Flash سریع مرور کنید. پیشرفت هر دو به هم متصل است.",
      action: {
        label: "رفتن به Learning",
        run: () => {
          closeSiteGuide();
          state.selectedCourseId = null;
          state.view = "learning";
          hooks.render(true, true);
        }
      }
    },
    {
      id: "bank",
      icon: "highlightsVault",
      tabLabel: "هایلایت و Bank",
      title: "ذخیره سریع نکته و جدول با دو بار لمس",
      lead: "نیازی به انتخاب متن نیست؛ روی هر پاراگراف، ردیف جدول یا نکته پاسخنامه دو بار بزنید تا با نشانی دقیق فصل و تیتر در Bank جمع شود.",
      action: {
        label: "باز کردن Bank",
        run: () => {
          closeSiteGuide();
          state.savedCategory = null;
          state.view = "saved";
          hooks.render(true, true);
        }
      }
    },
    {
      id: "quiz",
      icon: "quiz",
      tabLabel: "تست و پاسخنامه",
      title: "پاسخنامه چهارکارته و بازگشت به تست",
      lead: "بعد از انتخاب گزینه، دلیل درست‌بودن پاسخ و علت رد سه گزینه دیگر جداگانه می‌آید. اگر وسط تست سراغ درسنامه بروید، مسیرتان گم نمی‌شود.",
      action: {
        label: "شروع Quiz",
        run: () => {
          closeSiteGuide();
          state.selectedQuizCourseId = null;
          state.quizMode = null;
          state.quizExamGroup = null;
          state.quizChapterId = null;
          state.quizLessonId = null;
          state.quizPaletteOpen = false;
          state.quizPeriodOpen = false;
          state.quizCurrentPick = null;
          state.view = "quiz";
          hooks.render(true, true);
        }
      }
    },
    {
      id: "search",
      icon: "search",
      tabLabel: "جستجو و میانبرها",
      title: "جستجوی عنوانی و کلیدهای سریع",
      lead: "جستجو روی نام مبحث، تیترها و زیرتیترها تمرکز دارد تا به‌جای ده‌ها نتیجه پراکنده، سریع به همان مبحث برسید.",
      action: {
        label: "باز کردن جستجو",
        run: () => {
          closeSiteGuide();
          modalState.searchOpen = true;
          notify();
        }
      }
    },
    {
      id: "settings",
      icon: "settings",
      tabLabel: "خوانایی و آفلاین",
      title: "اندازه دقیق متن، آفلاین و آپدیت بی‌صدا",
      lead: "اندازه فونت به‌صورت پیش‌فرض متناسب با گوشی یا تبلت و لپ‌تاپ تنظیم است و هر زمان با خط‌کش تنظیمات قابل تغییر دقیق است.",
      action: isNativeApp()
        ? {
            label: "تنظیمات",
            run: () => {
              closeSiteGuide();
              state.view = "settings";
              hooks.render(true, true);
            }
          }
        : {
            label: "مدیریت آفلاین",
            run: () => {
              closeSiteGuide();
              modalState.offlineOpen = true;
              notify();
            }
          }
    }
  ];
}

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

export function openSiteGuide(): void {
  markSiteGuidePromptSeen();
  modalState.siteGuideOpen = true;
  notify();
}

export function closeSiteGuide(): void {
  markSiteGuidePromptSeen();
  modalState.siteGuideOpen = false;
  notify();
}
