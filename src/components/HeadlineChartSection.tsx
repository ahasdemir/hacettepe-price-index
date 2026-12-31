import { useMemo, useState } from 'react';
import {
  Brush,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { IndexReport } from '../types';
import {
  formatAxisNumber,
  formatAxisPct,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
} from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface HeadlineChartSectionProps {
  report: IndexReport;
}

type ChartMode = 'benchmark_2025' | 'index' | 'yoy';
type RangeMode = 'all' | '1y' | '6m';

const INDEX_Y_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.floor(Math.min(100, dataMin) - 6),
  (dataMax) => Math.ceil(Math.max(100, dataMax) + 4),
];

export function HeadlineChartSection({ report }: HeadlineChartSectionProps) {
  const [mode, setMode] = useState<ChartMode>('benchmark_2025');
  const [range, setRange] = useState<RangeMode>('all');

  const benchmarkSummary = useMemo(() => {
    const series = report.headlineSeries;
    const latestHu = series[series.length - 1] ?? null;
    const latestWt = [...series].reverse().find((pt) => pt.webtufeIndex2025 !== null) ?? null;
    const latestTuik = [...series].reverse().find((pt) => pt.tuikIndex2025 !== null) ?? null;
    return {
      hu: latestHu
        ? {
            label: latestHu.label,
            value: latestHu.index,
            pct: report.cumulativeChange,
          }
        : null,
      wt:
        latestWt && latestWt.webtufeIndex2025 !== null
          ? {
              label: latestWt.label,
              value: latestWt.webtufeIndex2025,
              pct: latestWt.webtufeIndex2025 - 100,
            }
          : null,
      tuik:
        latestTuik && latestTuik.tuikIndex2025 !== null
          ? {
              label: latestTuik.label,
              value: latestTuik.tuikIndex2025,
              pct: latestTuik.tuikIndex2025 - 100,
            }
          : null,
    };
  }, [report.headlineSeries, report.cumulativeChange]);

  const latestTuikYoY = useMemo(() => {
    const pt = [...report.headlineSeries].reverse().find((p) => p.tuikYoY !== null);
    return pt ? { label: pt.label, yoy: pt.tuikYoY, mom: pt.tuikMoM } : null;
  }, [report.headlineSeries]);

  const chartData = useMemo(() => {
    let slice = report.headlineSeries;
    if (mode === 'yoy') {
      slice = slice.filter((pt) => pt.yoy !== null);
    }
    if (mode !== 'benchmark_2025') {
      if (range === '1y') return slice.slice(-12);
      if (range === '6m') return slice.slice(-6);
    }
    return slice;
  }, [report.headlineSeries, mode, range]);

  const periodSpanShort = `${report.displayStartPeriod.slice(0, 4)}–${report.latestPeriod.slice(2, 4)}`;
  const latestWtShort = formatPeriodShort(report.latestWebTufePeriod);
  const latestPeriodShort = formatPeriodShort(report.latestPeriod);

  const chartTitle =
    mode === 'index'
      ? 'Şekil 1 · hütüfe Birleşik Fiyat Endeksi (Ocak 2025 = 100)'
      : mode === 'yoy'
      ? 'Şekil 1 · hütüfe vs Web TÜFE & TÜİK Yıllık Enflasyon (%)'
      : 'Şekil 1 · Kümülatif Enflasyon Kıyaslaması: hütüfe vs Web TÜFE vs TÜİK (Oca 2025 = 100)';

  const chartSubtitle =
    mode === 'index'
      ? `Ocak 2025 = 100 bazında resmi kampüs/Ankara tarifeleri ve Web TÜFE Gıda zinciriyle hesaplanan ${report.displayMonthCount} aylık Laspeyres endeksi.`
      : mode === 'yoy'
      ? `Aynı ayın bir önceki yıla göre yüzdesel değişimi (${latestWtShort} Web TÜFE: yıllık ${formatPct(report.latestWebTufeYoY, 2)}, aylık ${formatPct(report.latestWebTufeMoM, 2, true)}).`
      : `Web TÜFE kamuya açık değerlendirme raporları (Şub 2025 – ${latestWtShort}) ve TÜİK resmi serisinin ortak tabana (Oca 2025 = 100) yeniden bazlanmış kıyası.`;

  const legendItems: ChartLegendItem[] = useMemo(() => {
    if (mode === 'index') {
      return [{ label: 'hütüfe (Oca 2025 = 100)', color: 'var(--series-hu, #B497FF)' }];
    }
    return [
      { label: 'hütüfe', color: 'var(--series-hu, #B497FF)' },
      { label: 'Web TÜFE', color: 'var(--series-wt, #F56665)' },
      { label: 'TÜİK Resmi', color: 'var(--series-tuik, #F5B971)', dashed: true },
    ];
  }, [mode]);

  const srSummary = useMemo(() => {
    if (mode === 'yoy') {
      return `hütüfe ${latestPeriodShort} yıllık enflasyonu ${formatPct(report.latestHeadline.yoy, 2)}, Web TÜFE yıllık ${formatPct(report.latestWebTufeYoY, 2)}, TÜİK resmi yıllık ${formatPct(latestTuikYoY?.yoy, 2)}.`;
    }
    return `Ocak 2025 = 100 bazında ${latestPeriodShort} itibarıyla hütüfe ${formatNumber(report.latestIndex, 2)} (${formatPct(report.cumulativeChange, 1, true)}), Web TÜFE ${formatNumber(benchmarkSummary.wt?.value, 2)}, TÜİK ${formatNumber(benchmarkSummary.tuik?.value, 2)}.`;
  }, [
    mode,
    latestPeriodShort,
    report.latestHeadline.yoy,
    report.latestWebTufeYoY,
    report.latestIndex,
    report.cumulativeChange,
    latestTuikYoY,
    benchmarkSummary,
  ]);

  return (
    <section
      id="ozet"
      tabIndex={-1}
      className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 focus:outline-none sm:pt-14 lg:scroll-mt-[116px]"
    >
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
            01 · Genel Eğilim ve Karşılaştırma
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
            hütüfe Genel Seyri ve Web TÜFE / TÜİK Kıyaslaması
          </h2>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {/* Segmented View Switcher */}
          <div
            role="group"
            aria-label="Grafik görünümü"
            className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto text-[11.5px] sm:text-[12px]"
          >
            {(
              [
                ['benchmark_2025', `${periodSpanShort} Kıyas`, `${periodSpanShort} Kıyas`],
                ['index', 'Endeks', 'Endeks (Oca 2025=100)'],
                ['yoy', 'Yıllık (%)', 'Yıllık Enflasyon (%)'],
              ] as const
            ).map(([id, mobileLabel, desktopLabel]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={`shrink-0 whitespace-nowrap rounded-[5px] px-3 py-2 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3.5 sm:py-1.5 ${
                  mode === id
                    ? 'bg-[#FDF5F1] text-[#1A1512]'
                    : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                }`}
              >
                <span className="sm:hidden">{mobileLabel}</span>
                <span className="hidden sm:inline">{desktopLabel}</span>
              </button>
            ))}
          </div>

          {mode !== 'benchmark_2025' && (
            <div
              role="group"
              aria-label="Zaman aralığı"
              className="zen-seg inline-flex gap-0.5 text-[11.5px] sm:text-[12px]"
            >
              {(
                [
                  ['all', 'Tümü'],
                  ['1y', '12 Ay'],
                  ['6m', '6 Ay'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={range === id}
                  onClick={() => setRange(id)}
                  className={`whitespace-nowrap rounded-[5px] px-2.5 py-2 font-data font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-3 sm:py-1.5 ${
                    range === id
                      ? 'bg-[#FDF5F1] text-[#1A1512]'
                      : 'text-[#A19A96] hover:text-[#FDF5F1]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Figure Card */}
      <div className="zen-card rounded-xl p-4 sm:p-6">
        <div className="mb-4 border-b border-[#2E2824] pb-3.5 sm:mb-5">
          <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[15px]">
            {chartTitle}
          </h3>
          <p className="mt-0.5 text-[12px] leading-relaxed text-[#A19A96] sm:text-[12.5px]">
            {chartSubtitle}
          </p>
        </div>

        {/* Hairline-divided 3-up Benchmark Summary Strip */}
        {mode === 'benchmark_2025' && (
          <div className="mb-4 grid grid-cols-3 divide-x divide-[#2E2824] border-b border-[#2E2824] pb-4 sm:mb-5">
            {benchmarkSummary.hu && (
              <div className="pr-2 sm:flex sm:items-center sm:justify-between sm:pr-4">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                    hütüfe
                  </p>
                  <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                    {benchmarkSummary.hu.label}
                    <span className="hidden sm:inline"> · Oca 25=100</span>
                  </p>
                </div>
                <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[14.5px] font-semibold text-[#B497FF] sm:text-[15px]">
                    {formatNumber(benchmarkSummary.hu.value, 2)}
                  </p>
                  <p className="text-[11px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.hu.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.wt && (
              <div className="px-2 sm:flex sm:items-center sm:justify-between sm:px-4">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                    Web TÜFE
                  </p>
                  <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                    {benchmarkSummary.wt.label}
                    <span className="hidden sm:inline"> · Oca 25=100</span>
                  </p>
                </div>
                <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[14.5px] font-semibold text-[#F56665] sm:text-[15px]">
                    {formatNumber(benchmarkSummary.wt.value, 2)}
                  </p>
                  <p className="text-[11px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.wt.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.tuik && (
              <div className="pl-2 sm:flex sm:items-center sm:justify-between sm:pl-4">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                    TÜİK Resmi
                  </p>
                  <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                    {benchmarkSummary.tuik.label}
                    <span className="hidden sm:inline"> · Oca 25=100</span>
                  </p>
                </div>
                <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[14.5px] font-semibold text-[#F5B971] sm:text-[15px]">
                    {formatNumber(benchmarkSummary.tuik.value, 2)}
                  </p>
                  <p className="text-[11px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.tuik.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Hairline-divided 3-up YoY Summary Strip */}
        {mode === 'yoy' && (
          <div className="mb-4 grid grid-cols-3 divide-x divide-[#2E2824] border-b border-[#2E2824] pb-4 sm:mb-5">
            <div className="pr-2 sm:flex sm:items-center sm:justify-between sm:pr-4">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                  hütüfe
                </p>
                <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                  {latestPeriodShort}
                  <span className="hidden sm:inline"> · Yıllık</span>
                </p>
              </div>
              <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                <p className="text-[14.5px] font-semibold text-[#B497FF] sm:text-[15px]">
                  {formatPct(report.latestHeadline.yoy, 2)}
                </p>
                <p className="text-[11px] text-[#CDC6C1]">
                  Ay: {formatPct(report.latestHeadline.mom, 2, true)}
                </p>
              </div>
            </div>

            <div className="px-2 sm:flex sm:items-center sm:justify-between sm:px-4">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                  Web TÜFE
                </p>
                <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                  {latestWtShort}
                  <span className="hidden sm:inline"> · Yıllık</span>
                </p>
              </div>
              <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                <p className="text-[14.5px] font-semibold text-[#F56665] sm:text-[15px]">
                  {formatPct(report.latestWebTufeYoY, 2)}
                </p>
                <p className="text-[11px] text-[#CDC6C1]">
                  Ay: {formatPct(report.latestWebTufeMoM, 2, true)}
                </p>
              </div>
            </div>

            <div className="pl-2 sm:flex sm:items-center sm:justify-between sm:pl-4">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-medium text-[#FDF5F1] sm:text-[12.5px]">
                  TÜİK Resmi
                </p>
                <p className="font-data text-[11px] leading-tight text-[#A19A96]">
                  {latestTuikYoY?.label ?? latestWtShort}
                  <span className="hidden sm:inline"> · Yıllık</span>
                </p>
              </div>
              <div className="mt-1 font-data tabular-nums sm:mt-0 sm:text-right">
                <p className="text-[14.5px] font-semibold text-[#F5B971] sm:text-[15px]">
                  {formatPct(latestTuikYoY?.yoy, 2)}
                </p>
                <p className="text-[11px] text-[#CDC6C1]">
                  Ay: {formatPct(latestTuikYoY?.mom, 2, true)}
                </p>
              </div>
            </div>
          </div>
        )}

        <InteractiveChartFrame
          title={chartTitle}
          subtitle={chartSubtitle}
          pointCount={chartData.length}
          heightClass="h-[280px] sm:h-[340px]"
          minPointPx={28}
          legendItems={legendItems}
          surfaceBg="#1D1815"
          srSummary={srSummary}
        >
          {({ isExpanded, isCompactViewport, tickGap, yAxisWidth, zoom }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              {mode === 'index' ? (
                <LineChart
                  data={chartData}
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
                    domain={INDEX_Y_DOMAIN}
                    tickFormatter={(v) => formatAxisNumber(Number(v))}
                    width={yAxisWidth}
                  />
                  <ReferenceLine
                    y={100}
                    stroke="var(--series-ref-line, #544E4B)"
                    strokeDasharray="3 3"
                    label={{
                      value: isCompactViewport ? 'Baz = 100' : 'Baz = 100 (Oca 2025)',
                      position: 'insideBottomRight',
                      fill: 'var(--series-ref-label, #A19A96)',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-data text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)} · Oca 2025 = 100
                          </p>
                          <div className="mt-1.5 space-y-1 font-data tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans text-[#CDC6C1]">hütüfe Endeks:</span>
                              <strong className="text-[#B497FF]">
                                {formatNumber(pt.index, 2)}
                              </strong>
                            </p>
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans text-[#CDC6C1]">
                                Kümülatif (Oca 25=100):
                              </span>
                              <span className="text-[#FDF5F1]">
                                {formatPct(pt.index - 100, 2, true)}
                              </span>
                            </p>
                            {pt.mom !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans text-[#CDC6C1]">Aylık Değişim:</span>
                                <span className="text-[#FDF5F1]">{formatPct(pt.mom, 2, true)}</span>
                              </p>
                            )}
                            {pt.yoy !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans text-[#CDC6C1]">Yıllık Enflasyon:</span>
                                <span className="font-semibold text-[#FDF5F1]">
                                  {formatPct(pt.yoy, 2)}
                                </span>
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="index"
                    name="hütüfe (Oca 2025 = 100)"
                    stroke="var(--series-hu, #B497FF)"
                    strokeWidth={2.4}
                    dot={zoom >= 2 ? { r: 2.5, fill: 'var(--series-hu, #B497FF)' } : false}
                    activeDot={{
                      r: 4.5,
                      fill: 'var(--series-hu, #B497FF)',
                      stroke: '#1A1512',
                      strokeWidth: 2,
                    }}
                  />
                  {isExpanded && chartData.length > 6 && (
                    <Brush
                      dataKey="label"
                      height={26}
                      stroke="#7C4FE8"
                      fill="#16120F"
                      travellerWidth={10}
                    />
                  )}
                </LineChart>
              ) : mode === 'yoy' ? (
                <LineChart
                  data={chartData}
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
                    tickFormatter={(v) => formatAxisPct(Number(v))}
                    width={yAxisWidth + 2}
                  />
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
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-data text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)}
                          </p>
                          <div className="mt-1.5 space-y-1 font-data tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans font-medium text-[#B497FF]">
                                hütüfe Yıllık:
                              </span>
                              <strong className="text-[#FDF5F1]">{formatPct(pt.yoy, 2)}</strong>
                            </p>
                            {pt.webtufeYoY !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F56665]">
                                  Web TÜFE Yıllık:
                                </span>
                                <strong className="text-[#FDF5F1]">
                                  {formatPct(pt.webtufeYoY, 2)}
                                </strong>
                              </p>
                            )}
                            {pt.tuikYoY !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F5B971]">
                                  TÜİK Yıllık:
                                </span>
                                <strong className="text-[#FDF5F1]">{formatPct(pt.tuikYoY, 2)}</strong>
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="yoy"
                    name="hütüfe Yıllık (%)"
                    stroke="var(--series-hu, #B497FF)"
                    strokeWidth={2.5}
                    dot={zoom >= 2 ? { r: 2.5, fill: 'var(--series-hu, #B497FF)' } : false}
                    activeDot={{ r: 4.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="webtufeYoY"
                    name="Web TÜFE Yıllık (%)"
                    stroke="var(--series-wt, #F56665)"
                    strokeWidth={2.2}
                    dot={{ r: 2.5, fill: 'var(--series-wt, #F56665)' }}
                    activeDot={{ r: 4.5 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="tuikYoY"
                    name="TÜİK Resmi Yıllık (%)"
                    stroke="var(--series-tuik, #F5B971)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 2.5, fill: 'var(--series-tuik, #F5B971)' }}
                    activeDot={{ r: 4.5 }}
                    connectNulls
                  />
                  {isExpanded && chartData.length > 6 && (
                    <Brush
                      dataKey="label"
                      height={26}
                      stroke="#7C4FE8"
                      fill="#16120F"
                      travellerWidth={10}
                    />
                  )}
                </LineChart>
              ) : (
                <LineChart
                  data={chartData}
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
                    domain={INDEX_Y_DOMAIN}
                    tickFormatter={(v) => formatAxisNumber(Number(v))}
                    width={yAxisWidth}
                  />
                  <ReferenceLine
                    y={100}
                    stroke="var(--series-ref-line, #544E4B)"
                    strokeDasharray="3 3"
                    label={{
                      value: isCompactViewport ? 'Baz = 100' : 'Baz = 100 (Oca 2025)',
                      position: 'insideBottomRight',
                      fill: 'var(--series-ref-label, #A19A96)',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-data text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)} · Oca 2025 = 100
                          </p>
                          <div className="mt-1.5 space-y-1 font-data tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans font-medium text-[#B497FF]">hütüfe:</span>
                              <strong className="text-[#FDF5F1]">
                                {formatNumber(pt.index, 2)}
                              </strong>
                            </p>
                            {pt.webtufeIndex2025 !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F56665]">
                                  Web TÜFE:
                                </span>
                                <strong className="text-[#FDF5F1]">
                                  {formatNumber(pt.webtufeIndex2025, 2)}
                                </strong>
                              </p>
                            )}
                            {pt.tuikIndex2025 !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F5B971]">
                                  TÜİK Resmi:
                                </span>
                                <strong className="text-[#FDF5F1]">
                                  {formatNumber(pt.tuikIndex2025, 2)}
                                </strong>
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="index"
                    name="hütüfe (Oca 2025 = 100)"
                    stroke="var(--series-hu, #B497FF)"
                    strokeWidth={2.5}
                    dot={
                      isCompactViewport && zoom <= 1.2
                        ? false
                        : { r: 2.5, fill: 'var(--series-hu, #B497FF)' }
                    }
                    activeDot={{ r: 4.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="webtufeIndex2025"
                    name="Web TÜFE (Oca 2025 = 100)"
                    stroke="var(--series-wt, #F56665)"
                    strokeWidth={2.2}
                    dot={
                      isCompactViewport && zoom <= 1.2
                        ? false
                        : { r: 2.5, fill: 'var(--series-wt, #F56665)' }
                    }
                    activeDot={{ r: 4.5 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="tuikIndex2025"
                    name="TÜİK Resmi (Oca 2025 = 100)"
                    stroke="var(--series-tuik, #F5B971)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={
                      isCompactViewport && zoom <= 1.2
                        ? false
                        : { r: 2.5, fill: 'var(--series-tuik, #F5B971)' }
                    }
                    activeDot={{ r: 4.5 }}
                    connectNulls
                  />
                  {isExpanded && chartData.length > 6 && (
                    <Brush
                      dataKey="label"
                      height={26}
                      stroke="#7C4FE8"
                      fill="#16120F"
                      travellerWidth={10}
                    />
                  )}
                </LineChart>
              )}
            </ResponsiveContainer>
          )}
        </InteractiveChartFrame>
      </div>
    </section>
  );
}
