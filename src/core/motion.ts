/* Motion Helpers: circular theme reveal, reduced-motion guard, button/lamp micro-interactions */

export function prefersReducedMotion(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function transitionThemeCircular(originEl: HTMLElement | null, applyFn: () => void): void {
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };
  const isCoarsePointer = Boolean(
    typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(pointer: coarse)").matches
  );
  // Skip full-screen GPU bitmap view transition on mobile/touch WebViews to avoid a visible frame stall
  if (isCoarsePointer || prefersReducedMotion() || typeof docWithVT.startViewTransition !== "function") {
    applyFn();
    return;
  }
  const rect = originEl?.getBoundingClientRect?.();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : 28;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );
  const root = document.documentElement;
  root.classList.add("theme-vt-active");
  const transition = docWithVT.startViewTransition(() => {
    applyFn();
  });
  transition.ready
    .then(() => {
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
    })
    .catch(() => {});
  transition.finished.finally(() => {
    root.classList.remove("theme-vt-active");
  });
}

export function canUseDesktopViewTransition(): boolean {
  const docWithVT = document as Document & { startViewTransition?: unknown };
  const isCoarsePointer = Boolean(
    typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(pointer: coarse)").matches
  );
  return !isCoarsePointer && !prefersReducedMotion() && typeof docWithVT.startViewTransition === "function";
}

export function transitionView(
  applyFn: () => void,
  dir: "forward" | "back" | "fade" = "fade"
): void {
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => {
      finished: Promise<void>;
    };
  };
  // Keep touch WebViews instantaneous and honor reduced motion (react-view-transitions recipe)
  if (!canUseDesktopViewTransition()) {
    applyFn();
    return;
  }
  const root = document.documentElement;
  root.classList.add("scrub-vt-active");
  root.dataset.vtDir = dir;
  const transition = docWithVT.startViewTransition!(() => {
    applyFn();
  });
  transition.finished.finally(() => {
    root.classList.remove("scrub-vt-active");
    delete root.dataset.vtDir;
  });
}

export function playLampTap(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove("is-lamp-tapping");
  void el.offsetWidth;
  el.classList.add("is-lamp-tapping");
  window.setTimeout(() => el.classList.remove("is-lamp-tapping"), 360);
}

export function playBookmarkLiquid(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove("is-liquid-pop");
  void el.offsetWidth;
  el.classList.add("is-liquid-pop");
  window.setTimeout(() => el.classList.remove("is-liquid-pop"), 420);
}
