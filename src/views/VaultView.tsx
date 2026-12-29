import { useMemo, useState } from "react";
import { AVAILABLE_COURSES, OPT_KEYS_FA } from "../core/constants";
import { openBookMicroById, openCourseLessonById, openCourseUnit, openMicroById } from "../core/loader";
import { renderRichExplanation } from "../core/markdown";
import { hooks, state } from "../core/store";
import { saveAndSync } from "../core/storage";
import { buildQuestionJumpHint, normalizeForMatch, showToast, showUndoToast } from "../core/utils";
import { Icon } from "../components/Icon";
import { MarkdownHtml } from "../components/MarkdownHtml";

export default function VaultView() {
  const [, forceTick] = useState(0);
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "course">("newest");
  const tab = state.savedTab;
  const searchNorm = normalizeForMatch(state.savedSearch);

  const savedChunks = useMemo(() => {
    const list = Object.entries(state.profile?.savedChunks || {})
      .map(([id, item]) => ({ ...item, id }))
      .filter((c) => {
        if (courseFilter !== "all" && c.courseId !== courseFilter) return false;
        if (!searchNorm) return true;
        return normalizeForMatch(`${c.text} ${c.microTitle || ""} ${c.chapterTitle || ""}`).includes(searchNorm);
      });
    if (sortBy === "oldest") list.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
    else if (sortBy === "course") list.sort((a, b) => (a.chapterTitle || "").localeCompare(b.chapterTitle || "", "fa"));
    else list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return list;
  }, [state.profile?.savedChunks, courseFilter, sortBy, searchNorm]);

  const savedQs = useMemo(() => {
    const list = Object.entries(state.profile?.savedQuestions || {})
      .map(([id, item]) => ({ ...item, q_id: id }))
      .filter((q) => {
        if (courseFilter !== "all" && q.courseId !== courseFilter) return false;
        if (!searchNorm) return true;
        return normalizeForMatch(`${q.stem} ${q.courseTitle || ""} ${q.exam_label || ""}`).includes(searchNorm);
      });
    if (sortBy === "oldest") list.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
    else if (sortBy === "course") list.sort((a, b) => (a.courseTitle || "").localeCompare(b.courseTitle || "", "fa"));
    else list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return list;
  }, [state.profile?.savedQuestions, courseFilter, sortBy, searchNorm]);

  const exportMarkdown = () => {
    const lines: string[] = ["# ذخیره‌های Bank در Scrub", ""];
    if (savedChunks.length) {
      lines.push("## نکات", "");
      for (const c of savedChunks) {
        lines.push(`- **${c.chapterTitle || ""} ${c.microTitle ? `(${c.microTitle})` : ""}:** ${c.text}`);
      }
      lines.push("");
    }
    if (savedQs.length) {
      lines.push("## تست‌ها", "");
      for (const q of savedQs) {
        lines.push(`### ${q.courseTitle || q.courseId} ${q.exam_label ? `(${q.exam_label})` : ""}`);
        lines.push(q.stem);
        (q.options || []).forEach((o, i) => lines.push(`- ${OPT_KEYS_FA[i] || i + 1}) ${o}${i === q.correct_index ? " ✓" : ""}`));
        lines.push("");
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "scrub-bank-export.md";
    a.click();
    URL.revokeObjectURL(url);
    showToast("فایل خروجی Markdown ذخیره شد");
  };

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
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {(savedChunks.length > 0 || savedQs.length > 0) && (
            <button type="button" className="btn btn-sm" onClick={exportMarkdown}>
              خروجی MD
            </button>
          )}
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
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <input
          className="search-input"
          style={{ flex: "1 1 200px" }}
          placeholder="جستجو در ذخیره‌ها..."
          value={state.savedSearch}
          onChange={(e) => {
            state.savedSearch = e.target.value;
            forceTick((n) => n + 1);
          }}
        />
        <select
          className="search-input"
          aria-label="فیلتر درس"
          style={{ width: "auto", minWidth: 120 }}
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
        >
          <option value="all">همه دروس</option>
          {AVAILABLE_COURSES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.titleFa}
            </option>
          ))}
        </select>
        <select
          className="search-input"
          aria-label="مرتب‌سازی"
          style={{ width: "auto", minWidth: 110 }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "newest" | "oldest" | "course")}
        >
          <option value="newest">جدیدترین</option>
          <option value="oldest">قدیمی‌ترین</option>
          <option value="course">بر اساس درس</option>
        </select>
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
            const chId = q.chapterId || q.chapter_id || "";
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
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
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
                  {q.courseId && chId && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const hint = buildQuestionJumpHint(q);
                        void openCourseLessonById(q.courseId, chId, q.lessonId || q.lesson_id || "", "comprehensive", 0, hint);
                      }}
                    >
                      مشاهده در درسنامه
                    </button>
                  )}
                </div>
                {revealed && (
                  <MarkdownHtml
                    className="quiz-exp-content"
                    html={renderRichExplanation(q.explanation_fa || q.explanation_core || "", q)}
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
