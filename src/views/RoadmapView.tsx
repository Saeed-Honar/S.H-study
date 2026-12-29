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
import { cleanTitle } from "../core/utils";
import { Icon } from "../components/Icon";

export default function RoadmapView() {
  const [, forceTick] = useState(0);
  const bookId = state.activeBookId || "mcgee";
  const meta = getActiveBookMeta(bookId);
  const bookIdx = getActiveBookIndex(bookId);

  useEffect(() => {
    if (!bookIdx) {
      void fetchBookIndex(bookId).then(() => forceTick((n) => n + 1));
    }
  }, [bookId, bookIdx]);

  if (!bookIdx) {
    return <div className="card empty-state" style={{ padding: 32 }}>در حال بارگذاری فهرست...</div>;
  }

  const filter = state.roadmapFilter || "all";
  const parts = bookIdx.parts || [];

  const togglePart = (partId: string) => {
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

      <div className="roadmap-parts-list" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {parts.map((part, pIdx) => {
          const isOpen = state.openParts.has(part.id) || (state.openParts.size === 0 && pIdx === 0);
          const partIcon = bookId === "mcgee" ? PART_WEB_ICONS[part.id] || meta.art : meta.art;
          const accent = getPartAccent(part.id);
          const filteredChapters = (part.chapters || []).filter((ch) => {
            const total = ch.micro_titles?.length || 0;
            const done = (ch.micro_titles || []).filter((m) => state.profile?.completed?.[m.id]).length;
            if (filter === "done") return total > 0 && done >= total;
            if (filter === "todo") return done < total;
            return true;
          });
          if (!filteredChapters.length && filter !== "all") return null;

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
                <span className="chapter-acc-meta">
                  <span className="chapter-acc-pill">
                    <bdi dir="ltr">{filteredChapters.length}</bdi> فصل
                  </span>
                  <Icon name={isOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                </span>
              </button>

              {isOpen && (
                <div className="chapter-acc-body" style={{ display: "block" }}>
                  <div className="chapter-lessons-list">
                    {filteredChapters.map((ch) => {
                      const total = ch.micro_titles?.length || 0;
                      const done = (ch.micro_titles || []).filter((m) => state.profile?.completed?.[m.id]).length;
                      const fullDone = total > 0 && done >= total;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`lesson-row-btn ${fullDone ? "is-done" : ""}`}
                          onClick={() => void openBookChapter(bookId, ch.id, 0, 0, true)}
                        >
                          <span className="lesson-row-idx">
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
