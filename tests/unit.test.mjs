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
const quiz = await import("../js/quiz.js");
const search = await import("../js/search.js");
const { state } = await import("../js/state.js");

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

test("toJalaliParts converts Gregorian dates to valid Jalali date metadata", () => {
  const j = utils.toJalaliParts("2026-03-21"); // Nowruz 1405
  assert.equal(j.year, 1405);
  assert.equal(j.month, 1);
  assert.equal(j.day, 1);
  assert.equal(j.monthName, "فروردین");
});

test("recordDailyActivity tracks daily score/minutes and resets on a new day key", () => {
  const profile = { dailyLog: { "2020-01-01": { puzzles: 50, minutes: 20, questions: 5, lessons: 1 } } };
  assert.equal(utils.getTodayScore(profile), 0);
  assert.equal(utils.getTodayMinutes(profile), 0);
  utils.recordDailyActivity(profile, { puzzles: 10, minutes: 3, questions: 1 });
  assert.equal(utils.getTodayScore(profile), 10);
  assert.equal(utils.getTodayMinutes(profile), 3);
  assert.equal(profile.dailyLog["2020-01-01"].puzzles, 50);
});

test("mergeProfiles merges dailyLog counters and quizProgress cleanly", () => {
  const local = {
    code: "reza",
    resetEpoch: 1,
    updatedAt: "2026-12-23T08:00:00.000Z",
    dailyLog: { "2026-12-23": { puzzles: 30, minutes: 12, questions: 3, lessons: 1 } },
    quizProgress: { "exam:psychiatry:residency": { lastIndex: 4, round: 1, seenIds: ["q1", "q2"], updatedAt: 100 } }
  };
  const remote = {
    code: "reza",
    resetEpoch: 1,
    updatedAt: "2026-12-23T09:00:00.000Z",
    dailyLog: { "2026-12-23": { puzzles: 20, minutes: 18, questions: 5, lessons: 0 } },
    quizProgress: { "exam:psychiatry:residency": { lastIndex: 7, round: 1, seenIds: ["q2", "q3"], updatedAt: 200 } }
  };
  const merged = sync.mergeProfiles(local, remote);
  assert.deepEqual(merged.dailyLog["2026-12-23"], { puzzles: 30, minutes: 18, questions: 5, lessons: 1 });
  assert.equal(merged.quizProgress["exam:psychiatry:residency"].lastIndex, 7);
  assert.deepEqual(merged.quizProgress["exam:psychiatry:residency"].seenIds.sort(), ["q1", "q2", "q3"]);
});

test("isResidencyQuestion classifies residency vs pre-internship accurately", () => {
  assert.equal(quiz.isResidencyQuestion({ exam_type: "دستیاری", exam_label: "دستیاری - ۱۴۰۳" }), true);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "پرانترنی", exam_label: "پرانترنی - شهریور ۱۴۰۱" }), false);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "درون‌دانشگاهی", topic_tags: ["آزمون دستیاری"] }), true);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "پایان‌ترم", topic_tags: ["روانپزشکی"] }), false);
});

test("hasReferenceMismatch and renderReferenceWarningHtml display warning banner only when flagged", () => {
  assert.equal(quiz.hasReferenceMismatch({ reference_verified: true }), false);
  assert.equal(quiz.renderReferenceWarningHtml({ reference_verified: true }), "");
  const q = {
    reference_mismatch: true,
    reference_status: "mismatch",
    reference_mismatch_note: "طبق نسخه جدید رفرنس آستانه درمان تغییر کرده است."
  };
  assert.equal(quiz.hasReferenceMismatch(q), true);
  const html = quiz.renderReferenceWarningHtml(q);
  assert.ok(html.includes("quiz-ref-warning"));
  assert.ok(html.includes("عدم تطابق با رفرنس فعلی"));
  assert.ok(html.includes("آستانه درمان"));
});

test("damerauLevenshtein and search return hierarchical trees, focused quiz hits, no All tab & typo suggestions", () => {
  assert.equal(search.damerauLevenshtein("آمیگدلا", "آمیگدال", 2), 1);
  assert.equal(search.damerauLevenshtein("پسوریازیز", "پسوریازیس", 2), 1);

  state.courseIndexCache.set("psychiatry", {
    course_id: "psychiatry",
    total_chapters: 1,
    chapters: [{ unit_id: "ch_001", number: 1, title_fa: "مغز و رفتار", lesson_count: 1, question_count: 2 }]
  });
  state.courseChapterCache.set("psychiatry:ch_001", {
    unit_id: "ch_001",
    comprehensive_lessons: [{ lesson_id: "l1", index: 1, title: "آمیگدال و هیجان", markdown: "## هسته بادامی\nپردازش ترس و خشم در آمیگدال انجام می‌شود." }],
    micro_lessons: [{ lesson_id: "l1", index: 1, title: "آمیگدال و هیجان", markdown: "## مرور سریع\nآمیگدال مسئول ترس است." }]
  });
  state.courseQuestionsCache.set("psychiatry", {
    questions: [
      { q_id: "q1", chapter_id: "ch_001", lesson_id: "l1", stem: "آسیب آمیگدال چه اختلالی ایجاد می‌کند؟", topic_tags: ["آمیگدال"], exam_label: "دستیاری ۱۴۰۳" },
      { q_id: "q2", chapter_id: "ch_001", lesson_id: "", stem: "داروی انتخابی برای اضطراب کدام است؟", options: ["آلفا", "بتا", "گاما", "دلتا"], explanation_fa: "در پاسخنامه نام پسوریازیس آمده است.", topic_tags: ["دارو"], exam_label: "پرانترنی ۱۴۰۲" }
    ]
  });
  state.courseIndexCache.set("psychiatry", {
    course_id: "psychiatry",
    total_chapters: 1,
    chapters: [{ unit_id: "ch_001", number: 1, title_fa: "اسکیزوفرنی و رفتار", lesson_count: 1, question_count: 2 }]
  });
  search.rebuildSearchIndex();

  // Prefix matching: "اسکی" immediately finds "اسکیزوفرنی"
  const prefix = search.runFullSearch("اسکی");
  assert.ok(prefix.counts.comp >= 1);
  assert.ok(prefix.suggestions.some((t) => t.startsWith("اسکیزوفرنی")));

  const exact = search.runFullSearch("آمیگدال");
  assert.ok(exact.counts.comp >= 1);
  assert.ok(exact.counts.micro >= 1);
  assert.ok(exact.counts.quiz >= 1);
  assert.equal(exact.trees.comp[0].id, "psychiatry");
  assert.equal(exact.trees.comp[0].chapters[0].id, "ch_001");
  assert.equal(exact.trees.quiz[0].chapters[0].subtopics[0].items[0].qId, "q1");

  // Explanation-only mention must NOT pollute Quiz results
  const noisy = search.runFullSearch("پسوریازیس");
  assert.equal(noisy.counts.quiz, 0);

  // Rendered tabs must NOT include "همه" and must include Deep, Flash, Quiz, M.D
  const html = search.renderSearchResultsHtml("آمیگدال", "comp");
  assert.ok(!html.includes('data-srch-filter="all"'));
  assert.ok(html.includes('data-srch-filter="comp"'));
  assert.ok(html.includes('data-srch-filter="micro"'));
  assert.ok(html.includes('data-srch-filter="quiz"'));
  assert.ok(html.includes('data-srch-filter="practice"'));

  const headingHit = search.runFullSearch("هسته بادامی");
  assert.equal(headingHit.counts.comp, 1);
  assert.equal(headingHit.groups.comp[0].matchMeta, "سرتیتر");

  const typo = search.runFullSearch("آمیگدلا");
  assert.equal(typo.total, 0);
  assert.ok(typo.suggestions.includes("آمیگدال"));

  const empty = search.renderSearchResultsHtml("", "comp");
  assert.equal(empty, "");
});

test("formatStudyDuration formats minutes cleanly above 60m threshold", () => {
  assert.equal(utils.formatStudyDuration(0), "0min");
  assert.equal(utils.formatStudyDuration(42), "42min");
  assert.equal(utils.formatStudyDuration(60), "1h");
  assert.equal(utils.formatStudyDuration(61), "1h 1min");
  assert.equal(utils.formatStudyDuration(120), "2h");
  assert.equal(utils.formatStudyDuration(135), "2h 15min");
});

test("getDynamicChartMax scales dynamically with user data without fixed goal floor", () => {
  assert.equal(utils.getDynamicChartMax(0, false), 2);
  assert.equal(utils.getDynamicChartMax(10, false), 10);
  assert.equal(utils.getDynamicChartMax(24, false), 30);
  assert.equal(utils.getDynamicChartMax(340, false), 400);
  assert.equal(utils.getDynamicChartMax(5, true), 6);
  assert.equal(utils.getDynamicChartMax(65, true), 120);
  assert.equal(utils.getDynamicChartMax(185, true), 240);
});

test("findBestSlideIndex jumps to the slide containing the searched query", () => {
  const slides = [
    "مقدمه فصل درباره اختلالات خلقی است.",
    "## درمان با ECT\nدر موارد افسردگی شدید از ECT استفاده می‌شود.",
    "جمع‌بندی و مراقبت‌های پیگیری."
  ];
  assert.equal(utils.findBestSlideIndex(slides, "ect"), 1);
  assert.equal(utils.findBestSlideIndex(slides, "درمان"), 1);
  assert.equal(utils.findBestSlideIndex(slides, "پیگیری"), 2);
  assert.equal(utils.findBestSlideIndex(slides, "ناموجود"), 0);
});

test("isResidencyQuestion matches Persian, English residency and board tags", () => {
  assert.equal(quiz.isResidencyQuestion({ exam_type: "residency", exam_label: "آزمون تخصصی" }), true);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "دستیاری", exam_label: "" }), true);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "board", exam_label: "بورد داخلی - شهریور ۱۴۰۰" }), true);
  assert.equal(quiz.isBoardQuestion({ exam_type: "بورد داخلی", exam_label: "بورد داخلی - شهریور ۱۴۰۱" }), true);
  assert.equal(quiz.isBoardQuestion({ exam_type: "pre_internship", exam_label: "پرانترنی اسفند ۱۴۰۲" }), false);
  assert.equal(quiz.isResidencyQuestion({ exam_type: "pre_internship", exam_label: "پرانترنی اسفند ۱۴۰۲" }), false);
});

test("buildExamPeriodOptions routes pre-1393 exams to سایر, puts board inside residency, and groups university exams as سایر", () => {
  const resQs = [
    { q_id: "r1", exam_type: "دستیاری", exam_label: "دستیاری - اردیبهشت ۱۴۰۳" },
    { q_id: "r2", exam_type: "residency", exam_label: "دستیاری اردیبهشت 1403" },
    { q_id: "r3", exam_type: "دستیاری", exam_label: "دستیاری - اردیبهشت ۹۲" },
    { q_id: "r4", exam_type: "board_exam", exam_label: "بورد داخلی - شهریور ۱۴۰۱" },
    { q_id: "r5", exam_type: "board", exam_label: "بورد قلب و عروق - شهریور ۹۷" }
  ];
  const resOpts = quiz.buildExamPeriodOptions(resQs, "residency", { r1: { selectedIndex: 0 } });
  assert.deepEqual(resOpts.map((x) => [x.key, x.label, x.count]), [
    ["all", "همه دوره‌ها", 5],
    ["res_1403_2", "اردیبهشت ۱۴۰۳", 2],
    ["board", "بورد", 2],
    ["other", "سایر", 1]
  ]);
  assert.equal(resOpts[0].answered, 1);

  const preQs = [
    { q_id: "p1", exam_type: "پرانترنی", exam_label: "پرانترنی میان‌دوره - آذر ۱۴۰۱" },
    { q_id: "p2", exam_type: "pre_internship", exam_label: "پرانترنی آذر 1401 - قطب ۱۰" },
    { q_id: "p3", exam_type: "pre_internship", exam_label: "پرانترنی اسفند ۹۱" },
    { q_id: "p4", exam_type: "university", exam_label: "امتحان پایان‌ترم دانشگاه تهران" },
    { q_id: "p5", exam_type: "promotion", exam_label: "ارتقاء قلب و عروق - تیر ۱۴۰۰" }
  ];
  const preOpts = quiz.buildExamPeriodOptions(preQs, "pre_internship", {});
  assert.deepEqual(preOpts.map((x) => [x.key, x.label, x.count]), [
    ["all", "همه دوره‌ها", 5],
    ["pre_1401_9", "آذر ۱۴۰۱", 2],
    ["other", "سایر", 3]
  ]);
});

test("AVAILABLE_COURSES includes all 8 courses with accurate qPrefix values", async () => {
  const { AVAILABLE_COURSES } = await import("../js/constants.js");
  const map = Object.fromEntries(AVAILABLE_COURSES.map((c) => [c.id, c.qPrefix]));
  assert.deepEqual(map, {
    psychiatry: "psy_",
    dermatology: "der_",
    cardiology: "car_",
    pediatrics: "ped_",
    pulmonology: "pul_",
    rheumatology: "rhe_",
    endocrinology: "end_",
    pharmacology: "pha_"
  });
});

test("filterQuestionsByYearRange filters last3 and from1399 accurately", async () => {
  const qchart = await import("../js/qchart.js");
  const sample = [
    { q_id: "q1", exam_year: 1405 },
    { q_id: "q2", exam_year: 1403 },
    { q_id: "q3", exam_year: 1400 },
    { q_id: "q4", exam_label: "پرانترنی اسفند ۹۹" },
    { q_id: "q5", exam_year: 1396 },
    { q_id: "q6", exam_label: "درون‌دانشگاهی" }
  ];
  const last3 = qchart.filterQuestionsByYearRange(sample, "last3");
  assert.equal(last3.minYear, 1403);
  assert.equal(last3.maxYear, 1405);
  assert.deepEqual(last3.questions.map((q) => q.q_id), ["q1", "q2"]);

  const from1399 = qchart.filterQuestionsByYearRange(sample, "from1399");
  assert.deepEqual(from1399.questions.map((q) => q.q_id), ["q1", "q2", "q3", "q4"]);

  const all = qchart.filterQuestionsByYearRange(sample, "all");
  assert.equal(all.questions.length, 6);
});

test("splitMarkdownIntoSlides never leaves an image-only slide on mobile or desktop", () => {
  const sample = [
    "![نمودار ابتدایی](images/a.webp)",
    "",
    "توضیح طولانی ابتدایی درباره نمودار بالا و نکات بالینی مهم که باید در همان اسلاید همراه تصویر دیده شود.",
    "",
    "## بخش دوم",
    "این یک متن طولانی با بیش از چهل کلمه برای بررسی اینکه وقتی بعد از متن طولانی یک یا دو تصویر قرار می‌گیرد، اسلاید بعدی هیچ‌وقت فقط یک عکس خالی بدون توضیح نیست و عکس با متن مرتبط نمایش داده می‌شود تا کاربر کاربردش را بفهمد.",
    "",
    "![تصویر اول](images/b.webp)",
    "",
    "![تصویر دوم](images/c.webp)"
  ].join("\n");

  for (const w of [390, 768, 1280]) {
    globalThis.window.innerWidth = w;
    const slides = md.splitMarkdownIntoSlides(sample);
    assert.ok(slides.length >= 1);
    for (const s of slides) {
      const prose = s.replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/---/g, "").trim();
      assert.ok(prose.length > 0, `Found orphan image-only slide at width=${w}: ${s}`);
    }
    assert.ok(slides.join("\n").includes("images/a.webp"));
    assert.ok(slides.join("\n").includes("images/b.webp"));
    assert.ok(slides.join("\n").includes("images/c.webp"));
  }
  globalThis.window.innerWidth = 1280;
});

test("renderRichExplanation puts quiz images in responsive figure container with caption", () => {
  const html = md.renderRichExplanation(
    "توضیح کوتاه پاسخ صحیح.\n\n![نمای کلاسیک ضایعه](images/courses/dermatology/ch_006/fig_06_06.webp)\n\n- رد گزینه الف: نادرست",
    { q_id: "der_test_1" }
  );
  assert.ok(html.includes('class="quiz-exp-figures'));
  assert.ok(html.includes('class="figure-frame"'));
  assert.ok(html.includes('class="figure-caption"'));
  assert.ok(html.includes('data-zoom="images/courses/dermatology/ch_006/fig_06_06.webp"'));
  assert.ok(html.includes("info-chunk"));
});

test("renderRichExplanation renders 4-card structured schema: green Card 1 + 3 wrong cards in الف..د order + summary_table", () => {
  const q = {
    q_id: "psy_test_4card",
    correct_index: 2,
    explanation_core: "آمیگدال مرکز اصلی تشخیص تهدید، خشم و ترس در چهره است و آسیب دوطرفه آن درک همین هیجان‌ها را مختل می‌کند.",
    option_notes: [
      "پوتامن در تنظیم حرکت ارادی نقش دارد.",
      "جسم سیاه عامل پارکینسون است.",
      "",
      "هیپوکامپ مسئول تثبیت حافظه رویدادی است."
    ],
    summary_table: {
      title: "جدول جمع‌بندی",
      headers: ["ساختار", "کارکرد"],
      rows: [["آمیگدال", "تشخیص ترس و خشم"]]
    }
  };
  const html = md.renderRichExplanation("", q);
  const posCorrect = html.indexOf('class="exp-opt-row is-correct"');
  const posA = html.indexOf(">الف</span>");
  const posB = html.indexOf(">ب</span>");
  const posD = html.indexOf(">د</span>");
  const posTbl = html.indexOf("quiz-exp-summary-table");
  assert.ok(posCorrect > 0 && html.includes('<span class="exp-opt-badge is-correct">ج</span>'));
  assert.ok(posCorrect < posA && posA < posB && posB < posD);
  assert.ok(posD < posTbl);
  assert.ok(html.includes("<table>") && html.includes("جدول جمع‌بندی"));
});

test("renderRichExplanation legacy fallback parses Markdown tables, real option badges, and BiDi arrow chains", () => {
  const legacyMd = [
    "**دلیل پاسخ صحیح:** گزینه ج درست است. ترتیب کاهش شدت عاطفه: `Restricted / Constricted` ← `Blunted` ← `Flat`.",
    "**بررسی تک‌تک گزینه‌های غلط:**",
    "**کلید تفکیک و دام امتحانی:**",
    "| اصطلاح | معنای کلیدی |",
    "| --- | --- |",
    "| آلکسی‌تایمی | ناتوانی در شناخت هیجان |",
    "- **د (عاطفه متغیر):** مربوط به نوسان است.",
    "- **ب (عاطفه محدود):** خفیف‌ترین پله کاهش شدت است.",
    "- **الف (عاطفه نامتناسب):** مربوط به عدم تناسب است."
  ].join("\n");
  const html = md.renderRichExplanation(legacyMd, { q_id: "psy_test_legacy", correct_index: 2 });
  assert.ok(!html.includes("بررسی تک‌تک گزینه‌های غلط"));
  assert.ok(!html.includes("کلید تفکیک و دام امتحانی"));
  assert.ok(!html.includes(">•</span>"));
  assert.ok(html.includes('dir="ltr" class="bidi-chain"'));
  assert.ok(html.includes("<table>") && html.includes("آلکسی‌تایمی"));
  const posA = html.indexOf(">الف</span>");
  const posB = html.indexOf(">ب</span>");
  const posD = html.indexOf(">د</span>");
  assert.ok(posA > 0 && posA < posB && posB < posD);
});

test("buildOfflineCategoryItems splits M.D, Quiz, Lessons, and All accurately", async () => {
  const offline = await import("../js/offline.js");
  const mockManifest = {
    data: [
      { url: "./data/index.json", size: 10 },
      { url: "./data/search/meta.json", size: 12 },
      { url: "./data/search/s/0.json", size: 13 },
      { url: "./data/search/d/b_mcgee.json", size: 14 },
      { url: "./data/search/d/q_dermatology_0.json", size: 15 },
      { url: "./data/search/d/l_dermatology.json", size: 16 },
      { url: "./data/chapters/ch_001.json", size: 20 },
      { url: "./data/books/bates/index.json", size: 30 },
      { url: "./data/courses/dermatology/course_index.json", size: 40 },
      { url: "./data/courses/dermatology/chart_index.json", size: 45 },
      { url: "./data/courses/dermatology/exam_index.json", size: 46 },
      { url: "./data/courses/dermatology/q/ch_001.json", size: 48 },
      { url: "./data/courses/dermatology/q/res_0.json", size: 49 },
      { url: "./data/courses/dermatology/questions.json", size: 50 },
      { url: "./data/courses/dermatology/chapters/ch_001.json", size: 60 }
    ],
    images: [
      { url: "./images/ch_001/image_002.webp", size: 100 },
      { url: "./images/books/bates/ch_001/image_001.webp", size: 200 },
      { url: "./images/courses/dermatology/ch_001/fig_01_01.webp", size: 300 },
      { url: "./images/courses/dermatology/ch_006/fig_06_06.webp", size: 400 }
    ],
    quizImages: ["./images/courses/dermatology/ch_006/fig_06_06.webp"],
    lessonImages: [
      "./images/courses/dermatology/ch_001/fig_01_01.webp",
      "./images/courses/dermatology/ch_006/fig_06_06.webp"
    ]
  };
  assert.deepEqual(
    offline.buildOfflineCategoryItems(mockManifest, "md").map((x) => x.url),
    [
      "./data/index.json",
      "./data/search/meta.json",
      "./data/search/d/b_mcgee.json",
      "./data/chapters/ch_001.json",
      "./data/books/bates/index.json",
      "./images/ch_001/image_002.webp",
      "./images/books/bates/ch_001/image_001.webp"
    ]
  );
  assert.deepEqual(
    offline.buildOfflineCategoryItems(mockManifest, "quiz").map((x) => x.url),
    [
      "./data/search/meta.json",
      "./data/search/s/0.json",
      "./data/search/d/q_dermatology_0.json",
      "./data/courses/dermatology/course_index.json",
      "./data/courses/dermatology/chart_index.json",
      "./data/courses/dermatology/exam_index.json",
      "./data/courses/dermatology/questions.json",
      "./images/courses/dermatology/ch_006/fig_06_06.webp"
    ]
  );
  assert.deepEqual(
    offline.buildOfflineCategoryItems(mockManifest, "lessons").map((x) => x.url),
    [
      "./data/search/meta.json",
      "./data/search/s/0.json",
      "./data/search/d/l_dermatology.json",
      "./data/courses/dermatology/course_index.json",
      "./data/courses/dermatology/chart_index.json",
      "./data/courses/dermatology/chapters/ch_001.json",
      "./images/courses/dermatology/ch_001/fig_01_01.webp",
      "./images/courses/dermatology/ch_006/fig_06_06.webp"
    ]
  );
  // "all" skips the 2 redundant q/*.json slices (uses questions.json offline)
  assert.equal(offline.buildOfflineCategoryItems(mockManifest, "all").length, 17);
});

test("isRemoteVersionNewer prevents false update popups on same or older versions", async () => {
  const { isRemoteVersionNewer } = await import("../js/updater.js");
  assert.equal(isRemoteVersionNewer("v55", "v55"), false);
  assert.equal(isRemoteVersionNewer("v54", "v55"), false);
  assert.equal(isRemoteVersionNewer("v56", "v55"), true);
  assert.equal(isRemoteVersionNewer("", "v55"), false);
});

test("selectOfflineQueue downloads only missing or hash-changed files on version upgrades", async () => {
  const { selectOfflineQueue } = await import("../js/offline.js");
  const targets = [
    { url: "./data/courses/cardiology/course_index.json", size: 100, hash: "aaa111" },
    { url: "./data/courses/cardiology/chapters/ch_001.json", size: 200, hash: "bbb222" },
    { url: "./data/courses/cardiology/chapters/ch_002.json", size: 300, hash: "ccc333" },
    { url: "./images/courses/cardiology/ch_001/fig.webp", size: 400, hash: "ddd444" }
  ];
  const existing = new Set([
    "./data/courses/cardiology/course_index.json",
    "./data/courses/cardiology/chapters/ch_001.json",
    "./images/courses/cardiology/ch_001/fig.webp"
  ]);
  const savedHashes = {
    "./data/courses/cardiology/course_index.json": "aaa111", // unchanged -> SKIP!
    "./data/courses/cardiology/chapters/ch_001.json": "old000", // changed -> REDOWNLOAD!
    "./images/courses/cardiology/ch_001/fig.webp": "ddd444" // unchanged -> SKIP!
  };
  const queue = selectOfflineQueue(targets, existing, savedHashes, true).map((x) => x.url);
  assert.deepEqual(queue, [
    "./data/courses/cardiology/chapters/ch_001.json",
    "./data/courses/cardiology/chapters/ch_002.json"
  ]);
});

test("parseScrubpackBuffer decodes SPK1 binary bundles with zero-copy slices", async () => {
  const { parseScrubpackBuffer } = await import("../js/offline.js");
  const enc = new TextEncoder();
  const f1 = enc.encode('{"ok":true}');
  const f2 = new Uint8Array([1, 2, 3, 4]);
  const header = enc.encode(JSON.stringify([
    ["./data/a.json", "application/json", 0, f1.length, "h1"],
    ["./images/b.webp", "image/webp", f1.length, f2.length, "h2"]
  ]));
  const total = 8 + header.length + f1.length + f2.length;
  const buf = new ArrayBuffer(total);
  const bytes = new Uint8Array(buf);
  bytes.set([0x53, 0x50, 0x4b, 0x31], 0);
  new DataView(buf).setUint32(4, header.length, true);
  bytes.set(header, 8);
  bytes.set(f1, 8 + header.length);
  bytes.set(f2, 8 + header.length + f1.length);

  const entries = parseScrubpackBuffer(buf);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].url, "./data/a.json");
  assert.equal(entries[0].hash, "h1");
  assert.equal(new TextDecoder().decode(entries[0].data), '{"ok":true}');
  assert.deepEqual([...entries[1].data], [1, 2, 3, 4]);
});

test("prebuilt O(1) chart_index, per-chapter q slices, and sharded search meta stay exact across all courses", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = process.cwd();
  const meta = JSON.parse(fs.readFileSync(path.join(root, "data/search/meta.json"), "utf8"));
  assert.equal(meta.v, 2);
  assert.equal(meta.numShards, 64);
  const diskCourses = fs.readdirSync(path.join(root, "data/courses")).filter((n) =>
    fs.statSync(path.join(root, "data/courses", n)).isDirectory()
  );
  assert.equal(meta.ranges.comp.length, diskCourses.length);
  assert.equal(meta.ranges.quiz.length, diskCourses.length);

  // Verify pediatrics repeated lesson_ids are NOT collapsed in lesson doc lookup
  const pedDocs = JSON.parse(fs.readFileSync(path.join(root, "data/search/d/l_pediatrics.json"), "utf8"));
  assert.equal(pedDocs.c.length, 220);
  assert.equal(pedDocs.m.length, 220);

  for (const [courseId] of meta.ranges.comp) {
    const idx = JSON.parse(fs.readFileSync(path.join(root, `data/courses/${courseId}/course_index.json`), "utf8"));
    const chartIdx = JSON.parse(fs.readFileSync(path.join(root, `data/courses/${courseId}/chart_index.json`), "utf8"));
    assert.equal(chartIdx.chapters.length, idx.total_chapters, `${courseId} chart chapters match`);
    assert.equal(chartIdx.q.length, idx.total_questions, `${courseId} chart question count matches`);
    assert.equal(chartIdx.resTotal + chartIdx.preTotal, idx.total_questions, `${courseId} exam split sums to total`);

    const qDir = path.join(root, `data/courses/${courseId}/q`);
    const qFiles = fs.readdirSync(qDir).filter((f) => f.startsWith("ch_") && f.endsWith(".json"));
    const sliceSum = qFiles.reduce((s, f) => s + JSON.parse(fs.readFileSync(path.join(qDir, f), "utf8")).questions.length, 0);
    assert.equal(sliceSum, idx.total_questions, `${courseId} per-chapter q slices sum to total`);

    const examIdx = JSON.parse(fs.readFileSync(path.join(root, `data/courses/${courseId}/exam_index.json`), "utf8"));
    assert.equal(examIdx.res.rows.length + examIdx.pre.rows.length, idx.total_questions, `${courseId} exam_index sums to total`);
    assert.equal(examIdx.res.rows.length, chartIdx.resTotal, `${courseId} exam_index res count matches chart_index`);
    assert.equal(examIdx.pre.rows.length, chartIdx.preTotal, `${courseId} exam_index pre count matches chart_index`);
    const resPages = fs.readdirSync(qDir).filter((f) => f.startsWith("res_") && f.endsWith(".json"));
    const resSum = resPages.reduce((s, f) => s + JSON.parse(fs.readFileSync(path.join(qDir, f), "utf8")).questions.length, 0);
    assert.equal(resSum, examIdx.res.rows.length, `${courseId} res_* pages sum to res count`);
    const prePages = fs.readdirSync(qDir).filter((f) => f.startsWith("pre_") && f.endsWith(".json"));
    const preSum = prePages.reduce((s, f) => s + JSON.parse(fs.readFileSync(path.join(qDir, f), "utf8")).questions.length, 0);
    assert.equal(preSum, examIdx.pre.rows.length, `${courseId} pre_* pages sum to pre count`);
  }
});

test("orderChapterQuestionsGuided sweeps lessons in order with newest questions first per round", async () => {
  const { orderChapterQuestionsGuided } = await import("../js/quiz.js");
  const qs = [
    { q_id: "l2_old", lesson_id: "l2", exam_year: 1392, exam_label: "" },
    { q_id: "l1_1395", lesson_id: "l1", exam_year: 1395, exam_label: "" },
    { q_id: "l1_1403", lesson_id: "l1", exam_year: 1403, exam_label: "" },
    { q_id: "l1_1400", lesson_id: "l1", exam_year: 1400, exam_label: "" },
    { q_id: "l1_1398", lesson_id: "l1", exam_year: 1398, exam_label: "" },
    { q_id: "l1_1399", lesson_id: "l1", exam_year: 1399, exam_label: "" },
    { q_id: "l2_1402", lesson_id: "l2", exam_year: 1402, exam_label: "پرانترنی اسفند ۱۴۰۲" },
    { q_id: "l3_1401", lesson_id: "l3", exam_year: 1401, exam_label: "" }
  ];
  const ordered = orderChapterQuestionsGuided(qs, ["l1", "l2", "l3"], 3).map((q) => q.q_id);
  assert.deepEqual(ordered, [
    // Round 1: up to 3 newest from L1, then L2, then L3
    "l1_1403", "l1_1400", "l1_1399",
    "l2_1402", "l2_old",
    "l3_1401",
    // Round 2: remaining from L1 (newest first)
    "l1_1398", "l1_1395"
  ]);
});

test("all prebuilt chapter quiz slices use valid guided_path or pedagogical_path order", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = process.cwd();
  const courses = fs.readdirSync(path.join(root, "data/courses")).filter((n) =>
    fs.statSync(path.join(root, "data/courses", n)).isDirectory()
  );
  let checked = 0;
  for (const cid of courses) {
    const chartIdx = JSON.parse(fs.readFileSync(path.join(root, `data/courses/${cid}/chart_index.json`), "utf8"));
    const qDir = path.join(root, `data/courses/${cid}/q`);
    for (const f of fs.readdirSync(qDir).filter((x) => x.startsWith("ch_") && x.endsWith(".json"))) {
      const unitId = f.replace(/\.json$/, "");
      const slice = JSON.parse(fs.readFileSync(path.join(qDir, f), "utf8"));
      assert.ok(
        slice.order_mode === "guided_path" || slice.order_mode === "pedagogical_path",
        `${cid}/${f} should have guided_path or pedagogical_path order_mode (got ${slice.order_mode})`
      );
      if (slice.order_mode === "pedagogical_path") {
        const orders = slice.questions.map((q) => q.pedagogical_order);
        const sorted = [...orders].sort((a, b) => a - b);
        assert.deepEqual(orders, sorted, `${cid}/${f} should be sorted by ascending pedagogical_order`);
      } else {
        assert.equal(slice.core_per_lesson, 3, `${cid}/${f} should use core_per_lesson=3`);
        if (slice.questions.length > 0) {
          const lessonOrder = (chartIdx.lessons[unitId] || []).map((r) => r[0]);
          const present = new Set(slice.questions.map((q) => q.lesson_id));
          const expectedFirstLesson = lessonOrder.find((lid) => present.has(lid));
          if (expectedFirstLesson) {
            assert.equal(slice.questions[0].lesson_id, expectedFirstLesson, `${cid}/${f} starts at first populated lesson`);
          }
        }
      }
      checked += 1;
    }
  }
  assert.ok(checked >= 156, `expected at least 156 chapter slices, checked ${checked}`);
});

test("buildQuestionJumpHint and findBestSlideIndexSmart locate the exact slide discussing the question", () => {
  const slides = [
    "# علائم عمومی\n\nدر این بخش درباره سطح هوشیاری و جهت‌یابی صحبت می‌کنیم.",
    "# اختلالات حافظه\n\nفراموشی پیش‌گستر در آسیب هیپوکامپ دیده می‌شود.",
    "## حافظه کاذب (`False Memory`)\n\nدر **حافظه کاذب** فرد خاطره‌ای را که رخ نداده با اطمینان به یاد می‌آورد.\n\nبرعکس آن کانفابولاسیون (`Confabulation`) در کورساکوف دیده می‌شود."
  ];
  const q = {
    stem: "بیمار خاطره‌ای را که اصلاً رخ نداده با اطمینان به یاد می‌آورد. کدام اختلال است؟",
    options: ["فراموشی", "False Memory", "Confabulation", "Deja vu"],
    correct_index: 1,
    topic_tags: ["حافظه کاذب", "False Memory"],
    explanation_fa: "حافظه کاذب یعنی یادآوری مطمئن خاطره‌ای که رخ نداده است."
  };
  const hint = utils.buildQuestionJumpHint(q);
  assert.ok(hint && hint.mode === "quiz");
  const hit = utils.findBestSlideIndexSmart(slides, hint);
  assert.equal(hit.index, 2);
  assert.ok(hit.score > 100);
});

test("orderChapterQuestionsGuided honors explicit pedagogical_order when present on all questions", async () => {
  const { orderChapterQuestionsGuided } = await import("../js/quiz.js");
  const qs = [
    { q_id: "q_trap", lesson_id: "l1", exam_year: 1404, pedagogical_order: 3 },
    { q_id: "q_basic", lesson_id: "l2", exam_year: 1392, pedagogical_order: 1 },
    { q_id: "q_mid", lesson_id: "l1", exam_year: 1400, pedagogical_order: 2 }
  ];
  const ordered = orderChapterQuestionsGuided(qs, ["l1", "l2"], 3).map((q) => q.q_id);
  assert.deepEqual(ordered, ["q_basic", "q_mid", "q_trap"]);
});

test("renderRichExplanation keeps bold markers intact across semicolons and code asterisks", async () => {
  const { renderRichExplanation } = await import("../js/markdown.js");
  const q = {
    q_id: "reg_md_1",
    correct_index: 0,
    explanation_core: "در **فاز شیرخوارگی (`Infantile`؛ ۲ ماهگی تا ۲ سالگی)** این یافته رخ می‌دهد و برای نمونه در بیماران با **تغییر طول موج و آلل `HLA-B*1502` همراه با افزایش `DHEAS` و خطر واکنش پوستی شدید** باید دقت کرد که هرگز این دو نشانه اشتباه نشوند و پایش بالینی و آزمایشگاهی منظم انجام گیرد.",
    option_notes: ["", "نادرست است چون به فاز کودکی مربوط می‌شود.", "نادرست است چون در بزرگسالی برجسته است.", "نادرست است چون الگوی بالینی دیگری دارد."]
  };
  const html = renderRichExplanation("", q);
  const plain = html.replace(/<[^>]+>/g, "");
  assert.ok(!plain.includes("**"), "no raw ** markers should leak");
  assert.ok(html.includes("<code>HLA-B*1502</code>"), "asterisk inside code stays literal");
  assert.ok(html.includes("<strong>"), "surrounding bold still renders");
});
