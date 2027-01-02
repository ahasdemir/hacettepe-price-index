import { formatAxisNumber, formatAxisPct, formatNumber } from '../utils/format';

export interface PrintLineSeries {
  id: string;
  label: string;
  color: string;
  strokeWidth?: number;
  dashArray?: string;
  values: Array<number | null>;
}

interface PrintMultiLineChartProps {
  series: PrintLineSeries[];
  labels: string[];
  baseline?: number;
  yAxisFormatter?: (v: number) => string;
  endValueFormatter?: (v: number) => string;
  width?: number;
  height?: number;
  showEndLabels?: boolean;
  ariaLabel: string;
}

function computeNiceTicks(minVal: number, maxVal: number, tickCount = 4): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 100];
  let lo = minVal;
  let hi = maxVal;
  if (lo === hi) {
    lo -= 5;
    hi += 5;
  }
  const rawStep = (hi - lo) / Math.max(1, tickCount);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  const niceNorm =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = niceNorm * magnitude;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    ticks.push(Number(v.toFixed(6)));
    if (ticks.length > 10) break;
  }
  return ticks;
}

function pickTickIndices(count: number, maxLabels = 9): Set<number> {
  const result = new Set<number>();
  if (count <= 0) return result;
  if (count <= maxLabels) {
    for (let i = 0; i < count; i++) result.add(i);
    return result;
  }
  const step = Math.ceil((count - 1) / (maxLabels - 1));
  const lastIdx = count - 1;
  for (let i = 0; i < count; i += step) {
    // Avoid placing a penultimate tick immediately adjacent to the always-shown final label
    if (i < lastIdx && lastIdx - i < Math.max(2, Math.floor(step * 0.6))) {
      continue;
    }
    result.add(i);
  }
  result.add(lastIdx);
  return result;
}

function resolveLabelCollisions(
  items: Array<{ id: string; y: number; text: string; color: string }>,
  minGap: number,
  minY: number,
  maxY: number
) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i].y = sorted[i - 1].y + minGap;
    }
  }
  if (sorted.length > 0 && sorted[sorted.length - 1].y > maxY) {
    const overflow = sorted[sorted.length - 1].y - maxY;
    for (const item of sorted) item.y -= overflow;
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) {
        sorted[i].y = sorted[i + 1].y - minGap;
      }
    }
  }
  for (const item of sorted) {
    if (item.y < minY) item.y = minY;
  }
  return sorted;
}

export function PrintMultiLineChart({
  series,
  labels,
  baseline,
  yAxisFormatter = (v) => formatAxisNumber(v, 0),
  endValueFormatter = (v) => formatNumber(v, 1),
  width = 680,
  height = 178,
  showEndLabels = true,
  ariaLabel,
}: PrintMultiLineChartProps) {
  const allValues: number[] = [];
  for (const s of series) {
    for (const v of s.values) {
      if (v !== null && Number.isFinite(v)) allValues.push(v);
    }
  }
  if (baseline !== undefined && Number.isFinite(baseline)) {
    allValues.push(baseline);
  }
  if (allValues.length === 0 || labels.length === 0) {
    return null;
  }

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const pad = Math.max((rawMax - rawMin) * 0.08, 2);
  const ticks = computeNiceTicks(rawMin - pad * 0.4, rawMax + pad * 0.6, 4);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const ySpan = Math.max(yMax - yMin, 1e-6);

  const marginLeft = 38;
  const marginRight = showEndLabels ? 52 : 12;
  const marginTop = 10;
  const marginBottom = 24;
  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const xFor = (idx: number) =>
    labels.length === 1 ? marginLeft + plotW / 2 : marginLeft + (idx / (labels.length - 1)) * plotW;
  const yFor = (val: number) => marginTop + plotH - ((val - yMin) / ySpan) * plotH;

  const xTickSet = pickTickIndices(labels.length, 9);

  const rawEndLabels: Array<{ id: string; y: number; text: string; color: string }> = [];
  const renderedSeries = series.map((s) => {
    const segments: string[] = [];
    let current = '';
    let lastPoint: { x: number; y: number; val: number } | null = null;

    for (let i = 0; i < s.values.length; i++) {
      const v = s.values[i];
      if (v === null || !Number.isFinite(v)) {
        if (current) {
          segments.push(current);
          current = '';
        }
        continue;
      }
      const x = xFor(i);
      const y = yFor(v);
      current += current ? ` L ${x.toFixed(1)} ${y.toFixed(1)}` : `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      lastPoint = { x, y, val: v };
    }
    if (current) segments.push(current);

    if (showEndLabels && lastPoint) {
      rawEndLabels.push({
        id: s.id,
        y: lastPoint.y,
        text: endValueFormatter(lastPoint.val),
        color: s.color,
      });
    }

    return { series: s, segments, lastPoint };
  });

  const endLabels = showEndLabels
    ? resolveLabelCollisions(rawEndLabels, 11, marginTop + 5, marginTop + plotH - 2)
    : [];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label={ariaLabel}
      className="editorial-svg block h-auto w-full"
    >
      {/* Horizontal grid & Y axis labels */}
      {ticks.map((tick) => {
        const y = yFor(tick);
        return (
          <g key={tick}>
            <line
              x1={marginLeft}
              x2={marginLeft + plotW}
              y1={y}
              y2={y}
              stroke="#E5E1DC"
              strokeWidth={0.75}
            />
            <text
              x={marginLeft - 6}
              y={y + 3}
              textAnchor="end"
              fontSize={8.5}
              fill="#57534E"
              className="tabular-nums"
            >
              {yAxisFormatter(tick)}
            </text>
          </g>
        );
      })}

      {/* Baseline reference line (e.g. 100) */}
      {baseline !== undefined && baseline >= yMin && baseline <= yMax && (
        <line
          x1={marginLeft}
          x2={marginLeft + plotW}
          y1={yFor(baseline)}
          y2={yFor(baseline)}
          stroke="#78716C"
          strokeWidth={0.9}
          strokeDasharray="3 3"
        />
      )}

      {/* X axis baseline & labels */}
      <line
        x1={marginLeft}
        x2={marginLeft + plotW}
        y1={marginTop + plotH}
        y2={marginTop + plotH}
        stroke="#A8A29E"
        strokeWidth={0.9}
      />
      {labels.map((lbl, idx) => {
        if (!xTickSet.has(idx)) return null;
        const x = xFor(idx);
        const anchor = idx === 0 ? 'start' : idx === labels.length - 1 ? 'end' : 'middle';
        return (
          <g key={`${lbl}-${idx}`}>
            <line
              x1={x}
              x2={x}
              y1={marginTop + plotH}
              y2={marginTop + plotH + 3}
              stroke="#A8A29E"
              strokeWidth={0.8}
            />
            <text
              x={x}
              y={marginTop + plotH + 14}
              textAnchor={anchor}
              fontSize={8.5}
              fill="#57534E"
              className="tabular-nums"
            >
              {lbl}
            </text>
          </g>
        );
      })}

      {/* Data lines & end markers */}
      {renderedSeries.map(({ series: s, segments, lastPoint }) => (
        <g key={s.id}>
          {segments.map((d, segIdx) => (
            <path
              key={segIdx}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={s.strokeWidth ?? 1.8}
              strokeDasharray={s.dashArray}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {lastPoint && (
            <circle
              cx={lastPoint.x}
              cy={lastPoint.y}
              r={2.5}
              fill={s.color}
              stroke="#FFFFFF"
              strokeWidth={0.9}
            />
          )}
        </g>
      ))}

      {/* De-collided end-of-line numeric annotations */}
      {endLabels.map((lbl) => (
        <text
          key={lbl.id}
          x={marginLeft + plotW + 6}
          y={lbl.y + 3}
          textAnchor="start"
          fontSize={8.5}
          fontWeight={600}
          fill={lbl.color}
          className="tabular-nums"
        >
          {lbl.text}
        </text>
      ))}
    </svg>
  );
}

export interface PrintMonthlyBarDatum {
  label: string;
  value: number;
  overlay?: number | null;
  secondaryOverlay?: number | null;
}

interface PrintMonthlyBarChartProps {
  data: PrintMonthlyBarDatum[];
  barColor: string;
  latestBarColor?: string;
  negativeBarColor?: string;
  overlayColor?: string;
  secondaryOverlayColor?: string;
  width?: number;
  height?: number;
  ariaLabel: string;
}

export function PrintMonthlyBarChart({
  data,
  barColor,
  latestBarColor = '#7C4FE8',
  negativeBarColor = '#10B981',
  overlayColor = '#E55353',
  secondaryOverlayColor = '#D98A2B',
  width = 680,
  height = 148,
  ariaLabel,
}: PrintMonthlyBarChartProps) {
  if (data.length === 0) return null;

  const values: number[] = [0];
  for (const d of data) {
    if (Number.isFinite(d.value)) values.push(d.value);
    if (d.overlay !== null && d.overlay !== undefined && Number.isFinite(d.overlay)) {
      values.push(d.overlay);
    }
    if (
      d.secondaryOverlay !== null &&
      d.secondaryOverlay !== undefined &&
      Number.isFinite(d.secondaryOverlay)
    ) {
      values.push(d.secondaryOverlay);
    }
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const ticks = computeNiceTicks(rawMin < 0 ? rawMin - 0.5 : 0, rawMax + 0.8, 4);
  const yMin = Math.min(0, ticks[0]);
  const yMax = Math.max(ticks[ticks.length - 1], 1);
  const ySpan = Math.max(yMax - yMin, 1e-6);

  const marginLeft = 36;
  const marginRight = 10;
  const marginTop = 14;
  const marginBottom = 24;
  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const slotW = plotW / data.length;
  const barW = Math.max(5, Math.min(20, slotW * 0.62));
  const xCenter = (idx: number) => marginLeft + slotW * idx + slotW / 2;
  const yFor = (val: number) => marginTop + plotH - ((val - yMin) / ySpan) * plotH;
  const zeroY = yFor(0);

  const xTickSet = pickTickIndices(data.length, 10);
  const showValueLabels = data.length <= 28;

  // Build overlay path segments (primary: Web TÜFE MoM, secondary: Resmi TÜİK MoM)
  const buildOverlaySeries = (getter: (d: PrintMonthlyBarDatum) => number | null | undefined) => {
    const segments: string[] = [];
    const points: Array<{ x: number; y: number }> = [];
    let seg = '';
    data.forEach((d, idx) => {
      const val = getter(d);
      if (val === null || val === undefined || !Number.isFinite(val)) {
        if (seg) {
          segments.push(seg);
          seg = '';
        }
        return;
      }
      const x = xCenter(idx);
      const y = yFor(val);
      points.push({ x, y });
      seg += seg ? ` L ${x.toFixed(1)} ${y.toFixed(1)}` : `M ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    if (seg) segments.push(seg);
    return { segments, points };
  };

  const primaryOverlay = buildOverlaySeries((d) => d.overlay);
  const secondaryOverlay = buildOverlaySeries((d) => d.secondaryOverlay);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label={ariaLabel}
      className="editorial-svg block h-auto w-full"
    >
      {/* Grid lines */}
      {ticks.map((tick) => {
        const y = yFor(tick);
        return (
          <g key={tick}>
            <line
              x1={marginLeft}
              x2={marginLeft + plotW}
              y1={y}
              y2={y}
              stroke={tick === 0 ? '#78716C' : '#E5E1DC'}
              strokeWidth={tick === 0 ? 0.95 : 0.7}
            />
            <text
              x={marginLeft - 5}
              y={y + 3}
              textAnchor="end"
              fontSize={8}
              fill="#57534E"
              className="tabular-nums"
            >
              {formatAxisPct(tick, 1)}
            </text>
          </g>
        );
      })}

      {/* Bars */}
      {data.map((d, idx) => {
        const cx = xCenter(idx);
        const yVal = yFor(d.value);
        const isNeg = d.value < 0;
        const isLatest = idx === data.length - 1;
        const rectY = isNeg ? zeroY : yVal;
        const rectH = Math.max(0.8, Math.abs(yVal - zeroY));
        const fill = isNeg ? negativeBarColor : isLatest ? latestBarColor : barColor;
        const labelY = isNeg ? rectY + rectH + 8 : rectY - 3;

        return (
          <g key={`${d.label}-${idx}`}>
            <rect
              x={cx - barW / 2}
              y={rectY}
              width={barW}
              height={rectH}
              rx={1.5}
              fill={fill}
              fillOpacity={isLatest ? 0.95 : 0.62}
              stroke={isLatest && !isNeg ? '#5B21B6' : 'none'}
              strokeWidth={isLatest && !isNeg ? 0.8 : 0}
            />
            {showValueLabels && (
              <text
                x={cx}
                y={labelY}
                textAnchor="middle"
                fontSize={7}
                fontWeight={500}
                fill={isNeg ? negativeBarColor : '#44403C'}
                className="tabular-nums"
              >
                {formatNumber(d.value, 1)}
              </text>
            )}
            {xTickSet.has(idx) && (
              <text
                x={cx}
                y={marginTop + plotH + 14}
                textAnchor="middle"
                fontSize={8}
                fill="#57534E"
                className="tabular-nums"
              >
                {d.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Optional primary overlay line (Web TÜFE MoM — solid coral, matching main page) */}
      {primaryOverlay.segments.map((pathD, i) => (
        <path
          key={`p-${i}`}
          d={pathD}
          fill="none"
          stroke={overlayColor}
          strokeWidth={1.65}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {primaryOverlay.points.map((pt, i) => (
        <circle
          key={`pp-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={1.75}
          fill={overlayColor}
          stroke="#FFFFFF"
          strokeWidth={0.65}
        />
      ))}

      {/* Optional secondary overlay line (Resmi TÜİK MoM — dashed amber, matching main page) */}
      {secondaryOverlay.segments.map((pathD, i) => (
        <path
          key={`s-${i}`}
          d={pathD}
          fill="none"
          stroke={secondaryOverlayColor}
          strokeWidth={1.45}
          strokeDasharray="3.5 2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {secondaryOverlay.points.map((pt, i) => (
        <circle
          key={`sp-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={1.55}
          fill={secondaryOverlayColor}
          stroke="#FFFFFF"
          strokeWidth={0.6}
        />
      ))}
    </svg>
  );
}

export interface PrintHorizontalBarRow {
  id: string;
  label: string;
  value: number;
  color: string;
  secondaryValue?: number;
  secondaryColor?: string;
}

interface PrintHorizontalBarChartProps {
  rows: PrintHorizontalBarRow[];
  referenceValue?: number | null;
  referenceLabel?: string;
  valueFormatter: (v: number) => string;
  width?: number;
  ariaLabel: string;
}

export function PrintHorizontalBarChart({
  rows,
  referenceValue,
  referenceLabel,
  valueFormatter,
  width = 330,
  ariaLabel,
}: PrintHorizontalBarChartProps) {
  if (rows.length === 0) return null;

  const hasSecondary = rows.some((r) => r.secondaryValue !== undefined);
  const rowHeight = hasSecondary ? 26 : 21;
  const marginTop = referenceLabel ? 16 : 6;
  const marginBottom = 8;
  const labelWidth = 104;
  const valueWidth = 48;
  const plotW = width - labelWidth - valueWidth;
  const height = marginTop + rows.length * rowHeight + marginBottom;

  const allVals: number[] = [0];
  for (const r of rows) {
    if (Number.isFinite(r.value)) allVals.push(r.value);
    if (r.secondaryValue !== undefined && Number.isFinite(r.secondaryValue)) {
      allVals.push(r.secondaryValue);
    }
  }
  if (referenceValue !== null && referenceValue !== undefined && Number.isFinite(referenceValue)) {
    allVals.push(referenceValue);
  }

  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(1, ...allVals) * 1.06;
  const span = Math.max(maxVal - minVal, 1e-6);

  const xFor = (v: number) => labelWidth + ((v - minVal) / span) * plotW;
  const zeroX = xFor(0);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label={ariaLabel}
      className="editorial-svg block h-auto w-full"
    >
      {/* Zero axis */}
      <line
        x1={zeroX}
        x2={zeroX}
        y1={marginTop - 2}
        y2={height - marginBottom}
        stroke="#A8A29E"
        strokeWidth={0.85}
      />

      {/* Optional reference line (e.g., headline YoY) */}
      {referenceValue !== null &&
        referenceValue !== undefined &&
        Number.isFinite(referenceValue) && (
          <g>
            <line
              x1={xFor(referenceValue)}
              x2={xFor(referenceValue)}
              y1={marginTop - 2}
              y2={height - marginBottom}
              stroke="#7C4FE8"
              strokeWidth={1}
              strokeDasharray="3 2.5"
            />
            {referenceLabel && (
              <text
                x={Math.min(width - 4, Math.max(labelWidth + 4, xFor(referenceValue)))}
                y={10}
                textAnchor="middle"
                fontSize={7.5}
                fontWeight={600}
                fill="#7C4FE8"
                className="tabular-nums"
              >
                {referenceLabel}
              </text>
            )}
          </g>
        )}

      {/* Bars */}
      {rows.map((r, idx) => {
        const topY = marginTop + idx * rowHeight;
        const barH = hasSecondary ? 7.5 : 11;
        const y1 = hasSecondary ? topY + 4 : topY + 5;
        const x1Start = Math.min(zeroX, xFor(r.value));
        const w1 = Math.max(1, Math.abs(xFor(r.value) - zeroX));

        const hasSec = r.secondaryValue !== undefined && Number.isFinite(r.secondaryValue);
        const y2 = y1 + barH + 2;
        const x2Start = hasSec ? Math.min(zeroX, xFor(r.secondaryValue as number)) : zeroX;
        const w2 = hasSec ? Math.max(1, Math.abs(xFor(r.secondaryValue as number) - zeroX)) : 0;

        return (
          <g key={r.id}>
            {idx > 0 && (
              <line
                x1={0}
                x2={width}
                y1={topY}
                y2={topY}
                stroke="#F0ECE8"
                strokeWidth={0.6}
              />
            )}
            <text
              x={labelWidth - 6}
              y={topY + rowHeight / 2 + 2.5}
              textAnchor="end"
              fontSize={8.2}
              fontWeight={500}
              fill="#292524"
            >
              {r.label}
            </text>

            {/* Primary bar */}
            <rect
              x={x1Start}
              y={y1}
              width={w1}
              height={barH}
              rx={1.2}
              fill={r.color}
              fillOpacity={0.88}
            />
            <text
              x={width - 2}
              y={hasSecondary ? y1 + 6.5 : y1 + 8.5}
              textAnchor="end"
              fontSize={7.8}
              fontWeight={600}
              fill={hasSecondary ? r.color : '#1C1917'}
              className="tabular-nums"
            >
              {valueFormatter(r.value)}
            </text>

            {/* Optional secondary bar (e.g. TÜİK 2026 profile) */}
            {hasSec && (
              <>
                <rect
                  x={x2Start}
                  y={y2}
                  width={w2}
                  height={barH}
                  rx={1.2}
                  fill={r.secondaryColor ?? '#64748B'}
                  fillOpacity={0.72}
                />
                <text
                  x={width - 2}
                  y={y2 + 6.5}
                  textAnchor="end"
                  fontSize={7.5}
                  fontWeight={500}
                  fill={r.secondaryColor ?? '#64748B'}
                  className="tabular-nums"
                >
                  {valueFormatter(r.secondaryValue as number)}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
