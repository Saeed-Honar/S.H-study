/* Native ES Code-Splitting Loader: promise dedup, sync cache, safe retry & idle warm-up */

const LOADERS = {
  profile: () => import("./profile.js"),
  settings: () => import("./settings.js"),
  library: () => import("./library.js"),
  quiz: () => import("./quiz.js"),
  roadmap: () => import("./roadmap.js"),
  reader: () => import("./reader.js"),
  vault: () => import("./vault.js"),
  search: () => import("./search.js")
};

const resolved = new Map();
const inFlight = new Map();
let warmStarted = false;

export function getLoadedChunk(name) {
  return resolved.get(name) || null;
}

export function loadChunk(name) {
  if (resolved.has(name)) return Promise.resolve(resolved.get(name));
  if (inFlight.has(name)) return inFlight.get(name);
  const loader = LOADERS[name];
  if (!loader) return Promise.reject(new Error(`Unknown chunk: ${name}`));
  const p = loader()
    .then((mod) => {
      resolved.set(name, mod);
      inFlight.delete(name);
      return mod;
    })
    .catch((err) => {
      // Never cache failed imports so retry genuinely hits network/SW again
      inFlight.delete(name);
      throw err;
    });
  inFlight.set(name, p);
  return p;
}

/**
 * Quietly warms lazy chunks during browser idle time when online (and not in Save-Data mode),
 * keeping cold boot fast while ensuring instant navigation & offline readiness afterward.
 */
export function scheduleIdleChunkWarm() {
  if (warmStarted) return;
  if (typeof navigator !== "undefined") {
    if (navigator.onLine === false) return;
    if (navigator.connection && navigator.connection.saveData) return;
  }
  warmStarted = true;
  const order = ["search", "quiz", "library", "reader", "vault", "profile", "settings", "roadmap"];
  const startSequence = () => {
    let i = 0;
    const step = () => {
      if (i >= order.length) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const name = order[i++];
      if (resolved.has(name)) {
        setTimeout(step, 50);
        return;
      }
      loadChunk(name).catch(() => {}).finally(() => {
        if (typeof requestIdleCallback === "function") requestIdleCallback(step, { timeout: 2200 });
        else setTimeout(step, 260);
      });
    };
    step();
  };
  // Wait until window load + SW settled (capped) so cold boot & SW install never fight lazy warm-up
  const queueStart = () => {
    const swReady = (typeof navigator !== "undefined" && navigator.serviceWorker && !navigator.serviceWorker.controller)
      ? Promise.race([navigator.serviceWorker.ready.catch(() => {}), new Promise((r) => setTimeout(r, 3500))])
      : Promise.resolve();
    swReady.then(() => {
      if (typeof requestIdleCallback === "function") requestIdleCallback(startSequence, { timeout: 2500 });
      else setTimeout(startSequence, 1800);
    });
  };
  if (typeof document !== "undefined" && document.readyState !== "complete") {
    window.addEventListener("load", () => setTimeout(queueStart, 800), { once: true });
  } else {
    queueStart();
  }
}
