import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull } from '../utils/format';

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

  return (
    <section id="ozet" className="border-t border-[#2E2824] pt-12">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            01 · GENEL EĞİLİM VE KARŞILAŞTIRMA
          </p>
          <h2 className="font-display mt-1.5 text-2xl font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            HÜ-TÜFE Genel Seyri ve Web TÜFE / TÜİK Kıyaslaması
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* ZenRows white-active pill switcher */}
          <div
            role="tablist"
            aria-label="Grafik görünümü"
            className="inline-flex rounded-full border border-[#352F2C] bg-[#221D1A] p-1 text-[12px]"
          >
            {(
              [
                ['benchmark_2025', '2025–26 Kıyas'],
                ['index', 'Endeks (2023=100)'],
                ['yoy', 'Yıllık Enflasyon (%)'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => setMode(id)}
                className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
                  mode === id
                    ? 'bg-[#FDF5F1] text-[#1D1612]'
                    : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode !== 'benchmark_2025' && (
            <div
              role="group"
              aria-label="Zaman aralığı"
              className="inline-flex rounded-full border border-[#352F2C] bg-[#221D1A] p-1 text-[12px]"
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
                  className={`rounded-full px-3 py-1.5 font-mono-code font-medium transition-colors ${
                    range === id
                      ? 'bg-[#7C4FE8] text-white'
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
      <div className="zen-card rounded-[18px] p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3.5">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
              {mode === 'index' && 'Şekil 1 · HÜ-TÜFE Birleşik Fiyat Endeksi (Ocak 2023 = 100)'}
              {mode === 'yoy' && 'Şekil 1 · HÜ-TÜFE vs Web TÜFE & TÜİK Yıllık Enflasyon (%)'}
              {mode === 'benchmark_2025' &&
                'Şekil 1 · Kümülatif Enflasyon Kıyaslaması: HÜ-TÜFE vs Web TÜFE vs TÜİK (Ocak 2025 = 100)'}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-[#A19A96]">
              {mode === 'index' &&
                'Resmi kampüs/Ankara tarifeleri ve Web TÜFE Gıda zinciriyle hesaplanan aylık Laspeyres endeksi.'}
              {mode === 'yoy' &&
                'Aynı ayın bir önceki yıla göre yüzdesel değişimi; 2026 dönemi için Web TÜFE ve TÜİK serileriyle kıyaslamalı.'}
              {mode === 'benchmark_2025' &&
                'Web TÜFE kamuya açık değerlendirme raporları (Şub 2025 – Ara 2026) ile ortak tabanda (Oca 2025 = 100) kıyas.'}
            </p>
          </div>
          <span className="rounded-full border border-[#352F2C] bg-[#27221E] px-2.5 py-0.5 font-mono-code text-[11px] text-[#B6AFAB]">
            {report.weightProfile === 'tuik_2026' ? 'TÜİK 2026 ORANTILI' : 'ÖĞRENCİ SEPETİ'}
          </span>
        </div>

        {mode === 'benchmark_2025' && (
          <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {benchmarkSummary.hu && (
              <div className="flex items-center justify-between rounded-xl border border-[#352F2C] bg-[#1A1512] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#B497FF]" aria-hidden="true" />
                  <div>
                    <p className="text-[12px] font-medium text-[#FDF5F1]">HÜ-TÜFE</p>
                    <p className="font-mono-code text-[10px] text-[#A19A96]">
                      {benchmarkSummary.hu.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono-code tabular-nums">
                  <p className="text-[14px] font-semibold text-[#B497FF]">
                    {formatNumber(benchmarkSummary.hu.value, 2)}
                  </p>
                  <p className="text-[10.5px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.hu.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.wt && (
              <div className="flex items-center justify-between rounded-xl border border-[#352F2C] bg-[#1A1512] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F56665]" aria-hidden="true" />
                  <div>
                    <p className="text-[12px] font-medium text-[#FDF5F1]">Web TÜFE</p>
                    <p className="font-mono-code text-[10px] text-[#A19A96]">
                      {benchmarkSummary.wt.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono-code tabular-nums">
                  <p className="text-[14px] font-semibold text-[#F56665]">
                    {formatNumber(benchmarkSummary.wt.value, 2)}
                  </p>
                  <p className="text-[10.5px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.wt.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
            {benchmarkSummary.tuik && (
              <div className="flex items-center justify-between rounded-xl border border-[#352F2C] bg-[#1A1512] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F5B971]" aria-hidden="true" />
                  <div>
                    <p className="text-[12px] font-medium text-[#FDF5F1]">TÜİK Resmi</p>
                    <p className="font-mono-code text-[10px] text-[#A19A96]">
                      {benchmarkSummary.tuik.label} · Oca 25=100
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono-code tabular-nums">
                  <p className="text-[14px] font-semibold text-[#F5B971]">
                    {formatNumber(benchmarkSummary.tuik.value, 2)}
                  </p>
                  <p className="text-[10.5px] text-[#CDC6C1]">
                    {formatPct(benchmarkSummary.tuik.pct, 1, true)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'index' ? (
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="zenPurpleGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#9B72FF" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#9B72FF" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3.5 py-2.5 text-[12px] shadow-xl">
                        <p className="font-mono-code text-[11px] font-semibold uppercase text-[#A19A96]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="text-[#CDC6C1]">HÜ-TÜFE Endeks:</span>
                            <strong className="text-[#B497FF]">
                              {formatNumber(pt.index2023, 2)}
                            </strong>
                          </p>
                          {pt.mom !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#CDC6C1]">Aylık Değişim:</span>
                              <span className="text-[#FDF5F1]">{formatPct(pt.mom, 2, true)}</span>
                            </p>
                          )}
                          {pt.yoy !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#CDC6C1]">Yıllık Enflasyon:</span>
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
                  dot={false}
                  activeDot={{ r: 4.5, fill: '#B497FF', stroke: '#1A1512', strokeWidth: 2 }}
                />
              </AreaChart>
            ) : mode === 'yoy' ? (
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  minTickGap={22}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `%${v}`}
                  width={50}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3.5 py-2.5 text-[12px] shadow-xl">
                        <p className="font-mono-code text-[11px] font-semibold uppercase text-[#A19A96]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="font-medium text-[#B497FF]">HÜ-TÜFE Yıllık:</span>
                            <strong className="text-[#FDF5F1]">{formatPct(pt.yoy, 2)}</strong>
                          </p>
                          {pt.webtufeYoY !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#F56665]">Web TÜFE Yıllık:</span>
                              <strong className="text-[#FDF5F1]">
                                {formatPct(pt.webtufeYoY, 2)}
                              </strong>
                            </p>
                          )}
                          {pt.tuikYoY !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#F5B971]">TÜİK Yıllık:</span>
                              <strong className="text-[#FDF5F1]">{formatPct(pt.tuikYoY, 2)}</strong>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: '#CDC6C1' }} />
                <Line
                  type="monotone"
                  dataKey="yoy"
                  name="HÜ-TÜFE Yıllık (%)"
                  stroke="#B497FF"
                  strokeWidth={2.5}
                  dot={false}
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
              </LineChart>
            ) : (
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={false}
                  domain={['auto', 'auto']}
                  width={48}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3.5 py-2.5 text-[12px] shadow-xl">
                        <p className="font-mono-code text-[11px] font-semibold uppercase text-[#A19A96]">
                          {formatPeriodFull(pt.period)} · Oca 2025 = 100
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="font-medium text-[#B497FF]">HÜ-TÜFE:</span>
                            <strong className="text-[#FDF5F1]">
                              {formatNumber(pt.index2025, 2)}
                            </strong>
                          </p>
                          {pt.webtufeIndex2025 !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#F56665]">Web TÜFE:</span>
                              <strong className="text-[#FDF5F1]">
                                {formatNumber(pt.webtufeIndex2025, 2)}
                              </strong>
                            </p>
                          )}
                          {pt.tuikIndex2025 !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#F5B971]">TÜİK Resmi:</span>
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
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: '#CDC6C1' }} />
                <Line
                  type="monotone"
                  dataKey="index2025"
                  name="HÜ-TÜFE (Oca 2025 = 100)"
                  stroke="#B497FF"
                  strokeWidth={2.5}
                  dot={{ r: 2.5, fill: '#B497FF' }}
                />
                <Line
                  type="monotone"
                  dataKey="webtufeIndex2025"
                  name="Web TÜFE (Oca 2025 = 100)"
                  stroke="#F56665"
                  strokeWidth={2.2}
                  dot={{ r: 2.5, fill: '#F56665' }}
                />
                <Line
                  type="monotone"
                  dataKey="tuikIndex2025"
                  name="TÜİK Resmi (Oca 2025 = 100)"
                  stroke="#F5B971"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 2.5, fill: '#F5B971' }}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
