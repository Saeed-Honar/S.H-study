import { useEffect, useState } from "react";
import { PART_WEB_ICONS } from "../core/constants";
import { getPartAccent } from "../core/icons";
import {
  fetchBookIndex,
  getActiveBookIndex,
  getActiveBookMeta,
  openBookChapter
} from "../core/loader";
import { hooks, state } from "../core/store";
import { cleanTitle, normalizeForMatch } from "../core/utils";
import { Icon } from "../components/Icon";

export default function RoadmapView() {
  const [, forceTick] = useState(0);
  const [chapterQuery, setChapterQuery] = useState("");
  const bookId = state.activeBookId || "mcgee";
  const meta = getActiveBookMeta(bookId);
  const bookIdx = getActiveBookIndex(bookId);

  useEffect(() => {
    if (!bookIdx) {
      void fetchBookIndex(bookId).then(() => forceTick((n) => n + 1));
    }
  }, [bookId, bookIdx]);

  if (!bookIdx) {
    return (
      <div className="scrub-skeleton-page" role="status" aria-label="در حال بارگذاری فهرست">
        <div className="scrub-skeleton sk-title" />
        <div className="scrub-skeleton-card">
          <div className="scrub-skeleton sk-line w-70" />
          <div className="scrub-skeleton sk-line w-90" />
        </div>
        <div className="scrub-skeleton-card">
          <div className="scrub-skeleton sk-line w-60" />
          <div className="scrub-skeleton sk-line w-80" />
        </div>
      </div>
    );
  }

  const filter = state.roadmapFilter || "all";
  const qNorm = normalizeForMatch(chapterQuery);
  const parts = bookIdx.parts || [];

  // Keep all parts collapsed by default when entering a book roadmap.
  if (!state.openPartsInitialized) {
    state.openPartsInitialized = true;
  }

  const togglePart = (partId: string) => {
    state.openPartsInitialized = true;
    if (state.openParts.has(partId)) state.openParts.delete(partId);
    else state.openParts.add(partId);
    forceTick((n) => n + 1);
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
        <button
          type="button"
          className="crumb-btn"
          dir="ltr"
          onClick={() => {
            state.view = "practice";
            hooks.render(true, true);
          }}
        >
          M.D
        </button>
        <span>/</span>
        <span className="crumb-current" dir="ltr">
          {meta.titleFa}
        </span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.view = "practice";
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title" dir="ltr">
            {meta.titleFa}
          </h1>
        </div>
        <div className="segmented-ctrl roadmap-filter-bar" role="group" aria-label="فیلتر فصل‌ها">
          {(
            [
              { k: "all", label: "همه" },
              { k: "todo", label: "خوانده‌نشده" },
              { k: "done", label: "تکمیل‌شده" }
            ] as const
          ).map((f) => (
            <button
              key={f.k}
              type="button"
              className={`seg-btn ${filter === f.k ? "active" : ""}`}
              onClick={() => {
                state.roadmapFilter = f.k;
                forceTick((n) => n + 1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <input
          className="search-input"
          placeholder={`جستجوی فصل در ${meta.titleFa}...`}
          value={chapterQuery}
          onChange={(e) => setChapterQuery(e.target.value)}
        />
      </div>

      <div className="roadmap-parts-list" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {parts.map((part) => {
          const filteredChapters = (part.chapters || []).filter((ch) => {
            if (qNorm) {
              const hay = normalizeForMatch(`${ch.number} ${ch.title_fa || ""} ${ch.title || ""}`);
              if (!hay.includes(qNorm)) return false;
            }
            const total = ch.micro_titles?.length || 0;
            const done = (ch.micro_titles || []).filter((m) => state.profile?.completed?.[m.id]).length;
            if (filter === "done") return total > 0 && done >= total;
            if (filter === "todo") return done < total;
            return true;
          });
          if (!filteredChapters.length && (filter !== "all" || qNorm)) return null;
          const isOpen = qNorm ? true : state.openParts.has(part.id);
          const partIcon = bookId === "mcgee" ? PART_WEB_ICONS[part.id] || meta.art : meta.art;
          const accent = getPartAccent(part.id);

          return (
            <section
              key={part.id}
              className={`chapter-acc-card ${isOpen ? "is-open" : ""}`}
              style={{ borderInlineStart: `3px solid ${accent}` }}
            >
              <button
                type="button"
                className="chapter-acc-head"
                aria-expanded={isOpen}
                onClick={() => togglePart(part.id)}
              >
                <span style={{ width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <img src={partIcon} alt="" width="30" height="30" loading="lazy" />
                </span>
                <span className="chapter-acc-title">{cleanTitle(part.title_fa || part.title)}</span>
                <span className="chapter-acc-meta-end">
                  <span className="chapter-acc-pill">
                    <bdi dir="ltr">{filteredChapters.length}</bdi> فصل
                  </span>
                  <Icon name={isOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                </span>
              </button>

              {isOpen && (
                <div className="chapter-acc-body" style={{ display: "block" }}>
                  <div className="lesson-rows-grid">
                    {filteredChapters.map((ch) => {
                      const total = ch.micro_titles?.length || 0;
                      const done = (ch.micro_titles || []).filter((m) => state.profile?.completed?.[m.id]).length;
                      const fullDone = total > 0 && done >= total;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`lesson-row-btn ${fullDone ? "done" : ""}`}
                          onClick={() => void openBookChapter(bookId, ch.id, 0, 0, true)}
                        >
                          <span className="lesson-row-num">
                            <bdi dir="ltr">{ch.number}</bdi>
                          </span>
                          <span className="lesson-row-title">{cleanTitle(ch.title_fa || ch.title)}</span>
                          <span className="chapter-acc-pill">
                            <bdi dir="ltr">{done}/{total}</bdi>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
