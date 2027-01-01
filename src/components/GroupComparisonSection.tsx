import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GroupId, PublicIndexReport } from '../types';
import {
  formatAxisNumber,
  formatAxisPct,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPoints,
} from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface GroupComparisonSectionProps {
  report: PublicIndexReport;
  onSelectGroupInExplorer: (groupId: GroupId) => void;
}

const CORE_FOUR_GROUPS: GroupId[] = ['gida', 'barinma', 'ulastirma', 'yemekhane_kafe'];

const GROUP_DASH_PATTERNS: Partial<Record<GroupId, string>> = {
  bilgi_iletisim: '6 3',
  alkol_tutun: '4 3',
  spor_kultur: '8 3 2 3',
  giyim: '2 3',
  egitim_kampus: '6 2 2 2',
};

const INDEX_Y_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.floor(Math.min(100, dataMin) - 6),
  (dataMax) => Math.ceil(Math.max(100, dataMax) + 4),
];

const SHOCK_Y_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.min(0, Math.floor(dataMin - 1)),
  (dataMax) => Math.max(5, Math.ceil(dataMax + 1)),
];

function groupCssColor(id: GroupId, fallbackColor: string): string {
  return `var(--group-${id}, ${fallbackColor})`;
}

export function GroupComparisonSection({
  report,
  onSelectGroupInExplorer,
}: GroupComparisonSectionProps) {
  const [selectedGroups, setSelectedGroups] = useState<GroupId[]>(CORE_FOUR_GROUPS);
  const [metric, setMetric] = useState<'index' | 'mom' | 'yoy'>('index');

  const allGroupIds = useMemo(() => report.groups.map((g) => g.id), [report.groups]);

  const isCoreFourActive =
    selectedGroups.length === CORE_FOUR_GROUPS.length &&
    CORE_FOUR_GROUPS.every((id) => selectedGroups.includes(id));
  const isAllActive = selectedGroups.length === allGroupIds.length;

  const toggleGroup = (id: GroupId) => {
    setSelectedGroups((prev) => {
      if (prev.includes(id)) {
        return prev.length === 1 ? prev : prev.filter((g) => g !== id);
      }
      return [...prev, id];
    });
  };

  // Build multi-series directly from group.series (2025-01 = 100 display window)
  const multiSeriesData = useMemo(() => {
    const groupSeriesByPeriod = new Map<
      GroupId,
      Map<string, { index: number; mom: number | null; yoy: number | null }>
    >();
    for (const g of report.groups) {
      const m = new Map<string, { index: number; mom: number | null; yoy: number | null }>();
      for (const pt of g.series) {
        m.set(pt.period, { index: pt.index, mom: pt.mom, yoy: pt.yoy });
      }
      groupSeriesByPeriod.set(g.id, m);
    }

    const basePeriods =
      metric === 'yoy'
        ? report.headlineSeries.filter((pt) => pt.yoy !== null)
        : metric === 'mom'
        ? report.headlineSeries.filter((pt) => pt.mom !== null)
        : report.headlineSeries;

    return basePeriods.map((pt) => {
      const row: Record<string, string | number | null> = {
        period: pt.period,
        label: pt.label,
      };
      for (const g of report.groups) {
        const gp = groupSeriesByPeriod.get(g.id)?.get(pt.period);
        row[g.id] =
          metric === 'index'
            ? gp
              ? Number(gp.index.toFixed(2))
              : Number(pt.groupIndices[g.id].toFixed(2))
            : metric === 'mom'
            ? gp?.mom !== null && gp?.mom !== undefined
              ? Number(gp.mom.toFixed(2))
              : null
            : gp?.yoy !== null && gp?.yoy !== undefined
            ? Number(gp.yoy.toFixed(2))
            : null;
      }
      return row;
    });
  }, [report.headlineSeries, report.groups, metric]);

  const contributionData = useMemo(() => {
    return report.groups
      .map((g) => ({
        id: g.id,
        name: g.shortName,
        fullName: g.name,
        color: groupCssColor(g.id, g.color),
        contrib: Number((report.latestHeadline.groupYoYContrib[g.id] ?? 0).toFixed(2)),
        yoy: g.latestYoY !== null ? Number(g.latestYoY.toFixed(2)) : null,
        cumulative: g.cumulativeChange,
        weight:
          report.weightProfile === 'tuik_2026'
            ? g.tuik2026NormalizedWeight
            : g.studentBudgetWeight,
      }))
      .sort((a, b) => b.contrib - a.contrib);
  }, [report]);

  const contribScale = useMemo(() => {
    const maxPos = Math.max(...contributionData.map((d) => Math.max(0, d.contrib)), 0.01);
    const maxNeg = Math.max(...contributionData.map((d) => Math.max(0, -d.contrib)), 0);
    const hasNegative = maxNeg > 0;
    const effectiveMaxNeg = hasNegative ? Math.max(maxNeg, maxPos * 0.12) : 0;
    const totalSpan = Math.max(effectiveMaxNeg + maxPos, 0.01);
    const zeroPct = hasNegative ? (effectiveMaxNeg / totalSpan) * 100 : 0;
    return { maxPos, maxNeg, hasNegative, totalSpan, zeroPct };
  }, [contributionData]);

  const monthlyShockData = useMemo(() => {
    return report.headlineSeries.map((pt) => ({
      period: pt.period,
      label: pt.label,
      mom: pt.mom ?? 0,
    }));
  }, [report.headlineSeries]);

  const hasNegativeMoM = useMemo(
    () => monthlyShockData.some((pt) => pt.mom < 0),
    [monthlyShockData]
  );

  const shockLegendItems: ChartLegendItem[] = useMemo(
    () => [
      { label: 'Son Ay (çerçeveli)', color: 'var(--series-hu, #B497FF)', outlined: true },
      { label: 'Şok (≥%4)', color: 'var(--series-wt, #F56665)' },
      ...(hasNegativeMoM ? [{ label: 'Düşüş (<%0)', color: 'var(--series-neg, #34D399)' }] : []),
      { label: 'Normal', color: 'var(--series-normal-bar, rgba(155, 114, 255, 0.48))' },
    ],
    [hasNegativeMoM]
  );

  const groupChartSrSummary = useMemo(() => {
    const activeNames = report.groups
      .filter((g) => selectedGroups.includes(g.id))
      .map(
        (g) =>
          `${g.shortName}: ${
            metric === 'index'
              ? `${formatNumber(g.latestIndex, 1)} (${formatPct(g.cumulativeChange, 1, true)})`
              : metric === 'mom'
              ? formatPct(g.latestMoM, 2, true)
              : formatPct(g.latestYoY, 1)
          }`
      )
      .join(', ');
    return `Seçili ${selectedGroups.length} harcama grubunun ${
      metric === 'index'
        ? 'Ocak 2025 = 100 endeks'
        : metric === 'mom'
        ? 'aylık değişim'
        : 'yıllık değişim'
    } değerleri: ${activeNames}.`;
  }, [report.groups, selectedGroups, metric]);

  return (
    <section
      id="harcama-gruplari"
      tabIndex={-1}
      className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 focus:outline-none sm:pt-14 lg:scroll-mt-[116px]"
    >
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            02 · Harcama Grupları Analizi
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
            Harcama Gruplarına Göre Tarihsel Gelişim ve Enflasyona Katkı
          </h2>
        </div>

        <div
          role="group"
          aria-label="Harcama grubu metriği"
          className="no-print zen-seg inline-flex gap-0.5 self-start text-[11.5px] sm:self-auto sm:text-[12px]"
        >
          <button
            type="button"
            aria-pressed={metric === 'index'}
            onClick={() => setMetric('index')}
            className={`whitespace-nowrap rounded-[5px] px-3 py-2 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3.5 sm:py-1.5 ${
              metric === 'index'
                ? 'bg-[#FDF5F1] text-[#1A1512]'
                : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
            }`}
          >
            <span className="sm:hidden">Endeks</span>
            <span className="hidden sm:inline">Endeks (Oca 2025 = 100)</span>
          </button>
          <button
            type="button"
            aria-pressed={metric === 'mom'}
            onClick={() => setMetric('mom')}
            className={`whitespace-nowrap rounded-[5px] px-3 py-2 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3.5 sm:py-1.5 ${
              metric === 'mom'
                ? 'bg-[#FDF5F1] text-[#1A1512]'
                : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
            }`}
          >
            <span className="sm:hidden">Aylık (%)</span>
            <span className="hidden sm:inline">Aylık Değişim (%)</span>
          </button>
          <button
            type="button"
            aria-pressed={metric === 'yoy'}
            onClick={() => setMetric('yoy')}
            className={`whitespace-nowrap rounded-[5px] px-3 py-2 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3.5 sm:py-1.5 ${
              metric === 'yoy'
                ? 'bg-[#FDF5F1] text-[#1A1512]'
                : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
            }`}
          >
            <span className="sm:hidden">Yıllık (%)</span>
            <span className="hidden sm:inline">Yıllık Değişim (%)</span>
          </button>
        </div>
      </div>

      {/* Main Multi-Group Historical Chart */}
      <div className="zen-card rounded-xl p-4 sm:p-6">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-[#2E2824] pb-3 sm:mb-4 sm:pb-3.5">
          <div>
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 3 · {report.groups.length} Ana Harcama Grubunun Tarihsel Karşılaştırması
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96] sm:text-[12.5px]">
              Net okuma için varsayılan olarak Ana 4 Grup açıktır; diğer grupları aşağıdan
              ekleyebilirsiniz.
            </p>
          </div>
          <div className="no-print flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={isCoreFourActive}
              onClick={() => setSelectedGroups(CORE_FOUR_GROUPS)}
              className={`min-h-[34px] rounded-md border px-2.5 py-1.5 font-data text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
                isCoreFourActive
                  ? 'border-white/30 bg-white/[0.08] text-[#FDF5F1]'
                  : 'border-[#352F2C] bg-transparent text-[#B6AFAB] hover:border-white/25 hover:text-[#FDF5F1]'
              }`}
            >
              Ana 4 Grup
            </button>
            <button
              type="button"
              aria-pressed={isAllActive}
              onClick={() => setSelectedGroups(allGroupIds)}
              className={`min-h-[34px] rounded-md border px-2.5 py-1.5 font-data text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
                isAllActive
                  ? 'border-white/30 bg-white/[0.08] text-[#FDF5F1]'
                  : 'border-[#352F2C] bg-transparent text-[#B6AFAB] hover:border-white/25 hover:text-[#FDF5F1]'
              }`}
            >
              Tümünü Seç ({report.groups.length})
            </button>
          </div>
        </div>

        {/* Interactive Group Filter Controls (horizontal scroll rail on mobile, wrapped on sm+) */}
        <div className="relative mb-3.5 sm:mb-5">
          <div
            role="group"
            aria-label="Harcama grubu seçimi"
            className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-1 pr-6 sm:flex-wrap sm:overflow-visible sm:pb-0 sm:pr-0"
          >
            {report.groups.map((g) => {
              const active = selectedGroups.includes(g.id);
              const dashPattern = GROUP_DASH_PATTERNS[g.id];
              const colorVar = groupCssColor(g.id, g.color);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGroup(g.id)}
                  aria-pressed={active}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0 sm:gap-2 sm:px-3 sm:py-1.5 sm:text-[12px] ${
                    active
                      ? 'border-white/25 bg-white/[0.06] text-[#FDF5F1]'
                      : 'border-[#352F2C] bg-transparent text-[#A19A96] hover:border-white/20 hover:text-[#E7E0DB]'
                  }`}
                >
                  {dashPattern ? (
                    <span
                      className="inline-block h-0.5 w-3 shrink-0 border-t-2 border-dashed"
                      style={{ borderColor: active ? colorVar : '#8C8580' }}
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: active ? colorVar : '#8C8580' }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{g.shortName}</span>
                  <span className="font-data tabular-nums text-[10.5px] text-[#CDC6C1] sm:text-[11px]">
                    {metric === 'index'
                      ? formatPct(g.cumulativeChange, 1, true)
                      : metric === 'mom'
                      ? formatPct(g.latestMoM, 1, true)
                      : formatPct(g.latestYoY, 1)}
                  </span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#1D1815] to-transparent sm:hidden"
          />
        </div>

        <InteractiveChartFrame
          title={`Şekil 3 · ${report.groups.length} Ana Harcama Grubunun Tarihsel Karşılaştırması`}
          subtitle={
            metric === 'index'
              ? 'Ocak 2025 = 100 bazında aylık harcama grubu endeksleri.'
              : metric === 'mom'
              ? 'Grupların bir önceki aya göre aylık yüzde değişim (%) serileri.'
              : 'Grupların yıllık yüzde değişim (%) serileri.'
          }
          pointCount={multiSeriesData.length}
          heightClass="h-[290px] sm:h-[340px]"
          minPointPx={26}
          surfaceBg="#1D1815"
          srSummary={groupChartSrSummary}
        >
          {({ isExpanded, isCompactViewport, tickGap, yAxisWidth, zoom }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              <LineChart
                data={multiSeriesData}
                margin={{ top: 12, right: isCompactViewport ? 10 : 16, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: isCompactViewport ? 10 : 11, fill: '#A19A96' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  minTickGap={tickGap}
                />
                <YAxis
                  tick={{ fontSize: isCompactViewport ? 10 : 11, fill: '#A19A96' }}
                  tickLine={false}
                  axisLine={false}
                  domain={metric === 'index' ? INDEX_Y_DOMAIN : ['auto', 'auto']}
                  tickFormatter={(v) =>
                    metric === 'index' ? formatAxisNumber(Number(v)) : formatAxisPct(Number(v))
                  }
                  width={yAxisWidth + (metric !== 'index' ? 2 : 0)}
                />
                {metric === 'index' ? (
                  <ReferenceLine
                    y={100}
                    stroke="var(--series-ref-line, #544E4B)"
                    strokeDasharray="3 3"
                    label={{
                      value: 'Baz = 100',
                      position: 'insideBottomRight',
                      fill: 'var(--series-ref-label, #A19A96)',
                      fontSize: 10,
                    }}
                  />
                ) : (
                  <ReferenceLine
                    y={0}
                    stroke="var(--series-ref-line, #544E4B)"
                    label={{
                      value: '%0',
                      position: 'insideBottomRight',
                      fill: 'var(--series-ref-label, #A19A96)',
                      fontSize: 10,
                    }}
                  />
                )}
                <Tooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const period = payload[0].payload.period as string;
                    const sorted = [...payload].sort(
                      (a, b) => Number(b.value ?? 0) - Number(a.value ?? 0)
                    );
                    const compactGrid = isCompactViewport && sorted.length > 5;
                    return (
                      <div className="max-w-[260px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-2.5 py-2 text-[11px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                        <p className="mb-1.5 font-data text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                          {formatPeriodFull(period)}
                          {metric === 'index'
                            ? ' · Oca 2025 = 100'
                            : metric === 'mom'
                            ? ' · Aylık (%)'
                            : ' · Yıllık (%)'}
                        </p>
                        <div
                          className={
                            compactGrid
                              ? 'grid grid-cols-2 gap-x-3 gap-y-1 font-data tabular-nums'
                              : 'space-y-1 font-data tabular-nums'
                          }
                        >
                          {sorted.map((entry) => (
                            <p
                              key={String(entry.dataKey)}
                              className="flex items-center justify-between gap-2 sm:gap-5"
                            >
                              <span className="inline-flex min-w-0 items-center gap-1.5 font-sans text-[#CDC6C1]">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: entry.color }}
                                />
                                <span className="truncate">{entry.name}</span>
                              </span>
                              <strong className="shrink-0 text-[#FDF5F1]">
                                {metric === 'yoy'
                                  ? formatPct(Number(entry.value), 1)
                                  : metric === 'mom'
                                  ? formatPct(Number(entry.value), 2, true)
                                  : formatNumber(Number(entry.value), 1)}
                              </strong>
                            </p>
                          ))}
                        </div>
                      </div>
                    );
                  }}
                />
                {report.groups
                  .filter((g) => selectedGroups.includes(g.id))
                  .map((g) => {
                    const colorVar = groupCssColor(g.id, g.color);
                    const dashPattern = GROUP_DASH_PATTERNS[g.id];
                    return (
                      <Line
                        key={g.id}
                        type="monotone"
                        dataKey={g.id}
                        name={g.shortName}
                        stroke={colorVar}
                        strokeWidth={dashPattern ? 2.1 : 2.4}
                        strokeDasharray={dashPattern}
                        dot={zoom >= 2 ? { r: 2.2, fill: colorVar } : false}
                        activeDot={{ r: 4.5, stroke: '#1A1512', strokeWidth: 1.5 }}
                        connectNulls
                      />
                    );
                  })}
                {isExpanded && multiSeriesData.length > 6 && (
                  <Brush
                    dataKey="label"
                    height={26}
                    stroke="#7C4FE8"
                    fill="#16120F"
                    travellerWidth={10}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          )}
        </InteractiveChartFrame>
      </div>

      {/* Secondary 2-Column Figures */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Şekil 4: Diverging Contribution Bars */}
        <div className="zen-card rounded-xl p-4 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 4 · Yıllık Enflasyona Puan Katkısı ({formatPeriodFull(report.latestPeriod)})
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Tüm grupların katkıları toplamı manşet yıllık enflasyona (
              {formatPct(report.latestHeadline.yoy, 2)}) eşittir.
            </p>
          </div>

          {contribScale.hasNegative && (
            <div className="relative mb-2 px-2 font-data text-[10px] text-[#A19A96]" aria-hidden="true">
              <div className="relative h-3.5 w-full">
                <span className="absolute left-0 top-0 text-[#34D399]">− puan (düşüş)</span>
                <span
                  className="absolute top-0 -translate-x-1/2 font-semibold text-[#CDC6C1]"
                  style={{ left: `${contribScale.zeroPct}%` }}
                >
                  0
                </span>
                <span className="absolute right-0 top-0">+ puan (artış)</span>
              </div>
            </div>
          )}

          <div className="space-y-2 sm:space-y-2.5">
            {contributionData.map((row) => {
              const isNegative = row.contrib < 0;
              const absVal = Math.abs(row.contrib);
              const rawSpanPct =
                absVal < 0.005 ? 0 : (absVal / contribScale.totalSpan) * 100;
              const barColor = isNegative ? 'var(--series-neg, #34D399)' : row.color;

              let barLeftPct = contribScale.zeroPct;
              let barWidthPct = rawSpanPct;
              if (absVal >= 0.005) {
                if (contribScale.hasNegative) {
                  if (isNegative) {
                    barWidthPct = Math.min(contribScale.zeroPct, Math.max(1.5, rawSpanPct));
                    barLeftPct = contribScale.zeroPct - barWidthPct;
                  } else {
                    const maxRightPct = 100 - contribScale.zeroPct;
                    barWidthPct = Math.min(maxRightPct, Math.max(1.5, rawSpanPct));
                    barLeftPct = contribScale.zeroPct;
                  }
                } else {
                  barLeftPct = 0;
                  barWidthPct = Math.min(100, Math.max(2, rawSpanPct));
                }
              }

              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => onSelectGroupInExplorer(row.id)}
                  className="group block w-full rounded-lg p-2 text-left transition-colors hover:bg-white/[0.035] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                >
                  <div className="flex items-start justify-between gap-2 text-[12.5px] sm:items-baseline sm:text-[13px]">
                    <div className="min-w-0">
                      <span className="inline-flex flex-wrap items-center gap-1.5 font-medium leading-snug text-[#E7E0DB] transition-colors group-hover:text-[#FDF5F1]">
                        <span>{row.fullName}</span>
                        {isNegative && (
                          <span className="font-data text-[10px] font-medium text-[#34D399]">
                            (düşüş)
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block font-data text-[10.5px] text-[#A19A96] tabular-nums sm:hidden">
                        Ağırlık %{formatNumber(row.weight, 1)} · Yıllık {formatPct(row.yoy, 1)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="hidden font-data text-[11px] text-[#A19A96] sm:inline">
                        Ağırlık %{formatNumber(row.weight, 1)} · {formatPct(row.yoy, 1)}
                      </span>
                      <span
                        className={`whitespace-nowrap text-right font-data font-semibold sm:min-w-[92px] ${
                          isNegative ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                        }`}
                      >
                        {formatPoints(row.contrib, 2)}
                      </span>
                    </div>
                  </div>
                  <div className="print-bar-track relative mt-2 h-2 w-full overflow-hidden rounded-sm bg-[#2E2824]">
                    {contribScale.hasNegative && (
                      <div
                        className="print-zero-line pointer-events-none absolute inset-y-0 z-10 w-px bg-[#7A726D]"
                        style={{ left: `${contribScale.zeroPct}%` }}
                        aria-hidden="true"
                      />
                    )}
                    {barWidthPct > 0 && (
                      <div
                        className={`absolute inset-y-0 transition-all ${
                          contribScale.hasNegative
                            ? isNegative
                              ? 'rounded-l-sm'
                              : 'rounded-r-sm'
                            : 'rounded-sm'
                        }`}
                        style={{
                          left: `${barLeftPct}%`,
                          width: `${barWidthPct}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Şekil 5: Monthly Shocks */}
        <div className="zen-card rounded-xl p-4 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 5 · Aylık Enflasyon Şok Takvimi ({monthlyShockData.length} Ay, %)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Eylül (yurt/yemekhane), Ocak ve Ağustos (EGO/dolmuş) ≥%4 tarife şokları mercan
              rengiyle, son ay ise dış çerçeveyle vurgulanır.
            </p>
          </div>

          <InteractiveChartFrame
            title={`Şekil 5 · Aylık Enflasyon Şok Takvimi (${monthlyShockData.length} Ay, %)`}
            subtitle="Mercan sütunlar ≥%4,0 şok aylarını, yeşil düşüş aylarını, dış çerçeve son ayı gösterir."
            pointCount={monthlyShockData.length}
            heightClass="h-[245px] sm:h-[265px]"
            minPointPx={32}
            legendItems={shockLegendItems}
            surfaceBg="#1D1815"
            srSummary={`Son ${monthlyShockData.length} aylık hütüfe aylık değişim serisi; son ay (${formatPeriodFull(report.latestPeriod)}) değişimi ${formatPct(report.latestHeadline.mom, 2, true)}.`}
          >
            {({ isExpanded, isCompactViewport, tickGap, yAxisWidth }) => (
              <ResponsiveContainer width="100%" height="100%" debounce={40}>
                <BarChart
                  data={monthlyShockData}
                  margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: '#A19A96' }}
                    tickLine={false}
                    axisLine={{ stroke: '#352F2C' }}
                    minTickGap={tickGap}
                  />
                  <YAxis
                    tick={{ fontSize: isCompactViewport ? 10 : 11, fill: '#A19A96' }}
                    tickLine={false}
                    axisLine={false}
                    domain={SHOCK_Y_DOMAIN}
                    tickFormatter={(v) => formatAxisPct(Number(v))}
                    width={yAxisWidth}
                  />
                  <ReferenceLine y={0} stroke="var(--series-ref-line, #544E4B)" />
                  <ReferenceLine
                    y={4}
                    stroke="var(--series-shock-line, #F56665)"
                    strokeDasharray="4 3"
                    strokeOpacity={0.8}
                    label={{
                      value: 'Şok eşiği (%4)',
                      position: 'insideBottomRight',
                      fill: 'var(--series-shock-line, #F56665)',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      const isShock = pt.mom >= 4.0;
                      return (
                        <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[12px] shadow-xl tabular-nums">
                          <p className="font-data text-[11px] uppercase text-[#A19A96]">
                            {formatPeriodFull(pt.period)}
                          </p>
                          <p
                            className={`mt-0.5 font-data font-semibold ${
                              pt.mom < 0
                                ? 'text-[#34D399]'
                                : isShock
                                ? 'text-[#F56665]'
                                : 'text-[#B497FF]'
                            }`}
                          >
                            Aylık: {formatPct(pt.mom, 2, true)}
                            {isShock ? ' · Şok' : ''}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="mom" radius={[3, 3, 0, 0]} maxBarSize={28}>
                    {monthlyShockData.map((entry, idx) => {
                      const isLatest = idx === monthlyShockData.length - 1;
                      const isSpike = entry.mom >= 4.0;
                      const isNegative = entry.mom < 0;
                      const fill = isNegative
                        ? 'var(--series-neg, #34D399)'
                        : isSpike
                        ? 'var(--series-wt, #F56665)'
                        : isLatest
                        ? 'var(--series-hu, #B497FF)'
                        : 'var(--series-normal-bar, rgba(155, 114, 255, 0.48))';
                      return (
                        <Cell
                          key={entry.period}
                          fill={fill}
                          stroke={isLatest ? 'var(--series-latest-stroke, #FDF5F1)' : 'none'}
                          strokeWidth={isLatest ? 1.75 : 0}
                        />
                      );
                    })}
                  </Bar>
                  {isExpanded && monthlyShockData.length > 6 && (
                    <Brush
                      dataKey="label"
                      height={26}
                      stroke="#7C4FE8"
                      fill="#16120F"
                      travellerWidth={10}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            )}
          </InteractiveChartFrame>
        </div>
      </div>
    </section>
  );
}
