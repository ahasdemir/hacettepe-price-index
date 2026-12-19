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
        'pilavita_tavuklu_pilav',
        'chinabox_bento1',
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
    <section id="gida-webtufe" className="border-t border-[#E8E3DB] pt-8">
      <div className="mb-5">
        <div className="flex items-center gap-2">
          <span className="tabular-nums text-xs font-bold tracking-wider text-[#961D29]">
            04
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
            BESLENME VE GIDA ENTEGRASYONU
          </span>
        </div>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl">
          Gıda ve Beslenme: Hacettepe Verileri + Web TÜFE Gıda Serisi
        </h2>
        <p className="mt-1 max-w-3xl text-[13px] text-[#52525B]">
          Beslenme ve gıda sepetinde birincil kaynak olarak Hacettepe Merkez Yemekhane ve Beytepe
          kampüs içi ŞOK Market / restoran gözlemleri kullanılmakta; taze meyve-sebze, et, ekmek ve
          günlük arşiv boşlukları doğrudan <strong>webtufe.com</strong> Gıda ve Alkolsüz İçecekler
          serisiyle tamamlanmaktadır.
        </p>
      </div>

      {/* Web TÜFE Food Monthly Bar Chart */}
      <div className="mb-5 rounded-xl border border-[#E8E3DB] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#F0ECE4] pb-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[#18181B]">
              Şekil 5 · Web TÜFE Gıda ve Alkolsüz İçecekler Aylık Değişimi (Şubat 2025 – Aralık 2026)
            </h3>
            <p className="mt-0.5 text-[12px] text-[#71717A]">
              Aralık 2026 (öncü): Aylık <strong>%2,63</strong> · Yıllık <strong>%33,43</strong>{' '}
              (Kaynak: webtufe.com kamuya açık değerlendirme raporları).
            </p>
          </div>
          <span className="rounded bg-[#F9EBEB] px-2 py-0.5 text-[11px] font-semibold text-[#961D29]">
            23 Aylık Gerçek Seri
          </span>
        </div>

        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={foodSeries2025} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10.5, fill: '#71717A' }}
                tickLine={false}
                axisLine={{ stroke: '#E8E3DB' }}
                interval={1}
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
                      <p className="font-semibold text-[#18181B]">{formatPeriodFull(pt.period)}</p>
                      <p className="mt-1 text-[#961D29]">
                        Web TÜFE Gıda Aylık: <strong>{formatPct(pt.webtufeFoodMoM, 2, true)}</strong>
                      </p>
                      {pt.webtufeFoodYoY !== null && (
                        <p className="text-[#52525B]">
                          Web TÜFE Gıda Yıllık: <strong>{formatPct(pt.webtufeFoodYoY, 2)}</strong>
                        </p>
                      )}
                      {pt.tuikFoodYoY !== null && (
                        <p className="text-[#D97706]">
                          TÜİK Gıda Yıllık: <strong>{formatPct(pt.tuikFoodYoY, 2)}</strong>
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar
                dataKey="webtufeFoodMoM"
                name="Web TÜFE Gıda Aylık (%)"
                fill="#961D29"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Side-by-Side Tables: Left = Hacettepe Primary, Right = Web TÜFE Subgroups */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Hacettepe Primary Food & Dining */}
        <div className="overflow-hidden rounded-xl border border-[#E8E3DB] bg-white">
          <div className="border-b border-[#E8E3DB] bg-[#FAF8F5] px-4 py-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#961D29]">
              1. ÖNCELİK · KAMPÜS VERİLERİ
            </span>
            <h3 className="text-[14px] font-bold text-[#18181B]">
              Hacettepe Yemekhane, ŞOK Market & Kampüs Restoranları
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[#F0ECE4] text-[11px] font-semibold uppercase text-[#71717A]">
                  <th className="px-4 py-2.5">Kalem</th>
                  <th className="px-3 py-2.5 text-right">Ara 2026</th>
                  <th className="px-4 py-2.5 text-right">Yıllık / Toplam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5F2EC] tabular-nums">
                {hacettepeFoodHighlights.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAF8F5]">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#18181B]">{item.shortName}</div>
                      <div className="text-[10.5px] text-[#71717A]">{item.unit}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-[#18181B]">
                      {formatTRY(item.latestPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {item.yoyChange !== null ? (
                        <span className="font-semibold text-[#961D29]">
                          {formatPct(item.yoyChange, 1)}
                        </span>
                      ) : (
                        <span className="rounded bg-[#F3F0EA] px-1.5 py-0.5 text-[10.5px] text-[#52525B]">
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
        <div className="overflow-hidden rounded-xl border border-[#E8E3DB] bg-white">
          <div className="border-b border-[#E8E3DB] bg-[#FAF8F5] px-4 py-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#D97706]">
              TAMAMLAYICI SERİ · WEBTUFE.COM (ARA 2026)
            </span>
            <h3 className="text-[14px] font-bold text-[#18181B]">
              Web TÜFE Temel Gıda Alt Grupları Kırılımı
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[#F0ECE4] text-[11px] font-semibold uppercase text-[#71717A]">
                  <th className="px-4 py-2.5">Gıda Alt Grubu</th>
                  <th className="px-2 py-2.5 text-right">Ağırlık</th>
                  <th className="px-2 py-2.5 text-right">Aylık</th>
                  <th className="px-4 py-2.5 text-right">Yıllık</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5F2EC] tabular-nums">
                {WEB_TUFE_FOOD_SUBGROUPS_DEC_2026.map((sub) => (
                  <tr key={sub.name} className="hover:bg-[#FAF8F5]">
                    <td className="px-4 py-2 font-medium text-[#18181B]">{sub.name}</td>
                    <td className="px-2 py-2 text-right text-[#71717A]">
                      %{formatNumber(sub.weight, 1)}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-medium ${
                        sub.mom < 0 ? 'text-emerald-700' : 'text-[#52525B]'
                      }`}
                    >
                      {formatPct(sub.mom, 2, true)}
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-[#961D29]">
                      {formatPct(sub.yoy, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
