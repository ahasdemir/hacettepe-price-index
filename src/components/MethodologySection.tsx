import {
  COVERED_TUIK_WEIGHT_TOTAL,
  EXCLUDED_TUIK_GROUPS,
} from '../data/indexEngine';
import type { IndexReport, WeightProfileId } from '../types';
import { confidenceBadgeMeta, formatNumber, formatPct } from '../utils/format';

interface MethodologySectionProps {
  report: IndexReport;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
}

const CONFIDENCE_ORDER = [
  'verified',
  'webtufe',
  'press_reported',
  'catalog_archive',
  'community_reported',
  'community_estimate',
] as const;

export function MethodologySection({
  report,
  onChangeWeightProfile,
}: MethodologySectionProps) {
  return (
    <section id="metodoloji" className="border-t border-[#E8E3DB] pt-8">
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-xs font-bold tracking-wider text-[#961D29]">
              05
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#71717A]">
              AĞIRLIK YAPISI VE METODOLOJİ
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl">
            TÜİK 2026 COICOP-2018 Ağırlık Uyumu ve Veri Şeffaflığı
          </h2>
        </div>

        <div className="flex items-center gap-2 text-[12px]">
          <span className="text-[#71717A]">Aktif profil:</span>
          <button
            type="button"
            onClick={() =>
              onChangeWeightProfile(
                report.weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
              )
            }
            className="rounded-lg border border-[#E8E3DB] bg-white px-3 py-1.5 font-medium text-[#18181B] hover:bg-[#F3F0EA]"
          >
            {report.weightProfile === 'tuik_2026'
              ? 'Öğrenci Sepetine Geç →'
              : 'TÜİK 2026 Profiline Dön →'}
          </button>
        </div>
      </div>

      {/* Weights Comparison Table */}
      <div className="overflow-hidden rounded-xl border border-[#E8E3DB] bg-white">
        <div className="border-b border-[#E8E3DB] bg-[#FAF8F5] px-5 py-3.5">
          <h3 className="text-[14px] font-semibold text-[#18181B]">
            Tablo 1 · TÜİK 2026 Resmi Ağırlıkları ve HÜ-TÜFE Normalize Sepet Ağırlıkları
          </h3>
          <p className="mt-0.5 text-[12px] text-[#71717A]">
            Kapsanan 6 harcama grubu resmi TÜİK 2026 sepetinin{' '}
            <strong className="tabular-nums text-[#18181B]">
              %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
            </strong>
            ’ini temsil eder; HÜ-TÜFE varsayılan profilinde grup içi oranlar bozulmadan{' '}
            <strong>%100</strong>’e yeniden ölçeklenmiştir.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#E8E3DB] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                <th className="px-5 py-3">Harcama Grubu</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Orijinal</th>
                <th className="px-3 py-3 text-right">HÜ-TÜFE (Varsayılan)</th>
                <th className="px-3 py-3 text-right">Öğrenci Sepeti (Alt.)</th>
                <th className="px-3 py-3 text-right">Yıllık Değişim</th>
                <th className="px-5 py-3 text-right">Endeks Serisi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4] tabular-nums">
              {report.groups.map((g) => (
                <tr key={g.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                      />
                      <div>
                        <span className="font-semibold text-[#18181B]">{g.name}</span>
                        <span className="block text-[11px] text-[#71717A]">
                          COICOP-2018: {g.tuikGroupName}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right text-[#52525B]">
                    %{formatNumber(g.tuik2026OriginalWeight, 2)}
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-semibold ${
                      report.weightProfile === 'tuik_2026'
                        ? 'bg-[#FDF2F3]/70 text-[#961D29]'
                        : 'text-[#18181B]'
                    }`}
                  >
                    %{formatNumber(g.tuik2026NormalizedWeight, 2)}
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-semibold ${
                      report.weightProfile === 'student_budget'
                        ? 'bg-[#FDF2F3]/70 text-[#961D29]'
                        : 'text-[#52525B]'
                    }`}
                  >
                    %{formatNumber(g.studentBudgetWeight, 2)}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-[#18181B]">
                    {formatPct(g.latestYoY, 2)}
                  </td>
                  <td className="px-5 py-3 text-right text-[#52525B]">
                    {g.items.filter((i) => i.inIndex).length} / {g.items.length}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#FDF2F3] font-semibold text-[#18181B]">
                <td className="px-5 py-3">Kapsanan 6 Ana Grup Toplamı</td>
                <td className="px-3 py-3 text-right">
                  %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
                </td>
                <td className="px-3 py-3 text-right text-[#961D29]">%100,00</td>
                <td className="px-3 py-3 text-right">%100,00</td>
                <td className="px-3 py-3 text-right text-[#961D29]">
                  {formatPct(report.latestHeadline.yoy, 2)}
                </td>
                <td className="px-5 py-3 text-right">
                  {report.indexedSeriesCount} / {report.totalSeriesCount}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Excluded Groups & Transparency Notes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
          <h3 className="text-[14px] font-semibold text-[#18181B]">
            Kapsam Dışı Bırakılan TÜİK Grupları (%30,05)
          </h3>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#52525B]">
            Kampüse özgü doğrudan tarife veya veri serisi bulunmayan aşağıdaki gruplar mevcut fazda
            sepet dışında tutulmuş, kapsanan 6 grubun ağırlıkları TÜİK’teki nispi oranları korunarak
            %100’e tamamlanmıştır:
          </p>
          <ul className="mt-3 space-y-1.5 text-[12.5px] text-[#3F3F46] tabular-nums">
            {EXCLUDED_TUIK_GROUPS.map((ex) => (
              <li
                key={ex.name}
                className="flex items-center justify-between border-b border-[#F5F2EC] pb-1.5 last:border-b-0"
              >
                <span>{ex.name}</span>
                <span className="font-medium text-[#71717A]">%{formatNumber(ex.weight, 2)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[#E8E3DB] bg-white p-5">
          <h3 className="text-[14px] font-semibold text-[#18181B]">
            Veri Güven Seviyeleri ve Bilinen Boşluklar
          </h3>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CONFIDENCE_ORDER.map((lvl) => {
              const meta = confidenceBadgeMeta(lvl);
              return (
                <span
                  key={lvl}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.className}`}
                >
                  {meta.label}
                </span>
              );
            })}
          </div>
          <ul className="mt-3.5 space-y-2 text-[12.5px] leading-relaxed text-[#52525B]">
            <li>
              <strong className="text-[#18181B]">Resmi Tarifeler (Basamak Seri):</strong> Hacettepe
              SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO ve Ankara dolmuş
              ücretleri kesin yürürlük tarihleriyle ileri taşınmıştır.
            </li>
            <li>
              <strong className="text-[#18181B]">ŞOK Market & Web TÜFE Gıda:</strong> Kamuya açık
              günlük ŞOK geçmişi olmadığından doğrulanmış katalog noktaları arasındaki boş aylar Web
              TÜFE Gıda aylık serisiyle zincirlenmiştir.
            </li>
            <li>
              <strong className="text-[#18181B]">2026 Baz Gözlemleri:</strong> Atatepe & Parlar
              (2022–23 arşivi yok), Çatı Açık Büfe, Pilavita, China Box, Queen’s Burger ve HÜ-TÖMER
              2026 baz noktası olarak Sepet Gezgini’nde yer alır ancak 2023 geriye dönük endeksini
              bozmaz.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
