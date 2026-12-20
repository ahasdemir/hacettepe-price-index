import {
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { WEB_TUFE_FOOD_SUBGROUPS_DEC_2026 } from '../data/indexEngine';
import type { IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull, formatTRY } from '../utils/format';
import { InteractiveChartFrame } from './InteractiveChartFrame';

interface FoodIntegrationSectionProps {
  report: IndexReport;
}

export function FoodIntegrationSection({ report }: FoodIntegrationSectionProps) {
  const foodSeries2025 = report.timeline
    .filter((pt) => pt.period >= '2025-02' && pt.webtufeFoodMoM !== null)
    .map((pt) => ({
      period: pt.period,
      label: pt.label,
      webtufeFoodMoM: pt.webtufeFoodMoM,
      webtufeFoodYoY: pt.webtufeFoodYoY,
      tuikFoodYoY: pt.tuikFoodYoY,
    }));

  const diningGroup = report.groups.find((g) => g.id === 'yemekhane_kafe')!;
  const foodGroup = report.groups.find((g) => g.id === 'gida')!;

  const hacettepeFoodHighlights = [
    ...diningGroup.items.filter((i) =>
      [
        'hu_yemekhane_ogun_ogrenci',
        'hu_yemekhane_ogun_rezervasyonsuz',
        'hu_yemekhane_kahvalti_ogrenci',
        'parlar_cati_acik_bufe_yemek',
        'atatepe_ev_yemegi_kg',
        'atatepe_meze_kg',
        'atatepe_izgara_tavuk_kg',
        'atatepe_pilav_ustu_tavuk',
        'atatepe_crossfit_menu',
        'atatepe_hamburger',
        'atatepe_costa_filtre_kahve',
        'pilavita_tavuklu_pilav',
        'queens_burger_classic_menu',
        'coffy_filtre_kahve',
        'coffeelab_filtre_kahve',
      ].includes(i.id)
    ),
    ...foodGroup.items.filter((i) =>
      [
        'sok_evin_aycicek_1l',
        'sok_deren_harman_cay_1kg',
        'sok_piyale_makarna_500g',
        'sok_mis_bakraclik_sut_1l',
        'sok_anadolu_pilavlik_bulgur_1kg',
      ].includes(i.id)
    ),
  ];

  return (
    /* Full-Bleed Hacettepe Royal Purple Contrast Band */
    <section
      id="gida-webtufe"
      className="scroll-mt-[112px] bg-[#7C4FE8] py-12 text-white sm:py-16 lg:scroll-mt-[84px]"
    >
      <div className="mx-auto max-w-[1220px] px-3.5 sm:px-6">
        <div className="mb-6 flex flex-col justify-between gap-3.5 sm:mb-8 sm:flex-row sm:items-end sm:gap-4">
          <div>
            <p className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.08em] text-white/75">
              04 · BESLENME VE GIDA ENTEGRASYONU
            </p>
            <h2 className="font-display mt-1.5 text-[24px] font-medium leading-tight tracking-[-0.025em] text-white sm:text-4xl">
              Gıda ve Beslenme: Hacettepe + Web TÜFE
            </h2>
            <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-white/85 sm:text-[14.5px]">
              Beslenme ve gıda sepetinde birincil veri olarak Hacettepe Merkez Yemekhane ve Beytepe
              ŞOK Market / kampüs restoran gözlemleri yer alır; günlük geçmişi olmayan taze gıda alt
              grupları <strong className="text-white">webtufe.com</strong> Gıda ve Alkolsüz İçecekler
              serisiyle tamamlanır.
            </p>
          </div>
          <span className="inline-flex shrink-0 self-start items-center rounded-full bg-[#1A1512] px-3.5 py-1.5 font-mono-code text-[11px] font-medium text-[#B497FF] sm:self-auto">
            WEB TÜFE GIDA · ARA 2026: +%33,43
          </span>
        </div>

        {/* Embedded Dark Terminal-Style Chart Card */}
        <div className="mb-5 rounded-[18px] border border-[#1D1612]/15 bg-[#1A1512] p-4 text-[#FDF5F1] shadow-xl sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3.5">
            <div className="min-w-0">
              <h3 className="text-[14px] font-semibold leading-snug text-[#FDF5F1] sm:text-[14.5px]">
                Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 – Aralık 2026)
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                Aralık 2026 (öncü): Aylık <strong className="text-[#B497FF]">%2,63</strong> · Yıllık{' '}
                <strong className="text-[#B497FF]">%33,43</strong> (Kaynak: webtufe.com).
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[#352F2C] bg-[#27221E] px-2.5 py-0.5 font-mono-code text-[10.5px] text-[#B4A0FF] sm:text-[11px]">
              23 AYLIK KESİN SERİ
            </span>
          </div>

          <InteractiveChartFrame
            title="Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şub 2025 – Ara 2026)"
            subtitle="Kaynak: webtufe.com · Aralık 2026: Aylık %2,63 · Yıllık %33,43"
            pointCount={foodSeries2025.length}
            heightClass="h-[245px] sm:h-[265px]"
            minPointPx={32}
            legendItems={[{ label: 'Web TÜFE Gıda Aylık (%)', color: '#9B72FF' }]}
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
                          <p className="mt-1 text-[#B497FF]">
                            Web TÜFE Gıda Aylık:{' '}
                            <strong>{formatPct(pt.webtufeFoodMoM, 2, true)}</strong>
                          </p>
                          {pt.webtufeFoodYoY !== null && (
                            <p className="text-[#FDF5F1]">
                              Web TÜFE Gıda Yıllık: <strong>{formatPct(pt.webtufeFoodYoY, 2)}</strong>
                            </p>
                          )}
                          {pt.tuikFoodYoY !== null && (
                            <p className="text-[#F5B971]">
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
                    fill="#9B72FF"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  {isExpanded && (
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

        {/* Side-by-Side Embedded Dark Tables */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left: Hacettepe Primary Food & Dining */}
          <div className="overflow-hidden rounded-[18px] border border-[#1D1612]/15 bg-[#1A1512] text-[#FDF5F1] shadow-xl">
            <div className="border-b border-[#2E2824] bg-[#221D1A] px-4 py-3.5 sm:px-5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B497FF]">
                1. ÖNCELİK · KAMPÜS VERİLERİ
              </span>
              <h3 className="mt-0.5 text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
                Hacettepe Yemekhane, ŞOK Market &amp; Kampüs Restoranları
              </h3>
            </div>
            <div className="chart-scroll overflow-x-auto">
              <table className="w-full text-left text-[12px] sm:text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase text-[#A19A96] sm:text-[10.5px]">
                    <th className="px-3.5 py-2.5 sm:px-5">Kalem</th>
                    <th className="px-2 py-2.5 text-right sm:px-3">Ara 2026</th>
                    <th className="px-3.5 py-2.5 text-right sm:px-5">Yıllık / Baz</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#292320] tabular-nums">
                  {hacettepeFoodHighlights.map((item) => (
                    <tr key={item.id} className="hover:bg-[#221D1A]">
                      <td className="px-3.5 py-2.5 sm:px-5">
                        <div className="font-medium leading-snug text-[#E7E0DB]">{item.shortName}</div>
                        <div className="font-mono-code text-[10px] text-[#A19A96]">{item.unit}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono-code font-semibold text-[#FDF5F1] sm:px-3">
                        {formatTRY(item.latestPrice)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono-code sm:px-5">
                        {item.yoyChange !== null ? (
                          <span className="font-semibold text-[#B497FF]">
                            {formatPct(item.yoyChange, 1)}
                          </span>
                        ) : (
                          <span className="rounded-full border border-[#352F2C] bg-[#27221E] px-2 py-0.5 text-[10px] text-[#A19A96]">
                            2026 Baz
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Web TÜFE Dec 2026 Food Subgroups */}
          <div className="overflow-hidden rounded-[18px] border border-[#1D1612]/15 bg-[#1A1512] text-[#FDF5F1] shadow-xl">
            <div className="border-b border-[#2E2824] bg-[#221D1A] px-4 py-3.5 sm:px-5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B4A0FF]">
                TAMAMLAYICI SERİ · WEBTUFE.COM (ARA 2026)
              </span>
              <h3 className="mt-0.5 text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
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
                  {WEB_TUFE_FOOD_SUBGROUPS_DEC_2026.map((sub) => (
                    <tr key={sub.name} className="hover:bg-[#221D1A]">
                      <td className="px-3.5 py-2 font-medium leading-snug text-[#E7E0DB] sm:px-5">
                        {sub.name}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono-code text-[#A19A96]">
                        %{formatNumber(sub.weight, 1)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-2 text-right font-mono-code font-medium ${
                          sub.mom < 0 ? 'text-[#5EEAD4]' : 'text-[#CDC6C1]'
                        }`}
                      >
                        {formatPct(sub.mom, 2, true)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2 text-right font-mono-code font-semibold text-[#F56665] sm:px-5">
                        {formatPct(sub.yoy, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
