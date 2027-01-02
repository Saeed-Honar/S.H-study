import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { state } from "../src/core/store";
import { defaultProfile } from "../src/core/storage";
import { setActiveMicro } from "../src/core/loader";
import QuizView from "../src/views/QuizView";
import ReaderView from "../src/views/ReaderView";
import LibraryView from "../src/views/LibraryView";
import ProfileView from "../src/views/ProfileView";
import SettingsView from "../src/views/SettingsView";
import VaultView from "../src/views/VaultView";
import RoadmapView from "../src/views/RoadmapView";
import { HubView } from "../src/views/HubView";
import { LoginView } from "../src/views/LoginView";
import { runHybridQuickSearch } from "../src/core/hybridSearch";
import { renderMarkdown } from "../src/core/markdown";
import { formatJalaliDate, formatPersianNumber } from "../src/core/utils";

const ROOT = process.cwd();

function readJson(relPath: string) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

const psyCourseIndex = readJson("data/courses/psychiatry/course_index.json");
const psyChartIndex = readJson("data/courses/psychiatry/chart_index.json");
const psyExamIndex = readJson("data/courses/psychiatry/exam_index.json");
const psyCh1 = readJson("data/courses/psychiatry/chapters/ch_001.json");
const psyCh1Q = readJson("data/courses/psychiatry/q/ch_001.json");

describe("Full real-data React view integration", () => {
  beforeEach(() => {
    state.profile = {
      ...defaultProfile("qa_local"),
      displayName: "QA Tester",
      totalMinutes: 65,
      puzzles: 40,
      streak: { count: 3, lastDate: new Date().toISOString().slice(0, 10) }
    };
    state.isAuthenticated = true;
    state.courseIndexCache.set("psychiatry", psyCourseIndex);
    state.courseChartIndexCache.set("psychiatry", psyChartIndex);
    state.courseExamIndexCache.set("psychiatry", psyExamIndex);
    state.courseChapterCache.set("psychiatry:ch_001", psyCh1);
    state.courseChapterQuestionsCache.set("psychiatry:ch_001", psyCh1Q);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const clean = String(url).replace(/^\.\//, "").split("?")[0];
        const abs = path.join(ROOT, clean);
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          return {
            ok: true,
            status: 200,
            json: async () => JSON.parse(fs.readFileSync(abs, "utf8"))
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );
  });

  it("renders LibraryView for Psychiatry Deep with real chapters", () => {
    state.view = "comprehensive";
    state.selectedCourseId = "psychiatry";
    state.expandedUnitId = null;
    render(<LibraryView mode="comprehensive" />);
    expect(screen.getByRole("heading", { name: "روانپزشکی" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /نمودار/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button").length).toBeGreaterThan(5);
  });

  it("renders QuizView chapter mode with real Psychiatry Q and 4-card explanation on click", async () => {
    state.view = "quiz";
    state.selectedQuizCourseId = "psychiatry";
    state.quizMode = "chapter";
    state.quizChapterId = "ch_001";
    state.quizLessonId = null;
    state.quizIndex = 0;

    const { container } = render(<QuizView />);
    await waitFor(() => {
      expect(container.querySelectorAll(".quiz-opt-btn").length).toBe(4);
    });

    fireEvent.click(container.querySelectorAll(".quiz-opt-btn")[0]);
    await waitFor(() => {
      expect(container.querySelector(".quiz-explanation-box")).toBeInTheDocument();
      expect(container.querySelectorAll(".exp-opt-row.is-correct").length).toBe(1);
      expect(container.querySelectorAll(".exp-opt-row.is-wrong").length).toBe(3);
      expect(screen.getByRole("button", { name: /مرور Deep/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /مرور Flash/ })).toBeInTheDocument();
    });
  });

  it("renders QuizView exam_desc picker with پیش‌کارورزی and دستیاری", async () => {
    state.view = "quiz";
    state.selectedQuizCourseId = "psychiatry";
    state.quizMode = "exam_desc";
    state.quizExamGroup = null;

    render(<QuizView />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /پیش‌کارورزی/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /دستیاری/ })).toBeInTheDocument();
    });
  });

  it("renders ReaderView with real chapter, stepper, nav buttons, and full-view toggle", () => {
    state.activeSourceType = "course";
    state.activeCourseId = "psychiatry";
    state.activeLessonMode = "comprehensive";
    state.showFullMicro = false;
    state.activeChapter = {
      sourceType: "course",
      courseId: "psychiatry",
      courseTitle: "روانپزشکی",
      lessonMode: "comprehensive",
      unit_id: psyCh1.unit_id,
      id: "psychiatry_ch_001_comp",
      number: psyCh1.number || 1,
      title: psyCh1.title_fa,
      title_fa: psyCh1.title_fa,
      lang: "fa",
      question_count: psyCh1.question_count || 0,
      micro_lessons: (psyCh1.comprehensive_lessons || []).map((l: { lesson_id: string; index?: number; title: string; markdown: string }, idx: number) => ({
        id: `${l.lesson_id}__comp`,
        raw_lesson_id: l.lesson_id,
        index: l.index || idx + 1,
        title: l.title,
        markdown: l.markdown
      }))
    };
    setActiveMicro(0, 0);

    const { container } = render(<ReaderView />);
    expect(container.querySelector(".stepper-panel")).toBeInTheDocument();
    expect(container.querySelector(".btn-prev-red")).toBeInTheDocument();
    expect(container.querySelector(".btn-next-green")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /یکجا/ })).toBeInTheDocument();
  });

  it("renders ProfileView with Persian duration and chart controls", () => {
    render(<ProfileView />);
    expect(screen.getByText("۱س ۵د")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "چارت پیشرفت" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "پیشرفت منابع" })).toBeInTheDocument();
  });

  it("renders SettingsView with theme, font, goal presets, and offline download button", () => {
    render(<SettingsView />);
    expect(screen.getByRole("button", { name: "انتخاب بخش" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۱ ساعت" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۲ ساعت" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۴ ساعت" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۱۰۰" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۲۵۰" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "۵۰۰" })).toBeInTheDocument();
  });

  it("renders VaultView cleanly with empty state", () => {
    state.savedTab = "chunks";
    state.savedSearch = "";
    render(<VaultView />);
    expect(screen.getByText("هنوز نکته‌ای ذخیره نکرده‌اید.")).toBeInTheDocument();
  });

  it("renders structured HubView resume button when lastPosition exists", () => {
    state.profile = {
      ...defaultProfile("qa_local"),
      lastPosition: {
        sourceType: "course",
        courseId: "psychiatry",
        unitId: "ch_001",
        lessonMode: "comprehensive",
        microIndex: 0,
        slideIdx: 0
      }
    };
    const { container } = render(<HubView />);
    const resumeBtn = container.querySelector(".btn-resume-compact");
    expect(resumeBtn).toBeInTheDocument();
    expect(resumeBtn?.textContent).toContain("ادامه مطالعه قبلی");
    expect(resumeBtn?.textContent).toContain("Deep");
    expect(resumeBtn?.textContent).toContain("روانپزشکی");
    expect(resumeBtn?.textContent).toContain("مغز، ذهن و رفتار");
  });

  it("never flashes empty state while QuizView loads uncached chapter questions", async () => {
    state.courseChapterQuestionsCache.clear();
    state.courseQuestionsCache.clear();
    state.view = "quiz";
    state.selectedQuizCourseId = "psychiatry";
    state.quizMode = "chapter";
    state.quizChapterId = "ch_001";
    state.quizLessonId = null;
    state.quizIndex = 0;

    const { container } = render(<QuizView />);
    expect(screen.queryByText("هنوز تستی برای این بخش ثبت نشده است.")).not.toBeInTheDocument();
    expect(screen.getByText("در حال دریافت تست‌ها...")).toBeInTheDocument();
    await waitFor(() => {
      expect(container.querySelectorAll(".quiz-opt-btn").length).toBe(4);
    });
  });

  it("shows retryable error state when QuizView fetch fails and recovers on retry", async () => {
    state.courseChapterQuestionsCache.clear();
    state.courseQuestionsCache.clear();
    state.view = "quiz";
    state.selectedQuizCourseId = "psychiatry";
    state.quizMode = "chapter";
    state.quizChapterId = "ch_002";
    state.quizLessonId = null;
    state.quizIndex = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }))
    );

    const { container } = render(<QuizView />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "تلاش مجدد" })).toBeInTheDocument();
      expect(screen.queryByText("هنوز تستی برای این بخش ثبت نشده است.")).not.toBeInTheDocument();
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const clean = String(url).replace(/^\.\//, "").split("?")[0];
        const abs = path.join(ROOT, clean);
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => "application/json; charset=utf-8" },
            json: async () => JSON.parse(fs.readFileSync(abs, "utf8"))
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "تلاش مجدد" }));
    await waitFor(() => {
      expect(container.querySelectorAll(".quiz-opt-btn").length).toBe(4);
    });
  });

  it("loads QuizView exam_desc pre_internship and mixed modes cleanly", async () => {
    state.courseExamPageCache.clear();
    state.courseExamQuestionCache.clear();
    state.view = "quiz";
    state.selectedQuizCourseId = "psychiatry";
    state.quizMode = "exam_desc";
    state.quizExamGroup = "pre_internship";
    state.quizExamPeriod = "all";
    state.quizIndex = 0;

    const { container, unmount } = render(<QuizView />);
    await waitFor(() => {
      expect(container.querySelectorAll(".quiz-opt-btn").length).toBe(4);
    });
    unmount();

    state.quizMode = "mixed";
    state.quizMixedIds = [];
    state.quizIndex = 0;
    const res = render(<QuizView />);
    await waitFor(() => {
      expect(res.container.querySelectorAll(".quiz-opt-btn").length).toBe(4);
    });
  });

  it("separates M.D highlights in VaultView and defaults sort to course", () => {
    state.savedTab = "chunks";
    state.savedSearch = "";
    state.profile = {
      ...defaultProfile("qa_local"),
      savedChunks: {
        c1: {
          id: "c1",
          sourceType: "course",
          courseId: "psychiatry",
          chapterTitle: "فصل اول",
          text: "نکته درس روانپزشکی"
        },
        m1: {
          id: "m1",
          sourceType: "mcgee",
          bookId: "mcgee",
          chapterTitle: "معاینه قلب",
          text: "نکته کتاب مک‌گی"
        }
      }
    };
    render(<VaultView />);
    expect(screen.getByRole("combobox", { name: "مرتب‌سازی" })).toHaveValue("course");
    expect(screen.getByText("نکته درس روانپزشکی")).toBeInTheDocument();
    expect(screen.queryByText("نکته کتاب مک‌گی")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "M.D" }));
    expect(screen.getByText("نکته کتاب مک‌گی")).toBeInTheDocument();
    expect(screen.queryByText("نکته درس روانپزشکی")).not.toBeInTheDocument();
  });

  it("keeps all parts collapsed by default when entering RoadmapView", () => {
    state.activeBookId = "mcgee";
    state.openParts.clear();
    state.openPartsInitialized = false;
    state.index = {
      id: "mcgee",
      title: "McGee",
      parts: [
        {
          id: "part_01",
          title: "Part 1",
          title_fa: "بخش اول",
          chapters: [{ id: "ch_01", number: 1, title: "Intro", title_fa: "مقدمه", micro_titles: [] }]
        }
      ]
    };
    render(<RoadmapView />);
    expect(state.openParts.size).toBe(0);
    expect(screen.getByRole("button", { name: /بخش اول/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("uses dynamic password placeholder and icon toggle in LoginView", () => {
    state.authMode = "login";
    state.authError = "";
    render(<LoginView />);
    expect(screen.getByLabelText("رمز عبور")).toHaveAttribute("placeholder", "رمز عبور");
    const toggleBtn = screen.getByRole("button", { name: "نمایش رمز عبور" });
    fireEvent.click(toggleBtn);
    expect(screen.getByLabelText("رمز عبور")).toHaveAttribute("type", "text");

    fireEvent.click(screen.getByRole("tab", { name: "ساخت حساب" }));
    expect(screen.getByLabelText("ایمیل")).toBeInTheDocument();
    expect(screen.getByLabelText("رمز عبور")).toHaveAttribute(
      "placeholder",
      "حداقل ۸ کاراکتر (حرف بزرگ، کوچک و عدد)"
    );
  });

  it("returns hybrid MiniSearch + FlexSearch matches and formats Jalali/Persian numbers", () => {
    const hits = runHybridQuickSearch("روانپزشک", 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(formatPersianNumber(10164)).toContain("۱۰");
    expect(formatJalaliDate("2026-12-29")).toMatch(/\d|[۰-۹]/);
  });

  it("highlights whole table rows without pin button and renders saved rows as tables in VaultView", () => {
    const md = "| اصطلاح بالینی | معنی کوتاه |\n| --- | --- |\n| شبه‌دمانس | افت برگشت‌پذیر شناختی |";
    const html = renderMarkdown(md, "m1_s1", true);
    expect(html).not.toContain("tbl-row-save-btn");
    expect(html).not.toContain("tbl-pin-head");
    expect(html).toContain('class="info-chunk table-row-chunk');
    expect(html).toContain("data-row-headers=");
    expect(html).toContain("data-row-cells=");
    expect(html).not.toContain("table-chunk");

    state.savedTab = "chunks";
    state.savedSearch = "";
    state.profile = {
      ...defaultProfile("qa_local"),
      savedChunks: {
        r_new: {
          id: "r_new",
          sourceType: "course",
          courseId: "psychiatry",
          chapterTitle: "علائم بالینی",
          text: "اصطلاح: دلیریوم | ویژگی: شروع حاد",
          tableHeaders: ["اصطلاح", "ویژگی"],
          tableCells: ["دلیریوم", "شروع حاد"],
          savedAt: 200
        },
        psy_t1_r2: {
          id: "psy_t1_r2",
          sourceType: "course",
          courseId: "psychiatry",
          chapterTitle: "علائم و نشانه‌های روانپزشکی",
          text: "اصطلاح بالینی: شبه‌دمانس (Pseudodementia) | معنی کوتاه و فرقش: افت ظاهری و برگشت‌پذیر شناختی",
          savedAt: 100
        }
      }
    };
    render(<VaultView />);
    expect(screen.getByRole("columnheader", { name: "اصطلاح" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "دلیریوم" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "اصطلاح بالینی" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "معنی کوتاه و فرقش" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "شبه‌دمانس (Pseudodementia)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "افت ظاهری و برگشت‌پذیر شناختی" })).toBeInTheDocument();
  });
});
