import { useCallback, useMemo, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Printer,
} from 'lucide-react';
import {
  buildMonthlyReport,
  buildMonthlyReportCsv,
  listMonthlyReports,
} from '../data/monthlyReport';
import type { PublicIndexReport, WeightProfileId } from '../types';
import { formatPeriodFull, formatPeriodShort } from '../utils/format';
import { buildEditorialPdfPath, buildReportPath } from '../utils/pdfRoute';
import { EditorialPrintReport } from './EditorialPrintReport';

export interface EditorialPdfPageProps {
  report: PublicIndexReport;
  alternateReport: PublicIndexReport;
  activeProfile: WeightProfileId;
  requestedPeriod: string | null;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onSelectPdfPeriod: (period: string) => void;
  onNavigateReports: (period?: string | null) => void;
  onNavigateHome: () => void;
  onPrintBulletin: (period: string) => void;
}

export function EditorialPdfPage({
  report,
  alternateReport,
  activeProfile,
  requestedPeriod,
  onChangeWeightProfile,
  onSelectPdfPeriod,
  onNavigateReports,
  onNavigateHome,
  onPrintBulletin,
}: EditorialPdfPageProps) {
  const isUnknownPeriod =
    requestedPeriod !== null && !report.periods.includes(requestedPeriod);
  const effectivePeriod = isUnknownPeriod
    ? report.latestPeriod
    : (requestedPeriod ?? report.latestPeriod);

  const allMonthlyReports = useMemo(() => listMonthlyReports(report), [report]);
  const monthlyDetail = useMemo(
    () => (isUnknownPeriod ? null : buildMonthlyReport(report, effectivePeriod)),
    [report, effectivePeriod, isUnknownPeriod]
  );

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, action: () => void) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    action();
  };

  const handleDownloadCsv = useCallback(() => {
    if (!monthlyDetail) return;
    const csv = buildMonthlyReportCsv(monthlyDetail, report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hutufe-rapor-${monthlyDetail.period}-${report.weightProfile}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [monthlyDetail, report]);

  const homeHref = activeProfile === 'tuik_2026' ? '/?agirlik=tuik_2026' : '/';
  const backReportPeriod = monthlyDetail ? effectivePeriod : null;
  const backReportHref = buildReportPath(backReportPeriod, activeProfile);

  if (isUnknownPeriod) {
    const earliestPeriod = allMonthlyReports[allMonthlyReports.length - 1]?.period ?? report.periods[0];
    return (
      <div className="min-h-screen bg-[#1A1512] px-4 py-16 text-[#FDF5F1] sm:py-24">
        <section className="zen-card mx-auto max-w-[680px] rounded-xl p-6 sm:p-8">
          <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
            PDF BÜLTENİ BULUNAMADI
          </p>
          <h1 className="font-display mt-2 text-[26px] font-medium leading-[1.14] text-[#FDF5F1] sm:text-[32px]">
            “{requestedPeriod}” dönemi için editoryal PDF bülteni yok.
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-[#CDC6C1]">
            Editoryal PDF bültenleri {formatPeriodFull(earliestPeriod)} ({earliestPeriod}) ile{' '}
            {formatPeriodFull(report.latestPeriod)} ({report.latestPeriod}) dönemleri arasında
            oluşturulabilmektedir.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href={buildEditorialPdfPath(report.latestPeriod, activeProfile)}
              onClick={(e) => handleLink(e, () => onSelectPdfPeriod(report.latestPeriod))}
              className="zen-btn-primary inline-flex h-10 items-center justify-center gap-2 px-5 text-[13.5px]"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              Güncel Bülteni Aç ({formatPeriodShort(report.latestPeriod)})
            </a>
            <a
              href={buildReportPath(null, activeProfile)}
              onClick={(e) => handleLink(e, () => onNavigateReports(null))}
              className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
            >
              Aylık Raporlar
            </a>
            <a
              href={homeHref}
              onClick={(e) => handleLink(e, onNavigateHome)}
              className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
            >
              Genel Rapora Dön
            </a>
          </div>
        </section>
      </div>
    );
  }

  const periodFull = formatPeriodFull(effectivePeriod);
  const periodShort = formatPeriodShort(effectivePeriod);

  return (
    <div className="editorial-pdf-page">
      {/* Standalone Document Viewer Bar (hidden on print/PDF export) */}
      <header className="no-print sticky top-0 z-40 border-b border-[#352F2C] bg-[#1A1512]/95 text-[#FDF5F1] backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1220px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-6">
          {/* Left: Brand, Back Navigation & Period Stepper */}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={homeHref}
              onClick={(e) => handleLink(e, onNavigateHome)}
              className="mr-1 font-display text-[18px] font-bold tracking-[-0.04em] text-[#FDF5F1]"
              aria-label="hütüfe Ana Sayfa"
            >
              hü<span className="text-[#B497FF]">tüfe</span>
            </a>

            <a
              href={backReportHref}
              onClick={(e) => handleLink(e, () => onNavigateReports(backReportPeriod))}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#352F2C] bg-white/[0.03] px-2.5 font-data text-[11.5px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {monthlyDetail ? 'Bülten Özeti' : 'Aylık Raporlar'}
            </a>

            {monthlyDetail && (
              <nav
                aria-label="PDF bülten dönemi gezintisi"
                className="inline-flex items-center rounded-md border border-[#352F2C] bg-[#16120F] p-0.5 font-data text-[11px]"
              >
                {monthlyDetail.prevReportPeriod ? (
                  <a
                    href={buildEditorialPdfPath(monthlyDetail.prevReportPeriod, activeProfile)}
                    onClick={(e) =>
                      handleLink(e, () =>
                        onSelectPdfPeriod(monthlyDetail.prevReportPeriod as string)
                      )
                    }
                    className="inline-flex h-7 items-center gap-0.5 rounded px-2 text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatPeriodShort(monthlyDetail.prevReportPeriod)}
                  </a>
                ) : (
                  <span className="inline-flex h-7 items-center gap-0.5 px-2 text-[#544E4B]">
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    —
                  </span>
                )}
                <span className="px-2 font-semibold text-[#FDF5F1]">{periodShort}</span>
                {monthlyDetail.nextReportPeriod ? (
                  <a
                    href={buildEditorialPdfPath(monthlyDetail.nextReportPeriod, activeProfile)}
                    onClick={(e) =>
                      handleLink(e, () =>
                        onSelectPdfPeriod(monthlyDetail.nextReportPeriod as string)
                      )
                    }
                    className="inline-flex h-7 items-center gap-0.5 rounded px-2 text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1]"
                  >
                    {formatPeriodShort(monthlyDetail.nextReportPeriod)}
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="inline-flex h-7 items-center gap-0.5 px-2 text-[#544E4B]">
                    —
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </nav>
            )}
          </div>

          {/* Right: Weight Profile Toggle, CSV Download & Explicit Opt-In Save/Print PDF */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Ağırlık profili seçimi"
              className="zen-seg inline-flex items-center gap-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => onChangeWeightProfile('student_budget')}
                aria-pressed={activeProfile === 'student_budget'}
                className={`whitespace-nowrap rounded-[5px] px-2.5 py-1 font-semibold transition-colors ${
                  activeProfile === 'student_budget'
                    ? 'bg-[#FDF5F1] text-[#1A1512]'
                    : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                }`}
              >
                Öğrenci
              </button>
              <button
                type="button"
                onClick={() => onChangeWeightProfile('tuik_2026')}
                aria-pressed={activeProfile === 'tuik_2026'}
                className={`whitespace-nowrap rounded-[5px] px-2.5 py-1 font-semibold transition-colors ${
                  activeProfile === 'tuik_2026'
                    ? 'bg-[#FDF5F1] text-[#1A1512]'
                    : 'text-[#B6AFAB] hover:text-[#FDF5F1]'
                }`}
              >
                TÜİK 2026
              </button>
            </div>

            {monthlyDetail && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                aria-label={`${periodFull} verilerini CSV olarak indir`}
                className="zen-btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px]"
              >
                <Download className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                CSV
              </button>
            )}

            <button
              type="button"
              onClick={() => onPrintBulletin(effectivePeriod)}
              title="Tarayıcının vektör A4 PDF olarak kaydetme veya yazdırma penceresini açar"
              className="zen-btn-primary inline-flex h-8 items-center gap-1.5 px-3.5 text-[12px]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              PDF Kaydet / Yazdır
            </button>
          </div>
        </div>
      </header>

      {/* Subtle screen-only viewer metadata strip */}
      <div className="no-print border-b border-[#D6D3D1] bg-[#F5F3F0] px-3.5 py-1.5 text-center font-data text-[11px] text-[#57534E]">
        {periodFull} · A4 Editoryal Bülten Görünümü (Vektör Metin &amp; SVG) · Dosya olarak kaydetmek
        için <strong className="font-semibold text-[#1C1917]">PDF Kaydet / Yazdır</strong>{' '}
        düğmesini kullanabilirsiniz.
      </div>

      {/* Centered A4 Paper Sheet */}
      <div className="editorial-pdf-stage">
        <div className="editorial-pdf-scroll">
          <div className="editorial-pdf-sheet">
            <EditorialPrintReport
              primaryReport={report}
              alternateReport={alternateReport}
              activeProfile={activeProfile}
              asOfPeriod={effectivePeriod}
              standalone
            />
          </div>
        </div>
      </div>
    </div>
  );
}
