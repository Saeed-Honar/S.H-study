import { Component, type ErrorInfo, type ReactNode } from "react";
import { state, notify } from "../core/store";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error handled gracefully by retry UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="card empty-state" style={{ padding: "32px 16px" }}>
          <div style={{ fontWeight: 600, color: "var(--text-bright)", marginBottom: 6 }}>
            بارگذاری این بخش انجام نشد
          </div>
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 14 }}>
            اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => this.setState({ hasError: false })}
            >
              تلاش مجدد
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                this.setState({ hasError: false });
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
