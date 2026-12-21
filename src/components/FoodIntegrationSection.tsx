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
import type { IndexReport, TrackedItem } from '../types';
import {
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatTRY,
} from '../utils/format';
import { InteractiveChartFrame, type ChartLegendItem } from './InteractiveChartFrame';

interface FoodIntegrationSectionProps {
  report: IndexReport;
}

function selectTopItems(
  items: TrackedItem[],
  pinnedIds: string[],
  limit: number
): TrackedItem[] {
  const candidates = items.filter(
    (item) => !item.seriesMode.startsWith('webtufe_') && !item.unit.startsWith('Endeks')
  );
  const byId = new Map(candidates.map((i) => [i.id, i]));
  const picked: TrackedItem[] = [];
  const used = new Set<string>();

  for (const id of pinnedIds) {
    const found = byId.get(id);
    if (found && picked.length < limit) {
      picked.push(found);
      used.add(found.id);
    }
  }

  if (picked.length < limit) {
    const remaining = candidates
      .filter((i) => !used.has(i.id))
      .sort((a, b) => {
        const scoreA = Math.abs(a.yoyChange ?? a.cumulativeChange ?? a.totalChange ?? 0);
        const scoreB = Math.abs(b.yoyChange ?? b.cumulativeChange ?? b.totalChange ?? 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return b.latestDate.localeCompare(a.latestDate);
      });
    for (const item of remaining) {
      if (picked.length >= limit) break;
      picked.push(item);
    }
  }

  return picked;
}

export function FoodIntegrationSection({ report }: FoodIntegrationSectionProps) {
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
      { label: 'Web TÜFE Gıda Aylık (%)', color: '#9B72FF' },
      ...(hasNegativeFoodMoM ? [{ label: 'Aylık Düşüş (<%0)', color: '#34D399' }] : []),
    ],
    [hasNegativeFoodMoM]
  );

  const latestWtFull = formatPeriodFull(report.latestWebTufePeriod);
  const latestWtShort = formatPeriodShort(report.latestWebTufePeriod);
  const prelimSuffix = report.latestWebTufeIsPrelim ? ' (öncü)' : '';

  const diningGroup = report.groups.find((g) => g.id === 'yemekhane_kafe');
  const foodGroup = report.groups.find((g) => g.id === 'gida');

  // Curated 8 key campus dining & Beytepe market staples
  const featuredCampusItems = useMemo(() => {
    const diningTop = diningGroup
      ? selectTopItems(
          diningGroup.items,
          [
            'hu_yemekhane_ogun_ogrenci',
            'hu_yemekhane_ogun_rezervasyonsuz',
            'hu_yemekhane_kahvalti_ogrenci',
            'coffeelab_filtre_kahve',
          ],
          4
        )
      : [];
    const marketTop = foodGroup
      ? selectTopItems(
          foodGroup.items,
          [
            'sok_evin_aycicek_1l',
            'sok_deren_harman_cay_1kg',
            'sok_piyale_makarna_500g',
            'sok_mis_bakraclik_sut_1l',
          ],
          4
        )
      : [];
    return [...diningTop, ...marketTop].slice(0, 8);
  }, [diningGroup, foodGroup]);

  const foodSubgroups = report.latestFoodSubgroups;

  return (
    <section
      id="gida-webtufe"
      className="scroll-mt-[112px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[84px]"
    >
      {/* Editorial Section Header */}
      <div className="mb-5 sm:mb-7">
        <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
          04 · Beslenme ve Gıda Entegrasyonu
        </p>
        <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
          Gıda ve Beslenme: Hacettepe + Web TÜFE
        </h2>
        <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-[#CDC6C1] sm:text-[14.5px]">
          Beslenme ve gıda sepetinde birincil veri olarak Hacettepe Merkez Yemekhane ve Beytepe
          ŞOK Market / kampüs işletmeleri yer alır; günlük geçmişi olmayan taze gıda alt grupları{' '}
          <strong className="font-semibold text-[#FDF5F1]">webtufe.com</strong> Gıda ve Alkolsüz
          İçecekler serisiyle tamamlanır.
        </p>
      </div>

      {/* Unified 4-up Hairline Summary Strip */}
      <div className="zen-card mb-5 grid grid-cols-2 divide-y divide-[#2E2824] rounded-xl sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
            Web TÜFE Gıda · Yıllık
          </p>
          <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#FDF5F1] sm:text-[23px]">
            {formatPct(report.latestWebTufeFoodYoY, 2)}
          </p>
          <p className="mt-0.5 font-mono-code text-[10.5px] text-[#A19A96]">
            {latestWtShort}
            {prelimSuffix}
          </p>
        </div>

        <div className="border-l border-[#2E2824] px-4 py-3.5 sm:border-l-0">
          <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
            Web TÜFE Gıda · Aylık
          </p>
          <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#FDF5F1] sm:text-[23px]">
            {formatPct(report.latestWebTufeFoodMoM, 2, true)}
          </p>
          <p className="mt-0.5 font-mono-code text-[10.5px] text-[#A19A96]">
            {foodSeries2025.length} aylık seri
          </p>
        </div>

        <div className="px-4 py-3.5">
          <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
            HÜ Gıda &amp; Market
          </p>
          <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#B497FF] sm:text-[23px]">
            {formatPct(foodGroup?.latestYoY, 1)}
          </p>
          <p className="mt-0.5 font-mono-code text-[10.5px] text-[#A19A96] tabular-nums">
            25=100: {formatPct(foodGroup?.cumulativeChange, 1, true)}
          </p>
        </div>

        <div className="border-l border-[#2E2824] px-4 py-3.5 sm:border-l-0">
          <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
            HÜ Yemekhane &amp; Kafe
          </p>
          <p className="font-display mt-1 text-[21px] font-medium tabular-nums text-[#F43F5E] sm:text-[23px]">
            {formatPct(diningGroup?.latestYoY, 1)}
          </p>
          <p className="mt-0.5 font-mono-code text-[10.5px] text-[#A19A96] tabular-nums">
            25=100: {formatPct(diningGroup?.cumulativeChange, 1, true)}
          </p>
        </div>
      </div>

      {/* Monthly Food Inflation Chart Card */}
      <div className="zen-card mb-5 rounded-xl p-4 sm:p-6">
        <div className="mb-4 border-b border-[#2E2824] pb-3.5">
          <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[15px]">
            Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 –{' '}
            {latestWtFull})
          </h3>
          <p className="mt-0.5 text-[12px] text-[#A19A96]">
            {latestWtFull}
            {prelimSuffix}: Aylık{' '}
            <strong className="font-mono-code text-[#FDF5F1]">
              {formatPct(report.latestWebTufeFoodMoM, 2, true)}
            </strong>{' '}
            · Yıllık{' '}
            <strong className="font-mono-code text-[#FDF5F1]">
              {formatPct(report.latestWebTufeFoodYoY, 2)}
            </strong>{' '}
            (Kaynak: webtufe.com).
          </p>
        </div>

        <InteractiveChartFrame
          title={`Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şub 2025 – ${latestWtShort})`}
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
                margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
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
                      <div className="max-w-[240px] rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl tabular-nums sm:max-w-none sm:text-[12px]">
                        <p className="font-mono-code text-[10.5px] uppercase text-[#A19A96] sm:text-[11px]">
                          {formatPeriodFull(pt.period)}
                        </p>
                        <p
                          className={`mt-1 font-mono-code ${
                            pt.webtufeFoodMoM < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                          }`}
                        >
                          Web TÜFE Gıda Aylık:{' '}
                          <strong>{formatPct(pt.webtufeFoodMoM, 2, true)}</strong>
                        </p>
                        {pt.webtufeFoodYoY !== null && (
                          <p className="font-mono-code text-[#FDF5F1]">
                            Web TÜFE Gıda Yıllık:{' '}
                            <strong>{formatPct(pt.webtufeFoodYoY, 2)}</strong>
                          </p>
                        )}
                        {pt.tuikFoodYoY !== null && (
                          <p className="font-mono-code text-[#F5B971]">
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
                      fill={entry.webtufeFoodMoM < 0 ? '#34D399' : '#9B72FF'}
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

      {/* Side-by-Side Standard Editorial Tables */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Concise Top 8 Hacettepe Campus & Market Staples */}
        <div className="zen-card flex flex-col overflow-hidden rounded-xl">
          <div className="zen-panel-bar px-4 py-3.5 sm:px-5">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Hacettepe Yemekhane, Kafe &amp; Beytepe ŞOK Market
            </h3>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              Birincil kampüs ve market sepetinden öne çıkan 8 kalem
            </p>
          </div>
          <div className="chart-scroll flex-1 overflow-x-auto">
            <table className="w-full text-left text-[12px] sm:text-[12.5px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase text-[#A19A96] sm:text-[10.5px]">
                  <th className="px-3.5 py-2.5 sm:px-5">Kalem</th>
                  <th className="px-2 py-2.5 text-right sm:px-3">Güncel</th>
                  <th className="px-3.5 py-2.5 text-right sm:px-5">Yıllık / 25=100</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292320] tabular-nums">
                {featuredCampusItems.map((item) => {
                  const isNegYoY = item.yoyChange !== null && item.yoyChange < 0;
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.03]">
                      <td className="px-3.5 py-2.5 sm:px-5">
                        <div className="font-medium leading-snug text-[#E7E0DB]">
                          {item.shortName}
                        </div>
                        <div className="font-mono-code text-[10px] text-[#A19A96]">
                          {item.unit}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono-code font-semibold text-[#FDF5F1] sm:px-3">
                        {formatTRY(item.latestPrice)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono-code sm:px-5">
                        {item.yoyChange !== null ? (
                          <span
                            className={`font-semibold ${
                              isNegYoY ? 'text-[#34D399]' : 'text-[#B497FF]'
                            }`}
                          >
                            {formatPct(item.yoyChange, 1)}
                          </span>
                        ) : item.cumulativeChange !== null ? (
                          <span className="inline-flex flex-col items-end leading-tight">
                            <span className="font-semibold text-[#E7E0DB]">
                              {formatPct(item.cumulativeChange, 1, true)}
                            </span>
                            <span className="text-[9.5px] text-[#A19A96]">25=100</span>
                          </span>
                        ) : (
                          <span className="text-[#8C8580]">—</span>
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
              className="inline-flex items-center gap-1.5 font-mono-code text-[11.5px] font-medium text-[#B497FF] transition-colors hover:text-[#FDF5F1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B497FF]"
            >
              <span>Tüm gıda kalemlerini Sepet Gezgini&apos;nde incele</span>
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
                <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase text-[#A19A96] sm:text-[10.5px]">
                  <th className="px-3.5 py-2.5 sm:px-5">Gıda Alt Grubu</th>
                  <th className="px-2 py-2.5 text-right">Ağırlık</th>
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
                      <td className="px-3.5 py-2 font-medium leading-snug text-[#E7E0DB] sm:px-5">
                        {sub.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono-code text-[#A19A96]">
                        %{formatNumber(sub.weight, 1)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-2 text-right font-mono-code font-medium ${
                          sub.mom < 0 ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                        }`}
                      >
                        {formatPct(sub.mom, 2, true)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3.5 py-2 text-right font-mono-code font-semibold sm:px-5 ${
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
