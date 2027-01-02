import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/views.css";
import "./styles/quiz-reader.css";
import "./styles/modals.css";
import "./styles/motion.css";
import "./styles/profile-enhancements.css";
import "./styles/charts-reports.css";
import "./styles/search.css";
import "./styles/polish.css";
import "./styles/ui-v90.css";
import "./styles/ui-v92.css";
import { recordClientError } from "./core/errorLog";
import App from "./App";

if (typeof window !== "undefined") {
  window.addEventListener("error", (ev) => {
    recordClientError("window.error", ev.error || ev.message || "Unknown runtime error");
  });
  window.addEventListener("unhandledrejection", (ev) => {
    recordClientError("unhandledrejection", ev.reason || "Unhandled promise rejection");
  });
}

const bootStartedAt = typeof performance !== "undefined" ? performance.now() : 0;

function dismissBootSplash(): void {
  if (typeof document === "undefined") return;
  const splash = document.getElementById("scrubBootSplash");
  if (!splash) return;
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const elapsed = typeof performance !== "undefined" ? performance.now() - bootStartedAt : 500;
  const minBeatMs = reduced ? 0 : 380;
  const waitMs = Math.max(0, minBeatMs - elapsed);

  const finish = () => {
    splash.classList.add("is-done");
    const cleanup = () => {
      if (splash.parentNode) splash.parentNode.removeChild(splash);
    };
    splash.addEventListener("transitionend", cleanup, { once: true });
    window.setTimeout(cleanup, 420);
  };

  if (waitMs <= 16) {
    window.requestAnimationFrame(() => window.requestAnimationFrame(finish));
  } else {
    window.setTimeout(() => window.requestAnimationFrame(finish), waitMs);
  }
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
  dismissBootSplash();
}
