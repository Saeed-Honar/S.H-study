import { useCallback, useMemo, useState } from "react";
import {
  closeSiteGuide,
  getSiteGuideItems,
  hasSeenSiteGuidePrompt,
  markSiteGuidePromptSeen,
  openSiteGuide
} from "../../core/siteGuide";
import { modalState, notify, state } from "../../core/store";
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
          <h2 className="site-guide-title" id="siteGuideWelcomeTitle">
            راهنمای سریع <bdi dir="ltr">Scrub</bdi>
          </h2>
          <button
            type="button"
            className="site-guide-close"
            aria-label="بستن"
            onClick={skip}
          >
            <Icon name="close" className="ico-slot-xs" />
          </button>
        </div>
        <p className="site-guide-lead" id="siteGuideWelcomeDesc">
          چهار قابلیت اصلی برنامه در یک صفحه جمع شده است؛ هر زمان هم می‌توانید آن را از تنظیمات ببینید.
        </p>
        <div className="site-guide-welcome-actions">
          <button type="button" className="btn btn-primary" onClick={open}>
            مشاهده راهنما
          </button>
          <button type="button" className="btn" onClick={skip}>
            رد شدن
          </button>
        </div>
      </div>
    </div>
  );
}

export function SiteGuideModal() {
  const isOpen = modalState.siteGuideOpen;
  const close = useCallback(() => closeSiteGuide(), []);
  const modalRef = useModalA11y(isOpen, close);
  const items = useMemo(() => (isOpen ? getSiteGuideItems() : []), [isOpen]);

  if (!isOpen) return null;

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
        <div className="site-guide-head">
          <div>
            <h2 className="site-guide-title" id="siteGuideModalTitle">
              راهنمای کاربردی <bdi dir="ltr">Scrub</bdi>
            </h2>
            <p className="site-guide-sub">
              فقط میانبرها و قابلیت‌هایی که سرعت مطالعه را بالا می‌برند.
            </p>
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

        <ul className="site-guide-list" role="list">
          {items.map((item) => (
            <li key={item.id} className="site-guide-item">
              <div className="site-guide-item-head">
                <span className="site-guide-item-ico" aria-hidden="true">
                  <Icon name={item.icon} className="ico-slot-sm" />
                </span>
                <h3 className="site-guide-item-title">{item.title}</h3>
                {item.cue && (
                  <span className={`site-guide-cue is-${item.cue.kind}`}>
                    {item.cue.label}
                  </span>
                )}
              </div>
              <p className="site-guide-item-desc">{item.description}</p>
              {item.action && (
                <button
                  type="button"
                  className="site-guide-action-btn"
                  onClick={item.action.run}
                >
                  {item.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="site-guide-foot">
          <button type="button" className="btn btn-primary" onClick={close}>
            متوجه شدم
          </button>
        </div>
      </div>
    </div>
  );
}
