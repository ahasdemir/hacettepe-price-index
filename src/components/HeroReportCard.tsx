import { useMemo, type MouseEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import type { GroupId, PublicIndexReport } from '../types';
import {
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  getPreviousPeriod,
} from '../utils/format';

interface HeroReportCardProps {
  report: PublicIndexReport;
  showSurvey: boolean;
  onSelectGroupInExplorer: (groupId: GroupId, subgroupId?: string | null) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function HeroReportCard({
  report,
  showSurvey,
  onSelectGroupInExplorer,
  onNavigateSurvey,
  onNavigateReferences,
}: HeroReportCardProps) {
  const { latestHeadline, groups, weightProfile, weightSource, dataQuality } = report;
  const latestPeriodFull = formatPeriodFull(report.latestPeriod);
  const latestPeriodShort = formatPeriodShort(report.latestPeriod);
  const prevMonthPeriodShort = formatPeriodShort(getPreviousPeriod(report.latestPeriod));
  const prevYearPeriodShort = formatPeriodShort(report.previousYearPeriod);

  const mom = latestHeadline.mom;
  const yoy = latestHeadline.yoy;
  const webTufeYoY = report.latestWebTufeYoY;
  const latestWtMoM = latestHeadline.webtufeMoM ?? report.latestWebTufeMoM;
  const latestWtMoMSamePeriod = latestHeadline.webtufeMoM !== null;
  const spreadVsWebTufe =
    yoy !== null && webTufeYoY !== null ? yoy - webTufeYoY : null;
  const monthlySpreadVsWebTufe =
    mom !== null && latestHeadline.webtufeMoM !== null
      ? mom - latestHeadline.webtufeMoM
      : null;

  const groupColorMap = useMemo(
    () => new Map<GroupId, string>(groups.map((g) => [g.id, g.color])),
    [groups]
  );

  const handleSurveyLink = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateSurvey();
  };

  const handleReferencesLink = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigateReferences();
  };

  return (
    <section
      id="top"
      className="scroll-mt-[76px] pt-6 pb-2 sm:pt-10 sm:pb-6 lg:scroll-mt-[116px]"
    >
      <div className="grid grid-cols-1 items-start gap-8 sm:gap-10 lg:grid-cols-12 lg:items-start lg:gap-12">
        {/* Left Column: Title, provenance line, unified KPI strip & concise actions */}
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-data text-[11px] uppercase tracking-[0.06em]">
            <span className="font-medium text-[#B497FF]">
              <span className="normal-case">hütüfe</span> · {latestPeriodFull.toLocaleUpperCase('tr-TR')}
            </span>
            {dataQuality.isPreliminary && (
              <>
                <span className="text-[#544E4B]" aria-hidden="true">
                  /
                </span>
                <span className="font-medium text-[#F5B971]">Öncü Veri</span>
              </>
            )}
          </div>

          <h1 className="font-display mt-2.5 text-[28px] font-medium leading-[1.1] tracking-[-0.028em] text-[#FDF5F1] sm:mt-3 sm:text-[40px] lg:text-[46px]">
            {yoy !== null ? (
              <>
                Hacettepe’de öğrenci enflasyonu yıllık{' '}
                <span className="tabular-nums text-[#B497FF]">{formatPct(yoy, 2)}</span>.
              </>
            ) : (
              'Hacettepe’de öğrenci enflasyonu.'
            )}
          </h1>

          <p className="mt-2.5 max-w-[560px] text-[14.5px] leading-[1.58] text-[#CDC6C1] sm:mt-3.5 sm:text-[15.5px]">
            Hacettepe öğrencisinin barınma, ulaşım, gıda, eğitim, spor-kültür, iletişim ve
            alkol-tütün gibi harcama başlıklarını izleyerek{' '}
            <strong className="font-semibold text-[#FDF5F1]">Oca 2025 = 100</strong> bazlı öğrenci
            fiyat endeksini hesaplıyoruz
            {spreadVsWebTufe !== null ? (
              <>
                {' '}— yıllık enflasyon resmi TÜİK enflasyonunun{' '}
                <strong className="font-data font-semibold text-[#FDF5F1] tabular-nums">
                  {formatNumber(Math.abs(spreadVsWebTufe), 2)} puan
                </strong>{' '}
                {spreadVsWebTufe >= 0 ? 'üzerinde' : 'altında'}.
              </>
            ) : (
              '.'
            )}
          </p>

          {/* Compact Editorial Provenance & Collapsible Data Quality Breakdown */}
          <div className="mt-3.5 space-y-2 font-data text-[11.5px] leading-relaxed text-[#B5AEA9]">
            <p>
              {weightProfile === 'student_budget' && weightSource.isProxy ? (
                <>
                  Ağırlık:{' '}
                  {showSurvey ? (
                    <a
                      href="/anket"
                      onClick={handleSurveyLink}
                      className="text-[#D4C2FF] underline decoration-[#B497FF]/40 underline-offset-4 transition-colors hover:text-[#FDF5F1]"
                    >
                      Öğrenci Sepeti (anket {weightSource.responseCount}/
                      {weightSource.minResponses})
                    </a>
                  ) : (
                    <span className="text-[#E7E0DB]">
                      Öğrenci Sepeti (anket {weightSource.responseCount}/
                      {weightSource.minResponses})
                    </span>
                  )}
                </>
              ) : weightProfile === 'student_budget' ? (
                <span className="text-[#5EEAD4]">
                  Ağırlık: {weightSource.shortLabel} (n={weightSource.responseCount})
                </span>
              ) : (
                <span className="text-[#E7E0DB]">
                  Ağırlık: TÜİK 2026 Normalize ({groups.length}/13 COICOP-2018 grubu)
                </span>
              )}
            </p>

            <details className="group">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[#A19A96] transition-colors hover:text-[#FDF5F1] [&::-webkit-details-marker]:hidden">
                <span>
                  Veri kapsamı: Doğrudan gözlem %
                  {formatNumber(dataQuality.directObservedWeightPct, 1)}
                </span>
                <span className="text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4">
                  ayrıntılar
                </span>
              </summary>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-[#2E2824] bg-[#16120F] px-3 py-2.5 text-[11px] sm:grid-cols-4">
                <div>
                  <dt className="text-[#A19A96]">Doğrudan gözlem</dt>
                  <dd className="mt-0.5 font-semibold text-[#5EEAD4] tabular-nums">
                    %{formatNumber(dataQuality.directObservedWeightPct, 1)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#A19A96]">Ara ay enterpolasyonu</dt>
                  <dd className="mt-0.5 font-semibold text-[#38BDF8] tabular-nums">
                    %{formatNumber(dataQuality.interpolatedWeightPct, 1)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#A19A96]">Web TÜFE zinciri</dt>
                  <dd className="mt-0.5 font-semibold text-[#B497FF] tabular-nums">
                    %{formatNumber(dataQuality.proxyWeightPct, 1)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#A19A96]">Topluluk bildirimi</dt>
                  <dd className="mt-0.5 font-semibold text-[#F5B971] tabular-nums">
                    %{formatNumber(dataQuality.communityWeightPct, 1)}
                  </dd>
                </div>
              </dl>
            </details>
          </div>

          {/* Unified 2x2 Hairline KPI Strip */}
          <div className="zen-card mt-5 overflow-hidden rounded-xl sm:mt-6">
            <div className="grid grid-cols-2 gap-px bg-[#2E2824]">
              <div className="bg-[#1D1815] px-3.5 py-3.5 sm:px-4 sm:py-4">
                <p className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Aylık Enflasyon
                </p>
                <p
                  className={`font-display mt-1.5 whitespace-nowrap tabular-nums text-[25px] font-medium leading-none tracking-[-0.026em] sm:text-[31px] ${
                    (mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                  }`}
                >
                  {formatPct(mom, 2, true)}
                </p>
                <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                  {prevMonthPeriodShort} → {latestPeriodShort}
                </p>
                {latestWtMoM !== null && (
                  <p className="mt-1 font-data text-[11px] leading-snug text-[#A19A96] tabular-nums">
                    Web TÜFE
                    {!latestWtMoMSamePeriod
                      ? ` (${formatPeriodShort(report.latestWebTufePeriod)})`
                      : ''}
                    : {formatPct(latestWtMoM, 2, true)}
                  </p>
                )}
              </div>

              <div className="bg-[#1D1815] px-3.5 py-3.5 sm:px-4 sm:py-4">
                <p className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Yıllık Enflasyon
                </p>
                <p className="font-display mt-1.5 whitespace-nowrap tabular-nums text-[25px] font-medium leading-none tracking-[-0.026em] text-[#FDF5F1] sm:text-[31px]">
                  {formatPct(yoy, 2)}
                </p>
                <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                  {prevYearPeriodShort} → {latestPeriodShort}
                </p>
                <p className="mt-1 font-data text-[11px] leading-snug text-[#A19A96] tabular-nums">
                  Web TÜFE: {webTufeYoY !== null ? formatPct(webTufeYoY, 2) : '—'}
                </p>
              </div>

              <div className="bg-[#1D1815] px-3.5 py-3.5 sm:px-4 sm:py-4">
                <p className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Oca 2025 = 100 Kümülatif
                </p>
                <p className="font-display mt-1.5 whitespace-nowrap tabular-nums text-[25px] font-medium leading-none tracking-[-0.026em] text-[#FDF5F1] sm:text-[31px]">
                  {formatPct(report.cumulativeChange, 1, true)}
                </p>
                <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                  {report.displayMonthCount} ay · Endeks {formatNumber(report.latestIndex, 1)}
                </p>
              </div>

              <div className="bg-[#1D1815] px-3.5 py-3.5 sm:px-4 sm:py-4">
                <p className="font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
                  Web TÜFE Farkı
                </p>
                <p className="font-display mt-1.5 whitespace-nowrap tabular-nums text-[25px] font-medium leading-none tracking-[-0.026em] text-[#B497FF] sm:text-[31px]">
                  {spreadVsWebTufe !== null
                    ? formatPoints(spreadVsWebTufe, 2)
                    : '—'}
                </p>
                <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                  Yıllık fark
                  {monthlySpreadVsWebTufe !== null
                    ? ` · Aylık ${formatPoints(monthlySpreadVsWebTufe, 2)}`
                    : ''}
                </p>
                <p className="mt-1 font-data text-[11px] leading-snug text-[#A19A96]">
                  Kısmi kapsam: {groups.length}/13 COICOP-2018 (%83,70 TÜİK)
                </p>
              </div>
            </div>
          </div>

          {/* Concise Action Row (max 2 actions; weight switch is already in header) */}
          <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 no-print">
            {showSurvey && weightSource.isProxy ? (
              <>
                <a
                  href="/anket"
                  onClick={handleSurveyLink}
                  className="zen-btn-primary inline-flex h-10 w-full items-center justify-center gap-2 px-5 text-[13.5px] sm:w-auto"
                >
                  Hacettepe Anketine Katıl
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <a
                  href="#sepet-gezgini"
                  className="zen-btn-secondary inline-flex h-10 w-full items-center justify-center gap-2 px-4 text-[13.5px] sm:w-auto"
                >
                  Sepet Gezginini Aç
                </a>
              </>
            ) : (
              <>
                <a
                  href="#sepet-gezgini"
                  className="zen-btn-primary inline-flex h-10 w-full items-center justify-center gap-2 px-5 text-[13.5px] sm:w-auto"
                >
                  Sepet Gezginini Aç
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <a
                  href="/referanslar"
                  onClick={handleReferencesLink}
                  className="zen-btn-secondary inline-flex h-10 w-full items-center justify-center gap-2 px-4 text-[13.5px] sm:w-auto"
                >
                  Kaynakça &amp; Kalibrasyon
                </a>
              </>
            )}
          </div>

          <p className="mt-4 font-data text-[11px] leading-relaxed text-[#A19A96]">
            Oca 2025 – {latestPeriodShort} ({report.displayMonthCount} ay) · {report.groups.length}{' '}
            ana grup · {report.totalSubgroupCount} alt grup · Güncelleme:{' '}
            {formatDateTR(report.lastDataUpdated)} ·{' '}
            <a
              href="/referanslar"
              onClick={handleReferencesLink}
              className="text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 transition-colors hover:text-[#D4C2FF]"
            >
              Kaynakça
            </a>
          </p>
        </div>

        {/* Right Column: Unified Hairline-Divided Campus Price Agenda */}
        <div className="lg:col-span-5">
          <div className="zen-card overflow-hidden rounded-xl">
            <div className="zen-panel-bar flex items-center justify-between gap-2 px-4 py-3">
              <span className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#CDC6C1]">
                Kampüs fiyat gündemi
              </span>
              <span className="text-[11px] text-[#A19A96]">İncelemek için seçin</span>
            </div>

            <div className="divide-y divide-[#2E2824]">
              {report.headlineHighlights.map((highlight) => {
                const rawColor = groupColorMap.get(highlight.groupId) ?? '#B497FF';
                const accentColor = `var(--group-${highlight.groupId}, ${rawColor})`;
                return (
                  <button
                    key={highlight.id}
                    type="button"
                    onClick={() =>
                      onSelectGroupInExplorer(highlight.groupId, highlight.subgroupId ?? null)
                    }
                    className="group block w-full px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="inline-flex items-center gap-2 font-data text-[10.5px] uppercase tracking-[0.06em] text-[#A19A96]">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accentColor }}
                          aria-hidden="true"
                        />
                        {highlight.kicker}
                      </span>
                      <span
                        className="shrink-0 font-data text-[12px] font-semibold tabular-nums"
                        style={{ color: accentColor }}
                      >
                        {highlight.metric}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13.5px] font-medium leading-[1.45] text-[#EFE9E4] group-hover:text-white">
                      {highlight.title}
                    </p>
                    <p className="mt-1 text-[12px] text-[#A19A96]">{highlight.detail}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
