import { useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Copy, MoveHorizontal } from 'lucide-react';
import {
  ACADEMIC_CALIBRATION_META,
  ACADEMIC_REFERENCES,
  CALIBRATION_MAPPING,
  EXCLUDED_CALIBRATION_ITEMS,
  HUTUFE_SELF_CITATION_APA,
  MEPI_COLLEGIAL_NOTE,
  STRUCTURAL_DIVERGENCE_HIGHLIGHTS,
  type AcademicReference,
} from '../data/academicCalibration';
import type { IndexReport } from '../types';
import { formatNumber, formatPoints } from '../utils/format';

interface ReferencesPageProps {
  report: IndexReport;
  onNavigateHome: (sectionHash?: string) => void;
}

type RefFilter = 'all' | AcademicReference['category'];

const HERO_DIVERGENCE_FEED = [
  {
    id: 'housing',
    headline: 'Öğrencilerin %73,8’i kira veya yurtta; barınma ve enerji bütçenin %29,46’sını alıyor.',
    meta: 'Barınma & Enerji · TÜİK 2026: %13,62',
    delta: '+15,84 puan',
    deltaTone: 'text-[#5EEAD4]',
    mutedTop: true,
  },
  {
    id: 'food_split',
    headline: 'Ev/yurt market gıdası (%17,93) ile yemekhane-kafe harcaması (%15,96) neredeyse eşit.',
    meta: 'Beslenme Kompozisyonu · TÜİK: %29,20 / %13,30',
    delta: '-11,27 / +2,66 p',
    deltaTone: 'text-[#F56665]',
  },
  {
    id: 'transport',
    headline: 'Özel araç ve akaryakıt yerine EGO abonmanı ile dolmuş öne çıkıyor; ulaşım payı yarı yarıya.',
    meta: 'Ulaşım Yapısı · TÜİK 2026: %19,86',
    delta: '-9,91 puan',
    deltaTone: 'text-[#F5B971]',
  },
  {
    id: 'genz_profile',
    headline: 'Eğitim (%5,01), giyim (%10,29) ve tütün/alkol (%6,01) toplamı klasik sepetin belirgin üzerinde.',
    meta: 'Genç Kuşak Profili · TÜİK 2026: %15,14',
    delta: '+6,17 puan',
    deltaTone: 'text-[#B497FF]',
  },
] as const;

function categoryDotColor(category: AcademicReference['category']): string {
  switch (category) {
    case 'calibration':
      return '#B497FF';
    case 'data_benchmark':
      return '#5EEAD4';
    case 'literature':
      return '#716A66';
  }
}

function renderApaCitation(ref: AcademicReference) {
  const volMatch = ref.publicationDetail?.match(/^(\d+)(\([^)]+\),.*)$/);

  return (
    <p className="pl-6 -indent-6 text-[13.5px] leading-[1.72] text-[#EFE9E4] sm:text-[14px]">
      <span>{ref.authorsAndYear} </span>
      {ref.category === 'data_benchmark' ? (
        <>
          <em className="italic text-[#FDF5F1]">{ref.title}</em>{' '}
          {ref.publication !== 'Web TÜFE' && <span>{ref.publication}. </span>}
          {ref.publicationDetail && <span>{ref.publicationDetail} </span>}
        </>
      ) : (
        <>
          <span>{ref.title} </span>
          <em className="italic text-[#FDF5F1]">{ref.publication}</em>
          {volMatch ? (
            <>
              , <em className="italic">{volMatch[1]}</em>
              {volMatch[2]}{' '}
            </>
          ) : ref.publicationDetail ? (
            <>, {ref.publicationDetail} </>
          ) : (
            '. '
          )}
        </>
      )}
      {ref.url && (
        <a
          href={ref.url}
          target="_blank"
          rel="noreferrer"
          className="break-all text-[#B497FF] underline decoration-[#B497FF]/35 underline-offset-4 transition-colors hover:text-[#D4C2FF] hover:decoration-[#D4C2FF]"
        >
          {ref.url}
        </a>
      )}
    </p>
  );
}

export function ReferencesPage({ report, onNavigateHome }: ReferencesPageProps) {
  const [filter, setFilter] = useState<RefFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API fallback ignored silently in restricted contexts
    }
  };

  const filteredRefs =
    filter === 'all'
      ? ACADEMIC_REFERENCES
      : ACADEMIC_REFERENCES.filter((r) => r.category === filter);

  const groupMap = new Map(report.groups.map((g) => [g.id, g]));

  const maxWeight = Math.max(
    ...CALIBRATION_MAPPING.map((row) => {
      const g = groupMap.get(row.groupId);
      return Math.max(row.normalizedWeight, g?.tuik2026NormalizedWeight ?? 0);
    }),
    30
  );

  const filterCounts = {
    all: ACADEMIC_REFERENCES.length,
    calibration: ACADEMIC_REFERENCES.filter((r) => r.category === 'calibration').length,
    data_benchmark: ACADEMIC_REFERENCES.filter((r) => r.category === 'data_benchmark').length,
    literature: ACADEMIC_REFERENCES.filter((r) => r.category === 'literature').length,
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-10 px-3.5 pt-5 pb-14 sm:space-y-12 sm:px-6 sm:pt-12">
      {/* Hero — Asymmetric 12-col layout mirroring Home HeroReportCard proportions */}
      <section className="relative pb-2 sm:pb-4">
        <div
          aria-hidden="true"
          className="zen-dot-field pointer-events-none absolute -right-4 top-6 hidden h-[400px] w-[320px] opacity-55 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] lg:block"
        />

        <div className="relative grid grid-cols-1 items-center gap-9 sm:gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left Column: Editorial Headline + Dual Pills + 3-Metric Strip */}
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] sm:text-[11px]">
              <button
                type="button"
                onClick={() => onNavigateHome()}
                className="inline-flex items-center gap-1 text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                Genel Rapor
              </button>
              <span className="text-[#463F3B]" aria-hidden="true">
                /
              </span>
              <span className="text-[#B497FF]">AKADEMİK KAYNAKÇA VE KALİBRASYON</span>
            </div>

            <h1 className="font-display mt-3 text-[32px] font-medium leading-[1.08] tracking-[-0.03em] text-[#FDF5F1] sm:mt-4 sm:text-[50px] lg:text-[56px]">
              Öğrenci sepetinin ampirik temeli ve kaynakçası.
            </h1>

            <p className="mt-4 max-w-[540px] text-[15px] leading-[1.6] text-[#CDC6C1] sm:mt-5 sm:text-[16.5px]">
              HÜ-TÜFE ağırlıkları hakemli{' '}
              <strong className="font-semibold text-[#FDF5F1]">
                {ACADEMIC_CALIBRATION_META.shortCitation}
              </strong>{' '}
              saha verisiyle kalibre edilmiş; fiyat serileri{' '}
              <strong className="font-semibold text-[#FDF5F1]">Web TÜFE</strong> ve resmi{' '}
              <strong className="font-semibold text-[#FDF5F1]">TÜİK COICOP-2018</strong>{' '}
              çerçevesiyle birleştirilmiştir.
            </p>

            {/* Dual Pill CTAs matching HeroReportCard */}
            <div className="mt-6 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <a
                href="#kaynakca"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#7C4FE8] px-6 py-3 text-[14px] font-semibold text-white transition-colors hover:bg-[#8E64F2] sm:w-auto"
              >
                Kaynakçaya Git
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href="#kalibrasyon-tablosu"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#544E4B] bg-transparent px-5 py-3 text-[14px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] sm:w-auto"
              >
                Kalibrasyon Tablosu
              </a>
            </div>

            <p className="mt-3.5 font-mono-code text-[11px] leading-relaxed text-[#A19A96] sm:text-[11.5px]">
              Maliye Çalışmaları Dergisi (69), 31–47 · DOI: {ACADEMIC_CALIBRATION_META.doi} · APA
              7. Baskı
            </p>

            {/* Bottom 3-Column Metric Strip */}
            <div className="mt-7 grid grid-cols-3 gap-3 border-t border-[#2E2824] pt-6 sm:mt-10 sm:gap-8 sm:pt-7">
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-[34px]">
                  n={ACADEMIC_CALIBRATION_META.sampleSize}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                  Saha örneklemi (Tablo 7 verisi)
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.025em] text-[#FDF5F1] sm:text-[34px]">
                  %{formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                  9 COICOP kapsaması (%100 norm.)
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.025em] text-[#B497FF] sm:text-[34px]">
                  {ACADEMIC_REFERENCES.length} kaynak
                </p>
                <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                  Kalibrasyon, Web TÜFE &amp; literatür
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Compact Stacked Hairline Feed Cards mirroring HeroReportCard */}
          <div className="lg:col-span-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[12px] font-semibold tracking-wide text-[#A19A96]">
                Z kuşağı sepet ayrışması
              </span>
              <span className="text-[11.5px] text-[#716A66]">Öğrenci vs. TÜİK 2026</span>
            </div>

            <div className="relative space-y-2.5 sm:space-y-3">
              {HERO_DIVERGENCE_FEED.map((card) => (
                <a
                  key={card.id}
                  href="#kalibrasyon-tablosu"
                  className={`group block w-full rounded-[14px] border border-[#352F2C] bg-[#201B18]/90 p-3.5 text-left transition-all hover:border-[#544E4B] hover:bg-[#27221E] sm:p-4 ${
                    'mutedTop' in card && card.mutedTop ? 'opacity-90 hover:opacity-100' : ''
                  }`}
                >
                  <p className="text-[13.5px] font-medium leading-[1.48] tracking-[-0.01em] text-[#EFE9E4] group-hover:text-white sm:text-[14px]">
                    {card.headline}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11.5px] sm:mt-3 sm:text-[12px]">
                    <span className="text-[#A19A96]">{card.meta}</span>
                    <span
                      className={`shrink-0 rounded-md bg-white/[0.04] px-2 py-0.5 font-semibold tabular-nums ${card.deltaTone}`}
                    >
                      {card.delta}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: Empirical Weight Comparison + Calibration Table */}
      <section
        id="kalibrasyon-tablosu"
        className="scroll-mt-[112px] border-t border-[#2E2824] pt-8 sm:pt-10 lg:scroll-mt-[84px]"
      >
        <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-6 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              01 · AMPİRİK KALİBRASYON VE AĞIRLIK YAPISI
            </p>
            <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
              Cengiz &amp; Saruç (2023, Tablo 7) → HÜ-TÜFE Ağırlık Dönüşümü
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigateHome('#metodoloji')}
            className="inline-flex shrink-0 self-start items-center rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] sm:self-auto"
          >
            Endeks Metodolojisine Git →
          </button>
        </div>

        {/* Visual Weight Comparison Bars + Editorial Divergence Notes */}
        <div className="zen-card mb-5 rounded-[18px] p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b border-[#2E2824] pb-3.5">
            <div>
              <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
                Şekil R1 · Sepet Ağırlığı Karşılaştırması: Öğrenci Sepeti vs. TÜİK 2026 (%)
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                Kapsanan 9 COICOP-2018 grubunun %100’e normalize edilmiş payları ve puan farkları.
              </p>
            </div>
            <div className="flex items-center gap-4 font-mono-code text-[11px] text-[#A19A96]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#B497FF]" aria-hidden="true" />
                Öğrenci Sepeti
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#68605B]" aria-hidden="true" />
                TÜİK 2026 Norm.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-8 gap-y-3.5 md:grid-cols-2">
            {CALIBRATION_MAPPING.map((row) => {
              const group = groupMap.get(row.groupId);
              if (!group) return null;
              const diff = row.normalizedWeight - group.tuik2026NormalizedWeight;
              const studentWidth = Math.max(3, (row.normalizedWeight / maxWeight) * 100);
              const tuikWidth = Math.max(3, (group.tuik2026NormalizedWeight / maxWeight) * 100);

              return (
                <div key={row.groupId} className="py-1">
                  <div className="flex items-baseline justify-between gap-2 text-[12.5px] sm:text-[13px]">
                    <span className="inline-flex min-w-0 items-center gap-2 font-medium text-[#E7E0DB]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: group.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{group.shortName}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-2.5 font-mono-code text-[11.5px] tabular-nums">
                      <span className="text-[#FDF5F1]">
                        %{formatNumber(row.normalizedWeight, 2)}
                      </span>
                      <span className="text-[#716A66]">/</span>
                      <span className="text-[#A19A96]">
                        %{formatNumber(group.tuik2026NormalizedWeight, 2)}
                      </span>
                      <span
                        className={`min-w-[62px] text-right font-semibold ${
                          diff > 0.5
                            ? 'text-[#5EEAD4]'
                            : diff < -0.5
                            ? 'text-[#F5B971]'
                            : 'text-[#A19A96]'
                        }`}
                      >
                        {formatPoints(diff, 2).replace(' puan', ' p')}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#292320]">
                      <div
                        className="h-full rounded-full bg-[#B497FF]"
                        style={{ width: `${studentWidth}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#292320]">
                      <div
                        className="h-full rounded-full bg-[#68605B]"
                        style={{ width: `${tuikWidth}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Editorial Structural Notes (flat hairline-divided, zero nested cards) */}
          <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-4 border-t border-[#2E2824] pt-5 md:grid-cols-2">
            {STRUCTURAL_DIVERGENCE_HIGHLIGHTS.map((item) => (
              <div key={item.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="text-[13px] font-semibold text-[#FDF5F1]">{item.title}</h4>
                  <span
                    className={`shrink-0 font-mono-code text-[11px] font-semibold tabular-nums ${item.deltaTone}`}
                  >
                    {item.delta}
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[#A19A96]">{item.summary}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Calibration Mapping Table (mirrors Home Tablo 1) */}
        <div className="zen-card overflow-hidden rounded-[18px]">
          <div className="border-b border-[#352F2C] bg-[#27221E] px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[14.5px]">
                Tablo R1 · 9 COICOP-2018 Harcama Grubunun Akademik Kalibrasyonu (n = 393)
              </h3>
              <span className="inline-flex items-center gap-1 font-mono-code text-[10.5px] text-[#A19A96] sm:hidden">
                <MoveHorizontal className="h-3 w-3" aria-hidden="true" />
                Yana kaydırın
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-[#A19A96] sm:text-[12.5px]">
              Makaledeki 14 harcama kaleminin (toplam 3.141 ₺; yuvarlanmış ortalama 3.144 ₺) 11’i
              HÜ-TÜFE’nin kapsadığı 9 COICOP-2018 grubuna birebir eşleşerek{' '}
              <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
                2.895 ₺ (%92,17)
              </strong>{' '}
              kapsam sağlamakta ve nispi oranları korunarak %100,00’e normalize edilmektedir.
            </p>
          </div>

          <div className="chart-scroll overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px] sm:text-[13px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#A19A96] sm:text-[10.5px]">
                  <th className="sticky left-0 z-10 bg-[#201B18] px-4 py-3 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                    HÜ-TÜFE Grubu
                  </th>
                  <th className="px-3 py-3">Cengiz &amp; Saruç (2023) Kalemi</th>
                  <th className="px-3 py-3 text-right">Ort. (₺)</th>
                  <th className="px-3 py-3 text-right">Ham Pay</th>
                  <th className="px-3 py-3 text-right">Kalibre Ağırlık</th>
                  <th className="px-3 py-3 text-right">TÜİK 2026 Norm.</th>
                  <th className="px-4 py-3 text-right sm:px-5">Fark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292320] font-mono-code tabular-nums">
                {CALIBRATION_MAPPING.map((row) => {
                  const group = groupMap.get(row.groupId);
                  if (!group) return null;
                  const diff = row.normalizedWeight - group.tuik2026NormalizedWeight;
                  return (
                    <tr key={row.groupId} className="hover:bg-[#27221E]">
                      <td className="sticky left-0 z-10 bg-[#201B18] px-4 py-3 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color }}
                          />
                          <span className="font-semibold text-[#FDF5F1]">{group.shortName}</span>
                        </div>
                      </td>
                      <td className="max-w-[290px] px-3 py-3 font-sans text-[12px] leading-snug text-[#CDC6C1]">
                        {row.sourceLabel}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-[#CDC6C1]">
                        {formatNumber(row.rawTry, 0)} ₺
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-[#A19A96]">
                        %{formatNumber(row.rawSharePct, 2)}
                      </td>
                      <td className="whitespace-nowrap bg-[#7C4FE8]/15 px-3 py-3 text-right font-semibold text-[#B497FF]">
                        %{formatNumber(row.normalizedWeight, 2)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-[#A19A96]">
                        %{formatNumber(group.tuik2026NormalizedWeight, 2)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-semibold sm:px-5 ${
                          diff > 0.5
                            ? 'text-[#5EEAD4]'
                            : diff < -0.5
                            ? 'text-[#F5B971]'
                            : 'text-[#A19A96]'
                        }`}
                      >
                        {formatPoints(diff, 2).replace(' puan', ' p')}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#27221E] font-semibold text-[#FDF5F1]">
                  <td className="sticky left-0 z-10 bg-[#27221E] px-4 py-3.5 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:px-5 sm:shadow-none">
                    Kapsanan 9 Grup Toplamı
                  </td>
                  <td className="px-3 py-3.5 font-sans text-[12px] font-normal text-[#A19A96]">
                    Hariç tutulan 3 kalem: 246 ₺ (%7,83)
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-right">
                    {formatNumber(ACADEMIC_CALIBRATION_META.coveredSubtotalTry, 0)} ₺
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-right">
                    %{formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-right text-[#B497FF]">
                    %100,00
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-right">%100,00</td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-right text-[#A19A96] sm:px-5">
                    0,00 p
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#2E2824] bg-[#1D1815] px-4 py-3.5 text-[12px] leading-relaxed text-[#A19A96] sm:px-5">
            <strong className="text-[#FDF5F1]">Kalibrasyon Dışı Bırakılan Kalemler (246 ₺ · %7,83):</strong>{' '}
            {EXCLUDED_CALIBRATION_ITEMS.map(
              (item) => `${item.name} (${item.rawTry} ₺, %${formatNumber(item.rawSharePct, 2)})`
            ).join(' · ')}
            . Bu üç kalem, HÜ-TÜFE’de doğrudan fiyat serisi izlenmeyen Sağlık ve Çeşitli Mal/Hizmetler
            COICOP gruplarına karşılık geldiğinden TÜİK 2026 profiliyle metodolojik simetriyi
            korumak üzere dışarıda bırakılmıştır.
          </div>
        </div>
      </section>

      {/* Section 02: Academic Bibliography (Single clean editorial container, Home-style tabs) */}
      <section
        id="kaynakca"
        className="scroll-mt-[112px] border-t border-[#2E2824] pt-8 sm:pt-10 lg:scroll-mt-[84px]"
      >
        <div className="mb-5 flex flex-col justify-between gap-4 sm:mb-6 lg:flex-row lg:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              02 · AKADEMİK KAYNAKÇA (APA 7. BASKI)
            </p>
            <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
              Kaynakça ve Veri Platformları
            </h2>
            <p className="mt-1.5 text-[13px] text-[#A19A96]">
              Sepet kalibrasyonu, Web TÜFE fiyat serileri, ODTÜ MEPI emsal çalışmaları ve Z kuşağı
              tüketim literatürü.
            </p>
          </div>

          {/* Segmented Tab Switcher matching Home Page cream active tab */}
          <div
            role="tablist"
            aria-label="Kaynak kategorisi filtresi"
            className="no-scrollbar inline-flex max-w-full self-start overflow-x-auto rounded-full border border-[#352F2C] bg-[#221D1A] p-1 text-[11.5px] sm:text-[12px] lg:self-auto"
          >
            {(
              [
                { id: 'all', label: `Tümü (${filterCounts.all})` },
                { id: 'calibration', label: `Kalibrasyon (${filterCounts.calibration})` },
                { id: 'data_benchmark', label: `Web TÜFE & TÜİK (${filterCounts.data_benchmark})` },
                { id: 'literature', label: `Literatür (${filterCounts.literature})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-medium transition-colors sm:px-3.5 ${
                    active
                      ? 'bg-[#FDF5F1] text-[#1D1612]'
                      : 'text-[#CDC6C1] hover:text-[#FDF5F1]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="zen-card overflow-hidden rounded-[18px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#352F2C] bg-[#27221E] px-4 py-3 sm:px-6">
            <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              APA 7. Baskı Kaynak Dizini
            </span>
            <span className="font-mono-code text-[11px] tabular-nums text-[#A19A96]">
              {filteredRefs.length} / {ACADEMIC_REFERENCES.length} kayıt
            </span>
          </div>

          <ol className="divide-y divide-[#292320]">
            {filteredRefs.map((ref, idx) => {
              const isCopied = copiedId === ref.id;

              return (
                <li
                  key={ref.id}
                  className="px-4 py-4 transition-colors hover:bg-[#241F1B] sm:px-6 sm:py-5"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 font-mono-code text-[11px]">
                      <span className="tabular-nums text-[#716A66]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: categoryDotColor(ref.category) }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-[#CDC6C1]">{ref.badge}</span>
                      {ref.highlightTag && (
                        <>
                          <span className="text-[#463F3B]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[#8D8580]">{ref.highlightTag}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-4 font-mono-code text-[11px] no-print">
                      <button
                        type="button"
                        onClick={() => handleCopy(ref.id, ref.apaPlainText)}
                        className="inline-flex items-center gap-1 text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3 w-3 text-[#5EEAD4]" aria-hidden="true" />
                            <span className="text-[#5EEAD4]">Kopyalandı</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Kopyala</span>
                          </>
                        )}
                      </button>

                      {ref.url && (
                        <a
                          href={ref.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#B497FF] transition-colors hover:text-[#D4C2FF]"
                        >
                          <span>{ref.urlLabel ?? 'Kaynak'}</span>
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>

                  {renderApaCitation(ref)}

                  <p className="mt-2 pl-6 text-[12.5px] leading-relaxed text-[#A19A96]">
                    {ref.usageNote}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Section 03: Friendly Collegial Note on Neighboring METU MEPI */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="mb-5 sm:mb-6">
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            03 · {MEPI_COLLEGIAL_NOTE.eyebrow}
          </p>
          <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            {MEPI_COLLEGIAL_NOTE.title}
          </h2>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left: Clean editorial prose without heavy callout box */}
          <div className="space-y-3.5 text-[14px] leading-[1.75] text-[#CDC6C1] sm:text-[14.5px] lg:col-span-7">
            {MEPI_COLLEGIAL_NOTE.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
            <p className="border-l-2 border-[#352F2C] pt-0.5 pl-4 text-[13.5px] italic leading-relaxed text-[#A19A96]">
              {MEPI_COLLEGIAL_NOTE.closing}
            </p>
          </div>

          {/* Right: Compact hairline comparison card */}
          <div className="zen-card overflow-hidden rounded-[18px] lg:col-span-5">
            <div className="border-b border-[#352F2C] bg-[#27221E] px-4 py-3 sm:px-5">
              <h3 className="text-[13.5px] font-semibold text-[#FDF5F1]">
                Metodolojik Ayrım Özeti
              </h3>
            </div>
            <div className="divide-y divide-[#292320]">
              {MEPI_COLLEGIAL_NOTE.highlights.map((item, idx) => (
                <div key={item.label} className="px-4 py-4 sm:px-5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: idx === 0 ? '#5EEAD4' : '#B497FF' }}
                      aria-hidden="true"
                    />
                    <p className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.06em] text-[#FDF5F1]">
                      {item.label}
                    </p>
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#A19A96]">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 04: How to Cite HÜ-TÜFE */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
                04 · BU ÇALIŞMAYA ATIF (APA 7)
              </p>
              <h3 className="font-display mt-1 text-[18px] font-medium text-[#FDF5F1]">
                HÜ-TÜFE Veri Seti ve Raporunu Kaynak Gösterme
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('self-citation', HUTUFE_SELF_CITATION_APA)}
              className="inline-flex shrink-0 self-start items-center gap-1.5 rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] sm:self-auto no-print"
            >
              {copiedId === 'self-citation' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
                  <span className="text-[#5EEAD4]">Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                  <span>Atfı Kopyala</span>
                </>
              )}
            </button>
          </div>
          <p className="mt-4 border-t border-[#292320] pt-4 pl-6 -indent-6 text-[13.5px] leading-relaxed text-[#E7E0DB]">
            Hasdemir, A. (2026).{' '}
            <em className="italic text-[#FDF5F1]">
              HÜ-TÜFE: Hacettepe Öğrenci Fiyat Endeksi (2023–2026)
            </em>{' '}
            [Açık veri seti ve web uygulaması]. GitHub.{' '}
            <a
              href="https://github.com/ahasdemir/hacettepe-price-index"
              target="_blank"
              rel="noreferrer"
              className="break-all text-[#B497FF] underline decoration-[#B497FF]/35 underline-offset-4 hover:text-[#D4C2FF]"
            >
              https://github.com/ahasdemir/hacettepe-price-index
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}
