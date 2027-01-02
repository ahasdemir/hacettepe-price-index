import { useMemo } from 'react';
import {
  ACADEMIC_CALIBRATION_META,
  ACADEMIC_REFERENCES,
  SOFTWARE_DATASET_CITATION,
} from '../data/academicCalibration';
import {
  COVERED_TUIK_WEIGHT_TOTAL,
  EXCLUDED_TUIK_GROUPS,
  computeIndexReport,
} from '../data/indexEngine';
import { sliceIndexReportAtPeriod } from '../data/monthlyReport';
import type { ExpenditureSubgroup, GroupId, IndexReport, WeightProfileId } from '../types';
import {
  formatAxisNumber,
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  getPreviousPeriod,
} from '../utils/format';
import {
  PrintHorizontalBarChart,
  PrintMonthlyBarChart,
  PrintMultiLineChart,
  type PrintLineSeries,
} from './EditorialPrintCharts';

export interface EditorialPrintReportProps {
  primaryReport: IndexReport;
  activeProfile: WeightProfileId;
  /** Optional YYYY-MM period to render a point-in-time historical editorial bulletin */
  asOfPeriod?: string | null;
  /** When true, renders visibly on screen inside the standalone /rapor/:period/pdf viewer */
  standalone?: boolean;
}

// Aligned with the main page's canonical COICOP & series palette, tuned for crisp white-paper contrast
const PRINT_HU_PRIMARY = '#7C4FE8';
const PRINT_HU_BAR = '#9B72FF';
const PRINT_HU_TUIK_PROFILE = '#64748B';
const PRINT_WEBTUFE = '#E55353';
const PRINT_TUIK_OFFICIAL = '#D98A2B';

const PRINT_GROUP_INK: Record<GroupId, string> = {
  gida: '#7C4FE8',
  ulastirma: '#D98A2B',
  barinma: '#0D9488',
  yemekhane_kafe: '#E55353',
  giyim: '#0284C7',
  spor_kultur: '#C026D3',
  bilgi_iletisim: '#10B981',
  alkol_tutun: '#EA580C',
  egitim_kampus: '#78716C',
};

const GROUP_DASH_PATTERNS: Partial<Record<GroupId, string>> = {
  bilgi_iletisim: '5 2.5',
  alkol_tutun: '3.5 2.5',
  spor_kultur: '7 2.5 2 2.5',
  giyim: '2 2.5',
  egitim_kampus: '5 2 1.5 2',
};

const ORIGIN_LABEL: Record<ExpenditureSubgroup['dataOrigin'], string> = {
  hacettepe: 'Hacettepe',
  ankara_resmi: 'Ankara Resmi',
  webtufe: 'Web TÜFE',
  mixed: 'Karma',
};

function formatSignedDelta(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return formatPoints(val, digits);
}

export function EditorialPrintReport({
  primaryReport: rawPrimaryReport,
  activeProfile,
  asOfPeriod,
  standalone = false,
}: EditorialPrintReportProps) {
  const { primaryReport, studentReport, tuikReport } = useMemo(() => {
    const effectivePeriod = asOfPeriod || rawPrimaryReport.latestPeriod;
    const slicedPrimary = sliceIndexReportAtPeriod(rawPrimaryReport, effectivePeriod);
    const alternateProfile: WeightProfileId =
      activeProfile === 'student_budget' ? 'tuik_2026' : 'student_budget';
    const alternate = sliceIndexReportAtPeriod(
      computeIndexReport(alternateProfile),
      effectivePeriod
    );
    return activeProfile === 'student_budget'
      ? { primaryReport: slicedPrimary, studentReport: slicedPrimary, tuikReport: alternate }
      : { primaryReport: slicedPrimary, studentReport: alternate, tuikReport: slicedPrimary };
  }, [rawPrimaryReport, activeProfile, asOfPeriod]);

  const latestPeriodFull = formatPeriodFull(primaryReport.latestPeriod);
  const latestPeriodShort = formatPeriodShort(primaryReport.latestPeriod);
  const prevMonthShort = formatPeriodShort(getPreviousPeriod(primaryReport.latestPeriod));
  const prevYearShort = formatPeriodShort(primaryReport.previousYearPeriod);
  const activeProfileLabel =
    activeProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026 Normalize';

  const latestStudent = studentReport.latestHeadline;
  const latestTuikProfile = tuikReport.latestHeadline;
  const latestPrimary = primaryReport.latestHeadline;

  const latestWtPoint = useMemo(
    () =>
      [...primaryReport.headlineSeries]
        .reverse()
        .find((pt) => pt.webtufeIndex2025 !== null) ?? null,
    [primaryReport.headlineSeries]
  );

  const latestOfficialTuikPoint = useMemo(
    () =>
      [...primaryReport.headlineSeries]
        .reverse()
        .find((pt) => pt.tuikIndex2025 !== null || pt.tuikYoY !== null) ?? null,
    [primaryReport.headlineSeries]
  );

  const webTufeYoY = primaryReport.latestWebTufeYoY;
  const latestWtMoM = latestPrimary.webtufeMoM ?? primaryReport.latestWebTufeMoM;
  const spreadVsWebTufe =
    latestPrimary.yoy !== null && webTufeYoY !== null
      ? latestPrimary.yoy - webTufeYoY
      : null;
  const profileSpreadYoY =
    latestStudent.yoy !== null && latestTuikProfile.yoy !== null
      ? latestStudent.yoy - latestTuikProfile.yoy
      : null;

  // Map TÜİK 2026 profile subgroup weights & contributions by subgroup id for side-by-side table
  const tuikSubgroupMap = useMemo(() => {
    const map = new Map<string, ExpenditureSubgroup>();
    for (const sg of tuikReport.allSubgroups) {
      map.set(sg.id, sg);
    }
    return map;
  }, [tuikReport.allSubgroups]);

  const studentSubgroupMap = useMemo(() => {
    const map = new Map<string, ExpenditureSubgroup>();
    for (const sg of studentReport.allSubgroups) {
      map.set(sg.id, sg);
    }
    return map;
  }, [studentReport.allSubgroups]);

  // Chart 1: Headline cumulative comparison (4 series)
  const headlineLabels = useMemo(
    () => studentReport.headlineSeries.map((pt) => pt.label),
    [studentReport.headlineSeries]
  );

  const headlineLineSeries = useMemo<PrintLineSeries[]>(() => {
    const tuikByPeriod = new Map(tuikReport.headlineSeries.map((pt) => [pt.period, pt]));
    return [
      {
        id: 'hu_student',
        label: 'hütüfe (Öğrenci)',
        color: PRINT_HU_PRIMARY,
        strokeWidth: activeProfile === 'student_budget' ? 2.3 : 1.7,
        values: studentReport.headlineSeries.map((pt) => pt.index),
      },
      {
        id: 'hu_tuik',
        label: 'hütüfe (TÜİK 2026)',
        color: PRINT_HU_TUIK_PROFILE,
        strokeWidth: activeProfile === 'tuik_2026' ? 2.3 : 1.6,
        dashArray: activeProfile === 'tuik_2026' ? undefined : '5 2.5',
        values: studentReport.headlineSeries.map(
          (pt) => tuikByPeriod.get(pt.period)?.index ?? null
        ),
      },
      {
        id: 'webtufe',
        label: 'Web TÜFE',
        color: PRINT_WEBTUFE,
        strokeWidth: 1.65,
        values: studentReport.headlineSeries.map((pt) => pt.webtufeIndex2025),
      },
      {
        id: 'tuik_official',
        label: 'Resmi TÜİK',
        color: PRINT_TUIK_OFFICIAL,
        strokeWidth: 1.5,
        dashArray: '3.5 2.5',
        values: studentReport.headlineSeries.map((pt) => pt.tuikIndex2025),
      },
    ];
  }, [studentReport.headlineSeries, tuikReport.headlineSeries, activeProfile]);

  // Chart 2: Monthly inflation bars (active profile + Web TÜFE & TÜİK MoM overlays, matching main page)
  const monthlyBarData = useMemo(
    () =>
      primaryReport.headlineSeries
        .filter((pt) => pt.mom !== null)
        .map((pt) => ({
          label: pt.label,
          value: pt.mom as number,
          overlay: pt.webtufeMoM,
          secondaryOverlay: pt.tuikMoM,
        })),
    [primaryReport.headlineSeries]
  );

  // Page 2: Group YoY ranking & side-by-side contribution bars
  const groupYoYRows = useMemo(
    () =>
      [...primaryReport.groups]
        .sort((a, b) => (b.latestYoY ?? -999) - (a.latestYoY ?? -999))
        .map((g) => ({
          id: g.id,
          label: g.shortName,
          value: g.latestYoY ?? 0,
          color: PRINT_GROUP_INK[g.id],
        })),
    [primaryReport.groups]
  );

  const groupContributionRows = useMemo(
    () =>
      [...studentReport.groups]
        .sort(
          (a, b) =>
            (latestStudent.groupYoYContrib[b.id] ?? -999) -
            (latestStudent.groupYoYContrib[a.id] ?? -999)
        )
        .map((g) => ({
          id: g.id,
          label: g.shortName,
          value: latestStudent.groupYoYContrib[g.id] ?? 0,
          color: PRINT_HU_PRIMARY,
          secondaryValue: latestTuikProfile.groupYoYContrib[g.id] ?? 0,
          secondaryColor: PRINT_HU_TUIK_PROFILE,
        })),
    [studentReport.groups, latestStudent.groupYoYContrib, latestTuikProfile.groupYoYContrib]
  );

  // Chart 4: All 9 groups index trajectory (2025-01 = 100)
  const allGroupLineSeries = useMemo<PrintLineSeries[]>(
    () =>
      primaryReport.groups.map((g) => ({
        id: g.id,
        label: g.shortName,
        color: PRINT_GROUP_INK[g.id],
        strokeWidth:
          g.id === 'barinma' ||
          g.id === 'gida' ||
          g.id === 'yemekhane_kafe' ||
          g.id === 'ulastirma'
            ? 1.85
            : 1.3,
        dashArray: GROUP_DASH_PATTERNS[g.id],
        values: primaryReport.headlineSeries.map(
          (pt) => g.monthlyIndex[pt.period] ?? pt.groupIndices[g.id] ?? null
        ),
      })),
    [primaryReport.groups, primaryReport.headlineSeries]
  );

  // Page 3: Food & Web TÜFE section data
  const foodGroup = primaryReport.groups.find((g) => g.id === 'gida') ?? null;
  const diningGroup = primaryReport.groups.find((g) => g.id === 'yemekhane_kafe') ?? null;
  const foodMonthlyData = useMemo(
    () =>
      primaryReport.headlineSeries
        .filter((pt) => pt.period >= '2025-02' && pt.webtufeFoodMoM !== null)
        .map((pt) => ({
          label: pt.label,
          value: pt.webtufeFoodMoM as number,
        })),
    [primaryReport.headlineSeries]
  );

  const campusFoodSubgroups = useMemo(() => {
    const rows: Array<{
      subgroup: ExpenditureSubgroup;
      groupShortName: string;
      groupId: GroupId;
    }> = [];
    if (diningGroup) {
      for (const sg of diningGroup.subgroups) {
        rows.push({ subgroup: sg, groupShortName: diningGroup.shortName, groupId: diningGroup.id });
      }
    }
    if (foodGroup) {
      for (const sg of foodGroup.subgroups) {
        rows.push({ subgroup: sg, groupShortName: foodGroup.shortName, groupId: foodGroup.id });
      }
    }
    return rows;
  }, [diningGroup, foodGroup]);

  // Page 4: Top 5 & Bottom 5 subgroups by YoY
  const rankedSubgroups = useMemo(() => {
    const withYoY = primaryReport.allSubgroups.filter((sg) => sg.latestYoY !== null);
    const sortedDesc = [...withYoY].sort((a, b) => (b.latestYoY ?? 0) - (a.latestYoY ?? 0));
    const top5 = sortedDesc.slice(0, 5);
    const bottom5 = [...sortedDesc].reverse().slice(0, 5);
    return { top5, bottom5 };
  }, [primaryReport.allSubgroups]);

  // Page 5: Monthly time series rows (joined student + tuik 2026 + benchmarks)
  const monthlyTableRows = useMemo(() => {
    const tuikByPeriod = new Map(tuikReport.headlineSeries.map((pt) => [pt.period, pt]));
    return studentReport.headlineSeries.map((pt) => ({
      period: pt.period,
      label: pt.label,
      studentIndex: pt.index,
      studentMoM: pt.mom,
      studentYoY: pt.yoy,
      tuikProfileIndex: tuikByPeriod.get(pt.period)?.index ?? null,
      tuikProfileMoM: tuikByPeriod.get(pt.period)?.mom ?? null,
      tuikProfileYoY: tuikByPeriod.get(pt.period)?.yoy ?? null,
      webtufeIndex: pt.webtufeIndex2025,
      webtufeYoY: pt.webtufeYoY,
      tuikOfficialIndex: pt.tuikIndex2025,
      tuikOfficialYoY: pt.tuikYoY,
    }));
  }, [studentReport.headlineSeries, tuikReport.headlineSeries]);

  const keyReferences = useMemo(
    () =>
      ACADEMIC_REFERENCES.filter((ref) =>
        ['cengiz-saruc-2023', 'webtufe-kaya-2026', 'tuik-2026'].includes(ref.id)
      ),
    []
  );

  // Split Web TÜFE food subgroups cleanly into 2 side-by-side columns
  const foodSubgroupMid = Math.ceil(primaryReport.latestFoodSubgroups.length / 2);
  const foodSubgroupsLeft = primaryReport.latestFoodSubgroups.slice(0, foodSubgroupMid);
  const foodSubgroupsRight = primaryReport.latestFoodSubgroups.slice(foodSubgroupMid);

  const studentQuality = studentReport.dataQuality;
  const tuikQuality = tuikReport.dataQuality;

  return (
    <article
      id="editorial-print-report"
      data-editorial-standalone={standalone ? 'true' : undefined}
      aria-label={`hütüfe Editoryal Enflasyon Bülteni — ${latestPeriodFull}`}
      className={standalone ? 'editorial-report editorial-report-standalone' : 'editorial-report'}
    >
      {/* ================================================================
          SECTION 1 (PAGE 1): MASTHEAD, EXECUTIVE SUMMARY & HEADLINE CHARTS
         ================================================================ */}
      <section className="editorial-section editorial-page-first">
        {/* Top Institutional Masthead */}
        <header className="editorial-masthead">
          <div className="editorial-masthead-top">
            <div className="editorial-masthead-identity">
              <div className="editorial-brand-row">
                <span className="editorial-brand">
                  hü<span className="editorial-brand-accent">tüfe</span>
                </span>
                <span className="editorial-masthead-tag">
                  HACETTEPE ÖĞRENCİ FİYAT ENDEKSİ · AYLIK ENFLASYON BÜLTENİ
                </span>
              </div>
              <p className="editorial-masthead-meta">
                Ortak Baz: Oca 2025 = 100 ({primaryReport.displayMonthCount} ay) · Kapsam:{' '}
                {primaryReport.groups.length}/{ACADEMIC_CALIBRATION_META.totalCoicopGroupCount}{' '}
                COICOP-2018 Bölümü (%
                {formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)} TÜİK ·{' '}
                {primaryReport.totalSubgroupCount} alt grup) · Aktif Profil: {activeProfileLabel}
              </p>
            </div>
            <div className="editorial-issue-box">
              <div className="editorial-issue-period">
                <span className="editorial-issue-kicker">BÜLTEN DÖNEMİ</span>
                <span className="editorial-issue-month">
                  {latestPeriodFull.toLocaleUpperCase('tr-TR')}
                </span>
              </div>
              <div className="editorial-issue-meta">
                <span className="editorial-issue-updated">
                  Güncelleme: {formatDateTR(primaryReport.lastDataUpdated)}
                </span>
                <span className="editorial-issue-sep" aria-hidden="true">
                  ·
                </span>
                <span
                  className={
                    primaryReport.dataQuality.isPreliminary
                      ? 'editorial-issue-status editorial-issue-status-prelim'
                      : 'editorial-issue-status editorial-issue-status-final'
                  }
                >
                  {primaryReport.dataQuality.isPreliminary ? 'Öncü veri' : 'Kesinleşmiş'}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Executive Headline & Analytical Lead */}
        <div className="editorial-lead-block">
          <h1 className="editorial-h1">
            {latestPrimary.yoy !== null
              ? `Hacettepe’de öğrenci enflasyonu ${latestPeriodFull} döneminde yıllık ${formatPct(
                  latestPrimary.yoy,
                  2
                )} oldu.`
              : `Hacettepe Öğrenci Fiyat Endeksi — ${latestPeriodFull} Bülteni`}
          </h1>
          <p className="editorial-lead">
            Aktif <strong>{activeProfileLabel}</strong> ağırlıklarıyla aylık değişim{' '}
            <strong className="tabular-nums">{formatPct(latestPrimary.mom, 2, true)}</strong>, Oca
            2025 = 100 tabanlı kümülatif artış ise{' '}
            <strong className="tabular-nums">
              {formatPct(primaryReport.cumulativeChange, 2, true)}
            </strong>{' '}
            (endeks <strong className="tabular-nums">{formatNumber(primaryReport.latestIndex, 1)}</strong>
            ) olarak gerçekleşti.
            {spreadVsWebTufe !== null && (
              <>
                {' '}
                Yıllık oran, Türkiye geneli Web TÜFE göstergesinin{' '}
                <strong className="tabular-nums">
                  {formatNumber(Math.abs(spreadVsWebTufe), 2)} puan{' '}
                  {spreadVsWebTufe >= 0 ? 'üzerinde' : 'altında'}
                </strong>
                .
              </>
            )}
            {profileSpreadYoY !== null && (
              <>
                {' '}
                Aynı fiyat serileri TÜİK 2026 sepet ağırlıklarıyla tartıldığında yıllık enflasyon{' '}
                <strong className="tabular-nums">{formatPct(latestTuikProfile.yoy, 2)}</strong>{' '}
                olurken Öğrenci Sepeti ile arasındaki ağırlık kaynaklı makas{' '}
                <strong className="tabular-nums">{formatSignedDelta(profileSpreadYoY, 2)}</strong>{' '}
                düzeyinde.
              </>
            )}
          </p>
        </div>

        {/* 4-Cell Executive KPI Strip */}
        <div className="editorial-kpi-grid">
          <div className="editorial-kpi-card editorial-kpi-primary">
            <div className="editorial-kpi-label">Yıllık Enflasyon ({activeProfileLabel})</div>
            <div className="editorial-kpi-value tabular-nums">
              {formatPct(latestPrimary.yoy, 2)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              {prevYearShort} → {latestPeriodShort} ·{' '}
              {activeProfile === 'student_budget'
                ? `TÜİK 26 Profili: ${formatPct(latestTuikProfile.yoy, 2)}`
                : `Öğrenci Profili: ${formatPct(latestStudent.yoy, 2)}`}
            </div>
          </div>

          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">Aylık Enflasyon</div>
            <div
              className={`editorial-kpi-value tabular-nums ${
                (latestPrimary.mom ?? 0) < 0 ? 'editorial-ink-neg' : ''
              }`}
            >
              {formatPct(latestPrimary.mom, 2, true)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              {prevMonthShort} → {latestPeriodShort} · Web TÜFE:{' '}
              {formatPct(latestWtMoM, 2, true)}
            </div>
          </div>

          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">Kümülatif (Oca 2025 = 100)</div>
            <div className="editorial-kpi-value tabular-nums">
              {formatPct(primaryReport.cumulativeChange, 1, true)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              Endeks: {formatNumber(primaryReport.latestIndex, 1)} ·{' '}
              {primaryReport.displayMonthCount} aylık seri
            </div>
          </div>

          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">Web TÜFE &amp; Sepet Makası</div>
            <div className="editorial-kpi-value editorial-ink-accent tabular-nums">
              {formatSignedDelta(spreadVsWebTufe, 2)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              Web TÜFE: {formatPct(webTufeYoY, 2)} · Öğr. − TÜİK 26:{' '}
              {formatSignedDelta(profileSpreadYoY, 2)}
            </div>
          </div>
        </div>

        {/* Side-by-Side Profile & Benchmark Comparison Strip */}
        <div className="editorial-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Profil ve Referans Endeks Kıyaslaması (Öğrenci Sepeti vs. TÜİK 2026 Norm. · Web TÜFE ·
              Resmi TÜİK)
            </span>
            <span className="editorial-card-note">
              Baz: Oca 2025 = 100 · {latestPeriodShort}
            </span>
          </div>
          <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-compact">
            <thead>
              <tr>
                <th>Gösterge / Ağırlık Profili</th>
                <th className="num">Son Dönem</th>
                <th className="num">Endeks (Oca 25=100)</th>
                <th className="num">Kümülatif</th>
                <th className="num">Aylık</th>
                <th className="num">Yıllık</th>
                <th className="num">Öğrenciye Fark (Yıllık)</th>
              </tr>
            </thead>
            <tbody>
              <tr className={activeProfile === 'student_budget' ? 'editorial-row-highlight' : ''}>
                <td>
                  <span className="editorial-dot" style={{ backgroundColor: PRINT_HU_PRIMARY }} />
                  <strong>hütüfe · Öğrenci Sepeti</strong>
                  {activeProfile === 'student_budget' && (
                    <span className="editorial-pill">Aktif</span>
                  )}
                </td>
                <td className="num">{latestPeriodShort}</td>
                <td className="num">
                  <strong>{formatNumber(studentReport.latestIndex, 2)}</strong>
                </td>
                <td className="num">{formatPct(studentReport.cumulativeChange, 2, true)}</td>
                <td className="num">{formatPct(latestStudent.mom, 2, true)}</td>
                <td className="num">
                  <strong>{formatPct(latestStudent.yoy, 2)}</strong>
                </td>
                <td className="num editorial-muted">Baz (0,00 puan)</td>
              </tr>
              <tr className={activeProfile === 'tuik_2026' ? 'editorial-row-highlight' : ''}>
                <td>
                  <span
                    className="editorial-dot"
                    style={{ backgroundColor: PRINT_HU_TUIK_PROFILE }}
                  />
                  <strong>hütüfe · TÜİK 2026 Normalize</strong>
                  {activeProfile === 'tuik_2026' && <span className="editorial-pill">Aktif</span>}
                </td>
                <td className="num">{latestPeriodShort}</td>
                <td className="num">
                  <strong>{formatNumber(tuikReport.latestIndex, 2)}</strong>
                </td>
                <td className="num">{formatPct(tuikReport.cumulativeChange, 2, true)}</td>
                <td className="num">{formatPct(latestTuikProfile.mom, 2, true)}</td>
                <td className="num">
                  <strong>{formatPct(latestTuikProfile.yoy, 2)}</strong>
                </td>
                <td className="num">
                  {latestTuikProfile.yoy !== null && latestStudent.yoy !== null
                    ? formatSignedDelta(latestTuikProfile.yoy - latestStudent.yoy, 2)
                    : '—'}
                </td>
              </tr>
              <tr>
                <td>
                  <span className="editorial-dot" style={{ backgroundColor: PRINT_WEBTUFE }} />
                  Web TÜFE (Türkiye Geneli)
                </td>
                <td className="num">
                  {formatPeriodShort(primaryReport.latestWebTufePeriod)}
                  {primaryReport.latestWebTufeIsPrelim ? ' (öncü)' : ''}
                </td>
                <td className="num">
                  {latestWtPoint?.webtufeIndex2025 !== null &&
                  latestWtPoint?.webtufeIndex2025 !== undefined
                    ? formatNumber(latestWtPoint.webtufeIndex2025, 2)
                    : '—'}
                </td>
                <td className="num">
                  {latestWtPoint?.webtufeIndex2025 !== null &&
                  latestWtPoint?.webtufeIndex2025 !== undefined
                    ? formatPct(latestWtPoint.webtufeIndex2025 - 100, 2, true)
                    : '—'}
                </td>
                <td className="num">{formatPct(primaryReport.latestWebTufeMoM, 2, true)}</td>
                <td className="num">{formatPct(primaryReport.latestWebTufeYoY, 2)}</td>
                <td className="num">
                  {primaryReport.latestWebTufeYoY !== null && latestStudent.yoy !== null
                    ? formatSignedDelta(primaryReport.latestWebTufeYoY - latestStudent.yoy, 2)
                    : '—'}
                </td>
              </tr>
              <tr>
                <td>
                  <span
                    className="editorial-dot"
                    style={{ backgroundColor: PRINT_TUIK_OFFICIAL }}
                  />
                  Resmi TÜİK TÜFE (13 Bölüm)
                </td>
                <td className="num">{latestOfficialTuikPoint?.label ?? '—'}</td>
                <td className="num">
                  {latestOfficialTuikPoint?.tuikIndex2025 !== null &&
                  latestOfficialTuikPoint?.tuikIndex2025 !== undefined
                    ? formatNumber(latestOfficialTuikPoint.tuikIndex2025, 2)
                    : '—'}
                </td>
                <td className="num">
                  {latestOfficialTuikPoint?.tuikIndex2025 !== null &&
                  latestOfficialTuikPoint?.tuikIndex2025 !== undefined
                    ? formatPct(latestOfficialTuikPoint.tuikIndex2025 - 100, 2, true)
                    : '—'}
                </td>
                <td className="num">{formatPct(latestOfficialTuikPoint?.tuikMoM, 2, true)}</td>
                <td className="num">{formatPct(latestOfficialTuikPoint?.tuikYoY, 2)}</td>
                <td className="num">
                  {latestOfficialTuikPoint?.tuikYoY !== null &&
                  latestOfficialTuikPoint?.tuikYoY !== undefined &&
                  latestStudent.yoy !== null
                    ? formatSignedDelta(latestOfficialTuikPoint.tuikYoY - latestStudent.yoy, 2)
                    : '—'}
                </td>
              </tr>
            </tbody>
          </table>
          </div>
        </div>

        {/* Campus Highlights (2x2) */}
        <div className="editorial-highlights-grid">
          {primaryReport.headlineHighlights.map((hl) => {
            const ink = PRINT_GROUP_INK[hl.groupId];
            return (
              <div key={hl.id} className="editorial-highlight-card">
                <div className="editorial-highlight-top">
                  <span className="editorial-highlight-kicker">
                    <span className="editorial-dot" style={{ backgroundColor: ink }} />
                    {hl.kicker}
                  </span>
                  <span className="editorial-highlight-metric tabular-nums" style={{ color: ink }}>
                    {hl.metric}
                  </span>
                </div>
                <div className="editorial-highlight-title">{hl.title}</div>
                <div className="editorial-highlight-detail">{hl.detail}</div>
              </div>
            );
          })}
        </div>

        {/* Chart 1: Headline Cumulative Index (4 series) */}
        <div className="editorial-card editorial-chart-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Grafik 1 · Manşet Endeks Seyri (Oca 2025 = 100, Tüm Gösterim Penceresi)
            </span>
            <div className="editorial-legend">
              {headlineLineSeries.map((s) => (
                <span key={s.id} className="editorial-legend-item">
                  <span
                    className="editorial-legend-swatch"
                    style={{
                      borderTopColor: s.color,
                      borderTopStyle: s.dashArray ? 'dashed' : 'solid',
                    }}
                  />
                  {s.label}
                </span>
              ))}
            </div>
          </div>
          <div className="editorial-chart-body">
            <PrintMultiLineChart
              series={headlineLineSeries}
              labels={headlineLabels}
              baseline={100}
              yAxisFormatter={(v) => formatAxisNumber(v, 0)}
              endValueFormatter={(v) => formatNumber(v, 1)}
              height={162}
              ariaLabel="Manşet endeks seyri: hütüfe Öğrenci, hütüfe TÜİK 2026, Web TÜFE ve Resmi TÜİK"
            />
          </div>
        </div>

        {/* Chart 2: Monthly Inflation Bars */}
        <div className="editorial-card editorial-chart-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Grafik 2 · Aylık Enflasyon Seyri ({activeProfileLabel} vs. Web TÜFE &amp; TÜİK, %)
            </span>
            <div className="editorial-legend">
              <span className="editorial-legend-item">
                <span
                  className="editorial-legend-box"
                  style={{ backgroundColor: PRINT_HU_PRIMARY }}
                />
                hütüfe Aylık (%)
              </span>
              <span className="editorial-legend-item">
                <span
                  className="editorial-legend-swatch"
                  style={{ borderTopColor: PRINT_WEBTUFE, borderTopStyle: 'solid' }}
                />
                Web TÜFE Aylık (%)
              </span>
              <span className="editorial-legend-item">
                <span
                  className="editorial-legend-swatch"
                  style={{ borderTopColor: PRINT_TUIK_OFFICIAL, borderTopStyle: 'dashed' }}
                />
                Resmi TÜİK (%)
              </span>
            </div>
          </div>
          <div className="editorial-chart-body">
            <PrintMonthlyBarChart
              data={monthlyBarData}
              barColor={PRINT_HU_BAR}
              latestBarColor={PRINT_HU_PRIMARY}
              overlayColor={PRINT_WEBTUFE}
              secondaryOverlayColor={PRINT_TUIK_OFFICIAL}
              height={128}
              ariaLabel="Aylık manşet enflasyon çubuk grafiği"
            />
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 2 (PAGE 2): COICOP EXPENDITURE GROUPS & CONTRIBUTIONS
         ================================================================ */}
      <section className="editorial-section editorial-page-break">
        <div className="editorial-sec-head">
          <p className="editorial-sec-kicker">02 · HARCAMA GRUPLARI VE MANŞET KATKISI</p>
          <h2 className="editorial-h2">
            9 COICOP-2018 Ana Grubu: Öğrenci Sepeti ve TÜİK 2026 Yan Yana Analizi
          </h2>
          <p className="editorial-sec-desc">
            Aşağıdaki tablo ve grafikler aynı Hacettepe fiyat serilerinin Öğrenci Sepeti ve
            normalize edilmiş TÜİK 2026 ağırlıkları altında manşet enflasyona ne kadar puan katkı
            verdiğini birlikte gösterir.
          </p>
        </div>

        {/* Table 1: 9 COICOP Groups Side-by-Side */}
        <div className="editorial-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Tablo 1 · Ana Harcama Grupları Ağırlık, Enflasyon ve Manşete Katkı Tablosu (
              {latestPeriodShort})
            </span>
            <span className="editorial-card-note">9/13 COICOP-2018 · Baz: Oca 2025 = 100</span>
          </div>
          <div className="editorial-table-scroll">
            <table className="editorial-table">
            <thead>
              <tr>
                <th>COICOP &amp; Harcama Grubu</th>
                <th className="num">Öğr. Ağ.</th>
                <th className="num">TÜİK 26 Norm.</th>
                <th className="num">TÜİK Orij.</th>
                <th className="num">Endeks</th>
                <th className="num">Aylık</th>
                <th className="num">Yıllık</th>
                <th className="num">Öğr. Katkı</th>
                <th className="num">TÜİK 26 Katkı</th>
              </tr>
            </thead>
            <tbody>
              {studentReport.groups.map((g) => {
                const studentContrib = latestStudent.groupYoYContrib[g.id];
                const tuikContrib = latestTuikProfile.groupYoYContrib[g.id];
                return (
                  <tr key={g.id}>
                    <td>
                      <div className="editorial-group-cell">
                        <span
                          className="editorial-dot"
                          style={{ backgroundColor: PRINT_GROUP_INK[g.id] }}
                        />
                        <div>
                          <strong>
                            {g.code} · {g.shortName}
                          </strong>
                          <div className="editorial-cell-sub">
                            {g.tuikGroupName} ({g.subgroups.length} alt grup)
                          </div>
                        </div>
                      </div>
                    </td>
                    <td
                      className={`num ${
                        activeProfile === 'student_budget' ? 'editorial-col-active' : ''
                      }`}
                    >
                      %{formatNumber(g.studentBudgetWeight, 2)}
                    </td>
                    <td
                      className={`num ${
                        activeProfile === 'tuik_2026' ? 'editorial-col-active' : ''
                      }`}
                    >
                      %{formatNumber(g.tuik2026NormalizedWeight, 2)}
                    </td>
                    <td className="num editorial-muted">
                      %{formatNumber(g.tuik2026OriginalWeight, 2)}
                    </td>
                    <td className="num">{formatNumber(g.latestIndex, 1)}</td>
                    <td
                      className={`num ${(g.latestMoM ?? 0) < 0 ? 'editorial-ink-neg' : ''}`}
                    >
                      {formatPct(g.latestMoM, 2, true)}
                    </td>
                    <td className="num">
                      <strong>{formatPct(g.latestYoY, 2)}</strong>
                    </td>
                    <td
                      className={`num ${
                        activeProfile === 'student_budget' ? 'editorial-col-active' : ''
                      }`}
                    >
                      {formatPoints(studentContrib, 2, true)}
                    </td>
                    <td
                      className={`num ${
                        activeProfile === 'tuik_2026' ? 'editorial-col-active' : ''
                      }`}
                    >
                      {formatPoints(tuikContrib, 2, true)}
                    </td>
                  </tr>
                );
              })}
              <tr className="editorial-row-total">
                <td>
                  <strong>Kapsanan 9 / 13 COICOP-2018 Toplamı (Manşet)</strong>
                </td>
                <td className="num">
                  <strong>%100,00</strong>
                </td>
                <td className="num">
                  <strong>%100,00</strong>
                </td>
                <td className="num">
                  <strong>%{formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)}</strong>
                </td>
                <td className="num">
                  <strong>{formatNumber(primaryReport.latestIndex, 1)}</strong>
                </td>
                <td className="num">
                  <strong>{formatPct(latestPrimary.mom, 2, true)}</strong>
                </td>
                <td className="num">
                  <strong>{formatPct(latestPrimary.yoy, 2)}</strong>
                </td>
                <td className="num">
                  <strong>{formatPct(latestStudent.yoy, 2)}</strong>
                </td>
                <td className="num">
                  <strong>{formatPct(latestTuikProfile.yoy, 2)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
          </div>
        </div>

        {/* Side-by-Side Charts: Group YoY & Dual-Profile Contribution */}
        <div className="editorial-two-col">
          <div className="editorial-card editorial-chart-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">Grafik 3A · Gruplarda Yıllık Enflasyon</span>
              <span className="editorial-card-note">{latestPeriodShort}</span>
            </div>
            <div className="editorial-chart-body">
              <PrintHorizontalBarChart
                rows={groupYoYRows}
                referenceValue={latestPrimary.yoy}
                referenceLabel={
                  latestPrimary.yoy !== null
                    ? `Manşet ${formatPct(latestPrimary.yoy, 1)}`
                    : undefined
                }
                valueFormatter={(v) => formatPct(v, 1)}
                ariaLabel="Harcama gruplarında yıllık enflasyon sıralaması"
              />
            </div>
          </div>

          <div className="editorial-card editorial-chart-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">
                Grafik 3B · Yıllık Katkı (Öğrenci vs. TÜİK 2026)
              </span>
              <div className="editorial-legend">
                <span className="editorial-legend-item">
                  <span
                    className="editorial-legend-box"
                    style={{ backgroundColor: PRINT_HU_PRIMARY }}
                  />
                  Öğrenci
                </span>
                <span className="editorial-legend-item">
                  <span
                    className="editorial-legend-box"
                    style={{ backgroundColor: PRINT_HU_TUIK_PROFILE }}
                  />
                  TÜİK 26
                </span>
              </div>
            </div>
            <div className="editorial-chart-body">
              <PrintHorizontalBarChart
                rows={groupContributionRows}
                valueFormatter={(v) => formatPoints(v, 2, true)}
                ariaLabel="Öğrenci ve TÜİK 2026 profillerine göre grupların yıllık enflasyona puan katkısı"
              />
            </div>
          </div>
        </div>

        {/* Chart 4: Multi-Group Trajectory */}
        <div className="editorial-card editorial-chart-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Grafik 4 · Tüm Ana Harcama Gruplarının Endeks Seyri (Oca 2025 = 100)
            </span>
            <span className="editorial-card-note">9 COICOP-2018 grubu</span>
          </div>
          <div className="editorial-chart-body">
            <PrintMultiLineChart
              series={allGroupLineSeries}
              labels={headlineLabels}
              baseline={100}
              height={165}
              ariaLabel="Tüm 9 harcama grubunun Oca 2025 = 100 bazlı endeks seyri"
            />
            <div className="editorial-group-legend-grid">
              {primaryReport.groups.map((g) => (
                <div key={g.id} className="editorial-group-legend-item">
                  <span
                    className="editorial-legend-swatch"
                    style={{
                      borderTopColor: PRINT_GROUP_INK[g.id],
                      borderTopStyle: GROUP_DASH_PATTERNS[g.id] ? 'dashed' : 'solid',
                    }}
                  />
                  <span className="editorial-group-legend-name">{g.shortName}</span>
                  <span className="editorial-group-legend-val tabular-nums">
                    {formatNumber(g.latestIndex, 1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 3 (PAGE 3): FOOD & WEB TÜFE INTEGRATION
         ================================================================ */}
      <section className="editorial-section editorial-page-break">
        <div className="editorial-sec-head">
          <p className="editorial-sec-kicker">03 · BESLENME VE GIDA ENTEGRASYONU</p>
          <h2 className="editorial-h2">
            Kampüs Yemekhane &amp; Kafe Fiyatları ile Web TÜFE Gıda Kıyaslaması
          </h2>
          <p className="editorial-sec-desc">
            Öğrenci beslenme bütçesi ev/yurt içi market alışverişi (%
            {formatNumber(foodGroup?.studentBudgetWeight ?? 0, 2)}) ile kampüs yemekhanesi, kantin
            ve kafe harcamaları (%{formatNumber(diningGroup?.studentBudgetWeight ?? 0, 2)}) arasında
            neredeyse yarı yarıya dağılır.
          </p>
        </div>

        {/* 3-Column Food Summary Strip */}
        <div className="editorial-three-col">
          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">Yemekhane &amp; Kafe (COICOP 11)</div>
            <div className="editorial-kpi-value tabular-nums" style={{ color: PRINT_WEBTUFE }}>
              {formatPct(diningGroup?.latestYoY, 2)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              Aylık: {formatPct(diningGroup?.latestMoM, 2, true)} · Endeks:{' '}
              {formatNumber(diningGroup?.latestIndex, 1)}
            </div>
          </div>

          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">Ev İçi Gıda (COICOP 01)</div>
            <div className="editorial-kpi-value tabular-nums" style={{ color: PRINT_HU_PRIMARY }}>
              {formatPct(foodGroup?.latestYoY, 2)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              Aylık: {formatPct(foodGroup?.latestMoM, 2, true)} · Endeks:{' '}
              {formatNumber(foodGroup?.latestIndex, 1)}
            </div>
          </div>

          <div className="editorial-kpi-card">
            <div className="editorial-kpi-label">
              Web TÜFE Gıda ({formatPeriodShort(primaryReport.latestWebTufePeriod)})
            </div>
            <div className="editorial-kpi-value tabular-nums" style={{ color: '#141210' }}>
              {formatPct(primaryReport.latestWebTufeFoodYoY, 2)}
            </div>
            <div className="editorial-kpi-sub tabular-nums">
              Aylık: {formatPct(primaryReport.latestWebTufeFoodMoM, 2, true)}
              {primaryReport.latestWebTufeIsPrelim ? ' · Öncü' : ''}
            </div>
          </div>
        </div>

        {/* Chart 5: Web TÜFE Food Monthly Inflation */}
        <div className="editorial-card editorial-chart-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Grafik 5 · Web TÜFE Gıda Aylık Enflasyon Seyri (Şub 2025 – {latestPeriodShort}, %)
            </span>
            <span className="editorial-card-note">
              Pozitif aylar mor, aylık düşüş (&lt;%0) yeşil
            </span>
          </div>
          <div className="editorial-chart-body">
            <PrintMonthlyBarChart
              data={foodMonthlyData}
              barColor={PRINT_HU_BAR}
              latestBarColor={PRINT_HU_PRIMARY}
              height={132}
              ariaLabel="Web TÜFE gıda aylık enflasyon çubuk grafiği"
            />
          </div>
        </div>

        {/* Table 2: Campus Food & Groceries Subgroups */}
        <div className="editorial-card">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Tablo 2 · Hacettepe Beslenme (Yemekhane/Kafe + Ev İçi Gıda) Alt Grupları
            </span>
            <span className="editorial-card-note">{campusFoodSubgroups.length} alt grup</span>
          </div>
          <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-compact">
            <thead>
              <tr>
                <th>Grup &amp; Alt Grup</th>
                <th>Kaynak</th>
                <th className="num">Grup İçi</th>
                <th className="num">Öğr. Sepeti</th>
                <th className="num">Endeks</th>
                <th className="num">Kümülatif</th>
                <th className="num">Aylık</th>
                <th className="num">Yıllık</th>
              </tr>
            </thead>
            <tbody>
              {campusFoodSubgroups.map(({ subgroup: sg, groupShortName, groupId }) => {
                const studentSg = studentSubgroupMap.get(sg.id);
                return (
                  <tr key={sg.id}>
                    <td>
                      <span
                        className="editorial-dot"
                        style={{ backgroundColor: PRINT_GROUP_INK[groupId] }}
                      />
                      <strong>{sg.code}</strong> · {sg.name}{' '}
                      <span className="editorial-muted">({groupShortName})</span>
                    </td>
                    <td>{ORIGIN_LABEL[sg.dataOrigin]}</td>
                    <td className="num">%{formatNumber(sg.intraGroupWeight, 1)}</td>
                    <td className="num">
                      %{formatNumber(studentSg?.headlineWeight ?? sg.headlineWeight, 2)}
                    </td>
                    <td className="num">{formatNumber(sg.latestIndex, 1)}</td>
                    <td className="num">{formatPct(sg.cumulativeChange, 1, true)}</td>
                    <td className={`num ${(sg.latestMoM ?? 0) < 0 ? 'editorial-ink-neg' : ''}`}>
                      {formatPct(sg.latestMoM, 2, true)}
                    </td>
                    <td className="num">
                      <strong>{formatPct(sg.latestYoY, 2)}</strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>

        {/* Table 3: Web TÜFE Food Subgroups (2-column compact layout) */}
        {primaryReport.latestFoodSubgroups.length > 0 && (
          <div className="editorial-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">
                Tablo 3 · Web TÜFE Gıda Alt Kırılımları (
                {formatPeriodFull(primaryReport.latestWebTufePeriod)})
              </span>
              <span className="editorial-card-note">
                {primaryReport.latestFoodSubgroups.length} Web TÜFE alt sınıfı
              </span>
            </div>
            <div className="editorial-two-col editorial-two-col-tight">
              {[foodSubgroupsLeft, foodSubgroupsRight].map((chunk, colIdx) => (
                <div key={colIdx} className="editorial-table-scroll">
                  <table className="editorial-table editorial-table-compact">
                    <thead>
                      <tr>
                        <th>Gıda Alt Sınıfı</th>
                        <th className="num">Ağ.</th>
                        <th className="num">Aylık</th>
                        <th className="num">Yıllık</th>
                        <th className="num">Katkı</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chunk.map((item) => (
                        <tr key={item.name}>
                          <td>{item.name}</td>
                          <td className="num">%{formatNumber(item.weight, 2)}</td>
                          <td className={`num ${item.mom < 0 ? 'editorial-ink-neg' : ''}`}>
                            {formatPct(item.mom, 2, true)}
                          </td>
                          <td className="num">
                            <strong>{formatPct(item.yoy, 2)}</strong>
                          </td>
                          <td className="num">{formatPoints(item.yoy_contrib, 2, true)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================
          SECTION 4 (PAGES 4–5): FULL BASKET & ALL SUBGROUPS (ALL EXPANDED)
         ================================================================ */}
      <section className="editorial-section editorial-page-break">
        <div className="editorial-sec-head">
          <p className="editorial-sec-kicker">04 · TAM SEPET VE ALT GRUP DÖKÜMÜ</p>
          <h2 className="editorial-h2">
            Kapsanan Tüm Harcama Grupları ve {primaryReport.totalSubgroupCount} Alt Grubun Eksiksiz
            Tablosu
          </h2>
          <p className="editorial-sec-desc">
            Web arayüzündeki filtre veya açık/kapalı grup durumundan bağımsız olarak sepetteki 9
            COICOP-2018 ana grubu ve tüm alt gruplar eksiksiz biçimde listelenmiştir.
          </p>
        </div>

        {/* Top 5 & Bottom 5 Subgroups Callout */}
        <div className="editorial-two-col">
          <div className="editorial-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">Yıllık En Yüksek Artış (İlk 5 Alt Grup)</span>
            </div>
            <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-compact">
              <thead>
                <tr>
                  <th>Alt Grup</th>
                  <th className="num">Yıllık</th>
                  <th className="num">Endeks</th>
                </tr>
              </thead>
              <tbody>
                {rankedSubgroups.top5.map((sg) => (
                  <tr key={sg.id}>
                    <td>
                      <span
                        className="editorial-dot"
                        style={{ backgroundColor: PRINT_GROUP_INK[sg.groupId] }}
                      />
                      {sg.shortName}
                    </td>
                    <td className="num editorial-ink-alert">
                      <strong>{formatPct(sg.latestYoY, 2)}</strong>
                    </td>
                    <td className="num">{formatNumber(sg.latestIndex, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>

          <div className="editorial-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">Yıllık En Düşük Artış (Son 5 Alt Grup)</span>
            </div>
            <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-compact">
              <thead>
                <tr>
                  <th>Alt Grup</th>
                  <th className="num">Yıllık</th>
                  <th className="num">Endeks</th>
                </tr>
              </thead>
              <tbody>
                {rankedSubgroups.bottom5.map((sg) => (
                  <tr key={sg.id}>
                    <td>
                      <span
                        className="editorial-dot"
                        style={{ backgroundColor: PRINT_GROUP_INK[sg.groupId] }}
                      />
                      {sg.shortName}
                    </td>
                    <td className="num editorial-ink-neg">
                      <strong>{formatPct(sg.latestYoY, 2)}</strong>
                    </td>
                    <td className="num">{formatNumber(sg.latestIndex, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>

        {/* Table 4: Complete Expanded Basket (All 9 Groups + All Subgroups) */}
        <div className="editorial-card editorial-table-flow">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Tablo 4 · Tam Sepet Gezgini Dökümü ({primaryReport.groups.length} Ana Grup ·{' '}
              {primaryReport.totalSubgroupCount} Alt Grup · {latestPeriodShort})
            </span>
            <span className="editorial-card-note">
              Katkı sütunu aktif profil ({activeProfileLabel}) içindir
            </span>
          </div>
          <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-dense">
            <thead>
              <tr>
                <th>Kod &amp; Harcama Kalemi</th>
                <th>Kaynak</th>
                <th className="num">Grup İçi</th>
                <th className="num">Öğr. %</th>
                <th className="num">TÜİK 26 %</th>
                <th className="num">Endeks</th>
                <th className="num">Küm.</th>
                <th className="num">Aylık</th>
                <th className="num">Yıllık</th>
                <th className="num">Katkı</th>
              </tr>
            </thead>
            {primaryReport.groups.map((group) => {
              const groupContrib = latestPrimary.groupYoYContrib[group.id];
              return (
                <tbody key={group.id} className="editorial-group-tbody">
                  <tr className="editorial-group-header-row">
                    <td colSpan={2}>
                      <span
                        className="editorial-dot"
                        style={{ backgroundColor: PRINT_GROUP_INK[group.id] }}
                      />
                      <strong>
                        {group.code} · {group.name}
                      </strong>
                    </td>
                    <td className="num editorial-muted">%100,0</td>
                    <td className="num">
                      <strong>%{formatNumber(group.studentBudgetWeight, 2)}</strong>
                    </td>
                    <td className="num">
                      <strong>%{formatNumber(group.tuik2026NormalizedWeight, 2)}</strong>
                    </td>
                    <td className="num">
                      <strong>{formatNumber(group.latestIndex, 1)}</strong>
                    </td>
                    <td className="num">
                      <strong>{formatPct(group.cumulativeChange, 1, true)}</strong>
                    </td>
                    <td className="num">
                      <strong>{formatPct(group.latestMoM, 2, true)}</strong>
                    </td>
                    <td className="num">
                      <strong>{formatPct(group.latestYoY, 2)}</strong>
                    </td>
                    <td className="num">
                      <strong>{formatPoints(groupContrib, 2, true)}</strong>
                    </td>
                  </tr>
                  {group.subgroups.map((sg) => {
                    const studentWeight = studentSubgroupMap.get(sg.id)?.headlineWeight;
                    const tuikWeight = tuikSubgroupMap.get(sg.id)?.headlineWeight;
                    const baseTag =
                      sg.basePeriod !== '2025-01'
                        ? ` (${formatPeriodShort(sg.basePeriod)}=100)`
                        : '';
                    return (
                      <tr key={sg.id}>
                        <td className="editorial-subgroup-name">
                          <span className="editorial-code">{sg.code}</span> {sg.name}
                          {baseTag && <span className="editorial-muted">{baseTag}</span>}
                        </td>
                        <td className="editorial-muted">{ORIGIN_LABEL[sg.dataOrigin]}</td>
                        <td className="num">%{formatNumber(sg.intraGroupWeight, 1)}</td>
                        <td className="num">
                          {studentWeight !== undefined ? `%${formatNumber(studentWeight, 2)}` : '—'}
                        </td>
                        <td className="num">
                          {tuikWeight !== undefined ? `%${formatNumber(tuikWeight, 2)}` : '—'}
                        </td>
                        <td className="num">{formatNumber(sg.latestIndex, 1)}</td>
                        <td className="num">{formatPct(sg.cumulativeChange, 1, true)}</td>
                        <td
                          className={`num ${(sg.latestMoM ?? 0) < 0 ? 'editorial-ink-neg' : ''}`}
                        >
                          {formatPct(sg.latestMoM, 2, true)}
                        </td>
                        <td className="num">{formatPct(sg.latestYoY, 2)}</td>
                        <td className="num">{formatPoints(sg.headlineYoYContrib, 2, true)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
          </div>
        </div>
      </section>

      {/* ================================================================
          SECTION 5 (FINAL PAGE): MONTHLY SERIES, METHODOLOGY & COLOPHON
         ================================================================ */}
      <section className="editorial-section editorial-page-break">
        <div className="editorial-sec-head">
          <p className="editorial-sec-kicker">
            05 · AYLIK ZAMAN SERİSİ, VERİ KALİTESİ VE METODOLOJİ
          </p>
          <h2 className="editorial-h2">
            Tam Aylık Manşet Tablosu, Kapsam Şeffaflığı ve Kaynak Gösterimi
          </h2>
        </div>

        {/* Table 5: Monthly Headline Time Series */}
        <div className="editorial-card editorial-table-flow">
          <div className="editorial-card-head">
            <span className="editorial-card-title">
              Tablo 5 · Aylık Manşet Zaman Serisi (Oca 2025 – {latestPeriodShort}, Baz: Oca 2025 =
              100)
            </span>
            <span className="editorial-card-note">{monthlyTableRows.length} dönem</span>
          </div>
          <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-dense">
            <thead>
              <tr>
                <th>Dönem</th>
                <th className="num">Öğr. Endeks</th>
                <th className="num">Öğr. Aylık</th>
                <th className="num">Öğr. Yıllık</th>
                <th className="num">TÜİK 26 End.</th>
                <th className="num">TÜİK 26 Yıllık</th>
                <th className="num">Web TÜFE End.</th>
                <th className="num">Web TÜFE Yıl.</th>
                <th className="num">Resmi TÜİK End.</th>
                <th className="num">Resmi TÜİK Yıl.</th>
              </tr>
            </thead>
            <tbody>
              {monthlyTableRows.map((row) => (
                <tr
                  key={row.period}
                  className={
                    row.period === primaryReport.latestPeriod ? 'editorial-row-highlight' : ''
                  }
                >
                  <td>
                    <strong>{row.label}</strong>
                  </td>
                  <td className="num">{formatNumber(row.studentIndex, 2)}</td>
                  <td className={`num ${(row.studentMoM ?? 0) < 0 ? 'editorial-ink-neg' : ''}`}>
                    {formatPct(row.studentMoM, 2, true)}
                  </td>
                  <td className="num">
                    <strong>{formatPct(row.studentYoY, 2)}</strong>
                  </td>
                  <td className="num">{formatNumber(row.tuikProfileIndex, 2)}</td>
                  <td className="num">{formatPct(row.tuikProfileYoY, 2)}</td>
                  <td className="num">{formatNumber(row.webtufeIndex, 2)}</td>
                  <td className="num">{formatPct(row.webtufeYoY, 2)}</td>
                  <td className="num">{formatNumber(row.tuikOfficialIndex, 2)}</td>
                  <td className="num">{formatPct(row.tuikOfficialYoY, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {/* 2-Column Data Quality & Methodology */}
        <div className="editorial-two-col">
          <div className="editorial-card">
            <div className="editorial-card-head">
              <span className="editorial-card-title">
                Tablo 6 · Veri Kalitesi ve Gözlem Kapsamı
              </span>
            </div>
            <div className="editorial-table-scroll">
            <table className="editorial-table editorial-table-compact">
              <thead>
                <tr>
                  <th>Kalite Göstergesi</th>
                  <th className="num">Öğrenci</th>
                  <th className="num">TÜİK 2026</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Doğrudan gözlem kapsaması</td>
                  <td className="num">%{formatNumber(studentQuality.directObservedWeightPct, 1)}</td>
                  <td className="num">%{formatNumber(tuikQuality.directObservedWeightPct, 1)}</td>
                </tr>
                <tr>
                  <td>Ara ay enterpolasyonu</td>
                  <td className="num">%{formatNumber(studentQuality.interpolatedWeightPct, 1)}</td>
                  <td className="num">%{formatNumber(tuikQuality.interpolatedWeightPct, 1)}</td>
                </tr>
                <tr>
                  <td>Web TÜFE / dolaylı endeks zinciri</td>
                  <td className="num">%{formatNumber(studentQuality.proxyWeightPct, 1)}</td>
                  <td className="num">%{formatNumber(tuikQuality.proxyWeightPct, 1)}</td>
                </tr>
                <tr>
                  <td>Topluluk bildirimi / tahmini aralık</td>
                  <td className="num">%{formatNumber(studentQuality.communityWeightPct, 1)}</td>
                  <td className="num">%{formatNumber(tuikQuality.communityWeightPct, 1)}</td>
                </tr>
                <tr>
                  <td>Bayat taşıma (carry-forward) payı</td>
                  <td className="num">
                    {studentQuality.staleItemsCount} seri (%
                    {formatNumber(studentQuality.staleWeightPct, 1)})
                  </td>
                  <td className="num">
                    {tuikQuality.staleItemsCount} seri (%
                    {formatNumber(tuikQuality.staleWeightPct, 1)})
                  </td>
                </tr>
                <tr>
                  <td>Ağırlık kaynağı / anket durumu</td>
                  <td colSpan={2} className="num">
                    {primaryReport.weightSource.isProxy
                      ? `${ACADEMIC_CALIBRATION_META.shortCitation} proxy (anket ${primaryReport.weightSource.responseCount}/${primaryReport.weightSource.minResponses})`
                      : `${primaryReport.weightSource.shortLabel} (n=${primaryReport.weightSource.responseCount})`}
                  </td>
                </tr>
                <tr>
                  <td>İzlenen ham seri / gözlem sayısı</td>
                  <td colSpan={2} className="num">
                    {primaryReport.indexedSeriesCount} endeks içi ({primaryReport.totalSeriesCount}{' '}
                    toplam) · {primaryReport.totalObservationCount} gözlem
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </div>

          <div className="editorial-card editorial-method-box">
            <div className="editorial-card-head">
              <span className="editorial-card-title">
                Metodoloji Özeti ve Kapsam Dışı COICOP Grupları
              </span>
            </div>
            <div className="editorial-method-body">
              <p>
                <strong>Endeks Formülü:</strong> Sabit ağırlıklı Laspeyres yaklaşımıyla aylık
                gözlemler birleştirilir; tüm ana seriler ortak{' '}
                <strong>Oca 2025 = 100</strong> tabanına yeniden bazlanır (2023–2024 ham tarife
                arşivi 2025 yıllık değişim hesabı için korunur). Yeni eklenen seriler yıllık Aralık
                zincirlemesiyle sıçramasız biçimde dahil edilir (
                {primaryReport.chainLinkYears.length > 0
                  ? `aktif: ${primaryReport.chainLinkYears.join(', ')}`
                  : `${primaryReport.stagedChainSeriesCount} seri 2027-01 için hazır`}
                ).
              </p>
              <p>
                <strong>
                  Kapsam Dışı{' '}
                  {ACADEMIC_CALIBRATION_META.totalCoicopGroupCount - primaryReport.groups.length}{' '}
                  COICOP-2018 Bölümü (TÜİK %{formatNumber(100 - COVERED_TUIK_WEIGHT_TOTAL, 2)}):
                </strong>{' '}
                Kampüse özgü doğrudan fiyat serisi bulunmayan aşağıdaki bölümler kapsam dışında
                bırakılmış; kalan {primaryReport.groups.length} bölüm (%
                {formatNumber(COVERED_TUIK_WEIGHT_TOTAL, 2)} TÜİK / %
                {formatNumber(ACADEMIC_CALIBRATION_META.coveredSharePct, 2)} öğrenci sepeti) ayrı
                ayrı %100,00’e normalize edilmiştir:
              </p>
              <ul className="editorial-excluded-list">
                {EXCLUDED_TUIK_GROUPS.map((ex) => (
                  <li key={ex.name}>
                    <span>{ex.name}</span>
                    <strong className="tabular-nums">%{formatNumber(ex.weight, 2)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Colophon & APA 7 References */}
        <footer className="editorial-colophon">
          <div className="editorial-colophon-title">Kaynak Gösterimi (APA 7) ve Temel Referanslar</div>
          <p className="editorial-citation">
            <strong>Önerilen Atıf:</strong> {SOFTWARE_DATASET_CITATION.apaPlainText}
          </p>
          <ul className="editorial-ref-list">
            {keyReferences.map((ref) => (
              <li key={ref.id}>{ref.apaPlainText}</li>
            ))}
          </ul>
          <div className="editorial-colophon-bar">
            <span>hütüfe · Bağımsız Açık Veri Projesi (MIT / CC-BY)</span>
            <span>
              Veri Güncelleme: {formatDateTR(primaryReport.lastDataUpdated)} ·{' '}
              github.com/ahasdemir/hacettepe-price-index
            </span>
          </div>
        </footer>
      </section>
    </article>
  );
}
