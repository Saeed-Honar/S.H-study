import { useEffect, useMemo, useState } from "react";
import type { CourseChapterMeta, LessonMode } from "../types";
import { AVAILABLE_COURSES, type CourseGroupId, groupCoursesBySection } from "../core/constants";
import {
  ensureAllCourseIndexes,
  fetchCourseChapter,
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  getCourseLessonKey,
  openCourseUnit,
  prefetchCourseChapter,
  prefetchCourseChapterQuestions
} from "../core/loader";
import { getNextUnansweredIndex, getQuizScopeKey, toFaDigits } from "../core/quizLogic";
import { hooks, modalState, notify, state } from "../core/store";
import { cleanTitle } from "../core/utils";
import { Icon } from "../components/Icon";
import { AmorphousNode, MiniColumnStrip, ProgressCylinder } from "../components/ChapterVisuals";

interface LibraryViewProps {
  mode: LessonMode;
}

function getChapterLessonIds(courseId: string, ch: CourseChapterMeta, mode: LessonMode): string[] {
  const unitData = state.courseChapterCache.get(`${courseId}:${ch.unit_id}`);
  const cachedList = mode === "micro" ? unitData?.micro_lessons : unitData?.comprehensive_lessons;
  if (Array.isArray(cachedList) && cachedList.length) {
    return cachedList.map((l) => l.lesson_id);
  }
  const inlineList = mode === "micro" ? ch.micro_lessons : ch.comprehensive_lessons;
  if (Array.isArray(inlineList) && inlineList.length) {
    return inlineList.map((l) => l.lesson_id);
  }
  const chartLessons = state.courseChartIndexCache.get(courseId)?.lessons?.[ch.unit_id];
  if (Array.isArray(chartLessons) && chartLessons.length) {
    return chartLessons.map((row) => row[0]);
  }
  return [];
}

function getChapterCounts(courseId: string, ch: CourseChapterMeta, mode: LessonMode) {
  const ids = getChapterLessonIds(courseId, ch, mode);
  const total =
    Number(
      mode === "micro"
        ? ch.micro_count || ch.lesson_count || ids.length
        : ch.comprehensive_count || ch.lesson_count || ids.length
    ) || 0;
  const completed = state.profile?.completed;
  let done = 0;
  if (completed && ids.length) {
    for (let i = 0; i < ids.length; i += 1) {
      if (completed[getCourseLessonKey(courseId, ch.unit_id, ids[i], mode)]) done += 1;
    }
  }
  return { total, done: Math.min(done, total || done) };
}

export default function LibraryView({ mode }: LibraryViewProps) {
  const [, forceTick] = useState(0);
  const [unitError, setUnitError] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<"all" | CourseGroupId>("all");
  const modeLabel = mode === "micro" ? "Flash" : "Deep";
  const selectedCourseId = state.selectedCourseId;
  const courseGroups = useMemo(() => groupCoursesBySection(AVAILABLE_COURSES), []);
  const visibleCourses = useMemo(
    () =>
      groupFilter === "all"
        ? AVAILABLE_COURSES
        : courseGroups.find((g) => g.id === groupFilter)?.items || AVAILABLE_COURSES,
    [courseGroups, groupFilter]
  );
  const completedCount = Object.keys(state.profile?.completed || {}).length;
  const courseSummaryMap = useMemo(() => {
    const map = new Map<string, { chCount: number; totalLessons: number; doneLessons: number; pct: number }>();
    for (const course of AVAILABLE_COURSES) {
      const idx = state.courseIndexCache.get(course.id);
      const chapters = idx?.chapters || [];
      let totalLessons = 0;
      let doneLessons = 0;
      for (const ch of chapters) {
        const c = getChapterCounts(course.id, ch, mode);
        totalLessons += c.total;
        doneLessons += c.done;
      }
      map.set(course.id, {
        chCount: chapters.length,
        totalLessons,
        doneLessons,
        pct: totalLessons > 0 ? Math.round((doneLessons / totalLessons) * 100) : 0
      });
    }
    return map;
  }, [mode, completedCount, state.courseIndexCache.size, state.courseChartIndexCache.size, state.courseChapterCache.size]);

  // Load course indexes immediately. Only hydrate chart_index files in the background
  // when the user actually has completed lessons to display progress bars for, and batch
  // into a single re-render instead of flooding the UI with 7× consecutive re-renders.
  useEffect(() => {
    let alive = true;
    void ensureAllCourseIndexes().then(async () => {
      if (!alive) return;
      forceTick((n) => n + 1);
      const hasCompleted = Boolean(state.profile?.completed && Object.keys(state.profile.completed).length > 0);
      if (!hasCompleted) return;
      const pending = AVAILABLE_COURSES.filter((c) => !state.courseChartIndexCache.has(c.id));
      if (!pending.length) return;
      for (let i = 0; i < pending.length && alive; i += 2) {
        const batch = pending.slice(i, i + 2);
        await Promise.all(batch.map((c) => fetchCourseChartIndex(c.id)));
      }
      if (alive) forceTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedCourseId) return;
    let alive = true;
    void fetchCourseChartIndex(selectedCourseId).then(() => {
      if (alive) forceTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [selectedCourseId]);

  const selectedCourse = selectedCourseId
    ? AVAILABLE_COURSES.find((c) => c.id === selectedCourseId) || null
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
          {visibleCourses.map((course) => {
            const summary = courseSummaryMap.get(course.id) || {
              chCount: 0,
              totalLessons: 0,
              doneLessons: 0,
              pct: 0
            };
            const { chCount, totalLessons, doneLessons, pct } = summary;

            return (
              <div key={course.id} className="subject-card-shell">
                <button
                  type="button"
                  className="subject-card"
                  style={{ ["--course-accent" as string]: course.accent }}
                  onMouseEnter={() => {
                    void fetchCourseChartIndex(course.id);
                  }}
                  onClick={() => {
                    state.selectedCourseId = course.id;
                    state.expandedUnitId = null;
                    setUnitError(null);
                    void fetchCourseChartIndex(course.id);
                    hooks.render(true, true);
                  }}
                >
                  <span className="subject-art">
                    <img src={course.art} alt={course.titleFa} width="88" height="88" loading="lazy" decoding="async" />
                  </span>
                  <span className="subject-name">{course.titleFa}</span>
                  {chCount > 0 && (
                    <span className="subject-count-pill">
                      {toFaDigits(chCount)} فصل{pct > 0 ? ` · ${toFaDigits(pct)}٪` : ""}
                    </span>
                  )}
                  <MiniColumnStrip done={doneLessons} total={totalLessons} accentColor={course.accent} />
                </button>
              </div>
            );
          })}
        </div>
      </>
    );
  }

  const courseIdx = state.courseIndexCache.get(selectedCourse.id);
  const chapters = courseIdx?.chapters || [];

  const chapterStats = chapters.map((ch) => getChapterCounts(selectedCourse.id, ch, mode));
  const courseTotalLessons = chapterStats.reduce((s, x) => s + x.total, 0);
  const courseDoneLessons = chapterStats.reduce((s, x) => s + x.done, 0);
  const courseDoneChapters = chapterStats.filter((x) => x.total > 0 && x.done >= x.total).length;
  const coursePct = courseTotalLessons > 0 ? Math.round((courseDoneLessons / courseTotalLessons) * 100) : 0;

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

  const openChapterQuiz = async (unitId: string) => {
    const pack = await fetchCourseChapterQuestions(selectedCourse.id, unitId);
    state.selectedQuizCourseId = selectedCourse.id;
    state.quizMode = "chapter";
    state.quizChapterId = unitId;
    state.quizLessonId = null;
    state.quizExamGroup = null;
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.quizCurrentPick = null;
    const scope = getQuizScopeKey();
    state.quizIndex = getNextUnansweredIndex(pack?.questions || [], scope);
    state.quizPalettePage = Math.floor(state.quizIndex / 20);
    state.view = "quiz";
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
          <span className="header-mini-art">
            <img src={selectedCourse.art} alt="" width="38" height="38" />
          </span>
          <h1 className="view-title">{selectedCourse.titleFa}</h1>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="chart-halo-btn"
            aria-label={`نمودار سوالات ${selectedCourse.titleFa}`}
            title="نمودار سوالات"
            onClick={() => {
              modalState.qchartTarget = {
                kind: "course",
                courseId: selectedCourse.id,
                title: `نمودار ${selectedCourse.titleFa}`
              };
              notify();
            }}
          >
            <Icon name="yieldChart" className="ico-slot-sm" />
          </button>
          <div className="segmented-ctrl" role="tablist" aria-label="حالت مطالعه">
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

      {courseDoneLessons > 0 && (
        <div className="course-prog-strip" aria-label="پیشرفت مطالعه این درس">
          <div className="course-prog-meta">
            <span>
              <strong>
                <bdi dir="ltr">{courseDoneChapters}/{chapters.length}</bdi>
              </strong>{" "}
              فصل کامل
            </span>
            <span>·</span>
            <span>
              <bdi dir="ltr">{courseDoneLessons}/{courseTotalLessons}</bdi> مبحث ({toFaDigits(coursePct)}٪)
            </span>
          </div>
          <div className="course-prog-cols" aria-hidden="true">
            {chapters.map((ch, i) => {
              const st = chapterStats[i];
              const ratioPct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
              const isFull = st.total > 0 && st.done >= st.total;
              return (
                <span key={ch.unit_id} className="course-prog-col" title={`فصل ${ch.number || i + 1}: ${ratioPct}%`}>
                  <span
                    className="course-prog-col-fill"
                    style={{
                      height: "100%",
                      transformOrigin: "center bottom",
                      transform: `scaleY(${(ratioPct > 0 ? Math.max(0.14, ratioPct / 100) : 0).toFixed(3)})`,
                      background: isFull ? "var(--ok)" : selectedCourse.accent
                    }}
                  />
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="chapter-stations-list">
        {chapters.length ? (
          chapters.map((ch, idx) => {
            const isOpen = state.expandedUnitId === ch.unit_id;
            const unitData = state.courseChapterCache.get(`${selectedCourse.id}:${ch.unit_id}`);
            const lessons =
              mode === "micro"
                ? unitData?.micro_lessons || ch.micro_lessons || []
                : unitData?.comprehensive_lessons || ch.comprehensive_lessons || [];
            const { total: count, done: doneCount } = chapterStats[idx];
            const isFullDone = count > 0 && doneCount >= count;
            const isStarted = doneCount > 0 && !isFullDone;
            const nodeState: "untouched" | "current" | "done" = isFullDone
              ? "done"
              : isStarted
                ? "current"
                : "untouched";
            const qCount = Number(ch.question_count || ch.questions_count || 0);

            return (
              <div
                key={ch.unit_id}
                className={`card chapter-acc-card ${isOpen ? "is-open" : ""} ${isFullDone ? "is-full-done" : ""}`}
                onMouseEnter={() => {
                  prefetchCourseChapter(selectedCourse.id, ch.unit_id);
                  if (qCount > 0) prefetchCourseChapterQuestions(selectedCourse.id, ch.unit_id);
                }}
                onTouchStart={() => prefetchCourseChapter(selectedCourse.id, ch.unit_id)}
              >
                <button
                  type="button"
                  className="chapter-acc-head"
                  aria-expanded={isOpen}
                  onClick={() => void toggleUnit(ch.unit_id)}
                >
                  <div className="unified-chapter-start">
                    <div className="unified-chapter-node">
                      <AmorphousNode
                        seedIdx={(ch.number || idx + 1) + idx}
                        imgSrc={selectedCourse.art}
                        accentColor={selectedCourse.accent}
                        stateCls={nodeState}
                        chapterNum={ch.number || idx + 1}
                      />
                      <ProgressCylinder
                        total={count || 1}
                        done={doneCount}
                        accentColor={selectedCourse.accent}
                        unitLabel="مبحث"
                      />
                    </div>
                    <div style={{ minWidth: 0, textAlign: "right" }}>
                      <div className="chapter-kicker-label">فصل {toFaDigits(ch.number || idx + 1)}</div>
                      <div className="unified-chapter-title">{cleanTitle(ch.title_fa || ch.title)}</div>
                      {qCount > 0 && (
                        <div className="chapter-card-sub">
                          <span>
                            <bdi dir="ltr">{qCount}</bdi> تست
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="chapter-acc-meta-end">
                    {count > 0 && (
                      <span
                        className={`topic-count-tile ${isFullDone ? "is-done" : isStarted ? "is-partial" : ""}`}
                        title={isStarted ? `${doneCount} از ${count} مبحث` : `${count} مبحث`}
                      >
                        <bdi dir="ltr">{count}</bdi>
                      </span>
                    )}
                    <span className="chapter-chevron" aria-hidden="true">
                      <Icon name="chevronDown" className="ico-slot-xs" />
                    </span>
                  </span>
                </button>

                {isOpen && (
                  <div className="chapter-acc-body" style={{ display: "block" }}>
                    <div className="chapter-acc-drawer-bar">
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        {qCount > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm btn-drawer-quiz"
                            onClick={() => void openChapterQuiz(ch.unit_id)}
                          >
                            <Icon name="quiz" className="ico-slot-xs" />
                            <span>
                              تست فصل (<bdi dir="ltr">{qCount}</bdi>)
                            </span>
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        className="chart-halo-btn is-drawer"
                        aria-label={`نمودار فصل ${ch.number || idx + 1}`}
                        title="نمودار فصل"
                        onClick={() => {
                          modalState.qchartTarget = {
                            kind: "chapter",
                            courseId: selectedCourse.id,
                            chapterId: ch.unit_id,
                            title: `فصل ${toFaDigits(ch.number || idx + 1)} · ${cleanTitle(ch.title_fa || ch.title)}`
                          };
                          notify();
                        }}
                      >
                        <Icon name="yieldChart" className="ico-slot-sm" />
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
                        در حال دریافت مباحث فصل...
                      </div>
                    ) : (
                      <div className="lesson-rows-grid">
                        {lessons.map((lesson, lIdx) => {
                          const done = Boolean(
                            state.profile?.completed?.[
                              getCourseLessonKey(selectedCourse.id, ch.unit_id, lesson.lesson_id, mode)
                            ]
                          );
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
          })
        ) : (
          <div className="card empty-state">فصلی برای این درس ثبت نشده است.</div>
        )}
      </div>
    </>
  );
}
