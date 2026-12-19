import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { WEB_TUFE_FOOD_SUBGROUPS_DEC_2026 } from '../data/indexEngine';
import type { IndexReport } from '../types';
import { formatNumber, formatPct, formatPeriodFull, formatTRY } from '../utils/format';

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
    /* Full-Bleed Hacettepe Royal Purple Contrast Band (#7C4FE8 with white ink + embedded dark cards) */
    <section id="gida-webtufe" className="bg-[#7C4FE8] py-14 text-white sm:py-16">
      <div className="mx-auto max-w-[1220px] px-4 sm:px-6">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.08em] text-white/75">
              04 · BESLENME VE GIDA ENTEGRASYONU
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-medium tracking-[-0.025em] text-white sm:text-4xl">
              Gıda ve Beslenme: Hacettepe + Web TÜFE
            </h2>
            <p className="mt-2 max-w-3xl text-[14.5px] leading-relaxed text-white/85">
              Beslenme ve gıda sepetinde birincil veri olarak Hacettepe Merkez Yemekhane ve Beytepe
              ŞOK Market / kampüs restoran gözlemleri yer alır; günlük geçmişi olmayan taze gıda alt
              grupları <strong className="text-white">webtufe.com</strong> Gıda ve Alkolsüz İçecekler serisiyle tamamlanır.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center rounded-full bg-[#1A1512] px-3.5 py-1.5 font-mono-code text-[11px] font-medium text-[#B497FF]">
            WEB TÜFE GIDA · ARA 2026: +%33,43
          </span>
        </div>

        {/* Embedded Dark Terminal-Style Chart Card inside Teal Band */}
        <div className="mb-5 rounded-[18px] border border-[#1D1612]/15 bg-[#1A1512] p-5 text-[#FDF5F1] shadow-xl sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3.5">
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
                Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 – Aralık 2026)
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                Aralık 2026 (öncü): Aylık <strong className="text-[#B497FF]">%2,63</strong> · Yıllık{' '}
                <strong className="text-[#B497FF]">%33,43</strong> (Kaynak: webtufe.com).
              </p>
            </div>
            <span className="rounded-full border border-[#352F2C] bg-[#27221E] px-2.5 py-0.5 font-mono-code text-[11px] text-[#B4A0FF]">
              23 AYLIK KESİN SERİ
            </span>
          </div>

          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={foodSeries2025} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10.5, fill: '#A19A96', fontFamily: 'IBM Plex Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: '#352F2C' }}
                  interval={1}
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
                <Legend wrapperStyle={{ fontSize: '12px', color: '#CDC6C1' }} />
                <Bar
                  dataKey="webtufeFoodMoM"
                  name="Web TÜFE Gıda Aylık (%)"
                  fill="#9B72FF"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Side-by-Side Embedded Dark Tables */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left: Hacettepe Primary Food & Dining */}
          <div className="overflow-hidden rounded-[18px] border border-[#1D1612]/15 bg-[#1A1512] text-[#FDF5F1] shadow-xl">
            <div className="border-b border-[#2E2824] bg-[#221D1A] px-5 py-3.5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B497FF]">
                1. ÖNCELİK · KAMPÜS VERİLERİ
              </span>
              <h3 className="mt-0.5 text-[14.5px] font-semibold text-[#FDF5F1]">
                Hacettepe Yemekhane, ŞOK Market & Kampüs Restoranları
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#2E2824] font-mono-code text-[10.5px] uppercase text-[#A19A96]">
                    <th className="px-5 py-2.5">Kalem</th>
                    <th className="px-3 py-2.5 text-right">Ara 2026</th>
                    <th className="px-5 py-2.5 text-right">Yıllık / Baz</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#292320] tabular-nums">
                  {hacettepeFoodHighlights.map((item) => (
                    <tr key={item.id} className="hover:bg-[#221D1A]">
                      <td className="px-5 py-2.5">
                        <div className="font-medium text-[#E7E0DB]">{item.shortName}</div>
                        <div className="font-mono-code text-[10px] text-[#A19A96]">{item.unit}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono-code font-semibold text-[#FDF5F1]">
                        {formatTRY(item.latestPrice)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono-code">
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
            <div className="border-b border-[#2E2824] bg-[#221D1A] px-5 py-3.5">
              <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B4A0FF]">
                TAMAMLAYICI SERİ · WEBTUFE.COM (ARA 2026)
              </span>
              <h3 className="mt-0.5 text-[14.5px] font-semibold text-[#FDF5F1]">
                Web TÜFE Temel Gıda Alt Grupları Kırılımı
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#2E2824] font-mono-code text-[10.5px] uppercase text-[#A19A96]">
                    <th className="px-5 py-2.5">Gıda Alt Grubu</th>
                    <th className="px-2 py-2.5 text-right">Ağırlık</th>
                    <th className="px-2 py-2.5 text-right">Aylık</th>
                    <th className="px-5 py-2.5 text-right">Yıllık</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#292320] tabular-nums">
                  {WEB_TUFE_FOOD_SUBGROUPS_DEC_2026.map((sub) => (
                    <tr key={sub.name} className="hover:bg-[#221D1A]">
                      <td className="px-5 py-2 font-medium text-[#E7E0DB]">{sub.name}</td>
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
                      <td className="whitespace-nowrap px-5 py-2 text-right font-mono-code font-semibold text-[#F56665]">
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
