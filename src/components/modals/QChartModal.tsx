import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AVAILABLE_COURSES } from "../../core/constants";
import {
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseIndex,
  openCourseLessonById,
  openCourseUnit
} from "../../core/loader";
import {
  getChartChapters,
  getChartTupleRows,
  getNextUnansweredIndex,
  getQuestionExamYear,
  toFaDigits
} from "../../core/quizLogic";
import { hooks, modalState, notify, state } from "../../core/store";
import { cleanTitle } from "../../core/utils";
import { Icon } from "../Icon";

type YearRange = "all" | "last3" | "from1399";
type SortMode = "count" | "order";

interface ChartRow {
  id: string;
  num: number;
  title: string;
  count: number;
  answered: number;
  lessonId?: string;
}

function getTierClass(ratio: number): string {
  if (ratio >= 0.72) return "tier-high";
  if (ratio >= 0.36) return "tier-mid";
  return "tier-low";
}

export function QChartModal() {
  const target = modalState.qchartTarget;
  const [loading, setLoading] = useState(false);
  const [yearFilter, setYearFilter] = useState<YearRange>("all");
  const [sortBy, setSortBy] = useState<SortMode>("count");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rows, setRows] = useState<ChartRow[]>([]);
  const [subtitleMeta, setSubtitleMeta] = useState("");
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const close = () => {
    modalState.qchartTarget = null;
    notify();
  };

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  useEffect(() => {
    setSelectedId(null);
  }, [target?.kind, target?.courseId, target?.chapterId]);

  useEffect(() => {
    if (!target) return;
    let alive = true;
    setLoading(true);
    const run = async () => {
      await fetchCourseIndex(target.courseId);
      const chartIdx = await fetchCourseChartIndex(target.courseId);
      const answers = state.profile?.quizAnswers || {};
      const tupleRows = getChartTupleRows(chartIdx ?? undefined);
      const chList = getChartChapters(chartIdx ?? undefined);
      const courseIdx = state.courseIndexCache.get(target.courseId);

      let maxYear = Number(chartIdx?.maxYear || 0);
      if (!maxYear && tupleRows.length) {
        for (const r of tupleRows) {
          if (r[3] > maxYear) maxYear = r[3];
        }
      }
      const minYear =
        yearFilter === "from1399"
          ? 1399
          : yearFilter === "last3" && maxYear > 0
            ? maxYear - 2
            : 0;

      let computed: ChartRow[] = [];

      if (target.kind === "course") {
        const byCh = new Map<string, { count: number; answered: number }>();
        for (const r of tupleRows) {
          if (minYear && r[3] < minYear) continue;
          const chMeta = chList[r[1]];
          if (!chMeta) continue;
          const chId = chMeta[0];
          const prev = byCh.get(chId) || { count: 0, answered: 0 };
          prev.count += 1;
          if (typeof answers[r[0]]?.selectedIndex === "number") prev.answered += 1;
          byCh.set(chId, prev);
        }
        const metaChapters = courseIdx?.chapters || [];
        computed = metaChapters.map((c, idx) => {
          const st = byCh.get(c.unit_id) || {
            count: yearFilter === "all" ? Number(c.question_count || c.questions_count || 0) : 0,
            answered: 0
          };
          return {
            id: c.unit_id,
            num: Number(c.number) || idx + 1,
            title: cleanTitle(c.title_fa || c.title || c.unit_id),
            count: st.count,
            answered: st.answered
          };
        });
      } else if (target.chapterId) {
        const byLesson = new Map<string, { count: number; answered: number }>();
        const chIdxInChart = chList.findIndex((c) => c[0] === target.chapterId);

        if (tupleRows.length && chIdxInChart >= 0) {
          for (const r of tupleRows) {
            if (r[1] !== chIdxInChart) continue;
            if (minYear && r[3] < minYear) continue;
            const lid = r[2] || "__unmapped__";
            const prev = byLesson.get(lid) || { count: 0, answered: 0 };
            prev.count += 1;
            if (typeof answers[r[0]]?.selectedIndex === "number") prev.answered += 1;
            byLesson.set(lid, prev);
          }
        } else {
          const pack = await fetchCourseChapterQuestions(target.courseId, target.chapterId);
          for (const q of pack?.questions || []) {
            const y = getQuestionExamYear(q);
            if (minYear && y < minYear) continue;
            const lid = q.lesson_id || "__unmapped__";
            const prev = byLesson.get(lid) || { count: 0, answered: 0 };
            prev.count += 1;
            if (typeof answers[q.q_id]?.selectedIndex === "number") prev.answered += 1;
            byLesson.set(lid, prev);
          }
        }

        const chMeta = courseIdx?.chapters?.find((c) => c.unit_id === target.chapterId);
        const chartLessons = chartIdx?.lessons?.[target.chapterId];
        if (Array.isArray(chartLessons) && chartLessons.length) {
          computed = chartLessons.map((row, idx) => {
            const st = byLesson.get(row[0]) || { count: 0, answered: 0 };
            return {
              id: row[0],
              lessonId: row[0],
              num: Number(row[1]) || idx + 1,
              title: cleanTitle(row[2] || `مبحث ${idx + 1}`),
              count: st.count,
              answered: st.answered
            };
          });
        } else {
          const fallbackLessons = chMeta?.comprehensive_lessons || chMeta?.micro_lessons || [];
          computed = fallbackLessons.map((l, idx) => {
            const st = byLesson.get(l.lesson_id) || { count: 0, answered: 0 };
            return {
              id: l.lesson_id,
              lessonId: l.lesson_id,
              num: idx + 1,
              title: cleanTitle(l.title),
              count: st.count,
              answered: st.answered
            };
          });
        }

        if (byLesson.has("__unmapped__")) {
          const u = byLesson.get("__unmapped__")!;
          computed.push({
            id: "__unmapped__",
            num: computed.length + 1,
            title: "سایر مباحث",
            count: u.count,
            answered: u.answered
          });
        }
      }

      if (!alive) return;
      const courseMeta = AVAILABLE_COURSES.find((c) => c.id === target.courseId);
      const yrLabel =
        yearFilter === "from1399"
          ? "۱۳۹۹ به بعد"
          : yearFilter === "last3" && maxYear
            ? `${toFaDigits(maxYear - 2)} تا ${toFaDigits(maxYear)}`
            : "";
      setRows(computed);
      setSubtitleMeta(
        target.kind === "chapter"
          ? yrLabel
            ? `${courseMeta?.titleFa || ""} · ${yrLabel}`
            : courseMeta?.titleFa || ""
          : yrLabel
      );
      setLoading(false);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [target, yearFilter]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    if (sortBy === "count") copy.sort((a, b) => b.count - a.count || a.num - b.num);
    else copy.sort((a, b) => a.num - b.num);
    return copy;
  }, [rows, sortBy]);

  const topColumns = useMemo(() => {
    return [...rows]
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count || a.num - b.num)
      .slice(0, 8);
  }, [rows]);

  if (!target) return null;

  const isChapterScope = target.kind === "chapter" && Boolean(target.chapterId);
  const courseMeta = AVAILABLE_COURSES.find((c) => c.id === target.courseId);
  const totalQ = rows.reduce((s, r) => s + r.count, 0);
  const totalAns = rows.reduce((s, r) => s + r.answered, 0);
  const maxCount = Math.max(1, ...rows.map((r) => r.count));
  const topRow = rows.reduce<ChartRow | null>((best, r) => (!best || r.count > best.count ? r : best), null);
  const topShare = totalQ > 0 && topRow ? Math.round((topRow.count / totalQ) * 100) : 0;

  const launchQuiz = async (row: ChartRow) => {
    const chId = isChapterScope ? target.chapterId! : row.id;
    const lessonId = isChapterScope ? row.lessonId || null : null;
    const pack = await fetchCourseChapterQuestions(target.courseId, chId);
    const filtered = (pack?.questions || []).filter((q) => {
      if (q.chapter_id !== chId) return false;
      if (lessonId && q.lesson_id !== lessonId) return false;
      return true;
    });
    const scope = lessonId
      ? `lesson:${target.courseId}:${chId}:${lessonId}`
      : `chapter:${target.courseId}:${chId}`;
    const nextIdx = getNextUnansweredIndex(filtered, scope);
    close();
    state.selectedQuizCourseId = target.courseId;
    state.quizMode = "chapter";
    state.quizChapterId = chId;
    state.quizLessonId = lessonId;
    state.quizExamGroup = null;
    state.quizIndex = nextIdx;
    state.quizPalettePage = Math.floor(nextIdx / 20);
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.quizCurrentPick = null;
    state.view = "quiz";
    hooks.render(true, true);
  };

  const launchLesson = (row: ChartRow, lessonMode: "comprehensive" | "micro") => {
    close();
    if (isChapterScope && target.chapterId && row.lessonId) {
      void openCourseLessonById(target.courseId, target.chapterId, row.lessonId, lessonMode, 0);
    } else {
      void openCourseUnit(target.courseId, row.id, lessonMode, 0, 0, true);
    }
  };

  const drillIntoChapter = (row: ChartRow) => {
    modalState.qchartTarget = {
      kind: "chapter",
      courseId: target.courseId,
      chapterId: row.id,
      title: `فصل ${toFaDigits(row.num)} · ${row.title}`
    };
    notify();
  };

  const backToCourse = () => {
    const prevCh = target.chapterId || null;
    modalState.qchartTarget = {
      kind: "course",
      courseId: target.courseId,
      title: `نمودار ${courseMeta?.titleFa || ""}`
    };
    setSelectedId(prevCh);
    notify();
  };

  const selectAndScrollRow = (id: string) => {
    setSelectedId((prev) => (prev === id ? null : id));
    requestAnimationFrame(() => {
      rowRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  return (
    <div
      className="modal-backdrop qchart-backdrop open"
      id="qchartModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qchartModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal qchart-modal">
        <div className="modal-head qchart-modal-head">
          <div className="qchart-head-title-wrap">
            <h3 id="qchartModalTitle" className="modal-title-row">
              <Icon name="yieldChart" className="ico-slot-sm qchart-head-ico" />
              <span>{target.title || courseMeta?.titleFa || "نمودار"}</span>
            </h3>
            {subtitleMeta && <div className="qchart-subtitle">{subtitleMeta}</div>}
          </div>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>

        <div className="qchart-modal-body">
          <div className="qchart-summary-strip">
            <div className="qchart-kpi">
              <span className="qchart-kpi-val">
                <bdi dir="ltr">{totalQ}</bdi>
              </span>
              <span className="qchart-kpi-lbl">کل تست‌ها</span>
            </div>
            <div className="qchart-kpi">
              <span className="qchart-kpi-val">
                <bdi dir="ltr">{rows.length}</bdi>
              </span>
              <span className="qchart-kpi-lbl">{isChapterScope ? "تعداد مبحث" : "تعداد فصل"}</span>
            </div>
            <div className="qchart-kpi">
              <span className="qchart-kpi-val">
                <bdi dir="ltr">{topShare}%</bdi>
              </span>
              <span className="qchart-kpi-lbl">{isChapterScope ? "سهم بیشترین مبحث" : "سهم پرتست‌ترین فصل"}</span>
            </div>
            <div className="qchart-kpi">
              <span className="qchart-kpi-val">
                <bdi dir="ltr">{totalQ ? Math.round((totalAns / totalQ) * 100) : 0}%</bdi>
              </span>
              <span className="qchart-kpi-lbl">پاسخ‌داده‌شده</span>
            </div>
          </div>

          <div className="qchart-toolbar">
            <div className="qchart-toolbar-start">
              {isChapterScope && (
                <button type="button" className="btn btn-sm qchart-back-btn" onClick={backToCourse}>
                  <Icon name="arrowRight" className="ico-slot-xs" />
                  <span>نمودار کل درس</span>
                </button>
              )}
              <div className="qchart-sort-group qchart-year-group" role="group" aria-label="فیلتر بازه زمانی آزمون">
                <button
                  type="button"
                  className={`qchart-sort-btn ${yearFilter === "last3" ? "active is-filter-active" : ""}`}
                  onClick={() => setYearFilter((prev) => (prev === "last3" ? "all" : "last3"))}
                >
                  ۳ سال اخیر
                </button>
                <button
                  type="button"
                  className={`qchart-sort-btn ${yearFilter === "from1399" ? "active is-filter-active" : ""}`}
                  onClick={() => setYearFilter((prev) => (prev === "from1399" ? "all" : "from1399"))}
                >
                  ۱۳۹۹ به بعد
                </button>
                {yearFilter !== "all" && (
                  <button
                    type="button"
                    className="qchart-sort-btn qchart-year-reset"
                    title="نمایش همه سال‌ها"
                    onClick={() => setYearFilter("all")}
                  >
                    همه
                  </button>
                )}
              </div>
            </div>

            <div className="qchart-sort-group" role="group" aria-label="مرتب‌سازی نمودار">
              <button
                type="button"
                className={`qchart-sort-btn ${sortBy === "count" ? "active" : ""}`}
                onClick={() => setSortBy("count")}
              >
                پرتست‌ترین
              </button>
              <button
                type="button"
                className={`qchart-sort-btn ${sortBy === "order" ? "active" : ""}`}
                onClick={() => setSortBy("order")}
              >
                {isChapterScope ? "ترتیب مبحث" : "ترتیب فصل"}
              </button>
            </div>
          </div>

          {!loading && topColumns.length >= 2 && (
            <div className="qchart-col-card" aria-label={isChapterScope ? "ستون‌های پرتست‌ترین مباحث" : "ستون‌های پرتست‌ترین فصل‌ها"}>
              <div className="qchart-col-head">
                <span>{isChapterScope ? "پرتست‌ترین مباحث (برای انتخاب کلیک کنید)" : "پرتست‌ترین فصل‌ها (برای انتخاب کلیک کنید)"}</span>
                <span>
                  حداکثر <bdi dir="ltr">{maxCount}</bdi>
                </span>
              </div>
              <div className="qchart-recharts-wrap">
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart
                    data={topColumns.map((col) => ({
                      id: col.id,
                      label: String(col.num),
                      title: col.title,
                      count: col.count,
                      answered: col.answered
                    }))}
                    margin={{ top: 10, right: 8, left: -16, bottom: 2 }}
                  >
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 10.5, fill: "var(--text-muted)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "color-mix(in oklch, var(--accent) 8%, transparent)" }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload as { label: string; title: string; count: number; answered: number };
                        return (
                          <div
                            dir="rtl"
                            style={{
                              background: "var(--card)",
                              border: "1px solid var(--border-strong)",
                              borderRadius: 10,
                              padding: "8px 10px",
                              fontSize: 12,
                              color: "var(--text-bright)",
                              boxShadow: "var(--shadow-sm)",
                              maxWidth: 220
                            }}
                          >
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>
                              {isChapterScope ? "مبحث" : "فصل"} {toFaDigits(d.label)}: {d.title}
                            </div>
                            <div style={{ color: "var(--text-muted)" }}>
                              کل تست‌ها: <bdi dir="ltr">{d.count}</bdi> · پاسخ‌داده‌شده: <bdi dir="ltr">{d.answered}</bdi>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="count"
                      radius={[6, 6, 2, 2]}
                      maxBarSize={36}
                      onClick={(data) => {
                        const id = (data as unknown as { id?: string })?.id;
                        if (id) selectAndScrollRow(id);
                      }}
                      style={{ cursor: "pointer" }}
                    >
                      {topColumns.map((col) => (
                        <Cell
                          key={col.id}
                          fill={
                            selectedId === col.id
                              ? "var(--ochre)"
                              : col.answered >= col.count && col.count > 0
                                ? "var(--ok)"
                                : "var(--accent)"
                          }
                          fillOpacity={selectedId && selectedId !== col.id ? 0.55 : 0.92}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {loading ? (
            <div className="empty-state" style={{ padding: 24 }}>
              در حال محاسبه فراوانی تست‌ها...
            </div>
          ) : sortedRows.length === 0 ? (
            <div className="empty-state" style={{ padding: 24 }}>
              در این بازه سؤالی ثبت نشده است.
            </div>
          ) : (
            <div className="qchart-bars-list" role="list">
              {sortedRows.map((row) => {
                const widthPct = row.count > 0 ? Math.max(4, (row.count / maxCount) * 100) : 0;
                const ansPct = row.count > 0 ? Math.min(100, (row.answered / row.count) * 100) : 0;
                const sharePct = totalQ > 0 ? Math.round((row.count / totalQ) * 100) : 0;
                const tierCls = row.count > 0 ? getTierClass(row.count / maxCount) : "tier-zero";
                const isSelected = selectedId === row.id;
                const hasQuiz = row.count > 0;

                return (
                  <div
                    key={row.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    className={`qchart-item ${isSelected ? "is-selected" : ""}`}
                    role="listitem"
                  >
                    <button
                      type="button"
                      className="qchart-row-btn"
                      aria-expanded={isSelected}
                      onClick={() => setSelectedId((prev) => (prev === row.id ? null : row.id))}
                    >
                      <div className="qchart-row-head">
                        <span className="qchart-row-label">
                          <span className="qchart-row-num">
                            <bdi dir="ltr">{row.num}</bdi>
                          </span>
                          <span className="qchart-row-title">{row.title}</span>
                        </span>
                        <span className="qchart-row-stats">
                          {row.count > 0 && (
                            <span className="qchart-row-share">
                              <bdi dir="ltr">{sharePct}%</bdi>
                            </span>
                          )}
                          <span className={`qchart-row-count ${row.count === 0 ? "is-zero" : ""}`}>
                            <bdi dir="ltr">{row.count}</bdi>
                          </span>
                        </span>
                      </div>
                      <div className="qchart-track" aria-hidden="true">
                        <span className={`qchart-bar ${tierCls}`} style={{ width: `${widthPct.toFixed(1)}%` }}>
                          {row.answered > 0 && (
                            <span className="qchart-bar-done" style={{ width: `${ansPct.toFixed(1)}%` }} />
                          )}
                        </span>
                      </div>
                    </button>

                    {isSelected && (
                      <div className="qchart-action-dock" role="group" aria-label="انتخاب حالت مطالعه">
                        {row.id !== "__unmapped__" && (
                          <>
                            <button
                              type="button"
                              className="qchart-act-btn is-deep"
                              onClick={() => launchLesson(row, "comprehensive")}
                            >
                              <Icon name="comprehensive" className="ico-slot-xs" />
                              <span dir="ltr">Deep</span>
                            </button>
                            <button
                              type="button"
                              className="qchart-act-btn is-flash"
                              onClick={() => launchLesson(row, "micro")}
                            >
                              <Icon name="micro" className="ico-slot-xs" />
                              <span dir="ltr">Flash</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="qchart-act-btn is-quiz"
                          disabled={!hasQuiz}
                          title={hasQuiz ? "شروع تست‌های این بخش" : "برای این بخش هنوز تستی ثبت نشده"}
                          onClick={() => void launchQuiz(row)}
                        >
                          <Icon name="quiz" className="ico-slot-xs" />
                          <span dir="ltr">Quiz</span>
                          {hasQuiz ? (
                            <span className="qchart-act-count">
                              <bdi dir="ltr">{row.count}</bdi>
                            </span>
                          ) : (
                            <span className="qchart-act-none">تست ندارد</span>
                          )}
                        </button>
                        {!isChapterScope && (
                          <button
                            type="button"
                            className="qchart-act-btn is-drill"
                            onClick={() => drillIntoChapter(row)}
                          >
                            <Icon name="yieldChart" className="ico-slot-xs" />
                            <span>مباحث فصل</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {rows.some((r) => r.answered > 0) && (
            <div className="qchart-legend-foot">
              <span className="qchart-leg-item">
                <i className="qchart-leg-swatch is-total" /> تعداد تست
              </span>
              <span className="qchart-leg-item">
                <i className="qchart-leg-swatch is-done" /> بخش پاسخ‌داده‌شده
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
