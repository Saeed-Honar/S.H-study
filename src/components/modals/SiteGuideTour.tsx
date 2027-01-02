import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BOOK_SIZE_KEY, THEME_KEY } from "../../core/constants";
import { transitionThemeCircular } from "../../core/motion";
import { isNativeApp, syncNativeStatusBar } from "../../core/native";
import {
  closeSiteGuide,
  getSiteGuideSections,
  hasSeenSiteGuidePrompt,
  markSiteGuidePromptSeen,
  openSiteGuide,
  type SiteGuideSectionId
} from "../../core/siteGuide";
import { lsSet } from "../../core/storage";
import { modalState, notify, state, ui } from "../../core/store";
import {
  BOOK_SIZE_MAX,
  BOOK_SIZE_MIN,
  BOOK_SIZE_STEP,
  enDigitsToFa,
  getActiveLogoSrc,
  getBookSizeLabelFa,
  isIOSBrowser,
  parseBookSizePx,
  showToast
} from "../../core/utils";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Icon } from "../Icon";

export function SiteGuideWelcomeModal() {
  const [dismissedSession, setDismissedSession] = useState(false);

  const blockingModalOpen = Boolean(
    modalState.siteGuideOpen ||
      modalState.noteTarget ||
      modalState.refsOpen ||
      modalState.searchOpen ||
      modalState.qchartTarget ||
      modalState.offlineOpen ||
      modalState.lightboxSrc ||
      modalState.screenLoaderMsg ||
      modalState.updateAvailableVersion
  );

  const shouldShow = Boolean(
    state.isAuthenticated &&
      state.view === "hub" &&
      state.profile &&
      !dismissedSession &&
      !blockingModalOpen &&
      !hasSeenSiteGuidePrompt(state.profile, state.userCode)
  );

  const skip = useCallback(() => {
    setDismissedSession(true);
    markSiteGuidePromptSeen();
    notify();
  }, []);

  const open = useCallback(() => {
    setDismissedSession(true);
    openSiteGuide();
  }, []);

  const modalRef = useModalA11y(shouldShow, skip);

  if (!shouldShow) return null;

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open site-guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="siteGuideWelcomeTitle"
      aria-describedby="siteGuideWelcomeDesc"
    >
      <div className="modal site-guide-welcome-card">
        <div className="site-guide-head">
          <div className="sg-welcome-brand">
            <img src={getActiveLogoSrc()} alt="Scrub" width="40" height="40" className="sg-welcome-logo" />
            <div>
              <h2 className="site-guide-title" id="siteGuideWelcomeTitle">
                آشنایی سریع با <bdi dir="ltr">Scrub</bdi>
              </h2>
              <span className="sg-welcome-time">مرور تعاملی · کمتر از ۱ دقیقه</span>
            </div>
          </div>
          <button type="button" className="site-guide-close" aria-label="بستن" onClick={skip}>
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>

        <p className="site-guide-lead" id="siteGuideWelcomeDesc">
          چند قابلیت کلیدی که مطالعه و تست‌زنی را سریع‌تر می‌کند؛ هر زمان بخواهید دوباره از بخش تنظیمات قابل دسترسی است.
        </p>

        <ul className="sg-welcome-highlights">
          <li>
            <span className="sg-wh-ico" aria-hidden="true">
              <Icon name="highlightsVault" className="ico-slot-xs" />
            </span>
            <span>ذخیرهٔ پاراگراف، ردیف جدول و پاسخنامه با دو بار لمس در Bank</span>
          </li>
          <li>
            <span className="sg-wh-ico" aria-hidden="true">
              <Icon name="quiz" className="ico-slot-xs" />
            </span>
            <span>پاسخنامهٔ چهارکارته با رفت‌وبرگشت بی‌وقفه به درسنامه</span>
          </li>
          <li>
            <span className="sg-wh-ico" aria-hidden="true">
              <Icon name="settings" className="ico-slot-xs" />
            </span>
            <span>تنظیم دقیق اندازهٔ متن، حالت شب و مطالعهٔ آفلاین</span>
          </li>
        </ul>

        <div className="site-guide-welcome-actions">
          <button type="button" className="btn btn-primary" onClick={open}>
            شروع راهنمای تعاملی
          </button>
          <button type="button" className="btn" onClick={skip}>
            فعلاً نه
          </button>
        </div>
      </div>
    </div>
  );
}

interface HubMapItem {
  key: string;
  icon: "learning" | "quiz" | "practice" | "highlightsVault" | "profile";
  role: string;
  detail: string;
  tone: "teal" | "accent" | "ochre" | "ok" | "muted";
  targetTab?: SiteGuideSectionId;
}

const HUB_MAP_ITEMS: HubMapItem[] = [
  {
    key: "Learning",
    icon: "learning",
    role: "درسنامه‌های Deep و Flash",
    detail: "فصل‌بندی استاندارد دروس بالینی؛ پیشرفت شما در نسخهٔ جامع (Deep) و مرور سریع (Flash) مشترک ثبت می‌شود.",
    tone: "teal",
    targetTab: "study"
  },
  {
    key: "Quiz",
    icon: "quiz",
    role: "آزمون و پاسخنامهٔ چهارکارته",
    detail: "تست‌های فصل‌بندی‌شده و آزمون‌های دوره‌ای با پاسخنامهٔ تفکیکی و دکمهٔ بازگشت به تست پس از مرور درسنامه.",
    tone: "accent",
    targetTab: "quiz"
  },
  {
    key: "M.D",
    icon: "practice",
    role: "مهارت و معاینهٔ بالینی",
    detail: "مرجع کاربردی معاینهٔ فیزیکی (McGee و Bates) همراه با جداول حساسیت/ویژگی و امکان هایلایت در Bank.",
    tone: "ochre",
    targetTab: "bank"
  },
  {
    key: "Bank",
    icon: "highlightsVault",
    role: "هایلایت‌ها و تست‌های نشان‌شده",
    detail: "نکات پیوسته خودکار به هم می‌چسبند و بر اساس درس، فصل و مبحث مرتب می‌شوند؛ زمان مرور آن هم در مطالعه ثبت می‌شود.",
    tone: "ok",
    targetTab: "bank"
  },
  {
    key: "Profile",
    icon: "profile",
    role: "روند مطالعه و آمار",
    detail: "ساعت مطالعهٔ روزانه، پیوستگی مطالعه (Streak)، درصد پیشرفت هر درس و خروجی پشتیبان.",
    tone: "muted",
    targetTab: "settings"
  }
];

function OverviewPreview({ onJumpTab }: { onJumpTab: (id: SiteGuideSectionId) => void }) {
  const [selectedKey, setSelectedKey] = useState<string>("Learning");
  const activeItem = HUB_MAP_ITEMS.find((it) => it.key === selectedKey) || HUB_MAP_ITEMS[0];

  return (
    <div className="sg-stage-stack">
      <div className="sg-map-grid" role="listbox" aria-label="انتخاب بخش برنامه">
        {HUB_MAP_ITEMS.map((it) => {
          const isSelected = it.key === activeItem.key;
          return (
            <button
              key={it.key}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`sg-map-tile is-${it.tone} ${isSelected ? "is-selected" : ""}`}
              onClick={() => setSelectedKey(it.key)}
            >
              <span className="sg-map-ico" aria-hidden="true">
                <Icon name={it.icon} className="ico-slot-sm" />
              </span>
              <div className="sg-map-copy">
                <strong dir="ltr">{it.key}</strong>
                <span>{it.role}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="sg-map-detail" aria-live="polite">
        <div className="sg-map-detail-head">
          <strong dir="ltr">{activeItem.key}</strong>
          {activeItem.targetTab && (
            <button
              type="button"
              className="sg-inline-reset"
              onClick={() => onJumpTab(activeItem.targetTab!)}
            >
              دیدن نمونهٔ تعاملی ←
            </button>
          )}
        </div>
        <p className="sg-map-detail-body">{activeItem.detail}</p>
      </div>

      <div className="sg-flow-card">
        <div className="sg-flow-card-head">مسیر پیشنهادی برای بستن یک فصل</div>
        <div className="sg-flow-steps">
          <div className="sg-flow-step">
            <span className="sg-step-num">۱</span>
            <span>مطالعه در <bdi dir="ltr">Deep</bdi> یا <bdi dir="ltr">Flash</bdi></span>
          </div>
          <span className="sg-flow-arrow" aria-hidden="true">←</span>
          <div className="sg-flow-step">
            <span className="sg-step-num">۲</span>
            <span>نشان‌گذاری در <bdi dir="ltr">Bank</bdi></span>
          </div>
          <span className="sg-flow-arrow" aria-hidden="true">←</span>
          <div className="sg-flow-step">
            <span className="sg-step-num">۳</span>
            <span>تثبیت با <bdi dir="ltr">Quiz</bdi></span>
          </div>
        </div>
      </div>
    </div>
  );
}

const STUDY_DEMO_SLIDES = [
  {
    heading: "دق، لمس و فریمیتوس قفسهٔ سینه",
    deep: "در معاینهٔ قفسهٔ سینه، دق برای تعیین محل دیافراگم و افتراق مایع از هوا به‌کار می‌رود. دق مات در افیوژن پلور یا تراکم پارانشیم شنیده می‌شود و در مقابل، دق هیپررزونانس نشانهٔ افزایش هوا است.",
    flash: [
      "دق مات: افیوژن پلور، تراکم پارانشیم، توده و بالارفتن دیافراگم.",
      "دق هیپررزونانس: پنوموتوراکس و پرهوایی ریه.",
      "فریمیتوس: در تراکم افزایش و در افیوژن یا پنوموتوراکس کاهش می‌یابد."
    ]
  },
  {
    heading: "سمع صداهای اضافی ریه",
    deep: "کراکل‌های اواخر دم اغلب در فیبروز بینابینی و ادم ریوی شنیده می‌شوند و با سرفه برطرف نمی‌شوند؛ در حالی که ویزینگ بازدمی شاخص باریک‌شدن راه‌های هوایی در آسم و COPD است.",
    flash: [
      "کراکل اواخر دم: ادم ریوی، فیبروز بینابینی، پنومونی.",
      "ویزینگ بازدمی: آسم و انسداد راه‌های هوایی.",
      "استریدور دمی: انسداد راه هوایی فوقانی (اورژانسی)."
    ]
  }
];

function StudyPreview() {
  const [mode, setMode] = useState<"deep" | "flash">("deep");
  const [layout, setLayout] = useState<"slide" | "full">("slide");
  const [slideIdx, setSlideIdx] = useState(0);
  const currentSlide = STUDY_DEMO_SLIDES[slideIdx];

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <div className="sg-mock-controls">
            <div className="segmented-ctrl sg-mini-seg" role="tablist" aria-label="پیش‌نمایش حالت مطالعه">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "deep"}
                className={`seg-btn ${mode === "deep" ? "active" : ""}`}
                onClick={() => setMode("deep")}
              >
                Deep
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "flash"}
                className={`seg-btn ${mode === "flash" ? "active" : ""}`}
                onClick={() => setMode("flash")}
              >
                Flash
              </button>
            </div>
            <div className="segmented-ctrl sg-mini-seg" role="tablist" aria-label="نحوهٔ نمایش درسنامه">
              <button
                type="button"
                role="tab"
                aria-selected={layout === "slide"}
                className={`seg-btn ${layout === "slide" ? "active" : ""}`}
                onClick={() => setLayout("slide")}
              >
                اسلایدی
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={layout === "full"}
                className={`seg-btn ${layout === "full" ? "active" : ""}`}
                onClick={() => setLayout("full")}
              >
                یکجا
              </button>
            </div>
          </div>
          <span className="sg-mock-crumb">ریه · فصل ۱</span>
        </div>

        <div className={`sg-mock-body ${layout === "full" ? "is-full-scroll" : ""}`}>
          {(layout === "full" ? STUDY_DEMO_SLIDES : [currentSlide]).map((sl) => (
            <div key={sl.heading} className="sg-slide-block">
              <div className="sg-mock-heading">{sl.heading}</div>
              {mode === "deep" ? (
                <p className="sg-mock-prose">{sl.deep}</p>
              ) : (
                <ul className="sg-mock-bullets">
                  {sl.flash.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>

        {layout === "slide" && (
          <div className="sg-mock-foot">
            <button
              type="button"
              className="sg-mock-btn is-prev"
              disabled={slideIdx === 0}
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
            >
              قبلی
            </button>
            <span className="sg-mock-dots" aria-hidden="true">
              {STUDY_DEMO_SLIDES.map((_, i) => (
                <i key={i} className={i === slideIdx ? "is-on" : ""} />
              ))}
            </span>
            <button
              type="button"
              className="sg-mock-btn is-next"
              disabled={slideIdx === STUDY_DEMO_SLIDES.length - 1}
              onClick={() => setSlideIdx((i) => Math.min(STUDY_DEMO_SLIDES.length - 1, i + 1))}
            >
              بعدی
            </button>
          </div>
        )}
      </div>

      <div className="sg-note-grid">
        <div className="sg-mini-note">
          <strong>حالت اسلایدی</strong>
          <span>تمرکز روی یک مبحث در هر صفحه؛ با دکمه‌های قبلی/بعدی یا کلیدهای جهت‌دار ورق بزنید.</span>
        </div>
        <div className="sg-mini-note">
          <strong>حالت یکجا</strong>
          <span>نمایش پیوستهٔ کل فصل برای مرور سریع و اسکرول آزاد بدون تغییر صفحه.</span>
        </div>
      </div>
    </div>
  );
}

function BankPreview() {
  const [para1Saved, setPara1Saved] = useState(true);
  const [para2Saved, setPara2Saved] = useState(false);
  const [rowSaved, setRowSaved] = useState(false);
  const [lastFeedback, setLastFeedback] = useState("");
  const tapRef = useRef<{ key: string; t: number }>({ key: "", t: 0 });
  const toggleRef = useRef<{ key: string; t: number }>({ key: "", t: 0 });

  const toggleOnce = (key: "p1" | "p2" | "row") => {
    const now = Date.now();
    if (toggleRef.current.key === key && now - toggleRef.current.t < 380) return;
    toggleRef.current = { key, t: now };
    if (key === "p1") {
      setPara1Saved((v) => {
        setLastFeedback(!v ? "پاراگراف اول ذخیره شد" : "از Bank برداشته شد");
        return !v;
      });
    } else if (key === "p2") {
      setPara2Saved((v) => {
        setLastFeedback(!v ? "به پاراگراف قبلی متصل شد" : "از Bank برداشته شد");
        return !v;
      });
    } else {
      setRowSaved((v) => {
        setLastFeedback(!v ? "ردیف جدول ذخیره شد" : "از Bank برداشته شد");
        return !v;
      });
    }
  };

  const handleTap = (key: "p1" | "p2" | "row") => {
    const now = Date.now();
    if (tapRef.current.key === key && now - tapRef.current.t < 380) {
      tapRef.current = { key: "", t: 0 };
      toggleOnce(key);
    } else {
      tapRef.current = { key, t: now };
    }
  };

  const mergedCount = (para1Saved ? 1 : 0) + (para2Saved ? 1 : 0);

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">روی هر پاراگراف یا ردیف جدول دو بار بزنید</span>
          <span className="site-guide-cue is-gesture">{lastFeedback || "دو بار لمس"}</span>
        </div>
        <div className="sg-mock-body sg-bank-demo-body">
          <div
            role="button"
            tabIndex={0}
            aria-pressed={para1Saved}
            className={`sg-demo-sample ${para1Saved ? "is-saved" : ""}`}
            onClick={() => handleTap("p1")}
            onDoubleClick={() => toggleOnce("p1")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleOnce("p1");
              }
            }}
          >
            دق هیپررزونانس نشانهٔ افزایش هوا است و در پنوموتوراکس دیده می‌شود.
          </div>

          <div
            role="button"
            tabIndex={0}
            aria-pressed={para2Saved}
            className={`sg-demo-sample ${para2Saved ? "is-saved" : ""}`}
            onClick={() => handleTap("p2")}
            onDoubleClick={() => toggleOnce("p2")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleOnce("p2");
              }
            }}
          >
            پاراگراف بعدی را هم دو بار بزنید تا ببینید چطور به مورد قبلی متصل و یک‌جا ذخیره می‌شود.
          </div>

          <div className="sg-demo-table-wrap">
            <table className="sg-demo-table">
              <thead>
                <tr>
                  <th>یافته</th>
                  <th>تفسیر سریع</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  role="button"
                  tabIndex={0}
                  aria-pressed={rowSaved}
                  className={rowSaved ? "is-saved" : ""}
                  onClick={() => handleTap("row")}
                  onDoubleClick={() => toggleOnce("row")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleOnce("row");
                    }
                  }}
                >
                  <td>کاهش فریمیتوس</td>
                  <td>افیوژن پلور یا پنوموتوراکس</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="sg-bank-card-preview">
        <div className="sg-bank-card-head">
          <span className="sg-bank-crumb">
            ریه · فصل ۱ · دق، لمس و فریمیتوس
            {mergedCount > 1 && <span className="sg-merged-pill">{enDigitsToFa(mergedCount)} مورد پیوسته</span>}
          </span>
          <span className="sg-bank-jump">مشاهده در درسنامه</span>
        </div>
        {para1Saved || para2Saved || rowSaved ? (
          <div className="sg-bank-saved-items">
            {(para1Saved || para2Saved) && (
              <div className="sg-bank-chip">
                {para1Saved && "دق هیپررزونانس نشانهٔ افزایش هوا است و در پنوموتوراکس دیده می‌شود."}
                {para1Saved && para2Saved && " "}
                {para2Saved && "پاراگراف بعدی به صورت پیوسته در همین کارت ادغام شد."}
              </div>
            )}
            {rowSaved && (
              <div className="sg-bank-chip">ردیف جدول: کاهش فریمیتوس ← افیوژن پلور یا پنوموتوراکس</div>
            )}
          </div>
        ) : (
          <div className="sg-bank-empty">هنوز موردی ذخیره نشده؛ روی هر بخش بالا دو بار بزنید.</div>
        )}
      </div>
    </div>
  );
}

const QUIZ_DEMO_OPTIONS = [
  { key: "الف", text: "افیوژن پلور", note: "در افیوژن پلور، دق مات است و فریمیتوس کاهش می‌یابد." },
  { key: "ب", text: "پنوموتوراکس", note: "" },
  { key: "ج", text: "تراکم پارانشیم ریه", note: "در تراکم پارانشیم، دق مات و فریمیتوس افزایش‌یافته است." },
  { key: "د", text: "بالارفتن دیافراگم", note: "بالارفتن دیافراگم سبب ماتی دق در قاعدهٔ ریه می‌شود." }
];

function QuizPreview() {
  const [picked, setPicked] = useState<number | null>(null);
  const [inLessonJump, setInLessonJump] = useState(false);
  const correctIdx = 1;

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">
            {inLessonJump ? "مرور درسنامهٔ مرتبط (موقتی)" : "گزینه را انتخاب کنید تا پاسخنامه باز شود"}
          </span>
          <div className="sg-mock-bar-end">
            {picked !== null && !inLessonJump && (
              <span className="sg-info-badge" title="اطلاعات سؤال فقط پس از پاسخ نمایان می‌شود">
                i
              </span>
            )}
            {picked !== null && !inLessonJump && (
              <button type="button" className="sg-inline-reset" onClick={() => setPicked(null)}>
                انتخاب دوباره
              </button>
            )}
            {inLessonJump && (
              <button type="button" className="sg-return-btn" onClick={() => setInLessonJump(false)}>
                بازگشت به تست ←
              </button>
            )}
          </div>
        </div>

        <div className="sg-mock-body">
          {inLessonJump ? (
            <div className="sg-slide-block">
              <div className="sg-mock-heading">دق هیپررزونانس و پنوموتوراکس</div>
              <p className="sg-mock-prose">
                تجمع هوا در فضای پلور باعث صدای هیپررزونانس در دق و کاهش صداهای تنفسی می‌شود. پس از مرور این بخش، با دکمهٔ «بازگشت به تست» دقیقاً به همان سؤال برمی‌گردید.
              </p>
            </div>
          ) : (
            <>
              <div className="sg-mock-qstem">در کدام وضعیت، دق قفسهٔ سینه هیپررزونانس است؟</div>
              <div className="sg-mock-opts">
                {QUIZ_DEMO_OPTIONS.map((opt, idx) => {
                  const cls =
                    picked === null ? "" : idx === correctIdx ? "is-ok" : idx === picked ? "is-err" : "";
                  return (
                    <button
                      key={opt.text}
                      type="button"
                      className={`sg-mock-opt ${cls}`}
                      onClick={() => setPicked(idx)}
                    >
                      <span className="sg-opt-key">{opt.key}</span>
                      <span>{opt.text}</span>
                    </button>
                  );
                })}
              </div>

              {picked !== null ? (
                <div className="sg-mock-exp">
                  <div className="sg-mock-exp-core">
                    <strong>نکتهٔ پاسخ صحیح:</strong> تجمع هوا در فضای پلور باعث صدای هیپررزونانس در دق می‌شود.
                  </div>
                  <div className="sg-mock-exp-wrongs">
                    {QUIZ_DEMO_OPTIONS.map((opt, idx) =>
                      idx === correctIdx ? null : (
                        <div key={opt.text} className="sg-mock-exp-row">
                          <span className="sg-opt-key">{opt.key}</span>
                          <span>{opt.note}</span>
                        </div>
                      )
                    )}
                  </div>
                  <div className="sg-exp-jump-row">
                    <span>برای مرور عمیق‌تر بدون از دست دادن ادامهٔ آزمون:</span>
                    <button type="button" className="sg-return-btn" onClick={() => setInLessonJump(true)}>
                      مرور در درسنامه
                    </button>
                  </div>
                </div>
              ) : (
                <div className="sg-quiz-hint-bar">
                  علامت <strong>i</strong> (اطلاعات سؤال) تا پیش از پاسخ پنهان است تا جواب لو نرود.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const SEARCH_DEMO_ITEMS = [
  { title: "اصول دق، لمس و فریمیتوس قفسهٔ سینه", meta: "ریه · فصل ۱ · هدینگ مبحث", tags: "فریمیتوس دق پنوموتوراکس" },
  { title: "پنوموتوراکس فشارنده و نشانه‌های اورژانسی", meta: "ریه · فصل ۱۲ · زیرتیتر", tags: "پنوموتوراکس اورژانس" },
  { title: "نقش آمیگدال در پردازش ترس و اضطراب", meta: "روانپزشکی · فصل ۲ · هدینگ مبحث", tags: "آمیگدال اضطراب ترس" },
  { title: "تغییرات فریمیتوس در افیوژن پلور و تراکم", meta: "معاینهٔ بالینی McGee · فصل ۲۹ · زیرتیتر", tags: "فریمیتوس افیوژن تراکم" }
];

function SearchPreview() {
  const [query, setQuery] = useState("پنوموتوراکس");
  const isNative = isNativeApp();
  const quickChips = ["پنوموتوراکس", "فریمیتوس", "آمیگدال"];

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return SEARCH_DEMO_ITEMS.slice(0, 3);
    return SEARCH_DEMO_ITEMS.filter((it) => `${it.title} ${it.meta} ${it.tags}`.includes(q));
  }, [query]);

  const shortcuts = [
    { cue: "دو بار لمس", label: "ذخیرهٔ سریع نکته یا ردیف جدول در Bank", kind: "gesture" as const },
    { cue: "لمس تصویر", label: "بزرگ‌نمایی نمودارها و تصاویر بالینی", kind: "gesture" as const },
    ...(!isNative
      ? [
          { cue: "/", label: "باز کردن جستجو از هر صفحه‌ای", kind: "key" as const },
          { cue: "Esc", label: "بستن پنجره‌ها و کادر جستجو", kind: "key" as const },
          { cue: "← / →", label: "جابه‌جایی بین اسلایدها و سؤال‌ها", kind: "key" as const },
          { cue: "Enter", label: "رفتن به سؤال بعدی پس از پاسخ در Quiz", kind: "key" as const }
        ]
      : [
          { cue: "دکمهٔ بازگشت", label: "بازگشت هوشمند به صفحه یا تست قبلی", kind: "gesture" as const },
          { cue: "آفلاین کامل", label: "مطالعه و تست‌زنی بدون نیاز به اینترنت", kind: "gesture" as const }
        ])
  ];

  return (
    <div className="sg-stage-stack">
      <div className="sg-search-demo">
        <div className="sg-search-demo-bar">
          <Icon name="search" className="ico-slot-xs" />
          <input
            type="text"
            className="sg-search-demo-input"
            aria-label="امتحان جستجوی عنوان‌محور"
            placeholder="نام مبحث یا نشانه را بنویسید..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="sg-search-clear-btn"
              aria-label="پاک کردن عبارت"
              onClick={() => setQuery("")}
            >
              <Icon name="close" className="ico-slot-xs" />
            </button>
          )}
        </div>
        <div className="sg-search-chips">
          {quickChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className={`sg-search-chip ${query === chip ? "active" : ""}`}
              onClick={() => setQuery(chip)}
            >
              {chip}
            </button>
          ))}
        </div>
        <div className="sg-search-demo-hits">
          {matches.length > 0 ? (
            matches.map((hit) => (
              <div key={hit.title} className="sg-search-hit">
                <strong>{hit.title}</strong>
                <span>{hit.meta}</span>
              </div>
            ))
          ) : (
            <div className="sg-bank-empty">نتیجه‌ای در نمونه پیدا نشد؛ یکی از برچسب‌های بالا را بزنید.</div>
          )}
        </div>
      </div>

      <div className="sg-shortcut-grid">
        {shortcuts.map((s) => (
          <div key={s.cue} className="sg-shortcut-cell">
            <span className={`site-guide-cue is-${s.kind}`} dir={s.kind === "key" ? "ltr" : "rtl"}>
              {s.cue}
            </span>
            <span className="sg-shortcut-lbl">{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SettingsPreview() {
  const [sizePx, setSizePx] = useState(() => parseBookSizePx(state.bookSize));
  const [applied, setApplied] = useState(false);
  const label = getBookSizeLabelFa(sizePx);
  const isDark = ui.theme === "dark";
  const showIosTip = !isNativeApp() && isIOSBrowser();

  const applyLiveFont = () => {
    const px = parseBookSizePx(`${sizePx}`);
    const sz = `${px}px`;
    state.bookSize = sz;
    lsSet(BOOK_SIZE_KEY, sz);
    document.documentElement.style.setProperty("--book-size", sz);
    setApplied(true);
    notify();
    showToast(`اندازهٔ متن روی «${getBookSizeLabelFa(px)}» ذخیره شد`);
  };

  const applyLiveTheme = (mode: "light" | "dark", originEl: HTMLElement | null) => {
    if (ui.theme === mode) return;
    transitionThemeCircular(originEl, () => {
      const dark = mode === "dark";
      ui.theme = mode;
      document.body.classList.toggle("theme-dark", dark);
      document.documentElement.classList.toggle("theme-dark-boot", dark);
      lsSet(THEME_KEY, mode);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151514" : "#f6f4ef");
      document
        .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
        ?.setAttribute("content", dark ? "black" : "default");
      void syncNativeStatusBar(dark);
      notify();
    });
  };

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">خط‌کش زندهٔ اندازهٔ متن</span>
          <div className="sg-mock-bar-end">
            <span className="sg-size-badge">{label}</span>
            <button type="button" className="sg-apply-btn" onClick={applyLiveFont}>
              {applied ? "اعمال شد ✓" : "اعمال در برنامه"}
            </button>
          </div>
        </div>
        <div className="sg-mock-body sg-ruler-demo">
          <input
            type="range"
            min={BOOK_SIZE_MIN}
            max={BOOK_SIZE_MAX}
            step={BOOK_SIZE_STEP}
            value={sizePx}
            aria-label="تست اندازهٔ متن"
            className="sg-mini-range"
            onChange={(e) => {
              setSizePx(Number(e.target.value));
              setApplied(false);
            }}
          />
          <p className="sg-ruler-sample" style={{ fontSize: `${sizePx}px` }}>
            فریمیتوس لمسی در تراکم ریه افزایش و در افیوژن پلور کاهش می‌یابد.
          </p>
        </div>
      </div>

      <div className="sg-theme-quickbar">
        <span>نمای مطالعه</span>
        <div className="segmented-ctrl sg-mini-seg" role="group" aria-label="انتخاب حالت روز یا شب">
          <button
            type="button"
            className={`seg-btn ${!isDark ? "active" : ""}`}
            onClick={(e) => applyLiveTheme("light", e.currentTarget)}
          >
            روز
          </button>
          <button
            type="button"
            className={`seg-btn ${isDark ? "active" : ""}`}
            onClick={(e) => applyLiveTheme("dark", e.currentTarget)}
          >
            شب
          </button>
        </div>
      </div>

      <div className="sg-note-grid">
        <div className="sg-mini-note">
          <strong>پیش‌فرض هوشمند دستگاه</strong>
          <span>گوشی روی «کوچک» و تبلت یا لپ‌تاپ روی «عادی» تنظیم می‌شود و هر لحظه قابل تغییر است.</span>
        </div>
        <div className="sg-mini-note">
          <strong>همگام‌سازی بی‌صدا و آفلاین</strong>
          <span>در حالت آفلاین بدون مزاحمت کار کنید؛ برنامه در پس‌زمینه وضعیت اتصال را بررسی و پیشرفت را همگام می‌کند.</span>
        </div>
      </div>

      {showIosTip && (
        <div className="sg-ios-tip-card">
          <Icon name="install" className="ico-slot-sm" />
          <span>
            در آیفون و آیپد، از منوی اشتراک‌گذاری مرورگر گزینهٔ «Add to Home Screen» را بزنید تا برنامه مثل اپ مستقل باز شود.
          </span>
        </div>
      )}
    </div>
  );
}

export function SiteGuideModal() {
  const isOpen = modalState.siteGuideOpen;
  const [activeId, setActiveId] = useState<SiteGuideSectionId>("overview");
  const [visited, setVisited] = useState<Set<SiteGuideSectionId>>(() => new Set(["overview"]));
  const close = useCallback(() => closeSiteGuide(), []);
  const modalRef = useModalA11y(isOpen, close);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sections = useMemo(() => (isOpen ? getSiteGuideSections() : []), [isOpen]);

  const selectSection = useCallback((id: SiteGuideSectionId) => {
    setActiveId(id);
    setVisited((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const activeIdx = Math.max(
    0,
    sections.findIndex((s) => s.id === activeId)
  );
  const prevSec = activeIdx > 0 ? sections[activeIdx - 1] : null;
  const nextSec = activeIdx < sections.length - 1 ? sections[activeIdx + 1] : null;

  useEffect(() => {
    if (!isOpen || sections.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowLeft" && nextSec) {
        e.preventDefault();
        selectSection(nextSec.id);
      } else if (e.key === "ArrowRight" && prevSec) {
        e.preventDefault();
        selectSection(prevSec.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, sections.length, nextSec, prevSec, selectSection]);

  useEffect(() => {
    if (!isOpen || !sidebarRef.current) return;
    const activeBtn = sidebarRef.current.querySelector<HTMLElement>(".sg-nav-btn.active");
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [isOpen, activeId]);

  if (!isOpen || sections.length === 0) return null;

  const current = sections[activeIdx];
  const progressPct = Math.round(((activeIdx + 1) / sections.length) * 100);

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open site-guide-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="siteGuideModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal site-guide-modal-card">
        <div className="sg-shell-head">
          <div className="sg-shell-head-main">
            <div className="sg-shell-title-row">
              <h2 className="site-guide-title" id="siteGuideModalTitle">
                راهنمای تعاملی <bdi dir="ltr">Scrub</bdi>
              </h2>
              <span className="sg-step-counter">
                بخش {enDigitsToFa(activeIdx + 1)} از {enDigitsToFa(sections.length)}
              </span>
            </div>
            <p className="site-guide-sub">هر بخش پیش‌نمایش زنده دارد؛ می‌توانید مستقیم امتحان کنید.</p>
          </div>
          <button type="button" className="site-guide-close" aria-label="بستن راهنما" onClick={close}>
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>

        <div className="sg-progress-track" aria-hidden="true">
          <div className="sg-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="sg-shell-body">
          <nav ref={sidebarRef} className="sg-sidebar" role="tablist" aria-label="بخش‌های راهنما">
            {sections.map((sec, idx) => {
              const isSelected = sec.id === current.id;
              const isVisited = visited.has(sec.id) && !isSelected;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`sg-nav-btn ${isSelected ? "active" : ""} ${isVisited ? "is-visited" : ""}`}
                  onClick={() => selectSection(sec.id)}
                >
                  <span className="sg-nav-ico" aria-hidden="true">
                    <Icon name={sec.icon} className="ico-slot-xs" />
                  </span>
                  <span className="sg-nav-lbl">{sec.tabLabel}</span>
                  <span className="sg-nav-num" aria-hidden="true">
                    {isVisited ? "✓" : enDigitsToFa(idx + 1)}
                  </span>
                </button>
              );
            })}
          </nav>

          <section key={current.id} className="sg-stage" role="tabpanel" aria-label={current.title}>
            <div className="sg-stage-head">
              <h3 className="sg-stage-title">{current.title}</h3>
              <p className="sg-stage-lead">{current.lead}</p>
            </div>

            {current.id === "overview" && <OverviewPreview onJumpTab={selectSection} />}
            {current.id === "study" && <StudyPreview />}
            {current.id === "bank" && <BankPreview />}
            {current.id === "quiz" && <QuizPreview />}
            {current.id === "search" && <SearchPreview />}
            {current.id === "settings" && <SettingsPreview />}
          </section>
        </div>

        <div className="sg-shell-foot">
          <div className="sg-foot-pager">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!prevSec}
              onClick={() => prevSec && selectSection(prevSec.id)}
            >
              <Icon name="chevronRight" className="ico-slot-xs" />
              <span>بخش قبل</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!nextSec}
              onClick={() => nextSec && selectSection(nextSec.id)}
            >
              <span>بخش بعد</span>
              <Icon name="chevronLeft" className="ico-slot-xs" />
            </button>
          </div>

          <div className="sg-foot-actions">
            {current.action && (
              <button type="button" className="btn btn-sm" onClick={current.action.run}>
                {current.action.label}
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={close}>
              {nextSec ? "بستن" : "شروع مطالعه"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
