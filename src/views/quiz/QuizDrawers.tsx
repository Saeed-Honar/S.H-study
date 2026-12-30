import type { FormEvent } from "react";
import type { Question } from "../../types";
import { SECTION_ART } from "../../core/constants";
import { state } from "../../core/store";
import { Icon } from "../../components/Icon";

export interface ExamPeriodOption {
  key: string;
  label: string;
  count: number;
}

export function QuizPeriodDrawer({
  examGroupLabel,
  examPeriod,
  periodOptions,
  onClose,
  onSelectPeriod
}: {
  examGroupLabel: string;
  examPeriod: string;
  periodOptions: ExamPeriodOption[];
  onClose: () => void;
  onSelectPeriod: (key: string) => void;
}) {
  return (
    <div className="quiz-period-drawer">
      <div className="quiz-palette-head">
        <div className="quiz-period-head-title">
          <img src={SECTION_ART.quizExamFilter} alt="" width="18" height="18" />
          <span>دوره‌های {examGroupLabel}</span>
          <span className="pill-sm">
            <bdi dir="ltr">{periodOptions.length - 1}</bdi>
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          <Icon name="close" className="ico-slot-xs" />
          <span>بستن</span>
        </button>
      </div>
      <div className="quiz-period-grid">
        {periodOptions.map((opt) => (
          <button
            key={opt.key}
            type="button"
            className={`quiz-period-chip ${examPeriod === opt.key ? "is-active" : ""} ${opt.key === "other" ? "is-other" : ""} ${opt.key === "board" ? "is-board" : ""} ${opt.key === "all" ? "is-all" : ""}`}
            onClick={() => onSelectPeriod(opt.key)}
          >
            <span className="quiz-period-name">{opt.label}</span>
            <span className="quiz-period-count">
              <bdi dir="ltr">{opt.count}</bdi>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function QuizPaletteDrawer({
  activeLength,
  safeIdx,
  pageSlice,
  pageStart,
  pPage,
  totalPalettePages,
  gotoInput,
  setGotoInput,
  onGotoSubmit,
  onGoIndex,
  onChangePage,
  onClose
}: {
  activeLength: number;
  safeIdx: number;
  pageSlice: Question[];
  pageStart: number;
  pPage: number;
  totalPalettePages: number;
  gotoInput: string;
  setGotoInput: (val: string) => void;
  onGotoSubmit: (e: FormEvent) => void;
  onGoIndex: (idx: number) => void;
  onChangePage: (page: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="quiz-palette-drawer">
      <div className="quiz-palette-head">
        <form className="quiz-goto-form" onSubmit={onGotoSubmit}>
          <label className="setting-label" htmlFor="quizGotoInput" style={{ fontSize: 12 }}>
            برو به
          </label>
          <input
            className="quiz-goto-input"
            id="quizGotoInput"
            type="number"
            min={1}
            max={activeLength}
            inputMode="numeric"
            placeholder={String(safeIdx + 1)}
            value={gotoInput}
            onChange={(e) => setGotoInput(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            برو
          </button>
        </form>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          <Icon name="close" className="ico-slot-xs" />
          <span>بستن</span>
        </button>
      </div>
      <div className="quiz-palette-grid">
        {pageSlice.map((item, localI) => {
          const idx = pageStart + localI;
          const st = state.profile?.quizStats?.[item.q_id];
          const cls =
            idx === safeIdx
              ? "current"
              : st && st.ok > 0 && st.ok >= (st.err || 0)
                ? "q-ok"
                : st && st.err > 0
                  ? "q-bad"
                  : "";
          return (
            <button
              key={item.q_id}
              type="button"
              className={`q-num-pill ${cls}`}
              onClick={() => onGoIndex(idx)}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
      <div className="quiz-palette-pager">
        <button
          type="button"
          className="btn btn-sm"
          disabled={pPage <= 0}
          onClick={() => onChangePage(Math.max(0, pPage - 1))}
        >
          صفحه قبل
        </button>
        <span className="pill-sm">
          <bdi dir="ltr">
            {pPage + 1} / {totalPalettePages}
          </bdi>
        </span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={pPage >= totalPalettePages - 1}
          onClick={() => onChangePage(Math.min(totalPalettePages - 1, pPage + 1))}
        >
          صفحه بعد
        </button>
      </div>
    </div>
  );
}

export function QuizChapterSummary({
  activeList,
  onReviewWrong
}: {
  activeList: Question[];
  onReviewWrong: () => void;
}) {
  let okCount = 0;
  let errCount = 0;
  for (const item of activeList) {
    const ans = state.profile?.quizAnswers?.[item.q_id];
    if (typeof ans?.selectedIndex !== "number") continue;
    if (ans.selectedIndex === item.correct_index) okCount += 1;
    else errCount += 1;
  }
  const answeredTotal = okCount + errCount;
  const acc = answeredTotal > 0 ? Math.round((okCount / answeredTotal) * 100) : 0;
  return (
    <div className="chapter-summary-card">
      <div style={{ fontWeight: 700, marginBottom: 6 }}>خلاصه عملکرد این فصل</div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13.5, marginBottom: 10 }}>
        <span>
          درصد صحت: <bdi dir="ltr">{acc}%</bdi>
        </span>
        <span style={{ color: "var(--ok-text)" }}>
          صحیح: <bdi dir="ltr">{okCount}</bdi>
        </span>
        <span style={{ color: "var(--err-text)" }}>
          غلط: <bdi dir="ltr">{errCount}</bdi>
        </span>
        <span>
          کل: <bdi dir="ltr">{activeList.length}</bdi>
        </span>
      </div>
      {errCount > 0 && (
        <button type="button" className="btn btn-primary btn-sm" onClick={onReviewWrong}>
          مرور فقط غلط‌ها (<bdi dir="ltr">{errCount}</bdi>)
        </button>
      )}
    </div>
  );
}
