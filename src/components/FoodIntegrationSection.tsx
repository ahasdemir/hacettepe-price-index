import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ExpenditureSubgroup, GroupId, PublicIndexReport } from '../types';
import {
  formatAxisPct,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
} from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface FoodIntegrationSectionProps {
  report: PublicIndexReport;
  onSelectSubgroupInExplorer?: (groupId: GroupId, subgroupId: string) => void;
}

interface CampusFoodSubgroupRow {
  subgroup: ExpenditureSubgroup;
  parentShortName: string;
  parentColor: string;
}

export function FoodIntegrationSection({
  report,
  onSelectSubgroupInExplorer,
}: FoodIntegrationSectionProps) {
  const foodSeries2025 = useMemo(
    () =>
      report.headlineSeries
        .filter((pt) => pt.period >= '2025-02' && pt.webtufeFoodMoM !== null)
        .map((pt) => ({
          period: pt.period,
          label: pt.label,
          webtufeFoodMoM: pt.webtufeFoodMoM as number,
          webtufeFoodYoY: pt.webtufeFoodYoY,
          tuikFoodYoY: pt.tuikFoodYoY,
        })),
    [report.headlineSeries]
  );

  const hasNegativeFoodMoM = useMemo(
    () => foodSeries2025.some((pt) => pt.webtufeFoodMoM < 0),
    [foodSeries2025]
  );

  const foodLegendItems: ChartLegendItem[] = useMemo(
    () => [
      { label: 'Web TÜFE Gıda Aylık (%)', color: 'var(--series-food-bar, #9B72FF)' },
      ...(hasNegativeFoodMoM
        ? [{ label: 'Aylık Düşüş (<%0)', color: 'var(--series-neg, #34D399)' }]
        : []),
    ],
    [hasNegativeFoodMoM]
  );

  const latestWtFull = formatPeriodFull(report.latestWebTufePeriod);
  const latestWtShort = formatPeriodShort(report.latestWebTufePeriod);
  const latestPeriodShort = formatPeriodShort(report.latestPeriod);
  const prelimSuffix = report.latestWebTufeIsPrelim ? ' (öncü)' : '';

  const diningGroup = report.groups.find((g) => g.id === 'yemekhane_kafe');
  const foodGroup = report.groups.find((g) => g.id === 'gida');

  const foodColor = foodGroup
    ? `var(--group-${foodGroup.id}, ${foodGroup.color})`
    : 'var(--group-gida, #B497FF)';
  const diningColor = diningGroup
    ? `var(--group-${diningGroup.id}, ${diningGroup.color})`
    : 'var(--group-yemekhane_kafe, #F56665)';

  const campusFoodSubgroups = useMemo<CampusFoodSubgroupRow[]>(() => {
    const rows: CampusFoodSubgroupRow[] = [];
    if (diningGroup) {
      for (const subgroup of diningGroup.subgroups) {
        rows.push({
          subgroup,
          parentShortName: diningGroup.shortName,
          parentColor: `var(--group-${diningGroup.id}, ${diningGroup.color})`,
        });
      }
    }
    if (foodGroup) {
      for (const subgroup of foodGroup.subgroups) {
        rows.push({
          subgroup,
          parentShortName: foodGroup.shortName,
          parentColor: `var(--group-${foodGroup.id}, ${foodGroup.color})`,
        });
      }
    }
    return rows;
  }, [diningGroup, foodGroup]);

  const foodSubgroups = report.latestFoodSubgroups;

  return (
    <section
      id="gida-webtufe"
      tabIndex={-1}
      className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 focus:outline-none sm:pt-14 lg:scroll-mt-[116px]"
    >
      {/* Editorial Section Header */}
      <div className="mb-5 sm:mb-7">
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          04 · Beslenme ve Gıda Entegrasyonu
        </p>
        <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
          Gıda ve Beslenme: Hacettepe + Web TÜFE
        </h2>
        <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-[#CDC6C1] sm:text-[14.5px]">
          Beslenme ve gıda sepeti, Hacettepe yemekhane ve kampüs market alt grupları ile{' '}
          <strong className="font-semibold text-[#FDF5F1]">webtufe.com</strong> Gıda ve Alkolsüz
          İçecekler alt grup değişimlerini tek çerçevede birleştirir.
        </p>
      </div>

      {/* Unified 4-up Hairline Summary Strip */}
      <div className="zen-card mb-5 overflow-hidden rounded-xl">
        <div className="grid grid-cols-2 gap-px bg-[#2E2824] sm:grid-cols-4">
          <div className="bg-[#1D1815] px-4 py-3.5">
            <p className="font-data text-[10.5px] uppercase tracking-[0.05em] text-[#A19A96]">
              Web TÜFE Gıda · Yıllık
            </p>
            <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#FDF5F1] sm:text-[23px]">
              {formatPct(report.latestWebTufeFoodYoY, 2)}
            </p>
            <p className="mt-0.5 font-data text-[11px] text-[#A19A96]">
              {latestWtShort}
              {prelimSuffix}
            </p>
          </div>

          <div className="bg-[#1D1815] px-4 py-3.5">
            <p className="font-data text-[10.5px] uppercase tracking-[0.05em] text-[#A19A96]">
              Web TÜFE Gıda · Aylık
            </p>
            <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#FDF5F1] sm:text-[23px]">
              {formatPct(report.latestWebTufeFoodMoM, 2, true)}
            </p>
            <p className="mt-0.5 font-data text-[11px] text-[#A19A96]">
              {foodSeries2025.length} aylık seri
            </p>
          </div>

          <div className="bg-[#1D1815] px-4 py-3.5">
            <p className="font-data text-[10.5px] uppercase tracking-[0.05em] text-[#A19A96]">
              HÜ Gıda &amp; Market
            </p>
            <p
              className="font-display mt-1 text-[21px] font-medium tabular-nums sm:text-[23px]"
              style={{ color: foodColor }}
            >
              {formatPct(foodGroup?.latestYoY, 1)}
            </p>
            <p className="mt-0.5 font-data text-[11px] text-[#A19A96] tabular-nums">
              Oca 2025 = 100: {formatPct(foodGroup?.cumulativeChange, 1, true)}
            </p>
          </div>

          <div className="bg-[#1D1815] px-4 py-3.5">
            <p className="font-data text-[10.5px] uppercase tracking-[0.05em] text-[#A19A96]">
              HÜ Yemekhane &amp; Kafe
            </p>
            <p
              className="font-display mt-1 text-[21px] font-medium tabular-nums sm:text-[23px]"
              style={{ color: diningColor }}
            >
              {formatPct(diningGroup?.latestYoY, 1)}
            </p>
            <p className="mt-0.5 font-data text-[11px] text-[#A19A96] tabular-nums">
              Oca 2025 = 100: {formatPct(diningGroup?.cumulativeChange, 1, true)}
            </p>
          </div>
        </div>
      </div>

      {/* Monthly Food Inflation Chart Card */}
      <div className="zen-card mb-5 rounded-xl p-4 sm:p-6">
        <div className="mb-4 border-b border-[#2E2824] pb-3.5">
          <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[15px]">
            Şekil 6 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 –{' '}
            {latestWtFull})
          </h3>
          <p className="mt-0.5 text-[12px] text-[#A19A96]">
            {latestWtFull}
            {prelimSuffix}: Aylık{' '}
            <strong className="font-data text-[#FDF5F1]">
              {formatPct(report.latestWebTufeFoodMoM, 2, true)}
            </strong>{' '}
            · Yıllık{' '}
            <strong className="font-data text-[#FDF5F1]">
              {formatPct(report.latestWebTufeFoodYoY, 2)}
            </strong>{' '}
            (Kaynak: webtufe.com).
          </p>
        </div>

        <InteractiveChartFrame
          title={`Şekil 6 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şub 2025 – ${latestWtShort})`}
          subtitle={`Kaynak: webtufe.com · ${latestWtFull}: Aylık ${formatPct(report.latestWebTufeFoodMoM, 2, true)} · Yıllık ${formatPct(report.latestWebTufeFoodYoY, 2)}`}
          pointCount={foodSeries2025.length}
          heightClass="h-[245px] sm:h-[265px]"
          minPointPx={32}
          legendItems={foodLegendItems}
          surfaceBg="#1D1815"
          srSummary={`Web TÜFE Gıda ve Alkolsüz İçecekler ${latestWtFull} aylık değişimi ${formatPct(report.latestWebTufeFoodMoM, 2, true)}, yıllık ${formatPct(report.latestWebTufeFoodYoY, 2)}.`}
        >
          {({ isExpanded, isCompactViewport, tickGap, yAxisWidth }) => (
            <ResponsiveContainer width="100%" height="100%" debounce={40}>
              <BarChart
                data={foodSeries2025}
                margin={{ top: 12, right: 10, left: 0, bottom: 0 }}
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
                  tickFormatter={(v) => formatAxisPct(Number(v))}
                  width={yAxisWidth}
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
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload;
                    return (
                      <div className="max-w-[240px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl tabular-nums sm:max-w-none sm:text-[12px]">
                        <p className="font-data text-[10.5px] uppercase text-[#A19A96] sm:text-[11px]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <p
                          className={`mt-1 font-data ${
                            pt.webtufeFoodMoM < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                          }`}
                        >
                          Web TÜFE Gıda Aylık:{' '}
                          <strong>{formatPct(pt.webtufeFoodMoM, 2, true)}</strong>
                        </p>
                        {pt.webtufeFoodYoY !== null && (
                          <p className="font-data text-[#FDF5F1]">
                            Web TÜFE Gıda Yıllık:{' '}
                            <strong>{formatPct(pt.webtufeFoodYoY, 2)}</strong>
                          </p>
                        )}
                        {pt.tuikFoodYoY !== null && (
                          <p className="font-data text-[#F5B971]">
                            TÜİK Gıda Yıllık: <strong>{formatPct(pt.tuikFoodYoY, 2)}</strong>
                          </p>
                        )}
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="webtufeFoodMoM"
                  name="Web TÜFE Gıda Aylık (%)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={28}
                >
                  {foodSeries2025.map((entry) => (
                    <Cell
                      key={entry.period}
                      fill={
                        entry.webtufeFoodMoM < 0
                          ? 'var(--series-neg, #34D399)'
                          : 'var(--series-food-bar, #9B72FF)'
                      }
                    />
                  ))}
                </Bar>
                {isExpanded && foodSeries2025.length > 6 && (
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

      {/* Side-by-Side Standard Editorial Subgroup Tables */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Hacettepe Food & Campus Dining Subgroups */}
        <div className="zen-card flex flex-col overflow-hidden rounded-xl">
          <div className="zen-panel-bar px-4 py-3.5 sm:px-5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Hacettepe Gıda &amp; Beslenme Alt Grupları
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Yemekhane, kafe ve market alt grup değişimleri ({latestPeriodShort})
            </p>
          </div>
          <div className="chart-scroll flex-1 overflow-x-auto">
            <table className="w-full text-left text-[12px] sm:text-[12.5px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-data text-[10px] uppercase text-[#A19A96] sm:text-[10.5px]">
                  <th className="px-3.5 py-2.5 sm:px-5">Alt Grup</th>
                  <th className="hidden px-2 py-2.5 text-right sm:table-cell">Ağırlık</th>
                  <th className="px-2 py-2.5 text-right">Aylık</th>
                  <th className="px-3.5 py-2.5 text-right sm:px-5">Yıllık</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292320] tabular-nums">
                {campusFoodSubgroups.map(({ subgroup, parentShortName, parentColor }) => {
                  const isNegMoM = subgroup.latestMoM !== null && subgroup.latestMoM < 0;
                  const isNegYoY = subgroup.latestYoY !== null && subgroup.latestYoY < 0;
                  const isInteractive = Boolean(onSelectSubgroupInExplorer);

                  return (
                    <tr
                      key={subgroup.id}
                      className={`hover:bg-white/[0.03] ${isInteractive ? 'cursor-pointer' : ''}`}
                      onClick={
                        isInteractive
                          ? () => onSelectSubgroupInExplorer?.(subgroup.groupId, subgroup.id)
                          : undefined
                      }
                    >
                      <td className="px-3.5 py-2.5 sm:px-5">
                        {isInteractive ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectSubgroupInExplorer?.(subgroup.groupId, subgroup.id);
                            }}
                            className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
                          >
                            <div className="flex items-start gap-1.5 font-medium leading-snug text-[#E7E0DB] hover:text-[#FDF5F1] sm:items-center">
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full sm:mt-0"
                                style={{ backgroundColor: parentColor }}
                                aria-hidden="true"
                              />
                              <span className="font-data text-[10.5px] text-[#A19A96]">
                                {subgroup.code}
                              </span>
                              <span>{subgroup.shortName}</span>
                            </div>
                            <div className="mt-0.5 pl-3 font-data text-[10.5px] text-[#A19A96]">
                              <span>{parentShortName}</span>
                              <span className="sm:hidden">
                                {' '}· Ağırlık %{formatNumber(subgroup.headlineWeight, 1)}
                              </span>
                            </div>
                          </button>
                        ) : (
                          <>
                            <div className="flex items-start gap-1.5 font-medium leading-snug text-[#E7E0DB] sm:items-center">
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full sm:mt-0"
                                style={{ backgroundColor: parentColor }}
                                aria-hidden="true"
                              />
                              <span className="font-data text-[10.5px] text-[#A19A96]">
                                {subgroup.code}
                              </span>
                              <span>{subgroup.shortName}</span>
                            </div>
                            <div className="mt-0.5 pl-3 font-data text-[10.5px] text-[#A19A96]">
                              <span>{parentShortName}</span>
                              <span className="sm:hidden">
                                {' '}· Ağırlık %{formatNumber(subgroup.headlineWeight, 1)}
                              </span>
                            </div>
                          </>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2.5 text-right font-data text-[#A19A96] sm:table-cell">
                        %{formatNumber(subgroup.headlineWeight, 1)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-2.5 text-right font-data font-medium ${
                          isNegMoM ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                        }`}
                      >
                        {formatPct(subgroup.latestMoM, 2, true)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-data sm:px-5">
                        {subgroup.latestYoY !== null ? (
                          <span
                            className={`font-semibold ${
                              isNegYoY ? 'text-[#34D399]' : 'text-[#B497FF]'
                            }`}
                          >
                            {formatPct(subgroup.latestYoY, 2)}
                          </span>
                        ) : (
                          <span className="inline-flex flex-col items-end leading-tight">
                            <span className="font-semibold text-[#E7E0DB]">
                              {formatPct(subgroup.cumulativeChange, 1, true)}
                            </span>
                            <span className="text-[10px] text-[#A19A96]">Oca 2025 = 100</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#2E2824] bg-[#1A1512]/60 px-4 py-3 sm:px-5">
            <a
              href="#sepet-gezgini"
              className="inline-flex min-h-[32px] items-center gap-1.5 font-data text-[11.5px] font-medium text-[#B497FF] transition-colors hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF] sm:min-h-0"
            >
              <span>Tüm alt grupları Sepet Gezgini&apos;nde incele</span>
              <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>

        {/* Right: Web TÜFE Latest Food Subgroups */}
        <div className="zen-card overflow-hidden rounded-xl">
          <div className="zen-panel-bar px-4 py-3.5 sm:px-5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Web TÜFE Temel Gıda Alt Grupları Kırılımı
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Tamamlayıcı seri · webtufe.com ({latestWtShort})
            </p>
          </div>
          <div className="chart-scroll overflow-x-auto">
            <table className="w-full text-left text-[12px] sm:text-[12.5px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-data text-[10px] uppercase text-[#A19A96] sm:text-[10.5px]">
                  <th className="px-3.5 py-2.5 sm:px-5">Gıda Alt Grubu</th>
                  <th className="hidden px-2 py-2.5 text-right sm:table-cell">Ağırlık</th>
                  <th className="px-2 py-2.5 text-right">Aylık</th>
                  <th className="px-3.5 py-2.5 text-right sm:px-5">Yıllık</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292320] tabular-nums">
                {foodSubgroups.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-[12.5px] text-[#A19A96]"
                    >
                      Bu dönem için alt grup kırılımı henüz yayımlanmadı.
                    </td>
                  </tr>
                ) : (
                  foodSubgroups.map((sub) => (
                    <tr key={sub.name} className="hover:bg-white/[0.03]">
                      <td className="px-3.5 py-2.5 font-medium leading-snug text-[#E7E0DB] sm:px-5 sm:py-2">
                        <span className="block">{sub.name}</span>
                        <span className="mt-0.5 block font-data text-[10.5px] font-normal text-[#A19A96] sm:hidden">
                          Ağırlık %{formatNumber(sub.weight, 1)}
                        </span>
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2 text-right font-data text-[#A19A96] sm:table-cell">
                        %{formatNumber(sub.weight, 1)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-2.5 text-right font-data font-medium sm:py-2 ${
                          sub.mom < 0 ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                        }`}
                      >
                        {formatPct(sub.mom, 2, true)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3.5 py-2.5 text-right font-data font-semibold sm:px-5 sm:py-2 ${
                          sub.yoy < 0 ? 'text-[#34D399]' : 'text-[#F56665]'
                        }`}
                      >
                        {formatPct(sub.yoy, 2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
