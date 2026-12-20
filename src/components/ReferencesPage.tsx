import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Handshake,
  MoveHorizontal,
  Scale,
} from 'lucide-react';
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

function badgeClassForCategory(category: AcademicReference['category']): string {
  switch (category) {
    case 'calibration':
      return 'border-[#7C4FE8]/60 bg-[#7C4FE8]/20 text-[#D4C2FF]';
    case 'data_benchmark':
      return 'border-[#5EEAD4]/40 bg-[#5EEAD4]/12 text-[#80F3E0]';
    case 'literature':
      return 'border-[#463F3B] bg-[#27221E] text-[#CDC6C1]';
  }
}

function renderApaCitation(ref: AcademicReference) {
  // Format volume number in italics when detail matches "32(4), 1155–1170."
  const volMatch = ref.publicationDetail?.match(/^(\d+)(\([^)]+\),.*)$/);

  return (
    <p className="pl-6 -indent-6 text-[14px] leading-[1.72] text-[#EFE9E4] sm:text-[14.5px]">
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

  const filterCounts = {
    all: ACADEMIC_REFERENCES.length,
    calibration: ACADEMIC_REFERENCES.filter((r) => r.category === 'calibration').length,
    data_benchmark: ACADEMIC_REFERENCES.filter((r) => r.category === 'data_benchmark').length,
    literature: ACADEMIC_REFERENCES.filter((r) => r.category === 'literature').length,
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-10 px-3.5 pt-6 pb-14 sm:space-y-12 sm:px-6 sm:pt-10">
      {/* Top Hero / Breadcrumb */}
      <section className="relative">
        <div
          aria-hidden="true"
          className="zen-dot-field pointer-events-none absolute -right-4 top-0 hidden h-[280px] w-[280px] opacity-45 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] lg:block"
        />

        <button
          type="button"
          onClick={() => onNavigateHome()}
          className="inline-flex items-center gap-2 rounded-full border border-[#352F2C] bg-[#221D1A] px-3.5 py-1.5 text-[12.5px] font-medium text-[#CDC6C1] transition-colors hover:border-[#544E4B] hover:bg-[#27221E] hover:text-[#FDF5F1]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
          Genel Rapora Dön
        </button>

        <div className="relative mt-5 max-w-3xl sm:mt-6">
          <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF] sm:text-[11px]">
            AKADEMİK KAYNAKÇA VE SEPET KALİBRASYONU
          </p>
          <h1 className="font-display mt-2.5 text-[30px] font-medium leading-[1.1] tracking-[-0.03em] text-[#FDF5F1] sm:text-[44px]">
            Referanslar ve Z Kuşağı Öğrenci Sepeti Kalibrasyonu
          </h1>
          <p className="mt-4 text-[14.5px] leading-[1.65] text-[#CDC6C1] sm:text-[16px]">
            Z kuşağı üniversite öğrencilerinin tüketim sepeti, ev sahipliği oranı, dışarıda
            beslenme alışkanlıkları ve toplu taşıma kullanımı nedeniyle klasik hanehalkı TÜFE
            sepetinden yapısal olarak ayrışır. HÜ-TÜFE’nin varsayılan{' '}
            <strong className="font-semibold text-[#FDF5F1]">Öğrenci Sepeti</strong> ağırlıkları,
            hakemli saha araştırması{' '}
            <strong className="font-semibold text-[#FDF5F1]">
              {ACADEMIC_CALIBRATION_META.shortCitation}
            </strong>{' '}
            verilerine göre kalibre edilmiş; fiyat serileri ve manşet kıyaslaması ise{' '}
            <strong className="font-semibold text-[#FDF5F1]">Web TÜFE (Kaya, 2025–2026)</strong>{' '}
            ve resmi <strong className="font-semibold text-[#FDF5F1]">TÜİK COICOP-2018</strong>{' '}
            çerçevesiyle entegre edilmiştir.
          </p>

          <div className="mt-5 flex flex-wrap gap-2 font-mono-code text-[11px]">
            <span className="rounded-full border border-[#7C4FE8]/50 bg-[#7C4FE8]/15 px-3 py-1 text-[#D4C2FF]">
              Birincil Kalibrasyon: Cengiz &amp; Saruç (2023) · n={ACADEMIC_CALIBRATION_META.sampleSize}
            </span>
            <span className="rounded-full border border-[#5EEAD4]/35 bg-[#5EEAD4]/10 px-3 py-1 text-[#80F3E0]">
              Sepet Kapsaması: %{formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)} → %100
            </span>
            <span className="rounded-full border border-[#352F2C] bg-[#221D1A] px-3 py-1 text-[#CDC6C1]">
              Kaynakça Standardı: APA 7. Baskı ({ACADEMIC_REFERENCES.length} Kaynak)
            </span>
          </div>
        </div>
      </section>

      {/* Section 01: How Gen Z University Students Differ from Classical CPI */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="mb-5 sm:mb-6">
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            01 · YAPISAL AYRIŞMA ANALİZİ
          </p>
          <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
            Z Kuşağı Üniversite Öğrencisi Sepeti Klasik TÜFE’den Nasıl Farklılaşır?
          </h2>
          <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-[#A19A96] sm:text-[14px]">
            Aşağıdaki dört temel eksen, Cengiz &amp; Saruç (2023) saha bulguları ile Z kuşağı ve
            yükseköğretim harcama literatürünün (Koçer &amp; Aysel, 2019; Karaca vd., 2018;
            Atılgan Yaşa &amp; Bakırtaş, 2020; Çetinkaya &amp; Yener, 2026) klasik TÜİK 2026
            ağırlıklarıyla karşılaştırılmasından türetilmiştir.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {STRUCTURAL_DIVERGENCE_HIGHLIGHTS.map((item) => (
            <div
              key={item.id}
              className="zen-card flex flex-col justify-between rounded-[18px] p-5 sm:p-6"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#A19A96]">
                    {item.eyebrow}
                  </span>
                  <span
                    className={`rounded-full bg-white/[0.04] px-2.5 py-0.5 font-mono-code text-[11.5px] font-semibold tabular-nums ${item.deltaTone}`}
                  >
                    {item.delta}
                  </span>
                </div>
                <h3 className="font-display mt-2.5 text-[18px] font-medium leading-snug tracking-[-0.015em] text-[#FDF5F1]">
                  {item.title}
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-[#CDC6C1]">{item.summary}</p>
              </div>

              <div className="mt-4 flex items-center gap-4 border-t border-[#2E2824] pt-3.5 font-mono-code text-[11.5px] tabular-nums">
                <div>
                  <span className="text-[#A19A96]">Öğrenci Sepeti: </span>
                  <strong className="text-[#FDF5F1]">{item.studentPct}</strong>
                </div>
                <span className="text-[#463F3B]" aria-hidden="true">
                  |
                </span>
                <div>
                  <span className="text-[#A19A96]">TÜİK 2026 Norm.: </span>
                  <strong className="text-[#CDC6C1]">{item.tuikPct}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 02: Calibration Table */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-6 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              02 · AMPİRİK KALİBRASYON TABLOSU
            </p>
            <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
              Cengiz &amp; Saruç (2023, Tablo 7) → HÜ-TÜFE Ağırlık Dönüşümü
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigateHome('#metodoloji')}
            className="inline-flex shrink-0 self-start items-center gap-1.5 rounded-full border border-[#544E4B] bg-transparent px-4 py-2 text-[12.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#27221E] sm:self-auto"
          >
            <Scale className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
            Endeks Metodolojisine Git →
          </button>
        </div>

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

      {/* Section 03: Friendly / Collegial Author Note on Neighboring METU MEPI */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="zen-card relative overflow-hidden rounded-[18px] border-[#4A3B73]/75 bg-[#211C1A] p-5 sm:p-7">
          <div className="flex items-center gap-2 font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#5EEAD4]">
            <Handshake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>03 · {MEPI_COLLEGIAL_NOTE.eyebrow}</span>
          </div>

          <h2 className="font-display mt-2 text-[20px] font-medium leading-snug tracking-[-0.02em] text-[#FDF5F1] sm:text-[26px]">
            {MEPI_COLLEGIAL_NOTE.title}
          </h2>

          <div className="mt-4 space-y-3 text-[13.5px] leading-[1.7] text-[#D7D0CB] sm:text-[14.5px]">
            {MEPI_COLLEGIAL_NOTE.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {MEPI_COLLEGIAL_NOTE.highlights.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[#352F2C] bg-[#181411] px-4 py-3"
              >
                <p className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.06em] text-[#B497FF]">
                  {item.label}
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#CDC6C1]">{item.detail}</p>
              </div>
            ))}
          </div>

          <p className="mt-5 border-t border-[#322B27] pt-4 text-[13px] italic leading-relaxed text-[#B6AFAB]">
            {MEPI_COLLEGIAL_NOTE.closing}
          </p>
        </div>
      </section>

      {/* Section 04: Academic Bibliography (APA 7) */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="mb-5 flex flex-col justify-between gap-4 sm:mb-6 lg:flex-row lg:items-end">
          <div>
            <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              04 · AKADEMİK KAYNAKÇA (APA 7. BASKI)
            </p>
            <h2 className="font-display mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.025em] text-[#FDF5F1] sm:text-3xl">
              Kaynakça ve Veri Platformları
            </h2>
            <p className="mt-1.5 text-[13px] text-[#A19A96]">
              Sepet kalibrasyonu, Web TÜFE yüksek frekanslı fiyat serileri, ODTÜ MEPI emsal
              çalışmaları ve Z kuşağı tüketim literatürüne ait tüm kaynaklar APA 7. baskı
              formatında sunulmuştur.
            </p>
          </div>

          {/* Category Filter Pills */}
          <div
            role="tablist"
            aria-label="Kaynak kategorisi filtresi"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 text-[12px]"
          >
            {(
              [
                { id: 'all', label: `Tümü (${filterCounts.all})` },
                { id: 'calibration', label: `Kalibrasyon (${filterCounts.calibration})` },
                {
                  id: 'data_benchmark',
                  label: `Web TÜFE & TÜİK (${filterCounts.data_benchmark})`,
                },
                { id: 'literature', label: `Akademik Literatür (${filterCounts.literature})` },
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
                  className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 font-medium transition-colors ${
                    active
                      ? 'border-[#7C4FE8] bg-[#7C4FE8] text-white'
                      : 'border-[#352F2C] bg-[#221D1A] text-[#CDC6C1] hover:border-[#544E4B] hover:text-[#FDF5F1]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <ol className="space-y-4">
          {filteredRefs.map((ref) => {
            const isCopied = copiedId === ref.id;
            const isHighlighted =
              ref.id === 'cengiz-saruc-2023' || ref.id === 'webtufe-kaya-2026';

            return (
              <li
                key={ref.id}
                className={`zen-card rounded-[18px] p-4 transition-colors sm:p-6 ${
                  isHighlighted ? 'border-[#4A3B73] bg-[#211C1B]' : ''
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-code text-[10.5px] font-medium ${badgeClassForCategory(
                        ref.category
                      )}`}
                    >
                      <BookOpen className="h-3 w-3" aria-hidden="true" />
                      {ref.badge}
                    </span>
                    {ref.highlightTag && (
                      <span className="rounded-full border border-[#352F2C] bg-[#1A1512] px-2.5 py-0.5 font-mono-code text-[10.5px] text-[#A19A96]">
                        {ref.highlightTag}
                      </span>
                    )}
                  </div>
                </div>

                {/* APA 7 Hanging-Indent Citation */}
                <div className="rounded-xl border border-[#2E2824] bg-[#181411] px-4 py-3.5">
                  {renderApaCitation(ref)}
                </div>

                {/* Methodological Usage Note */}
                <p className="mt-3 text-[13px] leading-relaxed text-[#CDC6C1]">
                  <strong className="font-semibold text-[#FDF5F1]">Projede Kullanımı: </strong>
                  {ref.usageNote}
                </p>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[#2B2521] pt-3.5 no-print">
                  <button
                    type="button"
                    onClick={() => handleCopy(ref.id, ref.apaPlainText)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#3D3632] bg-[#241E1B] px-3 py-1.5 font-mono-code text-[11px] font-medium text-[#E7E0DB] transition-colors hover:border-[#544E4B] hover:bg-[#2C2622]"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#5EEAD4]" aria-hidden="true" />
                        <span className="text-[#5EEAD4]">APA Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                        <span>APA Kopyala</span>
                      </>
                    )}
                  </button>

                  {ref.url && (
                    <a
                      href={ref.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#3D3632] bg-transparent px-3 py-1.5 font-mono-code text-[11px] font-medium text-[#B497FF] transition-colors hover:border-[#7C4FE8]/60 hover:bg-[#7C4FE8]/10"
                    >
                      <span>{ref.urlLabel ?? 'Kaynağa Git'}</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Section 05: How to Cite HÜ-TÜFE */}
      <section className="border-t border-[#2E2824] pt-8 sm:pt-10">
        <div className="zen-card rounded-[18px] p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
                05 · BU ÇALIŞMAYA ATIF (APA 7)
              </p>
              <h3 className="font-display mt-1 text-[18px] font-medium text-[#FDF5F1]">
                HÜ-TÜFE Veri Seti ve Raporunu Kaynak Gösterme
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('self-citation', HUTUFE_SELF_CITATION_APA)}
              className="inline-flex shrink-0 self-start items-center gap-1.5 rounded-full border border-[#544E4B] bg-[#241E1B] px-3.5 py-1.5 font-mono-code text-[11.5px] font-medium text-[#FDF5F1] transition-colors hover:border-[#716A66] hover:bg-[#2C2622] sm:self-auto no-print"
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
          <p className="mt-3.5 rounded-xl border border-[#2E2824] bg-[#181411] px-4 py-3.5 pl-10 -indent-6 text-[13.5px] leading-relaxed text-[#E7E0DB]">
            Hasdemir, A. (2026). <em className="italic text-[#FDF5F1]">HÜ-TÜFE: Hacettepe Öğrenci Fiyat Endeksi (2023–2026)</em> [Açık veri seti ve web uygulaması]. GitHub.{' '}
            <a
              href="https://github.com/ahasdemir/hacettepe-price-index"
              target="_blank"
              rel="noreferrer"
              className="break-all text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
            >
              https://github.com/ahasdemir/hacettepe-price-index
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}
