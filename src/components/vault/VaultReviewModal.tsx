import { useEffect, useMemo, useRef, useState } from "react";
import type { Question, SavedQuestion, VaultTagKey } from "../../types";
import type { ChunkRun } from "../../core/vaultRuns";
import { OPT_KEYS_FA } from "../../core/constants";
import { renderRichExplanation } from "../../core/markdown";
import { VAULT_TAGS, VAULT_TAG_MAP, getRunTags } from "../../core/vaultTags";
import { cleanTitle, enDigitsToFa } from "../../core/utils";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Icon } from "../Icon";
import { MarkdownHtml } from "../MarkdownHtml";

interface VaultReviewModalProps {
  open: boolean;
  mode: "chunks" | "questions";
  runs: ChunkRun[];
  questions: SavedQuestion[];
  getChunkGroup: (run: ChunkRun) => string;
  onToggleTag: (run: ChunkRun, tag: VaultTagKey) => void;
  onOpenChunk: (run: ChunkRun) => void;
  onOpenQuestionLesson: (q: SavedQuestion) => void;
  onClose: () => void;
}

export function VaultReviewModal({
  open,
  mode,
  runs,
  questions,
  getChunkGroup,
  onToggleTag,
  onOpenChunk,
  onOpenQuestionLesson,
  onClose
}: VaultReviewModalProps) {
  const [shuffled, setShuffled] = useState(false);
  const [orderSeed, setOrderSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<"" | "next" | "prev">("");
  const [revealed, setRevealed] = useState(false);
  const [pickedOpt, setPickedOpt] = useState<number | null>(null);
  const [reviewedKeys, setReviewedKeys] = useState<Set<string>>(new Set());
  const [finished, setFinished] = useState(false);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const modalRef = useModalA11y(open, onClose);

  const deckKeys = useMemo(() => {
    const base = mode === "questions" ? questions.map((_, i) => i) : runs.map((_, i) => i);
    if (!shuffled) return base;
    const copy = [...base];
    let s = (orderSeed + 1) * 9301 + 49297;
    for (let i = copy.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = s % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [mode, runs.length, questions.length, shuffled, orderSeed]);

  useEffect(() => {
    if (open) {
      setIndex(0);
      setRevealed(false);
      setPickedOpt(null);
      setFinished(false);
      setReviewedKeys(new Set());
      setSlideDir("");
    }
  }, [open, mode]);

  const total = deckKeys.length;
  const safeIdx = Math.max(0, Math.min(index, Math.max(0, total - 1)));
  const mappedIdx = deckKeys[safeIdx] ?? 0;
  const activeRun = mode === "chunks" ? runs[mappedIdx] : undefined;
  const activeQ = mode === "questions" ? questions[mappedIdx] : undefined;
  const activeKey = mode === "questions" ? activeQ?.q_id || "" : activeRun?.key || "";

  const goStep = (delta: number) => {
    if (total === 0) return;
    if (delta > 0 && safeIdx >= total - 1) {
      setFinished(true);
      return;
    }
    const next = Math.max(0, Math.min(total - 1, safeIdx + delta));
    if (next === safeIdx) return;
    setSlideDir(delta > 0 ? "next" : "prev");
    setIndex(next);
    setRevealed(false);
    setPickedOpt(null);
  };

  const markReviewedAndNext = () => {
    if (activeKey) {
      setReviewedKeys((prev) => {
        const next = new Set(prev);
        next.add(activeKey);
        return next;
      });
    }
    goStep(1);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (!finished) goStep(1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (finished) {
          setFinished(false);
        } else {
          goStep(-1);
        }
      } else if (e.key === " " && !finished) {
        e.preventDefault();
        setRevealed((r) => !r);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finished, safeIdx, total]);

  if (!open || total === 0) return null;

  const pct = finished ? 100 : Math.round(((safeIdx + 1) / total) * 100);
  const runTags = activeRun ? getRunTags(activeRun) : [];

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open vault-review-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="حالت مرور کارتی Bank"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="vault-review-shell">
        <div className="vault-review-head">
          <div className="vault-review-head-start">
            <span className="vault-review-badge">
              <Icon name="cards" className="ico-slot-xs" />
              <span>مرور کارتی</span>
            </span>
            <span className="vault-review-counter tabular">
              {enDigitsToFa(`${safeIdx + 1} از ${total}`)}
            </span>
            {reviewedKeys.size > 0 && (
              <span className="vault-review-done-pill tabular">
                {enDigitsToFa(reviewedKeys.size)} مرور شد
              </span>
            )}
          </div>
          <div className="vault-review-head-actions">
            <button
              type="button"
              className={`btn btn-sm ${shuffled ? "btn-primary" : ""}`}
              title="ترتیب تصادفی"
              onClick={() => {
                setShuffled((s) => !s);
                setOrderSeed((n) => n + 1);
                setIndex(0);
                setFinished(false);
                setRevealed(false);
                setPickedOpt(null);
              }}
            >
              <Icon name="shuffle" className="ico-slot-xs" />
              <span>تصادفی</span>
            </button>
            <button type="button" className="icon-btn" aria-label="بستن مرور کارتی" onClick={onClose}>
              <Icon name="close" className="ico-slot-sm" />
            </button>
          </div>
        </div>

        <div className="vault-review-progress" aria-hidden="true">
          <div
            className="vault-review-progress-fill"
            style={{ transform: `scaleX(${Math.max(0.02, pct / 100).toFixed(4)})` }}
          />
        </div>

        {finished ? (
          <div className="vault-review-finish">
            <div className="vault-review-finish-ico">
              <Icon name="checkCircle" className="ico-slot" />
            </div>
            <h3>مرور دسته به پایان رسید</h3>
            <p>
              از {enDigitsToFa(total)} کارت، {enDigitsToFa(reviewedKeys.size || total)} مورد را مرور کردید.
            </p>
            <div className="vault-review-finish-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setIndex(0);
                  setFinished(false);
                  setRevealed(false);
                  setPickedOpt(null);
                  setReviewedKeys(new Set());
                }}
              >
                مرور مجدد
              </button>
              <button type="button" className="btn" onClick={onClose}>
                بازگشت به Bank
              </button>
            </div>
          </div>
        ) : (
          <div
            key={`${activeKey}_${safeIdx}`}
            className={`vault-review-card ${slideDir === "next" ? "slide-next" : slideDir === "prev" ? "slide-prev" : ""}`}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchEnd={(e) => {
              const start = touchRef.current;
              touchRef.current = null;
              if (!start || !e.changedTouches.length) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                if (dx > 0) goStep(1);
                else goStep(-1);
              }
            }}
          >
            {mode === "chunks" && activeRun && (
              <>
                <div className="vault-review-crumb">
                  <strong>{getChunkGroup(activeRun)}</strong>
                  {activeRun.first.chapterTitle && (
                    <span> · {cleanTitle(activeRun.first.chapterTitle)}</span>
                  )}
                  {activeRun.first.microTitle && (
                    <span> · {cleanTitle(activeRun.first.microTitle)}</span>
                  )}
                </div>

                {activeRun.first.heading && (
                  <div className="vault-review-heading">{cleanTitle(activeRun.first.heading)}</div>
                )}

                <div className="vault-review-body">
                  {activeRun.table ? (
                    <div className="table-wrap vault-table-wrap">
                      <table className="vault-saved-table">
                        <thead>
                          <tr>
                            {activeRun.table.headers.map((h, hi) => (
                              <th key={hi}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {activeRun.table.rows.map((cells, ri) => (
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
                    <p className="vault-review-text">{activeRun.text}</p>
                  )}
                </div>

                <div className="vault-review-tag-row">
                  {VAULT_TAGS.map((tg) => {
                    const active = runTags.includes(tg.key);
                    return (
                      <button
                        key={tg.key}
                        type="button"
                        className={`vault-tag-pill ${active ? "is-active" : ""}`}
                        style={{ ["--tag-hue" as string]: tg.hue } as React.CSSProperties}
                        onClick={() => onToggleTag(activeRun, tg.key)}
                      >
                        {tg.label}
                      </button>
                    );
                  })}
                </div>

                <div className="vault-review-extra">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenChunk(activeRun);
                    }}
                  >
                    مشاهده در درسنامه
                  </button>
                </div>
              </>
            )}

            {mode === "questions" && activeQ && (
              <>
                <div className="vault-review-crumb">
                  <strong>{activeQ.courseTitle || activeQ.courseId}</strong>
                  {activeQ.exam_label && <span> · {activeQ.exam_label}</span>}
                </div>
                <p className="vault-review-qstem">{activeQ.stem}</p>
                <div className="vault-review-qopts">
                  {(activeQ.options || []).map((opt, oi) => {
                    const isCorrect = oi === activeQ.correct_index;
                    const isPicked = pickedOpt === oi;
                    const showState = revealed || pickedOpt !== null;
                    const cls = showState
                      ? isCorrect
                        ? "is-ok"
                        : isPicked
                          ? "is-bad"
                          : ""
                      : "";
                    return (
                      <button
                        key={oi}
                        type="button"
                        className={`vault-review-opt ${cls}`}
                        onClick={() => {
                          setPickedOpt(oi);
                          setRevealed(true);
                        }}
                      >
                        <span className="vault-review-opt-key">{OPT_KEYS_FA[oi] || oi + 1}</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="vault-review-extra">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setRevealed((r) => !r)}
                  >
                    {revealed ? "پنهان کردن پاسخنامه" : "نمایش پاسخنامه"}
                  </button>
                  {(activeQ.chapterId || activeQ.chapter_id) && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        onClose();
                        onOpenQuestionLesson(activeQ);
                      }}
                    >
                      مشاهده در درسنامه
                    </button>
                  )}
                </div>
                {revealed && (
                  <div className="vault-review-exp">
                    <MarkdownHtml
                      className="quiz-exp-content"
                      html={renderRichExplanation(
                        activeQ.explanation_fa || activeQ.explanation_core || "",
                        activeQ as unknown as Partial<Question>
                      )}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {!finished && (
          <div className="vault-review-foot">
            <button
              type="button"
              className="btn"
              disabled={safeIdx === 0}
              onClick={() => goStep(-1)}
            >
              قبلی
            </button>
            <button
              type="button"
              className="btn btn-primary vault-review-ok-btn"
              onClick={markReviewedAndNext}
            >
              <Icon name="check" className="ico-slot-xs" />
              <span>{safeIdx >= total - 1 ? "پایان مرور" : "مرور شد · بعدی"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export { VAULT_TAG_MAP };
