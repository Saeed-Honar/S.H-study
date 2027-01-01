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

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
