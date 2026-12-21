import { useState, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Copy, MoveHorizontal } from 'lucide-react';
import {
  ACADEMIC_CALIBRATION_META,
  ACADEMIC_REFERENCES,
  CALIBRATION_MAPPING,
  EXCLUDED_CALIBRATION_ITEMS,
  MEPI_COLLEGIAL_NOTE,
  SOFTWARE_DATASET_CITATION,
  STRUCTURAL_DIVERGENCE_HIGHLIGHTS,
  type AcademicReference,
} from '../data/academicCalibration';
import type { IndexReport } from '../types';
import { formatNumber, formatPoints } from '../utils/format';

interface ReferencesPageProps {
  report: IndexReport;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateSurvey: () => void;
}

type RefFilter = 'all' | AcademicReference['category'];

function categoryDotColor(category: AcademicReference['category']): string {
  switch (category) {
    case 'calibration':
      return '#B497FF';
    case 'data_benchmark':
      return '#5EEAD4';
    case 'literature':
      return '#B5AEA9';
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
          className="break-all text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 transition-colors hover:text-[#D4C2FF] hover:decoration-[#D4C2FF]"
        >
          {ref.url}
        </a>
      )}
    </p>
  );
}

export function ReferencesPage({
  report,
  onNavigateHome,
  onNavigateSurvey,
}: ReferencesPageProps) {
  const [filter, setFilter] = useState<RefFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { weightSource } = report;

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

  const handleHomeLink = (e: MouseEvent<HTMLAnchorElement>, sectionHash?: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateHome(sectionHash);
  };

  const handleSurveyLink = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateSurvey();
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
    <div className="mx-auto max-w-[1220px] space-y-12 px-3.5 pt-7 pb-14 sm:space-y-16 sm:px-6 sm:pt-12">
      {/* Hero — Asymmetric 12-col layout with single non-duplicated structural divergence rail */}
      <section className="relative pb-2 sm:pb-4">
        <div
          aria-hidden="true"
          className="zen-dot-field pointer-events-none absolute -right-4 top-6 hidden h-[380px] w-[300px] opacity-50 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] lg:block"
        />

        <div className="relative grid grid-cols-1 items-start gap-9 sm:gap-12 lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Left Column */}
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] sm:text-[11px]">
              <a
                href="/"
                onClick={(e) => handleHomeLink(e)}
                className="inline-flex items-center gap-1 text-[#B5AEA9] transition-colors hover:text-[#FDF5F1]"
              >
                <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                Genel Rapor
              </a>
              <span className="text-[#A19A96]" aria-hidden="true">
                /
              </span>
              <span className="text-[#B497FF]">AKADEMİK KAYNAKÇA VE KALİBRASYON</span>
            </div>

            <h1 className="font-display mt-3.5 text-[32px] font-medium leading-[1.06] tracking-[-0.028em] text-[#FDF5F1] sm:mt-4 sm:text-[48px] lg:text-[54px]">
              Öğrenci sepetinin ampirik temeli ve kaynakçası.
            </h1>

            <p className="mt-4 max-w-[540px] text-[15px] leading-[1.6] text-[#CDC6C1] sm:mt-5 sm:text-[16.5px]">
              Hacettepe öğrenci harcama anketinde{' '}
              <strong className="font-semibold text-[#FDF5F1]">
                n ≥ {weightSource.minResponses}
              </strong>{' '}
              yanıt toplanana kadar HÜ-TÜFE ağırlıkları hakemli{' '}
              <strong className="font-semibold text-[#FDF5F1]">
                {ACADEMIC_CALIBRATION_META.shortCitation}
              </strong>{' '}
              Kırklareli 2021–22 verisiyle geçici proxy olarak kalibre edilir; fiyat serileri{' '}
              <strong className="font-semibold text-[#FDF5F1]">Web TÜFE</strong> ve{' '}
              <strong className="font-semibold text-[#FDF5F1]">TÜİK COICOP-2018 (9/12 grup)</strong>{' '}
              çerçevesiyle birleştirilir.
            </p>

            {/* CTAs */}
            <div className="mt-6 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 no-print">
              <a
                href="/anket"
                onClick={handleSurveyLink}
                className="zen-btn-primary inline-flex h-11 w-full items-center justify-center gap-2 px-6 text-[14px] sm:w-auto"
              >
                Hacettepe Anketine Katıl
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href="#kaynakca"
                className="zen-btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-5 text-[14px] sm:w-auto"
              >
                Dış Kaynakçaya Git
              </a>
              <a
                href="#kalibrasyon-tablosu"
                className="zen-btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-5 text-[14px] sm:w-auto"
              >
                Kalibrasyon Tablosu
              </a>
            </div>

            <p className="mt-4 font-mono-code text-[11px] leading-relaxed text-[#A19A96] sm:text-[11.5px]">
              Maliye Çalışmaları Dergisi (69), 31–47 · DOI: {ACADEMIC_CALIBRATION_META.doi} · APA
              7. Baskı
            </p>

            {/* Bottom 3-Column Metric Strip */}
            <div className="mt-7 grid grid-cols-1 gap-3 border-t border-[#352F2C] pt-5 sm:mt-9 sm:grid-cols-3 sm:gap-6 sm:pt-6">
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[24px] font-medium tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
                  n={ACADEMIC_CALIBRATION_META.sampleSize}
                </p>
                <p className="mt-1 text-[11.5px] leading-snug text-[#A19A96]">
                  Geçici proxy örneklemi (Kırklareli 2021–22)
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[24px] font-medium tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
                  9 / 12 grup
                </p>
                <p className="mt-1 text-[11.5px] leading-snug text-[#A19A96]">
                  %{formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)} öğrenci · %
                  {formatNumber(ACADEMIC_CALIBRATION_META.tuikCoveredSharePct, 2)} TÜİK kapsamı
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-display whitespace-nowrap tabular-nums text-[24px] font-medium tracking-[-0.026em] text-[#B497FF] sm:text-[32px]">
                  {ACADEMIC_REFERENCES.length} dış kaynak
                </p>
                <p className="mt-1 text-[11.5px] leading-snug text-[#A19A96]">
                  Hakemli literatür, Web TÜFE &amp; TÜİK
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Single authoritative Structural Divergence Highlights (zero duplication) */}
          <div className="lg:col-span-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
                Yapısal Sepet Ayrışması
              </span>
              <span className="text-[11.5px] text-[#A19A96]">Öğrenci vs. TÜİK 2026</span>
            </div>

            <div className="relative space-y-2.5 sm:space-y-3">
              {STRUCTURAL_DIVERGENCE_HIGHLIGHTS.map((item) => (
                <a
                  key={item.id}
                  href="#kalibrasyon-tablosu"
                  className="group block w-full rounded-[14px] border border-[#352F2C] bg-white/[0.02] p-3.5 text-left transition-all hover:border-white/30 hover:bg-white/[0.045] sm:p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono-code text-[10px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
                        {item.eyebrow}
                      </p>
                      <h2 className="mt-1 text-[13.5px] font-semibold leading-[1.42] tracking-[-0.01em] text-[#FDF5F1] group-hover:text-white sm:text-[14px]">
                        {item.title}
                      </h2>
                    </div>
                    <span
                      className={`shrink-0 rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono-code text-[11px] font-semibold tabular-nums ${item.deltaTone}`}
                    >
                      {item.delta}
                    </span>
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-[#B5AEA9]">
                    {item.summary}
                  </p>
                  <p className="mt-2 font-mono-code text-[11px] text-[#A19A96]">
                    Öğrenci: <span className="text-[#FDF5F1]">{item.studentPct}</span> · TÜİK 2026:{' '}
                    <span className="text-[#CDC6C1]">{item.tuikPct}</span>
                  </p>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Prominent Hacettepe Survey Callout Banner */}
      <section className="zen-card rounded-[18px] border-[#7C4FE8]/40 bg-[#7C4FE8]/[0.07] p-5 sm:p-6 no-print">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="max-w-2xl">
            <p className="font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#D4C2FF]">
              GEÇİCİ PROXY → GERÇEK HACETTEPE VERİSİ ({weightSource.responseCount}/
              {weightSource.minResponses} YANIT)
            </p>
            <h2 className="font-display mt-1 text-[19px] font-medium text-[#FDF5F1] sm:text-[22px]">
              Kırklareli 2021–22 ağırlıklarını gerçek Hacettepe sepetiyle değiştirelim.
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#CDC6C1]">
              Cengiz &amp; Saruç (2023) saha araştırması, Hacettepe öğrenci anketi n ≥{' '}
              {weightSource.minResponses} eşiğine ulaşana dek geçici proxy olarak kullanılıyor.
              Anonim aylık harcama tutarlarını 2 dakikada paylaşarak endekse doğrudan katkı
              verebilirsin.
            </p>
          </div>
          <a
            href="/anket"
            onClick={handleSurveyLink}
            className="zen-btn-primary inline-flex h-11 shrink-0 items-center justify-center gap-2 px-6 text-[13.5px]"
          >
            Harcama Anketine Katıl
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Section 01: Empirical Weight Comparison + Calibration Table */}
      <section
        id="kalibrasyon-tablosu"
        className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[116px]"
      >
        <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              01 · GEÇİCİ PROXY KALİBRASYONU VE AĞIRLIK YAPISI
            </p>
            <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
              Cengiz &amp; Saruç (2023, Tablo 7) → HÜ-TÜFE Ağırlık Dönüşümü
            </h2>
          </div>

          <a
            href="/#metodoloji"
            onClick={(e) => handleHomeLink(e, '#metodoloji')}
            className="zen-btn-secondary inline-flex h-10 shrink-0 self-start items-center px-4 text-[12.5px] sm:self-auto no-print"
          >
            Endeks Metodolojisine Git →
          </a>
        </div>

        {/* Visual Weight Comparison Bars */}
        <div className="zen-card mb-5 rounded-[18px] p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b border-[#2E2824] pb-3.5">
            <div>
              <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
                Şekil R1 · Sepet Ağırlığı Karşılaştırması: Öğrenci Proxy vs. TÜİK 2026 (%)
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                Kapsanan 9/12 COICOP-2018 grubunun %100&apos;e normalize edilmiş payları ve puan
                farkları.
              </p>
            </div>
            <div className="flex items-center gap-4 font-mono-code text-[11px] text-[#B5AEA9]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#B497FF]" aria-hidden="true" />
                Öğrenci Proxy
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
                      <span className="text-[#A19A96]">/</span>
                      <span className="text-[#B5AEA9]">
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
        </div>

        {/* Calibration Mapping Table */}
        <div className="zen-card overflow-hidden rounded-[18px]">
          <div className="zen-panel-bar px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
                Tablo R1 · 9/12 COICOP-2018 Harcama Grubunun Proxy Kalibrasyonu (n = 393)
              </h3>
              <span className="inline-flex items-center gap-1 font-mono-code text-[10.5px] text-[#B5AEA9] sm:hidden">
                <MoveHorizontal className="h-3 w-3" aria-hidden="true" />
                Yana kaydırın
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-[#B5AEA9] sm:text-[12.5px]">
              Makaledeki 14 harcama kaleminin (toplam 3.141 ₺; yuvarlanmış ortalama 3.144 ₺) 11&apos;i
              HÜ-TÜFE&apos;nin kapsadığı 9 COICOP-2018 grubuna eşleştirilerek{' '}
              <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
                2.895 ₺ (%92,17)
              </strong>{' '}
              kapsam sağlamakta ve nispi oranları korunarak %100,00&apos;e normalize edilmektedir.
            </p>
          </div>

          <div className="chart-scroll overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px] sm:text-[13px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#B5AEA9] sm:text-[10.5px]">
                  <th className="sticky left-0 z-10 bg-[#1D1815] px-4 py-3 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                    HÜ-TÜFE Grubu
                  </th>
                  <th className="px-3 py-3">Cengiz &amp; Saruç (2023) Kalemi</th>
                  <th className="px-3 py-3 text-right">Ort. (₺)</th>
                  <th className="px-3 py-3 text-right">Ham Pay</th>
                  <th className="px-3 py-3 text-right">Proxy Ağırlık</th>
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
                    <tr key={row.groupId} className="hover:bg-white/[0.03]">
                      <td className="sticky left-0 z-10 bg-[#1D1815] px-4 py-3 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color }}
                            aria-hidden="true"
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
                      <td className="whitespace-nowrap bg-[#7C4FE8]/15 px-3 py-3 text-right font-semibold text-[#D4C2FF]">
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
                <tr className="bg-white/[0.03] font-semibold text-[#FDF5F1]">
                  <td className="sticky left-0 z-10 bg-[#231E1A] px-4 py-3.5 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                    Kapsanan 9 / 12 Grup Toplamı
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

          <div className="border-t border-[#2E2824] bg-[#1A1512] px-4 py-3.5 text-[12px] leading-relaxed text-[#B5AEA9] sm:px-5">
            <strong className="text-[#FDF5F1]">Kalibrasyon Dışı Bırakılan Kalemler (246 ₺ · %7,83):</strong>{' '}
            {EXCLUDED_CALIBRATION_ITEMS.map(
              (item) => `${item.name} (${item.rawTry} ₺, %${formatNumber(item.rawSharePct, 2)})`
            ).join(' · ')}
            . Bu üç kalem, HÜ-TÜFE&apos;de doğrudan kampüs fiyat serisi izlenmeyen Sağlık ve Çeşitli
            Mal/Hizmetler gruplarına karşılık geldiğinden kapsam dışında bırakılmıştır (TÜİK 2026
            profilinde ise Ev Eşyası dahil 3 grup %16,30 payla hariç tutulur; iki kaynak farklı
            kapsam içerdiğinden her biri kendi içinde %100&apos;e normalize edilir).
          </div>
        </div>
      </section>

      {/* Section 02: External Peer-Reviewed & Benchmark Bibliography (strictly external sources) */}
      <section
        id="kaynakca"
        className="scroll-mt-[76px] border-t border-[#352F2C] pt-11 sm:pt-14 lg:scroll-mt-[116px]"
      >
        <div className="mb-5 flex flex-col justify-between gap-4 sm:mb-7 lg:flex-row lg:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              02 · DIŞ AKADEMİK KAYNAKÇA VE VERİ PLATFORMLARI (APA 7)
            </p>
            <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
              Hakemli Literatür ve Resmi/Bağımsız Veri Kaynakları
            </h2>
            <p className="mt-1.5 text-[13px] text-[#B5AEA9]">
              Bu dizin yalnızca dış hakemli makaleleri, Web TÜFE ve TÜİK veri kaynaklarını içerir
              (HÜ-TÜFE yazılım/veri seti atfı Bölüm 04&apos;te ayrıca sunulur).
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Kaynak kategorisi filtresi"
            className="zen-seg no-scrollbar inline-flex max-w-full gap-0.5 self-start overflow-x-auto text-[11.5px] sm:text-[12.5px] lg:self-auto no-print"
          >
            {(
              [
                { id: 'all', label: `Tümü (${filterCounts.all})` },
                { id: 'calibration', label: `Proxy Kalibrasyon (${filterCounts.calibration})` },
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
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition-colors sm:px-4 ${
                    active
                      ? 'bg-white text-[#1D1612]'
                      : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="zen-card overflow-hidden rounded-[18px]">
          <div className="zen-panel-bar flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
            <span className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
              Dış Kaynak Dizini (APA 7. Baskı)
            </span>
            <span className="font-mono-code text-[11px] tabular-nums text-[#B5AEA9]">
              {filteredRefs.length} / {ACADEMIC_REFERENCES.length} kayıt
            </span>
          </div>

          <ol className="divide-y divide-[#292320]">
            {filteredRefs.map((ref, idx) => {
              const isCopied = copiedId === ref.id;

              return (
                <li
                  key={ref.id}
                  className="px-4 py-4 transition-colors hover:bg-white/[0.02] sm:px-6 sm:py-5"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 font-mono-code text-[11px]">
                      <span className="tabular-nums text-[#A19A96]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: categoryDotColor(ref.category) }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-[#E7E0DB]">{ref.badge}</span>
                      {ref.highlightTag && (
                        <>
                          <span className="text-[#A19A96]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[#B5AEA9]">{ref.highlightTag}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-4 font-mono-code text-[11px] no-print">
                      <button
                        type="button"
                        onClick={() => handleCopy(ref.id, ref.apaPlainText)}
                        className="inline-flex items-center gap-1 text-[#B5AEA9] transition-colors hover:text-[#FDF5F1]"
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

                  <p className="mt-2 pl-6 text-[12.5px] leading-relaxed text-[#B5AEA9]">
                    {ref.usageNote}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Section 03: Friendly Collegial Note on Neighboring METU MEPI */}
      <section className="border-t border-[#352F2C] pt-11 sm:pt-14">
        <div className="mb-5 sm:mb-7">
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            03 · {MEPI_COLLEGIAL_NOTE.eyebrow}
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
            {MEPI_COLLEGIAL_NOTE.title}
          </h2>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-3.5 text-[14px] leading-[1.75] text-[#CDC6C1] sm:text-[14.5px] lg:col-span-7">
            {MEPI_COLLEGIAL_NOTE.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
            <p className="border-l-2 border-[#463F3B] pt-0.5 pl-4 text-[13.5px] italic leading-relaxed text-[#B5AEA9]">
              {MEPI_COLLEGIAL_NOTE.closing}
            </p>
          </div>

          <div className="zen-card overflow-hidden rounded-[18px] lg:col-span-5">
            <div className="zen-panel-bar px-4 py-3 sm:px-5">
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
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#B5AEA9]">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 04: Software & Open-Dataset Citation (strictly separated from peer-reviewed literature) */}
      <section className="border-t border-[#352F2C] pt-11 sm:pt-14">
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
                04 · YAZILIM VE AÇIK VERİ SETİ ATFI (HAKEMLİ KAYNAKÇADAN AYRIDIR)
              </p>
              <h3 className="font-display mt-1 text-[18px] font-medium text-[#FDF5F1]">
                HÜ-TÜFE Açık Veri Deposu ve Web Uygulamasına Atıf
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('software-citation', SOFTWARE_DATASET_CITATION.apaPlainText)}
              className="zen-btn-secondary inline-flex h-10 shrink-0 self-start items-center gap-1.5 px-4 text-[12.5px] sm:self-auto no-print"
            >
              {copiedId === 'software-citation' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
                  <span className="text-[#5EEAD4]">Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#B5AEA9]" aria-hidden="true" />
                  <span>Atfı Kopyala</span>
                </>
              )}
            </button>
          </div>

          <p className="mt-4 border-t border-[#292320] pt-4 pl-6 -indent-6 text-[13.5px] leading-relaxed text-[#E7E0DB]">
            {SOFTWARE_DATASET_CITATION.authorsAndYear}{' '}
            <em className="italic text-[#FDF5F1]">{SOFTWARE_DATASET_CITATION.title}</em> [
            {SOFTWARE_DATASET_CITATION.descriptor}]. {SOFTWARE_DATASET_CITATION.repository}.{' '}
            <a
              href={SOFTWARE_DATASET_CITATION.url}
              target="_blank"
              rel="noreferrer"
              className="break-all text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
            >
              {SOFTWARE_DATASET_CITATION.url}
            </a>
          </p>

          <p className="mt-3 text-[12px] leading-relaxed text-[#A19A96]">
            {SOFTWARE_DATASET_CITATION.note}
          </p>
        </div>
      </section>
    </div>
  );
}
