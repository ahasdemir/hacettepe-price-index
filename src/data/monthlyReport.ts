import type {
  ExpenditureSubgroup,
  GroupId,
  HeadlineHighlight,
  HeadlinePoint,
  PublicExpenditureGroup,
  PublicIndexReport,
} from '../types';
import {
  resolveMonthlyExecutiveSummaryFromDataset,
  resolveMonthlyHighlightsFromDataset,
} from './editorialCommentaryResolvers';
import {
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  getPreviousPeriod,
} from '../utils/format';

export type MonthlyReportStatus = 'finalized' | 'preliminary';

export interface MonthlyGroupSnapshot {
  id: GroupId;
  code: string;
  name: string;
  shortName: string;
  color: string;
  weight: number;
  index: number;
  cumulativeChange: number;
  mom: number | null;
  yoy: number | null;
  momContrib: number | null;
  yoyContrib: number | null;
}

export interface MonthlySubgroupSnapshot {
  id: string;
  groupId: GroupId;
  groupShortName: string;
  groupColor: string;
  code: string;
  name: string;
  shortName: string;
  headlineWeight: number;
  intraGroupWeight: number;
  basePeriod: string;
  index: number;
  mom: number | null;
  yoy: number | null;
}

export interface MonthlyReportSummary {
  period: string;
  prevPeriod: string | null;
  prevYearPeriod: string;
  status: MonthlyReportStatus;
  isLatest: boolean;
  index: number;
  cumulativeChange: number;
  mom: number | null;
  yoy: number | null;
  webtufeMoM: number | null;
  webtufeYoY: number | null;
  tuikMoM: number | null;
  tuikYoY: number | null;
  topMonthlyGroup: { id: GroupId; shortName: string; color: string; mom: number } | null;
}

export interface MonthlyReportDetail extends MonthlyReportSummary {
  prevMonthIndex: number | null;
  spreadVsWebTufeMoM: number | null;
  spreadVsWebTufeYoY: number | null;
  spreadVsTuikMoM: number | null;
  spreadVsTuikYoY: number | null;
  groups: MonthlyGroupSnapshot[];
  subgroups: MonthlySubgroupSnapshot[];
  topRisingSubgroups: MonthlySubgroupSnapshot[];
  topFallingSubgroups: MonthlySubgroupSnapshot[];
  trailingSeries: HeadlinePoint[];
  executiveSummary: string;
  highlights: HeadlineHighlight[];
  prevReportPeriod: string | null;
  nextReportPeriod: string | null;
}

/**
 * Archive start period for public monthly bulletins (launch archive starts at 2026-09:
 * September, October, November, and December 2026 initially, accumulating each subsequent
 * month automatically as new periods arrive).
 */
export const FIRST_MONTHLY_REPORT_PERIOD = '2026-09';

function getActiveGroupWeight(report: PublicIndexReport, group: PublicExpenditureGroup): number {
  return report.weightProfile === 'tuik_2026'
    ? group.tuik2026NormalizedWeight
    : group.studentBudgetWeight;
}

function getPreviousYearPeriod(period: string): string {
  const [yStr, mStr] = period.split('-');
  const y = Number.parseInt(yStr, 10);
  if (!Number.isFinite(y) || !mStr) return period;
  return `${y - 1}-${mStr}`;
}

function resolveReportStatus(report: PublicIndexReport, pt: HeadlinePoint): MonthlyReportStatus {
  const isPrelimWebTufe =
    pt.period === report.latestWebTufePeriod && report.latestWebTufeIsPrelim;
  if (pt.tuikMoM !== null && !isPrelimWebTufe) {
    return 'finalized';
  }
  return 'preliminary';
}

function findTopMonthlyGroup(
  report: PublicIndexReport,
  pt: HeadlinePoint
): { id: GroupId; shortName: string; color: string; mom: number } | null {
  let best: { id: GroupId; shortName: string; color: string; mom: number } | null = null;
  for (const g of report.groups) {
    const mom = pt.groupMoM[g.id];
    if (mom === null || mom === undefined || !Number.isFinite(mom)) continue;
    if (!best || mom > best.mom) {
      best = {
        id: g.id,
        shortName: g.shortName,
        color: g.color,
        mom: Number(mom.toFixed(2)),
      };
    }
  }
  return best;
}

function getEligibleHeadlinePoints(report: PublicIndexReport): HeadlinePoint[] {
  const eligible = report.headlineSeries.filter(
    (pt) => pt.period >= FIRST_MONTHLY_REPORT_PERIOD
  );
  return eligible.length > 0 ? eligible : report.headlineSeries;
}

/**
 * Lists all available monthly inflation reports in reverse-chronological order (newest first).
 */
export function listMonthlyReports(report: PublicIndexReport): MonthlyReportSummary[] {
  const eligible = getEligibleHeadlinePoints(report);
  const latestPeriod = eligible[eligible.length - 1]?.period ?? report.latestPeriod;

  return [...eligible].reverse().map((pt) => ({
    period: pt.period,
    prevPeriod: getPreviousPeriod(pt.period),
    prevYearPeriod: getPreviousYearPeriod(pt.period),
    status: resolveReportStatus(report, pt),
    isLatest: pt.period === latestPeriod,
    index: pt.index,
    cumulativeChange: Number((pt.index - 100).toFixed(2)),
    mom: pt.mom,
    yoy: pt.yoy,
    webtufeMoM: pt.webtufeMoM,
    webtufeYoY: pt.webtufeYoY,
    tuikMoM: pt.tuikMoM,
    tuikYoY: pt.tuikYoY,
    topMonthlyGroup: findTopMonthlyGroup(report, pt),
  }));
}

function buildExecutiveSummary(
  report: PublicIndexReport,
  summary: MonthlyReportSummary,
  groups: MonthlyGroupSnapshot[]
): string {
  const periodFull = formatPeriodFull(summary.period);
  const prevFull = formatPeriodFull(summary.prevPeriod);
  const profileName =
    report.weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026 Normalize';

  const parts: string[] = [];

  if (summary.mom !== null) {
    parts.push(
      `${periodFull} döneminde hütüfe (${profileName}), ${prevFull} ayına kıyasla ${formatPct(
        summary.mom,
        2,
        true
      )} değişerek Ocak 2025 = 100 bazında ${formatNumber(summary.index, 2)} seviyesine ulaştı.`
    );
  } else {
    parts.push(
      `${periodFull} döneminde hütüfe (${profileName}), Ocak 2025 = 100 bazında ${formatNumber(
        summary.index,
        2
      )} düzeyinde gerçekleşti.`
    );
  }

  if (summary.yoy !== null) {
    const compBits: string[] = [];
    if (summary.webtufeMoM !== null) {
      compBits.push(`Web TÜFE aylık ${formatPct(summary.webtufeMoM, 2, true)}`);
    }
    if (summary.tuikMoM !== null) {
      compBits.push(`TÜİK resmi aylık ${formatPct(summary.tuikMoM, 2, true)}`);
    }
    const compSuffix =
      compBits.length > 0
        ? ` Aynı ayda ${compBits.join(', ')} olarak kaydedildi.`
        : ' Bu dönem için resmi TÜİK verisi henüz açıklanmadığından rapor öncü niteliktedir.';
    parts.push(`Yıllık öğrenci enflasyonu ${formatPct(summary.yoy, 2)} oldu.${compSuffix}`);
  }

  const byContrib = [...groups]
    .filter((g) => g.momContrib !== null)
    .sort((a, b) => (b.momContrib ?? 0) - (a.momContrib ?? 0));
  const topDriver = byContrib[0];
  if (topDriver && topDriver.mom !== null && topDriver.momContrib !== null && topDriver.momContrib > 0) {
    parts.push(
      `Aylık artışa en yüksek katkıyı ${formatPoints(topDriver.momContrib, 2)} (${formatPct(
        topDriver.mom,
        2,
        true
      )}) ile ${topDriver.name} grubu verdi.`
    );
  }

  return parts.join(' ');
}

/**
 * Builds the complete point-in-time monthly inflation bulletin for a specific `YYYY-MM` period.
 * Returns `null` if the requested period is outside the available monthly report window.
 */
export function buildMonthlyReport(
  report: PublicIndexReport,
  period: string
): MonthlyReportDetail | null {
  const eligible = getEligibleHeadlinePoints(report);
  const eligibleIdx = eligible.findIndex((pt) => pt.period === period);
  if (eligibleIdx < 0) return null;

  const fullIdx = report.headlineSeries.findIndex((pt) => pt.period === period);
  if (fullIdx < 0) return null;

  const pt = report.headlineSeries[fullIdx];
  const prevPt = fullIdx > 0 ? report.headlineSeries[fullIdx - 1] : null;
  const latestPeriod = eligible[eligible.length - 1]?.period ?? report.latestPeriod;

  const weightTotal = report.groups.reduce(
    (sum, g) => sum + getActiveGroupWeight(report, g),
    0
  );

  // Compute exact unrounded previous headline index for additive Laspeyres MoM contributions
  let prevHeadlineExact: number | null = null;
  if (prevPt && weightTotal > 0) {
    let sum = 0;
    let allPresent = true;
    for (const g of report.groups) {
      const prevGIdx = g.monthlyIndex[prevPt.period];
      if (typeof prevGIdx !== 'number' || !Number.isFinite(prevGIdx)) {
        allPresent = false;
        break;
      }
      sum += (getActiveGroupWeight(report, g) / weightTotal) * prevGIdx;
    }
    if (allPresent && sum > 0) {
      prevHeadlineExact = sum;
    }
  }

  const groups: MonthlyGroupSnapshot[] = report.groups.map((g) => {
    const weight = getActiveGroupWeight(report, g);
    const currIdxExact = g.monthlyIndex[period] ?? pt.groupIndices[g.id];
    const prevIdxExact = prevPt ? g.monthlyIndex[prevPt.period] : undefined;
    const momRaw = pt.groupMoM[g.id];
    const yoyRaw = pt.groupYoY[g.id];
    const yoyContribRaw = pt.groupYoYContrib[g.id];

    let momContrib: number | null = null;
    if (
      prevHeadlineExact !== null &&
      typeof prevIdxExact === 'number' &&
      Number.isFinite(prevIdxExact) &&
      weightTotal > 0
    ) {
      const w = weight / weightTotal;
      momContrib = Number(
        (((w * (currIdxExact - prevIdxExact)) / prevHeadlineExact) * 100).toFixed(2)
      );
    }

    const index = Number(currIdxExact.toFixed(2));
    return {
      id: g.id,
      code: g.code,
      name: g.name,
      shortName: g.shortName,
      color: g.color,
      weight,
      index,
      cumulativeChange: Number((index - 100).toFixed(2)),
      mom: momRaw !== null && momRaw !== undefined ? Number(momRaw.toFixed(2)) : null,
      yoy: yoyRaw !== null && yoyRaw !== undefined ? Number(yoyRaw.toFixed(2)) : null,
      momContrib,
      yoyContrib:
        yoyContribRaw !== null && yoyContribRaw !== undefined
          ? Number(yoyContribRaw.toFixed(2))
          : null,
    };
  });

  const groupMetaById = new Map(report.groups.map((g) => [g.id, g]));
  const subgroups: MonthlySubgroupSnapshot[] = [];
  for (const sg of report.allSubgroups) {
    const point = sg.series.find((s) => s.period === period);
    if (!point) continue;
    const parent = groupMetaById.get(sg.groupId);
    subgroups.push({
      id: sg.id,
      groupId: sg.groupId,
      groupShortName: parent?.shortName ?? sg.groupId,
      groupColor: parent?.color ?? '#B497FF',
      code: sg.code,
      name: sg.name,
      shortName: sg.shortName,
      headlineWeight: sg.headlineWeight,
      intraGroupWeight: sg.intraGroupWeight,
      basePeriod: sg.basePeriod,
      index: point.index,
      mom: point.mom,
      yoy: point.yoy,
    });
  }

  const withMoM = subgroups.filter((s) => s.mom !== null && Number.isFinite(s.mom));
  const topRisingSubgroups = [...withMoM]
    .filter((s) => (s.mom as number) > 0)
    .sort((a, b) => (b.mom as number) - (a.mom as number))
    .slice(0, 6);

  const negativeSubs = [...withMoM]
    .filter((s) => (s.mom as number) < 0)
    .sort((a, b) => (a.mom as number) - (b.mom as number))
    .slice(0, 6);

  const topFallingSubgroups =
    negativeSubs.length > 0
      ? negativeSubs
      : [...withMoM].sort((a, b) => (a.mom as number) - (b.mom as number)).slice(0, 4);

  // Point-in-time trailing 12-month window ending strictly at `period`
  const trailingStart = Math.max(0, fullIdx - 11);
  const trailingSeries = report.headlineSeries.slice(trailingStart, fullIdx + 1);

  const summary: MonthlyReportSummary = {
    period,
    prevPeriod: getPreviousPeriod(period),
    prevYearPeriod: getPreviousYearPeriod(period),
    status: resolveReportStatus(report, pt),
    isLatest: period === latestPeriod,
    index: pt.index,
    cumulativeChange: Number((pt.index - 100).toFixed(2)),
    mom: pt.mom,
    yoy: pt.yoy,
    webtufeMoM: pt.webtufeMoM,
    webtufeYoY: pt.webtufeYoY,
    tuikMoM: pt.tuikMoM,
    tuikYoY: pt.tuikYoY,
    topMonthlyGroup: findTopMonthlyGroup(report, pt),
  };

  const slicedForHighlights = sliceIndexReportAtPeriod(report, period);

  return {
    ...summary,
    prevMonthIndex: prevPt ? prevPt.index : null,
    spreadVsWebTufeMoM:
      pt.mom !== null && pt.webtufeMoM !== null
        ? Number((pt.mom - pt.webtufeMoM).toFixed(2))
        : null,
    spreadVsWebTufeYoY:
      pt.yoy !== null && pt.webtufeYoY !== null
        ? Number((pt.yoy - pt.webtufeYoY).toFixed(2))
        : null,
    spreadVsTuikMoM:
      pt.mom !== null && pt.tuikMoM !== null
        ? Number((pt.mom - pt.tuikMoM).toFixed(2))
        : null,
    spreadVsTuikYoY:
      pt.yoy !== null && pt.tuikYoY !== null
        ? Number((pt.yoy - pt.tuikYoY).toFixed(2))
        : null,
    groups,
    subgroups,
    topRisingSubgroups,
    topFallingSubgroups,
    trailingSeries,
    executiveSummary: resolveMonthlyExecutiveSummaryFromDataset(
      period,
      report.weightProfile,
      summary.status,
      buildExecutiveSummary(report, summary, groups),
      report.editorialMonthlySummaries
        ? { monthly_summaries: report.editorialMonthlySummaries }
        : undefined
    ),
    highlights: slicedForHighlights.headlineHighlights,
    prevReportPeriod: eligibleIdx > 0 ? eligible[eligibleIdx - 1].period : null,
    nextReportPeriod:
      eligibleIdx < eligible.length - 1 ? eligible[eligibleIdx + 1].period : null,
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Generates a UTF-8 (with BOM) CSV export of a monthly report for researchers and Excel users.
 */
export function buildMonthlyReportCsv(
  detail: MonthlyReportDetail,
  report: PublicIndexReport
): string {
  const rows: Array<Array<string | number | null>> = [];
  const profileLabel =
    report.weightProfile === 'student_budget' ? 'Öğrenci Sepeti' : 'TÜİK 2026 Normalize';
  const statusLabel = detail.status === 'finalized' ? 'Kesinleşmiş' : 'Öncü (TÜİK Bekleniyor)';

  rows.push(['Seviye', 'Kod', 'Ad', 'Dönem', 'Önceki Dönem', 'Durum', 'Profil', 'Ağırlık (%)', 'Endeks (Oca 2025=100)', 'Aylık (%)', 'Aylık Katkı (p)', 'Yıllık (%)', 'Yıllık Katkı (p)']);

  rows.push([
    'Manşet',
    '00',
    'hütüfe Genel Endeks',
    detail.period,
    detail.prevPeriod ?? '',
    statusLabel,
    profileLabel,
    100,
    detail.index,
    detail.mom,
    detail.mom,
    detail.yoy,
    detail.yoy,
  ]);

  if (detail.webtufeMoM !== null || detail.webtufeYoY !== null) {
    rows.push([
      'Kıyas',
      'WT',
      'Web TÜFE',
      detail.period,
      detail.prevPeriod ?? '',
      statusLabel,
      'Web TÜFE',
      '',
      '',
      detail.webtufeMoM,
      '',
      detail.webtufeYoY,
      '',
    ]);
  }

  if (detail.tuikMoM !== null || detail.tuikYoY !== null) {
    rows.push([
      'Kıyas',
      'TUIK',
      'TÜİK Resmi',
      detail.period,
      detail.prevPeriod ?? '',
      'Kesinleşmiş',
      'TÜİK',
      '',
      '',
      detail.tuikMoM,
      '',
      detail.tuikYoY,
      '',
    ]);
  }

  for (const g of detail.groups) {
    rows.push([
      'Ana Grup',
      g.code,
      g.name,
      detail.period,
      detail.prevPeriod ?? '',
      statusLabel,
      profileLabel,
      g.weight,
      g.index,
      g.mom,
      g.momContrib,
      g.yoy,
      g.yoyContrib,
    ]);
  }

  for (const sg of detail.subgroups) {
    rows.push([
      'Alt Grup',
      sg.code,
      sg.name,
      detail.period,
      detail.prevPeriod ?? '',
      statusLabel,
      profileLabel,
      sg.headlineWeight,
      sg.index,
      sg.mom,
      '',
      sg.yoy,
      '',
    ]);
  }

  const body = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return `\uFEFF${body}\r\n`;
}

export function formatReportPeriodTransition(period: string, prevPeriod: string | null): string {
  return `${formatPeriodShort(prevPeriod)} → ${formatPeriodShort(period)}`;
}

function buildPeriodDeterministicHighlights(
  groups: PublicExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  period: string
): HeadlineHighlight[] {
  const periodFull = formatPeriodFull(period);
  const byMoM = [...groups]
    .filter((g) => g.latestMoM !== null)
    .sort((a, b) => (b.latestMoM ?? 0) - (a.latestMoM ?? 0));
  const byYoY = [...groups]
    .filter((g) => g.latestYoY !== null)
    .sort((a, b) => (b.latestYoY ?? 0) - (a.latestYoY ?? 0));

  const picked: HeadlineHighlight[] = [];
  const usedGroups = new Set<GroupId>();

  const topMoM = byMoM[0];
  if (topMoM) {
    usedGroups.add(topMoM.id);
    picked.push({
      id: `mom_top_${topMoM.id}`,
      groupId: topMoM.id,
      kicker: 'Ayın En Çok Artanı',
      title: `${topMoM.name} grubu ${periodFull} döneminde aylık ${formatPct(topMoM.latestMoM, 2, true)} yükseldi.`,
      metric: `${formatPct(topMoM.latestMoM, 1, true)} grup aylık`,
      detail: `Grup yıllık ${formatPct(topMoM.latestYoY, 1)} · Oca 2025 = 100 ${formatPct(topMoM.cumulativeChange, 1, true)}`,
    });
  }

  const lowestMoM = [...byMoM].reverse().find((g) => !usedGroups.has(g.id));
  if (lowestMoM) {
    usedGroups.add(lowestMoM.id);
    picked.push({
      id: `mom_low_${lowestMoM.id}`,
      groupId: lowestMoM.id,
      kicker: (lowestMoM.latestMoM ?? 0) < 0 ? 'Aylık Gerileme' : 'En Sınırlı Değişim',
      title: `${lowestMoM.name} grubu ${periodFull} ayında ${formatPct(lowestMoM.latestMoM, 2, true)} değişim kaydetti.`,
      metric: `${formatPct(lowestMoM.latestMoM, 1, true)} grup aylık`,
      detail: `Grup yıllık ${formatPct(lowestMoM.latestYoY, 1)} · Endeks ${formatNumber(lowestMoM.latestIndex, 1)}`,
    });
  }

  for (const g of byYoY) {
    if (picked.length >= 4) break;
    if (usedGroups.has(g.id)) continue;
    usedGroups.add(g.id);
    const topSub = allSubgroups
      .filter((s) => s.groupId === g.id && s.latestYoY !== null)
      .sort((a, b) => (b.latestYoY ?? 0) - (a.latestYoY ?? 0))[0];
    picked.push({
      id: `yoy_${g.id}`,
      groupId: g.id,
      ...(topSub ? { subgroupId: topSub.id } : {}),
      kicker: g.shortName,
      title: `${g.name} grubu ${periodFull} itibarıyla yıllık ${formatPct(g.latestYoY, 1)} artış düzeyinde.`,
      metric: `${formatPct(g.latestYoY, 1, true)} grup YoY`,
      detail: `Grup aylık ${formatPct(g.latestMoM, 1, true)} · Oca 2025 = 100 ${formatPct(g.cumulativeChange, 1, true)}`,
    });
  }

  return picked;
}

/**
 * Slices an `IndexReport` strictly at `targetPeriod` so point-in-time editorial PDF bulletins
 * (including charts, KPI strips, period-specific highlights, group/subgroup tables, and
 * historical time series) reflect only data available up to `targetPeriod` with zero future leakage.
 */
export function sliceIndexReportAtPeriod(
  report: PublicIndexReport,
  targetPeriod: string
): PublicIndexReport {
  if (!targetPeriod) {
    return report;
  }

  const targetIdx = report.headlineSeries.findIndex((pt) => pt.period === targetPeriod);
  if (targetIdx < 0) {
    return report;
  }

  const commentaryDataset = report.editorialMonthlySummaries
    ? { monthly_summaries: report.editorialMonthlySummaries }
    : undefined;

  // Even when targetPeriod === report.latestPeriod, prefer the monthly report's own highlights
  // if stored (falling back cleanly to report.headlineHighlights).
  if (targetPeriod === report.latestPeriod) {
    const status = resolveReportStatus(report, report.latestHeadline);
    const monthlyHighlights = resolveMonthlyHighlightsFromDataset(
      targetPeriod,
      status,
      report.groups,
      report.allSubgroups,
      report.headlineHighlights,
      commentaryDataset
    );
    return monthlyHighlights === report.headlineHighlights
      ? report
      : { ...report, headlineHighlights: monthlyHighlights };
  }

  const slicedHeadlineSeries = report.headlineSeries.slice(0, targetIdx + 1);
  const slicedPeriods = report.periods.slice(0, targetIdx + 1);
  const latestHeadline = slicedHeadlineSeries[slicedHeadlineSeries.length - 1];
  const previousHeadline = slicedHeadlineSeries[slicedHeadlineSeries.length - 2] ?? latestHeadline;
  const previousYearPeriod = getPreviousYearPeriod(targetPeriod);

  const latestWtPt =
    [...slicedHeadlineSeries].reverse().find((pt) => pt.webtufeMoM !== null) ?? null;
  const latestWebTufePeriod = latestWtPt?.period ?? targetPeriod;
  const latestWebTufeIsPrelim =
    latestWebTufePeriod === report.latestWebTufePeriod ? report.latestWebTufeIsPrelim : false;
  const isPreliminary =
    latestHeadline.tuikMoM === null ||
    (targetPeriod === report.latestWebTufePeriod && report.latestWebTufeIsPrelim);

  const targetYear = Number.parseInt(targetPeriod.slice(0, 4), 10);
  const slicedGroups: PublicExpenditureGroup[] = report.groups.map((g) => {
    const gSeries = g.series.filter((pt) => pt.period <= targetPeriod);
    const gLatest = gSeries[gSeries.length - 1];
    const gLatestIndex = gLatest?.index ?? g.latestIndex;
    const gCumulativeChange = Number((gLatestIndex - 100).toFixed(2));
    const gGroupYoYContrib = latestHeadline.groupYoYContrib[g.id] ?? null;

    const rawSubgroups: ExpenditureSubgroup[] = [];
    for (const sg of g.subgroups) {
      const sgSeries = sg.series.filter((pt) => pt.period <= targetPeriod);
      if (sgSeries.length === 0) continue;
      const sgLatest = sgSeries[sgSeries.length - 1];
      rawSubgroups.push({
        ...sg,
        series: sgSeries,
        latestIndex: sgLatest.index,
        cumulativeChange:
          sg.basePeriod === report.displayStartPeriod
            ? Number((sgLatest.index - 100).toFixed(2))
            : null,
        latestMoM: sgLatest.mom,
        latestYoY: sgLatest.yoy,
        headlineYoYContrib: null,
      });
    }

    // Allocate parent group YoY contribution across active subgroups proportionally to weight * YoY
    if (gGroupYoYContrib !== null && rawSubgroups.length > 0) {
      const weightedScores = rawSubgroups.map((sg) =>
        sg.latestYoY !== null ? (sg.intraGroupWeight / 100) * sg.latestYoY : 0
      );
      const scoreSum = weightedScores.reduce((acc, v) => acc + v, 0);
      if (Math.abs(scoreSum) > 1e-6) {
        rawSubgroups.forEach((sg, idx) => {
          if (sg.latestYoY !== null) {
            sg.headlineYoYContrib = Number(
              ((weightedScores[idx] / scoreSum) * gGroupYoYContrib).toFixed(2)
            );
          }
        });
      }
    }

    return {
      ...g,
      series: gSeries,
      subgroups: rawSubgroups,
      chainLinkYears: Number.isFinite(targetYear)
        ? g.chainLinkYears.filter((yr) => yr <= targetYear)
        : g.chainLinkYears,
      latestIndex: gLatestIndex,
      cumulativeChange: gCumulativeChange,
      latestMoM: gLatest?.mom ?? null,
      latestYoY: gLatest?.yoy ?? null,
    };
  });

  const allSubgroups = slicedGroups.flatMap((g) => g.subgroups);
  const latestIndex = latestHeadline.index;
  const cumulativeChange = Number((latestIndex - 100).toFixed(2));
  const latestFoodSubgroups =
    targetPeriod === report.latestWebTufePeriod ? report.latestFoodSubgroups : [];
  const periodStatus: MonthlyReportStatus = isPreliminary ? 'preliminary' : 'finalized';
  const fallbackPeriodHighlights = buildPeriodDeterministicHighlights(
    slicedGroups,
    allSubgroups,
    targetPeriod
  );
  const periodHeadlineHighlights = resolveMonthlyHighlightsFromDataset(
    targetPeriod,
    periodStatus,
    slicedGroups,
    allSubgroups,
    fallbackPeriodHighlights,
    commentaryDataset
  );

  return {
    ...report,
    displayMonthCount: slicedHeadlineSeries.length,
    periods: slicedPeriods,
    latestPeriod: targetPeriod,
    previousYearPeriod,
    chainLinkYears: Number.isFinite(targetYear)
      ? report.chainLinkYears.filter((yr) => yr <= targetYear)
      : report.chainLinkYears,
    latestIndex,
    cumulativeChange,
    latestWebTufePeriod,
    latestWebTufeIsPrelim,
    latestWebTufeYoY: latestWtPt?.webtufeYoY ?? null,
    latestWebTufeMoM: latestWtPt?.webtufeMoM ?? null,
    latestWebTufeFoodYoY: latestWtPt?.webtufeFoodYoY ?? null,
    latestWebTufeFoodMoM: latestWtPt?.webtufeFoodMoM ?? null,
    latestFoodSubgroups,
    dataQuality: {
      ...report.dataQuality,
      isPreliminary,
    },
    headlineHighlights: periodHeadlineHighlights,
    groups: slicedGroups,
    allSubgroups,
    totalSubgroupCount: allSubgroups.length,
    headlineSeries: slicedHeadlineSeries,
    latestHeadline,
    previousHeadline,
  };
}
