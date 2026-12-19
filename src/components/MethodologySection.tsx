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
    <section id="metodoloji" className="pt-12">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            05 · AĞIRLIK YAPISI VE METODOLOJİ
          </p>
          <h2 className="font-display mt-1.5 text-2xl font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            TÜİK 2026 COICOP-2018 Ağırlık Uyumu ve Veri Şeffaflığı
          </h2>
        </div>

        <button
          type="button"
          onClick={() =>
            onChangeWeightProfile(
              report.weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
            )
          }
          className="inline-flex items-center rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E]"
        >
          {report.weightProfile === 'student_budget'
            ? 'TÜİK 2026 ile Kıyasla →'
            : 'Öğrenci Sepetine Dön →'}
        </button>
      </div>

      {/* Weights Comparison Table */}
      <div className="zen-card overflow-hidden rounded-[18px]">
        <div className="border-b border-[#352F2C] bg-[#27221E] px-5 py-4">
          <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
            Tablo 1 · Öğrenci Sepeti (Varsayılan) ve TÜİK 2026 Karşılaştırmalı Ağırlıkları
          </h3>
          <p className="mt-1 text-[12.5px] text-[#A19A96]">
            HÜ-TÜFE varsayılan olarak <strong className="text-[#FDF5F1]">Öğrenci Sepeti</strong>{' '}
            ağırlıklarını kullanır. Karşılaştırma için kapsanan {report.groups.length} grubun resmi
            TÜİK 2026 ağırlıkları (
            <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
              %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
            </strong>
            ) nispi oranları korunarak %100’e ölçeklenmiştir.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#2E2824] font-mono-code text-[10.5px] uppercase tracking-[0.06em] text-[#A19A96]">
                <th className="px-5 py-3">Harcama Grubu</th>
                <th className="px-3 py-3 text-right">Öğrenci (Vars.)</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Norm.</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Orij.</th>
                <th className="px-3 py-3 text-right">Yıllık</th>
                <th className="px-5 py-3 text-right">Seri</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292320] font-mono-code tabular-nums">
              {report.groups.map((g) => (
                <tr key={g.id} className="hover:bg-[#27221E]">
                  <td className="px-5 py-3 font-sans">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                      />
                      <div>
                        <span className="font-semibold text-[#FDF5F1]">{g.name}</span>
                        <span className="block text-[11px] text-[#A19A96]">
                          COICOP-2018: {g.tuikGroupName}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-3 text-right font-semibold ${
                      report.weightProfile === 'student_budget'
                        ? 'bg-[#7C4FE8]/15 text-[#B497FF]'
                        : 'text-[#E7E0DB]'
                    }`}
                  >
                    %{formatNumber(g.studentBudgetWeight, 2)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-3 text-right font-semibold ${
                      report.weightProfile === 'tuik_2026'
                        ? 'bg-[#7C4FE8]/15 text-[#B497FF]'
                        : 'text-[#A19A96]'
                    }`}
                  >
                    %{formatNumber(g.tuik2026NormalizedWeight, 2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right text-[#A19A96]">
                    %{formatNumber(g.tuik2026OriginalWeight, 2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-[#FDF5F1]">
                    {formatPct(g.latestYoY, 2)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right text-[#A19A96]">
                    {g.items.filter((i) => i.inIndex).length} / {g.items.length}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#27221E] font-semibold text-[#FDF5F1]">
                <td className="px-5 py-3.5 font-sans">Kapsanan {report.groups.length} Ana Grup Toplamı</td>
                <td
                  className={`whitespace-nowrap px-3 py-3.5 text-right ${
                    report.weightProfile === 'student_budget' ? 'text-[#B497FF]' : ''
                  }`}
                >
                  %100,00
                </td>
                <td
                  className={`whitespace-nowrap px-3 py-3.5 text-right ${
                    report.weightProfile === 'tuik_2026' ? 'text-[#B497FF]' : ''
                  }`}
                >
                  %100,00
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 text-right">
                  %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 text-right text-[#B497FF]">
                  {formatPct(report.latestHeadline.yoy, 2)}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 text-right">
                  {report.indexedSeriesCount} / {report.totalSeriesCount}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Excluded Groups & Transparency Notes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
            Kapsam Dışı Bırakılan TÜİK Grupları (%16,30)
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#A19A96]">
            Kampüse özgü doğrudan tarife veya veri serisi bulunmayan son 3 grup sepet dışında
            tutulmuş, kapsanan 9 grubun nispi ağırlıkları korunarak %100’e tamamlanmıştır:
          </p>
          <ul className="mt-4 space-y-2 text-[12.5px] text-[#CDC6C1] tabular-nums">
            {EXCLUDED_TUIK_GROUPS.map((ex) => (
              <li
                key={ex.name}
                className="flex items-center justify-between border-b border-[#292320] pb-2 last:border-b-0"
              >
                <span>{ex.name}</span>
                <span className="font-mono-code font-medium text-[#A19A96]">
                  %{formatNumber(ex.weight, 2)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <h3 className="text-[14.5px] font-semibold text-[#FDF5F1]">
            Veri Güven Seviyeleri ve Bilinen Boşluklar
          </h3>
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {CONFIDENCE_ORDER.map((lvl) => {
              const meta = confidenceBadgeMeta(lvl);
              return (
                <span
                  key={lvl}
                  className={`rounded-full border px-2.5 py-0.5 font-mono-code text-[10.5px] font-medium ${meta.className}`}
                >
                  {meta.label}
                </span>
              );
            })}
          </div>
          <ul className="mt-4 space-y-2.5 text-[12.5px] leading-relaxed text-[#CDC6C1]">
            <li>
              <strong className="text-[#FDF5F1]">Resmi Tarifeler (Basamak Seri):</strong> Hacettepe
              SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO ve Ankara dolmuş
              ücretleri kesin yürürlük tarihleriyle ileri taşınmıştır.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">ŞOK Market & Web TÜFE Gıda:</strong> Kamuya açık
              günlük ŞOK geçmişi olmadığından doğrulanmış katalog noktaları arasındaki boş aylar Web
              TÜFE Gıda aylık serisiyle zincirlenmiştir.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">2026 Baz Gözlemleri:</strong> Atatepe & Parlar,
              Atatepe Cafe (FineDine QR), Çatı Açık Büfe, Pilavita, Queen’s Burger ve HÜ-TÖMER 2026 baz noktası
              olarak Sepet Gezgini’nde yer alır ancak 2023 geriye dönük endeksini bozmaz.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">Otomatik Güncelleme (GitHub Actions):</strong>{' '}
              Haftada iki kez çalışan cron işiyle Web TÜFE, Atatepe Cafe (406 ürün / FineDine QR),
              Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF’leri, Ofiss Kırtasiye ve ŞOK Market kontrolleri
              otomatik olarak arşivlenir.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
