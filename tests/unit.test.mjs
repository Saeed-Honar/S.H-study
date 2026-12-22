import { test } from "node:test";
import assert from "node:assert/strict";

// Minimal browser-like globals for modules that read localStorage/navigator at import time
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear(),
  key: (i) => [...memStore.keys()][i] ?? null,
  get length() { return memStore.size; }
};
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  matchMedia: () => ({ matches: false }),
  SH_SUPABASE_CONFIG: {}
};
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true },
    configurable: true
  });
}

const utils = await import("../js/utils.js");
const md = await import("../js/markdown.js");
const sync = await import("../js/sync.js");

test("cleanTitle normalizes Arabic letters and extra spaces", () => {
  assert.equal(utils.cleanTitle("`كتاب  طبي`"), "کتاب طبی");
  assert.equal(utils.cleanTitle("أمیکس"), "اومیکس");
});

test("hasPersian detects Persian script accurately", () => {
  assert.equal(utils.hasPersian("روانپزشکی"), true);
  assert.equal(utils.hasPersian("Psychiatry 101"), false);
});

test("estimateMinutes floors to at least 1 minute", () => {
  assert.equal(utils.estimateMinutes(0), 1);
  assert.equal(utils.estimateMinutes(340), 2);
});

test("escapeHtml escapes HTML special characters", () => {
  assert.equal(utils.escapeHtml(`<b title="x">a&b</b>`), "&lt;b title=&quot;x&quot;&gt;a&amp;b&lt;/b&gt;");
});

test("stripDecorativeChapterBanner removes leading chapter banner on first micro only", () => {
  const sample = "![Banner](images/ch_001/image_001.webp)\n\n# Heading";
  assert.equal(md.stripDecorativeChapterBanner(sample, true), "# Heading");
  assert.equal(md.stripDecorativeChapterBanner(sample, false), sample);
});

test("splitMarkdownIntoSlides splits long markdown cleanly without losing headings", () => {
  const long = "# Title\n\nFirst paragraph with clinical facts.\n\n---\n\n## Second\n\nAnother paragraph here.";
  const slides = md.splitMarkdownIntoSlides(long);
  assert.ok(slides.length >= 1);
  assert.ok(slides.join("\n").includes("# Title"));
  assert.ok(slides.join("\n").includes("## Second"));
});

test("mergeProfiles unions completed items and respects deletedChunks timestamps", () => {
  const local = {
    code: "ali",
    resetEpoch: 1,
    updatedAt: "2026-01-01T10:00:00.000Z",
    completed: { a: true },
    savedChunks: { c1: { id: "c1", text: "keep", savedAt: 500 } },
    deletedChunks: { c2: 900 },
    savedQuestions: {},
    deletedQuestions: {},
    quizAnswers: {},
    quizStats: { q1: { ok: 2, err: 1, lastAt: 100 } },
    totalMinutes: 12,
    puzzles: 20,
    streak: { count: 2, lastDate: "2026-01-01" }
  };
  const remote = {
    code: "ali",
    resetEpoch: 1,
    updatedAt: "2026-01-01T12:00:00.000Z",
    completed: { b: true },
    savedChunks: { c2: { id: "c2", text: "old-deleted", savedAt: 400 } },
    deletedChunks: {},
    savedQuestions: {},
    deletedQuestions: {},
    quizAnswers: {},
    quizStats: { q1: { ok: 1, err: 3, lastAt: 200 } },
    totalMinutes: 18,
    puzzles: 30,
    streak: { count: 3, lastDate: "2026-01-01" }
  };

  const merged = sync.mergeProfiles(local, remote);
  assert.deepEqual(Object.keys(merged.completed).sort(), ["a", "b"]);
  assert.ok(merged.savedChunks.c1);
  assert.equal(merged.savedChunks.c2, undefined);
  assert.equal(merged.totalMinutes, 18);
  assert.equal(merged.quizStats.q1.ok, 2);
  assert.equal(merged.quizStats.q1.err, 3);
});

test("mergeProfiles prefers higher resetEpoch over newer timestamp", () => {
  const local = {
    code: "sara",
    resetEpoch: 2,
    updatedAt: "2025-01-01T00:00:00.000Z",
    completed: {},
    pwHash: "h1",
    pwSalt: "s1"
  };
  const remote = {
    code: "sara",
    resetEpoch: 1,
    updatedAt: "2026-12-01T00:00:00.000Z",
    completed: { oldItem: true },
    pwHash: "h2",
    pwSalt: "s2"
  };
  const merged = sync.mergeProfiles(local, remote);
  assert.equal(merged.resetEpoch, 2);
  assert.deepEqual(merged.completed, {});
  assert.equal(merged.pwHash, "h2");
});
