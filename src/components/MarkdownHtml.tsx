import type { MouseEvent } from "react";
import { modalState, notify } from "../core/store";

interface MarkdownHtmlProps {
  html: string;
  className?: string;
  onChunkDoubleClick?: (chunkId: string, chunkText: string, el: HTMLElement) => void;
}

export function MarkdownHtml({ html, className = "", onChunkDoubleClick }: MarkdownHtmlProps) {
  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const zoomImg = target.closest("[data-zoom]") as HTMLImageElement | null;
    if (zoomImg) {
      const src = zoomImg.getAttribute("data-zoom") || zoomImg.getAttribute("src");
      if (src) {
        modalState.lightboxSrc = src;
        modalState.lightboxAlt = zoomImg.getAttribute("alt") || "";
        notify();
      }
    }
  };

  const handleDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!onChunkDoubleClick) return;
    const target = e.target as HTMLElement | null;
    const chunk = target?.closest(".info-chunk[data-chunk-id]") as HTMLElement | null;
    if (!chunk) return;
    const cid = chunk.dataset.chunkId || "";
    const text = chunk.dataset.chunkText || chunk.textContent || "";
    if (cid && text.trim()) onChunkDoubleClick(cid, text.trim(), chunk);
  };

  return (
    <div
      className={className}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
