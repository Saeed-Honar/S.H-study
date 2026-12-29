import { useEffect, useState } from "react";
import type { OfflineCategoryKey } from "../../types";
import {
  cancelOfflineDownload,
  clearOfflinePack,
  downloadOfflineCategory,
  formatMB,
  inspectOfflineStatus,
  type OfflineCategoryStatus
} from "../../core/offlineLogic";
import { modalState, notify } from "../../core/store";
import { Icon } from "../Icon";

export function OfflineModal() {
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<OfflineCategoryStatus[]>([]);
  const [hasAnyCached, setHasAnyCached] = useState(false);
  const [error, setError] = useState(false);
  const [busyCat, setBusyCat] = useState<OfflineCategoryKey | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });

  const refresh = async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await inspectOfflineStatus();
      setSupported(res.supported);
      setCategories(res.categories);
      setHasAnyCached(res.hasAnyCached);
      if (res.supported && !res.manifest) setError(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (modalState.offlineOpen) void refresh();
  }, [modalState.offlineOpen]);

  if (!modalState.offlineOpen) return null;

  const close = () => {
    modalState.offlineOpen = false;
    notify();
  };

  const handleDownload = async (cat: OfflineCategoryKey) => {
    setBusyCat(cat);
    setProgress({ done: 0, total: 1, label: "در حال آماده‌سازی..." });
    try {
      await downloadOfflineCategory(cat, (done, total, label) => {
        setProgress({ done, total, label });
      });
    } finally {
      setBusyCat(null);
      await refresh();
    }
  };

  const handleClear = async () => {
    await clearOfflinePack();
    await refresh();
  };

  const ratio = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;

  return (
    <div
      className="modal-backdrop open"
      id="offlineModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offlineModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal offline-modal">
        <div className="modal-head">
          <h3 id="offlineModalTitle" className="modal-title-row">
            <Icon name="download" />
            <span>دانلود نسخه آفلاین</span>
          </h3>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-subtitle">
          بخش موردنظرتان را برای استفاده بدون اینترنت انتخاب کنید
        </div>

        {busyCat && (
          <div className="offline-progress-wrap">
            <div className="offline-progress-track">
              <div
                className="offline-progress-bar"
                style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
              />
            </div>
            <div className="offline-progress-row">
              <span className="offline-progress-label">{progress.label}</span>
              <button
                type="button"
                className="btn btn-sm offline-cancel-btn"
                onClick={cancelOfflineDownload}
              >
                لغو
              </button>
            </div>
          </div>
        )}

        <div className="offline-cat-list">
          {!supported && (
            <div className="empty-state" style={{ padding: 16 }}>
              مرورگر فعلی از ذخیره آفلاین پشتیبانی نمی‌کند.
            </div>
          )}

          {supported && loading && !busyCat && (
            <div className="empty-state" style={{ padding: 16 }}>
              در حال بررسی وضعیت کش...
            </div>
          )}

          {supported && !loading && error && (
            <div className="card empty-state" style={{ padding: 16, textAlign: "center" }}>
              <div style={{ marginBottom: 8, fontWeight: 600 }}>
                دریافت فهرست فایل‌های آفلاین انجام نشد
              </div>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void refresh()}>
                تلاش مجدد
              </button>
            </div>
          )}

          {supported &&
            !loading &&
            !error &&
            categories.map((cat) => {
              const statusLabel = cat.isComplete
                ? cat.isOutdated
                  ? "آپدیت دارد"
                  : "آماده آفلاین"
                : cat.isPartial
                  ? `${cat.cached}/${cat.total} دریافت شده`
                  : "دانلود نشده";
              const statusCls = cat.isComplete
                ? cat.isOutdated
                  ? "is-warn"
                  : "is-ready"
                : cat.isPartial
                  ? "is-warn"
                  : "";
              return (
                <button
                  key={cat.meta.id}
                  type="button"
                  className={`offline-cat-card ${cat.meta.accent} ${cat.isComplete && !cat.isOutdated ? "is-complete" : ""} ${busyCat === cat.meta.id ? "is-downloading" : ""}`}
                  disabled={Boolean(busyCat)}
                  onClick={() => void handleDownload(cat.meta.id)}
                >
                  <span className="offline-cat-ico" aria-hidden="true">
                    <Icon name={cat.meta.ico} />
                  </span>
                  <span className="offline-cat-body">
                    <span className="offline-cat-top">
                      <span className="offline-cat-title">{cat.meta.title}</span>
                      <span className={`offline-pack-badge ${statusCls}`}>{statusLabel}</span>
                    </span>
                    <span className="offline-cat-desc">{cat.meta.desc}</span>
                    <span className="offline-cat-meta">
                      <bdi dir="ltr">{formatMB(cat.bytes)}</bdi>
                      <span>·</span>
                      <span>
                        <bdi dir="ltr">{cat.total}</bdi> فایل
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
        </div>

        <div className="offline-modal-foot">
          {hasAnyCached && (
            <button
              type="button"
              className="btn btn-sm btn-danger-ghost"
              disabled={Boolean(busyCat)}
              onClick={() => void handleClear()}
            >
              پاک‌کردن کل کش آفلاین
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
