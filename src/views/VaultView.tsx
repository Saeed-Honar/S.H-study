import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Question, SavedChunk, SavedQuestion, VaultTagKey } from "../types";
import { AVAILABLE_COURSES, OPT_KEYS_FA, PRACTICE_RESOURCES, getCourseOrderRank } from "../core/constants";
import { openCourseLessonById, openSavedChunk } from "../core/loader";
import { type ChunkEntry, type ChunkRun, buildChunkRuns, compareRunsInReadingOrder } from "../core/vaultRuns";
import { VAULT_TAGS, VAULT_TAG_MAP, getRunTags, printOrExportVaultPdf } from "../core/vaultTags";
import { renderRichExplanation } from "../core/markdown";
import { saveOrShareTextFile } from "../core/native";
import { hooks, state } from "../core/store";
import { saveAndSync } from "../core/storage";
import { buildQuestionJumpHint, cleanTitle, enDigitsToFa, getCourseTitleFa, normalizeForMatch, showToast, showUndoToast } from "../core/utils";
import { Icon } from "../components/Icon";
import { MarkdownHtml } from "../components/MarkdownHtml";
import { VaultReviewModal } from "../components/vault/VaultReviewModal";

const VIRTUAL_THRESHOLD = 24;

function isMdChunk(c: SavedChunk): boolean {
  return c.sourceType !== "course" && !c.courseId;
}

function getChunkGroupTitle(c: SavedChunk): string {
  if (isMdChunk(c)) {
    const book = PRACTICE_RESOURCES.find((b) => b.id === (c.bookId || "mcgee"));
    return book?.titleFa || "McGee";
  }
  return getCourseTitleFa(c.courseId) || c.chapterTitle || "سایر دروس";
}

function getQuestionGroupTitle(q: SavedQuestion): string {
  return q.courseTitle || getCourseTitleFa(q.courseId) || "سایر دروس";
}

function extractSavedTableRow(c: SavedChunk): { headers: string[]; cells: string[] } | null {
  if (
    Array.isArray(c.tableHeaders) &&
    Array.isArray(c.tableCells) &&
    c.tableHeaders.length > 0 &&
    c.tableHeaders.length === c.tableCells.length
  ) {
    return { headers: c.tableHeaders, cells: c.tableCells };
  }
  const raw = String(c.text || "").trim();
  if (!raw) return null;
  const isLegacyRowId = /_t\d+_r\d+$/.test(String(c.id || ""));
  const parts = raw.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length || (!isLegacyRowId && parts.length < 2)) return null;

  const headers: string[] = [];
  const cells: string[] = [];
  for (const seg of parts) {
    const colonIdx = seg.indexOf(": ");
    if (colonIdx <= 0) return null;
    const h = seg.slice(0, colonIdx).trim();
    const v = seg.slice(colonIdx + 2).trim();
    if (!h || !v || h.length > 64 || (!isLegacyRowId && /[.؟!؛]$/.test(h))) return null;
    headers.push(h);
    cells.push(v);
  }
  return headers.length > 0 ? { headers, cells } : null;
}

function formatRunMd(run: ChunkRun): string {
  if (!run.table) return run.text;
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");
  const { headers, rows } = run.table;
  return `\n\n| ${headers.map(esc).join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n${rows
    .map((cells) => `| ${cells.map(esc).join(" | ")} |`)
    .join("\n")}\n`;
}
export default function VaultView() {
  const [, forceTick] = useState(0);
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<"all" | VaultTagKey>("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "course">("course");
  const [openTagPickerKey, setOpenTagPickerKey] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [tagRev, setTagRev] = useState(0);
  const listParentRef = useRef<HTMLDivElement | null>(null);
  const tab = state.savedTab;
  const searchNorm = normalizeForMatch(state.savedSearch);

  const { lessonChunks, mdChunks, tagCounts } = useMemo(() => {
    const lessons: ChunkEntry[] = [];
    const md: ChunkEntry[] = [];
    for (const [id, item] of Object.entries(state.profile?.savedChunks || {})) {
      const c = { ...item, id };
      const tagLabels = (c.tags || []).map((t) => VAULT_TAG_MAP.get(t)?.label || "").join(" ");
      const hay = () => normalizeForMatch(`${c.text} ${c.microTitle || ""} ${c.chapterTitle || ""} ${c.heading || ""} ${tagLabels}`);
      if (isMdChunk(c)) {
        if (courseFilter !== "all" && !courseFilter.startsWith("book:") && tab !== "practice") continue;
        if (courseFilter.startsWith("book:") && (c.bookId || "mcgee") !== courseFilter.slice(5)) continue;
        if (searchNorm && !hay().includes(searchNorm)) continue;
        md.push(c);
      } else {
        if (courseFilter !== "all" && !courseFilter.startsWith("book:") && c.courseId !== courseFilter) continue;
        if (searchNorm && !hay().includes(searchNorm)) continue;
        lessons.push(c);
      }
    }
    const sortRuns = (runs: ChunkRun[]): ChunkRun[] => {
      if (sortBy === "oldest") return runs.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
      if (sortBy === "course") {
        return runs.sort((a, b) => {
          const ra = isMdChunk(a.first) ? -1 : getCourseOrderRank(a.first.courseId || "");
          const rb = isMdChunk(b.first) ? -1 : getCourseOrderRank(b.first.courseId || "");
          if (ra !== rb) return ra - rb;
          const g = getChunkGroupTitle(a.first).localeCompare(getChunkGroupTitle(b.first), "fa");
          if (g !== 0) return g;
          return compareRunsInReadingOrder(a, b);
        });
      }
      return runs.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    };
    const allLessonRuns = sortRuns(buildChunkRuns(lessons, extractSavedTableRow));
    const allMdRuns = sortRuns(buildChunkRuns(md, extractSavedTableRow));
    const activeAll = tab === "practice" ? allMdRuns : allLessonRuns;
    const counts: Record<VaultTagKey, number> = { memorize: 0, dose: 0, trap: 0, gold: 0 };
    for (const run of activeAll) {
      for (const tk of getRunTags(run)) counts[tk] = (counts[tk] || 0) + 1;
    }
    const filterByTag = (runs: ChunkRun[]) =>
      tagFilter === "all" ? runs : runs.filter((r) => getRunTags(r).includes(tagFilter));
    return {
      lessonChunks: filterByTag(allLessonRuns),
      mdChunks: filterByTag(allMdRuns),
      tagCounts: counts
    };
  }, [state.profile?.savedChunks, courseFilter, sortBy, searchNorm, tab, tagFilter, tagRev]);
  const savedQs = useMemo(() => {
    const list = Object.entries(state.profile?.savedQuestions || {})
      .map(([id, item]) => ({ ...item, q_id: id }))
      .filter((q) => {
        if (courseFilter !== "all" && !courseFilter.startsWith("book:") && q.courseId !== courseFilter) return false;
        if (!searchNorm) return true;
        return normalizeForMatch(`${q.stem} ${q.courseTitle || ""} ${q.exam_label || ""}`).includes(searchNorm);
      });
    if (sortBy === "oldest") list.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
    else if (sortBy === "course") {
      list.sort((a, b) => {
        const ra = getCourseOrderRank(a.courseId || "");
        const rb = getCourseOrderRank(b.courseId || "");
        if (ra !== rb) return ra - rb;
        const g = getQuestionGroupTitle(a).localeCompare(getQuestionGroupTitle(b), "fa");
        if (g !== 0) return g;
        return (b.savedAt || 0) - (a.savedAt || 0);
      });
    } else list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return list;
  }, [state.profile?.savedQuestions, courseFilter, sortBy, searchNorm]);

  const activeChunkList = tab === "practice" ? mdChunks : lessonChunks;
  const activeCount = tab === "questions" ? savedQs.length : activeChunkList.length;
  const shouldVirtualize = activeCount > VIRTUAL_THRESHOLD;

  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? activeCount : 0,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => (tab === "questions" ? 240 : 148),
    overscan: 6
  });

  const exportMarkdown = () => {
    const lines: string[] = ["# ذخیره‌های Bank در Scrub", ""];
    if (lessonChunks.length) {
      lines.push("## نکات", "");
      for (const c of lessonChunks) {
        lines.push(`- **${c.first.chapterTitle || ""} ${c.first.microTitle ? `(${c.first.microTitle})` : ""}:** ${formatRunMd(c)}`);
      }
      lines.push("");
    }
    if (mdChunks.length) {
      lines.push("## M.D", "");
      for (const c of mdChunks) {
        lines.push(`- **${getChunkGroupTitle(c.first)} · ${c.first.chapterTitle || ""} ${c.first.microTitle ? `(${c.first.microTitle})` : ""}:** ${formatRunMd(c)}`);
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
    void saveOrShareTextFile(
      "scrub-bank-export.md",
      lines.join("\n"),
      "text/markdown;charset=utf-8"
    ).then((res) => {
      if (res === "shared") showToast("خروجی Markdown آماده ذخیره/اشتراک شد");
      else if (res === "downloaded") showToast("فایل خروجی Markdown ذخیره شد");
      else if (res === "failed") showToast("ذخیره فایل خروجی انجام نشد");
    });
  };

  const handlePrintPdf = () => {
    const activeCourseLabel =
      courseFilter === "all"
        ? "همه دروس و منابع"
        : courseFilter.startsWith("book:")
          ? PRACTICE_RESOURCES.find((b) => b.id === courseFilter.slice(5))?.titleFa || ""
          : getCourseTitleFa(courseFilter);
    const activeTagLabel = tagFilter !== "all" ? VAULT_TAG_MAP.get(tagFilter)?.label : "";
    const subtitle = [activeCourseLabel, activeTagLabel ? `برچسب: ${activeTagLabel}` : ""].filter(Boolean).join(" · ");
    void printOrExportVaultPdf({
      title: "بانک نکات و تست‌های Scrub",
      subtitle,
      lessonRuns: lessonChunks,
      mdRuns: mdChunks,
      questions: savedQs,
      getGroupTitle: (r) => getChunkGroupTitle(r.first)
    }).then((res) => {
      if (res === "shared") showToast("نسخه آماده چاپ برای اشتراک/ذخیره آماده شد");
      else if (res === "downloaded") showToast("فایل آماده چاپ ذخیره شد");
      else if (res === "failed") showToast("آماده‌سازی نسخه چاپی انجام نشد");
    });
  };

  const toggleRunTag = (run: ChunkRun, tag: VaultTagKey) => {
    if (!state.profile) return;
    const current = getRunTags(run);
    const has = current.includes(tag);
    const nextTags = has ? current.filter((t) => t !== tag) : [...current, tag];
    for (const id of run.ids) {
      const entry = state.profile.savedChunks[id];
      if (!entry) continue;
      if (nextTags.length) entry.tags = [...nextTags];
      else delete entry.tags;
    }
    setTagRev((v) => v + 1);
    void saveAndSync(state.profile);
  };

  const deleteChunk = (ids: string[]) => {
    if (!state.profile) return;
    const backups: Record<string, SavedChunk> = {};
    for (const id of ids) {
      const b = state.profile.savedChunks[id];
      if (!b) continue;
      backups[id] = b;
      delete state.profile.savedChunks[id];
      state.profile.deletedChunks[id] = Date.now();
    }
    if (!Object.keys(backups).length) return;
    void saveAndSync(state.profile);
    forceTick((n) => n + 1);
    showUndoToast("یادداشت حذف شد", () => {
      if (!state.profile) return;
      for (const [id, b] of Object.entries(backups)) {
        state.profile.savedChunks[id] = { ...b, savedAt: Date.now() };
        delete state.profile.deletedChunks[id];
      }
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

  const VAULT_HUES = [250, 155, 70, 330, 205, 295];

  const runHues = useMemo(() => {
    const out: number[] = [];
    let prevKey = "";
    let n = 0;
    for (const r of activeChunkList) {
      const key = `${getChunkGroupTitle(r.first)}|${r.first.chapterTitle || ""}|${r.first.microTitle || ""}`;
      if (key !== prevKey) {
        prevKey = key;
        n = 0;
      }
      out.push(VAULT_HUES[n % VAULT_HUES.length]);
      n += 1;
    }
    return out;
  }, [activeChunkList]);

  const renderChunkCard = (run: ChunkRun, idx: number) => {
    const c = run.first;
    const prev = idx > 0 ? activeChunkList[idx - 1].first : null;
    const groupTitle = getChunkGroupTitle(c);
    const chapterTitle = cleanTitle(c.chapterTitle || "");
    const topicTitle = cleanTitle(c.microTitle || "");
    const hierarchical = sortBy === "course";
    const showCourse = hierarchical && (!prev || getChunkGroupTitle(prev) !== groupTitle);
    const showChapter =
      hierarchical && chapterTitle && (showCourse || cleanTitle(prev?.chapterTitle || "") !== chapterTitle);
    const showTopic =
      hierarchical && topicTitle && (showChapter || cleanTitle(prev?.microTitle || "") !== topicTitle);
    const crumb = [hierarchical ? "" : groupTitle, hierarchical ? "" : chapterTitle, hierarchical ? "" : topicTitle, cleanTitle(c.heading || "")]
      .filter(Boolean)
      .join(" · ");
    const tags = getRunTags(run);
    const primaryTagHue = tags.length ? VAULT_TAG_MAP.get(tags[0])?.hue : undefined;
    const hue = primaryTagHue ?? runHues[idx] ?? VAULT_HUES[0];
    const pickerOpen = openTagPickerKey === run.key;
    return (
      <div key={run.key}>
        {showCourse && (
          <div className="vault-group-head">
            <span>{groupTitle}</span>
            {typeof chunkGroupCounts.get(groupTitle) === "number" && (
              <span className="vault-group-count">{enDigitsToFa(chunkGroupCounts.get(groupTitle) || 0)}</span>
            )}
          </div>
        )}
        {showChapter && <div className="vault-chapter-head">{chapterTitle}</div>}
        {showTopic && <div className="vault-topic-head">{topicTitle}</div>}
        <div
          className={`card saved-chunk-card vault-hl-card ${tags.length ? "has-tags" : ""}`}
          style={{ padding: 14, ["--vault-hue" as string]: hue } as React.CSSProperties}
        >
          <div className="vault-hl-top">
            <span className="vault-hl-crumb">
              {hierarchical ? cleanTitle(c.heading || "") || (topicTitle ? "" : chapterTitle) : crumb}
              {run.ids.length > 1 && <span className="vault-hl-merged">{enDigitsToFa(run.ids.length)} مورد پیوسته</span>}
              {c.qId && <span className="vault-hl-merged">از تست</span>}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="حذف نکته"
              onClick={() => deleteChunk(run.ids)}
            >
              <Icon name="trash" />
            </button>
          </div>
          {tags.length > 0 && (
            <div className="vault-card-tags">
              {tags.map((tk) => {
                const def = VAULT_TAG_MAP.get(tk);
                if (!def) return null;
                return (
                  <span
                    key={tk}
                    className="vault-tag-badge"
                    style={{ ["--tag-hue" as string]: def.hue } as React.CSSProperties}
                  >
                    {def.label}
                  </span>
                );
              })}
            </div>
          )}
          {run.table ? (
            <div className="table-wrap vault-table-wrap">
              <table className="vault-saved-table">
                <thead>
                  <tr>
                    {run.table.headers.map((h, hi) => (
                      <th key={hi}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {run.table.rows.map((cells, ri) => (
                    <tr key={ri}>
                      {cells.map((cell, ci) => (
                        <td key={ci}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ margin: "0 0 10px", lineHeight: 1.75 }}>{run.text}</p>
          )}
          <div className="vault-card-foot">
            <button type="button" className="btn btn-sm" onClick={() => void openSavedChunk(run.ids, c)}>
              مشاهده در درسنامه
            </button>
            <button
              type="button"
              className={`btn btn-sm vault-tag-trigger ${pickerOpen ? "is-open" : ""}`}
              aria-expanded={pickerOpen}
              onClick={() => setOpenTagPickerKey(pickerOpen ? null : run.key)}
            >
              <Icon name="tag" className="ico-slot-xs" />
              <span>{tags.length ? "برچسب‌ها" : "برچسب"}</span>
            </button>
          </div>
          {pickerOpen && (
            <div className="vault-tag-picker" role="group" aria-label="انتخاب برچسب نکته">
              {VAULT_TAGS.map((tg) => {
                const active = tags.includes(tg.key);
                return (
                  <button
                    key={tg.key}
                    type="button"
                    className={`vault-tag-pill ${active ? "is-active" : ""}`}
                    style={{ ["--tag-hue" as string]: tg.hue } as React.CSSProperties}
                    aria-pressed={active}
                    onClick={() => toggleRunTag(run, tg.key)}
                  >
                    {active && <Icon name="check" className="ico-slot-xs" />}
                    <span>{tg.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };
  const renderQuestionCard = (q: SavedQuestion, showGroupHeader: boolean, groupCount?: number) => {
    const revealed = state.revealedSavedQs.has(q.q_id);
    const chId = q.chapterId || q.chapter_id || "";
    const groupTitle = getQuestionGroupTitle(q);
    return (
      <div key={q.q_id}>
        {showGroupHeader && (
          <div className="vault-group-head">
            <span>{groupTitle}</span>
            {typeof groupCount === "number" && <span className="vault-group-count">{groupCount}</span>}
          </div>
        )}
        <div className="card saved-q-card" style={{ padding: 14 }}>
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
                  background: revealed && idx === q.correct_index ? "var(--ok-soft)" : "var(--bg-elev)",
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
                  const hint = buildQuestionJumpHint(q as unknown as Partial<Question>);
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
              html={renderRichExplanation(q.explanation_fa || q.explanation_core || "", q as unknown as Partial<Question>)}
            />
          )}
        </div>
      </div>
    );
  };

  const chunkGroupCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of activeChunkList) {
      const k = getChunkGroupTitle(c.first);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [activeChunkList]);

  const qGroupCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of savedQs) {
      const k = getQuestionGroupTitle(q);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [savedQs]);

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
        <div className="vault-header-actions">
          {activeCount > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-primary vault-review-btn"
              onClick={() => setReviewOpen(true)}
            >
              <Icon name="cards" className="ico-slot-xs" />
              <span>مرور کارتی</span>
            </button>
          )}
          {(lessonChunks.length > 0 || mdChunks.length > 0 || savedQs.length > 0) && (
            <>
              <button type="button" className="btn btn-sm" onClick={handlePrintPdf}>
                <Icon name="printer" className="ico-slot-xs" />
                <span>چاپ / PDF</span>
              </button>
              <button type="button" className="btn btn-sm" onClick={exportMarkdown}>
                خروجی MD
              </button>
            </>
          )}
          <div className="segmented-ctrl" role="tablist" aria-label="بخش‌های Bank">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "chunks"}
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
              role="tab"
              aria-selected={tab === "practice"}
              className={`seg-btn ${tab === "practice" ? "active" : ""}`}
              dir="ltr"
              onClick={() => {
                state.savedTab = "practice";
                forceTick((n) => n + 1);
              }}
            >
              M.D
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "questions"}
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

      <div className="vault-filter-bar">
        <input
          className="search-input vault-filter-search"
          placeholder="جستجو در ذخیره‌ها..."
          value={state.savedSearch}
          onChange={(e) => {
            state.savedSearch = e.target.value;
            forceTick((n) => n + 1);
          }}
        />
        <div className="vault-filter-selects">
          <select
            className="search-input"
            aria-label={tab === "practice" ? "فیلتر منبع" : "فیلتر درس"}
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
          >
            <option value="all">{tab === "practice" ? "همه منابع" : "همه دروس"}</option>
            {tab === "practice"
              ? PRACTICE_RESOURCES.map((b) => (
                  <option key={b.id} value={`book:${b.id}`}>
                    {b.titleFa}
                  </option>
                ))
              : AVAILABLE_COURSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.titleFa}
                  </option>
                ))}
          </select>
          <select
            className="search-input"
            aria-label="مرتب‌سازی"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "newest" | "oldest" | "course")}
          >
            <option value="course">بر اساس درس</option>
            <option value="newest">جدیدترین</option>
            <option value="oldest">قدیمی‌ترین</option>
          </select>
        </div>
      </div>

      {tab !== "questions" && (
        <div className="vault-tag-filter-strip" role="group" aria-label="فیلتر برچسب‌های بالینی">
          <button
            type="button"
            className={`vault-tag-chip ${tagFilter === "all" ? "is-active" : ""}`}
            onClick={() => setTagFilter("all")}
          >
            همه
          </button>
          {VAULT_TAGS.map((tg) => (
            <button
              key={tg.key}
              type="button"
              className={`vault-tag-chip ${tagFilter === tg.key ? "is-active" : ""}`}
              style={{ ["--tag-hue" as string]: tg.hue } as React.CSSProperties}
              onClick={() => setTagFilter(tagFilter === tg.key ? "all" : tg.key)}
            >
              <span className="vault-tag-dot" aria-hidden="true" />
              <span>{tg.label}</span>
              {tagCounts[tg.key] > 0 && (
                <span className="vault-tag-cnt tabular">{enDigitsToFa(tagCounts[tg.key])}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {activeCount === 0 ? (
        <div className="card empty-state" style={{ padding: 32 }}>
          <Icon name="emptySavedScene" className="empty-scene-svg" />
          <div style={{ marginTop: 10 }}>
            {tab === "questions"
              ? "هنوز تستی ذخیره نکرده‌اید."
              : tab === "practice"
                ? "هنوز نکته‌ای از بخش M.D ذخیره نکرده‌اید."
                : "هنوز نکته‌ای ذخیره نکرده‌اید."}
          </div>
        </div>
      ) : shouldVirtualize ? (
        <div ref={listParentRef} className="virtual-list-viewport">
          <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative", width: "100%" }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const i = vRow.index;
              const isQ = tab === "questions";
              const groupTitle = isQ ? getQuestionGroupTitle(savedQs[i]) : "";
              const prevGroup = i > 0 && isQ ? getQuestionGroupTitle(savedQs[i - 1]) : "";
              const showHead = sortBy === "course" && groupTitle !== prevGroup;
              return (
                <div
                  key={vRow.key}
                  data-index={i}
                  ref={rowVirtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    insetInline: 0,
                    transform: `translateY(${vRow.start}px)`,
                    paddingBottom: 10
                  }}
                >
                  {isQ
                    ? renderQuestionCard(savedQs[i], showHead, qGroupCounts.get(groupTitle))
                    : renderChunkCard(activeChunkList[i], i)}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {tab === "questions"
            ? savedQs.map((q, i) => {
                const groupTitle = getQuestionGroupTitle(q);
                const prevGroup = i > 0 ? getQuestionGroupTitle(savedQs[i - 1]) : "";
                return renderQuestionCard(q, sortBy === "course" && groupTitle !== prevGroup, qGroupCounts.get(groupTitle));
              })
            : activeChunkList.map((run, i) => renderChunkCard(run, i))}
        </div>
      )}
      <VaultReviewModal
        open={reviewOpen}
        mode={tab === "questions" ? "questions" : "chunks"}
        runs={activeChunkList}
        questions={savedQs}
        getChunkGroup={(r) => getChunkGroupTitle(r.first)}
        onToggleTag={toggleRunTag}
        onOpenChunk={(r) => void openSavedChunk(r.ids, r.first)}
        onOpenQuestionLesson={(q) => {
          const chId = q.chapterId || q.chapter_id || "";
          if (!q.courseId || !chId) return;
          const hint = buildQuestionJumpHint(q as unknown as Partial<Question>);
          void openCourseLessonById(q.courseId, chId, q.lessonId || q.lesson_id || "", "comprehensive", 0, hint);
        }}
        onClose={() => setReviewOpen(false)}
      />
    </>
  );
}
