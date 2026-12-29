import { useEffect, useMemo, useState } from "react";
import { AVAILABLE_COURSES } from "../../core/constants";
import {
  fetchCourseChapterQuestions,
  fetchCourseChartIndex,
  fetchCourseIndex,
  openCourseUnit
} from "../../core/loader";
import {
  getChartChapters,
  getChartTupleRows,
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
  title: string;
  count: number;
  answered: number;
  orderIdx: number;
  lessonId?: string;
}

export function QChartModal() {
  const target = modalState.qchartTarget;
  const [loading, setLoading] = useState(false);
  const [yearFilter, setYearFilter] = useState<YearRange>("all");
  const [sortBy, setSortBy] = useState<SortMode>("count");
  const [rows, setRows] = useState<ChartRow[]>([]);
  const [totalQ, setTotalQ] = useState(0);
  const [rangeLabel, setRangeLabel] = useState("");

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
      let total = 0;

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
          total += 1;
        }
        const metaChapters = courseIdx?.chapters || [];
        computed = metaChapters.map((c, idx) => {
          const st = byCh.get(c.unit_id) || { count: 0, answered: 0 };
          return {
            id: c.unit_id,
            title: cleanTitle(c.title_fa || c.title || c.unit_id),
            count: st.count,
            answered: st.answered,
            orderIdx: idx
          };
        });
      } else if (target.chapterId) {
        const pack = await fetchCourseChapterQuestions(target.courseId, target.chapterId);
        const byLesson = new Map<string, { count: number; answered: number; title: string }>();
        for (const q of pack?.questions || []) {
          const y = getQuestionExamYear(q);
          if (minYear && y < minYear) continue;
          const lid = q.lesson_id || "__unmapped__";
          const prev = byLesson.get(lid) || { count: 0, answered: 0, title: lid === "__unmapped__" ? "سایر مباحث" : lid };
          prev.count += 1;
          if (typeof answers[q.q_id]?.selectedIndex === "number") prev.answered += 1;
          byLesson.set(lid, prev);
          total += 1;
        }
        const chMeta = courseIdx?.chapters?.find((c) => c.unit_id === target.chapterId);
        const chartLessons = chartIdx?.lessons?.[target.chapterId];
        const lessonTitles = new Map<string, string>(
          Array.isArray(chartLessons) && chartLessons.length
            ? chartLessons.map((row) => [row[0], row[2]])
            : (chMeta?.comprehensive_lessons || chMeta?.micro_lessons || []).map((l) => [l.lesson_id, l.title])
        );
        computed = [...byLesson.entries()].map(([lid, st], idx) => ({
          id: lid,
          lessonId: lid === "__unmapped__" ? undefined : lid,
          title: cleanTitle(lessonTitles.get(lid) || st.title),
          count: st.count,
          answered: st.answered,
          orderIdx: idx
        }));
      }

      if (!alive) return;
      setRows(computed);
      setTotalQ(total);
      setRangeLabel(
        yearFilter === "from1399"
          ? "از ۱۳۹۹ به بعد"
          : yearFilter === "last3" && maxYear
            ? `${toFaDigits(maxYear - 2)} تا ${toFaDigits(maxYear)}`
            : "همه سال‌ها"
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
    if (sortBy === "count") copy.sort((a, b) => b.count - a.count || a.orderIdx - b.orderIdx);
    else copy.sort((a, b) => a.orderIdx - b.orderIdx);
    return copy;
  }, [rows, sortBy]);

  if (!target) return null;

  const courseMeta = AVAILABLE_COURSES.find((c) => c.id === target.courseId);
  const maxCount = Math.max(1, ...sortedRows.map((r) => r.count));

  const close = () => {
    modalState.qchartTarget = null;
    notify();
  };

  const launchQuiz = (row: ChartRow) => {
    if (!target) return;
    close();
    state.selectedQuizCourseId = target.courseId;
    state.quizMode = "chapter";
    state.quizChapterId = target.kind === "course" ? row.id : target.chapterId || null;
    state.quizLessonId = target.kind === "chapter" ? row.lessonId || null : null;
    state.quizExamGroup = null;
    state.quizIndex = 0;
    state.quizCurrentPick = null;
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.view = "quiz";
    hooks.render(true, true);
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
            <div className="qchart-subtitle">
              {rangeLabel} · <bdi dir="ltr">{totalQ}</bdi> سؤال
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>

        <div className="qchart-modal-body">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "space-between", marginBottom: 14 }}>
            <div className="segmented-ctrl" role="group" aria-label="فیلتر بازه سال">
              <button
                type="button"
                className={`seg-btn ${yearFilter === "all" ? "active" : ""}`}
                onClick={() => setYearFilter("all")}
              >
                همه
              </button>
              <button
                type="button"
                className={`seg-btn ${yearFilter === "last3" ? "active" : ""}`}
                onClick={() => setYearFilter("last3")}
              >
                ۳ سال اخیر
              </button>
              <button
                type="button"
                className={`seg-btn ${yearFilter === "from1399" ? "active" : ""}`}
                onClick={() => setYearFilter("from1399")}
              >
                از ۱۳۹۹ به بعد
              </button>
            </div>

            <div className="segmented-ctrl" role="group" aria-label="مرتب‌سازی">
              <button
                type="button"
                className={`seg-btn ${sortBy === "count" ? "active" : ""}`}
                onClick={() => setSortBy("count")}
              >
                پرتکرار
              </button>
              <button
                type="button"
                className={`seg-btn ${sortBy === "order" ? "active" : ""}`}
                onClick={() => setSortBy("order")}
              >
                ترتیب فصل
              </button>
            </div>
          </div>

          {loading ? (
            <div className="empty-state" style={{ padding: 24 }}>
              در حال محاسبه نمودار...
            </div>
          ) : sortedRows.length === 0 ? (
            <div className="empty-state" style={{ padding: 24 }}>
              در این بازه سؤالی ثبت نشده است.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {sortedRows.map((row) => {
                const pct = Math.round((row.count / maxCount) * 100);
                return (
                  <div key={row.id} className="qchart-bar-row" style={{ display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--card)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 13.5, color: "var(--text-bright)" }}>
                        {row.title}
                      </span>
                      <span style={{ fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                        <bdi dir="ltr">{row.answered}/{row.count}</bdi>
                        {totalQ > 0 && row.count > 0 && (
                          <span style={{ marginInlineStart: 6, opacity: 0.8 }}>
                            (<bdi dir="ltr">{Math.round((row.count / totalQ) * 100)}%</bdi>)
                          </span>
                        )}
                      </span>
                    </div>
                    <div style={{ height: 8, borderRadius: 99, background: "var(--bg-elev)", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${row.count > 0 ? Math.max(4, pct) : 0}%`,
                          background: "var(--accent)",
                          borderRadius: 99,
                          transition: "width 240ms ease"
                        }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      {target.kind === "course" && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            close();
                            void openCourseUnit(target.courseId, row.id, "comprehensive", 0, 0, true);
                          }}
                        >
                          Deep
                        </button>
                      )}
                      {row.count > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => launchQuiz(row)}
                        >
                          شروع تست
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
