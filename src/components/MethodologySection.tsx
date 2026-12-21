import type { MouseEvent } from 'react';
import { ArrowRight, Download, MoveHorizontal } from 'lucide-react';
import { ACADEMIC_CALIBRATION_META } from '../data/academicCalibration';
import {
  COVERED_TUIK_WEIGHT_TOTAL,
  EXCLUDED_TUIK_GROUPS,
} from '../data/indexEngine';
import type { IndexReport, WeightProfileId } from '../types';
import {
  confidenceBadgeMeta,
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodShort,
} from '../utils/format';

interface MethodologySectionProps {
  report: IndexReport;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateSurvey: () => void;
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

function triggerBlobDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function MethodologySection({
  report,
  onChangeWeightProfile,
  onNavigateSurvey,
  onNavigateReferences,
}: MethodologySectionProps) {
  const { dataQuality, weightSource } = report;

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

  const handleDownloadJson = () => {
    const payload = {
      schema: 'hu-tufe-open-data-v1',
      exportedAt: new Date().toISOString(),
      displayStartPeriod: report.displayStartPeriod,
      displayMonthCount: report.displayMonthCount,
      latestPeriod: report.latestPeriod,
      lastDataUpdated: report.lastDataUpdated,
      weightProfile: report.weightProfile,
      weightSource: report.weightSource,
      dataQuality: report.dataQuality,
      latestIndex: report.latestIndex,
      cumulativeChange: report.cumulativeChange,
      headlineSeries: report.headlineSeries,
      groups: report.groups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        shortName: g.shortName,
        tuikGroupName: g.tuikGroupName,
        studentBudgetWeight: g.studentBudgetWeight,
        tuik2026NormalizedWeight: g.tuik2026NormalizedWeight,
        tuik2026OriginalWeight: g.tuik2026OriginalWeight,
        latestIndex: g.latestIndex,
        cumulativeChange: g.cumulativeChange,
        latestMoM: g.latestMoM,
        latestYoY: g.latestYoY,
        indexedSeriesCount: g.items.filter((i) => i.inIndex).length,
        totalSeriesCount: g.items.length,
        series: g.series,
      })),
    };
    triggerBlobDownload(
      `hu-tufe-${report.weightProfile}-${report.latestPeriod}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleDownloadCsv = () => {
    const groupHeaders = report.groups.map((g) => `grup_${g.id}_endeks`);
    const headerRow = [
      'donem',
      'etiket',
      'hu_tufe_endeks_2025_100',
      'hu_tufe_aylik_pct',
      'hu_tufe_yillik_pct',
      'webtufe_endeks_2025_100',
      'webtufe_yillik_pct',
      'tuik_endeks_2025_100',
      'tuik_yillik_pct',
      ...groupHeaders,
    ];

    const dataRows = report.headlineSeries.map((pt) => [
      pt.period,
      pt.label,
      pt.index,
      pt.mom,
      pt.yoy,
      pt.webtufeIndex2025,
      pt.webtufeYoY,
      pt.tuikIndex2025,
      pt.tuikYoY,
      ...report.groups.map((g) => pt.groupIndices[g.id]),
    ]);

    const csvLines = [
      headerRow.map(escapeCsvCell).join(','),
      ...dataRows.map((row) => row.map(escapeCsvCell).join(',')),
    ];

    // Prepend UTF-8 BOM for clean Turkish character rendering in Excel/Sheets
    triggerBlobDownload(
      `hu-tufe-${report.weightProfile}-${report.latestPeriod}.csv`,
      `\uFEFF${csvLines.join('\r\n')}`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <section
      id="metodoloji"
      className="scroll-mt-[76px] pt-12 sm:pt-16 lg:scroll-mt-[116px]"
    >
      <div className="mb-5 flex flex-col justify-between gap-3.5 sm:mb-7 sm:flex-row sm:items-end sm:gap-4">
        <div>
          <p className="font-mono-code text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            05 · AĞIRLIK YAPISI, VERİ KALİTESİ VE METODOLOJİ
          </p>
          <h2 className="font-display mt-1.5 text-[24px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[34px]">
            9/12 COICOP-2018 Kapsamı, Proxy Ağırlıklar ve Açık Veri
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto no-print">
          <a
            href="/referanslar"
            onClick={handleReferencesLink}
            className="zen-btn-secondary inline-flex h-10 shrink-0 items-center px-4 text-[12.5px]"
          >
            Referanslar &amp; Kaynakça →
          </a>
          <button
            type="button"
            onClick={() =>
              onChangeWeightProfile(
                report.weightProfile === 'tuik_2026' ? 'student_budget' : 'tuik_2026'
              )
            }
            className="zen-btn-primary inline-flex h-10 shrink-0 items-center px-4 text-[12.5px]"
          >
            {report.weightProfile === 'student_budget'
              ? "Ağırlık Profili: TÜİK 2026'ya Geç"
              : 'Öğrenci Sepetine Dön'}
          </button>
        </div>
      </div>

      {/* Weights Comparison Table */}
      <div className="zen-card overflow-hidden rounded-[18px]">
        <div className="zen-panel-bar px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
              Tablo 1 · Öğrenci Sepeti ({weightSource.shortLabel}) ve TÜİK 2026 Ağırlıkları (9/12 Grup)
            </h3>
            <span className="inline-flex items-center gap-1 font-mono-code text-[10.5px] text-[#B5AEA9] sm:hidden">
              <MoveHorizontal className="h-3 w-3" aria-hidden="true" />
              Yana kaydırın
            </span>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#B5AEA9] sm:text-[12.5px]">
            HÜ-TÜFE, 12 COICOP-2018 ana grubunun kampüs verisiyle izlenebilen{' '}
            <strong className="text-[#FDF5F1]">9 grubunu</strong> kapsar (TÜİK 2026 sepetinin{' '}
            <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
              %{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}
            </strong>
            &apos;si).{' '}
            {weightSource.isProxy ? (
              <>
                Hacettepe öğrenci harcama anketinde{' '}
                <strong className="font-mono-code tabular-nums text-[#FDF5F1]">
                  n ≥ {weightSource.minResponses}
                </strong>{' '}
                geçerli yanıta ulaşana kadar (güncel:{' '}
                <strong className="font-mono-code tabular-nums text-[#D4C2FF]">
                  {weightSource.responseCount}/{weightSource.minResponses}
                </strong>
                ) <strong className="text-[#FDF5F1]">{ACADEMIC_CALIBRATION_META.shortCitation}</strong>{' '}
                Kırklareli 2021–22 anketi (kapsanan 9 grup = %
                {formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)} → %100,00){' '}
                <strong className="text-[#FDF5F1]">geçici proxy</strong> olarak kullanılmaktadır.{' '}
                <a
                  href="/anket"
                  onClick={handleSurveyLink}
                  className="font-medium text-[#B497FF] underline decoration-[#B497FF]/45 underline-offset-4 transition-colors hover:text-[#D4C2FF]"
                >
                  Hacettepe anketine katılarak doğrudan ağırlık üretimine katkı ver →
                </a>
              </>
            ) : (
              <>
                Öğrenci Sepeti ağırlıkları doğrudan{' '}
                <strong className="text-[#FDF5F1]">{weightSource.detailLabel}</strong> üzerinden
                hesaplanmaktadır.{' '}
                <a
                  href="/anket"
                  onClick={handleSurveyLink}
                  className="font-medium text-[#B497FF] underline decoration-[#B497FF]/45 underline-offset-4 transition-colors hover:text-[#D4C2FF]"
                >
                  Yeni yanıt gönder →
                </a>
              </>
            )}
          </p>
        </div>

        <div className="chart-scroll overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[12.5px] sm:text-[13px]">
            <thead>
              <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#B5AEA9] sm:text-[10.5px]">
                <th className="sticky left-0 z-10 bg-[#1D1815] px-4 py-3 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                  Harcama Grubu
                </th>
                <th className="px-3 py-3 text-right">
                  {weightSource.isProxy ? 'Öğrenci (Proxy)' : 'Öğrenci (Anket)'}
                </th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Norm.</th>
                <th className="px-3 py-3 text-right">TÜİK 2026 Orij.</th>
                <th className="px-3 py-3 text-right">Yıllık</th>
                <th className="px-4 py-3 text-right sm:px-5">Seri</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292320] font-mono-code tabular-nums">
              {report.groups.map((g) => (
                <tr key={g.id} className="hover:bg-white/[0.03]">
                  <td className="sticky left-0 z-10 bg-[#1D1815] px-4 py-3 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                    <div className="flex items-center gap-2 sm:gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: g.color }}
                        aria-hidden="true"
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
                        ? 'bg-[#7C4FE8]/15 text-[#D4C2FF]'
                        : 'text-[#E7E0DB]'
                    }`}
                  >
                    %{formatNumber(g.studentBudgetWeight, 2)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-3 text-right font-semibold ${
                      report.weightProfile === 'tuik_2026'
                        ? 'bg-[#7C4FE8]/15 text-[#D4C2FF]'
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
              <tr className="bg-white/[0.03] font-semibold text-[#FDF5F1]">
                <td className="sticky left-0 z-10 bg-[#231E1A] px-4 py-3.5 font-sans shadow-[4px_0_8px_-4px_rgba(0,0,0,0.6)] sm:static sm:bg-transparent sm:px-5 sm:shadow-none">
                  Kapsanan {report.groups.length} / 12 COICOP Grubu Toplamı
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

      {/* Data Quality & Coverage Table + Open Data Export */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="zen-card overflow-hidden rounded-[18px] lg:col-span-7">
          <div className="zen-panel-bar flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
            <div>
              <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
                Tablo 2 · Veri Kalitesi, Gözlem Kapsamı ve Baz Penceresi
              </h3>
              <p className="mt-0.5 text-[12px] text-[#A19A96]">
                Aktif ağırlık profilindeki ({report.weightProfile === 'student_budget' ? 'Öğrenci' : 'TÜİK 2026'})
                sepette kaynak türüne göre ağırlık dağılımı.
              </p>
            </div>
            {dataQuality.isPreliminary && (
              <span className="rounded-full border border-[#F5B971]/40 bg-[#F5B971]/12 px-2.5 py-0.5 font-mono-code text-[10.5px] font-semibold text-[#F5B971]">
                Öncü Veri Aktif
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] sm:text-[13px]">
              <thead>
                <tr className="border-b border-[#2E2824] font-mono-code text-[10px] uppercase tracking-[0.06em] text-[#B5AEA9]">
                  <th className="px-4 py-2.5 sm:px-5">Kalite Göstergesi</th>
                  <th className="px-4 py-2.5 text-right sm:px-5">Değer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#292320]">
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    Doğrudan gözlem kapsaması (resmi tarife, basın, katalog)
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-code font-semibold text-[#5EEAD4] sm:px-5">
                    %{formatNumber(dataQuality.directObservedWeightPct, 1)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    Web TÜFE / dolaylı endeks zinciri ağırlığı
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-code font-semibold text-[#B497FF] sm:px-5">
                    %{formatNumber(dataQuality.proxyWeightPct, 1)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    Topluluk bildirimi / tahmini aralık ağırlığı
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-code font-semibold text-[#F5B971] sm:px-5">
                    %{formatNumber(dataQuality.communityWeightPct, 1)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    2025+ penceresinde ≤ 2 doğrudan gözlemi olan seyrek kalemler
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-code font-semibold text-[#FDF5F1] sm:px-5">
                    {dataQuality.sparseItemsCount} seri
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    Gösterim penceresi &amp; ortak baz
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-code text-[#CDC6C1] sm:px-5">
                    2025-01 = 100 ({report.displayMonthCount} ay · Oca 2025 –{' '}
                    {formatPeriodShort(report.latestPeriod)})
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-[#E7E0DB] sm:px-5">
                    Tarihsel ham tarife arşivi
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-code text-[#A19A96] sm:px-5">
                    2023–2024 arşivi repoda korunur (2025 YoY hesabı için)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Open Data Download & Survey Contribution Card */}
        <div className="zen-card flex flex-col justify-between rounded-[18px] p-4 sm:p-6 lg:col-span-5">
          <div>
            <p className="font-mono-code text-[10.5px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              AÇIK VERİ VE TEKRARLANABİLİRLİK
            </p>
            <h3 className="mt-1.5 text-[15px] font-semibold text-[#FDF5F1] sm:text-[16px]">
              Açık Veri İndir (JSON / CSV)
            </h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[#CDC6C1]">
              Aktif ağırlık profilindeki ({report.weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026'})
              2025-01 = 100 bazlı manşet serisi ve 9 harcama grubunun aylık endekslerini doğrudan
              tarayıcınızdan indirebilirsiniz. Son veri güncellemesi:{' '}
              <span className="font-mono-code text-[#FDF5F1]">
                {formatDateTR(report.lastDataUpdated)}
              </span>
              .
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5 no-print">
              <button
                type="button"
                onClick={handleDownloadJson}
                className="zen-btn-primary inline-flex h-10 items-center gap-2 px-4 text-[13px]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                JSON İndir
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="zen-btn-secondary inline-flex h-10 items-center gap-2 px-4 text-[13px]"
              >
                <Download className="h-3.5 w-3.5 text-[#B497FF]" aria-hidden="true" />
                CSV İndir
              </button>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-[#7C4FE8]/35 bg-[#7C4FE8]/[0.08] p-4 no-print">
            <p className="text-[13px] font-semibold text-[#FDF5F1]">
              Hacettepe Öğrenci Harcama Anketi
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#CDC6C1]">
              {weightSource.isProxy
                ? `Kırklareli 2021–22 geçici proxy ağırlıklarından gerçek Hacettepe ağırlıklarına geçmek için ${weightSource.minResponses} anonim yanıt hedefleniyor (güncel: ${weightSource.responseCount}/${weightSource.minResponses}).`
                : `Anket aktif (${weightSource.responseCount} yanıt). Yeni anonim katkılar ağırlıkları düzenli olarak günceller.`}
            </p>
            <a
              href="/anket"
              onClick={handleSurveyLink}
              className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#D4C2FF] underline decoration-[#B497FF]/50 underline-offset-4 transition-colors hover:text-white"
            >
              Ankete katıl (2 dk, sıfır kişisel veri)
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      {/* Excluded Groups & Transparency Notes */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
            Kapsam Dışı Bırakılan 3 COICOP-2018 Grubu (TÜİK %16,30)
          </h3>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#B5AEA9] sm:text-[13px]">
            12 COICOP-2018 ana grubundan kampüse özgü doğrudan tarife veya güvenilir fiyat serisi
            bulunmayan 3 grup sepet dışında tutulmuştur. Kapsanan 9 grup TÜİK 2026 sepetinin{' '}
            <strong className="text-[#FDF5F1]">%83,70</strong>&apos;ini, geçici proxy olan
            Kırklareli 2021–22 öğrenci sepetinin ise{' '}
            <strong className="text-[#FDF5F1]">%92,17</strong>&apos;sini temsil eder ve her iki
            profil ayrı ayrı %100,00&apos;e normalize edilir (iki kaynak farklı iller ve yıllar
            içerdiğinden kapsam dışı kalemler birebir örtüşmez):
          </p>
          <ul className="mt-4 space-y-2 text-[12.5px] text-[#CDC6C1] tabular-nums">
            {EXCLUDED_TUIK_GROUPS.map((ex) => (
              <li
                key={ex.name}
                className="flex items-center justify-between gap-2 border-b border-[#292320] pb-2 last:border-b-0"
              >
                <span>{ex.name}</span>
                <span className="shrink-0 font-mono-code font-medium text-[#B5AEA9]">
                  %{formatNumber(ex.weight, 2)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="zen-card rounded-[18px] p-4 sm:p-6">
          <h3 className="text-[14px] font-semibold text-[#FDF5F1] sm:text-[15px]">
            Veri Güven Seviyeleri ve Otomatik Güncelleme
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
              <strong className="text-[#FDF5F1]">Geçici Proxy &amp; Anket Geçişi:</strong> Hacettepe
              öğrenci anketi n ≥ {weightSource.minResponses} eşiğine ulaşana kadar Kırklareli
              2021–22 anketi (Cengiz &amp; Saruç, 2023) geçici proxy olarak kullanılır; eşik
              aşıldığında doğrudan Hacettepe ağırlıkları devreye girer.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">Resmi Tarifeler (Basamak Seri):</strong> Hacettepe
              SKSDB yurt/öğrenci evi/konukevi/yemekhane/Atletik, GSB KYK, ABB EGO ve Ankara dolmuş
              ücretleri kesin yürürlük tarihleriyle ileri taşınmıştır; 2023–2024 arşivi repoda
              saklanır.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">ŞOK Market &amp; Web TÜFE Gıda:</strong> Kamuya açık
              günlük ŞOK geçmişi olmadığından doğrulanmış katalog noktaları arasındaki boş aylar Web
              TÜFE Gıda aylık serisiyle zincirlenmiştir.
            </li>
            <li>
              <strong className="text-[#FDF5F1]">Otomatik Güncelleme (GitHub Actions):</strong> Her
              gün 07:00 UTC (10:00 TRT) çalışan cron işiyle Web TÜFE, Atatepe Cafe (FineDine QR),
              Çatı Açık Büfe, Hacettepe SKSDB/Atletik PDF&apos;leri, Ofiss Kırtasiye ve ŞOK Market
              kontrolleri otomatik olarak arşivlenir; yalnızca baz kaydı bulunan yeni kalemler ilk
              fiyat güncellemeleri geldikçe sitede otomatik görünür hale gelir.
            </li>
          </ul>
          <p className="mt-3.5 text-[12px] text-[#A19A96] no-print">
            Ayrıntılı kaynak listesi ve kalibrasyon dönüşümü için{' '}
            <a
              href="/referanslar"
              onClick={handleReferencesLink}
              className="font-medium text-[#B497FF] underline decoration-[#B497FF]/45 underline-offset-4 hover:text-[#D4C2FF]"
            >
              Referanslar &amp; Akademik Kaynakça sayfasını inceleyin →
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
