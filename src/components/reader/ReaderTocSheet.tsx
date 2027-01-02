import { useEffect } from "react";
import { cleanTitle, enDigitsToFa } from "../../core/utils";
import { Icon } from "../Icon";

export interface TocHeadingItem {
  id: string;
  level: 2 | 3 | 4;
  text: string;
  slideIdx: number;
}

export function extractLessonToc(slides: string[], fullMarkdown: string, showFull: boolean): TocHeadingItem[] {
  const out: TocHeadingItem[] = [];
  const parseChunk = (md: string, slideIdx: number) => {
    const lines = String(md || "").split(/\r?\n/);
    let inFence = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = line.match(/^(#{2,4})\s+(.+?)\s*#*$/);
      if (!m) continue;
      const level = Math.min(4, Math.max(2, m[1].length)) as 2 | 3 | 4;
      const text = cleanTitle(
        m[2]
          .replace(/\*\*(.+?)\*\*/g, "$1")
          .replace(/`([^`]+)`/g, "$1")
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      );
      if (!text || text.length < 2) continue;
      out.push({
        id: `toc_${slideIdx}_${out.length}`,
        level,
        text,
        slideIdx
      });
    }
  };

  if (showFull) {
    parseChunk(fullMarkdown, 0);
  } else {
    slides.forEach((s, idx) => parseChunk(s, idx));
  }
  return out;
}

interface ReaderTocSheetProps {
  open: boolean;
  items: TocHeadingItem[];
  currentSlideIdx: number;
  showFull: boolean;
  lessonTitle: string;
  onClose: () => void;
  onJump: (item: TocHeadingItem) => void;
}

export function ReaderTocSheet({
  open,
  items,
  currentSlideIdx,
  showFull,
  lessonTitle,
  onClose,
  onJump
}: ReaderTocSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="reader-toc-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="فهرست سرفصل‌های این مبحث"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="reader-toc-sheet">
        <div className="reader-toc-head">
          <div className="reader-toc-head-copy">
            <span className="reader-toc-kicker">فهرست سریع سرفصل‌ها</span>
            <h3 className="reader-toc-title">{cleanTitle(lessonTitle)}</h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="بستن فهرست سرفصل‌ها"
            onClick={onClose}
          >
            <Icon name="close" className="ico-slot-sm" />
          </button>
        </div>

        <div className="reader-toc-list">
          {items.length === 0 ? (
            <div className="reader-toc-empty">در این مبحث سرفصل جداگانه‌ای ثبت نشده است.</div>
          ) : (
            items.map((item) => {
              const isCurrentSlide = !showFull && item.slideIdx === currentSlideIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`reader-toc-item lvl-${item.level} ${isCurrentSlide ? "is-here" : ""}`}
                  onClick={() => {
                    onJump(item);
                    onClose();
                  }}
                >
                  <span className="reader-toc-bullet" aria-hidden="true" />
                  <span className="reader-toc-text">{item.text}</span>
                  {!showFull && (
                    <span className="reader-toc-slide tabular">
                      ص {enDigitsToFa(item.slideIdx + 1)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
