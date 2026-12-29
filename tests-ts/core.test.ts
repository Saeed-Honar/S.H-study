import { describe, expect, it } from "vitest";
import * as utils from "../src/core/utils";
import * as md from "../src/core/markdown";
import * as sync from "../src/core/sync";
import * as quiz from "../src/core/quizLogic";
import * as search from "../src/core/searchEngine";
import * as offline from "../src/core/offlineLogic";
import { isRemoteVersionNewer } from "../src/core/updater";
import { defaultProfile } from "../src/core/storage";
import type { Question } from "../src/types";

describe("utils", () => {
  it("normalizes Arabic letters and extra spaces in cleanTitle", () => {
    expect(utils.cleanTitle("`كتاب  طبي`")).toBe("کتاب طبی");
    expect(utils.cleanTitle("أمیکس")).toBe("اومیکس");
  });

  it("detects Persian script accurately", () => {
    expect(utils.hasPersian("روانپزشکی")).toBe(true);
    expect(utils.hasPersian("Psychiatry 101")).toBe(false);
  });

  it("floors estimateMinutes to at least 1 minute", () => {
    expect(utils.estimateMinutes(0)).toBe(1);
    expect(utils.estimateMinutes(340)).toBe(2);
  });

  it("formats study duration cleanly past 60 minutes", () => {
    expect(utils.formatStudyDuration(0)).toBe("0min");
    expect(utils.formatStudyDuration(45)).toBe("45min");
    expect(utils.formatStudyDuration(60)).toBe("1h");
    expect(utils.formatStudyDuration(61)).toBe("1h 1min");
    expect(utils.formatStudyDuration(125)).toBe("2h 5min");
  });

  it("scales chart maximum dynamically", () => {
    expect(utils.getDynamicChartMax(0)).toBe(2);
    expect(utils.getDynamicChartMax(75, true)).toBe(120);
    expect(utils.getDynamicChartMax(240, false)).toBe(250);
  });

  it("escapes HTML special characters", () => {
    expect(utils.escapeHtml(`<b title="x">a&b</b>`)).toBe("&lt;b title=&quot;x&quot;&gt;a&amp;b&lt;/b&gt;");
  });

  it("converts Gregorian date to Jalali parts", () => {
    const j = utils.toJalaliParts("2026-03-21");
    expect(j.year).toBeGreaterThanOrEqual(1404);
    expect(j.monthName.length).toBeGreaterThan(0);
  });
});

describe("markdown & 4-card quiz explanation", () => {
  it("strips leading decorative banner only on first micro", () => {
    const sample = "![Banner](images/ch_001/image_001.webp)\n\n# Heading";
    expect(md.stripDecorativeChapterBanner(sample, true)).toBe("# Heading");
    expect(md.stripDecorativeChapterBanner(sample, false)).toBe(sample);
  });

  it("splits markdown into slides without losing headings or creating image-only slides", () => {
    const sample = "![Figure](images/ch_001/fig.webp)\n\n# Title\n\nClinical explanation here.\n\n---\n\n## Second\n\nMore facts.";
    const slides = md.splitMarkdownIntoSlides(sample);
    expect(slides.length).toBeGreaterThanOrEqual(1);
    expect(slides.join("\n")).toContain("# Title");
    expect(slides.join("\n")).toContain("## Second");
  });

  it("shields code spans from bold/italic regexes (v68 regression)", () => {
    const html = md.formatInline("`a*b*c` and **bold** and ***nested***");
    expect(html).toContain("<code>a*b*c</code>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<strong><em>nested</em></strong>");
  });

  it("renders strict 4-card explanation with optional summary_table", () => {
    const q: Partial<Question> = {
      q_id: "psy_001",
      correct_index: 1,
      explanation_core: "پاسخ صحیح توضیح کامل و بالینی دارد.",
      option_notes: [
        "نکته رد گزینه الف با طول مناسب.",
        "",
        "نکته رد گزینه ج با طول مناسب.",
        "نکته رد گزینه د با طول مناسب."
      ],
      summary_table: {
        title: "جدول جمع‌بندی",
        headers: ["ویژگی", "توضیح"],
        rows: [["A", "B"]]
      }
    };
    const html = md.renderRichExplanation("", q);
    expect(html).toContain("exp-four-cards");
    expect((html.match(/exp-opt-row is-correct/g) || []).length).toBe(1);
    expect((html.match(/exp-opt-row is-wrong/g) || []).length).toBe(3);
    expect(html).toContain("quiz-exp-summary-table");
  });
});

describe("sync.mergeProfiles", () => {
  it("unions completed items and respects deletedChunks timestamps", () => {
    const local = {
      ...defaultProfile("ali"),
      updatedAt: "2026-01-01T10:00:00.000Z",
      completed: { a: true },
      savedChunks: { c1: { id: "c1", text: "keep", savedAt: 500 } },
      deletedChunks: { c2: 900 },
      quizStats: { q1: { ok: 2, err: 1, lastAt: 100 } },
      totalMinutes: 12,
      puzzles: 20,
      streak: { count: 2, lastDate: "2026-01-01" }
    };
    const remote = {
      ...defaultProfile("ali"),
      updatedAt: "2026-01-01T12:00:00.000Z",
      completed: { b: true },
      savedChunks: { c2: { id: "c2", text: "old-deleted", savedAt: 400 } },
      quizStats: { q1: { ok: 3, err: 1, lastAt: 200 } },
      totalMinutes: 25,
      puzzles: 30,
      streak: { count: 4, lastDate: "2026-01-02" }
    };
    const merged = sync.mergeProfiles(local, remote);
    expect(merged.completed.a).toBe(true);
    expect(merged.completed.b).toBe(true);
    expect(merged.savedChunks.c1?.text).toBe("keep");
    expect(merged.savedChunks.c2).toBeUndefined();
    expect(merged.quizStats.q1.ok).toBe(3);
    expect(merged.totalMinutes).toBe(25);
    expect(merged.streak.count).toBe(4);
  });
});

describe("quizLogic", () => {
  it("orders chapter questions by explicit pedagogical_order", () => {
    const qs: Question[] = [
      { q_id: "q2", stem: "B", options: ["a"], correct_index: 0, pedagogical_order: 2 },
      { q_id: "q1", stem: "A", options: ["a"], correct_index: 0, pedagogical_order: 1 }
    ];
    expect(quiz.orderChapterQuestionsGuided(qs).map((q) => q.q_id)).toEqual(["q1", "q2"]);
  });

  it("classifies board questions inside residency and pre-1393 under other", () => {
    expect(quiz.isResidencyQuestion({ exam_label: "بورد داخلی ۱۴۰۲" })).toBe(true);
    expect(quiz.getQuestionExamPeriod({ exam_label: "بورد داخلی ۱۴۰۲" }, "residency").key).toBe("board");
    expect(quiz.getQuestionExamPeriod({ exam_label: "دستیاری اسفند ۱۳۹۲" }, "residency").key).toBe("other");
    expect(quiz.getQuestionExamPeriod({ exam_label: "دستیاری اردیبهشت ۱۴۰۳" }, "residency").key).toBe("res_1403_2");
  });

  it("filters questions by year range (last3 / from1399)", () => {
    const list = [
      { q_id: "1", exam_year: 1397 },
      { q_id: "2", exam_year: 1400 },
      { q_id: "3", exam_year: 1403 }
    ];
    expect(quiz.filterQuestionsByYearRange(list, "from1399").questions.map((q) => q.q_id)).toEqual(["2", "3"]);
    expect(quiz.filterQuestionsByYearRange(list, "last3").questions.map((q) => q.q_id)).toEqual(["3"]);
  });

  it("detects reference_mismatch warnings", () => {
    expect(quiz.hasReferenceMismatch({ reference_mismatch: true })).toBe(true);
    expect(quiz.hasReferenceMismatch({ reference_mismatch: false })).toBe(false);
  });
});

describe("search, offline & updater", () => {
  it("normalizes Persian search queries and computes Damerau-Levenshtein distance", () => {
    expect(search.normalizeSearchText("إسكيـزوفرني")).toBe("اسکیـزوفرنی");
    expect(search.damerauLevenshtein("eczema", "ezcema", 2)).toBe(1);
    expect(search.damerauLevenshtein("heart", "kidney", 2)).toBe(3);
  });

  it("parses SPK1 scrubpack binary buffers cleanly", () => {
    const payload = new TextEncoder().encode('{"ok":true}');
    const header = new TextEncoder().encode(
      JSON.stringify([["./data/test.json", "application/json", 0, payload.length, "abc123"]])
    );
    const buf = new ArrayBuffer(8 + header.length + payload.length);
    const bytes = new Uint8Array(buf);
    bytes.set([83, 80, 75, 49], 0); // SPK1
    new DataView(buf).setUint32(4, header.length, true);
    bytes.set(header, 8);
    bytes.set(payload, 8 + header.length);
    const parsed = offline.parseScrubpackBuffer(buf);
    expect(parsed.length).toBe(1);
    expect(parsed[0].url).toBe("./data/test.json");
    expect(new TextDecoder().decode(parsed[0].bytes)).toBe('{"ok":true}');
  });

  it("compares semantic version numbers correctly", () => {
    expect(isRemoteVersionNewer("v71", "v70")).toBe(true);
    expect(isRemoteVersionNewer("v70", "v70")).toBe(false);
    expect(isRemoteVersionNewer("v69", "v70")).toBe(false);
  });

  it("maps ASCII and Persian usernames deterministically to unique Auth emails", () => {
    expect(sync.usernameToAuthEmail("Saeed")).toBe("saeed@scrub.local");
    expect(sync.usernameToAuthEmail("  saEED ")).toBe("saeed@scrub.local");
    const fa1 = sync.usernameToAuthEmail("سعید");
    const fa2 = sync.usernameToAuthEmail("علی");
    expect(fa1.endsWith("@scrub.local")).toBe(true);
    expect(fa2.endsWith("@scrub.local")).toBe(true);
    expect(fa1).not.toBe(fa2);
  });
});
