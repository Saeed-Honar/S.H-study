import { useCallback, useMemo, useRef, useState } from "react";
import { isNativeApp } from "../../core/native";
import {
  closeSiteGuide,
  getSiteGuideSections,
  hasSeenSiteGuidePrompt,
  markSiteGuidePromptSeen,
  openSiteGuide,
  type SiteGuideSectionId
} from "../../core/siteGuide";
import { modalState, notify, state } from "../../core/store";
import { getBookSizeLabelFa, isIOSBrowser } from "../../core/utils";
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
          <div className="sg-welcome-badge" aria-hidden="true">
            <Icon name="compass" className="ico-slot-sm" />
          </div>
          <button
            type="button"
            className="site-guide-close"
            aria-label="بستن"
            onClick={skip}
          >
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>
        <div>
          <h2 className="site-guide-title" id="siteGuideWelcomeTitle">
            آشنایی تعاملی با <bdi dir="ltr">Scrub</bdi>
          </h2>
          <p className="site-guide-lead" id="siteGuideWelcomeDesc">
            یک راهنمای بصری و کوتاه شامل پیش‌نمایش زنده هایلایت، پاسخنامه چهارکارته، میانبرهای جستجو و تنظیم خوانایی؛ هر زمان هم از بخش تنظیمات در دسترس است.
          </p>
        </div>
        <div className="site-guide-welcome-actions">
          <button type="button" className="btn btn-primary" onClick={open}>
            باز کردن راهنما
          </button>
          <button type="button" className="btn" onClick={skip}>
            رد شدن
          </button>
        </div>
      </div>
    </div>
  );
}

const HUB_MAP_ITEMS = [
  { key: "Learning", icon: "learning" as const, role: "درسنامه‌های Deep و Flash", tone: "teal" },
  { key: "Quiz", icon: "quiz" as const, role: "آزمون و پاسخنامه چهارکارته", tone: "accent" },
  { key: "M.D", icon: "practice" as const, role: "مهارت و معاینه بالینی", tone: "ochre" },
  { key: "Bank", icon: "highlightsVault" as const, role: "هایلایت‌ها و تست‌های نشان‌شده", tone: "ok" },
  { key: "Profile", icon: "profile" as const, role: "روند مطالعه و آمار", tone: "muted" }
];

function OverviewPreview() {
  return (
    <div className="sg-stage-stack">
      <div className="sg-map-grid">
        {HUB_MAP_ITEMS.map((it) => (
          <div key={it.key} className={`sg-map-tile is-${it.tone}`}>
            <span className="sg-map-ico" aria-hidden="true">
              <Icon name={it.icon} className="ico-slot-sm" />
            </span>
            <div className="sg-map-copy">
              <strong dir="ltr">{it.key}</strong>
              <span>{it.role}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="sg-flow-card">
        <div className="sg-flow-card-head">مسیر پیشنهادی یک فصل</div>
        <div className="sg-flow-steps">
          <div className="sg-flow-step">
            <span className="sg-step-num">۱</span>
            <span>مطالعه در <bdi dir="ltr">Deep</bdi> یا <bdi dir="ltr">Flash</bdi></span>
          </div>
          <span className="sg-flow-arrow" aria-hidden="true">←</span>
          <div className="sg-flow-step">
            <span className="sg-step-num">۲</span>
            <span>هایلایت نکات در <bdi dir="ltr">Bank</bdi></span>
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

function StudyPreview() {
  const [mode, setMode] = useState<"deep" | "flash">("deep");
  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">ریه · فصل ۱</span>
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
        </div>
        <div className="sg-mock-body">
          <div className="sg-mock-heading">دق، لمس و فریمیتوس قفسه سینه</div>
          {mode === "deep" ? (
            <p className="sg-mock-prose">
              در معاینه قفسه سینه، دق برای تعیین محل دیافراگم و افتراق مایع از هوا به‌کار می‌رود. دق مات در افیوژن پلور یا تراکم پارانشیم شنیده می‌شود و در مقابل، دق هیپررزونانس نشانه افزایش هوا است.
            </p>
          ) : (
            <ul className="sg-mock-bullets">
              <li>دق مات: افیوژن پلور، تراکم پارانشیم، توده و بالارفتن دیافراگم.</li>
              <li>دق هیپررزونانس: پنوموتوراکس و پرهوایی ریه.</li>
              <li>فریمیتوس: در تراکم افزایش و در افیوژن یا پنوموتوراکس کاهش می‌یابد.</li>
            </ul>
          )}
        </div>
        <div className="sg-mock-foot">
          <span className="sg-mock-btn is-prev">قبلی</span>
          <span className="sg-mock-dots" aria-hidden="true">
            <i className="is-on" />
            <i />
            <i />
          </span>
          <span className="sg-mock-btn is-next">بعدی</span>
        </div>
      </div>

      <div className="sg-note-grid">
        <div className="sg-mini-note">
          <strong>حالت اسلایدی</strong>
          <span>مطالعه تک‌صفحه با دکمه‌های قبلی و بعدی یا کلیدهای جهت‌دار.</span>
        </div>
        <div className="sg-mini-note">
          <strong>حالت یکجا</strong>
          <span>نمایش کل مبحث به‌صورت پیوسته برای اسکرول آزاد و مرور سریع.</span>
        </div>
      </div>
    </div>
  );
}

function BankPreview() {
  const [paraSaved, setParaSaved] = useState(true);
  const [rowSaved, setRowSaved] = useState(false);
  const tapRef = useRef<{ key: string; t: number }>({ key: "", t: 0 });
  const toggleRef = useRef<{ key: string; t: number }>({ key: "", t: 0 });

  const toggleOnce = (key: "para" | "row") => {
    const now = Date.now();
    if (toggleRef.current.key === key && now - toggleRef.current.t < 380) return;
    toggleRef.current = { key, t: now };
    if (key === "para") setParaSaved((v) => !v);
    else setRowSaved((v) => !v);
  };

  const handleTap = (key: "para" | "row") => {
    const now = Date.now();
    if (tapRef.current.key === key && now - tapRef.current.t < 360) {
      tapRef.current = { key: "", t: 0 };
      toggleOnce(key);
    } else {
      tapRef.current = { key, t: now };
    }
  };

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">روی متن یا ردیف جدول دو بار بزنید</span>
          <span className="site-guide-cue is-gesture">دو بار لمس</span>
        </div>
        <div className="sg-mock-body sg-bank-demo-body">
          <div
            role="button"
            tabIndex={0}
            aria-pressed={paraSaved}
            className={`sg-demo-sample ${paraSaved ? "is-saved" : ""}`}
            onClick={() => handleTap("para")}
            onDoubleClick={() => toggleOnce("para")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleOnce("para");
              }
            }}
          >
            دق هیپررزونانس نشانه افزایش هوا است و در پنوموتوراکس دیده می‌شود.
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
          <span className="sg-bank-crumb">ریه · فصل ۱ · دق، لمس و فریمیتوس</span>
          <span className="sg-bank-jump">مشاهده در درسنامه</span>
        </div>
        {paraSaved || rowSaved ? (
          <div className="sg-bank-saved-items">
            {paraSaved && (
              <div className="sg-bank-chip">پاراگراف: دق هیپررزونانس نشانه افزایش هوا است...</div>
            )}
            {rowSaved && (
              <div className="sg-bank-chip">جدول: کاهش فریمیتوس — افیوژن پلور یا پنوموتوراکس</div>
            )}
          </div>
        ) : (
          <div className="sg-bank-empty">هنوز موردی انتخاب نشده؛ روی نمونه بالا دو بار بزنید.</div>
        )}
      </div>
    </div>
  );
}

function QuizPreview() {
  const [picked, setPicked] = useState<number | null>(1);
  const options = [
    { text: "افیوژن پلور", note: "در افیوژن پلور، دق مات است و فریمیتوس کاهش می‌یابد." },
    { text: "پنوموتوراکس", note: "" },
    { text: "تراکم پارانشیم ریه", note: "در تراکم پارانشیم، دق مات و فریمیتوس افزایش‌یافته است." },
    { text: "بالارفتن دیافراگم", note: "بالارفتن دیافراگم سبب ماتی دق در قاعده ریه می‌شود." }
  ];
  const correctIdx = 1;

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">نمونه تعاملی پاسخنامه ۴کارته</span>
          {picked !== null && (
            <button type="button" className="sg-inline-reset" onClick={() => setPicked(null)}>
              انتخاب دوباره
            </button>
          )}
        </div>
        <div className="sg-mock-body">
          <div className="sg-mock-qstem">در کدام وضعیت، دق قفسه سینه هیپررزونانس است؟</div>
          <div className="sg-mock-opts">
            {options.map((opt, idx) => {
              const cls =
                picked === null
                  ? ""
                  : idx === correctIdx
                    ? "is-ok"
                    : idx === picked
                      ? "is-err"
                      : "";
              return (
                <button
                  key={opt.text}
                  type="button"
                  className={`sg-mock-opt ${cls}`}
                  onClick={() => setPicked(idx)}
                >
                  <span>{opt.text}</span>
                </button>
              );
            })}
          </div>

          {picked !== null && (
            <div className="sg-mock-exp">
              <div className="sg-mock-exp-core">
                <strong>نکته کلیدی:</strong> تجمع هوا در فضای پلور باعث صدای هیپررزونانس در دق می‌شود.
              </div>
              <div className="sg-mock-exp-wrongs">
                {options.map((opt, idx) =>
                  idx === correctIdx ? null : (
                    <div key={opt.text} className="sg-mock-exp-row">
                      <span>{opt.note}</span>
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="sg-return-bar">
        <span>پاسخنامه تست</span>
        <span className="sg-flow-arrow" aria-hidden="true">←</span>
        <span>بازکردن درسنامه مرتبط</span>
        <span className="sg-flow-arrow" aria-hidden="true">←</span>
        <span className="sg-return-pill">بازگشت به تست</span>
      </div>
    </div>
  );
}

function SearchPreview() {
  const shortcuts = [
    { cue: "/", label: "باز کردن جستجو از هر صفحه‌ای", kind: "key" as const },
    { cue: "Esc", label: "بستن پنجره‌ها و کادر جستجو", kind: "key" as const },
    { cue: "← / →", label: "جابه‌جایی بین اسلایدها و سؤال‌ها", kind: "key" as const },
    { cue: "Enter", label: "رفتن به سؤال بعدی پس از پاسخ در Quiz", kind: "key" as const },
    { cue: "دو بار لمس", label: "ذخیره سریع نکته یا ردیف جدول در Bank", kind: "gesture" as const },
    { cue: "لمس تصویر", label: "بزرگ‌نمایی نمودارها و تصاویر بالینی", kind: "gesture" as const }
  ];

  return (
    <div className="sg-stage-stack">
      <div className="sg-search-demo">
        <div className="sg-search-demo-bar">
          <Icon name="search" className="ico-slot-xs" />
          <span className="sg-search-demo-q">پنوموتوراکس</span>
          <span className="site-guide-cue is-key">/</span>
        </div>
        <div className="sg-search-demo-hits">
          <div className="sg-search-hit">
            <strong>اصول و نکات دق، لمس و فریمیتوس قفسه سینه</strong>
            <span>ریه · فصل ۱ · هدینگ مبحث</span>
          </div>
          <div className="sg-search-hit">
            <strong>پنوموتوراکس فشارنده و نشانه‌های اورژانسی</strong>
            <span>ریه · فصل ۱۲ · زیرتیتر</span>
          </div>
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
  const [sizePx, setSizePx] = useState(16.5);
  const label = getBookSizeLabelFa(sizePx);
  const showIosTip = !isNativeApp() && isIOSBrowser();

  return (
    <div className="sg-stage-stack">
      <div className="sg-mock-window">
        <div className="sg-mock-bar">
          <span className="sg-mock-crumb">پیش‌نمایش خط‌کش اندازه متن</span>
          <span className="sg-size-badge">{label}</span>
        </div>
        <div className="sg-mock-body sg-ruler-demo">
          <input
            type="range"
            min={13}
            max={24}
            step={0.5}
            value={sizePx}
            aria-label="تست اندازه متن"
            className="sg-mini-range"
            onChange={(e) => setSizePx(Number(e.target.value))}
          />
          <p className="sg-ruler-sample" style={{ fontSize: `${sizePx}px` }}>
            فریمیتوس لمسی در تراکم ریه افزایش و در افیوژن پلور کاهش می‌یابد.
          </p>
        </div>
      </div>

      <div className="sg-note-grid">
        <div className="sg-mini-note">
          <strong>پیش‌فرض هوشمند دستگاه</strong>
          <span>گوشی روی «کوچک» و تبلت یا لپ‌تاپ روی «عادی» تنظیم می‌شود.</span>
        </div>
        <div className="sg-mini-note">
          <strong>آپدیت بی‌صدا و آفلاین</strong>
          <span>تغییرات کوچک بدون نیاز به نصب مجدد اعمال می‌شوند؛ پشتیبان‌گیری هم در تنظیمات است.</span>
        </div>
      </div>

      {showIosTip && (
        <div className="sg-ios-tip-card">
          <Icon name="install" className="ico-slot-sm" />
          <span>
            در آیفون و آیپد، از منوی اشتراک‌گذاری مرورگر گزینه «Add to Home Screen» را بزنید تا برنامه مثل اپ مستقل باز شود.
          </span>
        </div>
      )}
    </div>
  );
}

export function SiteGuideModal() {
  const isOpen = modalState.siteGuideOpen;
  const [activeId, setActiveId] = useState<SiteGuideSectionId>("overview");
  const close = useCallback(() => closeSiteGuide(), []);
  const modalRef = useModalA11y(isOpen, close);
  const sections = useMemo(() => (isOpen ? getSiteGuideSections() : []), [isOpen]);

  if (!isOpen || sections.length === 0) return null;

  const activeIdx = Math.max(
    0,
    sections.findIndex((s) => s.id === activeId)
  );
  const current = sections[activeIdx];
  const prevSec = activeIdx > 0 ? sections[activeIdx - 1] : null;
  const nextSec = activeIdx < sections.length - 1 ? sections[activeIdx + 1] : null;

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
          <div>
            <h2 className="site-guide-title" id="siteGuideModalTitle">
              راهنمای <bdi dir="ltr">Scrub</bdi>
            </h2>
            <p className="site-guide-sub">مرور بخش‌به‌بخش و تعاملی، بدون خروج از صفحه فعلی</p>
          </div>
          <button
            type="button"
            className="site-guide-close"
            aria-label="بستن راهنما"
            onClick={close}
          >
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>

        <div className="sg-shell-body">
          <nav className="sg-sidebar" role="tablist" aria-label="بخش‌های راهنما">
            {sections.map((sec) => {
              const isSelected = sec.id === current.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`sg-nav-btn ${isSelected ? "active" : ""}`}
                  onClick={() => setActiveId(sec.id)}
                >
                  <span className="sg-nav-ico" aria-hidden="true">
                    <Icon name={sec.icon} className="ico-slot-xs" />
                  </span>
                  <span className="sg-nav-lbl">{sec.tabLabel}</span>
                </button>
              );
            })}
          </nav>

          <section className="sg-stage" role="tabpanel" aria-label={current.title}>
            <div className="sg-stage-head">
              <h3 className="sg-stage-title">{current.title}</h3>
              <p className="sg-stage-lead">{current.lead}</p>
            </div>

            {current.id === "overview" && <OverviewPreview />}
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
              onClick={() => prevSec && setActiveId(prevSec.id)}
            >
              <Icon name="chevronRight" className="ico-slot-xs" />
              <span>بخش قبل</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!nextSec}
              onClick={() => nextSec && setActiveId(nextSec.id)}
            >
              <span>بخش بعد</span>
              <Icon name="chevronLeft" className="ico-slot-xs" />
            </button>
          </div>

          <div className="sg-foot-actions">
            {current.action && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={current.action.run}
              >
                {current.action.label}
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={close}>
              بستن راهنما
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
