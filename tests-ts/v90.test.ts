import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { decideSwipeAxis, isInEdgeGestureZone, shouldCommitSwipe } from "../src/core/swipe";
import { AUTO_UPDATE_MAX_BYTES, shouldAutoApplyUpdate } from "../src/core/updater";
import {
  getBookSizeLabelFa,
  getDefaultBookSize,
  normalizeForMatch,
  parseBookSizePx
} from "../src/core/utils";
import { buildChunkRuns, compareRunsInReadingOrder, type ChunkEntry } from "../src/core/vaultRuns";

const noRow = () => null;
const parseRow = (c: ChunkEntry) =>
  c.tableHeaders && c.tableCells ? { headers: c.tableHeaders, cells: c.tableCells } : null;

describe("v90 Bank highlight merging & ordering", () => {
  it("merges consecutive text chunks from the same group into one run", () => {
    const entries: ChunkEntry[] = [
      { id: "m1_full_b1_c2", microId: "m1", text: "دوم.", seq: 1, group: "m1_full", savedAt: 20 },
      { id: "m1_full_b1_c1", microId: "m1", text: "اول.", seq: 0, group: "m1_full", savedAt: 10 },
      { id: "m1_full_b1_c4", microId: "m1", text: "چهارم.", seq: 3, group: "m1_full", savedAt: 30 }
    ];
    const runs = buildChunkRuns(entries, noRow);
    expect(runs).toHaveLength(2);
    const merged = runs.find((r) => r.ids.length === 2)!;
    expect(merged.ids).toEqual(["m1_full_b1_c1", "m1_full_b1_c2"]);
    expect(merged.text).toBe("اول. دوم.");
    expect(merged.savedAt).toBe(20);
  });

  it("merges consecutive table rows only when headers match", () => {
    const entries: ChunkEntry[] = [
      {
        id: "m1_full_t1_r1",
        microId: "m1",
        text: "A: 1",
        tableHeaders: ["A", "B"],
        tableCells: ["1", "2"],
        savedAt: 10
      },
      {
        id: "m1_full_t1_r2",
        microId: "m1",
        text: "A: 3",
        tableHeaders: ["A", "B"],
        tableCells: ["3", "4"],
        savedAt: 20
      },
      {
        id: "m1_full_t1_r3",
        microId: "m1",
        text: "X: 5",
        tableHeaders: ["X", "Y"],
        tableCells: ["5", "6"],
        savedAt: 30
      }
    ];
    const runs = buildChunkRuns(entries, parseRow);
    expect(runs).toHaveLength(2);
    const tableRun = runs.find((r) => r.ids.length === 2)!;
    expect(tableRun.table?.rows).toHaveLength(2);
  });

  it("merges consecutive quiz-explanation highlights via qexp fallback regex", () => {
    const entries: ChunkEntry[] = [
      { id: "qexp_q1_c0_c1", qId: "q1", text: "جمله اول.", savedAt: 1 },
      { id: "qexp_q1_c0_c2", qId: "q1", text: "جمله دوم.", savedAt: 2 }
    ];
    const runs = buildChunkRuns(entries, noRow);
    expect(runs).toHaveLength(1);
    expect(runs[0].text).toBe("جمله اول. جمله دوم.");
  });

  it("orders runs by chapter number, topic index, then chunk position", () => {
    const entries: ChunkEntry[] = [
      { id: "a", unitId: "ch_010", microIndex: 0, microTitle: "ده", text: "ch10", savedAt: 1 },
      { id: "b", unitId: "ch_002", microIndex: 2, microTitle: "دوم", text: "ch2-m2", savedAt: 2 },
      { id: "c", unitId: "ch_002", microIndex: 0, microTitle: "اول", text: "ch2-m0", savedAt: 3 }
    ];
    const runs = buildChunkRuns(entries, noRow).sort(compareRunsInReadingOrder);
    expect(runs.map((r) => r.first.id)).toEqual(["c", "b", "a"]);
  });
});

describe("auto-update under 10 MB & deterministic swipe guards", () => {
  it("auto-applies same-major updates up to 10 MB and blocks major or oversized updates", () => {
    expect(AUTO_UPDATE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(shouldAutoApplyUpdate(4 * 1024 * 1024, false)).toBe(true);
    expect(shouldAutoApplyUpdate(10 * 1024 * 1024, false)).toBe(true);
    expect(shouldAutoApplyUpdate(10 * 1024 * 1024 + 1, false)).toBe(false);
    expect(shouldAutoApplyUpdate(1 * 1024 * 1024, true)).toBe(false);
    expect(shouldAutoApplyUpdate(-1, false)).toBe(false);
  });

  it("locks vertical scrolling early and only engages horizontal swipe on flat drags", () => {
    expect(decideSwipeAxis(0, 11)).toBe("y");
    expect(decideSwipeAxis(12, 12)).toBe("y"); // diagonal scroll -> vertical wins
    expect(decideSwipeAxis(20, 12)).toBe(""); // too angled/short -> don't hijack
    expect(decideSwipeAxis(24, 6)).toBe("x"); // clear flat horizontal drag
    expect(decideSwipeAxis(-30, 8)).toBe("x");
  });

  it("protects left/right browser edge zones and ignores slow short drifts", () => {
    expect(isInEdgeGestureZone(10, 390)).toBe(true);
    expect(isInEdgeGestureZone(380, 390)).toBe(true);
    expect(isInEdgeGestureZone(120, 390)).toBe(false);
    expect(shouldCommitSwipe(65, 400)).toBe(true);
    expect(shouldCommitSwipe(45, 90)).toBe(true); // crisp flick
    expect(shouldCommitSwipe(45, 650)).toBe(false); // slow drift
    expect(shouldCommitSwipe(25, 80)).toBe(false); // too short
  });

  it("preserves unbroken mobile portrait slide-mode flex scroll chain in CSS", () => {
    const qrCss = readFileSync(resolve(process.cwd(), "src/styles/quiz-reader.css"), "utf8");
    const v90Css = readFileSync(resolve(process.cwd(), "src/styles/ui-v90.css"), "utf8");
    const appTsx = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");

    expect(qrCss).toContain("body.reader-mobile-locked #root");
    expect(qrCss).toContain("body.reader-mobile-locked .container.reader-container > div");
    expect(qrCss).toMatch(/body\.reader-mobile-locked\s+\.container\.reader-container\s*>\s*div\s*\{[^}]*min-height:\s*0/s);
    expect(qrCss).toMatch(/body\.reader-mobile-locked\s+\.lesson-body-scroll\s*\{[^}]*overflow-y:\s*auto/s);
    expect(v90Css).toMatch(/@media\s*\(max-width:\s*640px\)\s*\{\s*body\.reader-mobile-locked/s);
    expect(appTsx).toContain("if (lockMobile && !wasLocked");
  });

  it("applies device-aware default font size and clamps precision ruler values", () => {
    const origWidth = window.innerWidth;
    try {
      Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
      expect(getDefaultBookSize()).toBe("14.5px");
      Object.defineProperty(window, "innerWidth", { value: 768, configurable: true });
      expect(getDefaultBookSize()).toBe("16.5px");
      Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
      expect(getDefaultBookSize()).toBe("16.5px");
    } finally {
      Object.defineProperty(window, "innerWidth", { value: origWidth, configurable: true });
    }
    expect(parseBookSizePx("10")).toBe(13);
    expect(parseBookSizePx("30")).toBe(24);
    expect(parseBookSizePx("15.7")).toBe(15.5);
    expect(getBookSizeLabelFa(14.5)).toBe("کوچک");
    expect(getBookSizeLabelFa(16.5)).toBe("عادی");
    expect(getBookSizeLabelFa(19)).toBe("درشت");
  });

  it("normalizes Persian and Arabic digits in search matching (Postel's Law)", () => {
    expect(normalizeForMatch("فصل ۱۲")).toBe(normalizeForMatch("فصل 12"));
    expect(normalizeForMatch("ویتامین ب١٢")).toBe(normalizeForMatch("ویتامین ب12"));
  });

  it("keeps overscroll-behavior: contain on modals and scrollable drawers", () => {
    const v92Css = readFileSync(resolve(process.cwd(), "src/styles/ui-v92.css"), "utf8");
    expect(v92Css).toContain(".modal-backdrop");
    expect(v92Css).toContain(".stepper-panel");
    expect(v92Css).toContain("overscroll-behavior: contain;");
  });

  it("removes approximate reading-time badge and scopes double-tap tip per account", () => {
    const readerTsx = readFileSync(resolve(process.cwd(), "src/views/ReaderView.tsx"), "utf8");
    const polishCss = readFileSync(resolve(process.cwd(), "src/styles/polish.css"), "utf8");
    const syncTs = readFileSync(resolve(process.cwd(), "src/core/sync.ts"), "utf8");

    expect(readerTsx).not.toContain("lesson-read-est");
    expect(readerTsx).not.toContain("دقیقه مطالعه");
    expect(polishCss).not.toContain(".lesson-read-est");
    expect(readerTsx).toContain("doubleTapTipDismissed");
    expect(readerTsx).toContain("elitemd_tip_doubletap_v1:${code}");
    expect(syncTs).toContain("mergedUiFlags");
  });

  it("protects Persian cursive shaping across Chrome, Firefox, Safari and older WebViews", () => {
    const v92Css = readFileSync(resolve(process.cwd(), "src/styles/ui-v92.css"), "utf8");
    const viteCfg = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(v92Css).toContain(".book-body > :is(p, ul, ol, blockquote, h2, h3, h4, hr)");
    expect(v92Css).toContain("max-width: none;");
    expect(v92Css).not.toMatch(/box-decoration-break\s*:/);
    expect(v92Css).toContain("@supports (text-justify: inter-word)");
    expect(v92Css).toContain("@supports (-webkit-touch-callout: none)");
    expect(v92Css).toContain("text-justify: inter-word;");
    expect(v92Css).toContain("font-kerning: none;");
    expect(v92Css).toContain('font-feature-settings: "kern" 0, "liga" 1;');
    expect(v92Css).toContain(".book-body.rtl-body :is(p, li, blockquote)");
    expect(v92Css).toContain("@media (min-width: 960px) and (orientation: landscape)");
    expect(viteCfg).toContain('target: "es2020"');
  });

  it("wires interactive 6-section site guide modal (no page-jumping tour) with Settings trigger", () => {
    const guideTs = readFileSync(resolve(process.cwd(), "src/core/siteGuide.ts"), "utf8");
    const settingsTsx = readFileSync(resolve(process.cwd(), "src/views/SettingsView.tsx"), "utf8");
    const appTsx = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const itemMatches = guideTs.match(/id:\s*"[^"]+"/g) || [];

    expect(itemMatches).toHaveLength(6);
    expect(guideTs).toContain("siteGuidePromptSeen");
    expect(guideTs).toContain("openSiteGuide");
    expect(settingsTsx).toContain("راهنمای سایت");
    expect(settingsTsx).toContain("openSiteGuide");
    expect(appTsx).toContain("<SiteGuideWelcomeModal />");
    expect(appTsx).toContain("<SiteGuideModal />");
    expect(appTsx).not.toContain("<SiteGuideTour />");
  });
});
