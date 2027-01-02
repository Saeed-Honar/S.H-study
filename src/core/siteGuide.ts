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
      tabLabel: "نقشهٔ برنامه",
      title: "ساختار Scrub در یک نگاه",
      lead: "پنج بخش اصلی بدون شلوغی؛ روی هر بخش پایین بزنید تا نقش دقیق آن را در مسیر مطالعه و مرور ببینید."
    },
    {
      id: "study",
      icon: "learning",
      tabLabel: "مطالعه",
      title: "Deep و Flash با پیشرفت مشترک",
      lead: "مبحث را بار اول در Deep کامل بخوانید و شب امتحان در Flash سریع مرور کنید. بین نمای اسلایدی و یکجا هم هر لحظه می‌توانید جابه‌جا شوید.",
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
      title: "ذخیرهٔ نکته و جدول با دو بار لمس",
      lead: "روی هر پاراگراف، ردیف جدول یا نکتهٔ پاسخنامه دو بار بزنید تا با نشانی فصل و تیتر در Bank جمع شود. پاراگراف‌های پشت‌سرهم خودکار به هم متصل می‌شوند.",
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
      title: "پاسخنامهٔ چهارکارته و بازگشت به تست",
      lead: "گزینه را انتخاب کنید تا دلیل پاسخ درست و علت رد سه گزینهٔ دیگر جداگانه نمایش داده شود. پس از پاسخ، دکمهٔ اطلاعات سؤال و مرور درسنامه فعال می‌شود.",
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
      title: "جستجوی عنوان‌محور و کلیدهای سریع",
      lead: "جستجو روی نام مبحث، تیترها و زیرتیترها تمرکز دارد تا به‌جای ده‌ها نتیجهٔ پراکنده، مستقیم به همان مبحث برسید.",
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
      title: "اندازهٔ دقیق متن، تم و همگام‌سازی آرام",
      lead: "همین‌جا اندازهٔ متن و حالت شب/روز را امتحان و مستقیم در برنامه اعمال کنید؛ همگام‌سازی ابری هم بدون مزاحمت در پس‌زمینه انجام می‌شود.",
      action: isNativeApp()
        ? {
            label: "رفتن به تنظیمات",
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
