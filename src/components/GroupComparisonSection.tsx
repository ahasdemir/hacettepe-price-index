import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GroupId, IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull, formatPoints } from '../utils/format';

interface GroupComparisonSectionProps {
  report: IndexReport;
  onSelectGroupInExplorer: (groupId: GroupId) => void;
}

export function GroupComparisonSection({
  report,
  onSelectGroupInExplorer,
}: GroupComparisonSectionProps) {
  const [selectedGroups, setSelectedGroups] = useState<GroupId[]>(
    report.groups.map((g) => g.id)
  );
  const [metric, setMetric] = useState<'index' | 'yoy'>('index');

  const toggleGroup = (id: GroupId) => {
    setSelectedGroups((prev) => {
      if (prev.includes(id)) {
        return prev.length === 1 ? prev : prev.filter((g) => g !== id);
      }
      return [...prev, id];
    });
  };

  const multiSeriesData = useMemo(() => {
    const base =
      metric === 'yoy'
        ? report.timeline.filter((pt) => pt.yoy !== null)
        : report.timeline;
    return base.map((pt) => {
      const row: Record<string, string | number | null> = {
        period: pt.period,
        label: pt.label,
      };
      for (const g of report.groups) {
        row[g.id] =
          metric === 'index'
            ? Number(pt.groupIndices[g.id].toFixed(2))
            : pt.groupYoY[g.id] !== null
            ? Number(pt.groupYoY[g.id]!.toFixed(2))
            : null;
      }
      return row;
    });
  }, [report.timeline, report.groups, metric]);

  const contributionData = useMemo(() => {
    return report.groups
      .map((g) => ({
        id: g.id,
        name: g.shortName,
        fullName: g.name,
        color: g.color,
        contrib: Number((report.latestHeadline.groupYoYContrib[g.id] ?? 0).toFixed(2)),
        yoy: Number((g.latestYoY ?? 0).toFixed(2)),
        weight:
          report.weightProfile === 'tuik_2026'
            ? g.tuik2026NormalizedWeight
            : g.studentBudgetWeight,
      }))
      .sort((a, b) => b.contrib - a.contrib);
  }, [report]);

  const monthlyShockData = useMemo(() => {
    return report.timeline.slice(-24).map((pt) => ({
      period: pt.period,
      label: pt.label,
      mom: pt.mom ?? 0,
    }));
  }, [report.timeline]);

  return (
    <section id="harcama-gruplari" className="border-t border-[#E8E3DB] pt-8">
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-xs font-bold tracking-wider text-[#961D29]">
              02
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
              HARCAMA GRUPLARI ANALİZİ
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl">
            Harcama Gruplarına Göre Tarihsel Gelişim ve Enflasyona Katkı
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Harcama grubu metriği"
          className="inline-flex rounded-lg border border-[#E8E3DB] bg-white p-0.5 text-[12px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'index'}
            onClick={() => setMetric('index')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              metric === 'index'
                ? 'bg-[#F9EBEB] text-[#961D29]'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            Endeks (2023=100)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'yoy'}
            onClick={() => setMetric('yoy')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              metric === 'yoy'
                ? 'bg-[#F9EBEB] text-[#961D29]'
                : 'text-[#52525B] hover:text-[#18181B]'
            }`}
          >
            Yıllık Değişim (%)
          </button>
        </div>
      </div>

      {/* Main Multi-Group Historical Chart */}
      <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#F0ECE4] pb-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[#18181B]">
              Şekil 2 · 6 Ana Harcama Grubunun Tarihsel Karşılaştırması
            </h3>
            <p className="mt-0.5 text-[12px] text-[#71717A]">
              Grupları filtrelemek için aşağıdaki etiketlere tıklayabilirsiniz.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedGroups(report.groups.map((g) => g.id))}
            className="text-[12px] font-medium text-[#961D29] hover:underline"
          >
            Tümünü Göster
          </button>
        </div>

        {/* Interactive Group Filter Chips */}
        <div className="mb-4 flex flex-wrap gap-2">
          {report.groups.map((g) => {
            const active = selectedGroups.includes(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggleGroup(g.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                  active
                    ? 'border-[#18181B]/20 bg-[#FAF8F5] text-[#18181B]'
                    : 'border-[#E8E3DB] bg-white text-[#A1A1AA]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: active ? g.color : '#D4D4D8' }}
                  aria-hidden="true"
                />
                <span>{g.shortName}</span>
                <span className="tabular-nums text-[11px] text-[#71717A]">
                  {formatPct(g.latestYoY, 1)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={multiSeriesData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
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
                tickFormatter={(v) => (metric === 'yoy' ? `%${v}` : String(v))}
                width={48}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const period = payload[0].payload.period as string;
                  const sorted = [...payload].sort(
                    (a, b) => Number(b.value ?? 0) - Number(a.value ?? 0)
                  );
                  return (
                    <div className="rounded-lg border border-[#E8E3DB] bg-white px-3.5 py-2.5 text-[12px] shadow-sm">
                      <p className="mb-1.5 font-semibold text-[#18181B]">
                        {formatPeriodFull(period)}
                      </p>
                      <div className="space-y-1 tabular-nums">
                        {sorted.map((entry) => (
                          <p
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-5"
                          >
                            <span className="inline-flex items-center gap-1.5 text-[#3F3F46]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: entry.color }}
                              />
                              {entry.name}
                            </span>
                            <strong className="text-[#18181B]">
                              {metric === 'yoy'
                                ? formatPct(Number(entry.value), 1)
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
                .map((g) => (
                  <Line
                    key={g.id}
                    type="monotone"
                    dataKey={g.id}
                    name={g.shortName}
                    stroke={g.color}
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Secondary 2-Column Figures: Contributions & Monthly Shock Calendar */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Şekil 3: Contribution to Annual Inflation */}
        <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
          <div className="mb-4 border-b border-[#F0ECE4] pb-3">
            <h3 className="text-[14px] font-semibold text-[#18181B]">
              Şekil 3 · Yıllık Enflasyona Puan Katkısı (Aralık 2026)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#71717A]">
              Tüm grupların katkıları toplamı manşet yıllık enflasyona (
              {formatPct(report.latestHeadline.yoy, 2)}) eşittir.
            </p>
          </div>

          <div className="space-y-3">
            {contributionData.map((row) => {
              const maxContrib = Math.max(...contributionData.map((d) => d.contrib), 1);
              const pctWidth = Math.max(4, (row.contrib / maxContrib) * 100);
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => onSelectGroupInExplorer(row.id)}
                  className="group block w-full rounded-lg p-1.5 text-left transition-colors hover:bg-[#FAF8F5]"
                >
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="font-medium text-[#18181B] group-hover:text-[#961D29]">
                      {row.fullName}
                    </span>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="text-[11px] text-[#71717A]">
                        Ağırlık %{formatNumber(row.weight, 1)} · Yıllık {formatPct(row.yoy, 1)}
                      </span>
                      <span className="min-w-[88px] whitespace-nowrap text-right font-semibold text-[#18181B]">
                        {formatPoints(row.contrib, 2)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#F3F0EA]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pctWidth}%`, backgroundColor: row.color }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Şekil 4: Monthly Shocks (Last 24 Months) */}
        <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
          <div className="mb-4 border-b border-[#F0ECE4] pb-3">
            <h3 className="text-[14px] font-semibold text-[#18181B]">
              Şekil 4 · Aylık Enflasyon Şok Takvimi (Son 24 Ay, %)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#71717A]">
              Eylül (yurt/yemekhane), Ocak ve Ağustos (EGO/dolmuş) tarife sıçramaları belirginleşir.
            </p>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlyShockData}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8E3DB' }}
                  interval={2}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#71717A' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `%${v}`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-[#E8E3DB] bg-white px-3 py-2 text-[12px] shadow-sm tabular-nums">
                        <p className="font-semibold text-[#18181B]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <p className="mt-0.5 text-[#961D29] font-semibold">
                          Aylık: {formatPct(pt.mom, 2, true)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="mom" radius={[4, 4, 0, 0]}>
                  {monthlyShockData.map((entry, idx) => {
                    const isLatest = idx === monthlyShockData.length - 1;
                    const isSpike = entry.mom >= 4.0;
                    return (
                      <Cell
                        key={entry.period}
                        fill={
                          isLatest
                            ? '#961D29'
                            : isSpike
                            ? '#B91C1C'
                            : 'rgba(150, 29, 41, 0.42)'
                        }
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}
