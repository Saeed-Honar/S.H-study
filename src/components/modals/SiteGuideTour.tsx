import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  SITE_GUIDE_STEPS,
  closeSiteGuide,
  hasSeenSiteGuidePrompt,
  markSiteGuidePromptSeen,
  navigateToGuideStep,
  startSiteGuide
} from "../../core/siteGuide";
import { modalState, notify, state } from "../../core/store";
import { enDigitsToFa } from "../../core/utils";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Icon } from "../Icon";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 8;
const VIEWPORT_MARGIN = 14;

function findStepTarget(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function getViewportSize(): { vw: number; vh: number } {
  if (typeof window === "undefined") return { vw: 390, vh: 760 };
  const vv = window.visualViewport;
  return {
    vw: Math.round(vv?.width || window.innerWidth),
    vh: Math.round(vv?.height || window.innerHeight)
  };
}

function measureRect(el: HTMLElement): TargetRect {
  const r = el.getBoundingClientRect();
  const { vw, vh } = getViewportSize();
  const left = Math.max(4, r.left - PAD);
  const top = Math.max(4, r.top - PAD);
  const right = Math.min(vw - 4, r.right + PAD);
  const bottom = Math.min(vh - 4, r.bottom + PAD);
  return {
    top,
    left,
    width: Math.max(36, right - left),
    height: Math.max(36, bottom - top)
  };
}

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

  const begin = useCallback(() => {
    setDismissedSession(true);
    startSiteGuide("hub");
  }, []);

  const modalRef = useModalA11y(shouldShow, skip);

  if (!shouldShow) return null;

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open site-guide-welcome-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="siteGuideWelcomeTitle"
      aria-describedby="siteGuideWelcomeDesc"
    >
      <div className="modal site-guide-welcome-card">
        <div className="site-guide-welcome-ico" aria-hidden="true">
          <Icon name="compass" />
        </div>
        <h2 className="site-guide-welcome-title" id="siteGuideWelcomeTitle">
          آشنایی سریع با <bdi dir="ltr">Scrub</bdi>
        </h2>
        <p className="site-guide-welcome-desc" id="siteGuideWelcomeDesc">
          چهار نکته کاربردی برای استفاده سریع‌تر از برنامه را در حدود ۲۰ ثانیه روی صفحه واقعی می‌بینید. هر زمان هم می‌توانید آن را از تنظیمات دوباره باز کنید.
        </p>
        <div className="site-guide-welcome-actions">
          <button type="button" className="btn btn-primary" onClick={begin}>
            شروع راهنما
          </button>
          <button type="button" className="btn" onClick={skip}>
            رد شدن
          </button>
        </div>
      </div>
    </div>
  );
}

export function SiteGuideTour() {
  const isOpen = modalState.siteGuideOpen;
  const stepIdx = Math.max(0, Math.min(SITE_GUIDE_STEPS.length - 1, modalState.siteGuideStep));
  const step = SITE_GUIDE_STEPS[stepIdx];
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [popoverH, setPopoverH] = useState(210);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const isLast = stepIdx >= SITE_GUIDE_STEPS.length - 1;
  const isFirst = stepIdx === 0;

  const updateTarget = useCallback(
    (scrollIntoView: boolean) => {
      if (!isOpen) return;
      const el = findStepTarget(step.selectors);
      if (!el) {
        setRect(null);
        return;
      }
      if (scrollIntoView) {
        const r = el.getBoundingClientRect();
        const vh = window.innerHeight;
        if (r.top < 72 || r.bottom > vh - 160) {
          el.scrollIntoView({ behavior: "auto", block: "center" });
        }
      }
      setRect(measureRect(el));
    },
    [isOpen, step.selectors]
  );

  // Locate target element across lazy view mounts
  useEffect(() => {
    if (!isOpen) {
      setRect(null);
      return;
    }
    let cancelled = false;
    let attempts = 0;
    let timer = 0;

    const locate = () => {
      if (cancelled) return;
      const el = findStepTarget(step.selectors);
      if (el) {
        const r = el.getBoundingClientRect();
        const vh = window.innerHeight;
        if (r.top < 72 || r.bottom > vh - 140) {
          el.scrollIntoView({ behavior: "auto", block: "center" });
        }
        setRect(measureRect(el));
        // Re-measure once after layout settles
        timer = window.setTimeout(() => {
          if (!cancelled) updateTarget(false);
        }, 180);
        return;
      }
      attempts += 1;
      if (attempts < 16) {
        timer = window.setTimeout(locate, 75);
      } else {
        setRect(null);
      }
    };

    timer = window.setTimeout(locate, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, stepIdx, step.selectors, updateTarget]);

  // Keep spotlight locked to target on resize and scroll
  useEffect(() => {
    if (!isOpen) return;
    let raf = 0;
    const sync = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        updateTarget(false);
      });
    };
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, { passive: true, capture: true });
    window.addEventListener("orientationchange", sync);
    window.visualViewport?.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("scroll", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, { capture: true });
      window.removeEventListener("orientationchange", sync);
      window.visualViewport?.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("scroll", sync);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [isOpen, updateTarget]);

  useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const h = Math.round(cardRef.current.getBoundingClientRect().height);
    if (h > 0 && Math.abs(h - popoverH) > 4) setPopoverH(h);
  }, [isOpen, stepIdx, popoverH]);

  // Keyboard navigation: RTL ArrowLeft = next, ArrowRight = prev, Escape = close
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeSiteGuide(true);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (isLast) closeSiteGuide(false);
        else navigateToGuideStep(stepIdx + 1);
      } else if (e.key === "ArrowRight" && !isFirst) {
        e.preventDefault();
        navigateToGuideStep(stepIdx - 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, isFirst, isLast, stepIdx]);

  if (!isOpen) return null;

  const { vw, vh } = getViewportSize();
  const cardWidth = Math.min(360, Math.max(260, vw - VIEWPORT_MARGIN * 2));

  let topPx = Math.max(VIEWPORT_MARGIN, Math.round((vh - popoverH) / 2));
  let leftPx = Math.round((vw - cardWidth) / 2);

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height) - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    if (spaceBelow >= popoverH + 14) {
      topPx = Math.round(rect.top + rect.height + 12);
    } else if (spaceAbove >= popoverH + 14) {
      topPx = Math.round(rect.top - popoverH - 12);
    } else {
      topPx = Math.max(VIEWPORT_MARGIN, Math.min(vh - popoverH - VIEWPORT_MARGIN, vh - popoverH - 16));
    }
    const targetCenterX = rect.left + rect.width / 2;
    leftPx = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - cardWidth - VIEWPORT_MARGIN, Math.round(targetCenterX - cardWidth / 2))
    );
  }

  return (
    <div
      className="site-guide-overlay"
      role="dialog"
      aria-modal="false"
      aria-labelledby="siteGuideStepTitle"
      aria-describedby="siteGuideStepDesc"
    >
      {rect ? (
        <div
          className="site-guide-spotlight"
          aria-hidden="true"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`
          }}
        />
      ) : (
        <div className="site-guide-scrim" aria-hidden="true" />
      )}

      <div
        ref={cardRef}
        className="site-guide-popover"
        style={{
          top: `${topPx}px`,
          left: `${leftPx}px`,
          width: `${cardWidth}px`
        }}
      >
        <div className="site-guide-head">
          <span className="site-guide-counter tabular">
            {enDigitsToFa(stepIdx + 1)} از {enDigitsToFa(SITE_GUIDE_STEPS.length)}
          </span>
          <button
            type="button"
            className="site-guide-close"
            aria-label="بستن راهنما"
            onClick={() => closeSiteGuide(true)}
          >
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>

        <div className="site-guide-progress" aria-hidden="true">
          <div
            className="site-guide-progress-fill"
            style={{ width: `${((stepIdx + 1) / SITE_GUIDE_STEPS.length) * 100}%` }}
          />
        </div>

        <div aria-live="polite">
          <h3 className="site-guide-title" id="siteGuideStepTitle">
            {step.title}
          </h3>
          <p className="site-guide-desc" id="siteGuideStepDesc">
            {step.description}
          </p>
        </div>

        <div className="site-guide-dots" role="tablist" aria-label="مراحل راهنما">
          {SITE_GUIDE_STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={idx === stepIdx}
              aria-label={`مرحله ${enDigitsToFa(idx + 1)}: ${s.label}`}
              title={s.label}
              className={`site-guide-dot ${idx === stepIdx ? "is-active" : ""} ${idx < stepIdx ? "is-done" : ""}`}
              onClick={() => navigateToGuideStep(idx)}
            />
          ))}
        </div>

        <div className="site-guide-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={isFirst}
            onClick={() => navigateToGuideStep(stepIdx - 1)}
          >
            قبلی
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              if (isLast) closeSiteGuide(false);
              else navigateToGuideStep(stepIdx + 1);
            }}
          >
            {isLast ? "پایان" : "بعدی"}
          </button>
        </div>
      </div>
    </div>
  );
}
