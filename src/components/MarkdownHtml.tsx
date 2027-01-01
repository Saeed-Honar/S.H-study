import { type MouseEvent, type TouchEvent, useRef } from "react";
import { modalState, notify } from "../core/store";

export interface ChunkHighlightMeta {
  tableHeaders?: string[];
  tableCells?: string[];
}

interface MarkdownHtmlProps {
  html: string;
  className?: string;
  onChunkDoubleClick?: (chunkId: string, chunkText: string, el: HTMLElement, meta?: ChunkHighlightMeta) => void;
}

function parseJsonStringArray(raw?: string): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
      return parsed;
    }
  } catch {
    /* ignore malformed attribute */
  }
  return undefined;
}

export function MarkdownHtml({ html, className = "", onChunkDoubleClick }: MarkdownHtmlProps) {
  const touchDownRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTapRef = useRef<{ cid: string; x: number; y: number; t: number } | null>(null);
  const lastToggleAtRef = useRef(0);

  const triggerChunkToggle = (chunk: HTMLElement) => {
    if (!onChunkDoubleClick) return;
    const now = Date.now();
    // Prevent double-firing when mobile browsers emit both touch double-tap and dblclick
    if (now - lastToggleAtRef.current < 420) return;
    const cid = chunk.dataset.chunkId || "";
    const text = chunk.dataset.chunkText || chunk.textContent || "";
    if (cid && text.trim()) {
      lastToggleAtRef.current = now;
      const tableHeaders = parseJsonStringArray(chunk.dataset.rowHeaders);
      const tableCells = parseJsonStringArray(chunk.dataset.rowCells);
      const meta =
        tableHeaders && tableCells && tableHeaders.length > 0 && tableHeaders.length === tableCells.length
          ? { tableHeaders, tableCells }
          : undefined;
      onChunkDoubleClick(cid, text.trim(), chunk, meta);
    }
  };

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
    triggerChunkToggle(chunk);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!onChunkDoubleClick || e.touches.length !== 1) {
      touchDownRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchDownRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const down = touchDownRef.current;
    if (!down) return;
    if (e.touches.length !== 1) {
      touchDownRef.current = null;
      lastTapRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (Math.hypot(t.clientX - down.x, t.clientY - down.y) > 18) {
      touchDownRef.current = null;
      lastTapRef.current = null;
    }
  };

  const handleTouchCancel = () => {
    touchDownRef.current = null;
    lastTapRef.current = null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (!onChunkDoubleClick || !touchDownRef.current || e.changedTouches.length !== 1) return;
    const down = touchDownRef.current;
    touchDownRef.current = null;
    const touch = e.changedTouches[0];
    const now = Date.now();
    // Ignore scrolls, swipes, and long presses (slightly relaxed for iOS Safari/Chrome taps)
    if (now - down.t > 320 || Math.hypot(touch.clientX - down.x, touch.clientY - down.y) > 18) {
      lastTapRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-zoom], a, button")) return;
    const chunk = target?.closest(".info-chunk[data-chunk-id]") as HTMLElement | null;
    if (!chunk) {
      lastTapRef.current = null;
      return;
    }
    const cid = chunk.dataset.chunkId || "";
    const prev = lastTapRef.current;
    if (
      prev &&
      prev.cid === cid &&
      now - prev.t <= 420 &&
      Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) <= 32
    ) {
      lastTapRef.current = null;
      triggerChunkToggle(chunk);
    } else {
      lastTapRef.current = { cid, x: touch.clientX, y: touch.clientY, t: now };
    }
  };

  return (
    <div
      className={className}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
