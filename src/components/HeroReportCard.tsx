import type { MouseEvent } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { GroupId, IndexReport, WeightProfileId } from '../types';
import {
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
} from '../utils/format';

interface HeroReportCardProps {
  report: IndexReport;
  onSelectGroupInExplorer: (groupId: GroupId) => void;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}

export function HeroReportCard({
  report,
  onSelectGroupInExplorer,
  onChangeWeightProfile,
  onNavigateSurvey,
  onNavigateReferences,
}: HeroReportCardProps) {
  const { latestHeadline, groups, weightProfile, weightSource, dataQuality } = report;
  const latestPeriodFull = formatPeriodFull(report.latestPeriod);
  const latestPeriodShort = formatPeriodShort(report.latestPeriod);
  const prevYearPeriodShort = formatPeriodShort(report.previousYearPeriod);

  const yoy = latestHeadline.yoy;
  const webTufeYoY = report.latestWebTufeYoY;
  const spreadVsWebTufe =
    yoy !== null && webTufeYoY !== null ? yoy - webTufeYoY : null;

  const groupColorMap = new Map<GroupId, string>(groups.map((g) => [g.id, g.color]));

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
      className="relative scroll-mt-[76px] pt-5 pb-2 sm:pt-10 sm:pb-6 lg:scroll-mt-[116px]"
    >
      {/* Subtle decorative dot scatter */}
      <div
        aria-hidden="true"
        className="zen-dot-field pointer-events-none absolute -right-4 top-4 hidden h-[380px] w-[300px] opacity-50 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] lg:block"
      />

      <div className="relative grid grid-cols-1 items-start gap-8 sm:gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
        {/* Left Column: Data-first KPI strip above CTAs + honesty badges */}
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF] sm:text-[11px]">
              HÜ-TÜFE · {latestPeriodFull.toLocaleUpperCase('tr-TR')} RAPORU
            </p>
            {dataQuality.isPreliminary && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#F5B971]/40 bg-[#F5B971]/12 px-2.5 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-[0.05em] text-[#F5B971]">
                Öncü Veri
              </span>
            )}
          </div>

          <h1 className="font-display mt-2.5 text-[30px] font-medium leading-[1.08] tracking-[-0.028em] text-[#FDF5F1] sm:mt-3 sm:text-[46px] lg:text-[52px]">
            Hacettepe’de öğrenci enflasyonu.
          </h1>

          <p className="mt-2.5 max-w-[540px] text-[14.5px] leading-[1.58] text-[#CDC6C1] sm:mt-3.5 sm:text-[16px]">
            SKSDB yurt ve yemekhane tarifeleri, EGO/dolmuş, Beytepe ŞOK Market ve Web TÜFE
            verileriyle <strong className="font-semibold text-[#FDF5F1]">2025=100</strong> bazlı
            açık fiyat endeksi.
          </p>

          {/* Honesty & Data Provenance Badges */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {weightProfile === 'student_budget' && weightSource.isProxy ? (
              <a
                href="/anket"
                onClick={handleSurveyLink}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#7C4FE8]/50 bg-[#7C4FE8]/15 px-3 py-1 font-mono-code text-[11px] font-medium text-[#D4C2FF] transition-colors hover:border-[#B497FF] hover:bg-[#7C4FE8]/25"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#B497FF]" aria-hidden="true" />
                Ağırlık: {weightSource.shortLabel} ({weightSource.responseCount}/
                {weightSource.minResponses})
              </a>
            ) : weightProfile === 'student_budget' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#5EEAD4]/35 bg-[#5EEAD4]/10 px-3 py-1 font-mono-code text-[11px] font-medium text-[#5EEAD4]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#5EEAD4]" aria-hidden="true" />
                Ağırlık: {weightSource.shortLabel} (n={weightSource.responseCount})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#352F2C] bg-white/[0.04] px-3 py-1 font-mono-code text-[11px] font-medium text-[#E7E0DB]">
                Ağırlık: TÜİK 2026 Normalize (9/12 grup)
              </span>
            )}

            <span className="inline-flex items-center rounded-full border border-[#352F2C] bg-white/[0.03] px-3 py-1 font-mono-code text-[11px] text-[#B5AEA9]">
              Doğrudan gözlem kapsaması %{formatNumber(dataQuality.directObservedWeightPct, 1)}
            </span>
          </div>

          {/* Primary 3-KPI Strip — placed ABOVE CTAs for immediate above-the-fold clarity */}
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:mt-6 sm:grid-cols-3 sm:gap-3.5">
            <div className="zen-card rounded-[14px] px-4 py-3.5">
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
                Yıllık Enflasyon
              </p>
              <p className="font-display mt-1 whitespace-nowrap tabular-nums text-[28px] font-medium leading-none tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
                {formatPct(yoy, 2)}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                {prevYearPeriodShort} → {latestPeriodShort}
              </p>
            </div>

            <div className="zen-card rounded-[14px] px-4 py-3.5">
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
                2025-01 = 100 Kümülatif
              </p>
              <p className="font-display mt-1 whitespace-nowrap tabular-nums text-[28px] font-medium leading-none tracking-[-0.026em] text-[#FDF5F1] sm:text-[32px]">
                {formatPct(report.cumulativeChange, 1, true)}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                Oca 2025&apos;ten beri ({report.displayMonthCount} ay · Endeks{' '}
                {formatNumber(report.latestIndex, 1)})
              </p>
            </div>

            <div className="zen-card rounded-[14px] px-4 py-3.5">
              <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
                Web TÜFE Farkı
              </p>
              <p className="font-display mt-1 whitespace-nowrap tabular-nums text-[28px] font-medium leading-none tracking-[-0.026em] text-[#B497FF] sm:text-[32px]">
                {spreadVsWebTufe !== null
                  ? formatPoints(spreadVsWebTufe, 2).replace(' puan', ' p')
                  : '—'}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-[#A19A96]">
                Web TÜFE ({webTufeYoY !== null ? formatPct(webTufeYoY, 2) : '—'}) ile fark
              </p>
            </div>
          </div>

          {/* Action CTAs below KPI strip */}
          <div className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 no-print">
            {weightSource.isProxy ? (
              <a
                href="/anket"
                onClick={handleSurveyLink}
                className="zen-btn-primary inline-flex h-11 w-full items-center justify-center gap-2 px-6 text-[14px] sm:w-auto"
              >
                Hacettepe Anketine Katıl
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : (
              <a
                href="#sepet-gezgini"
                className="zen-btn-primary inline-flex h-11 w-full items-center justify-center gap-2 px-6 text-[14px] sm:w-auto"
              >
                Sepet Gezginini Aç
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            )}

            {weightSource.isProxy && (
              <a
                href="#sepet-gezgini"
                className="zen-btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-5 text-[13.5px] sm:w-auto"
              >
                Sepet Gezginini Aç
              </a>
            )}

            <button
              type="button"
              onClick={() =>
                onChangeWeightProfile(
                  weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
                )
              }
              className="zen-btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-5 text-[13.5px] sm:w-auto"
            >
              {weightProfile === 'student_budget'
                ? "Ağırlık Profili: TÜİK 2026'ya Geç"
                : 'Öğrenci Sepetine Dön'}
            </button>
          </div>

          <p className="mt-4 font-mono-code text-[11px] leading-relaxed text-[#A19A96] sm:text-[11.5px]">
            Oca 2025 – {latestPeriodShort} ({report.displayMonthCount} ay) · {report.groups.length}{' '}
            grup · {report.totalSeriesCount} seri · {report.totalObservationCount} gözlem ·{' '}
            Güncelleme: {formatDateTR(report.lastDataUpdated)} ·{' '}
            <a
              href="/referanslar"
              onClick={handleReferencesLink}
              className="text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 transition-colors hover:text-[#D4C2FF]"
            >
              Kaynakça
            </a>
          </p>
        </div>

        {/* Right Column: Dynamic Campus Price Agenda from report.headlineHighlights */}
        <div className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="font-mono-code text-[11px] font-medium uppercase tracking-[0.06em] text-[#B5AEA9]">
              Kampüs fiyat gündemi
            </span>
            <span className="text-[11.5px] text-[#A19A96]">İncelemek için seçin</span>
          </div>

          <div className="relative space-y-2.5 sm:space-y-3">
            {report.headlineHighlights.map((highlight) => {
              const accentColor = groupColorMap.get(highlight.groupId) ?? '#B497FF';
              return (
                <button
                  key={highlight.id}
                  type="button"
                  onClick={() => onSelectGroupInExplorer(highlight.groupId)}
                  className="group block w-full rounded-[14px] border border-[#352F2C] bg-white/[0.02] p-3.5 text-left transition-all hover:border-white/30 hover:bg-white/[0.045] sm:p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex items-center gap-2 font-mono-code text-[10.5px] uppercase tracking-[0.06em] text-[#B5AEA9]">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: accentColor }}
                          aria-hidden="true"
                        />
                        <span>{highlight.kicker}</span>
                      </div>
                      <p className="text-[13.5px] font-medium leading-[1.48] tracking-[-0.01em] text-[#EFE9E4] group-hover:text-white sm:text-[14px]">
                        {highlight.title}
                      </p>
                    </div>
                    <ArrowUpRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#A19A96] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#FDF5F1]"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11.5px] sm:mt-3 sm:text-[12px]">
                    <span className="text-[#A19A96]">{highlight.detail}</span>
                    <span
                      className="shrink-0 rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono-code text-[11px] font-medium tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {highlight.metric}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
