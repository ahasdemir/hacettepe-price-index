import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Brush,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull, formatPeriodShort } from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface HeadlineChartSectionProps {
  report: IndexReport;
}

type ChartMode = 'index' | 'yoy' | 'benchmark_2025';
type RangeMode = 'all' | '2y' | '1y';

export function HeadlineChartSection({ report }: HeadlineChartSectionProps) {
  const [mode, setMode] = useState<ChartMode>('benchmark_2025');
  const [range, setRange] = useState<RangeMode>('all');

  const benchmarkSummary = useMemo(() => {
    const benchPoints = report.timeline.filter((pt) => pt.period >= '2025-01');
    const latestHu = [...benchPoints].reverse().find((pt) => pt.index2025 !== null);
    const latestWt = [...benchPoints].reverse().find((pt) => pt.webtufeIndex2025 !== null);
    const latestTuik = [...benchPoints].reverse().find((pt) => pt.tuikIndex2025 !== null);
    return {
      hu: latestHu
        ? { label: latestHu.label, value: latestHu.index2025!, pct: latestHu.index2025! - 100 }
        : null,
      wt: latestWt
        ? {
            label: latestWt.label,
            value: latestWt.webtufeIndex2025!,
            pct: latestWt.webtufeIndex2025! - 100,
          }
        : null,
      tuik: latestTuik
        ? {
            label: latestTuik.label,
            value: latestTuik.tuikIndex2025!,
            pct: latestTuik.tuikIndex2025! - 100,
          }
        : null,
    };
  }, [report.timeline]);

  const chartData = useMemo(() => {
    if (mode === 'benchmark_2025') {
      return report.timeline.filter((pt) => pt.period >= '2025-01');
    }
    let slice = report.timeline;
    if (mode === 'yoy') {
      slice = slice.filter((pt) => pt.yoy !== null);
    }
    if (range === '2y') return slice.slice(-24);
    if (range === '1y') return slice.slice(-12);
    return slice;
  }, [report.timeline, mode, range]);

  const chartTitle =
    mode === 'index'
      ? 'Şekil 1 · HÜ-TÜFE Birleşik Fiyat Endeksi (Ocak 2023 = 100)'
      : mode === 'yoy'
      ? 'Şekil 1 · HÜ-TÜFE vs Web TÜFE & TÜİK Yıllık Enflasyon (%)'
      : 'Şekil 1 · Kümülatif Enflasyon Kıyaslaması: HÜ-TÜFE vs Web TÜFE vs TÜİK (Oca 2025 = 100)';

  const chartSubtitle =
    mode === 'index'
      ? 'Resmi kampüs/Ankara tarifeleri ve Web TÜFE Gıda zinciriyle hesaplanan aylık Laspeyres endeksi.'
      : mode === 'yoy'
      ? 'Aynı ayın bir önceki yıla göre yüzdesel değişimi; 2026 dönemi için Web TÜFE ve TÜİK serileriyle kıyaslamalı.'
      : `Web TÜFE kamuya açık değerlendirme raporları (Şub 2025 – ${formatPeriodShort(report.latestWebTufePeriod)}) ile ortak tabanda (Oca 2025 = 100) kıyas.`;

  const legendItems: ChartLegendItem[] = useMemo(() => {
    if (mode === 'index') {
      return [{ label: 'HÜ-TÜFE (Oca 2023 = 100)', color: '#B497FF' }];
    }
    if (mode === 'yoy') {
      return [
        { label: 'HÜ-TÜFE', color: '#B497FF' },
        { label: 'Web TÜFE', color: '#F56665', dashed: true },
        { label: 'TÜİK Resmi', color: '#F5B971' },
      ];
    }
    return [
      { label: 'HÜ-TÜFE', color: '#B497FF' },
      { label: 'Web TÜFE', color: '#F56665' },
      { label: 'TÜİK Resmi', color: '#F5B971', dashed: true },
    ];
  }, [mode]);

  return (
    <section id="ozet" className="scroll-mt-[112px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[84px]">
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            01 · GENEL EĞİLİM VE KARŞILAŞTIRMA
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
            HÜ-TÜFE Genel Seyri ve Web TÜFE / TÜİK Kıyaslaması
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* ZenRows .seg-control pill switcher */}
          <div
            role="tablist"
            aria-label="Grafik görünümü"
            className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto text-[11.5px] sm:text-[12.5px]"
          >
            {(
              [
                ['benchmark_2025', '2025–26 Kıyas', '2025–26 Kıyas'],
                ['index', 'Endeks', 'Endeks (2023=100)'],
                ['yoy', 'Yıllık (%)', 'Yıllık Enflasyon (%)'],
              ] as const
            ).map(([id, mobileLabel, desktopLabel]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => setMode(id)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors sm:px-4 ${
                  mode === id
                    ? 'bg-white text-[#1D1612]'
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
                  ['2y', '2 Yıl'],
                  ['1y', '2026'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRange(id)}
                  className={`whitespace-nowrap rounded-full px-2.5 py-1.5 font-mono-code font-semibold transition-colors sm:px-3 ${
                    range === id
                      ? 'bg-white text-[#1D1612]'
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
      <div className="zen-card rounded-[18px] p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3.5 sm:mb-5">
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[15px]">
              {chartTitle}
            </h3>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[#A19A96] sm:text-[12.5px]">
              {chartSubtitle}
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-[#352F2C] bg-white/[0.03] px-2.5 py-0.5 font-mono-code text-[10.5px] text-[#B6AFAB] sm:text-[11px]">
            {report.weightProfile === 'tuik_2026' ? 'TÜİK 2026 ORANTILI' : 'ÖĞRENCİ SEPETİ'}
          </span>
        </div>

        {/* Compact 3-up Benchmark KPI Cards on Mobile & Desktop */}
        {mode === 'benchmark_2025' && (
          <div className="mb-4 grid grid-cols-3 gap-2 sm:mb-5 sm:gap-2.5">
            {benchmarkSummary.hu && (
              <div className="flex flex-col justify-between rounded-[14px] border border-[#352F2C] bg-[#1A1512] px-2.5 py-2 sm:flex-row sm:items-center sm:px-3.5 sm:py-2.5">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#B497FF] sm:h-2.5 sm:w-2.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#FDF5F1] sm:text-[12.5px]">HÜ-TÜFE</p>
                    <p className="hidden font-mono-code text-[10px] text-[#A19A96] sm:block">
                      {benchmarkSummary.hu.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="mt-1 font-mono-code tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[13.5px] font-semibold text-[#B497FF] sm:text-[14.5px]">
                    {formatNumber(benchmarkSummary.hu.value, 2)}
                  </p>
                  <p className="text-[10px] text-[#CDC6C1] sm:text-[10.5px]">
                    {formatPct(benchmarkSummary.hu.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.wt && (
              <div className="flex flex-col justify-between rounded-[14px] border border-[#352F2C] bg-[#1A1512] px-2.5 py-2 sm:flex-row sm:items-center sm:px-3.5 sm:py-2.5">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#F56665] sm:h-2.5 sm:w-2.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#FDF5F1] sm:text-[12.5px]">Web TÜFE</p>
                    <p className="hidden font-mono-code text-[10px] text-[#A19A96] sm:block">
                      {benchmarkSummary.wt.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="mt-1 font-mono-code tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[13.5px] font-semibold text-[#F56665] sm:text-[14.5px]">
                    {formatNumber(benchmarkSummary.wt.value, 2)}
                  </p>
                  <p className="text-[10px] text-[#CDC6C1] sm:text-[10.5px]">
                    {formatPct(benchmarkSummary.wt.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.tuik && (
              <div className="flex flex-col justify-between rounded-[14px] border border-[#352F2C] bg-[#1A1512] px-2.5 py-2 sm:flex-row sm:items-center sm:px-3.5 sm:py-2.5">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5B971] sm:h-2.5 sm:w-2.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#FDF5F1] sm:text-[12.5px]">TÜİK Resmi</p>
                    <p className="hidden font-mono-code text-[10px] text-[#A19A96] sm:block">
                      {benchmarkSummary.tuik.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="mt-1 font-mono-code tabular-nums sm:mt-0 sm:text-right">
                  <p className="text-[13.5px] font-semibold text-[#F5B971] sm:text-[14.5px]">
                    {formatNumber(benchmarkSummary.tuik.value, 2)}
                  </p>
                  <p className="text-[10px] text-[#CDC6C1] sm:text-[10.5px]">
                    {formatPct(benchmarkSummary.tuik.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <InteractiveChartFrame
          title={chartTitle}
          subtitle={chartSubtitle}
          pointCount={chartData.length}
          heightClass="h-[280px] sm:h-[340px]"
          minPointPx={28}
          legendItems={legendItems}
        >
          {({ isExpanded, isCompactViewport, tickGap, yAxisWidth, zoom }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              {mode === 'index' ? (
                <AreaChart
                  data={chartData}
                  margin={{ top: 10, right: isCompactViewport ? 10 : 16, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="zenPurpleGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#9B72FF" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#9B72FF" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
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
                    width={yAxisWidth}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-mono-code text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)}
                          </p>
                          <div className="mt-1.5 space-y-1 font-mono-code tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans text-[#CDC6C1]">HÜ-TÜFE Endeks:</span>
                              <strong className="text-[#B497FF]">
                                {formatNumber(pt.index2023, 2)}
                              </strong>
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
                  <Area
                    type="monotone"
                    dataKey="index2023"
                    name="HÜ-TÜFE (Oca 2023 = 100)"
                    stroke="#B497FF"
                    strokeWidth={2.5}
                    fill="url(#zenPurpleGrad)"
                    dot={zoom >= 2 ? { r: 2.5, fill: '#B497FF' } : false}
                    activeDot={{ r: 4.5, fill: '#B497FF', stroke: '#1A1512', strokeWidth: 2 }}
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
                </AreaChart>
              ) : mode === 'yoy' ? (
                <LineChart
                  data={chartData}
                  margin={{ top: 10, right: isCompactViewport ? 10 : 16, left: 0, bottom: 0 }}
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
                    tickFormatter={(v) => `%${v}`}
                    width={yAxisWidth + 2}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-mono-code text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)}
                          </p>
                          <div className="mt-1.5 space-y-1 font-mono-code tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans font-medium text-[#B497FF]">HÜ-TÜFE Yıllık:</span>
                              <strong className="text-[#FDF5F1]">{formatPct(pt.yoy, 2)}</strong>
                            </p>
                            {pt.webtufeYoY !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F56665]">Web TÜFE Yıllık:</span>
                                <strong className="text-[#FDF5F1]">
                                  {formatPct(pt.webtufeYoY, 2)}
                                </strong>
                              </p>
                            )}
                            {pt.tuikYoY !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F5B971]">TÜİK Yıllık:</span>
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
                    name="HÜ-TÜFE Yıllık (%)"
                    stroke="#B497FF"
                    strokeWidth={2.5}
                    dot={zoom >= 2 ? { r: 2.5, fill: '#B497FF' } : false}
                    activeDot={{ r: 4.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="webtufeYoY"
                    name="Web TÜFE Yıllık (%)"
                    stroke="#F56665"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={{ r: 2.5, fill: '#F56665' }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="tuikYoY"
                    name="TÜİK Resmi Yıllık (%)"
                    stroke="#F5B971"
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: '#F5B971' }}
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
                  margin={{ top: 10, right: isCompactViewport ? 10 : 16, left: 0, bottom: 0 }}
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
                    domain={['auto', 'auto']}
                    width={yAxisWidth}
                  />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="max-w-[230px] rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                          <p className="font-mono-code text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                            {formatPeriodFull(pt.period)} · Oca 2025 = 100
                          </p>
                          <div className="mt-1.5 space-y-1 font-mono-code tabular-nums">
                            <p className="flex items-center justify-between gap-3 sm:gap-4">
                              <span className="font-sans font-medium text-[#B497FF]">HÜ-TÜFE:</span>
                              <strong className="text-[#FDF5F1]">
                                {formatNumber(pt.index2025, 2)}
                              </strong>
                            </p>
                            {pt.webtufeIndex2025 !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F56665]">Web TÜFE:</span>
                                <strong className="text-[#FDF5F1]">
                                  {formatNumber(pt.webtufeIndex2025, 2)}
                                </strong>
                              </p>
                            )}
                            {pt.tuikIndex2025 !== null && (
                              <p className="flex items-center justify-between gap-3 sm:gap-4">
                                <span className="font-sans font-medium text-[#F5B971]">TÜİK Resmi:</span>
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
                    dataKey="index2025"
                    name="HÜ-TÜFE (Oca 2025 = 100)"
                    stroke="#B497FF"
                    strokeWidth={2.5}
                    dot={isCompactViewport && zoom <= 1.2 ? false : { r: 2.5, fill: '#B497FF' }}
                    activeDot={{ r: 4.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="webtufeIndex2025"
                    name="Web TÜFE (Oca 2025 = 100)"
                    stroke="#F56665"
                    strokeWidth={2.2}
                    dot={isCompactViewport && zoom <= 1.2 ? false : { r: 2.5, fill: '#F56665' }}
                    activeDot={{ r: 4.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="tuikIndex2025"
                    name="TÜİK Resmi (Oca 2025 = 100)"
                    stroke="#F5B971"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={isCompactViewport && zoom <= 1.2 ? false : { r: 2.5, fill: '#F5B971' }}
                    activeDot={{ r: 4.5 }}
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
