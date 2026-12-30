import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import "./styles/polish.css";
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
