import { useState } from "react";
import { OPT_KEYS_FA } from "../core/constants";
import { openBookMicroById, openCourseUnit, openMicroById } from "../core/loader";
import { renderRichExplanation } from "../core/markdown";
import { hooks, state } from "../core/store";
import { saveAndSync } from "../core/storage";
import { showUndoToast } from "../core/utils";
import { Icon } from "../components/Icon";
import { MarkdownHtml } from "../components/MarkdownHtml";

export default function VaultView() {
  const [, forceTick] = useState(0);
  const tab = state.savedTab;
  const search = state.savedSearch.trim().toLowerCase();

  const savedChunks = Object.entries(state.profile?.savedChunks || {})
    .map(([id, item]) => ({ ...item, id }))
    .filter((c) => !search || `${c.text} ${c.microTitle || ""} ${c.chapterTitle || ""}`.toLowerCase().includes(search))
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  const savedQs = Object.entries(state.profile?.savedQuestions || {})
    .map(([id, item]) => ({ ...item, q_id: id }))
    .filter((q) => !search || `${q.stem} ${q.courseTitle || ""} ${q.exam_label || ""}`.toLowerCase().includes(search))
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  const deleteChunk = (id: string) => {
    if (!state.profile) return;
    const backup = state.profile.savedChunks[id];
    if (!backup) return;
    delete state.profile.savedChunks[id];
    state.profile.deletedChunks[id] = Date.now();
    void saveAndSync(state.profile);
    forceTick((n) => n + 1);
    showUndoToast("یادداشت حذف شد", () => {
      if (!state.profile) return;
      state.profile.savedChunks[id] = { ...backup, savedAt: Date.now() };
      delete state.profile.deletedChunks[id];
      void saveAndSync(state.profile);
      forceTick((n) => n + 1);
    });
  };

  const deleteQuestion = (qId: string) => {
    if (!state.profile) return;
    const backup = state.profile.savedQuestions[qId];
    if (!backup) return;
    delete state.profile.savedQuestions[qId];
    state.profile.deletedQuestions[qId] = Date.now();
    void saveAndSync(state.profile);
    forceTick((n) => n + 1);
    showUndoToast("سؤال حذف شد", () => {
      if (!state.profile) return;
      state.profile.savedQuestions[qId] = { ...backup, savedAt: Date.now() };
      delete state.profile.deletedQuestions[qId];
      void saveAndSync(state.profile);
      forceTick((n) => n + 1);
    });
  };

  return (
    <>
      <div className="breadcrumb-row">
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.view = "hub";
            hooks.render(true, true);
          }}
        >
          صفحه اصلی
        </button>
        <span>/</span>
        <span className="crumb-current" dir="ltr">
          Bank
        </span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.view = "hub";
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title" dir="ltr">
            Bank
          </h1>
        </div>
        <div className="segmented-ctrl" role="tablist">
          <button
            type="button"
            className={`seg-btn ${tab === "chunks" ? "active" : ""}`}
            onClick={() => {
              state.savedTab = "chunks";
              forceTick((n) => n + 1);
            }}
          >
            نکات
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === "questions" ? "active" : ""}`}
            onClick={() => {
              state.savedTab = "questions";
              forceTick((n) => n + 1);
            }}
          >
            تست‌ها
          </button>
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <input
          className="search-input"
          placeholder="جستجو در ذخیره‌ها..."
          value={state.savedSearch}
          onChange={(e) => {
            state.savedSearch = e.target.value;
            forceTick((n) => n + 1);
          }}
        />
      </div>

      {tab === "chunks" ? (
        savedChunks.length === 0 ? (
          <div className="card empty-state" style={{ padding: 32 }}>
            <Icon name="emptySavedScene" className="empty-scene-svg" />
            <div style={{ marginTop: 10 }}>هنوز نکته‌ای ذخیره نکرده‌اید.</div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {savedChunks.map((c) => (
              <div key={c.id} className="card saved-chunk-card" style={{ padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    {c.chapterTitle || ""} {c.microTitle ? `· ${c.microTitle}` : ""}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="حذف نکته"
                    onClick={() => deleteChunk(c.id!)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
                <p style={{ margin: "0 0 10px", lineHeight: 1.75 }}>{c.text}</p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (c.sourceType === "course" && c.courseId && c.unitId) {
                      void openCourseUnit(c.courseId, c.unitId, c.lessonMode || "comprehensive", c.microIndex || 0, c.slideIdx || 0, true);
                    } else if (c.bookId && c.bookId !== "mcgee" && c.microId) {
                      void openBookMicroById(c.bookId, c.microId, c.slideIdx || 0);
                    } else if (c.microId) {
                      void openMicroById(c.microId, c.slideIdx || 0);
                    }
                  }}
                >
                  مشاهده در درسنامه
                </button>
              </div>
            ))}
          </div>
        )
      ) : savedQs.length === 0 ? (
        <div className="card empty-state" style={{ padding: 32 }}>
          <Icon name="emptySavedScene" className="empty-scene-svg" />
          <div style={{ marginTop: 10 }}>هنوز تستی ذخیره نکرده‌اید.</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {savedQs.map((q) => {
            const revealed = state.revealedSavedQs.has(q.q_id);
            return (
              <div key={q.q_id} className="card saved-q-card" style={{ padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span className="quiz-exam-badge">
                    {q.courseTitle || q.courseId} {q.exam_label ? `· ${q.exam_label}` : ""}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="حذف سؤال"
                    onClick={() => deleteQuestion(q.q_id)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
                <p style={{ fontWeight: 600, margin: "0 0 10px", lineHeight: 1.75 }}>{q.stem}</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                  {(q.options || []).map((opt, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: "1px solid var(--border)",
                        background:
                          revealed && idx === q.correct_index ? "var(--ok-soft)" : "var(--bg-elev)",
                        fontSize: 13.5
                      }}
                    >
                      <strong>{OPT_KEYS_FA[idx] || idx + 1})</strong> {opt}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (revealed) state.revealedSavedQs.delete(q.q_id);
                    else state.revealedSavedQs.add(q.q_id);
                    forceTick((n) => n + 1);
                  }}
                >
                  {revealed ? "پنهان کردن پاسخنامه" : "نمایش پاسخنامه"}
                </button>
                {revealed && (
                  <MarkdownHtml
                    className="quiz-exp-body"
                    html={renderRichExplanation(q.explanation_fa || "", q)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
