import type {
  ExcludedTuikGroup,
  ExpenditureSubgroup,
  GroupId,
  HeadlineHighlight,
  HeadlinePoint,
  IndexReport,
  PublicExpenditureGroup,
  PublicIndexReport,
  ReportMeta,
  ReportMetaGroup,
  SerializedPublicIndexReport,
  StoredMonthlyCommentaryEntry,
  WeightProfileId,
  WeightSourceMeta,
} from '../types';
import {
  isFiniteNumber,
  isGroupId,
  isPlainRecord,
  isValidPeriod,
} from './schemas';

export const REPORT_SCHEMA_VERSION = 1 as const;

function isWeightProfileId(value: unknown): value is WeightProfileId {
  return value === 'student_budget' || value === 'tuik_2026';
}

function isExcludedTuikGroup(value: unknown): value is ExcludedTuikGroup {
  return (
    isPlainRecord(value) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    isFiniteNumber(value.weight)
  );
}

function isWeightSourceMeta(value: unknown): value is WeightSourceMeta {
  return (
    isPlainRecord(value) &&
    (value.status === 'collecting' || value.status === 'active') &&
    isFiniteNumber(value.responseCount) &&
    isFiniteNumber(value.minResponses) &&
    typeof value.isProxy === 'boolean' &&
    typeof value.shortLabel === 'string' &&
    typeof value.detailLabel === 'string'
  );
}

function isReportMetaGroup(value: unknown): value is ReportMetaGroup {
  return (
    isPlainRecord(value) &&
    isGroupId(value.id) &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    typeof value.shortName === 'string' &&
    typeof value.color === 'string' &&
    isFiniteNumber(value.studentBudgetWeight) &&
    isFiniteNumber(value.tuik2026NormalizedWeight) &&
    isFiniteNumber(value.tuik2026OriginalWeight)
  );
}

function isPublicGroup(value: unknown): value is PublicExpenditureGroup {
  if (!isPlainRecord(value)) return false;
  return (
    isGroupId(value.id) &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    typeof value.shortName === 'string' &&
    typeof value.tuikGroupName === 'string' &&
    typeof value.color === 'string' &&
    typeof value.description === 'string' &&
    isFiniteNumber(value.tuik2026OriginalWeight) &&
    isFiniteNumber(value.tuik2026NormalizedWeight) &&
    isFiniteNumber(value.studentBudgetWeight) &&
    Array.isArray(value.subgroups) &&
    Array.isArray(value.chainLinkYears) &&
    value.chainLinkYears.every(isFiniteNumber) &&
    Array.isArray(value.series) &&
    value.series.length > 0 &&
    isPlainRecord(value.monthlyIndex) &&
    isFiniteNumber(value.latestIndex) &&
    isFiniteNumber(value.cumulativeChange)
  );
}

function isHeadlinePoint(value: unknown): value is HeadlinePoint {
  return (
    isPlainRecord(value) &&
    isValidPeriod(value.period) &&
    typeof value.label === 'string' &&
    isFiniteNumber(value.index) &&
    isPlainRecord(value.groupIndices) &&
    isPlainRecord(value.groupYoY) &&
    isPlainRecord(value.groupMoM) &&
    isPlainRecord(value.groupYoYContrib)
  );
}

function stripEditorialSummariesForProfile(
  summaries: Record<string, StoredMonthlyCommentaryEntry> | undefined,
  profile: WeightProfileId
): Record<string, StoredMonthlyCommentaryEntry> | undefined {
  if (!summaries) return undefined;
  const out: Record<string, StoredMonthlyCommentaryEntry> = {};
  for (const [period, entry] of Object.entries(summaries)) {
    const trimmed: StoredMonthlyCommentaryEntry = {
      period: entry.period,
      status: entry.status,
    };
    const text = entry[profile];
    if (typeof text === 'string' && text.trim().length > 0) {
      trimmed[profile] = text;
    }
    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
      trimmed.highlights = entry.highlights;
    }
    out[period] = trimmed;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Projects a full engine `IndexReport` into the minimal public aggregate payload
 * written to `public/data/report-<profile>.json`.
 *
 * Uses an explicit allowlist so raw `allItems`, `group.items`, and raw price
 * observations can never leak into published client payloads.
 */
export function serializePublicIndexReport(
  report: IndexReport | PublicIndexReport
): SerializedPublicIndexReport {
  const groups: PublicExpenditureGroup[] = report.groups.map((g) => ({
    id: g.id,
    code: g.code,
    name: g.name,
    shortName: g.shortName,
    tuikGroupName: g.tuikGroupName,
    color: g.color,
    description: g.description,
    tuik2026OriginalWeight: g.tuik2026OriginalWeight,
    tuik2026NormalizedWeight: g.tuik2026NormalizedWeight,
    studentBudgetWeight: g.studentBudgetWeight,
    subgroups: g.subgroups.map((sg) => ({
      id: sg.id,
      groupId: sg.groupId,
      code: sg.code,
      name: sg.name,
      shortName: sg.shortName,
      description: sg.description,
      dataOrigin: sg.dataOrigin,
      intraGroupWeight: sg.intraGroupWeight,
      headlineWeight: sg.headlineWeight,
      basePeriod: sg.basePeriod,
      series: sg.series,
      latestIndex: sg.latestIndex,
      cumulativeChange: sg.cumulativeChange,
      latestMoM: sg.latestMoM,
      latestYoY: sg.latestYoY,
      headlineYoYContrib: sg.headlineYoYContrib,
      underlyingSeriesCount: sg.underlyingSeriesCount,
    })),
    chainLinkYears: [...g.chainLinkYears],
    series: g.series,
    monthlyIndex: g.monthlyIndex,
    latestIndex: g.latestIndex,
    cumulativeChange: g.cumulativeChange,
    latestMoM: g.latestMoM,
    latestYoY: g.latestYoY,
  }));

  const editorialMonthlySummaries = stripEditorialSummariesForProfile(
    report.editorialMonthlySummaries,
    report.weightProfile
  );

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    displayStartPeriod: report.displayStartPeriod,
    displayMonthCount: report.displayMonthCount,
    latestPeriod: report.latestPeriod,
    previousYearPeriod: report.previousYearPeriod,
    lastDataUpdated: report.lastDataUpdated,
    chainLinkYears: [...report.chainLinkYears],
    stagedChainSeriesCount: report.stagedChainSeriesCount,
    latestIndex: report.latestIndex,
    cumulativeChange: report.cumulativeChange,
    latestWebTufePeriod: report.latestWebTufePeriod,
    latestWebTufeIsPrelim: report.latestWebTufeIsPrelim,
    latestWebTufeYoY: report.latestWebTufeYoY,
    latestWebTufeMoM: report.latestWebTufeMoM,
    latestWebTufeFoodYoY: report.latestWebTufeFoodYoY,
    latestWebTufeFoodMoM: report.latestWebTufeFoodMoM,
    latestFoodSubgroups: report.latestFoodSubgroups,
    weightProfile: report.weightProfile,
    weightSource: report.weightSource,
    dataQuality: report.dataQuality,
    headlineHighlights: report.headlineHighlights,
    groups,
    totalSubgroupCount: report.totalSubgroupCount,
    headlineSeries: report.headlineSeries,
    totalSeriesCount: report.totalSeriesCount,
    indexedSeriesCount: report.indexedSeriesCount,
    totalObservationCount: report.totalObservationCount,
    coveredTuikWeightTotal: report.coveredTuikWeightTotal,
    excludedTuikGroups: report.excludedTuikGroups.map((ex) => ({
      name: ex.name,
      weight: ex.weight,
    })),
    ...(editorialMonthlySummaries ? { editorialMonthlySummaries } : {}),
  };
}

/**
 * Extracts lightweight calibration & shell metadata written to `public/data/report-meta.json`
 * for routes like `/referanslar` that do not require time-series or subgroup data.
 */
export function buildReportMeta(report: IndexReport | PublicIndexReport): ReportMeta {
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    latestPeriod: report.latestPeriod,
    lastDataUpdated: report.lastDataUpdated,
    weightSource: report.weightSource,
    coveredTuikWeightTotal: report.coveredTuikWeightTotal,
    excludedTuikGroups: report.excludedTuikGroups.map((ex) => ({
      name: ex.name,
      weight: ex.weight,
    })),
    groups: report.groups.map((g) => ({
      id: g.id as GroupId,
      code: g.code,
      name: g.name,
      shortName: g.shortName,
      color: g.color,
      studentBudgetWeight: g.studentBudgetWeight,
      tuik2026NormalizedWeight: g.tuik2026NormalizedWeight,
      tuik2026OriginalWeight: g.tuik2026OriginalWeight,
    })),
  };
}

/**
 * Validates and hydrates a serialized public report JSON back into a `PublicIndexReport`,
 * reconstructing redundant derived fields (`periods`, `allSubgroups`, `latestHeadline`,
 * `previousHeadline`).
 */
export function parseAndHydratePublicReport(
  raw: unknown,
  expectedProfile?: WeightProfileId
): PublicIndexReport {
  if (!isPlainRecord(raw)) {
    throw new Error('Precomputed report payload must be a JSON object');
  }
  if (raw.schemaVersion !== REPORT_SCHEMA_VERSION) {
    throw new Error(`Unsupported report schemaVersion: ${String(raw.schemaVersion)}`);
  }
  if (!isWeightProfileId(raw.weightProfile)) {
    throw new Error(`Invalid weightProfile: ${String(raw.weightProfile)}`);
  }
  if (expectedProfile && raw.weightProfile !== expectedProfile) {
    throw new Error(
      `Weight profile mismatch: expected ${expectedProfile}, received ${raw.weightProfile}`
    );
  }
  if (raw.displayStartPeriod !== '2025-01' || !isValidPeriod(raw.latestPeriod)) {
    throw new Error('Invalid report period bounds');
  }
  if (
    !Array.isArray(raw.headlineSeries) ||
    raw.headlineSeries.length === 0 ||
    !raw.headlineSeries.every(isHeadlinePoint)
  ) {
    throw new Error('Invalid or empty headlineSeries in precomputed report');
  }
  if (
    !Array.isArray(raw.groups) ||
    raw.groups.length === 0 ||
    !raw.groups.every(isPublicGroup)
  ) {
    throw new Error('Invalid or empty groups in precomputed report');
  }
  if (
    !isWeightSourceMeta(raw.weightSource) ||
    !isPlainRecord(raw.dataQuality) ||
    !isFiniteNumber(raw.coveredTuikWeightTotal) ||
    !Array.isArray(raw.excludedTuikGroups) ||
    !raw.excludedTuikGroups.every(isExcludedTuikGroup)
  ) {
    throw new Error('Invalid metadata or quality fields in precomputed report');
  }

  const serialized = raw as unknown as SerializedPublicIndexReport;
  const headlineSeries = serialized.headlineSeries;
  const latestHeadline = headlineSeries[headlineSeries.length - 1];
  const previousHeadline = headlineSeries[headlineSeries.length - 2] ?? latestHeadline;
  const periods = headlineSeries.map((pt) => pt.period);
  const allSubgroups: ExpenditureSubgroup[] = serialized.groups.flatMap((g) => g.subgroups);
  const headlineHighlights: HeadlineHighlight[] = Array.isArray(serialized.headlineHighlights)
    ? serialized.headlineHighlights
    : [];

  return {
    displayStartPeriod: serialized.displayStartPeriod,
    displayMonthCount: serialized.displayMonthCount,
    periods,
    latestPeriod: serialized.latestPeriod,
    previousYearPeriod: serialized.previousYearPeriod,
    lastDataUpdated: serialized.lastDataUpdated,
    chainLinkYears: serialized.chainLinkYears,
    stagedChainSeriesCount: serialized.stagedChainSeriesCount,
    latestIndex: serialized.latestIndex,
    cumulativeChange: serialized.cumulativeChange,
    latestWebTufePeriod: serialized.latestWebTufePeriod,
    latestWebTufeIsPrelim: serialized.latestWebTufeIsPrelim,
    latestWebTufeYoY: serialized.latestWebTufeYoY,
    latestWebTufeMoM: serialized.latestWebTufeMoM,
    latestWebTufeFoodYoY: serialized.latestWebTufeFoodYoY,
    latestWebTufeFoodMoM: serialized.latestWebTufeFoodMoM,
    latestFoodSubgroups: serialized.latestFoodSubgroups,
    weightProfile: serialized.weightProfile,
    weightSource: serialized.weightSource,
    dataQuality: serialized.dataQuality,
    headlineHighlights,
    groups: serialized.groups,
    allSubgroups,
    totalSubgroupCount: allSubgroups.length,
    headlineSeries,
    latestHeadline,
    previousHeadline,
    totalSeriesCount: serialized.totalSeriesCount,
    indexedSeriesCount: serialized.indexedSeriesCount,
    totalObservationCount: serialized.totalObservationCount,
    coveredTuikWeightTotal: serialized.coveredTuikWeightTotal,
    excludedTuikGroups: serialized.excludedTuikGroups,
    ...(serialized.editorialMonthlySummaries
      ? { editorialMonthlySummaries: serialized.editorialMonthlySummaries }
      : {}),
  };
}

/**
 * Validates lightweight `public/data/report-meta.json` payloads at runtime.
 */
export function parseReportMeta(raw: unknown): ReportMeta {
  if (!isPlainRecord(raw)) {
    throw new Error('Precomputed report metadata must be a JSON object');
  }
  if (raw.schemaVersion !== REPORT_SCHEMA_VERSION) {
    throw new Error(`Unsupported report metadata schemaVersion: ${String(raw.schemaVersion)}`);
  }
  if (
    !isValidPeriod(raw.latestPeriod) ||
    typeof raw.lastDataUpdated !== 'string' ||
    !isWeightSourceMeta(raw.weightSource) ||
    !isFiniteNumber(raw.coveredTuikWeightTotal) ||
    !Array.isArray(raw.excludedTuikGroups) ||
    !raw.excludedTuikGroups.every(isExcludedTuikGroup) ||
    !Array.isArray(raw.groups) ||
    raw.groups.length === 0 ||
    !raw.groups.every(isReportMetaGroup)
  ) {
    throw new Error('Invalid report metadata payload structure');
  }

  return raw as unknown as ReportMeta;
}
