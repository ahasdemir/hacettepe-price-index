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
  const [mode, setMode] = useState<ChartMode>('index');
  const [range, setRange] = useState<RangeMode>('all');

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
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#7ADAE6]">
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
                ['index', 'Endeks (2023=100)'],
                ['yoy', 'Yıllık Enflasyon (%)'],
                ['benchmark_2025', '2025–26 Kıyas'],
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
                      ? 'bg-[#7ADAE6] text-[#1D1612]'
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

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'index' ? (
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="zenTealGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7ADAE6" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#7ADAE6" stopOpacity={0.0} />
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
                            <strong className="text-[#7ADAE6]">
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
                  stroke="#7ADAE6"
                  strokeWidth={2.5}
                  fill="url(#zenTealGrad)"
                  dot={false}
                  activeDot={{ r: 4.5, fill: '#7ADAE6', stroke: '#1A1512', strokeWidth: 2 }}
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
                            <span className="font-medium text-[#7ADAE6]">HÜ-TÜFE Yıllık:</span>
                            <strong className="text-[#FDF5F1]">{formatPct(pt.yoy, 2)}</strong>
                          </p>
                          {pt.webtufeYoY !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#B4A0FF]">Web TÜFE Yıllık:</span>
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
                  stroke="#7ADAE6"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="webtufeYoY"
                  name="Web TÜFE Yıllık (%)"
                  stroke="#B4A0FF"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 2.5, fill: '#B4A0FF' }}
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
                            <span className="font-medium text-[#7ADAE6]">HÜ-TÜFE:</span>
                            <strong className="text-[#FDF5F1]">
                              {formatNumber(pt.index2025, 2)}
                            </strong>
                          </p>
                          {pt.webtufeIndex2025 !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#B4A0FF]">Web TÜFE:</span>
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
                  stroke="#7ADAE6"
                  strokeWidth={2.5}
                  dot={{ r: 2.5, fill: '#7ADAE6' }}
                />
                <Line
                  type="monotone"
                  dataKey="webtufeIndex2025"
                  name="Web TÜFE (Oca 2025 = 100)"
                  stroke="#B4A0FF"
                  strokeWidth={2.2}
                  dot={{ r: 2.5, fill: '#B4A0FF' }}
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
