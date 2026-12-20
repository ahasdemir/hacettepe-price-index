import { ArrowRight } from 'lucide-react';
import type { GroupId, IndexReport, WeightProfileId } from '../types';
import { formatDateTR, formatNumber, formatPct, formatPeriodFull, formatPeriodShort, formatPoints } from '../utils/format';

interface HeroReportCardProps {
  report: IndexReport;
  onSelectGroupInExplorer: (groupId: GroupId) => void;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateReferences: () => void;
}

export function HeroReportCard({
  report,
  onSelectGroupInExplorer,
  onChangeWeightProfile,
  onNavigateReferences,
}: HeroReportCardProps) {
  const { latestHeadline, groups, weightProfile } = report;
  const latestPeriodFull = formatPeriodFull(report.latestPeriod);
  const latestPeriodShort = formatPeriodShort(report.latestPeriod);
  const prevYearPeriodShort = formatPeriodShort(report.previousYearPeriod);
  const periodCount = report.periods.length;
  const yoy = latestHeadline.yoy ?? 0;
  const spreadVsWebTufe = yoy - report.webtufeDec2026Annual;
  const dec2023Idx =
    report.timeline.find((pt) => pt.period === '2023-12')?.index2023 ?? 100;
  const threeYearCum = ((latestHeadline.index2023 / dec2023Idx) - 1) * 100;

  const sortedByContrib = [...groups].sort(
    (a, b) =>
      (latestHeadline.groupYoYContrib[b.id] ?? 0) -
      (latestHeadline.groupYoYContrib[a.id] ?? 0)
  );
  const topDriver = sortedByContrib[0];
  const topDriverContrib = latestHeadline.groupYoYContrib[topDriver.id] ?? 0;
  const secondDriver = sortedByContrib[1];
  const secondDriverContrib = latestHeadline.groupYoYContrib[secondDriver.id] ?? 0;

  const foodGroup = groups.find((g) => g.id === 'gida')!;
  const transportGroup = groups.find((g) => g.id === 'ulastirma')!;
  const housingGroup = groups.find((g) => g.id === 'barinma')!;
  const diningGroup = groups.find((g) => g.id === 'yemekhane_kafe')!;

  const feedCards: Array<{
    groupId: GroupId;
    title: string;
    meta: string;
    tag: string;
    tagColor: string;
    mutedTop?: boolean;
  }> = [
    {
      groupId: 'yemekhane_kafe',
      title: 'Hacettepe Merkez Yemekhane 2,85 ₺’den rezervasyonlu 50 ₺ / rezervasyonsuz 70 ₺’ye çıktı.',
      meta: `Yemekhane & Kafe · Yıllık ${formatPct(diningGroup.latestYoY, 1)}`,
      tag: '+%1.654 · 5 yıl',
      tagColor: 'text-[#F56665]',
      mutedTop: true,
    },
    {
      groupId: 'ulastirma',
      title: 'Ankara EGO öğrenci abonmanı 140 ₺’den 650 ₺’ye, öğrenci dolmuşu 6 ₺’den 30 ₺’ye yükseldi.',
      meta: `Ulaştırma · Yıllık ${formatPct(transportGroup.latestYoY, 1)}`,
      tag: '+%85,7 · abonman YoY',
      tagColor: 'text-[#F5B971]',
    },
    {
      groupId: 'barinma',
      title: 'Beytepe 4K yurt 2.700 ₺, Öğrenci Evleri 8.600 ₺, kampüs KYK Tip 6 ise 1.590 ₺ oldu.',
      meta: `Konut & Barınma · Yıllık ${formatPct(housingGroup.latestYoY, 1)}`,
      tag: '+%297 · 4 yıl',
      tagColor: 'text-[#5EEAD4]',
    },
    {
      groupId: 'gida',
      title: `Beytepe ŞOK Market öz markaları ve Web TÜFE Gıda serisi ${periodCount} aylık sepeti sürüklüyor.`,
      meta: `Gıda & İçecek · Yıllık ${formatPct(foodGroup.latestYoY, 1)}`,
      tag: `${formatPct(report.webtufeFoodDec2026Annual, 2, true)} · Web TÜFE Gıda`,
      tagColor: 'text-[#B497FF]',
    },
  ];

  return (
    <section id="top" className="relative scroll-mt-[112px] pt-7 pb-4 sm:pt-14 sm:pb-8 lg:scroll-mt-[84px]">
      {/* Subtle ZenRows right-margin dot scatter */}
      <div
        aria-hidden="true"
        className="zen-dot-field pointer-events-none absolute -right-4 top-6 hidden h-[420px] w-[320px] opacity-55 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] lg:block"
      />

      <div className="relative grid grid-cols-1 items-center gap-9 sm:gap-12 lg:grid-cols-12 lg:gap-12">
        {/* Left Column: Display Typography + Dual Pills + 3-Metric Strip */}
        <div className="lg:col-span-7">
          <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF] sm:text-[11px]">
            HACETTEPE FİYAT ENDEKSİ · {latestPeriodFull.toLocaleUpperCase('tr-TR')} RAPORU
          </p>

          <h1 className="font-display mt-3.5 text-[34px] font-medium leading-[1.06] tracking-[-0.028em] text-[#FDF5F1] sm:mt-4 sm:text-[52px] lg:text-[60px]">
            Hacettepe’de hayat pahalılığı, verinin tam kendisi.
          </h1>

          <p className="mt-4 max-w-[540px] text-[15.5px] leading-[1.6] text-[#CDC6C1] sm:mt-5 sm:text-[17.5px]">
            SKSDB yurt, yemekhane ve spor tarifeleri, Ankara EGO/dolmuş verileri, Beytepe ŞOK
            Market gözlemleri ve Web TÜFE gıda serisiyle {periodCount} aylık açık enflasyon raporu.
          </p>

          {/* Dual Pill CTAs — ZenRows .btn-marketing & .btn-marketing--secondary */}
          <div className="mt-7 flex flex-col gap-2.5 sm:mt-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <a
              href="#sepet-gezgini"
              className="zen-btn-primary inline-flex h-12 w-full items-center justify-center gap-2 px-7 text-[14.5px] sm:w-auto"
            >
              Sepet Gezginini Aç
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={() =>
                onChangeWeightProfile(
                  weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
                )
              }
              className="zen-btn-secondary inline-flex h-12 w-full items-center justify-center gap-2 px-6 text-[14.5px] sm:w-auto"
            >
              {weightProfile === 'student_budget'
                ? 'TÜİK 2026 ile Kıyasla'
                : 'Öğrenci Sepetine Dön'}
            </button>
          </div>

          <p className="mt-4 font-mono-code text-[11px] leading-relaxed text-[#A19A96] sm:text-[11.5px]">
            Oca 2023 – {latestPeriodShort} ({periodCount} ay) · {report.groups.length} harcama grubu ·{' '}
            {report.totalSeriesCount} seri · {report.totalObservationCount} gözlem · Güncelleme: {formatDateTR(report.lastDataUpdated)}
          </p>

          {/* Bottom 3-Column Metric Strip */}
          <div className="mt-8 grid grid-cols-3 gap-3 border-t border-[#352F2C] pt-6 sm:mt-10 sm:gap-8 sm:pt-7">
            <div className="min-w-0">
              <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
                {formatPct(yoy, 2)}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                Yıllık enflasyon ({prevYearPeriodShort} → {latestPeriodShort})
              </p>
            </div>
            <div className="min-w-0">
              <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
                {formatPct(threeYearCum, 1)}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                3 yıllık kümülatif (Endeks {formatNumber(latestHeadline.index2023, 1)})
              </p>
            </div>
            <div className="min-w-0">
              <p className="font-display whitespace-nowrap tabular-nums text-[22px] font-medium tracking-[-0.026em] text-[#B497FF] sm:text-[34px]">
                {formatPoints(spreadVsWebTufe, 2).replace(' puan', ' p')}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-[#A19A96] sm:text-[12px]">
                Web TÜFE ({formatPct(report.webtufeDec2026Annual, 2)}) ile fark
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Stacked Dark Hairline Feed Cards (ZenRows .in-card aesthetic) */}
        <div className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              Kampüs fiyat gündemi
            </span>
            <span className="text-[11.5px] text-[#716A66]">
              İncelemek için seçin
            </span>
          </div>

          <div className="relative space-y-2.5 sm:space-y-3">
            {feedCards.map((card) => (
              <button
                key={card.groupId}
                type="button"
                onClick={() => onSelectGroupInExplorer(card.groupId)}
                className={`group block w-full rounded-[14px] border border-[#352F2C] bg-white/[0.015] p-3.5 text-left transition-all hover:border-white/25 hover:bg-white/[0.04] sm:p-4 ${
                  card.mutedTop ? 'opacity-90 hover:opacity-100' : ''
                }`}
              >
                <p className="text-[13.5px] font-medium leading-[1.5] tracking-[-0.01em] text-[#EFE9E4] group-hover:text-white sm:text-[14px]">
                  {card.title}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11.5px] sm:mt-3 sm:text-[12px]">
                  <span className="text-[#A19A96]">{card.meta}</span>
                  <span
                    className={`shrink-0 rounded-full bg-white/[0.04] px-2.5 py-0.5 font-mono-code text-[11px] font-medium tabular-nums ${card.tagColor}`}
                  >
                    {card.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Executive Summary Bar */}
      <div className="mt-9 flex items-start gap-3 rounded-[14px] border border-[#352F2C] bg-white/[0.02] px-4 py-3.5 text-[12.5px] leading-relaxed text-[#CDC6C1] sm:mt-11 sm:px-5 sm:py-4 sm:text-[13.5px]">
        <span
          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#B497FF]"
          aria-hidden="true"
        />
        <p>
          <strong className="font-semibold text-[#FDF5F1]">Özet Bulgu:</strong>{' '}
          {weightProfile === 'tuik_2026' ? (
            'TÜİK 2026 COICOP-2018 ağırlıklarıyla normalize edilen'
          ) : (
            <>
              <button
                type="button"
                onClick={onNavigateReferences}
                className="font-medium text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 transition-colors hover:text-[#D4C2FF]"
              >
                Cengiz &amp; Saruç (2023)
              </button>{' '}
              üniversite öğrencisi tüketim araştırmasına göre kalibre edilen
            </>
          )}{' '}
          HÜ-TÜFE, {latestPeriodFull} itibarıyla yıllık{' '}
          <strong className="font-mono-code tabular-nums text-[#B497FF]">{formatPct(yoy, 2)}</strong>{' '}
          artış kaydetmiştir (Web TÜFE manşet: {formatPct(report.webtufeDec2026Annual, 2)}). En yüksek
          yıllık katkıyı{' '}
          <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
            {formatPoints(topDriverContrib)}
          </strong>{' '}
          ile <span className="text-[#FDF5F1]">{topDriver.name}</span> ve{' '}
          <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
            {formatPoints(secondDriverContrib)}
          </strong>{' '}
          ile <span className="text-[#FDF5F1]">{secondDriver.name}</span> sağlamıştır.
        </p>
      </div>
    </section>
  );
}
