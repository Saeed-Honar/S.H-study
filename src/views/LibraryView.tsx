import { useEffect, useState } from "react";
import type { LessonMode } from "../types";
import { AVAILABLE_COURSES } from "../core/constants";
import {
  ensureAllCourseIndexes,
  fetchCourseChapter,
  openCourseUnit,
  prefetchCourseChapter
} from "../core/loader";
import { hooks, modalState, notify, state } from "../core/store";
import { cleanTitle } from "../core/utils";
import { Icon } from "../components/Icon";

interface LibraryViewProps {
  mode: LessonMode;
}

export default function LibraryView({ mode }: LibraryViewProps) {
  const [, forceTick] = useState(0);
  const [unitError, setUnitError] = useState<string | null>(null);
  const [chapterFilter, setChapterFilter] = useState<"all" | "todo" | "done">("all");
  const modeLabel = mode === "micro" ? "Flash" : "Deep";

  useEffect(() => {
    void ensureAllCourseIndexes().then(() => forceTick((n) => n + 1));
  }, []);

  const selectedCourse = state.selectedCourseId
    ? AVAILABLE_COURSES.find((c) => c.id === state.selectedCourseId) || null
    : null;

  const goHub = () => {
    state.selectedCourseId = null;
    state.expandedUnitId = null;
    state.view = "hub";
    hooks.render(true, true);
  };

  if (!selectedCourse) {
    return (
      <>
        <div className="breadcrumb-row">
          <button type="button" className="crumb-btn" onClick={goHub}>
            صفحه اصلی
          </button>
          <span>/</span>
          <span className="crumb-current" dir="ltr">
            {modeLabel}
          </span>
        </div>

        <div className="view-header-bar">
          <div className="view-header-start">
            <button type="button" className="btn btn-sm" onClick={goHub}>
              <Icon name="arrowRight" className="ico-slot-xs" />
              <span>بازگشت</span>
            </button>
            <h1 className="view-title" dir="ltr">
              {modeLabel}
            </h1>
          </div>
          <div className="segmented-ctrl" role="tablist" aria-label="حالت مطالعه">
            <button
              type="button"
              className={`seg-btn ${mode === "comprehensive" ? "active" : ""}`}
              onClick={() => {
                state.view = "comprehensive";
                state.selectedCourseId = null;
                hooks.render(true, true);
              }}
            >
              Deep
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "micro" ? "active" : ""}`}
              onClick={() => {
                state.view = "micro";
                state.selectedCourseId = null;
                hooks.render(true, true);
              }}
            >
              Flash
            </button>
          </div>
        </div>

        <div className="subject-grid">
          {AVAILABLE_COURSES.map((course) => {
            const idx = state.courseIndexCache.get(course.id);
            const chCount = idx?.chapters?.length || 0;
            const pfx = mode === "micro" ? "micro" : "comp";
            const cachedLessonsCount = (idx?.chapters || []).reduce((sum, ch) => {
              const list = mode === "micro" ? ch.micro_lessons : ch.comprehensive_lessons;
              if (Array.isArray(list) && list.length) return sum + list.length;
              return sum + Number(mode === "micro" ? ch.micro_count || ch.lesson_count || 0 : ch.comprehensive_count || ch.lesson_count || 0);
            }, 0);
            const doneLessons = (idx?.chapters || []).reduce((sum, ch) => {
              const unitData = state.courseChapterCache.get(`${course.id}:${ch.unit_id}`);
              const list = mode === "micro" ? unitData?.micro_lessons || ch.micro_lessons : unitData?.comprehensive_lessons || ch.comprehensive_lessons;
              if (!Array.isArray(list) || !list.length) return sum;
              return sum + list.filter((l) => Boolean(state.profile?.completed?.[`${l.lesson_id}__${pfx}`])).length;
            }, 0);
            const pct = cachedLessonsCount > 0 ? Math.round((doneLessons / cachedLessonsCount) * 100) : 0;
            return (
              <button
                key={course.id}
                type="button"
                className="subject-card"
                onClick={() => {
                  state.selectedCourseId = course.id;
                  state.expandedUnitId = null;
                  setUnitError(null);
                  setChapterFilter("all");
                  hooks.render(true, true);
                }}
              >
                <span className="subject-art">
                  <img src={course.art} alt="" width="88" height="88" loading="lazy" decoding="async" />
                </span>
                <span className="subject-name">{course.titleFa}</span>
                {chCount > 0 && (
                  <span className="subject-count-pill">
                    <bdi dir="ltr">{chCount}</bdi> فصل{pct > 0 ? ` · ${pct}%` : ""}
                  </span>
                )}
                {cachedLessonsCount > 0 && (
                  <span style={{ width: "80%", height: 4, borderRadius: 99, background: "var(--bg-elev)", overflow: "hidden", marginTop: 4 }}>
                    <span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--accent)", borderRadius: 99 }} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </>
    );
  }

  const courseIdx = state.courseIndexCache.get(selectedCourse.id);
  const chapters = courseIdx?.chapters || [];

  const loadUnit = async (unitId: string) => {
    setUnitError(null);
    const data = await fetchCourseChapter(selectedCourse.id, unitId);
    if (!data) setUnitError(unitId);
    forceTick((n) => n + 1);
  };

  const toggleUnit = async (unitId: string) => {
    if (state.expandedUnitId === unitId) {
      state.expandedUnitId = null;
      setUnitError(null);
      notify();
      return;
    }
    state.expandedUnitId = unitId;
    setUnitError(null);
    notify();
    if (!state.courseChapterCache.has(`${selectedCourse.id}:${unitId}`)) {
      await loadUnit(unitId);
    }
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
          dir="ltr"
          onClick={() => {
            state.selectedCourseId = null;
            state.expandedUnitId = null;
            hooks.render(true, true);
          }}
        >
          {modeLabel}
        </button>
        <span>/</span>
        <span className="crumb-current">{selectedCourse.titleFa}</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.selectedCourseId = null;
              state.expandedUnitId = null;
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title">{selectedCourse.titleFa}</h1>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`نمودار سوالات ${selectedCourse.titleFa}`}
            onClick={() => {
              modalState.qchartTarget = {
                kind: "course",
                courseId: selectedCourse.id,
                title: `نمودار · ${selectedCourse.titleFa}`
              };
              notify();
            }}
          >
            <Icon name="yieldChart" className="ico-slot-xs" />
            <span>نمودار</span>
          </button>
          <div className="segmented-ctrl" role="tablist">
            <button
              type="button"
              className={`seg-btn ${mode === "comprehensive" ? "active" : ""}`}
              onClick={() => {
                state.view = "comprehensive";
                hooks.render(false, true);
              }}
            >
              Deep
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "micro" ? "active" : ""}`}
              onClick={() => {
                state.view = "micro";
                hooks.render(false, true);
              }}
            >
              Flash
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
        <div className="segmented-ctrl" role="group" aria-label="فیلتر فصل‌ها">
          {(
            [
              { k: "all", l: "همه" },
              { k: "todo", l: "نیمه‌تمام" },
              { k: "done", l: "تکمیل‌شده" }
            ] as const
          ).map((f) => (
            <button
              key={f.k}
              type="button"
              className={`seg-btn ${chapterFilter === f.k ? "active" : ""}`}
              onClick={() => setChapterFilter(f.k)}
            >
              {f.l}
            </button>
          ))}
        </div>
      </div>

      <div className="chapters-acc-list">
        {chapters.map((ch, idx) => {
          const isOpen = state.expandedUnitId === ch.unit_id;
          const unitData = state.courseChapterCache.get(`${selectedCourse.id}:${ch.unit_id}`);
          const lessons =
            mode === "micro"
              ? unitData?.micro_lessons || ch.micro_lessons || []
              : unitData?.comprehensive_lessons || ch.comprehensive_lessons || [];
          const count =
            mode === "micro"
              ? ch.micro_count || lessons.length || ch.lesson_count || 0
              : ch.comprehensive_count || lessons.length || ch.lesson_count || 0;
          const pfx = mode === "micro" ? "micro" : "comp";
          const doneCount = lessons.filter((l) =>
            Boolean(state.profile?.completed?.[`${l.lesson_id}__${pfx}`])
          ).length;
          const isFullDone = count > 0 && doneCount >= count;
          if (chapterFilter === "done" && !isFullDone) return null;
          if (chapterFilter === "todo" && isFullDone) return null;

          return (
            <div
              key={ch.unit_id}
              className={`chapter-acc-card ${isOpen ? "is-open" : ""}`}
              onMouseEnter={() => prefetchCourseChapter(selectedCourse.id, ch.unit_id)}
            >
              <button
                type="button"
                className="chapter-acc-head"
                aria-expanded={isOpen}
                onClick={() => void toggleUnit(ch.unit_id)}
              >
                <span className="chapter-acc-num">
                  <bdi dir="ltr">{ch.number || idx + 1}</bdi>
                </span>
                <span className="chapter-acc-title">{cleanTitle(ch.title_fa || ch.title)}</span>
                <span className="chapter-acc-meta-end">
                  {count > 0 && (
                    <span className="chapter-acc-pill">
                      <bdi dir="ltr">{doneCount > 0 ? `${doneCount}/${count}` : count}</bdi>
                    </span>
                  )}
                  <Icon name={isOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                </span>
              </button>

              {isOpen && (
                <div className="chapter-acc-body" style={{ display: "block" }}>
                  <div style={{ display: "flex", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => void openCourseUnit(selectedCourse.id, ch.unit_id, mode, 0, 0, true)}
                    >
                      شروع فصل
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        modalState.qchartTarget = {
                          kind: "chapter",
                          courseId: selectedCourse.id,
                          chapterId: ch.unit_id,
                          title: cleanTitle(ch.title_fa || ch.title)
                        };
                        notify();
                      }}
                    >
                      <Icon name="yieldChart" className="ico-slot-xs" />
                      <span>نمودار فصل</span>
                    </button>
                  </div>

                  {unitError === ch.unit_id ? (
                    <div className="empty-state" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
                      <span>دریافت محتوای فصل انجام نشد (اتصال اینترنت یا نسخه آفلاین را بررسی کنید).</span>
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => void loadUnit(ch.unit_id)}>
                        تلاش مجدد
                      </button>
                    </div>
                  ) : lessons.length === 0 ? (
                    <div className="empty-state" style={{ padding: 14 }}>
                      در حال دریافت...
                    </div>
                  ) : (
                    <div className="lesson-rows-grid">
                      {lessons.map((lesson, lIdx) => {
                        const pfx = mode === "micro" ? "micro" : "comp";
                        const done = Boolean(state.profile?.completed?.[`${lesson.lesson_id}__${pfx}`]);
                        return (
                          <button
                            key={lesson.lesson_id}
                            type="button"
                            className={`lesson-row-btn ${done ? "done" : ""}`}
                            onClick={() =>
                              void openCourseUnit(selectedCourse.id, ch.unit_id, mode, lIdx, 0, true)
                            }
                          >
                            <span className="lesson-row-num">
                              {done ? <Icon name="check" className="ico-slot-xs" /> : <bdi dir="ltr">{lIdx + 1}</bdi>}
                            </span>
                            <span className="lesson-row-title">{cleanTitle(lesson.title)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
