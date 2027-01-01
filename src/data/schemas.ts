import type { ConfidenceLevel, GroupId, WebTufeSubgroup } from '../types';

export const GROUP_IDS: readonly GroupId[] = [
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim_kampus',
] as const;

const GROUP_ID_SET: ReadonlySet<string> = new Set(GROUP_IDS);

export const CONFIDENCE_LEVELS: readonly ConfidenceLevel[] = [
  'verified',
  'webtufe',
  'press_reported',
  'catalog_archive',
  'community_reported',
  'community_estimate',
] as const;

const CONFIDENCE_LEVEL_SET: ReadonlySet<string> = new Set(CONFIDENCE_LEVELS);

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || isFiniteNumber(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null | undefined {
  return value === undefined || value === null || isFiniteNumber(value);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

export function isValidPeriod(value: unknown): value is string {
  return typeof value === 'string' && PERIOD_RE.test(value);
}

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value);
}

export function isGroupId(value: unknown): value is GroupId {
  return typeof value === 'string' && GROUP_ID_SET.has(value);
}

export function isConfidenceLevel(value: unknown): value is ConfidenceLevel {
  return typeof value === 'string' && CONFIDENCE_LEVEL_SET.has(value);
}

// ============================================================================
// Web TÜFE & Weights Dataset (`data/webtufe_and_weights.json`)
// ============================================================================

export interface WebTufeMonthlyPoint {
  period: string;
  mom: number;
}

export interface WebTufeMonthlySubgroup extends WebTufeSubgroup {
  monthly: WebTufeMonthlyPoint[];
}

export interface WebTufeMainGroupMonthlyPoint {
  period: string;
  mom: number;
  yoy?: number | null;
}

export interface WebTufeMainGroupMonthly extends WebTufeSubgroup {
  monthly: WebTufeMainGroupMonthlyPoint[];
}

export interface WebTufeMonthlyRow {
  period: string;
  wt_mom: number;
  wt_yoy?: number | null;
  tuik_mom?: number | null;
  tuik_yoy?: number | null;
  food_wt_mom?: number | null;
  food_wt_yoy?: number | null;
  food_tuik_mom?: number | null;
  food_tuik_yoy?: number | null;
  apparel_wt_mom?: number | null;
  apparel_wt_yoy?: number | null;
  apparel_tuik_yoy?: number | null;
  comms_wt_mom?: number | null;
  comms_wt_yoy?: number | null;
  comms_tuik_yoy?: number | null;
  alctob_wt_mom?: number | null;
  alctob_wt_yoy?: number | null;
  alctob_tuik_yoy?: number | null;
  prelim?: boolean;
  prelim_as_of_date?: string | null;
}

export interface WebTufeExcludedGroup {
  name: string;
  weight: number;
}

export interface TuikAnnualWeights {
  gida_alkolsuz: number;
  ulastirma: number;
  konut: number;
  lokanta_konaklama: number;
  giyim_ayakkabi: number;
  eglence_spor_kultur: number;
  bilgi_iletisim: number;
  alkol_tutun: number;
  egitim: number;
  covered_total: number;
  excluded_groups: WebTufeExcludedGroup[];
  [key: string]: unknown;
}

export interface WebTufeMetadata {
  schema_version?: number;
  as_of_period?: string;
  fetched_at?: string;
  prelim_as_of_date?: string | null;
  latest_webtufe_period?: string;
  latest_subgroups_period?: string;
  source_webtufe?: string;
  source_tuik_weights?: string;
  source_student_weights?: string;
}

export interface WebTufeDataset {
  metadata?: WebTufeMetadata;
  tuik_2026_weights: TuikAnnualWeights;
  tuik_weights_by_year?: Record<string, TuikAnnualWeights>;
  webtufe_monthly: WebTufeMonthlyRow[];
  webtufe_main_groups_latest?: WebTufeMainGroupMonthly[];
  webtufe_food_subgroups_latest?: WebTufeSubgroup[];
  webtufe_apparel_subgroups_latest?: WebTufeSubgroup[];
  webtufe_apparel_subgroups_monthly_latest?: WebTufeMonthlySubgroup[];
  webtufe_alctob_subgroups_latest?: WebTufeSubgroup[];
  webtufe_alctob_subgroups_monthly_latest?: WebTufeMonthlySubgroup[];
  webtufe_comms_subgroups_latest?: WebTufeSubgroup[];
  webtufe_comms_subgroups_monthly_latest?: WebTufeMonthlySubgroup[];
  /** Legacy transition aliases retained while downstream validators complete migration */
  webtufe_food_subgroups_dec_2026?: WebTufeSubgroup[];
  webtufe_apparel_subgroups_dec_2026?: WebTufeSubgroup[];
  webtufe_apparel_subgroups_monthly_dec_2026?: WebTufeMonthlySubgroup[];
  webtufe_alctob_subgroups_dec_2026?: WebTufeSubgroup[];
  webtufe_alctob_subgroups_monthly_dec_2026?: WebTufeMonthlySubgroup[];
  webtufe_comms_subgroups_dec_2026?: WebTufeSubgroup[];
}

export function isWebTufeMonthlyPoint(value: unknown): value is WebTufeMonthlyPoint {
  if (!isPlainRecord(value)) return false;
  return isValidPeriod(value.period) && isFiniteNumber(value.mom);
}

export function isWebTufeSubgroup(value: unknown): value is WebTufeSubgroup {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    isFiniteNumber(value.weight) &&
    value.weight > 0 &&
    isFiniteNumber(value.mom) &&
    isFiniteNumber(value.yoy) &&
    isFiniteNumber(value.yoy_contrib)
  );
}

export function isWebTufeMonthlySubgroup(value: unknown): value is WebTufeMonthlySubgroup {
  if (!isWebTufeSubgroup(value)) return false;
  const record = value as unknown as Record<string, unknown>;
  return (
    Array.isArray(record.monthly) &&
    record.monthly.length > 0 &&
    record.monthly.every(isWebTufeMonthlyPoint)
  );
}

export function isWebTufeExcludedGroup(value: unknown): value is WebTufeExcludedGroup {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    isFiniteNumber(value.weight) &&
    value.weight > 0
  );
}

const WEBTUFE_OPTIONAL_NUMERIC_FIELDS = [
  'wt_yoy',
  'tuik_mom',
  'tuik_yoy',
  'food_wt_mom',
  'food_wt_yoy',
  'food_tuik_mom',
  'food_tuik_yoy',
  'apparel_wt_mom',
  'apparel_wt_yoy',
  'apparel_tuik_yoy',
  'comms_wt_mom',
  'comms_wt_yoy',
  'comms_tuik_yoy',
  'alctob_wt_mom',
  'alctob_wt_yoy',
  'alctob_tuik_yoy',
] as const;

export function isWebTufeMonthlyRow(value: unknown): value is WebTufeMonthlyRow {
  if (!isPlainRecord(value)) return false;
  if (!isValidPeriod(value.period) || !isFiniteNumber(value.wt_mom)) return false;
  if (value.prelim !== undefined && typeof value.prelim !== 'boolean') return false;
  if (
    value.prelim_as_of_date !== undefined &&
    value.prelim_as_of_date !== null &&
    !isValidIsoDate(value.prelim_as_of_date)
  ) {
    return false;
  }
  return WEBTUFE_OPTIONAL_NUMERIC_FIELDS.every((field) => isNullableFiniteNumber(value[field]));
}

export function isWebTufeDataset(value: unknown): value is WebTufeDataset {
  if (!isPlainRecord(value)) return false;
  if (value.metadata !== undefined && !isPlainRecord(value.metadata)) return false;
  if (!isPlainRecord(value.tuik_2026_weights)) return false;
  if (!isFiniteNumber(value.tuik_2026_weights.covered_total)) return false;
  if (
    !Array.isArray(value.tuik_2026_weights.excluded_groups) ||
    !value.tuik_2026_weights.excluded_groups.every(isWebTufeExcludedGroup)
  ) {
    return false;
  }
  if (
    !Array.isArray(value.webtufe_monthly) ||
    value.webtufe_monthly.length === 0 ||
    !value.webtufe_monthly.every(isWebTufeMonthlyRow)
  ) {
    return false;
  }
  return true;
}

export function parseWebTufeDataset(value: unknown): WebTufeDataset {
  if (!isWebTufeDataset(value)) {
    throw new Error('Invalid webtufe_and_weights.json dataset structure');
  }
  return value;
}

function readSubgroupArray<T>(
  dataset: unknown,
  primaryKey: string,
  legacyKey: string | null,
  guard: (item: unknown) => item is T
): T[] {
  if (!isPlainRecord(dataset)) return [];
  const primary = dataset[primaryKey];
  if (Array.isArray(primary)) {
    return primary.filter(guard);
  }
  if (legacyKey) {
    const legacy = dataset[legacyKey];
    if (Array.isArray(legacy)) {
      return legacy.filter(guard);
    }
  }
  return [];
}

/** Period-independent accessor preferring `webtufe_food_subgroups_latest` over legacy `*_dec_2026`. */
export function getLatestWebTufeFoodSubgroups(dataset: unknown): WebTufeSubgroup[] {
  return readSubgroupArray(
    dataset,
    'webtufe_food_subgroups_latest',
    'webtufe_food_subgroups_dec_2026',
    isWebTufeSubgroup
  );
}

/** Period-independent accessor preferring `webtufe_apparel_subgroups_monthly_latest` over legacy `*_dec_2026`. */
export function getLatestWebTufeApparelSubgroupsMonthly(dataset: unknown): WebTufeMonthlySubgroup[] {
  return readSubgroupArray(
    dataset,
    'webtufe_apparel_subgroups_monthly_latest',
    'webtufe_apparel_subgroups_monthly_dec_2026',
    isWebTufeMonthlySubgroup
  );
}

/** Period-independent accessor preferring `webtufe_alctob_subgroups_monthly_latest` over legacy `*_dec_2026`. */
export function getLatestWebTufeAlctobSubgroupsMonthly(dataset: unknown): WebTufeMonthlySubgroup[] {
  return readSubgroupArray(
    dataset,
    'webtufe_alctob_subgroups_monthly_latest',
    'webtufe_alctob_subgroups_monthly_dec_2026',
    isWebTufeMonthlySubgroup
  );
}

/** Period-independent accessor for `webtufe_comms_subgroups_monthly_latest`. */
export function getLatestWebTufeCommsSubgroupsMonthly(dataset: unknown): WebTufeMonthlySubgroup[] {
  return readSubgroupArray(
    dataset,
    'webtufe_comms_subgroups_monthly_latest',
    null,
    isWebTufeMonthlySubgroup
  );
}

const TUIK_WEIGHT_GROUP_KEYS = [
  'gida_alkolsuz',
  'ulastirma',
  'konut',
  'lokanta_konaklama',
  'giyim_ayakkabi',
  'eglence_spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim',
] as const;

export function isTuikAnnualWeights(value: unknown): value is TuikAnnualWeights {
  if (!isPlainRecord(value)) return false;
  if (!isFiniteNumber(value.covered_total)) return false;
  if (!Array.isArray(value.excluded_groups) || !value.excluded_groups.every(isWebTufeExcludedGroup)) {
    return false;
  }
  return TUIK_WEIGHT_GROUP_KEYS.every((k) => isFiniteNumber(value[k]) && (value[k] as number) > 0);
}

/**
 * Resolves official TÜİK COICOP-2018 weights for the requested calendar year from
 * `tuik_weights_by_year` (preferring exact year match, then latest year <= targetYear),
 * seamlessly falling back to `tuik_2026_weights`.
 */
export function getTuikWeightsForYear(
  dataset: unknown,
  targetYear: number | string
): { year: string; weights: TuikAnnualWeights } {
  if (!isPlainRecord(dataset)) {
    throw new Error('Invalid webtufe_and_weights dataset when resolving TÜİK weights');
  }
  const targetNum = typeof targetYear === 'number' ? targetYear : Number.parseInt(String(targetYear), 10);
  const byYear = dataset.tuik_weights_by_year;
  if (isPlainRecord(byYear)) {
    const exactKey = String(targetNum);
    if (isTuikAnnualWeights(byYear[exactKey])) {
      return { year: exactKey, weights: byYear[exactKey] };
    }
    const validYears = Object.keys(byYear)
      .filter((k) => /^\d{4}$/.test(k) && isTuikAnnualWeights(byYear[k]))
      .map((k) => Number.parseInt(k, 10))
      .sort((a, b) => a - b);
    if (validYears.length > 0) {
      const leYears = Number.isFinite(targetNum) ? validYears.filter((y) => y <= targetNum) : [];
      const chosen = leYears.length > 0 ? leYears[leYears.length - 1] : validYears[validYears.length - 1];
      const key = String(chosen);
      return { year: key, weights: byYear[key] as TuikAnnualWeights };
    }
  }
  if (isTuikAnnualWeights(dataset.tuik_2026_weights)) {
    return { year: '2026', weights: dataset.tuik_2026_weights };
  }
  throw new Error('No valid TÜİK weights found in webtufe_and_weights dataset');
}

export function isWebTufeMainGroupMonthly(value: unknown): value is WebTufeMainGroupMonthly {
  if (!isWebTufeSubgroup(value)) return false;
  const record = value as unknown as Record<string, unknown>;
  return (
    Array.isArray(record.monthly) &&
    record.monthly.length > 0 &&
    record.monthly.every(
      (pt) =>
        isPlainRecord(pt) &&
        isValidPeriod(pt.period) &&
        isFiniteNumber(pt.mom) &&
        isNullableFiniteNumber(pt.yoy)
    )
  );
}

/** Period-independent accessor for all 13 Web TÜFE main COICOP groups. */
export function getLatestWebTufeMainGroups(dataset: unknown): WebTufeMainGroupMonthly[] {
  return readSubgroupArray(
    dataset,
    'webtufe_main_groups_latest',
    null,
    isWebTufeMainGroupMonthly
  );
}

export type WebTufeSubgroupDomain = 'food' | 'apparel' | 'alctob' | 'comms';

/** Period-independent summary accessor preferring `webtufe_<domain>_subgroups_latest`. */
export function getLatestWebTufeSubgroupsSummary(
  dataset: unknown,
  domain: WebTufeSubgroupDomain
): WebTufeSubgroup[] {
  return readSubgroupArray(
    dataset,
    `webtufe_${domain}_subgroups_latest`,
    `webtufe_${domain}_subgroups_dec_2026`,
    isWebTufeSubgroup
  );
}

// ============================================================================
// Prices Dataset (`data/prices.json`)
// ============================================================================

export interface RawPriceObservation {
  date: string;
  price: number;
  period?: string;
  price_min?: number;
  price_max?: number;
  confidence: ConfidenceLevel;
  source?: string;
  note?: string;
}

export interface RawPriceItem {
  id: string;
  name: string;
  unit?: string;
  source?: string;
  campus?: string;
  observations: RawPriceObservation[];
}

export interface RawPriceCategory {
  label?: string;
  unit?: string;
  source?: string;
  notes?: string;
  items?: RawPriceItem[];
}

export interface PricesDataset {
  metadata?: {
    project?: string;
    generated_at?: string;
    currency?: string;
    coverage?: string;
    notes?: string;
  };
  categories: Record<string, RawPriceCategory>;
}

export function isRawPriceObservation(value: unknown): value is RawPriceObservation {
  if (!isPlainRecord(value)) return false;
  return (
    isValidIsoDate(value.date) &&
    isFiniteNumber(value.price) &&
    value.price > 0 &&
    isConfidenceLevel(value.confidence) &&
    isOptionalString(value.period) &&
    isOptionalFiniteNumber(value.price_min) &&
    isOptionalFiniteNumber(value.price_max) &&
    isOptionalString(value.source) &&
    isOptionalString(value.note)
  );
}

export function isRawPriceItem(value: unknown): value is RawPriceItem {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    isOptionalString(value.unit) &&
    isOptionalString(value.source) &&
    isOptionalString(value.campus) &&
    Array.isArray(value.observations) &&
    value.observations.every(isRawPriceObservation)
  );
}

export function isRawPriceCategory(value: unknown): value is RawPriceCategory {
  if (!isPlainRecord(value)) return false;
  return (
    isOptionalString(value.label) &&
    isOptionalString(value.unit) &&
    isOptionalString(value.source) &&
    isOptionalString(value.notes) &&
    (value.items === undefined ||
      (Array.isArray(value.items) && value.items.every(isRawPriceItem)))
  );
}

export function isPricesDataset(value: unknown): value is PricesDataset {
  if (!isPlainRecord(value)) return false;
  if (value.metadata !== undefined && !isPlainRecord(value.metadata)) return false;
  if (!isPlainRecord(value.categories)) return false;
  const categories = Object.values(value.categories);
  return categories.length > 0 && categories.every(isRawPriceCategory);
}

export function parsePricesDataset(value: unknown): PricesDataset {
  if (!isPricesDataset(value)) {
    throw new Error('Invalid prices.json dataset structure');
  }
  return value;
}

// ============================================================================
// Survey Weights Dataset (`data/survey/weights.json`)
// ============================================================================

export interface SurveyUncertaintyEntry {
  mean: number;
  raw_mean?: number;
  median: number;
  std_dev?: number;
  sd?: number;
  se?: number;
  ci95_margin?: number;
  ci95_low?: number;
  ci95_high?: number;
  df?: number;
  t_critical?: number;
}

export interface SurveyWeightsDataset {
  schema_version?: number;
  generated_at?: string | null;
  response_count: number;
  min_responses: number;
  status: 'collecting' | 'active';
  method?: string;
  methodology?: Record<string, unknown> | null;
  weights: Record<string, number> | null;
  preliminary_weights?: Record<string, number> | null;
  plutocratic_weights?: Record<string, number> | null;
  uncertainty?: Record<string, SurveyUncertaintyEntry> | null;
  anomaly_report?: Record<string, unknown> | null;
}

function isNumericWeightMap(value: unknown): value is Record<string, number> {
  if (!isPlainRecord(value)) return false;
  const entries = Object.values(value);
  return entries.length > 0 && entries.every((v) => isFiniteNumber(v) && v >= 0 && v <= 100);
}

export function isSurveyUncertaintyEntry(value: unknown): value is SurveyUncertaintyEntry {
  if (!isPlainRecord(value)) return false;
  return (
    isFiniteNumber(value.mean) &&
    isOptionalFiniteNumber(value.raw_mean) &&
    isFiniteNumber(value.median) &&
    isOptionalFiniteNumber(value.std_dev) &&
    isOptionalFiniteNumber(value.sd) &&
    isOptionalFiniteNumber(value.se) &&
    isOptionalFiniteNumber(value.ci95_margin) &&
    isOptionalFiniteNumber(value.ci95_low) &&
    isOptionalFiniteNumber(value.ci95_high) &&
    isOptionalFiniteNumber(value.df) &&
    isOptionalFiniteNumber(value.t_critical)
  );
}

export function isSurveyWeightsDataset(value: unknown): value is SurveyWeightsDataset {
  if (!isPlainRecord(value)) return false;
  if (value.schema_version !== undefined && !isFiniteNumber(value.schema_version)) return false;
  if (
    value.generated_at !== undefined &&
    value.generated_at !== null &&
    typeof value.generated_at !== 'string'
  ) {
    return false;
  }
  if (!isFiniteNumber(value.response_count) || value.response_count < 0) return false;
  if (!isFiniteNumber(value.min_responses) || value.min_responses <= 0) return false;
  if (value.status !== 'collecting' && value.status !== 'active') return false;
  if (!isOptionalString(value.method)) return false;
  if (value.methodology !== undefined && value.methodology !== null && !isPlainRecord(value.methodology)) {
    return false;
  }
  if (value.weights !== null && !isNumericWeightMap(value.weights)) return false;
  if (
    value.preliminary_weights !== undefined &&
    value.preliminary_weights !== null &&
    !isNumericWeightMap(value.preliminary_weights)
  ) {
    return false;
  }
  if (
    value.plutocratic_weights !== undefined &&
    value.plutocratic_weights !== null &&
    !isNumericWeightMap(value.plutocratic_weights)
  ) {
    return false;
  }
  if (value.uncertainty !== undefined && value.uncertainty !== null) {
    if (!isPlainRecord(value.uncertainty)) return false;
    if (!Object.values(value.uncertainty).every(isSurveyUncertaintyEntry)) return false;
  }
  if (value.anomaly_report !== undefined && value.anomaly_report !== null && !isPlainRecord(value.anomaly_report)) {
    return false;
  }
  return true;
}

export function parseSurveyWeightsDataset(value: unknown): SurveyWeightsDataset {
  if (!isSurveyWeightsDataset(value)) {
    throw new Error('Invalid survey/weights.json dataset structure');
  }
  return value;
}
