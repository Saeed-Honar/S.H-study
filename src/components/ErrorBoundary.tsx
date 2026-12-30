import { Component, type ErrorInfo, type ReactNode } from "react";
import { isChunkLoadError, recordClientError } from "../core/errorLog";
import { ssGet, ssRemove, ssSet } from "../core/safeStorage";
import { state, notify } from "../core/store";

const CHUNK_RELOAD_GUARD = "elitemd_chunk_reload_once";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  isChunkError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordClientError("ErrorBoundary", error);
    if (info?.componentStack) {
      recordClientError("ErrorBoundaryStack", info.componentStack.slice(0, 320));
    }
    if (
      isChunkLoadError(error) &&
      typeof window !== "undefined" &&
      (typeof navigator === "undefined" || navigator.onLine !== false) &&
      !ssGet(CHUNK_RELOAD_GUARD)
    ) {
      ssSet(CHUNK_RELOAD_GUARD, "1");
      // Guarded one-time reload when a new deployment invalidates an old lazy chunk.
      try {
        window.location.reload();
      } catch {
        // ignore in non-browser test environments
      }
    }
  }

  private handleReload = () => {
    ssRemove(CHUNK_RELOAD_GUARD);
    if (typeof window !== "undefined") window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="card empty-state" style={{ padding: "32px 16px" }} role="alert">
          <div style={{ fontWeight: 600, color: "var(--text-bright)", marginBottom: 6 }}>
            {this.state.isChunkError ? "نسخه جدیدی از برنامه منتشر شده است" : "بارگذاری این بخش انجام نشد"}
          </div>
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 14 }}>
            {this.state.isChunkError
              ? "برای دریافت فایل‌های تازه، برنامه را یک بار بازنشانی کنید."
              : "اتصال اینترنت را بررسی کنید و دوباره تلاش کنید."}
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            {this.state.isChunkError ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={this.handleReload}>
                بارگذاری مجدد برنامه
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  ssRemove(CHUNK_RELOAD_GUARD);
                  this.setState({ hasError: false, isChunkError: false });
                }}
              >
                تلاش مجدد
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                ssRemove(CHUNK_RELOAD_GUARD);
                this.setState({ hasError: false, isChunkError: false });
                state.view = "hub";
                notify();
              }}
            >
              بازگشت به خانه
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
