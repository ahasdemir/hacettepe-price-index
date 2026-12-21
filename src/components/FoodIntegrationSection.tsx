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
  const latestWtUpper = latestWtShort.toLocaleUpperCase('tr-TR');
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
      className="scroll-mt-[112px] border-t border-[#352F2C] bg-[#1A1512] pb-14 sm:pb-16 lg:scroll-mt-[84px]"
    >
      {/* Compact High-Contrast Purple Header + Summary KPI Strip */}
      <div className="border-b border-[#9B72FF]/35 bg-[#7C4FE8] py-9 text-white sm:py-11">
        <div className="mx-auto max-w-[1220px] px-3.5 sm:px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.08em] text-[#F5F0FF]">
                04 · BESLENME VE GIDA ENTEGRASYONU
              </p>
              <h2 className="font-display mt-1.5 text-[26px] font-medium leading-[1.08] tracking-[-0.028em] text-white sm:text-[38px]">
                Gıda ve Beslenme: Hacettepe + Web TÜFE
              </h2>
              <p className="mt-2.5 max-w-3xl text-[14px] leading-relaxed text-[#F5F0FF] sm:text-[15px]">
                Beslenme ve gıda sepetinde birincil veri olarak Hacettepe Merkez Yemekhane ve
                Beytepe ŞOK Market / kampüs işletmeleri yer alır; günlük geçmişi olmayan taze gıda
                alt grupları <strong className="font-semibold text-white">webtufe.com</strong> Gıda
                ve Alkolsüz İçecekler serisiyle tamamlanır.
              </p>
            </div>
            <span className="inline-flex shrink-0 self-start items-center gap-2 rounded-full bg-[#1A1512] px-4 py-2 font-mono-code text-[11px] font-medium text-[#E9DFFF] sm:self-auto">
              <span className="h-1.5 w-1.5 rounded-full bg-[#B497FF]" aria-hidden="true" />
              WEB TÜFE GIDA · {latestWtUpper}: {formatPct(report.latestWebTufeFoodYoY, 2, true)}
            </span>
          </div>

          {/* 4-up Summary KPI Strip inside Purple Band */}
          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <div className="rounded-[14px] border border-white/15 bg-[#1A1512]/90 px-3.5 py-3">
              <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#CDC6C1]">
                Web TÜFE Gıda · Yıllık
              </p>
              <p className="font-display mt-1 text-[20px] font-semibold tabular-nums text-[#FDF5F1] sm:text-[22px]">
                {formatPct(report.latestWebTufeFoodYoY, 2)}
              </p>
              <p className="mt-0.5 font-mono-code text-[10.5px] text-[#B497FF]">
                {latestWtShort}
                {prelimSuffix}
              </p>
            </div>

            <div className="rounded-[14px] border border-white/15 bg-[#1A1512]/90 px-3.5 py-3">
              <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#CDC6C1]">
                Web TÜFE Gıda · Aylık
              </p>
              <p className="font-display mt-1 text-[20px] font-semibold tabular-nums text-[#FDF5F1] sm:text-[22px]">
                {formatPct(report.latestWebTufeFoodMoM, 2, true)}
              </p>
              <p className="mt-0.5 font-mono-code text-[10.5px] text-[#CDC6C1]">
                {foodSeries2025.length} aylık kesin seri
              </p>
            </div>

            <div className="rounded-[14px] border border-white/15 bg-[#1A1512]/90 px-3.5 py-3">
              <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#CDC6C1]">
                HÜ Gıda &amp; Market
              </p>
              <p className="font-display mt-1 text-[20px] font-semibold tabular-nums text-[#B497FF] sm:text-[22px]">
                {formatPct(foodGroup?.latestYoY, 1)}
              </p>
              <p className="mt-0.5 font-mono-code text-[10.5px] text-[#CDC6C1] tabular-nums">
                25=100: {formatPct(foodGroup?.cumulativeChange, 1, true)}
              </p>
            </div>

            <div className="rounded-[14px] border border-white/15 bg-[#1A1512]/90 px-3.5 py-3">
              <p className="font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#CDC6C1]">
                HÜ Yemekhane &amp; Kafe
              </p>
              <p className="font-display mt-1 text-[20px] font-semibold tabular-nums text-[#F43F5E] sm:text-[22px]">
                {formatPct(diningGroup?.latestYoY, 1)}
              </p>
              <p className="mt-0.5 font-mono-code text-[10.5px] text-[#CDC6C1] tabular-nums">
                25=100: {formatPct(diningGroup?.cumulativeChange, 1, true)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Standard Dark Surface (#1D1815) Content Cards with Purple Accent Border */}
      <div className="mx-auto max-w-[1220px] px-3.5 pt-7 sm:px-6 sm:pt-9">
        {/* Monthly Food Inflation Chart Card */}
        <div className="mb-5 rounded-[18px] border border-[#7C4FE8]/35 bg-[#1D1815] p-4 text-[#FDF5F1] sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3.5">
            <div className="min-w-0">
              <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[15px]">
                Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 –{' '}
                {latestWtFull})
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                {latestWtFull}
                {prelimSuffix}: Aylık{' '}
                <strong className="font-mono-code text-[#B497FF]">
                  {formatPct(report.latestWebTufeFoodMoM, 2, true)}
                </strong>{' '}
                · Yıllık{' '}
                <strong className="font-mono-code text-[#B497FF]">
                  {formatPct(report.latestWebTufeFoodYoY, 2)}
                </strong>{' '}
                (Kaynak: webtufe.com).
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[#7C4FE8]/40 bg-[#7C4FE8]/10 px-2.5 py-0.5 font-mono-code text-[10.5px] text-[#B497FF] sm:text-[11px]">
              {foodSeries2025.length} AYLIK KESİN SERİ
            </span>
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
                        <div className="max-w-[240px] rounded-xl border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl tabular-nums sm:max-w-none sm:text-[12px]">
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
                    radius={[4, 4, 0, 0]}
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

        {/* Side-by-Side Dark Surface Tables with Purple Accent Border */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left: Concise Top 8 Hacettepe Campus & Market Staples */}
          <div className="flex flex-col overflow-hidden rounded-[18px] border border-[#7C4FE8]/30 bg-[#1D1815] text-[#FDF5F1]">
            <div className="zen-panel-bar px-4 py-3.5 sm:px-5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B497FF]">
                1. ÖNCELİK · ÖNE ÇIKAN 8 KAMPÜS &amp; MARKET KALEMİ
              </span>
              <h3 className="mt-0.5 text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
                Hacettepe Yemekhane, Kafe &amp; Beytepe ŞOK Market
              </h3>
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

            <div className="border-t border-[#2E2824] bg-[#1A1512]/70 px-4 py-3 sm:px-5">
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
          <div className="overflow-hidden rounded-[18px] border border-[#7C4FE8]/30 bg-[#1D1815] text-[#FDF5F1]">
            <div className="zen-panel-bar px-4 py-3.5 sm:px-5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B497FF]">
                TAMAMLAYICI SERİ · WEBTUFE.COM ({latestWtUpper})
              </span>
              <h3 className="mt-0.5 text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
                Web TÜFE Temel Gıda Alt Grupları Kırılımı
              </h3>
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
      </div>
    </section>
  );
}
