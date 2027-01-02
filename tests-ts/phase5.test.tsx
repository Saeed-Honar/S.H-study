import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { buildCurrentHash } from "../src/core/router";
import {
  consumeTabSlideDir,
  getCurrentTabIndex,
  PRIMARY_TABS,
  setNextTabSlideDir
} from "../src/core/swipe";
import { isRealStudyActive } from "../src/core/studyTimer";
import { runHybridQuickSearch, resetHybridSearchCache } from "../src/core/hybridSearch";
import { state } from "../src/core/store";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { useModalA11y } from "../src/hooks/useModalA11y";
import { clearClientErrors, readClientErrors } from "../src/core/errorLog";
import { hydrateBootSnapshot, saveBootSnapshot } from "../src/core/loaderSnapshot";
import { APP_VERSION, AVAILABLE_COURSES, getCourseOrderRank } from "../src/core/constants";
import { defaultProfile } from "../src/core/storage";
import { extractLessonToc } from "../src/components/reader/ReaderTocSheet";
import { getRunTags } from "../src/core/vaultTags";
import type { ChunkRun } from "../src/core/vaultRuns";

describe("Phase 5 core & a11y tests", () => {
  beforeEach(() => {
    state.isAuthenticated = true;
    state.profile = defaultProfile("test");
    state.view = "hub";
    state.selectedQuizCourseId = null;
    state.selectedCourseId = null;
    state.quizMode = null;
    state.quizChapterId = null;
    state.quizExamGroup = null;
    state.activeChapter = null;
    state.activeBookId = "mcgee";
    resetHybridSearchCache();
    clearClientErrors();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("buildCurrentHash handles auth, views, and quiz routes", () => {
    state.isAuthenticated = false;
    expect(buildCurrentHash()).toBe("#login");

    state.isAuthenticated = true;
    state.view = "hub";
    expect(buildCurrentHash()).toBe("#hub");

    state.view = "learning";
    expect(buildCurrentHash()).toBe("#learning");

    state.view = "comprehensive";
    state.selectedCourseId = "cardiology";
    expect(buildCurrentHash()).toBe("#comprehensive/cardiology");

    state.view = "quiz";
    state.selectedQuizCourseId = "pharmacology";
    state.quizMode = "chapter";
    state.quizChapterId = "ch_001";
    state.quizIndex = 4;
    expect(buildCurrentHash()).toBe("#quiz/pharmacology/chapter/ch_001/4");

    state.quizMode = "exam_desc";
    state.quizExamGroup = "residency";
    state.quizIndex = 12;
    expect(buildCurrentHash()).toBe("#quiz/pharmacology/exam_desc/residency/12");
  });

  it("swipe RTL helpers track primary tab order and slide direction", () => {
    expect(PRIMARY_TABS).toEqual(["hub", "learning", "quiz", "profile", "settings"]);
    state.view = "hub";
    expect(getCurrentTabIndex()).toBe(0);
    state.view = "quiz";
    state.selectedQuizCourseId = "cardiology";
    expect(getCurrentTabIndex()).toBe(-1);
    state.selectedQuizCourseId = null;
    expect(getCurrentTabIndex()).toBe(2);

    setNextTabSlideDir("hub", "profile");
    expect(consumeTabSlideDir()).toBe("to-left");
    expect(consumeTabSlideDir()).toBe("");

    setNextTabSlideDir("settings", "learning");
    expect(consumeTabSlideDir()).toBe("to-right");
  });

  it("isRealStudyActive only counts active reader or live quiz", () => {
    state.view = "hub";
    expect(isRealStudyActive()).toBe(false);

    state.view = "quiz";
    state.selectedQuizCourseId = "cardiology";
    state.quizMode = "chapter";
    state.quizChapterId = null;
    expect(isRealStudyActive()).toBe(false);

    state.quizChapterId = "ch_001";
    expect(isRealStudyActive()).toBe(true);

    state.quizMode = "mixed";
    state.quizChapterId = null;
    expect(isRealStudyActive()).toBe(true);
  });

  it("runHybridQuickSearch finds Persian and English course titles", () => {
    const faHits = runHybridQuickSearch("قلب", 5);
    expect(faHits.some((h) => h.kind === "course" && h.courseId === "cardiology")).toBe(true);

    const enHits = runHybridQuickSearch("pharma", 5);
    expect(enHits.some((h) => h.kind === "course" && h.courseId === "pharmacology")).toBe(true);

    const giHits = runHybridQuickSearch("گوارش", 5);
    expect(giHits.some((h) => h.kind === "course" && h.courseId === "gastroenterology")).toBe(true);

    const entHits = runHybridQuickSearch("گوش", 5);
    expect(entHits.some((h) => h.kind === "course" && h.courseId === "ent")).toBe(true);

    expect(runHybridQuickSearch("ا", 5)).toEqual([]);
  });

  it("extractLessonToc parses h2-h4 headings across slides and ignores fenced code", () => {
    const slides = [
      "## علائم بالینی\nمتن نمونه\n```md\n## نباید حساب شود\n```\n### نشانه‌های خطر",
      "#### درمان خط اول\nادامه متن"
    ];
    const items = extractLessonToc(slides, slides.join("\n"), false);
    expect(items.map((x) => [x.level, x.text, x.slideIdx])).toEqual([
      [2, "علائم بالینی", 0],
      [3, "نشانه‌های خطر", 0],
      [4, "درمان خط اول", 1]
    ]);
  });

  it("getRunTags deduplicates valid clinical tags across merged chunks", () => {
    const run: ChunkRun = {
      key: "c1+c2",
      ids: ["c1", "c2"],
      items: [
        { id: "c1", text: "نکته اول", tags: ["trap", "dose"] },
        { id: "c2", text: "نکته دوم", tags: ["dose", "gold"] }
      ],
      first: { id: "c1", text: "نکته اول", tags: ["trap", "dose"] },
      text: "نکته اول نکته دوم",
      table: null,
      savedAt: 1
    };
    expect(getRunTags(run)).toEqual(["trap", "dose", "gold"]);
  });

  it("hydrateBootSnapshot rejects stale appVersion snapshots and keeps matching ones", () => {
    localStorage.setItem(
      "elitemd_boot_snapshot_v2",
      JSON.stringify({
        appVersion: "v0-stale",
        ts: Date.now(),
        courseIndexes: { psychiatry: { version: "1.0.0", chapters: [{ unit_id: "ch_001" }] } }
      })
    );
    state.courseIndexCache.clear();
    expect(hydrateBootSnapshot()).toBe(false);
    expect(state.courseIndexCache.has("psychiatry")).toBe(false);
    expect(localStorage.getItem("elitemd_boot_snapshot_v2")).toBeNull();

    state.courseIndexCache.set("gastroenterology", {
      course_id: "gastroenterology",
      version: "0.4.0",
      chapters: [{ unit_id: "ch_001", title_fa: "درد شکمی و سوءجذب" }]
    } as never);
    saveBootSnapshot();
    const saved = JSON.parse(localStorage.getItem("elitemd_boot_snapshot_v2") || "{}");
    expect(saved.appVersion).toBe(APP_VERSION);

    state.courseIndexCache.clear();
    expect(hydrateBootSnapshot()).toBe(true);
    expect(state.courseIndexCache.has("gastroenterology")).toBe(true);
    localStorage.removeItem("elitemd_boot_snapshot_v2");
  });

  it("ErrorBoundary catches render failures, records diagnostic log, and renders alert", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Boom(): null {
      throw new Error("boom test error");
    }
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const errs = readClientErrors();
    expect(errs.some((e) => e.source === "ErrorBoundary" && e.message.includes("boom test error"))).toBe(true);
  });

  it("useModalA11y closes on Escape and locks/restores body scroll", () => {
    function Demo() {
      const [open, setOpen] = useState(false);
      const ref = useModalA11y(open, () => setOpen(false));
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            باز کردن
          </button>
          {open && (
            <div ref={ref} role="dialog" aria-modal="true">
              <button type="button" onClick={() => setOpen(false)}>
                بستن
              </button>
            </div>
          )}
        </div>
      );
    }
    render(<Demo />);
    fireEvent.click(screen.getByText("باز کردن"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("orders AVAILABLE_COURSES and future courses according to canonical curriculum order", () => {
    const ids = AVAILABLE_COURSES.map((c) => c.id);
    expect(ids).toEqual([
      "pulmonology",
      "endocrinology",
      "hematology",
      "gastroenterology",
      "nephrology",
      "rheumatology",
      "cardiology",
      "surgery",
      "pediatrics",
      "obgyn",
      "psychiatry",
      "dermatology",
      "orthopedics",
      "ent",
      "pharmacology"
    ]);
    expect(getCourseOrderRank("hematology")).toBeGreaterThan(getCourseOrderRank("endocrinology"));
    expect(getCourseOrderRank("hematology")).toBeLessThan(getCourseOrderRank("gastroenterology"));
    expect(getCourseOrderRank("orthopedics")).toBeGreaterThan(getCourseOrderRank("dermatology"));
    expect(getCourseOrderRank("orthopedics")).toBeLessThan(getCourseOrderRank("urology"));
    expect(getCourseOrderRank("surgery")).toBeGreaterThan(getCourseOrderRank("cardiology"));
    expect(getCourseOrderRank("surgery")).toBeLessThan(getCourseOrderRank("pediatrics"));
    expect(getCourseOrderRank("nutrition")).toBeGreaterThan(getCourseOrderRank("medical_physics"));
    expect(getCourseOrderRank("unknown_future_course")).toBeGreaterThan(getCourseOrderRank("nutrition"));
  });
});
