import { useState } from "react";
import { toFaDigits } from "../core/quizLogic";

export interface QChartBarItem {
  id: string;
  num: number;
  title: string;
  count: number;
  answered: number;
}

interface QChartBarSvgProps {
  items: QChartBarItem[];
  selectedId: string | null;
  isChapterScope: boolean;
  onSelect: (id: string) => void;
}

export function QChartBarSvg({
  items,
  selectedId,
  isChapterScope,
  onSelect
}: QChartBarSvgProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (items.length === 0) return null;

  const width = 460;
  const height = 176;
  const padTop = 14;
  const padBottom = 26;
  const padLeft = 32;
  const padRight = 10;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const rawMax = Math.max(1, ...items.map((it) => it.count));
  const yMax = Math.max(2, Math.ceil(rawMax / 2) * 2);
  const yTicks = [0, Math.round(yMax / 2), yMax];

  const slotW = plotW / items.length;
  const barW = Math.min(36, Math.max(14, slotW * 0.62));

  const activeTipItem =
    items.find((it) => it.id === (hoveredId || selectedId)) || null;

  return (
    <div className="qchart-svg-wrap">
      <svg
        className="qchart-svg-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={isChapterScope ? "نمودار ستونی پرتست‌ترین مباحث" : "نمودار ستونی پرتست‌ترین فصل‌ها"}
      >
        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / yMax) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--border)"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="var(--text-muted)"
              >
                {toFaDigits(tick)}
              </text>
            </g>
          );
        })}

        {items.map((col, idx) => {
          const barH = Math.max(4, (col.count / yMax) * plotH);
          const x = padLeft + idx * slotW + (slotW - barW) / 2;
          const y = padTop + plotH - barH;
          const isSelected = selectedId === col.id;
          const isDone = col.count > 0 && col.answered >= col.count;
          const fill = isSelected
            ? "var(--ochre)"
            : isDone
              ? "var(--ok)"
              : "var(--accent)";
          const dimmed = Boolean(selectedId && !isSelected);
          const labelX = x + barW / 2;
          const itemName = `${isChapterScope ? "مبحث" : "فصل"} ${toFaDigits(col.num)}: ${col.title}`;

          return (
            <g
              key={col.id}
              className="qchart-svg-bar-group"
              role="button"
              tabIndex={0}
              aria-label={`${itemName} — ${toFaDigits(col.count)} تست`}
              aria-pressed={isSelected}
              onClick={() => onSelect(col.id)}
              onMouseEnter={() => setHoveredId(col.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === col.id ? null : prev))}
              onFocus={() => setHoveredId(col.id)}
              onBlur={() => setHoveredId((prev) => (prev === col.id ? null : prev))}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(col.id);
                }
              }}
            >
              <rect
                className="qchart-svg-bar"
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="5"
                ry="5"
                fill={fill}
                fillOpacity={dimmed ? 0.48 : 0.92}
              />
              {col.answered > 0 && col.answered < col.count && (
                <rect
                  x={x}
                  y={padTop + plotH - Math.max(3, (col.answered / yMax) * plotH)}
                  width={barW}
                  height={Math.max(3, (col.answered / yMax) * plotH)}
                  rx="3"
                  ry="3"
                  fill="var(--ok)"
                  fillOpacity="0.88"
                  pointerEvents="none"
                />
              )}
              <text
                x={labelX}
                y={height - 8}
                textAnchor="middle"
                fontSize="11"
                fontWeight={isSelected ? "700" : "500"}
                fill={isSelected ? "var(--text-bright)" : "var(--text-muted)"}
              >
                {toFaDigits(col.num)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="qchart-svg-tooltip" dir="rtl" aria-live="polite">
        {activeTipItem ? (
          <>
            <strong>
              {isChapterScope ? "مبحث" : "فصل"} {toFaDigits(activeTipItem.num)}: {activeTipItem.title}
            </strong>
            <span className="qchart-svg-tooltip-meta">
              {toFaDigits(activeTipItem.count)} تست · پاسخ {toFaDigits(activeTipItem.answered)}
            </span>
          </>
        ) : (
          <span className="qchart-svg-tooltip-meta">
            برای مشاهده جزئیات، روی هر ستون بزنید
          </span>
        )}
      </div>
    </div>
  );
}
