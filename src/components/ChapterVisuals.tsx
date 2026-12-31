import { useId } from "react";
import { AMORPHOUS_PATHS } from "../core/icons";
import { toFaDigits } from "../core/quizLogic";

interface AmorphousNodeProps {
  seedIdx: number;
  imgSrc: string;
  accentColor: string;
  stateCls: "untouched" | "current" | "done";
  chapterNum?: number;
}

export function AmorphousNode({
  seedIdx,
  imgSrc,
  accentColor,
  stateCls,
  chapterNum
}: AmorphousNodeProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const d = AMORPHOUS_PATHS[Math.abs(seedIdx) % AMORPHOUS_PATHS.length];
  const clipId = `amoClip_${safeId}`;

  const strokeCol =
    stateCls === "done"
      ? "var(--ok)"
      : stateCls === "current"
        ? accentColor || "var(--accent)"
        : "var(--border-strong)";
  const fillCol =
    stateCls === "done"
      ? "var(--ok-soft)"
      : stateCls === "current"
        ? `color-mix(in oklch, ${accentColor || "var(--accent)"} 14%, var(--card))`
        : "var(--bg-elev)";
  const sw = stateCls === "current" || stateCls === "done" ? 2.4 : 1.7;

  return (
    <span className={`amorphous-wrap is-${stateCls}`}>
      <svg className="amorphous-svg" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <path d={d} />
          </clipPath>
        </defs>
        <path d={d} fill={fillCol} stroke={strokeCol} strokeWidth={sw} />
        <image
          href={imgSrc}
          x="14"
          y="14"
          width="72"
          height="72"
          preserveAspectRatio="xMidYMid slice"
          clipPath={`url(#${clipId})`}
          opacity={stateCls === "untouched" ? 0.82 : 1}
        />
        <path d={d} fill="none" stroke={strokeCol} strokeWidth={sw} />
      </svg>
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
 * Upgraded vertical graduated glass cylinder progress indicator.
 * Shows smooth OKLCH liquid column, calibrated ticks, meniscus sheen, and crisp count tag.
 */
export function ProgressCylinder({
  total,
  done,
  accentColor,
  unitLabel = "مبحث",
  compactLabel = true
}: ProgressCylinderProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeTotal = Math.max(1, Number(total) || 1);
  const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
  const ratio = safeDone / safeTotal;
  const fullDone = safeDone > 0 && safeDone >= safeTotal;
  const isStarted = safeDone > 0 && !fullDone;

  const tubeTop = 8;
  const tubeHeight = 62;
  const tubeBottom = tubeTop + tubeHeight;
  const waterH = ratio > 0 ? Math.max(4, ratio * tubeHeight) : 0;
  const waterY = tubeBottom - waterH;
  const gradId = `cylWater_${safeId}`;
  const clipId = `cylClip_${safeId}`;

  const topCol = fullDone
    ? "oklch(0.56 0.105 156)"
    : isStarted
      ? accentColor || "var(--accent)"
      : "var(--border-strong)";
  const botCol = fullDone
    ? "oklch(0.36 0.088 156)"
    : isStarted
      ? `color-mix(in oklch, ${accentColor || "var(--accent)"} 76%, oklch(0.24 0.04 250))`
      : "var(--border-strong)";

  const tickCount = Math.min(safeTotal, 10);
  const ticks: Array<{ y: number; major: boolean }> = [];
  for (let k = 1; k < tickCount; k += 1) {
    ticks.push({
      y: tubeBottom - (k / tickCount) * tubeHeight,
      major: tickCount <= 6 || k % 2 === 0
    });
  }

  const ariaLabel = `پیشرفت: ${toFaDigits(safeDone)} از ${toFaDigits(safeTotal)} ${unitLabel}`;
  const shortTag = `${safeDone}/${safeTotal}`;

  return (
    <div
      className={`water-cyl-wrap ${fullDone ? "is-done" : isStarted ? "is-started" : "is-empty"}`}
      title={ariaLabel}
      role="img"
      aria-label={ariaLabel}
    >
      <svg className="water-cyl-svg" viewBox="0 0 44 82" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={topCol} stopOpacity="0.92" />
            <stop offset="100%" stopColor={botCol} stopOpacity="0.98" />
          </linearGradient>
          <clipPath id={clipId}>
            <rect x="11" y={tubeTop} width="22" height={tubeHeight} rx="6" />
          </clipPath>
        </defs>

        {/* Glass cap & rim */}
        <rect
          x="9.5"
          y={tubeTop - 2.5}
          width="25"
          height="4.5"
          rx="2.2"
          fill="var(--card)"
          stroke="var(--border-strong)"
          strokeWidth="1.15"
        />

        {/* Glass body */}
        <rect
          x="11"
          y={tubeTop}
          width="22"
          height={tubeHeight}
          rx="6"
          fill="var(--cyl-glass)"
          stroke={fullDone ? "var(--ok)" : isStarted ? `color-mix(in oklch, ${accentColor || "var(--accent)"} 52%, var(--border-strong))` : "var(--border-strong)"}
          strokeWidth="1.25"
        />

        {/* Liquid column */}
        <g clipPath={`url(#${clipId})`}>
          {ratio > 0 && (
            <>
              <rect
                className="cyl-liquid-rect"
                x="10"
                y={waterY}
                width="24"
                height={waterH + 4}
                fill={`url(#${gradId})`}
              />
              {/* Soft meniscus highlight */}
              <path
                className="cyl-meniscus"
                d={`M11,${waterY.toFixed(1)} Q22,${(waterY + 2.4).toFixed(1)} 33,${waterY.toFixed(1)}`}
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.62"
                strokeWidth="1.3"
              />
            </>
          )}
        </g>

        {/* Calibrated graduation ticks */}
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.major ? 22 : 25.5}
            y1={t.y}
            x2="31"
            y2={t.y}
            stroke={ratio >= (tubeBottom - t.y) / tubeHeight ? "#ffffff" : "var(--text-muted)"}
            strokeOpacity={ratio >= (tubeBottom - t.y) / tubeHeight ? 0.42 : 0.46}
            strokeWidth={t.major ? 1.1 : 0.85}
            strokeLinecap="round"
          />
        ))}

        {/* Vertical specular glass streak */}
        <line
          x1="14.5"
          y1={tubeTop + 5}
          x2="14.5"
          y2={tubeBottom - 5}
          stroke="#ffffff"
          strokeOpacity="0.22"
          strokeWidth="1.35"
          strokeLinecap="round"
        />

        {/* Pedestal base */}
        <rect
          x="8.5"
          y={tubeBottom + 1}
          width="27"
          height="3.5"
          rx="1.75"
          fill="var(--card)"
          stroke="var(--border-strong)"
          strokeWidth="1.1"
        />
      </svg>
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
 * Compact 6-column progress equalizer shown subtly on course subject cards when started.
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
