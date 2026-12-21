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
import type { GroupId, IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull, formatPoints } from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface GroupComparisonSectionProps {
  report: IndexReport;
  onSelectGroupInExplorer: (groupId: GroupId) => void;
}

const CORE_FOUR_GROUPS: GroupId[] = ['gida', 'barinma', 'ulastirma', 'yemekhane_kafe'];

interface GroupVisualStyle {
  color: string;
  strokeDasharray?: string;
}

const GROUP_VISUALS: Record<GroupId, GroupVisualStyle> = {
  gida: { color: '#B497FF' },
  barinma: { color: '#22D3EE' },
  ulastirma: { color: '#F59E0B' },
  yemekhane_kafe: { color: '#F43F5E' },
  bilgi_iletisim: { color: '#4ADE80', strokeDasharray: '6 3' },
  alkol_tutun: { color: '#FB923C', strokeDasharray: '4 3' },
  spor_kultur: { color: '#E879F9', strokeDasharray: '8 3 2 3' },
  giyim: { color: '#38BDF8', strokeDasharray: '2 3' },
  egitim_kampus: { color: '#FACC15', strokeDasharray: '6 2 2 2' },
};

export function GroupComparisonSection({
  report,
  onSelectGroupInExplorer,
}: GroupComparisonSectionProps) {
  const [selectedGroups, setSelectedGroups] = useState<GroupId[]>(CORE_FOUR_GROUPS);
  const [metric, setMetric] = useState<'index' | 'yoy'>('index');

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
      Map<string, { index: number; yoy: number | null }>
    >();
    for (const g of report.groups) {
      const m = new Map<string, { index: number; yoy: number | null }>();
      for (const pt of g.series) {
        m.set(pt.period, { index: pt.index, yoy: pt.yoy });
      }
      groupSeriesByPeriod.set(g.id, m);
    }

    const basePeriods =
      metric === 'yoy'
        ? report.headlineSeries.filter((pt) => pt.yoy !== null)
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
        color: GROUP_VISUALS[g.id]?.color ?? g.color,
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

  const maxAbsContrib = useMemo(
    () => Math.max(...contributionData.map((d) => Math.abs(d.contrib)), 0.01),
    [contributionData]
  );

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
      { label: 'Son Ay', color: '#B497FF' },
      { label: 'Şok (≥%4)', color: '#F56665' },
      ...(hasNegativeMoM ? [{ label: 'Düşüş (<%0)', color: '#34D399' }] : []),
      { label: 'Normal', color: 'rgba(155, 114, 255, 0.55)' },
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
              : formatPct(g.latestYoY, 1)
          }`
      )
      .join(', ');
    return `Seçili ${selectedGroups.length} harcama grubunun ${
      metric === 'index' ? 'Ocak 2025 = 100 endeks' : 'yıllık değişim'
    } değerleri: ${activeNames}.`;
  }, [report.groups, selectedGroups, metric]);

  return (
    <section
      id="harcama-gruplari"
      className="scroll-mt-[112px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[84px]"
    >
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            02 · HARCAMA GRUPLARI ANALİZİ
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
            Harcama Gruplarına Göre Tarihsel Gelişim ve Enflasyona Katkı
          </h2>
        </div>

        <div
          role="group"
          aria-label="Harcama grubu metriği"
          className="no-print zen-seg inline-flex gap-0.5 self-start text-[11.5px] sm:self-auto sm:text-[12.5px]"
        >
          <button
            type="button"
            aria-pressed={metric === 'index'}
            onClick={() => setMetric('index')}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-4 ${
              metric === 'index'
                ? 'bg-white text-[#1D1612]'
                : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
            }`}
          >
            Endeks (2025=100)
          </button>
          <button
            type="button"
            aria-pressed={metric === 'yoy'}
            onClick={() => setMetric('yoy')}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:px-4 ${
              metric === 'yoy'
                ? 'bg-white text-[#1D1612]'
                : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
            }`}
          >
            Yıllık Değişim (%)
          </button>
        </div>
      </div>

      {/* Main Multi-Group Historical Chart */}
      <div className="zen-card rounded-[18px] p-4 sm:p-6">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-[#2E2824] pb-3 sm:mb-4 sm:pb-3.5">
          <div>
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 2 · {report.groups.length} Ana Harcama Grubunun Tarihsel Karşılaştırması
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96] sm:text-[12.5px]">
              Net okuma için varsayılan olarak Ana 4 Grup açıktır; diğer grupları aşağıdan
              ekleyebilirsiniz.
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              aria-pressed={isCoreFourActive}
              onClick={() => setSelectedGroups(CORE_FOUR_GROUPS)}
              className={`rounded-full border px-2.5 py-1 font-mono-code text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:text-[11.5px] ${
                isCoreFourActive
                  ? 'border-[#B497FF]/60 bg-[#7C4FE8]/20 text-[#FDF5F1]'
                  : 'border-[#352F2C] bg-white/[0.02] text-[#CDC6C1] hover:border-white/30 hover:text-[#FDF5F1]'
              }`}
            >
              Ana 4 Grup
            </button>
            <button
              type="button"
              aria-pressed={isAllActive}
              onClick={() => setSelectedGroups(allGroupIds)}
              className={`rounded-full border px-2.5 py-1 font-mono-code text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:text-[11.5px] ${
                isAllActive
                  ? 'border-[#B497FF]/60 bg-[#7C4FE8]/20 text-[#FDF5F1]'
                  : 'border-[#352F2C] bg-white/[0.02] text-[#B497FF] hover:border-[#B497FF]/50 hover:text-[#FDF5F1]'
              }`}
            >
              Tümünü Seç ({report.groups.length})
            </button>
          </div>
        </div>

        {/* Interactive Group Filter Chips */}
        <div
          role="group"
          aria-label="Harcama grubu seçimi"
          className="mb-4 flex flex-wrap gap-1.5 sm:mb-5 sm:gap-2"
        >
          {report.groups.map((g) => {
            const active = selectedGroups.includes(g.id);
            const visual = GROUP_VISUALS[g.id] ?? { color: g.color };
            const isDashed = Boolean(visual.strokeDasharray);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggleGroup(g.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-[12px] ${
                  active
                    ? 'border-white/25 bg-white/[0.06] text-[#FDF5F1]'
                    : 'border-[#352F2C] bg-transparent text-[#A19A96] hover:border-white/25 hover:text-[#E7E0DB]'
                }`}
              >
                {isDashed ? (
                  <span
                    className="inline-block h-0.5 w-3 shrink-0 border-t-2 border-dashed"
                    style={{ borderColor: active ? visual.color : '#8C8580' }}
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: active ? visual.color : '#8C8580' }}
                    aria-hidden="true"
                  />
                )}
                <span>{g.shortName}</span>
                <span className="font-mono-code tabular-nums text-[10.5px] text-[#CDC6C1] sm:text-[11px]">
                  {metric === 'index'
                    ? formatPct(g.cumulativeChange, 1, true)
                    : formatPct(g.latestYoY, 1)}
                </span>
              </button>
            );
          })}
        </div>

        <InteractiveChartFrame
          title={`Şekil 2 · ${report.groups.length} Ana Harcama Grubunun Tarihsel Karşılaştırması`}
          subtitle={
            metric === 'index'
              ? 'Ocak 2025 = 100 bazında aylık harcama grubu endeksleri.'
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
                margin={{ top: 8, right: isCompactViewport ? 10 : 16, left: 0, bottom: 0 }}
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
                  tickFormatter={(v) => (metric === 'yoy' ? `%${v}` : String(v))}
                  width={yAxisWidth + (metric === 'yoy' ? 2 : 0)}
                />
                {metric === 'index' ? (
                  <ReferenceLine y={100} stroke="#544E4B" strokeDasharray="3 3" />
                ) : (
                  <ReferenceLine y={0} stroke="#544E4B" />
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
                      <div className="max-w-[260px] rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-2.5 py-2 text-[11px] shadow-xl sm:max-w-none sm:px-3.5 sm:py-2.5 sm:text-[12px]">
                        <p className="mb-1.5 font-mono-code text-[10.5px] font-semibold uppercase text-[#A19A96] sm:text-[11px]">
                          {formatPeriodFull(period)}
                          {metric === 'index' ? ' · Oca 2025 = 100' : ''}
                        </p>
                        <div
                          className={
                            compactGrid
                              ? 'grid grid-cols-2 gap-x-3 gap-y-1 font-mono-code tabular-nums'
                              : 'space-y-1 font-mono-code tabular-nums'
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
                    const visual = GROUP_VISUALS[g.id] ?? { color: g.color };
                    return (
                      <Line
                        key={g.id}
                        type="monotone"
                        dataKey={g.id}
                        name={g.shortName}
                        stroke={visual.color}
                        strokeWidth={visual.strokeDasharray ? 2.1 : 2.4}
                        strokeDasharray={visual.strokeDasharray}
                        dot={zoom >= 2 ? { r: 2.2, fill: visual.color } : false}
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
        {/* Şekil 3: Contribution Bars (Sign-Aware Positive & Negative Support) */}
        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 3 · Yıllık Enflasyona Puan Katkısı ({formatPeriodFull(report.latestPeriod)})
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Tüm grupların katkıları toplamı manşet yıllık enflasyona (
              {formatPct(report.latestHeadline.yoy, 2)}) eşittir.
            </p>
          </div>

          <div className="space-y-2.5 sm:space-y-3">
            {contributionData.map((row) => {
              const isNegative = row.contrib < 0;
              const absVal = Math.abs(row.contrib);
              const pctWidth =
                absVal < 0.005 ? 0 : Math.min(100, Math.max(4, (absVal / maxAbsContrib) * 100));
              const barColor = isNegative ? '#34D399' : row.color;

              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => onSelectGroupInExplorer(row.id)}
                  className="group block w-full rounded-xl p-2 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                >
                  <div className="flex items-start justify-between gap-2 text-[12.5px] sm:items-baseline sm:text-[13px]">
                    <div className="min-w-0">
                      <span className="inline-flex flex-wrap items-center gap-1.5 font-medium leading-snug text-[#E7E0DB] transition-colors group-hover:text-[#B497FF]">
                        <span>{row.fullName}</span>
                        {isNegative && (
                          <span className="rounded-full border border-[#34D399]/35 bg-[#34D399]/12 px-1.5 py-0.5 font-mono-code text-[9.5px] font-medium text-[#34D399]">
                            Düşüş
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block font-mono-code text-[10.5px] text-[#A19A96] tabular-nums sm:hidden">
                        Ağırlık %{formatNumber(row.weight, 1)} · Yıllık {formatPct(row.yoy, 1)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="hidden font-mono-code text-[11px] text-[#A19A96] sm:inline">
                        w:%{formatNumber(row.weight, 1)} · {formatPct(row.yoy, 1)}
                      </span>
                      <span
                        className={`whitespace-nowrap text-right font-mono-code font-semibold sm:min-w-[92px] ${
                          isNegative ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                        }`}
                      >
                        {formatPoints(row.contrib, 2)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#2E2824]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pctWidth}%`, backgroundColor: barColor }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Şekil 4: Monthly Shocks */}
        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <div className="mb-4 border-b border-[#2E2824] pb-3.5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Şekil 4 · Aylık Enflasyon Şok Takvimi ({monthlyShockData.length} Ay, %)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Eylül (yurt/yemekhane), Ocak ve Ağustos (EGO/dolmuş) tarife şokları mercan rengiyle
              vurgulanır.
            </p>
          </div>

          <InteractiveChartFrame
            title={`Şekil 4 · Aylık Enflasyon Şok Takvimi (${monthlyShockData.length} Ay, %)`}
            subtitle="Mercan renkli sütunlar ≥ %4,0 aylık şok dönemlerini, lila son ayı, yeşil düşüş aylarını gösterir."
            pointCount={monthlyShockData.length}
            heightClass="h-[245px] sm:h-[265px]"
            minPointPx={32}
            legendItems={shockLegendItems}
            surfaceBg="#1D1815"
            srSummary={`Son ${monthlyShockData.length} aylık HÜ-TÜFE aylık değişim serisi; son ay (${formatPeriodFull(report.latestPeriod)}) değişimi ${formatPct(report.latestHeadline.mom, 2, true)}.`}
          >
            {({ isExpanded, isCompactViewport, tickGap, yAxisWidth }) => (
              <ResponsiveContainer width="100%" height="100%" debounce={40}>
                <BarChart
                  data={monthlyShockData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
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
                    tickFormatter={(v) => `%${v}`}
                    width={yAxisWidth}
                  />
                  <ReferenceLine y={0} stroke="#544E4B" />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[12px] shadow-xl tabular-nums">
                          <p className="font-mono-code text-[11px] uppercase text-[#A19A96]">
                            {formatPeriodFull(pt.period)}
                          </p>
                          <p
                            className={`mt-0.5 font-mono-code font-semibold ${
                              pt.mom < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                            }`}
                          >
                            Aylık: {formatPct(pt.mom, 2, true)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="mom" radius={[4, 4, 0, 0]} maxBarSize={28}>
                    {monthlyShockData.map((entry, idx) => {
                      const isLatest = idx === monthlyShockData.length - 1;
                      const isSpike = entry.mom >= 4.0;
                      const isNegative = entry.mom < 0;
                      return (
                        <Cell
                          key={entry.period}
                          fill={
                            isLatest
                              ? '#B497FF'
                              : isNegative
                              ? '#34D399'
                              : isSpike
                              ? '#F56665'
                              : 'rgba(155, 114, 255, 0.45)'
                          }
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
