import { useEffect, useState } from "react";
import type { OfflineCategoryKey } from "../../types";
import { AVAILABLE_COURSES } from "../../core/constants";
import {
  cancelOfflineDownload,
  clearOfflinePack,
  downloadOfflineCategory,
  downloadOfflineCourse,
  formatMB,
  getOfflineDownloadState,
  getStorageEstimate,
  inspectCourseOfflineCounts,
  inspectOfflineStatus,
  subscribeOfflineDownload,
  type OfflineCategoryStatus
} from "../../core/offlineLogic";
import { modalState, notify } from "../../core/store";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Icon } from "../Icon";

export function OfflineModal() {
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<OfflineCategoryStatus[]>([]);
  const [courseStats, setCourseStats] = useState<Record<string, { cached: number; total: number; bytes: number }>>({});
  const [storageUsage, setStorageUsage] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [hasAnyCached, setHasAnyCached] = useState(false);
  const [error, setError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(() => getOfflineDownloadState().busyKey);
  const [progress, setProgress] = useState(() => {
    const s = getOfflineDownloadState();
    return { done: s.done, total: s.total, label: s.label };
  });

  const refresh = async () => {
    setLoading(true);
    setError(false);
    try {
      const [res, cs, est] = await Promise.all([
        inspectOfflineStatus(),
        inspectCourseOfflineCounts(AVAILABLE_COURSES.map((c) => c.id)),
        getStorageEstimate()
      ]);
      setSupported(res.supported);
      setCategories(res.categories);
      setCourseStats(cs);
      setStorageUsage(est);
      setHasAnyCached(res.hasAnyCached);
      if (res.supported && !res.manifest) setError(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  const close = () => {
    modalState.offlineOpen = false;
    notify();
  };
  const modalRef = useModalA11y(modalState.offlineOpen, close);

  useEffect(() => {
    if (modalState.offlineOpen) void refresh();
  }, [modalState.offlineOpen]);

  useEffect(() => {
    return subscribeOfflineDownload((snap) => {
      setBusyKey(snap.busyKey);
      setProgress({ done: snap.done, total: snap.total, label: snap.label });
    });
  }, []);

  if (!modalState.offlineOpen) return null;

  const handleDownload = async (cat: OfflineCategoryKey) => {
    setBusyKey(cat);
    setProgress({ done: 0, total: 1, label: "در حال آماده‌سازی..." });
    try {
      await downloadOfflineCategory(cat, (done, total, label) => {
        setProgress({ done, total, label });
      });
    } finally {
      setBusyKey(null);
      await refresh();
    }
  };

  const handleDownloadCourse = async (courseId: string, titleFa: string) => {
    setBusyKey(`course:${courseId}`);
    setProgress({ done: 0, total: 1, label: `آماده‌سازی ${titleFa}...` });
    try {
      await downloadOfflineCourse(courseId, titleFa, (done, total, label) => {
        setProgress({ done, total, label });
      });
    } finally {
      setBusyKey(null);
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
      ref={modalRef}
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
          بخش یا درس موردنظرتان را برای استفاده بدون اینترنت انتخاب کنید
          {storageUsage && storageUsage.usageBytes > 0 && (
            <span style={{ marginInlineStart: 8, opacity: 0.85 }}>
              · حافظه مصرفی: <bdi dir="ltr">{formatMB(storageUsage.usageBytes)}</bdi>
            </span>
          )}
        </div>

        {busyKey && (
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

          {supported && loading && !busyKey && (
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
                  className={`offline-cat-card ${cat.meta.accent} ${cat.isComplete && !cat.isOutdated ? "is-complete" : ""} ${busyKey === cat.meta.id ? "is-downloading" : ""}`}
                  disabled={Boolean(busyKey)}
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

          {supported && !loading && !error && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 8 }}>
                دانلود تک‌درس (درسنامه و تست)
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
                {AVAILABLE_COURSES.map((c) => {
                  const st = courseStats[c.id];
                  const complete = Boolean(st && st.total > 0 && st.cached >= st.total);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`btn btn-sm ${complete ? "offline-course-done" : ""}`}
                      style={{ justifyContent: "space-between", gap: 6 }}
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleDownloadCourse(c.id, c.titleFa)}
                    >
                      <span>{c.titleFa}</span>
                      <span style={{ fontSize: 11, color: complete ? "var(--ok-text)" : "var(--text-muted)" }}>
                        <bdi dir="ltr">{st ? (complete ? "✓" : formatMB(st.bytes)) : "..."}</bdi>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="offline-modal-foot">
          {hasAnyCached && (
            <button
              type="button"
              className="btn btn-sm btn-danger-ghost"
              disabled={Boolean(busyKey)}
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
