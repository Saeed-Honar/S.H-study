import { useEffect, useState } from "react";
import { APP_VERSION } from "../../core/constants";
import { dismissToast, modalState, notify, state, useToastList } from "../../core/store";
import { isNativeApp } from "../../core/native";
import { saveAndSync } from "../../core/storage";
import { applyAppUpdate, dismissUpdatePopup } from "../../core/updater";
import { showToast } from "../../core/utils";
import { renderMarkdown, sanitizeMarkdownUrl } from "../../core/markdown";
import { Icon } from "../Icon";
import { MarkdownHtml } from "../MarkdownHtml";
import { useModalA11y } from "../../hooks/useModalA11y";

export function ToastContainer() {
  const items = useToastList();
  return (
    <div className="toast-container" id="toastContainer" role="status" aria-live="polite">
      {items.map((t) =>
        t.onUndo ? (
          <div key={t.id} className="toast toast-undo">
            <span className="undo-ring-wrap" aria-hidden="true">
              <svg className="undo-ring-svg" viewBox="0 0 24 24">
                <circle className="undo-ring-track" cx="12" cy="12" r="9.5" />
                <circle
                  className="undo-ring-progress"
                  cx="12"
                  cy="12"
                  r="9.5"
                  style={{ animationDuration: `${t.durationMs}ms` }}
                />
              </svg>
            </span>
            <span className="toast-undo-msg">{t.msg}</span>
            <button
              type="button"
              className="toast-undo-btn"
              onClick={() => {
                t.onUndo?.();
                dismissToast(t.id);
              }}
            >
              بازگردانی
            </button>
          </div>
        ) : (
          <div key={t.id} className="toast">
            {t.msg}
          </div>
        )
      )}
    </div>
  );
}

export function UpdatePopup() {
  const ver = modalState.updateAvailableVersion;
  if (!ver) return null;
  const title =
    ver && ver !== APP_VERSION ? `نسخه جدید (${ver}) آماده است` : "نسخه جدید آماده است";
  return (
    <div
      className="update-popup is-visible"
      id="updatePopup"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="updatePopupTitle"
    >
      <div className="update-popup-ico" aria-hidden="true">
        <Icon name="refresh" />
      </div>
      <div className="update-popup-body">
        <div className="update-popup-title" id="updatePopupTitle">
          {title}
        </div>
        <div className="update-popup-sub">
          {isNativeApp()
            ? "برای دریافت و نصب نسخه جدید بدون حذف اطلاعات قبلی، دکمه زیر را بزنید."
            : "برای دریافت آخرین تغییرات بدون نیاز به حذف و نصب مجدد، بروزرسانی کنید."}
        </div>
      </div>
      <div className="update-popup-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={modalState.updateApplying}
          onClick={() => void applyAppUpdate()}
        >
          {modalState.updateApplying
            ? "در حال بروزرسانی..."
            : isNativeApp()
              ? "دریافت نسخه جدید"
              : "بروزرسانی"}
        </button>
        <button
          type="button"
          className="btn btn-sm update-dismiss-btn"
          aria-label="بستن"
          onClick={dismissUpdatePopup}
        >
          بعداً
        </button>
      </div>
    </div>
  );
}

export function ImageLightbox() {
  const isOpen = Boolean(modalState.lightboxSrc);
  const close = () => {
    modalState.lightboxSrc = null;
    modalState.lightboxAlt = "";
    notify();
  };
  const modalRef = useModalA11y(isOpen, close);
  const safeLightboxSrc = modalState.lightboxSrc ? sanitizeMarkdownUrl(modalState.lightboxSrc, "img") : "";
  if (!isOpen || !safeLightboxSrc) return null;
  return (
    <div
      ref={modalRef}
      className="modal-backdrop lightbox-backdrop open"
      id="imgModal"
      role="dialog"
      aria-modal="true"
      aria-label="بزرگنمایی تصویر"
      onClick={close}
    >
      <button
        type="button"
        className="icon-btn lightbox-close-btn"
        aria-label="بستن تصویر"
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        <Icon name="close" />
      </button>
      <img
        className="lightbox-img"
        src={safeLightboxSrc}
        alt={modalState.lightboxAlt}
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

export function NoteModal() {
  const target = modalState.noteTarget;
  const [text, setText] = useState("");
  const close = () => {
    modalState.noteTarget = null;
    notify();
  };
  const modalRef = useModalA11y(Boolean(target), close);

  useEffect(() => {
    if (target) setText(target.initialText);
  }, [target]);

  if (!target) return null;

  const handleSave = () => {
    if (!state.profile) return;
    if (!state.profile.notes) state.profile.notes = {};
    const trimmed = text.trim();
    if (trimmed) state.profile.notes[target.key] = trimmed;
    else delete state.profile.notes[target.key];
    void saveAndSync(state.profile);
    showToast("یادداشت ذخیره شد");
    close();
  };

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open"
      id="noteModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="noteModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <h3 id="noteModalTitle" className="modal-title-row">
            <Icon name="note" />
            <span>یادداشت شخصی</span>
          </h3>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {target.subtitle && <div className="modal-subtitle">{target.subtitle}</div>}
        <label className="sr-only" htmlFor="modalNoteInput">
          متن یادداشت شخصی
        </label>
        <textarea
          className="note-box"
          id="modalNoteInput"
          placeholder="نکته یا جمع‌بندی شخصی..."
          style={{ minHeight: 132 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            ذخیره یادداشت
          </button>
        </div>
      </div>
    </div>
  );
}

export function RefsModal() {
  const close = () => {
    modalState.refsOpen = false;
    notify();
  };
  const modalRef = useModalA11y(modalState.refsOpen, close);
  if (!modalState.refsOpen) return null;

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open"
      id="refsModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="refsModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <h3 id="refsModalTitle" className="modal-title-row">
            <Icon name="refs" />
            <span>{modalState.refsTitle || "منابع فصل"}</span>
          </h3>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="refs-body">
          {modalState.refsItems.length === 0 ? (
            <div className="empty-state">منبعی برای این فصل ثبت نشده است.</div>
          ) : modalState.refsItems.length === 1 && typeof modalState.refsItems[0] === "string" ? (
            <MarkdownHtml html={renderMarkdown(modalState.refsItems[0])} />
          ) : (
            <ol style={{ paddingInlineStart: 20, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {modalState.refsItems.map((item, idx) => {
                const label =
                  typeof item === "string"
                    ? item
                    : item.citation || item.text || item.title || item.source || "";
                return (
                  <li key={idx} dir="auto" style={{ fontSize: 13.5, lineHeight: 1.65 }}>
                    {label}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

export function ScreenLoader() {
  if (!modalState.screenLoaderMsg) return null;
  return (
    <div className="react-screen-loader" role="status" aria-live="polite">
      <div className="md-loader-card">
        <svg className="md-ecg-svg" viewBox="0 0 180 34" aria-hidden="true">
          <path
            className="md-ecg-track"
            d="M0,20 L54,20 L62,15 L70,20 L78,20 L84,25 L92,4 L100,30 L108,20 L122,20 L132,12 L142,20 L180,20"
          />
          <path
            className="md-ecg-pulse"
            d="M0,20 L54,20 L62,15 L70,20 L78,20 L84,25 L92,4 L100,30 L108,20 L122,20 L132,12 L142,20 L180,20"
          />
        </svg>
        <div className="md-loader-title">{modalState.screenLoaderMsg}</div>
        <div className="md-loader-sub">لطفاً یک لحظه صبر کنید</div>
      </div>
    </div>
  );
}
