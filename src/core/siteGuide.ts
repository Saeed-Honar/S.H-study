import type { IconName } from "./icons";
import { isNativeApp } from "./native";
import type { Profile } from "../types";
import { lsGet, lsSet, saveAndSync } from "./storage";
import { hooks, modalState, notify, state } from "./store";

export interface SiteGuideItem {
  id: string;
  icon: IconName;
  title: string;
  description: string;
  cue?: { label: string; kind: "key" | "gesture" };
  action?: {
    label: string;
    run: () => void;
  };
}

export const SITE_GUIDE_SEEN_KEY_PREFIX = "elitemd_site_guide_seen_v1:";

export function getSiteGuideItems(): SiteGuideItem[] {
  const items: SiteGuideItem[] = [
    {
      id: "bank-highlight",
      icon: "highlightsVault",
      title: "ذخیره در Bank با دو بار لمس",
      description:
        "روی هر پاراگراف درسنامه، ردیف جدول یا نکته پاسخنامه دو بار بزنید تا ذخیره شود. موارد پشت‌سرهم خودبه‌خود یکی می‌شوند و با «مشاهده در درسنامه» به همان خط برمی‌گردید.",
      cue: { label: "دو بار لمس", kind: "gesture" },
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
      id: "direct-search",
      icon: "search",
      title: "جستجوی مستقیم روی عنوان‌ها",
      description:
        "به‌جای گشتن بین فصل‌ها، نام بیماری، نشانه یا دارو را بزنید تا مستقیم به همان مبحث بروید.",
      cue: { label: "کلید /", kind: "key" },
      action: {
        label: "جستجو",
        run: () => {
          closeSiteGuide();
          modalState.searchOpen = true;
          notify();
        }
      }
    },
    {
      id: "quiz-review",
      icon: "quiz",
      title: "پاسخنامه چهارکارته و برگشت به تست",
      description:
        "پس از انتخاب گزینه در Quiz، دلیل گزینه درست و علت رد سه گزینه دیگر جدا نمایش داده می‌شود. اگر به درسنامه بروید، دکمه «بازگشت به تست» شما را به همان سؤال برمی‌گرداند.",
      action: {
        label: "رفتن به Quiz",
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
      id: "modes-and-reading",
      icon: "learning",
      title: "Deep، Flash و اندازه دقیق متن",
      description:
        "برای خواندن بار اول از Deep و برای مرور سریع شب امتحان از Flash استفاده کنید؛ پیشرفت هر دو مشترک است. اندازه دقیق متن هم از خط‌کش تنظیمات قابل تغییر است.",
      action: isNativeApp()
        ? undefined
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
  return items;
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
