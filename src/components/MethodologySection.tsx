import { BookOpen, MoveHorizontal } from 'lucide-react';
import { ACADEMIC_CALIBRATION_META } from '../data/academicCalibration';
import {
  COVERED_TUIK_WEIGHT_TOTAL,
  EXCLUDED_TUIK_GROUPS,
} from '../data/indexEngine';
import type { IndexReport, WeightProfileId } from '../types';
import { confidenceBadgeMeta, formatNumber, formatPct } from '../utils/format';

interface MethodologySectionProps {
  report: IndexReport;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateReferences: () => void;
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
  onNavigateReferences,
}: MethodologySectionProps) {
  return (
    <section
      id="metodoloji"
      className="scroll-mt-[112px] pt-10 sm:pt-12 lg:scroll-mt-[84px]"
    >
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-6 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            05 · AĞIRLIK YAPISI VE METODOLOJİ
          </p>
          <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            Akademik Öğrenci Kalibrasyonu, TÜİK 2026 Uyumu ve Veri Şeffaflığı
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onNavigateReferences}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#7C4FE8]/60 bg-[#7C4FE8]/15 px-4 py-2 text-[12.5px] font-medium text-[#D4C2FF] transition-colors hover:border-[#8E64F2] hover:bg-[#7C4FE8]/25"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Akademik Referanslar →
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeWeightProfile(
                report.weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
              )
            }
            className="inline-flex shrink-0 items-center rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E]"
          >
            {report.weightProfile === 'student_budget'
              ? 'TÜİK 2026 ile Kıyasla →'
              : 'Öğrenci Sepetine Dön →'}
          </button>
        </div>
      </div>

      {/* Weights Comparison Table */}
      <div className="zen-card overflow-hidden rounded-[18px]">
        <div className="border-b border-[#352F2C] bg-[#27221E] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
              Tablo 1 · Öğrenci Sepeti (Cengiz &amp; Saruç, 2023 Kalibrasyonu) ve TÜİK 2026 Ağırlıkları
            </h3>
            <span className="inline-flex items-center gap-1 font-mono-code text-[10.5px] text-[#A19A96] sm:hidden">
              <MoveHorizontal className="h-3 w-3" aria-hidden="true" />
              Yana kaydırın
            </span>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-[#A19A96] sm:text-[12.5px]">
            HÜ-TÜFE varsayılan olarak{' '}
            <strong className="text-[#FDF5F1]">
              {ACADEMIC_CALIBRATION_META.shortCitation} (Tablo 7, n={ACADEMIC_CALIBRATION_META.sampleSize})
            </strong>{' '}
            üniversite öğrencisi tüketim harcaması araştırmasına göre kalibre edilen{' '}
            <strong className="text-[#FDF5F1]">Öğrenci Sepeti</strong> ağırlıklarını (kapsanan 9
            COICOP-2018 grubu ={' '}
            <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
              %{formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)}
            </strong>{' '}
            → %100) kullanır. Karşılaştırma için resmi TÜİK 2026 ağırlıkları (
            <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
              %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
            </strong>
            ) da nispi oranları korunarak %100’e ölçeklenmiştir.{' '}
            <button
              type="button"
              onClick={onNavigateReferences}
              className="font-medium text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
            >
              Kalibrasyon tablosu ve kaynakçayı inceleyin →
            </button>
          </p>
        </div>

        <div className="chart-scroll overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-[12.5px] sm:text-[13px]">
            <thead>
              <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96] sm:text-[10.5px]">
                <th className="sticky left-0 z-10 bg-[#201B18] px-4 py-3 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                  Harcama Grubu
                </th>
                <th className="px-3 py-3 text-right">Öğrenci (Kalibre)</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Norm.</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Orij.</th>
                <th className="px-3 py-3 text-right">Yıllık</th>
                <th className="px-4 py-3 text-right sm:px-5">Seri</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292320] font-mono-code tabular-nums">
              {report.groups.map((g) => (
                <tr key={g.id} className="hover:bg-[#27221E]">
                  <td className="sticky left-0 z-10 bg-[#201B18] px-4 py-3 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                    <div className="flex items-center gap-2 sm:gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                      />
                      <div className="min-w-0">
                        <span className="block font-semibold leading-snug text-[#FDF5F1]">
                          {g.shortName}
                          <span className="hidden sm:inline">
                            {g.name !== g.shortName ? ` · ${g.name}` : ''}
                          </span>
                        </span>
                        <span className="hidden text-[11px] text-[#A19A96] sm:block">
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
                  <td className="whitespace-nowrap px-4 py-3 text-right text-[#A19A96] sm:px-5">
                    {g.items.filter((i) => i.inIndex).length} / {g.items.length}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#27221E] font-semibold text-[#FDF5F1]">
                <td className="sticky left-0 z-10 bg-[#27221E] px-4 py-3.5 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:px-5 sm:shadow-none">
                  Kapsanan {report.groups.length} Ana Grup Toplamı
                </td>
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
                <td className="whitespace-nowrap px-4 py-3.5 text-right sm:px-5">
                  {report.indexedSeriesCount} / {report.totalSeriesCount}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Excluded Groups & Transparency Notes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
            Kapsam Dışı Bırakılan TÜİK Grupları (%16,30)
          </h3>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#A19A96] sm:text-[13px]">
            Kampüse özgü doğrudan tarife veya veri serisi bulunmayan son 3 grup sepet dışında
            tutulmuş, kapsanan 9 grubun nispi ağırlıkları korunarak %100’e tamamlanmıştır (Cengiz
            &amp; Saruç, 2023 kalibrasyonunda da aynı kapsam dışı kalemler %7,83 pay ile simetrik
            biçimde dışarıda bırakılmıştır):
          </p>
          <ul className="mt-4 space-y-2 text-[12.5px] text-[#CDC6C1] tabular-nums">
            {EXCLUDED_TUIK_GROUPS.map((ex) => (
              <li
                key={ex.name}
                className="flex items-center justify-between gap-2 border-b border-[#292320] pb-2 last:border-b-0"
              >
                <span>{ex.name}</span>
                <span className="shrink-0 font-mono-code font-medium text-[#A19A96]">
                  %{formatNumber(ex.weight, 2)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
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
              <strong className="text-[#FDF5F1]">Akademik Sepet Kalibrasyonu:</strong> Öğrenci
              Sepeti ağırlıkları, hakemli saha çalışması Cengiz &amp; Saruç (2023) Tablo 7
              verisinden COICOP-2018 eşleştirmesiyle türetilmiştir.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">Resmi Tarifeler (Basamak Seri):</strong> Hacettepe
              SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO ve Ankara dolmuş
              ücretleri kesin yürürlük tarihleriyle ileri taşınmıştır.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">ŞOK Market &amp; Web TÜFE Gıda:</strong> Kamuya açık
              günlük ŞOK geçmişi olmadığından doğrulanmış katalog noktaları arasındaki boş aylar Web
              TÜFE Gıda aylık serisiyle zincirlenmiştir.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">Otomatik Güncelleme (GitHub Actions):</strong>{' '}
              Haftada iki kez çalışan cron işiyle Web TÜFE, Atatepe Cafe (406 ürün / FineDine QR),
              Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF’leri, Ofiss Kırtasiye ve ŞOK Market
              kontrolleri otomatik olarak arşivlenir.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
