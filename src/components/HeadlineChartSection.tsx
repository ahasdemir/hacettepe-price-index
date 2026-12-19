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
    <section id="ozet" className="border-t border-[#E8E3DB] pt-8">
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-xs font-bold tracking-wider text-[#961D29]">
              01
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
              GENEL EĞİLİM VE KARŞILAŞTIRMA
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl">
            HÜ-TÜFE Genel Seyri ve Web TÜFE / TÜİK Karşılaştırması
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Grafik görünümü"
            className="inline-flex rounded-lg border border-[#E8E3DB] bg-white p-0.5 text-[12px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'index'}
              onClick={() => setMode('index')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                mode === 'index'
                  ? 'bg-[#F9EBEB] text-[#961D29]'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Endeks (2023=100)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'yoy'}
              onClick={() => setMode('yoy')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                mode === 'yoy'
                  ? 'bg-[#F9EBEB] text-[#961D29]'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              Yıllık Enflasyon (%)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'benchmark_2025'}
              onClick={() => setMode('benchmark_2025')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                mode === 'benchmark_2025'
                  ? 'bg-[#F9EBEB] text-[#961D29]'
                  : 'text-[#52525B] hover:text-[#18181B]'
              }`}
            >
              2025–26 Kıyas
            </button>
          </div>

          {mode !== 'benchmark_2025' && (
            <div
              role="group"
              aria-label="Zaman aralığı"
              className="inline-flex rounded-lg border border-[#E8E3DB] bg-white p-0.5 text-[12px]"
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
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    range === id
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#52525B] hover:text-[#18181B]'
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
      <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#F0ECE4] pb-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[#18181B]">
              {mode === 'index' && 'Şekil 1 · HÜ-TÜFE Birleşik Fiyat Endeksi (Ocak 2023 = 100)'}
              {mode === 'yoy' && 'Şekil 1 · HÜ-TÜFE vs Web TÜFE & TÜİK Yıllık Enflasyon (%)'}
              {mode === 'benchmark_2025' &&
                'Şekil 1 · Kümülatif Enflasyon Kıyaslaması: HÜ-TÜFE vs Web TÜFE vs TÜİK (Ocak 2025 = 100)'}
            </h3>
            <p className="mt-0.5 text-[12px] text-[#71717A]">
              {mode === 'index' &&
                'Resmi kampüs/Ankara tarifeleri ve Web TÜFE Gıda zinciriyle hesaplanan aylık Laspeyres endeksi.'}
              {mode === 'yoy' &&
                'Aynı ayın bir önceki yıla göre yüzdesel değişimi; 2026 dönemi için Web TÜFE ve TÜİK yıllık serileriyle kıyaslamalı.'}
              {mode === 'benchmark_2025' &&
                'Web TÜFE kamuya açık değerlendirme raporları (Şub 2025 – Ara 2026) ile ortak tabanda (Oca 2025 = 100) kümülatif kıyas.'}
            </p>
          </div>
          <span className="rounded bg-[#F3F0EA] px-2 py-0.5 text-[11px] font-medium text-[#52525B]">
            Ağırlık: {report.weightProfile === 'tuik_2026' ? 'TÜİK 2026 Orantılı' : 'Öğrenci Sepeti'}
          </span>
        </div>

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'index' ? (
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="huIndexGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#961D29" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#961D29" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8E3DB' }}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={false}
                  width={46}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#E8E3DB] bg-white px-3.5 py-2.5 text-[12px] shadow-sm">
                        <p className="font-semibold text-[#18181B]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="text-[#52525B]">HÜ-TÜFE Endeks:</span>
                            <strong className="text-[#961D29]">
                              {formatNumber(pt.index2023, 2)}
                            </strong>
                          </p>
                          {pt.mom !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#52525B]">Aylık Değişim:</span>
                              <span>{formatPct(pt.mom, 2, true)}</span>
                            </p>
                          )}
                          {pt.yoy !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#52525B]">Yıllık Enflasyon:</span>
                              <span className="font-medium">{formatPct(pt.yoy, 2)}</span>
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
                  stroke="#961D29"
                  strokeWidth={2.5}
                  fill="url(#huIndexGrad)"
                  dot={false}
                  activeDot={{ r: 4.5, fill: '#961D29', stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            ) : mode === 'yoy' ? (
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8E3DB' }}
                  minTickGap={22}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `%${v}`}
                  width={48}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#E8E3DB] bg-white px-3.5 py-2.5 text-[12px] shadow-sm">
                        <p className="font-semibold text-[#18181B]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="text-[#961D29] font-medium">HÜ-TÜFE Yıllık:</span>
                            <strong>{formatPct(pt.yoy, 2)}</strong>
                          </p>
                          {pt.webtufeYoY !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#D97706] font-medium">Web TÜFE Yıllık:</span>
                              <strong>{formatPct(pt.webtufeYoY, 2)}</strong>
                            </p>
                          )}
                          {pt.tuikYoY !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="text-[#1D4ED8] font-medium">TÜİK Yıllık:</span>
                              <strong>{formatPct(pt.tuikYoY, 2)}</strong>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Line
                  type="monotone"
                  dataKey="yoy"
                  name="HÜ-TÜFE Yıllık (%)"
                  stroke="#961D29"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="webtufeYoY"
                  name="Web TÜFE Yıllık (%)"
                  stroke="#D97706"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 2.5 }}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="tuikYoY"
                  name="TÜİK Resmi Yıllık (%)"
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                  connectNulls
                />
              </LineChart>
            ) : (
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8E3DB' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={false}
                  domain={['auto', 'auto']}
                  width={46}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#E8E3DB] bg-white px-3.5 py-2.5 text-[12px] shadow-sm">
                        <p className="font-semibold text-[#18181B]">
                          {formatPeriodFull(pt.period)} (Oca 2025 = 100)
                        </p>
                        <div className="mt-1.5 space-y-1 tabular-nums">
                          <p className="flex items-center justify-between gap-4">
                            <span className="font-medium text-[#961D29]">HÜ-TÜFE:</span>
                            <strong>{formatNumber(pt.index2025, 2)}</strong>
                          </p>
                          {pt.webtufeIndex2025 !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#D97706]">Web TÜFE:</span>
                              <strong>{formatNumber(pt.webtufeIndex2025, 2)}</strong>
                            </p>
                          )}
                          {pt.tuikIndex2025 !== null && (
                            <p className="flex items-center justify-between gap-4">
                              <span className="font-medium text-[#1D4ED8]">TÜİK Resmi:</span>
                              <strong>{formatNumber(pt.tuikIndex2025, 2)}</strong>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Line
                  type="monotone"
                  dataKey="index2025"
                  name="HÜ-TÜFE (Oca 2025 = 100)"
                  stroke="#961D29"
                  strokeWidth={2.5}
                  dot={{ r: 2.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="webtufeIndex2025"
                  name="Web TÜFE (Oca 2025 = 100)"
                  stroke="#D97706"
                  strokeWidth={2.2}
                  dot={{ r: 2.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="tuikIndex2025"
                  name="TÜİK Resmi (Oca 2025 = 100)"
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
