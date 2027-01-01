import { toFaDigits } from "../core/quizLogic";

interface AmorphousNodeProps {
  seedIdx: number;
  imgSrc: string;
  accentColor: string;
  stateCls: "untouched" | "current" | "done";
  chapterNum?: number;
}

// Lightweight organic border-radius silhouettes matching the original 6 pebble paths
// (zero inline SVG/clipPath/defs per chapter row).
const ORGANIC_RADII = [
  "54% 46% 42% 58% / 48% 43% 57% 52%",
  "46% 54% 52% 48% / 44% 55% 45% 56%",
  "58% 42% 47% 53% / 52% 44% 56% 48%",
  "49% 51% 45% 55% / 55% 46% 54% 45%",
  "52% 48% 57% 43% / 46% 52% 48% 54%",
  "45% 55% 49% 51% / 53% 47% 53% 47%"
] as const;

export function AmorphousNode({
  seedIdx,
  imgSrc,
  accentColor,
  stateCls,
  chapterNum
}: AmorphousNodeProps) {
  const radius = ORGANIC_RADII[Math.abs(seedIdx) % ORGANIC_RADII.length];
  const borderCol =
    stateCls === "done"
      ? "var(--ok)"
      : stateCls === "current"
        ? accentColor || "var(--accent)"
        : "var(--border-strong)";

  return (
    <span className={`amorphous-wrap is-${stateCls}`}>
      <span
        className="amorphous-blob"
        style={{
          borderRadius: radius,
          borderColor: borderCol,
          borderWidth: stateCls === "untouched" ? 1.5 : 2
        }}
        aria-hidden="true"
      >
        <img
          src={imgSrc}
          alt=""
          className="amorphous-blob-img"
          loading="lazy"
          decoding="async"
          style={{ opacity: stateCls === "untouched" ? 0.86 : 1 }}
        />
      </span>
      {stateCls === "done" ? (
        <span className="amo-seal is-done" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none">
            <path
              d="m3.5 8.2 3 3 6-6.2"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      ) : typeof chapterNum === "number" ? (
        <span className={`amo-seal ${stateCls === "current" ? "is-current" : ""}`} aria-hidden="true">
          <bdi dir="ltr">{chapterNum}</bdi>
        </span>
      ) : null}
    </span>
  );
}

interface ProgressCylinderProps {
  total: number;
  done: number;
  accentColor: string;
  unitLabel?: string;
  compactLabel?: boolean;
}

/**
 * Pure CSS graduated glass cylinder progress indicator (replaces per-chapter SVG defs/clipPath/linearGradient).
 */
export function ProgressCylinder({
  total,
  done,
  accentColor,
  unitLabel = "مبحث",
  compactLabel = true
}: ProgressCylinderProps) {
  const safeTotal = Math.max(1, Number(total) || 1);
  const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
  const ratio = safeDone / safeTotal;
  const fullDone = safeDone > 0 && safeDone >= safeTotal;
  const isStarted = safeDone > 0 && !fullDone;
  const ariaLabel = `پیشرفت: ${toFaDigits(safeDone)} از ${toFaDigits(safeTotal)} ${unitLabel}`;
  const shortTag = `${safeDone}/${safeTotal}`;
  const fillBg = fullDone ? "var(--ok)" : accentColor || "var(--accent)";

  return (
    <div
      className={`water-cyl-wrap ${fullDone ? "is-done" : isStarted ? "is-started" : "is-empty"}`}
      title={ariaLabel}
      role="img"
      aria-label={ariaLabel}
    >
      <span className="water-cyl-css" aria-hidden="true">
        <span className="water-cyl-cap" />
        <span
          className="water-cyl-tube"
          style={
            fullDone
              ? { borderColor: "var(--ok)" }
              : isStarted
                ? { borderColor: accentColor || "var(--accent)" }
                : undefined
          }
        >
          {ratio > 0 && (
            <span
              className="water-cyl-liquid"
              style={{
                background: fillBg,
                transform: `scaleY(${Math.max(0.06, ratio).toFixed(3)})`
              }}
            />
          )}
          <span className="water-cyl-ticks" />
          <span className="water-cyl-sheen" />
        </span>
        <span className="water-cyl-base" />
      </span>
      {compactLabel && isStarted && (
        <span className="cyl-count-tag" aria-hidden="true">
          <bdi dir="ltr">{shortTag}</bdi>
        </span>
      )}
    </div>
  );
}

interface MiniColumnStripProps {
  done: number;
  total: number;
  accentColor: string;
}

/**
 * Compact 8-column progress equalizer shown subtly on course subject cards when started.
 */
export function MiniColumnStrip({ done, total, accentColor }: MiniColumnStripProps) {
  if (!total || done <= 0) return null;
  const cols = 8;
  const ratio = Math.max(0, Math.min(1, done / total));
  const filledExact = ratio * cols;
  const fullDone = done >= total;

  return (
    <span className="mini-col-strip" aria-hidden="true">
      {Array.from({ length: cols }, (_, i) => {
        const fillPct = Math.max(0, Math.min(1, filledExact - i)) * 100;
        const barH = 6 + ((i % 3) * 2);
        return (
          <span key={i} className="mini-col-slot" style={{ height: barH }}>
            <span
              className="mini-col-fill"
              style={{
                height: "100%",
                transformOrigin: "center bottom",
                transform: `scaleY(${(fillPct / 100).toFixed(3)})`,
                background: fullDone ? "var(--ok)" : accentColor || "var(--accent)"
              }}
            />
          </span>
        );
      })}
    </span>
  );
}
