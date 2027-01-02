import { useMemo, useState } from "react";
import type { CourseCatalogItem, QuizExamGroup } from "../../types";
import { AVAILABLE_COURSES, type CourseGroupId, groupCoursesBySection } from "../../core/constants";
import {
  fetchCourseChartIndex,
  fetchCourseExamIndex,
  prefetchCourseChapterQuestions
} from "../../core/loader";
import { getExamGroupCount, toFaDigits } from "../../core/quizLogic";
import { hooks, modalState, notify, state } from "../../core/store";
import { cleanTitle } from "../../core/utils";
import { Icon } from "../../components/Icon";
import { AmorphousNode, ProgressCylinder } from "../../components/ChapterVisuals";

export function QuizSubjectPicker({
  goHub,
  onClearPick
}: {
  goHub: () => void;
  onClearPick: () => void;
}) {
  const [groupFilter, setGroupFilter] = useState<"all" | CourseGroupId>("all");
  const courseGroups = useMemo(() => groupCoursesBySection(AVAILABLE_COURSES), []);
  const visibleCourses = useMemo(
    () =>
      groupFilter === "all"
        ? AVAILABLE_COURSES
        : courseGroups.find((g) => g.id === groupFilter)?.items || AVAILABLE_COURSES,
    [courseGroups, groupFilter]
  );

  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <span className="crumb-current" dir="ltr">
          Quiz
        </span>
      </div>
      <div className="view-header-bar">
        <div className="view-header-start">
          <button type="button" className="btn btn-sm" onClick={goHub}>
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title" dir="ltr">
            Quiz
          </h1>
        </div>
      </div>
      {courseGroups.length > 1 && (
        <div className="roadmap-filter-bar course-group-bar" role="tablist" aria-label="دسته‌بندی دروس">
          <button
            type="button"
            role="tab"
            aria-selected={groupFilter === "all"}
            className={`filter-pill ${groupFilter === "all" ? "active" : ""}`}
            onClick={() => setGroupFilter("all")}
          >
            همه ({toFaDigits(AVAILABLE_COURSES.length)})
          </button>
          {courseGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={groupFilter === g.id}
              className={`filter-pill ${groupFilter === g.id ? "active" : ""}`}
              onClick={() => setGroupFilter(g.id)}
            >
              {g.titleFa} ({toFaDigits(g.items.length)})
            </button>
          ))}
        </div>
      )}
      <div className="subject-grid">
        {visibleCourses.map((c) => {
          const idx = state.courseIndexCache.get(c.id);
          const qTotal =
            idx?.total_questions ||
            (idx?.chapters || []).reduce(
              (s, ch) => s + Number(ch.question_count || ch.questions_count || 0),
              0
            );
          return (
            <div key={c.id} className="subject-card-shell">
              <button
                type="button"
                className="subject-card"
                style={{ ["--course-accent" as string]: c.accent }}
                onMouseEnter={() => {
                  void fetchCourseChartIndex(c.id);
                  void fetchCourseExamIndex(c.id);
                }}
                onClick={() => {
                  state.selectedQuizCourseId = c.id;
                  state.quizMode = null;
                  state.quizExamGroup = null;
                  state.quizChapterId = null;
                  state.quizLessonId = null;
                  state.quizExamPeriod = "all";
                  onClearPick();
                  void fetchCourseChartIndex(c.id);
                  void fetchCourseExamIndex(c.id);
                  hooks.render(true, true);
                }}
              >
                <span className="subject-art">
                  <img src={c.art} alt={c.titleFa} width="88" height="88" loading="lazy" decoding="async" />
                </span>
                <span className="subject-name">{c.titleFa}</span>
                {qTotal > 0 && (
                  <span className="subject-count-pill">
                    {toFaDigits(qTotal)} تست
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function QuizModePicker({
  courseMeta,
  goHub,
  onClearPick
}: {
  courseMeta: CourseCatalogItem;
  goHub: () => void;
  onClearPick: () => void;
}) {
  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <button
          type="button"
          className="crumb-btn"
          dir="ltr"
          onClick={() => {
            state.selectedQuizCourseId = null;
            hooks.render(true, true);
          }}
        >
          Quiz
        </button>
        <span>/</span>
        <span className="crumb-current">{courseMeta.titleFa}</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.selectedQuizCourseId = null;
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <span className="header-mini-art">
            <img src={courseMeta.art} alt="" width="38" height="38" />
          </span>
          <h1 className="view-title">{courseMeta.titleFa}</h1>
        </div>
        <button
          type="button"
          className="chart-halo-btn"
          aria-label={`نمودار ${courseMeta.titleFa}`}
          title="نمودار سوالات"
          onClick={() => {
            modalState.qchartTarget = {
              kind: "course",
              courseId: courseMeta.id,
              title: `نمودار ${courseMeta.titleFa}`
            };
            notify();
          }}
        >
          <Icon name="yieldChart" className="ico-slot-sm" />
        </button>
      </div>

      <div className="quiz-modes-grid">
        <button
          type="button"
          className="quiz-mode-card"
          onClick={() => {
            state.quizMode = "chapter";
            state.quizChapterId = null;
            state.quizLessonId = null;
            onClearPick();
            hooks.render(true, true);
          }}
        >
          <span className="quiz-mode-ico" aria-hidden="true">
            <Icon name="listOrdered" className="ico-slot" />
          </span>
          <h2 className="quiz-mode-title">فصل به فصل</h2>
          <p className="quiz-mode-sub">آموزشی از صفر به صد</p>
        </button>

        <button
          type="button"
          className="quiz-mode-card"
          onClick={() => {
            state.quizMode = "exam_desc";
            state.quizExamGroup = null;
            state.quizExamPeriod = "all";
            onClearPick();
            hooks.render(true, true);
          }}
        >
          <span className="quiz-mode-ico mode-exam" aria-hidden="true">
            <Icon name="calendar" className="ico-slot" />
          </span>
          <h2 className="quiz-mode-title">طبق آزمون</h2>
          <p className="quiz-mode-sub">پیش‌کارورزی و دستیاری</p>
        </button>

        <button
          type="button"
          className="quiz-mode-card"
          onClick={() => {
            state.quizMode = "mixed";
            state.quizMixedIds = [];
            state.quizIndex = 0;
            onClearPick();
            hooks.render(true, true);
          }}
        >
          <span className="quiz-mode-ico mode-mixed" aria-hidden="true">
            <Icon name="shuffle" className="ico-slot" />
          </span>
          <h2 className="quiz-mode-title">ترکیبی</h2>
          <p className="quiz-mode-sub">مرور تصادفی</p>
        </button>
      </div>
    </>
  );
}

export function QuizChapterPicker({
  courseMeta,
  chapterProgressCounts,
  goHub,
  onSelectChapter
}: {
  courseMeta: CourseCatalogItem;
  chapterProgressCounts: Map<string, { total: number; answered: number }>;
  goHub: () => void;
  onSelectChapter: (unitId: string) => void;
}) {
  const courseIdx = state.courseIndexCache.get(courseMeta.id);
  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.quizMode = null;
            hooks.render(true, true);
          }}
        >
          {courseMeta.titleFa}
        </button>
        <span>/</span>
        <span className="crumb-current">فصل به فصل</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.quizMode = null;
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <span className="header-mini-art">
            <img src={courseMeta.art} alt="" width="38" height="38" />
          </span>
          <h1 className="view-title">فصل‌های {courseMeta.titleFa}</h1>
        </div>
        <button
          type="button"
          className="chart-halo-btn"
          aria-label={`نمودار ${courseMeta.titleFa}`}
          title="نمودار سوالات"
          onClick={() => {
            modalState.qchartTarget = {
              kind: "course",
              courseId: courseMeta.id,
              title: `نمودار ${courseMeta.titleFa}`
            };
            notify();
          }}
        >
          <Icon name="yieldChart" className="ico-slot-sm" />
        </button>
      </div>

      <div className="chapter-stations-list">
        {(courseIdx?.chapters || []).map((ch, idx) => {
          const st = chapterProgressCounts.get(ch.unit_id) || {
            total: Number(ch.question_count || ch.questions_count || 0),
            answered: 0
          };
          if (!st.total) return null;
          const fullDone = st.total > 0 && st.answered >= st.total;
          const isStarted = st.answered > 0 && !fullDone;
          const nodeState: "untouched" | "current" | "done" = fullDone
            ? "done"
            : isStarted
              ? "current"
              : "untouched";

          return (
            <button
              key={ch.unit_id}
              type="button"
              className="unified-chapter-card"
              onMouseEnter={() => prefetchCourseChapterQuestions(courseMeta.id, ch.unit_id)}
              onTouchStart={() => prefetchCourseChapterQuestions(courseMeta.id, ch.unit_id)}
              onClick={() => onSelectChapter(ch.unit_id)}
            >
              <div className="unified-chapter-start">
                <div className="unified-chapter-node">
                  <AmorphousNode
                    seedIdx={(ch.number || idx + 1) + idx}
                    imgSrc={courseMeta.art}
                    accentColor={courseMeta.accent}
                    stateCls={nodeState}
                    chapterNum={ch.number || idx + 1}
                  />
                  <ProgressCylinder
                    total={st.total || 1}
                    done={st.answered}
                    accentColor={courseMeta.accent}
                    unitLabel="تست"
                    compactLabel={false}
                  />
                </div>
                <div style={{ minWidth: 0, textAlign: "right" }}>
                  <div className="chapter-kicker-label is-quiz">فصل {toFaDigits(ch.number || idx + 1)}</div>
                  <div className="unified-chapter-title">{cleanTitle(ch.title_fa || ch.title)}</div>
                  <div className="unified-chapter-meta">
                    <bdi dir="ltr">
                      {st.answered} / {st.total}
                    </bdi>{" "}
                    تست
                  </div>
                </div>
              </div>
              <span className="ico-slot-sm" style={{ color: "var(--text-muted)", flexShrink: 0 }} aria-hidden="true">
                <Icon name="arrowLeft" className="ico-slot-sm" />
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function QuizExamGroupPicker({
  courseMeta,
  goHub,
  onClearPick
}: {
  courseMeta: CourseCatalogItem;
  goHub: () => void;
  onClearPick: () => void;
}) {
  const ei = state.courseExamIndexCache.get(courseMeta.id);
  const preCount = getExamGroupCount(ei, "pre_internship");
  const resCount = getExamGroupCount(ei, "residency");

  const openGroup = (g: QuizExamGroup) => {
    state.quizExamGroup = g;
    state.quizExamPeriod = "all";
    state.quizIndex = 0;
    onClearPick();
    state.quizPaletteOpen = false;
    state.quizPeriodOpen = false;
    hooks.render(true, true);
  };

  return (
    <>
      <div className="breadcrumb-row">
        <button type="button" className="crumb-btn" onClick={goHub}>
          صفحه اصلی
        </button>
        <span>/</span>
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.quizMode = null;
            hooks.render(true, true);
          }}
        >
          {courseMeta.titleFa}
        </button>
        <span>/</span>
        <span className="crumb-current">طبق آزمون</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.quizMode = null;
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title">انتخاب آزمون · {courseMeta.titleFa}</h1>
        </div>
      </div>

      <div className="quiz-exam-split-grid">
        <button type="button" className="quiz-mode-card quiz-exam-card" onClick={() => openGroup("pre_internship")}>
          <span className="quiz-mode-ico" aria-hidden="true">
            <Icon name="calendar" className="ico-slot" />
          </span>
          <h2 className="quiz-mode-title">پیش‌کارورزی</h2>
          <span className="subject-count-pill">
            <bdi dir="ltr">{preCount}</bdi> تست
          </span>
        </button>
        <button type="button" className="quiz-mode-card quiz-exam-card" onClick={() => openGroup("residency")}>
          <span className="quiz-mode-ico mode-exam" aria-hidden="true">
            <Icon name="stethoscope" className="ico-slot" />
          </span>
          <h2 className="quiz-mode-title">دستیاری</h2>
          <span className="subject-count-pill">
            <bdi dir="ltr">{resCount}</bdi> تست · شامل بورد
          </span>
        </button>
      </div>
    </>
  );
}
