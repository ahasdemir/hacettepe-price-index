import { Calendar, Clock, Database, Info } from 'lucide-react';
import type { IndexReport } from '../types';
import { formatNumber, formatPct, formatPoints } from '../utils/format';

interface HeroReportCardProps {
  report: IndexReport;
}

export function HeroReportCard({ report }: HeroReportCardProps) {
  const { latestHeadline, groups, weightProfile } = report;
  const yoy = latestHeadline.yoy ?? 0;
  const spreadVsWebTufe = yoy - report.webtufeDec2026Annual;
  const dec2023Idx =
    report.timeline.find((pt) => pt.period === '2023-12')?.index2023 ?? 100;
  const threeYearCum = ((latestHeadline.index2023 / dec2023Idx) - 1) * 100;
  const fourYearCum = latestHeadline.index2023 - 100;

  // Find top contributing group for executive summary
  const sortedByContrib = [...groups].sort(
    (a, b) =>
      (latestHeadline.groupYoYContrib[b.id] ?? 0) -
      (latestHeadline.groupYoYContrib[a.id] ?? 0)
  );
  const topDriver = sortedByContrib[0];
  const topDriverContrib = latestHeadline.groupYoYContrib[topDriver.id] ?? 0;
  const secondDriver = sortedByContrib[1];
  const secondDriverContrib = latestHeadline.groupYoYContrib[secondDriver.id] ?? 0;

  const diningGroup = groups.find((g) => g.id === 'yemekhane_kafe');
  const housingGroup = groups.find((g) => g.id === 'barinma');

  return (
    <section id="top" className="space-y-4">
      <div className="rounded-2xl bg-[#961D29] p-6 text-white sm:p-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left: Primary Headline KPI */}
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/75">
                HACETTEPE ÖĞRENCİ TÜKETİCİ FİYAT ENDEKSİ · ARALIK 2026 RAPORU
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                HÜ-TÜFE Genel Değerlendirme
              </h1>

              <div className="mt-5 flex flex-wrap items-baseline gap-4">
                <div>
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-white/70">
                    Yıllık Enflasyon (Ara 2025 → Ara 2026)
                  </span>
                  <span className="tabular-nums text-5xl font-extrabold tracking-tight sm:text-6xl">
                    {formatPct(yoy, 2)}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold tabular-nums text-white">
                    Web TÜFE’ye göre {formatPoints(spreadVsWebTufe)}
                  </span>
                  <span className="text-[12px] text-white/80 tabular-nums">
                    Endeks (Oca 2023 = 100):{' '}
                    <strong className="font-semibold text-white">
                      {formatNumber(latestHeadline.index2023, 1)}
                    </strong>{' '}
                    ({formatPct(fourYearCum, 1, true)})
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-4 text-[12px] text-white/80">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Dönem: Ocak 2023 – Aralık 2026 (48 Ay)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                {report.groups.length} Harcama Grubu · {report.totalSeriesCount} Seri ·{' '}
                {report.totalObservationCount} Gözlem
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Son güncelleme: 19 Ara 2026
              </span>
            </div>
          </div>

          {/* Right: 2x2 Glass KPI Tiles */}
          <div className="grid grid-cols-2 gap-3 lg:col-span-5">
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/75">
                3 Yıllık Kümülatif
              </p>
              <p className="mt-1.5 tabular-nums text-2xl font-bold sm:text-[26px]">
                {formatPct(threeYearCum, 1)}
              </p>
              <p className="mt-1 text-[11px] text-white/75">
                Aralık 2023 → Aralık 2026
              </p>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/75">
                Web TÜFE Kıyas
              </p>
              <p className="mt-1.5 tabular-nums text-2xl font-bold sm:text-[26px]">
                {formatPct(report.webtufeDec2026Annual, 2)}
              </p>
              <p className="mt-1 text-[11px] text-white/75">
                webtufe.com Ara 2026 (Öncü)
              </p>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/75">
                Yemekhane & Kafe (Yıllık)
              </p>
              <p className="mt-1.5 tabular-nums text-2xl font-bold sm:text-[26px]">
                {formatPct(diningGroup?.latestYoY, 2)}
              </p>
              <p className="mt-1 text-[11px] text-white/75">
                Eyl 2026 yemekhane zammı dahil
              </p>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/75">
                Konut & Barınma (Yıllık)
              </p>
              <p className="mt-1.5 tabular-nums text-2xl font-bold sm:text-[26px]">
                {formatPct(housingGroup?.latestYoY, 2)}
              </p>
              <p className="mt-1 text-[11px] text-white/75">
                HÜ Yurt, Öğrenci Evi, KYK, Kira
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Executive Summary Callout Strip (Web TÜFE mint/editorial style) */}
      <div className="flex items-start gap-3 rounded-xl border border-[#D4EDE2] bg-[#EDF9F3] px-4 py-3.5 text-[13px] leading-relaxed text-[#14532D]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
        <p>
          <strong className="font-semibold">Özet Bulgu:</strong>{' '}
          {weightProfile === 'tuik_2026'
            ? 'TÜİK 2026 COICOP-2018 harcama grubu ağırlıklarıyla normalize edilen'
            : 'Kampüs öğrencisi harcama dağılımıyla ağırlıklandırılan'}{' '}
          HÜ-TÜFE, Aralık 2026 itibarıyla yıllık{' '}
          <strong className="tabular-nums font-semibold">{formatPct(yoy, 2)}</strong>{' '}
          artış göstermiştir (Web TÜFE manşet: {formatPct(report.webtufeDec2026Annual, 2)}).
          Yıllık enflasyona en yüksek katkıyı{' '}
          <strong className="tabular-nums font-semibold">
            {formatPoints(topDriverContrib)}
          </strong>{' '}
          ile <strong>{topDriver.name}</strong> ve{' '}
          <strong className="tabular-nums font-semibold">
            {formatPoints(secondDriverContrib)}
          </strong>{' '}
          ile <strong>{secondDriver.name}</strong> yapmıştır.
        </p>
      </div>
    </section>
  );
}
