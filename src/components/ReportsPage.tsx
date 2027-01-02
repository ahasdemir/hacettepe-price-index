import { useCallback, useMemo, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildMonthlyReport,
  buildMonthlyReportCsv,
  formatReportPeriodTransition,
  listMonthlyReports,
  type MonthlyReportDetail,
  type MonthlyReportSummary,
} from '../data/monthlyReport';
import type { GroupId, PublicIndexReport } from '../types';
import {
  formatAxisPct,
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  getPreviousPeriod,
} from '../utils/format';
import { buildEditorialPdfPath, buildReportPath } from '../utils/pdfRoute';

interface ReportsPageProps {
  report: PublicIndexReport;
  selectedPeriod: string | null;
  onSelectPeriod: (period: string | null) => void;
  onOpenPdfPeriod: (period: string) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReferences: () => void;
}

const MOM_Y_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.min(0, Math.floor(dataMin - 1)),
  (dataMax) => Math.max(4, Math.ceil(dataMax + 1)),
];

function groupCssColor(id: GroupId, fallbackColor: string): string {
  return `var(--group-${id}, ${fallbackColor})`;
}

function triggerCsvDownload(detail: MonthlyReportDetail, report: PublicIndexReport): void {
  const csv = buildMonthlyReportCsv(detail, report);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hutufe-rapor-${detail.period}-${report.weightProfile}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportsPage({
  report,
  selectedPeriod,
  onSelectPeriod,
  onOpenPdfPeriod,
  onNavigateHome,
  onNavigateReferences,
}: ReportsPageProps) {
  const allReports = useMemo(() => listMonthlyReports(report), [report]);
  const detail = useMemo(
    () => (selectedPeriod ? buildMonthlyReport(report, selectedPeriod) : null),
    [report, selectedPeriod]
  );

  if (selectedPeriod) {
    if (!detail) {
      return (
        <div className="mx-auto max-w-[720px] px-4 py-14 sm:py-20">
          <section className="zen-card rounded-xl p-6 sm:p-8">
            <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
              AYLIK RAPOR BULUNAMADI
            </p>
            <h1 className="font-display mt-2 text-[26px] font-medium leading-[1.14] text-[#FDF5F1] sm:text-[32px]">
              “{selectedPeriod}” dönemi için kayıtlı rapor yok.
            </h1>
            <p className="mt-3 text-[14px] leading-relaxed text-[#CDC6C1]">
              Aylık enflasyon bültenleri{' '}
              {formatPeriodFull(allReports[allReports.length - 1]?.period)} (
              {allReports[allReports.length - 1]?.period}) ile{' '}
              {formatPeriodFull(report.latestPeriod)} ({report.latestPeriod}) dönemleri arasında
              yayımlanmaktadır.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onSelectPeriod(null)}
                className="zen-btn-primary inline-flex h-10 items-center justify-center gap-2 px-5 text-[13.5px]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Tüm Raporlara Dön
              </button>
              <button
                type="button"
                onClick={() => onNavigateHome()}
                className="zen-btn-secondary inline-flex h-10 items-center justify-center px-5 text-[13.5px]"
              >
                Genel Rapora Dön
              </button>
            </div>
          </section>
        </div>
      );
    }

    return (
      <MonthlyBulletinView
        report={report}
        detail={detail}
        onSelectPeriod={onSelectPeriod}
        onOpenPdfPeriod={onOpenPdfPeriod}
        onNavigateReferences={onNavigateReferences}
      />
    );
  }

  return (
    <MonthlyReportsArchiveView
      report={report}
      allReports={allReports}
      onSelectPeriod={onSelectPeriod}
      onOpenPdfPeriod={onOpenPdfPeriod}
      onNavigateHome={onNavigateHome}
    />
  );
}

function MonthlyReportsArchiveView({
  report,
  allReports,
  onSelectPeriod,
  onOpenPdfPeriod,
  onNavigateHome,
}: {
  report: PublicIndexReport;
  allReports: MonthlyReportSummary[];
  onSelectPeriod: (period: string | null) => void;
  onOpenPdfPeriod: (period: string) => void;
  onNavigateHome: (sectionHash?: string) => void;
}) {
  const [yearFilter, setYearFilter] = useState<string>('all');

  const latestReport = allReports[0] ?? null;
  const finalizedCount = useMemo(
    () => allReports.filter((r) => r.status === 'finalized').length,
    [allReports]
  );
  // Past months archive: all months prior to the featured ongoing month (or all months if latest is already finalized)
  const archiveReports = useMemo(() => {
    if (!latestReport) return [];
    return latestReport.status === 'preliminary' ? allReports.slice(1) : allReports;
  }, [allReports, latestReport]);

  const archiveYears = useMemo(() => {
    const years = new Set<string>();
    for (const r of archiveReports) {
      years.add(r.period.slice(0, 4));
    }
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [archiveReports]);

  const visibleArchive = useMemo(() => {
    if (yearFilter === 'all') return archiveReports;
    return archiveReports.filter((r) => r.period.startsWith(`${yearFilter}-`));
  }, [archiveReports, yearFilter]);

  const handleLink = (
    e: MouseEvent<HTMLAnchorElement>,
    action: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    action();
  };

  const handleQuickCsv = useCallback(
    (period: string) => {
      const built = buildMonthlyReport(report, period);
      if (built) triggerCsvDownload(built, report);
    },
    [report]
  );

  const profileName =
    report.weightProfile === 'student_budget'
      ? report.weightSource.shortLabel
      : 'TÜİK 2026 Normalize';

  return (
    <div className="mx-auto max-w-[1220px] px-3.5 pt-6 pb-16 sm:px-6 sm:pt-10">
      {/* Top breadcrumb */}
      <div className="no-print mb-5">
        <a
          href="/"
          onClick={(e) => handleLink(e, () => onNavigateHome())}
          className="inline-flex items-center gap-1.5 font-data text-[12px] font-medium text-[#A19A96] transition-colors hover:text-[#FDF5F1]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Genel Rapora Dön
        </a>
      </div>

      {/* Editorial Header */}
      <header className="mb-8 border-b border-[#352F2C] pb-7">
        <p className="font-data text-[11px] font-medium uppercase tracking-[0.08em] text-[#B497FF]">
          <span className="normal-case">hütüfe</span> · AYLIK ENFLASYON BÜLTENLERİ
        </p>
        <h1 className="font-display mt-2 text-[28px] font-medium leading-[1.1] tracking-[-0.028em] text-[#FDF5F1] sm:text-[40px]">
          Aylık Enflasyon Raporları
        </h1>
        <p className="mt-3 max-w-[720px] text-[14.5px] leading-[1.64] text-[#CDC6C1] sm:text-[15px]">
          Her ay TÜİK resmi enflasyon verileri açıklandığında ilgili dönemin bülteni otomatik
          olarak <strong className="font-semibold text-[#FDF5F1]">kesinleşmiş rapor</strong>{' '}
          statüsüyle bu arşive eklenir. Tüm geçmiş dönem bültenleri ile devam eden ayın öncü
          raporunu <strong className="font-semibold text-[#FDF5F1]">A4 PDF bülteni</strong> olarak
          görüntüleyebilir, kaydedebilir veya <strong className="font-semibold text-[#FDF5F1]">CSV</strong>{' '}
          indirebilirsiniz.
        </p>
        <p className="mt-3 font-data text-[11.5px] text-[#A19A96]">
          Aktif sepet: <span className="text-[#E7E0DB]">{profileName}</span>
          <span className="mx-2 text-[#544E4B]" aria-hidden="true">
            ·
          </span>
          Kesinleşmiş bülten: <span className="text-[#E7E0DB]">{finalizedCount} ay</span>
          <span className="mx-2 text-[#544E4B]" aria-hidden="true">
            ·
          </span>
          Son veri: <span className="text-[#E7E0DB]">{formatDateTR(report.lastDataUpdated)}</span>
        </p>
      </header>

      {/* Featured Card: Current / Latest Month Report */}
      {latestReport && (
        <section aria-label="Güncel ay raporu" className="mb-10">
          <div className="zen-card overflow-hidden rounded-xl">
            <div className="zen-panel-bar flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-data text-[11px] uppercase tracking-[0.06em]">
                <span className="font-semibold text-[#FDF5F1]">
                  {latestReport.status === 'preliminary'
                    ? 'Güncel Ay · Öncü Rapor'
                    : 'Son Kesinleşmiş Aylık Bülten'}
                </span>
                <span className="text-[#544E4B]" aria-hidden="true">
                  /
                </span>
                {latestReport.status === 'preliminary' ? (
                  <span className="font-medium text-[#F5B971]">
                    TÜİK Resmi Verisi Bekleniyor
                  </span>
                ) : (
                  <span className="font-medium text-[#5EEAD4]">
                    Kesinleşmiş · TÜİK Dahil
                  </span>
                )}
              </div>
              <span className="font-data text-[11px] text-[#A19A96]">
                {formatReportPeriodTransition(latestReport.period, latestReport.prevPeriod)}
              </span>
            </div>

            <div className="p-4 sm:p-6">
              <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
                <div>
                  <h2 className="font-display text-[22px] font-medium tracking-[-0.022em] text-[#FDF5F1] sm:text-[26px]">
                    {formatPeriodFull(latestReport.period)} Öğrenci Enflasyonu Raporu
                  </h2>
                  <p className="mt-1.5 max-w-[600px] text-[13.5px] leading-relaxed text-[#CDC6C1]">
                    {latestReport.status === 'preliminary'
                      ? `${formatPeriodFull(latestReport.period)} dönemi için bugünkü canlı verilerle anlık öncü rapor. Resmi TÜİK verisi açıklandığında bülten otomatik olarak kesinleşip alt arşive taşınacaktır.`
                      : `${formatPeriodFull(latestReport.period)} dönemi için TÜİK ve Web TÜFE kıyaslamalı kesinleşmiş aylık öğrenci enflasyonu bülteni.`}
                  </p>
                </div>

                <div className="no-print grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
                  <a
                    href={buildEditorialPdfPath(latestReport.period, report.weightProfile)}
                    onClick={(e) => handleLink(e, () => onOpenPdfPeriod(latestReport.period))}
                    className="zen-btn-primary col-span-2 inline-flex h-10 items-center justify-center gap-2 px-4 text-[13px] sm:col-span-1"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Bu Ayın PDF Bülteni
                  </a>
                  <a
                    href={buildReportPath(latestReport.period, report.weightProfile)}
                    onClick={(e) => handleLink(e, () => onSelectPeriod(latestReport.period))}
                    className="zen-btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-4 text-[13px]"
                  >
                    Raporu Aç
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleQuickCsv(latestReport.period)}
                    className="zen-btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-3.5 text-[13px]"
                    title="CSV formatında indir"
                  >
                    <Download className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                    CSV
                  </button>
                </div>
              </div>

              {/* 4-up Quick Metrics */}
              <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#2E2824] bg-[#2E2824] sm:grid-cols-4">
                <div className="min-w-0 bg-[#1A1512] px-3 py-3 sm:px-3.5">
                  <p className="font-data text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
                    hütüfe Aylık
                  </p>
                  <p
                    className={`font-display mt-1 text-[20px] font-medium tabular-nums sm:text-[22px] ${
                      (latestReport.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                    }`}
                  >
                    {formatPct(latestReport.mom, 2, true)}
                  </p>
                  <p className="mt-0.5 font-data text-[10.5px] text-[#A19A96]">
                    {formatReportPeriodTransition(latestReport.period, latestReport.prevPeriod)}
                  </p>
                </div>

                <div className="min-w-0 bg-[#1A1512] px-3 py-3 sm:px-3.5">
                  <p className="font-data text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
                    hütüfe Yıllık
                  </p>
                  <p className="font-display mt-1 text-[20px] font-medium tabular-nums text-[#B497FF] sm:text-[22px]">
                    {formatPct(latestReport.yoy, 2)}
                  </p>
                  <p className="mt-0.5 font-data text-[10.5px] text-[#A19A96]">
                    {formatPeriodShort(latestReport.prevYearPeriod)} →{' '}
                    {formatPeriodShort(latestReport.period)}
                  </p>
                </div>

                <div className="min-w-0 bg-[#1A1512] px-3 py-3 sm:px-3.5">
                  <p className="font-data text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
                    Endeks (Oca 25=100)
                  </p>
                  <p className="font-display mt-1 text-[20px] font-medium tabular-nums text-[#FDF5F1] sm:text-[22px]">
                    {formatNumber(latestReport.index, 2)}
                  </p>
                  <p className="mt-0.5 font-data text-[10.5px] text-[#A19A96]">
                    Kümülatif {formatPct(latestReport.cumulativeChange, 1, true)}
                  </p>
                </div>

                <div className="min-w-0 bg-[#1A1512] px-3 py-3 sm:px-3.5">
                  <p className="font-data text-[10px] uppercase tracking-[0.06em] text-[#A19A96]">
                    Web TÜFE / TÜİK (Aylık)
                  </p>
                  <p className="font-display mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[16px] font-medium leading-tight tabular-nums text-[#FDF5F1] sm:text-[19px]">
                    <span className="text-[#F56665]">
                      {formatPct(latestReport.webtufeMoM, 2, true)}
                    </span>
                    <span className="text-[#544E4B]" aria-hidden="true">
                      /
                    </span>
                    <span
                      className={
                        latestReport.tuikMoM !== null
                          ? 'text-[#F5B971]'
                          : 'text-[13px] font-medium text-[#F5B971] sm:text-[15px]'
                      }
                    >
                      {latestReport.tuikMoM !== null
                        ? formatPct(latestReport.tuikMoM, 2, true)
                        : 'Bekleniyor'}
                    </span>
                  </p>
                  <p className="mt-0.5 font-data text-[10.5px] text-[#A19A96]">
                    Web TÜFE · TÜİK Resmi
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Finalized Monthly Bulletins Archive */}
      <section aria-label="Kesinleşmiş aylık bültenler arşivi">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              AYLIK BÜLTEN ARŞİVİ · GEÇMİŞ DÖNEMLER
            </p>
            <h2 className="font-display mt-1 text-[22px] font-medium tracking-[-0.024em] text-[#FDF5F1] sm:text-[26px]">
              Geçmiş Aylık Raporlar Arşivi
            </h2>
          </div>

          {/* Year Filter (only shown once archive spans 2+ calendar years) */}
          {archiveYears.length > 1 && (
            <div
              role="group"
              aria-label="Yıl filtresi"
              className="zen-seg inline-flex self-start gap-0.5 text-[11.5px] sm:self-auto sm:text-[12px]"
            >
              <button
                type="button"
                aria-pressed={yearFilter === 'all'}
                onClick={() => setYearFilter('all')}
                className={`rounded-[5px] px-3 py-1.5 font-data font-semibold transition-colors ${
                  yearFilter === 'all'
                    ? 'bg-[#FDF5F1] text-[#1A1512]'
                    : 'text-[#A19A96] hover:text-[#FDF5F1]'
                }`}
              >
                Tümü ({archiveReports.length})
              </button>
              {archiveYears.map((yr) => {
                const count = archiveReports.filter((r) => r.period.startsWith(`${yr}-`)).length;
                return (
                  <button
                    key={yr}
                    type="button"
                    aria-pressed={yearFilter === yr}
                    onClick={() => setYearFilter(yr)}
                    className={`rounded-[5px] px-3 py-1.5 font-data font-semibold transition-colors ${
                      yearFilter === yr
                        ? 'bg-[#FDF5F1] text-[#1A1512]'
                        : 'text-[#A19A96] hover:text-[#FDF5F1]'
                    }`}
                  >
                    {yr} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="zen-card overflow-hidden rounded-xl">
          {/* Desktop Table Header */}
          <div className="zen-panel-bar hidden grid-cols-12 items-center gap-3 px-5 py-3 font-data text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#A19A96] md:grid">
            <div className="col-span-3">Dönem / Bülten</div>
            <div className="col-span-2 text-right">hütüfe Aylık</div>
            <div className="col-span-2 text-right">hütüfe Yıllık</div>
            <div className="col-span-2 text-right">Web TÜFE / TÜİK</div>
            <div className="col-span-3 text-right">İşlemler</div>
          </div>

          <div className="divide-y divide-[#2E2824]">
            {visibleArchive.map((item) => (
              <div
                key={item.period}
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.02] md:grid md:grid-cols-12 md:items-center md:gap-3 md:px-5"
              >
                {/* Period & Top Driver */}
                <div className="md:col-span-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText
                      className="h-4 w-4 shrink-0 text-[#B497FF]"
                      aria-hidden="true"
                    />
                    <a
                      href={buildReportPath(item.period, report.weightProfile)}
                      onClick={(e) => handleLink(e, () => onSelectPeriod(item.period))}
                      className="font-display text-[15px] font-medium text-[#FDF5F1] transition-colors hover:text-[#B497FF]"
                    >
                      {formatPeriodFull(item.period)}
                    </a>
                    {item.status === 'preliminary' && (
                      <>
                        <span className="font-data text-[11px] text-[#544E4B]" aria-hidden="true">
                          /
                        </span>
                        <span className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#F5B971]">
                          Öncü Veri
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 pl-6 font-data text-[11px] text-[#A19A96]">
                    {formatReportPeriodTransition(item.period, item.prevPeriod)}
                    {item.topMonthlyGroup && item.topMonthlyGroup.mom > 0 && (
                      <>
                        <span className="mx-1.5 text-[#544E4B]">·</span>
                        <span>
                          Lider: {item.topMonthlyGroup.shortName} (
                          {formatPct(item.topMonthlyGroup.mom, 1, true)})
                        </span>
                      </>
                    )}
                  </p>
                </div>

                {/* Mobile Metrics Grid */}
                <div className="grid grid-cols-3 gap-2 font-data tabular-nums text-[12px] sm:pl-6 md:hidden">
                  <div>
                    <span className="block text-[10px] uppercase text-[#A19A96]">hütüfe Ay</span>
                    <span
                      className={`font-semibold ${
                        (item.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                      }`}
                    >
                      {formatPct(item.mom, 2, true)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-[#A19A96]">hütüfe Yıl</span>
                    <span className="font-semibold text-[#B497FF]">
                      {formatPct(item.yoy, 2)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-[#A19A96]">WT / TÜİK</span>
                    <span className="text-[#CDC6C1]">
                      {formatPct(item.webtufeMoM, 1, true)} / {formatPct(item.tuikMoM, 1, true)}
                    </span>
                  </div>
                </div>

                {/* Desktop Columns */}
                <div className="hidden text-right font-data tabular-nums md:col-span-2 md:block">
                  <span
                    className={`text-[14px] font-semibold ${
                      (item.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                    }`}
                  >
                    {formatPct(item.mom, 2, true)}
                  </span>
                  <span className="block text-[10.5px] text-[#A19A96]">
                    Endeks {formatNumber(item.index, 1)}
                  </span>
                </div>

                <div className="hidden text-right font-data tabular-nums md:col-span-2 md:block">
                  <span className="text-[14px] font-semibold text-[#B497FF]">
                    {formatPct(item.yoy, 2)}
                  </span>
                  <span className="block text-[10.5px] text-[#A19A96]">
                    {formatPeriodShort(item.prevYearPeriod)} → {formatPeriodShort(item.period)}
                  </span>
                </div>

                <div className="hidden text-right font-data text-[12px] tabular-nums md:col-span-2 md:block">
                  <span className="block text-[#F56665]">
                    WT {formatPct(item.webtufeMoM, 2, true)}
                  </span>
                  <span className="block text-[#F5B971]">
                    TÜİK{' '}
                    {item.tuikMoM !== null ? formatPct(item.tuikMoM, 2, true) : 'Bekleniyor'}
                  </span>
                </div>

                {/* Actions */}
                <div className="no-print flex flex-wrap items-center justify-end gap-2 md:col-span-3">
                  <a
                    href={buildReportPath(item.period, report.weightProfile)}
                    onClick={(e) => handleLink(e, () => onSelectPeriod(item.period))}
                    className="zen-btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12px]"
                  >
                    Raporu Aç
                  </a>
                  <a
                    href={buildEditorialPdfPath(item.period, report.weightProfile)}
                    onClick={(e) => handleLink(e, () => onOpenPdfPeriod(item.period))}
                    aria-label={`${formatPeriodFull(item.period)} PDF bültenini aç`}
                    title="Bağımsız editoryal A4 PDF bülten sayfasını aç"
                    className="zen-btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-[12px]"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                    PDF
                  </a>
                  <button
                    type="button"
                    onClick={() => handleQuickCsv(item.period)}
                    aria-label={`${formatPeriodFull(item.period)} raporunu CSV olarak indir`}
                    title="CSV İndir"
                    className="zen-btn-secondary inline-flex h-8 w-8 items-center justify-center text-[12px]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function MonthlyBulletinView({
  report,
  detail,
  onSelectPeriod,
  onOpenPdfPeriod,
  onNavigateReferences,
}: {
  report: PublicIndexReport;
  detail: MonthlyReportDetail;
  onSelectPeriod: (period: string | null) => void;
  onOpenPdfPeriod: (period: string) => void;
  onNavigateReferences: () => void;
}) {
  const periodFull = formatPeriodFull(detail.period);
  const periodShort = formatPeriodShort(detail.period);
  const prevPeriodFull = formatPeriodFull(detail.prevPeriod);
  const prevPeriodShort = formatPeriodShort(detail.prevPeriod);
  const prevYearShort = formatPeriodShort(detail.prevYearPeriod);
  const profileName =
    report.weightProfile === 'student_budget'
      ? report.weightSource.shortLabel
      : 'TÜİK 2026 Normalize';

  const groupsByContribution = useMemo(
    () =>
      [...detail.groups].sort(
        (a, b) => (b.momContrib ?? b.mom ?? 0) - (a.momContrib ?? a.mom ?? 0)
      ),
    [detail.groups]
  );

  const totalMoMContrib = useMemo(
    () => detail.groups.reduce((acc, g) => acc + (g.momContrib ?? 0), 0),
    [detail.groups]
  );

  const totalYoYContrib = useMemo(
    () => detail.groups.reduce((acc, g) => acc + (g.yoyContrib ?? 0), 0),
    [detail.groups]
  );

  const firstTrailingShort = formatPeriodShort(detail.trailingSeries[0]?.period);

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, action: () => void) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    action();
  };

  return (
    <article className="mx-auto max-w-[1040px] px-3.5 pt-6 pb-16 sm:px-6 sm:pt-9">
      {/* Top Action & Month Navigation Bar (hidden on print) */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#2E2824] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/rapor"
            onClick={(e) => handleLink(e, () => onSelectPeriod(null))}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#352F2C] bg-white/[0.02] px-3 font-data text-[12px] font-medium text-[#CDC6C1] transition-colors hover:border-white/30 hover:text-[#FDF5F1]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Tüm Raporlar
          </a>

          <div className="inline-flex items-center rounded-md border border-[#352F2C] bg-[#16120F] p-0.5 font-data text-[11.5px]">
            {detail.prevReportPeriod ? (
              <a
                href={`/rapor/${detail.prevReportPeriod}`}
                onClick={(e) =>
                  handleLink(e, () => onSelectPeriod(detail.prevReportPeriod))
                }
                className="inline-flex h-8 items-center gap-1 rounded px-2.5 text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {formatPeriodShort(detail.prevReportPeriod)}
              </a>
            ) : (
              <span className="inline-flex h-8 items-center gap-1 px-2.5 text-[#544E4B]">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                —
              </span>
            )}
            <span className="px-2 font-semibold text-[#FDF5F1]">{periodShort}</span>
            {detail.nextReportPeriod ? (
              <a
                href={`/rapor/${detail.nextReportPeriod}`}
                onClick={(e) =>
                  handleLink(e, () => onSelectPeriod(detail.nextReportPeriod))
                }
                className="inline-flex h-8 items-center gap-1 rounded px-2.5 text-[#CDC6C1] transition-colors hover:bg-white/[0.06] hover:text-[#FDF5F1]"
              >
                {formatPeriodShort(detail.nextReportPeriod)}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : (
              <span className="inline-flex h-8 items-center gap-1 px-2.5 text-[#544E4B]">
                —
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildEditorialPdfPath(detail.period, report.weightProfile)}
            onClick={(e) => handleLink(e, () => onOpenPdfPeriod(detail.period))}
            className="zen-btn-primary inline-flex h-9 items-center gap-2 px-4 text-[12.5px]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            PDF Bültenini Aç
          </a>
          <button
            type="button"
            onClick={() => triggerCsvDownload(detail, report)}
            className="zen-btn-secondary inline-flex h-9 items-center gap-1.5 px-3.5 text-[12.5px]"
          >
            <Download className="h-3.5 w-3.5 text-[#A19A96]" aria-hidden="true" />
            CSV İndir
          </button>
        </div>
      </div>

      {/* Bulletin Masthead */}
      <header className="zen-card rounded-xl p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2E2824] pb-3.5 font-data text-[11px] uppercase tracking-[0.07em]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-bold normal-case text-[#FDF5F1]">
              hü<span className="text-[#B497FF]">tüfe</span>
            </span>
            <span className="text-[#544E4B]" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-[#B497FF]">
              AYLIK ENFLASYON BÜLTENİ · {periodFull.toLocaleUpperCase('tr-TR')}
            </span>
          </div>

          <span
            className={`font-medium ${
              detail.status === 'preliminary' ? 'text-[#F5B971]' : 'text-[#5EEAD4]'
            }`}
          >
            {detail.status === 'preliminary'
              ? 'Öncü Rapor · TÜİK Bekleniyor'
              : 'Kesinleşmiş Bülten · TÜİK Dahil'}
          </span>
        </div>

        <h1 className="font-display mt-4 text-[26px] font-medium leading-[1.12] tracking-[-0.026em] text-[#FDF5F1] sm:text-[36px]">
          {periodFull} Öğrenci Enflasyonu Raporu
        </h1>

        <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-data text-[11.5px] text-[#A19A96]">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            {prevPeriodFull} → {periodFull}
          </span>
          <span className="text-[#544E4B]" aria-hidden="true">
            ·
          </span>
          <span>Sepet: {profileName}</span>
          <span className="text-[#544E4B]" aria-hidden="true">
            ·
          </span>
          <span>Baz: Oca 2025 = 100</span>
          <span className="text-[#544E4B]" aria-hidden="true">
            ·
          </span>
          <span>Veri tarihi: {formatDateTR(report.lastDataUpdated)}</span>
        </p>

        {/* Executive Summary */}
        <div className="mt-4 rounded-lg border border-[#2E2824] bg-[#16120F] p-4">
          <p className="font-data text-[10px] font-semibold uppercase tracking-[0.08em] text-[#A19A96]">
            Özet Değerlendirme
          </p>
          <p className="mt-1.5 text-[13.5px] leading-[1.68] text-[#E7E0DB] sm:text-[14px]">
            {detail.executiveSummary}
          </p>
        </div>

        {/* 4-Column Bulletin KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#2E2824] bg-[#2E2824] lg:grid-cols-4">
          <div className="bg-[#1A1512] p-3.5 sm:p-4">
            <p className="font-data text-[10px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              Aylık Enflasyon
            </p>
            <p
              className={`font-display mt-1.5 text-[25px] font-medium leading-none tabular-nums sm:text-[29px] ${
                (detail.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
              }`}
            >
              {formatPct(detail.mom, 2, true)}
            </p>
            <p className="mt-1.5 font-data text-[11px] text-[#A19A96]">
              {prevPeriodShort} → {periodShort}
            </p>
            <p className="mt-0.5 font-data text-[10.5px] text-[#CDC6C1] tabular-nums">
              WT {formatPct(detail.webtufeMoM, 2, true)} · TÜİK{' '}
              {detail.tuikMoM !== null ? formatPct(detail.tuikMoM, 2, true) : '—'}
            </p>
          </div>

          <div className="bg-[#1A1512] p-3.5 sm:p-4">
            <p className="font-data text-[10px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              Yıllık Enflasyon
            </p>
            <p className="font-display mt-1.5 text-[25px] font-medium leading-none tabular-nums text-[#B497FF] sm:text-[29px]">
              {formatPct(detail.yoy, 2)}
            </p>
            <p className="mt-1.5 font-data text-[11px] text-[#A19A96]">
              {prevYearShort} → {periodShort}
            </p>
            <p className="mt-0.5 font-data text-[10.5px] text-[#CDC6C1] tabular-nums">
              WT {formatPct(detail.webtufeYoY, 2)} · TÜİK{' '}
              {detail.tuikYoY !== null ? formatPct(detail.tuikYoY, 2) : '—'}
            </p>
          </div>

          <div className="bg-[#1A1512] p-3.5 sm:p-4">
            <p className="font-data text-[10px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              Genel Endeks
            </p>
            <p className="font-display mt-1.5 text-[25px] font-medium leading-none tabular-nums text-[#FDF5F1] sm:text-[29px]">
              {formatNumber(detail.index, 2)}
            </p>
            <p className="mt-1.5 font-data text-[11px] text-[#A19A96]">
              Oca 25=100 ({formatPct(detail.cumulativeChange, 1, true)})
            </p>
            <p className="mt-0.5 font-data text-[10.5px] text-[#CDC6C1] tabular-nums">
              Önceki ({prevPeriodShort}): {formatNumber(detail.prevMonthIndex, 2)}
            </p>
          </div>

          <div className="bg-[#1A1512] p-3.5 sm:p-4">
            <p className="font-data text-[10px] font-medium uppercase tracking-[0.06em] text-[#A19A96]">
              Aylık Kıyas Farkı
            </p>
            <p className="font-display mt-1.5 text-[25px] font-medium leading-none tabular-nums text-[#FDF5F1] sm:text-[29px]">
              {detail.spreadVsTuikMoM !== null
                ? formatPoints(detail.spreadVsTuikMoM, 2, true)
                : detail.spreadVsWebTufeMoM !== null
                ? formatPoints(detail.spreadVsWebTufeMoM, 2, true)
                : '—'}
            </p>
            <p className="mt-1.5 font-data text-[11px] text-[#A19A96]">
              {detail.spreadVsTuikMoM !== null ? 'TÜİK aylık farkı' : 'Web TÜFE aylık farkı'}
            </p>
            <p className="mt-0.5 font-data text-[10.5px] text-[#CDC6C1] tabular-nums">
              WT fark:{' '}
              {detail.spreadVsWebTufeMoM !== null
                ? formatPoints(detail.spreadVsWebTufeMoM, 2, true)
                : '—'}
            </p>
          </div>
        </div>
      </header>

      {/* Period-Specific Editorial Highlights (2x2) */}
      {detail.highlights.length > 0 && (
        <section className="zen-card print-avoid-break mt-6 overflow-hidden rounded-xl">
          <div className="zen-panel-bar flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
            <span className="font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#CDC6C1]">
              {periodFull} · Öne Çıkan Fiyat Başlıkları
            </span>
            <span className="font-data text-[10.5px] text-[#A19A96]">
              {prevPeriodShort} → {periodShort}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-px bg-[#2E2824] md:grid-cols-2">
            {detail.highlights.map((hl) => {
              const parent = report.groups.find((g) => g.id === hl.groupId);
              const accentColor = groupCssColor(hl.groupId, parent?.color ?? '#B497FF');
              return (
                <div key={hl.id} className="bg-[#1D1815] px-4 py-3.5 sm:px-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="inline-flex items-center gap-2 font-data text-[10.5px] uppercase tracking-[0.06em] text-[#A19A96]">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: accentColor }}
                        aria-hidden="true"
                      />
                      {hl.kicker}
                    </span>
                    <span
                      className="shrink-0 font-data text-[12px] font-semibold tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {hl.metric}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13.5px] font-medium leading-[1.45] text-[#EFE9E4]">
                    {hl.title}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#A19A96]">{hl.detail}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Point-in-time Trailing Monthly Inflation Chart */}
      <section className="zen-card print-avoid-break mt-6 rounded-xl p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2E2824] pb-3">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#FDF5F1] sm:text-[15.5px]">
              Aylık Enflasyon Seyri ({firstTrailingShort} – {periodShort}, %)
            </h2>
            <p className="mt-0.5 text-[12px] text-[#A19A96]">
              {periodFull} itibarıyla son {detail.trailingSeries.length} ayın aylık enflasyon
              kıyaslaması (rapor ayı dış çerçeveyle vurgulanmıştır).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#CDC6C1]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-[#FDF5F1] bg-[#B497FF]" />
              hütüfe ({periodShort})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#F56665]" />
              Web TÜFE
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-[#F5B971]" />
              TÜİK Resmi
            </span>
          </div>
        </div>

        <div className="h-[235px] w-full sm:h-[265px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={detail.trailingSeries}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#2E2824" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10.5, fill: '#A19A96' }}
                tickLine={false}
                axisLine={{ stroke: '#352F2C' }}
              />
              <YAxis
                tick={{ fontSize: 10.5, fill: '#A19A96' }}
                tickLine={false}
                axisLine={false}
                domain={MOM_Y_DOMAIN}
                tickFormatter={(v) => formatAxisPct(Number(v))}
                width={46}
              />
              <ReferenceLine y={0} stroke="var(--series-ref-line, #544E4B)" />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload;
                  return (
                    <div className="rounded-lg border border-[#3D3632] bg-[#16120E]/95 px-3 py-2 text-[11.5px] shadow-xl tabular-nums">
                      <p className="font-data text-[10.5px] uppercase text-[#A19A96]">
                        {formatPeriodFull(getPreviousPeriod(pt.period))} →{' '}
                        {formatPeriodFull(pt.period)}
                      </p>
                      <div className="mt-1 space-y-0.5 font-data">
                        <p className="flex justify-between gap-4">
                          <span className="text-[#B497FF]">hütüfe:</span>
                          <strong className="text-[#FDF5F1]">{formatPct(pt.mom, 2, true)}</strong>
                        </p>
                        {pt.webtufeMoM !== null && (
                          <p className="flex justify-between gap-4">
                            <span className="text-[#F56665]">Web TÜFE:</span>
                            <strong className="text-[#FDF5F1]">
                              {formatPct(pt.webtufeMoM, 2, true)}
                            </strong>
                          </p>
                        )}
                        {pt.tuikMoM !== null && (
                          <p className="flex justify-between gap-4">
                            <span className="text-[#F5B971]">TÜİK:</span>
                            <strong className="text-[#FDF5F1]">
                              {formatPct(pt.tuikMoM, 2, true)}
                            </strong>
                          </p>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="mom" name="hütüfe Aylık (%)" radius={[3, 3, 0, 0]} maxBarSize={28}>
                {detail.trailingSeries.map((entry) => {
                  const isTarget = entry.period === detail.period;
                  const isNeg = (entry.mom ?? 0) < 0;
                  const fill = isNeg
                    ? 'var(--series-neg, #34D399)'
                    : isTarget
                    ? 'var(--series-hu, #B497FF)'
                    : 'var(--series-normal-bar, rgba(155, 114, 255, 0.48))';
                  return (
                    <Cell
                      key={entry.period}
                      fill={fill}
                      stroke={isTarget ? 'var(--series-latest-stroke, #FDF5F1)' : 'none'}
                      strokeWidth={isTarget ? 1.75 : 0}
                    />
                  );
                })}
              </Bar>
              <Line
                type="monotone"
                dataKey="webtufeMoM"
                name="Web TÜFE Aylık (%)"
                stroke="var(--series-wt, #F56665)"
                strokeWidth={2.2}
                dot={{ r: 2.5, fill: 'var(--series-wt, #F56665)' }}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="tuikMoM"
                name="TÜİK Resmi Aylık (%)"
                stroke="var(--series-tuik, #F5B971)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 2.5, fill: 'var(--series-tuik, #F5B971)' }}
                connectNulls
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 9-Group Breakdown Table */}
      <section className="zen-card print-avoid-break mt-6 overflow-hidden rounded-xl">
        <div className="border-b border-[#2E2824] px-4 py-3.5 sm:px-6">
          <h2 className="text-[14.5px] font-semibold text-[#FDF5F1] sm:text-[15.5px]">
            Ana Harcama Gruplarına Göre {periodFull} Tablosu
          </h2>
          <p className="mt-0.5 text-[12px] text-[#A19A96]">
            Gruplar aylık enflasyona puan katkısına göre sıralanmıştır. Aylık ve yıllık puan
            katkıları toplamı genel manşet değişimine eşittir.
          </p>
        </div>

        <div className="chart-scroll overflow-x-auto">
          <table className="w-full min-w-[640px] text-left font-data text-[12px] tabular-nums">
            <thead>
              <tr className="border-b border-[#2E2824] bg-[#1A1512] text-[10.5px] uppercase tracking-[0.05em] text-[#A19A96]">
                <th className="px-4 py-2.5 font-medium sm:px-5">Harcama Grubu</th>
                <th className="px-3 py-2.5 text-right font-medium">Ağırlık</th>
                <th className="px-3 py-2.5 text-right font-medium">Endeks</th>
                <th className="px-3 py-2.5 text-right font-medium">Aylık (%)</th>
                <th className="px-3 py-2.5 text-right font-medium">Aylık Katkı</th>
                <th className="px-3 py-2.5 text-right font-medium">Yıllık (%)</th>
                <th className="px-4 py-2.5 text-right font-medium sm:px-5">Yıllık Katkı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292320]">
              {groupsByContribution.map((g) => (
                <tr key={g.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5 font-sans sm:px-5">
                    <span className="inline-flex items-center gap-2 font-medium text-[#EFE9E4]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: groupCssColor(g.id, g.color) }}
                        aria-hidden="true"
                      />
                      <span className="font-data text-[11px] text-[#A19A96]">{g.code}</span>
                      <span>{g.name}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#CDC6C1]">
                    %{formatNumber(g.weight, 2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#CDC6C1]">
                    {formatNumber(g.index, 2)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-semibold ${
                      (g.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                    }`}
                  >
                    {formatPct(g.mom, 2, true)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right ${
                      (g.momContrib ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                    }`}
                  >
                    {formatPoints(g.momContrib, 2, true)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-semibold ${
                      (g.yoy ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#B497FF]'
                    }`}
                  >
                    {formatPct(g.yoy, 2)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right sm:px-5 ${
                      (g.yoyContrib ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                    }`}
                  >
                    {formatPoints(g.yoyContrib, 2, true)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#352F2C] bg-[#1A1512] font-semibold text-[#FDF5F1]">
                <td className="px-4 py-3 font-sans sm:px-5">hütüfe Genel Endeks</td>
                <td className="px-3 py-3 text-right">%100,00</td>
                <td className="px-3 py-3 text-right">{formatNumber(detail.index, 2)}</td>
                <td
                  className={`px-3 py-3 text-right ${
                    (detail.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#FDF5F1]'
                  }`}
                >
                  {formatPct(detail.mom, 2, true)}
                </td>
                <td className="px-3 py-3 text-right">
                  {formatPoints(totalMoMContrib, 2, true)}
                </td>
                <td className="px-3 py-3 text-right text-[#B497FF]">
                  {formatPct(detail.yoy, 2)}
                </td>
                <td className="px-4 py-3 text-right sm:px-5">
                  {formatPoints(totalYoYContrib, 2, true)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Top Rising & Falling Subgroups */}
      {(detail.topRisingSubgroups.length > 0 || detail.topFallingSubgroups.length > 0) && (
        <section className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="zen-card print-avoid-break overflow-hidden rounded-xl">
            <div className="zen-panel-bar flex items-center justify-between gap-2 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#F56665]">
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                En Çok Artan Alt Gruplar
              </span>
              <span className="font-data text-[10.5px] text-[#A19A96]">{periodShort} aylık</span>
            </div>
            <div className="divide-y divide-[#292320]">
              {detail.topRisingSubgroups.length === 0 ? (
                <p className="px-4 py-5 text-[12.5px] text-[#A19A96]">
                  Bu dönemde pozitif aylık değişim kaydeden alt grup bulunmuyor.
                </p>
              ) : (
                detail.topRisingSubgroups.map((sg) => (
                  <div
                    key={sg.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#EFE9E4]">{sg.shortName}</p>
                      <p className="font-data text-[10.5px] text-[#A19A96]">
                        {sg.code} · {sg.groupShortName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right font-data tabular-nums">
                      <span className="block font-semibold text-[#F56665]">
                        {formatPct(sg.mom, 2, true)}
                      </span>
                      <span className="block text-[10.5px] text-[#A19A96]">
                        Yıl: {formatPct(sg.yoy, 1)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="zen-card print-avoid-break overflow-hidden rounded-xl">
            <div className="zen-panel-bar flex items-center justify-between gap-2 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 font-data text-[11px] font-medium uppercase tracking-[0.06em] text-[#34D399]">
                <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                En Düşük / Gerileyen Alt Gruplar
              </span>
              <span className="font-data text-[10.5px] text-[#A19A96]">{periodShort} aylık</span>
            </div>
            <div className="divide-y divide-[#292320]">
              {detail.topFallingSubgroups.map((sg) => (
                <div
                  key={sg.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#EFE9E4]">{sg.shortName}</p>
                    <p className="font-data text-[10.5px] text-[#A19A96]">
                      {sg.code} · {sg.groupShortName}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-data tabular-nums">
                    <span
                      className={`block font-semibold ${
                        (sg.mom ?? 0) < 0 ? 'text-[#34D399]' : 'text-[#CDC6C1]'
                      }`}
                    >
                      {formatPct(sg.mom, 2, true)}
                    </span>
                    <span className="block text-[10.5px] text-[#A19A96]">
                      Yıl: {formatPct(sg.yoy, 1)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Bulletin Footnote */}
      <footer className="mt-6 rounded-xl border border-[#2E2824] bg-[#16120F] px-4 py-3.5 text-[11.5px] leading-relaxed text-[#A19A96] sm:px-5">
        <p>
          <strong className="font-medium text-[#CDC6C1]">Yöntem &amp; Kaynak Notu:</strong> Bu
          bülten, Hacettepe SKSDB yurt/yemekhane tarifeleri, EGO/UKOME ulaşım tarifeleri, Ankara
          piyasa gözlemleri ve Web TÜFE serilerinden üretilen Oca 2025 = 100 bazlı Laspeyres
          endeksi ({profileName}) kullanılarak dinamik olarak derlenmiştir. Kalıcı bağlantı:{' '}
          <span className="font-data text-[#CDC6C1]">
            https://hutufe.hasdemir.me/rapor/{detail.period}
          </span>
          .{' '}
          <a
            href="/referanslar"
            onClick={(e) => handleLink(e, onNavigateReferences)}
            className="no-print text-[#B497FF] underline decoration-[#B497FF]/40 underline-offset-4 hover:text-[#D4C2FF]"
          >
            Kaynakça &amp; Metodoloji
          </a>
        </p>
      </footer>
    </article>
  );
}
