/* Motion Helpers: circular theme reveal, pill glide, stagger, undo ring, hold-confirm & button morph */

export function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Circular View Transition theme reveal expanding from the clicked control.
 * Falls back cleanly to instant applyFn() when unsupported or reduced-motion.
 */
export function transitionThemeCircular(originEl, applyFn) {
  if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
    applyFn();
    return;
  }
  const rect = originEl?.getBoundingClientRect?.();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : 28;
  const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const root = document.documentElement;
  root.classList.add("theme-vt-active");
  const transition = document.startViewTransition(() => {
    applyFn();
  });
  transition.ready.then(() => {
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${endRadius}px at ${x}px ${y}px)`
        ]
      },
      {
        duration: 420,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        pseudoElement: "::view-transition-new(root)"
      }
    );
  }).catch(() => {});
  transition.finished.finally(() => {
    root.classList.remove("theme-vt-active");
  });
}

/**
 * Sliding pill highlight for every .segmented-ctrl group inside rootEl.
 */
export function initSegmentedGlides(rootEl = document) {
  if (!rootEl) return;
  rootEl.querySelectorAll(".segmented-ctrl").forEach((ctrl) => {
    const active = ctrl.querySelector(".seg-btn.active");
    if (!active) return;
    let pill = ctrl.querySelector(".seg-glide-pill");
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "seg-glide-pill";
      pill.setAttribute("aria-hidden", "true");
      ctrl.prepend(pill);
      ctrl.classList.add("has-glide");
    }
    const updatePill = (instant = false) => {
      const target = ctrl.querySelector(".seg-btn.active");
      if (!target) return;
      const ctrlRect = ctrl.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (!targetRect.width || !ctrlRect.width) return;
      const x = targetRect.left - ctrlRect.left;
      if (instant) pill.style.transition = "none";
      else if (!prefersReducedMotion()) {
        pill.classList.remove("is-squashing");
        requestAnimationFrame(() => pill.classList.add("is-squashing"));
      }
      pill.style.width = `${Math.round(targetRect.width)}px`;
      pill.style.transform = `translate3d(${Math.round(x)}px, 0, 0)`;
      if (instant) requestAnimationFrame(() => { pill.style.transition = ""; });
    };
    updatePill(true);
    if (!ctrl.dataset.glideBound) {
      ctrl.dataset.glideBound = "1";
      ctrl.addEventListener("click", () => {
        requestAnimationFrame(() => updatePill(false));
      });
    }
  });
}

/**
 * Subtle staggered entrance for grids/lists (capped at 14 items for instant feel).
 */
export function playStagger(rootEl, selector) {
  if (!rootEl || prefersReducedMotion()) return;
  const items = rootEl.querySelectorAll(selector);
  const cap = Math.min(items.length, 14);
  for (let i = 0; i < cap; i++) {
    const el = items[i];
    el.style.setProperty("--stagger-i", String(i));
    el.classList.add("md-stagger-item");
  }
}

/**
 * Undo toast with circular SVG countdown ring for reversible deletions.
 */
export function showUndoToast(msg, onUndo, durationMs = 4500) {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = "toast toast-undo";
  el.innerHTML = `
    <span class="undo-ring-wrap" aria-hidden="true">
      <svg class="undo-ring-svg" viewBox="0 0 24 24">
        <circle class="undo-ring-track" cx="12" cy="12" r="9.5" />
        <circle class="undo-ring-progress" cx="12" cy="12" r="9.5" style="animation-duration:${durationMs}ms;" />
      </svg>
    </span>
    <span class="toast-undo-msg"></span>
    <button type="button" class="toast-undo-btn">بازگردانی</button>
  `;
  el.querySelector(".toast-undo-msg").textContent = msg;
  container.appendChild(el);

  let settled = false;
  const dismiss = () => {
    if (settled) return;
    settled = true;
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(dismiss, durationMs);
  el.querySelector(".toast-undo-btn").onclick = async () => {
    if (settled) return;
    clearTimeout(timer);
    dismiss();
    if (typeof onUndo === "function") await onUndo();
  };
}

/**
 * Hold-to-confirm guard for destructive actions (e.g. Logout).
 */
export function attachHoldConfirm(btn, onConfirm, holdMs = 800, idleHint = "") {
  if (!btn || btn.dataset.holdBound === "1") return;
  btn.dataset.holdBound = "1";
  btn.classList.add("btn-hold-confirm");
  if (idleHint) btn.title = idleHint;

  let rafId = null;
  let startAt = 0;
  let triggered = false;

  const stop = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    btn.classList.remove("is-holding");
    if (!triggered) btn.style.setProperty("--hold-p", "0");
  };

  const tick = () => {
    const p = Math.min(1, (Date.now() - startAt) / holdMs);
    btn.style.setProperty("--hold-p", p.toFixed(3));
    if (p >= 1) {
      triggered = true;
      stop();
      btn.style.setProperty("--hold-p", "0");
      onConfirm();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const start = (e) => {
    if (e.type === "mousedown" && e.button !== 0) return;
    triggered = false;
    startAt = Date.now();
    btn.classList.add("is-holding");
    rafId = requestAnimationFrame(tick);
  };

  btn.addEventListener("pointerdown", start);
  ["pointerup", "pointerleave", "pointercancel"].forEach((evt) => btn.addEventListener(evt, stop));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onConfirm();
    }
  });
  // Block accidental single tap while allowing programmatic .click() fallback if needed
  btn.addEventListener("click", (e) => {
    if (e.isTrusted && !triggered) {
      e.preventDefault();
      e.stopPropagation();
    }
    triggered = false;
  }, true);
}

/**
 * Smooth button state morph: "idle" | "loading" | "done".
 */
export function setButtonMorph(btn, status, labelText = null) {
  if (!btn) return;
  const span = btn.querySelector("[data-morph-lbl]") || btn.querySelector("span:last-child");
  if (!btn.dataset.origLabel && span) btn.dataset.origLabel = span.textContent;
  btn.classList.remove("is-morph-loading", "is-morph-done");
  if (status === "loading") {
    btn.disabled = true;
    btn.classList.add("is-morph-loading");
    if (span && labelText) span.textContent = labelText;
  } else if (status === "done") {
    btn.disabled = false;
    btn.classList.add("is-morph-done");
    if (span && labelText) span.textContent = labelText;
    setTimeout(() => {
      btn.classList.remove("is-morph-done");
      if (span && btn.dataset.origLabel) span.textContent = btn.dataset.origLabel;
    }, 1400);
  } else {
    btn.disabled = false;
    if (span && btn.dataset.origLabel) span.textContent = btn.dataset.origLabel;
  }
}

/**
 * Lightweight GPU-only arrival transition when switching primary views.
 */
export function playViewEnter(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove("md-view-enter");
  requestAnimationFrame(() => {
    el.classList.add("md-view-enter");
  });
}

/**
 * Trigger smooth handoff reveal on newly injected content inside container.
 */
export function playHandoff(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove("md-handoff-in");
  void el.offsetWidth;
  el.classList.add("md-handoff-in");
}

/**
 * Origin-aware modal opening: grows smoothly from the clicked trigger element.
 */
export function openModalFrom(modalBackdrop, originEl = null) {
  if (!modalBackdrop) return;
  const dialog = modalBackdrop.querySelector(".modal");
  if (dialog && originEl && typeof originEl.getBoundingClientRect === "function" && !prefersReducedMotion()) {
    const r = originEl.getBoundingClientRect();
    const ox = r.left + r.width / 2;
    const oy = r.top + r.height / 2;
    const dRect = dialog.getBoundingClientRect();
    const cx = dRect.width ? (ox - dRect.left) : window.innerWidth / 2;
    const cy = dRect.height ? (oy - dRect.top) : window.innerHeight / 2;
    const tx = Math.max(-180, Math.min(180, ox - window.innerWidth / 2));
    const ty = Math.max(-180, Math.min(180, oy - window.innerHeight / 2));
    dialog.style.setProperty("--origin-x", `${Math.round(tx)}px`);
    dialog.style.setProperty("--origin-y", `${Math.round(ty)}px`);
    if (dRect.width && dRect.height) {
      dialog.style.transformOrigin = `${Math.round(Math.max(0, Math.min(dRect.width, cx)))}px ${Math.round(Math.max(0, Math.min(dRect.height, cy)))}px`;
    } else {
      dialog.style.transformOrigin = "center center";
    }
  } else if (dialog) {
    dialog.style.removeProperty("--origin-x");
    dialog.style.removeProperty("--origin-y");
    dialog.style.transformOrigin = "center center";
  }
  modalBackdrop.classList.add("open");
}

/**
 * Liquid fill animation for bookmark icon toggles.
 */
export function playBookmarkLiquid(iconEl, isSaved) {
  if (!iconEl || prefersReducedMotion()) return;
  iconEl.classList.remove("bm-liquid-in", "bm-liquid-out");
  void iconEl.offsetWidth;
  iconEl.classList.add(isSaved ? "bm-liquid-in" : "bm-liquid-out");
}

/**
 * Subtle squash/press animation on theme lamp toggle.
 */
export function playLampTap(btn) {
  if (!btn || prefersReducedMotion()) return;
  btn.classList.remove("lamp-tap");
  void btn.offsetWidth;
  btn.classList.add("lamp-tap");
}
