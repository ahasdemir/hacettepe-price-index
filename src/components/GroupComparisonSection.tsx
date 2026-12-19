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
    <section id="harcama-gruplari" className="border-t border-[#2E2824] pt-12">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            02 · HARCAMA GRUPLARI ANALİZİ
          </p>
          <h2 className="font-display mt-1.5 text-2xl font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            Harcama Gruplarına Göre Tarihsel Gelişim ve Enflasyona Katkı
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Harcama grubu metriği"
          className="inline-flex rounded-full border border-[#352F2C] bg-[#221D1A] p-1 text-[12px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'index'}
            onClick={() => setMetric('index')}
            className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
              metric === 'index'
                ? 'bg-[#FDF5F1] text-[#1D1612]'
                : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
            }`}
          >
            Endeks (2023=100)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={metric === 'yoy'}
            onClick={() => setMetric('yoy')}
            className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
              metric === 'yoy'
                ? 'bg-[#FDF5F1] text-[#1D1612]'
                : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
            }`}
          >
            Yıllık Değişim (%)
          </button>
        </div>
      </div>

      {/* Main Multi-Group Historical Chart */}
      <div className="zen-card rounded-[18px] p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2824] pb-3.5">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
              Şekil 2 · {report.groups.length} Ana Harcama Grubunun Tarihsel Karşılaştırması
            </h3>
            <p className="mt-0.5 text-[12.5px] text-[#A19A96]">
              Grupları filtrelemek için aşağıdaki etiketlere tıklayın.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedGroups(report.groups.map((g) => g.id))}
            className="font-mono-code text-[11.5px] font-medium text-[#B497FF] hover:underline"
          >
            Tümünü Göster
          </button>
        </div>

        {/* Interactive Group Filter Chips */}
        <div className="mb-5 flex flex-wrap gap-2">
          {report.groups.map((g) => {
            const active = selectedGroups.includes(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggleGroup(g.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'border-[#544E4B] bg-[#27221E] text-[#FDF5F1]'
                    : 'border-[#2E2824] bg-transparent text-[#716A66]'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active ? g.color : '#544E4B' }}
                  aria-hidden="true"
                />
                <span>{g.shortName}</span>
                <span className="font-mono-code tabular-nums text-[11px] text-[#A19A96]">
                  {formatPct(g.latestYoY, 1)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={multiSeriesData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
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
                tickFormatter={(v) => (metric === 'yoy' ? `%${v}` : String(v))}
                width={50}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const period = payload[0].payload.period as string;
                  const sorted = [...payload].sort(
                    (a, b) => Number(b.value ?? 0) - Number(a.value ?? 0)
                  );
                  return (
                    <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3.5 py-2.5 text-[12px] shadow-xl">
                      <p className="mb-1.5 font-mono-code text-[11px] font-semibold uppercase text-[#A19A96]">
                        {formatPeriodFull(period)}
                      </p>
                      <div className="space-y-1 tabular-nums">
                        {sorted.map((entry) => (
                          <p
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-5"
                          >
                            <span className="inline-flex items-center gap-1.5 text-[#CDC6C1]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: entry.color }}
                              />
                              {entry.name}
                            </span>
                            <strong className="text-[#FDF5F1]">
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

      {/* Secondary 2-Column Figures */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Şekil 3: Contribution Bars */}
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
              Şekil 3 · Yıllık Enflasyona Puan Katkısı (Aralık 2026)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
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
                  className="group block w-full rounded-xl p-2 text-left transition-colors hover:bg-[#27221E]"
                >
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="font-medium text-[#E7E0DB] group-hover:text-[#B497FF]">
                      {row.fullName}
                    </span>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="hidden font-mono-code text-[11px] text-[#A19A96] sm:inline">
                        w:%{formatNumber(row.weight, 1)} · {formatPct(row.yoy, 1)}
                      </span>
                      <span className="min-w-[88px] whitespace-nowrap text-right font-mono-code font-semibold text-[#FDF5F1]">
                        {formatPoints(row.contrib, 2)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#2E2824]">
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

        {/* Şekil 4: Monthly Shocks */}
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
              Şekil 4 · Aylık Enflasyon Şok Takvimi (Son 24 Ay, %)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Eylül (yurt/yemekhane), Ocak ve Ağustos (EGO/dolmuş) tarife şokları mercan rengiyle
              vurgulanır.
            </p>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlyShockData}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  interval={2}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `%${v}`}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[12px] shadow-xl tabular-nums">
                        <p className="font-mono-code text-[11px] uppercase text-[#A19A96]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <p className="mt-0.5 font-semibold text-[#B497FF]">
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
                            ? '#B497FF'
                            : isSpike
                            ? '#F56665'
                            : 'rgba(155, 114, 255, 0.36)'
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
