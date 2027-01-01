import pricesJson from '../../data/prices.json';
import surveyWeightsJson from '../../data/survey/weights.json';
import webtufeJson from '../../data/webtufe_and_weights.json';
import surveyRules from '../../shared/survey_rules.json';
import type {
  DataQualityMetrics,
  ExpenditureGroup,
  ExpenditureSubgroup,
  GroupId,
  GroupSeriesPoint,
  HeadlineHighlight,
  HeadlinePoint,
  IndexReport,
  ItemSeriesPoint,
  PriceObservation,
  SubgroupSeriesPoint,
  TrackedItem,
  WebTufeSubgroup,
  WeightProfileId,
  WeightSourceMeta,
} from '../types';
import { formatNumber, formatPct, formatPeriodShort } from '../utils/format';
import { CALIBRATION_WEIGHT_BY_GROUP } from './academicCalibration';
import {
  getEditorialMonthlySummariesForProfile,
  resolveDailyHighlights,
} from './editorialCommentary';
import {
  buildAllItemDefinitions,
  type InterpolationMode,
  type ItemDefinition,
  type WebTufeChainIndices,
} from './itemRegistry';
import {
  getLatestWebTufeApparelSubgroupsMonthly,
  getLatestWebTufeFoodSubgroups,
  GROUP_IDS,
  isFiniteNumber,
  isGroupId,
  isPlainRecord,
  isValidPeriod,
  parsePricesDataset,
  parseSurveyWeightsDataset,
  parseWebTufeDataset,
  type PricesDataset,
  type SurveyWeightsDataset,
  type WebTufeDataset,
  type WebTufeMonthlyRow,
} from './schemas';
import {
  buildWebTufeApparelSubgroups,
  normalizeSubgroupWeightsTo100,
  SUBGROUP_SPECS,
} from './subgroupCatalog';

export const DISPLAY_START_PERIOD = '2025-01' as const;
export const FIRST_CHAIN_LINK_YEAR = 2027;

const INTERNAL_START_YEAR = 2023;
const INTERNAL_BASE_PERIOD = '2023-01';

const ALL_GROUP_IDS: GroupId[] = [...GROUP_IDS];

const COICOP_KEY_TO_GROUP_ID: Record<string, GroupId> = Object.fromEntries(
  Object.entries(surveyRules.GROUP_KEY_TO_CANONICAL_GROUP_ID).filter((entry): entry is [string, GroupId] =>
    isGroupId(entry[1])
  )
);

const DEFAULT_MIN_SURVEY_RESPONSES =
  typeof surveyRules.MIN_RESPONSES === 'number' && surveyRules.MIN_RESPONSES > 0
    ? surveyRules.MIN_RESPONSES
    : 50;

export function nextJanuaryAfter(period: string): string {
  const year = Number.parseInt(period.slice(0, 4), 10);
  if (!Number.isFinite(year)) {
    return `${FIRST_CHAIN_LINK_YEAR}-01`;
  }
  return `${year + 1}-01`;
}

export function previousPeriod(period: string): string {
  const [y, m] = period.split('-').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    return DISPLAY_START_PERIOD;
  }
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

// Dynamic monthly periods: internal calculation starts at 2023-01 (for accurate 2025 YoY),
// while all exported report series start at DISPLAY_START_PERIOD (2025-01 = 100).
function detectLatestPeriod(rawWebTufe: unknown): string {
  let maxPeriod: string = DISPLAY_START_PERIOD;
  if (isPlainRecord(rawWebTufe) && Array.isArray(rawWebTufe.webtufe_monthly)) {
    for (const row of rawWebTufe.webtufe_monthly) {
      if (isPlainRecord(row) && isValidPeriod(row.period) && row.period > maxPeriod) {
        maxPeriod = row.period;
      }
    }
  }
  return maxPeriod;
}

function detectLastDataUpdated(rawPrices: unknown, rawWebTufe: unknown, latestPeriod: string): string {
  const candidates: string[] = [];
  if (isPlainRecord(rawPrices) && isPlainRecord(rawPrices.metadata) && typeof rawPrices.metadata.generated_at === 'string') {
    candidates.push(rawPrices.metadata.generated_at);
  }
  if (isPlainRecord(rawWebTufe) && isPlainRecord(rawWebTufe.metadata) && typeof rawWebTufe.metadata.fetched_at === 'string') {
    candidates.push(rawWebTufe.metadata.fetched_at);
  }
  const valid = candidates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (valid.length > 0) {
    return valid[valid.length - 1];
  }
  // Fallback to latest observation date found in prices dataset
  let latestObsDate = '';
  if (isPlainRecord(rawPrices) && isPlainRecord(rawPrices.categories)) {
    for (const cat of Object.values(rawPrices.categories)) {
      if (!isPlainRecord(cat) || !Array.isArray(cat.items)) continue;
      for (const item of cat.items) {
        if (!isPlainRecord(item) || !Array.isArray(item.observations)) continue;
        for (const obs of item.observations) {
          if (
            isPlainRecord(obs) &&
            typeof obs.date === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(obs.date) &&
            obs.date > latestObsDate
          ) {
            latestObsDate = obs.date;
          }
        }
      }
    }
  }
  return latestObsDate || `${latestPeriod}-01`;
}

function buildInternalPeriodsList(latestPeriod: string): string[] {
  const [endYear, endMonth] = latestPeriod.split('-').map((n) => parseInt(n, 10));
  const list: string[] = [];
  for (let year = INTERNAL_START_YEAR; year <= endYear; year++) {
    const maxM = year === endYear ? endMonth : 12;
    for (let month = 1; month <= maxM; month++) {
      list.push(`${year}-${String(month).padStart(2, '0')}`);
    }
  }
  return list;
}

const DEFAULT_LATEST_PERIOD = detectLatestPeriod(webtufeJson);
const INTERNAL_PERIODS: string[] = buildInternalPeriodsList(DEFAULT_LATEST_PERIOD);

export const DISPLAY_PERIODS: string[] = INTERNAL_PERIODS.filter((p) => p >= DISPLAY_START_PERIOD);
/** Public periods array restricted to the 2025-01+ display window */
export const PERIODS: string[] = DISPLAY_PERIODS;

const LATEST_PERIOD = DISPLAY_PERIODS[DISPLAY_PERIODS.length - 1];

function buildWebTufeMap(webtufe: WebTufeDataset): Map<string, WebTufeMonthlyRow> {
  return new Map(webtufe.webtufe_monthly.map((row) => [row.period, row]));
}

let cachedDefaultWebTufeMap: Map<string, WebTufeMonthlyRow> | null = null;
function getDefaultWebTufeMap(): Map<string, WebTufeMonthlyRow> {
  if (!cachedDefaultWebTufeMap) {
    cachedDefaultWebTufeMap = buildWebTufeMap(parseWebTufeDataset(webtufeJson));
  }
  return cachedDefaultWebTufeMap;
}

/**
 * Largest-remainder (Hamilton) normalization so rounded 2-decimal weights sum to exact 100.00.
 */
function normalizeWeightsTo100(rawByGroup: Record<GroupId, number>): Record<GroupId, number> {
  const total = ALL_GROUP_IDS.reduce((sum, gid) => sum + rawByGroup[gid], 0);
  if (total <= 0) {
    throw new Error('Cannot normalize non-positive group weights');
  }
  const scaled = ALL_GROUP_IDS.map((gid) => {
    const exactBasisPts = (rawByGroup[gid] / total) * 10000;
    const floored = Math.floor(exactBasisPts);
    return {
      gid,
      floored,
      remainder: exactBasisPts - floored,
    };
  });
  let remaining = 10000 - scaled.reduce((sum, s) => sum + s.floored, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remaining; i++) {
    byRemainder[i].floored += 1;
  }
  const result = {} as Record<GroupId, number>;
  for (const entry of scaled) {
    result[entry.gid] = Number((entry.floored / 100).toFixed(2));
  }
  return result;
}

export type SurveyWeightsPayload = {
  status?: string;
  response_count?: number;
  min_responses?: number;
  weights?: Record<string, number> | null;
  weight_effective_from?: string | null;
};

export interface ResolvedStudentWeights {
  weights: Record<GroupId, number>;
  proxyWeights: Record<GroupId, number>;
  weightEffectiveFrom: string | null;
  weightSource: WeightSourceMeta;
}

export function resolveStudentWeights(
  payload?: SurveyWeightsPayload,
  latestPeriod: string = LATEST_PERIOD
): ResolvedStudentWeights {
  const effectivePayload: SurveyWeightsPayload =
    payload !== undefined ? payload : parseSurveyWeightsDataset(surveyWeightsJson);
  const proxyWeights = normalizeWeightsTo100(CALIBRATION_WEIGHT_BY_GROUP);

  const responseCount =
    typeof effectivePayload.response_count === 'number' &&
    Number.isFinite(effectivePayload.response_count)
      ? effectivePayload.response_count
      : 0;
  const minResponses =
    typeof effectivePayload.min_responses === 'number' && effectivePayload.min_responses > 0
      ? effectivePayload.min_responses
      : DEFAULT_MIN_SURVEY_RESPONSES;

  if (
    effectivePayload.status === 'active' &&
    effectivePayload.weights &&
    typeof effectivePayload.weights === 'object'
  ) {
    const mapped = {} as Partial<Record<GroupId, number>>;
    for (const [key, val] of Object.entries(effectivePayload.weights)) {
      const gid = COICOP_KEY_TO_GROUP_ID[key];
      if (gid && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        mapped[gid] = val;
      }
    }
    const allNinePresent = ALL_GROUP_IDS.every((gid) => typeof mapped[gid] === 'number');
    const mappedSum = allNinePresent
      ? ALL_GROUP_IDS.reduce((acc, gid) => acc + (mapped[gid] as number), 0)
      : 0;
    const allNineValid = allNinePresent && mappedSum > 0;
    if (allNineValid) {
      const normalized = normalizeWeightsTo100(mapped as Record<GroupId, number>);
      const weightEffectiveFrom = isValidPeriod(effectivePayload.weight_effective_from)
        ? effectivePayload.weight_effective_from
        : nextJanuaryAfter(latestPeriod);
      return {
        weights: normalized,
        proxyWeights,
        weightEffectiveFrom,
        weightSource: {
          status: 'active',
          responseCount,
          minResponses,
          isProxy: false,
          shortLabel: 'Hacettepe Öğrenci Anketi',
          detailLabel: `Hacettepe Öğrenci Harcama Anketi (n = ${responseCount} yanıt, aktif ağırlık seti · etkin dönem: ${weightEffectiveFrom})`,
        },
      };
    }
  }

  return {
    weights: proxyWeights,
    proxyWeights,
    weightEffectiveFrom: null,
    weightSource: {
      status: 'collecting',
      responseCount,
      minResponses,
      isProxy: true,
      shortLabel: 'Öğrenci Sepeti',
      detailLabel: `Geçici proxy: Cengiz & Saruç (2023) Kırklareli 2021–22 anketi (n = 393). Hacettepe anketi ${responseCount}/${minResponses} yanıtta — n ≥ ${minResponses} olduğunda otomatik devreye girer.`,
    },
  };
}

/**
 * Verified official TÜİK December annual YoY rates (%) for 2023 and 2024, isolated here
 * exclusively for pre-2024-02 archive continuity prior to Web TÜFE's public Feb 2025
 * launch. For 2024-02..2024-12, historical levels are derived directly from the verified
 * monthly `*_tuik_yoy` series in `data/webtufe_and_weights.json` (2025-02..2025-12) so no
 * ad-hoc January 2025 bridge constants are required.
 */
export const PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE = {
  food: {
    momField: 'food_wt_mom' as const,
    tuikYoYField: 'food_tuik_yoy' as const,
    tuik2023DecYoY: 72.0,
    tuik2024DecYoY: 43.6,
  },
  apparel: {
    momField: 'apparel_wt_mom' as const,
    tuikYoYField: 'apparel_tuik_yoy' as const,
    tuik2023DecYoY: 40.74,
    tuik2024DecYoY: 32.32,
  },
  comms: {
    momField: 'comms_wt_mom' as const,
    tuikYoYField: 'comms_tuik_yoy' as const,
    tuik2023DecYoY: 51.02,
    tuik2024DecYoY: 34.08,
  },
  alctob: {
    momField: 'alctob_wt_mom' as const,
    tuikYoYField: 'alctob_tuik_yoy' as const,
    tuik2023DecYoY: 71.26,
    tuik2024DecYoY: 39.28,
  },
} as const;

/**
 * Builds a Web TÜFE group index anchored strictly at DISPLAY_START_PERIOD (2025-01 = 100.0):
 * 1. 2025-02..latest: chained strictly from verified monthly `*_wt_mom`.
 * 2. 2024-02..2024-12: derived directly from verified 2025-02..2025-12 official TÜİK YoY
 *    (`idx[2024-MM] = idx[2025-MM] / (1 + tuik_yoy[2025-MM] / 100)`), eliminating ad-hoc
 *    January 2025 bridge constants and aligning 2025 YoY with official TÜİK series.
 * 3. 2023-12, 2024-01, and 2023-01..2023-11: anchored to official TÜİK December annual YoY
 *    (`PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE`) with log-linear midpoint for 2024-01.
 */
export function buildWebTufeGroupIndex(
  momField: 'food_wt_mom' | 'apparel_wt_mom' | 'comms_wt_mom' | 'alctob_wt_mom',
  tuikYoYField: 'food_tuik_yoy' | 'apparel_tuik_yoy' | 'comms_tuik_yoy' | 'alctob_tuik_yoy',
  tuik2023DecYoY: number,
  tuik2024DecYoY: number,
  periods: string[] = INTERNAL_PERIODS,
  wtMap: Map<string, WebTufeMonthlyRow> = getDefaultWebTufeMap()
): Record<string, number> {
  const idx: Record<string, number> = {};
  idx[DISPLAY_START_PERIOD] = 100;

  // 1. Forward chain from 2025-01 = 100 using verified monthly Web TÜFE MoM
  let current = 100;
  for (const p of periods) {
    if (p <= DISPLAY_START_PERIOD) continue;
    const wt = wtMap.get(p);
    const val = wt?.[momField];
    if (typeof val === 'number' && Number.isFinite(val)) {
      current = current * (1 + val / 100);
    }
    idx[p] = current;
  }

  // 2. Derive 2024-02..2024-12 directly from verified 2025-02..2025-12 official TÜİK YoY
  const m2024Fallback = Math.pow(1 + tuik2024DecYoY / 100, 1 / 12) - 1;
  for (let m = 2; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const p2025 = `2025-${mm}`;
    const p2024 = `2024-${mm}`;
    const idx2025 = idx[p2025];
    const yoy2025 = wtMap.get(p2025)?.[tuikYoYField];
    if (
      typeof idx2025 === 'number' &&
      typeof yoy2025 === 'number' &&
      Number.isFinite(yoy2025) &&
      yoy2025 > -100
    ) {
      idx[p2024] = idx2025 / (1 + yoy2025 / 100);
    }
  }

  // Defensive fallback for any missing 2024-02..2024-12 month
  for (let m = 12; m >= 2; m--) {
    const mm = String(m).padStart(2, '0');
    const p2024 = `2024-${mm}`;
    if (idx[p2024] === undefined) {
      const nextP = m === 12 ? DISPLAY_START_PERIOD : `2024-${String(m + 1).padStart(2, '0')}`;
      idx[p2024] = (idx[nextP] ?? 100) / (1 + m2024Fallback);
    }
  }

  // 3. Derive 2023-12 from 2024-12 via verified TÜİK 2024 annual YoY, 2024-01 as log-linear
  //    midpoint between 2023-12 and 2024-02, and 2023-01..2023-11 via 2023 annual rate.
  const idx2024Dec = idx['2024-12'] ?? 100 / (1 + m2024Fallback);
  idx['2023-12'] = idx2024Dec / (1 + tuik2024DecYoY / 100);
  idx['2024-01'] = Math.sqrt(idx['2023-12'] * idx['2024-02']);

  const m2023 = Math.pow(1 + tuik2023DecYoY / 100, 1 / 12) - 1;
  for (let m = 11; m >= 1; m--) {
    const mm = String(m).padStart(2, '0');
    idx[`2023-${mm}`] = idx['2023-12'] / Math.pow(1 + m2023, 12 - m);
  }

  return idx;
}

function buildWebTufeChains(
  periods: string[],
  wtMap: Map<string, WebTufeMonthlyRow>
): WebTufeChainIndices {
  return {
    food: buildWebTufeGroupIndex(
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.food.momField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.food.tuikYoYField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.food.tuik2023DecYoY,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.food.tuik2024DecYoY,
      periods,
      wtMap
    ),
    apparel: buildWebTufeGroupIndex(
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.momField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuikYoYField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuik2023DecYoY,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuik2024DecYoY,
      periods,
      wtMap
    ),
    comms: buildWebTufeGroupIndex(
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.comms.momField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.comms.tuikYoYField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.comms.tuik2023DecYoY,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.comms.tuik2024DecYoY,
      periods,
      wtMap
    ),
    alctob: buildWebTufeGroupIndex(
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.alctob.momField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.alctob.tuikYoYField,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.alctob.tuik2023DecYoY,
      PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.alctob.tuik2024DecYoY,
      periods,
      wtMap
    ),
  };
}

let cachedDefaultWebTufeChains: WebTufeChainIndices | null = null;
function getDefaultWebTufeChains(): WebTufeChainIndices {
  if (!cachedDefaultWebTufeChains) {
    cachedDefaultWebTufeChains = buildWebTufeChains(INTERNAL_PERIODS, getDefaultWebTufeMap());
  }
  return cachedDefaultWebTufeChains;
}

export const LATEST_WEB_TUFE_FOOD_SUBGROUPS: WebTufeSubgroup[] =
  getLatestWebTufeFoodSubgroups(webtufeJson);
export const EXCLUDED_TUIK_GROUPS =
  isPlainRecord(webtufeJson) &&
  isPlainRecord(webtufeJson.tuik_2026_weights) &&
  Array.isArray(webtufeJson.tuik_2026_weights.excluded_groups)
    ? webtufeJson.tuik_2026_weights.excluded_groups
    : [];
export const COVERED_TUIK_WEIGHT_TOTAL =
  isPlainRecord(webtufeJson) &&
  isPlainRecord(webtufeJson.tuik_2026_weights) &&
  isFiniteNumber(webtufeJson.tuik_2026_weights.covered_total)
    ? webtufeJson.tuik_2026_weights.covered_total
    : 0;

/**
 * Web TÜFE food subcategories directly tracked inside the 9 indexed ŞOK Market series
 * (cooking oil, tea, eggs, whole milk, pasta/bulgur cereals). Used to subtract overlapping
 * weight from the complementary Web TÜFE food chain and eliminate double-counting.
 */
const FOOD_OVERLAP_SUBGROUP_NAMES = new Set<string>([
  'Bitkisel sıvı yağlar',
  'Çay ve demlenerek hazırlanan diğer bitkisel ürünler',
  'Yumurtalar',
  'Çiğ ve tam yağlı süt',
  'Tahıllar',
]);

function computeFoodOverlapWeightShare(
  rawFoodWeight: unknown,
  foodSubgroups: WebTufeSubgroup[]
): number {
  const totalFoodWeight =
    isFiniteNumber(rawFoodWeight) && rawFoodWeight > 0 ? rawFoodWeight : 24.44;
  const overlapWeight = foodSubgroups
    .filter((sg) => FOOD_OVERLAP_SUBGROUP_NAMES.has(sg.name))
    .reduce((sum, sg) => sum + (Number.isFinite(sg.weight) ? sg.weight : 0), 0);
  const share = overlapWeight > 0 ? overlapWeight / totalFoodWeight : 3.49 / 24.44;
  return Number(Math.max(0.05, Math.min(0.4, share)).toFixed(6));
}

export const FOOD_OVERLAP_WEIGHT_SHARE: number = computeFoodOverlapWeightShare(
  isPlainRecord(webtufeJson) && isPlainRecord(webtufeJson.tuik_2026_weights)
    ? webtufeJson.tuik_2026_weights.gida_alkolsuz
    : undefined,
  LATEST_WEB_TUFE_FOOD_SUBGROUPS
);

// Web TÜFE & TÜİK headline benchmark indices normalized to 2025-01 = 100
function buildBenchmarkIndices(
  displayPeriods: string[],
  wtMap: Map<string, WebTufeMonthlyRow>
): {
  wt2025: Record<string, number | null>;
  tuik2025: Record<string, number | null>;
} {
  const wt2025: Record<string, number | null> = {};
  const tuik2025: Record<string, number | null> = {};
  let wtVal = 100;
  let tuikVal = 100;

  for (const p of displayPeriods) {
    if (p === DISPLAY_START_PERIOD) {
      wt2025[p] = 100;
      tuik2025[p] = 100;
      continue;
    }
    const row = wtMap.get(p);
    if (row?.wt_mom !== null && row?.wt_mom !== undefined) {
      wtVal = wtVal * (1 + row.wt_mom / 100);
      wt2025[p] = wtVal;
    } else {
      wt2025[p] = null;
    }
    if (row?.tuik_mom !== null && row?.tuik_mom !== undefined) {
      tuikVal = tuikVal * (1 + row.tuik_mom / 100);
      tuik2025[p] = tuikVal;
    } else {
      tuik2025[p] = null;
    }
  }
  return { wt2025, tuik2025 };
}

interface InternalItemRecord {
  item: TrackedItem;
  internalMonthlyIndex: Record<string, number>;
  internalMonthlyPrice: Record<string, number>;
}

export interface ChainLinkItemInput {
  id: string;
  inIndex: boolean;
  intraGroupWeight: number;
  chainFromPeriod?: string;
  chainWeight?: number;
  /**
   * Optional explicit annual target weight schedule (e.g. `{ 2025: 32, 2027: 22 }`).
   * For any year Y >= firstChainYear, the active weight resolves to the value for the
   * largest schedule key <= Y so group weights sum to exact 100 without diluting
   * unaffected subcategories.
   */
  weightsByYear?: Record<number, number>;
  internalMonthlyIndex: Record<string, number>;
  internalMonthlyPrice: Record<string, number>;
}

export interface ChainLinkOptions {
  /**
   * Calendar years in which December chain-linking must run even if no new item enters
   * this slice (used when computing constituent subgroups of a chain-linked parent group
   * to guarantee exact consistency-in-aggregation).
   */
  forceChainYears?: number[];
  /**
   * Optional link-index anchor for core items whose first observation occurs after
   * DISPLAY_START_PERIOD (2025-01). Passing the same peer-subgroup link index to both
   * the parent group and the elementary subgroup guarantees zero base discontinuity on
   * entry and exact Laspeyres consistency-in-aggregation.
   */
  lateEntryLinkIndex?: Record<string, number>;
}

export interface ChainLinkedGroupResult {
  indexByPeriod: Record<string, number>;
  chainLinkYears: number[];
  activeBasketCountsByYear: Record<number, number>;
  /** Exact intra-group item weights active in the latest evaluated period */
  latestActiveWeights: Record<string, number>;
  /** Exact intra-group item weights active in each evaluated calendar year */
  activeWeightsByYear: Record<number, Record<string, number>>;
  /** First period anchored at 100.0 (normally '2025-01', or '(Y-1)-12' for newly chained subgroups) */
  basePeriod: string;
}

/**
 * Resolves an item's target intra-group weight for a given calendar year.
 * Uses explicit `weightsByYear` schedule (largest key <= year) when present;
 * falls back to `intraGroupWeight` (for core items) or `chainWeight` (for
 * chained items with `chainFromPeriod <= Y-01`).
 */
export function resolveItemWeightForYear(
  item: Pick<
    ChainLinkItemInput,
    'inIndex' | 'intraGroupWeight' | 'chainFromPeriod' | 'chainWeight' | 'weightsByYear'
  >,
  year: number
): number {
  if (item.weightsByYear) {
    const applicableYears = Object.keys(item.weightsByYear)
      .map((k) => Number.parseInt(k, 10))
      .filter((y) => Number.isFinite(y) && y <= year)
      .sort((a, b) => a - b);
    if (applicableYears.length > 0) {
      const latestKey = applicableYears[applicableYears.length - 1];
      const scheduled = item.weightsByYear[latestKey];
      if (typeof scheduled === 'number' && Number.isFinite(scheduled) && scheduled >= 0) {
        return scheduled;
      }
    }
  }
  if (item.inIndex) {
    return item.intraGroupWeight;
  }
  const yearStartPeriod = `${year}-01`;
  if (
    item.chainWeight &&
    item.chainWeight > 0 &&
    item.chainFromPeriod &&
    item.chainFromPeriod <= yearStartPeriod
  ) {
    return item.chainWeight;
  }
  return 0;
}

export interface SubgroupAggregationInput {
  id: string;
  /** Weight share in the target year (e.g. intraGroupWeight 0..100 or raw active weight) */
  weight: number;
  /** Subgroup index at target period t */
  indexAtPeriod: number;
  /** Subgroup index at link month (Y-1)-12 (required when parentLinkIndex is provided) */
  indexAtLink?: number;
}

/**
 * Reconstructs the parent group index at period `t` from its constituent subgroups:
 * - Fixed-base years (no `parentLinkIndex`): classic Laspeyres weighted sum
 *   `sum((w_s / W) * I_{s,t})`.
 * - Annual December chain-linked years (`parentLinkIndex` provided):
 *   exact Eurostat HICP / chained Laspeyres aggregation
 *   `I_{G,L} * sum((w_s / W) * (I_{s,t} / I_{s,L}))`.
 */
export function reconstructGroupIndexFromSubgroups(
  subgroups: SubgroupAggregationInput[],
  parentLinkIndex?: number
): number {
  const totalWeight = subgroups.reduce((sum, s) => sum + s.weight, 0);
  if (totalWeight <= 0) return 100;

  if (
    typeof parentLinkIndex === 'number' &&
    Number.isFinite(parentLinkIndex) &&
    parentLinkIndex > 0
  ) {
    let relSum = 0;
    for (const s of subgroups) {
      if (s.weight <= 0) continue;
      const linkVal =
        typeof s.indexAtLink === 'number' && Number.isFinite(s.indexAtLink) && s.indexAtLink > 0
          ? s.indexAtLink
          : 100;
      relSum += (s.weight / totalWeight) * (s.indexAtPeriod / linkVal);
    }
    return parentLinkIndex * relSum;
  }

  let weightedSum = 0;
  for (const s of subgroups) {
    if (s.weight <= 0) continue;
    weightedSum += (s.weight / totalWeight) * s.indexAtPeriod;
  }
  return weightedSum;
}

export interface RibeYoYContributionInput {
  /** Component weight share in year y-1 (0..1); 0 for components newly entering in year y */
  prevYearWeightShare: number;
  /** Component weight share in year y (0..1) */
  currYearWeightShare: number;
  /** Component index at t-12 (year y-1, month m); unused when prevYearWeightShare === 0 */
  componentIndexPrevYear: number;
  /** Component index at link month (y-1)-12 */
  componentIndexLink: number;
  /** Component index at current period t (year y, month m) */
  componentIndexCurr: number;
  /** Parent index at t-12 (year y-1, month m) */
  parentIndexPrevYear: number;
  /** Parent index at link month (y-1)-12 */
  parentIndexLink: number;
  /**
   * Optional component & parent index at year (y-1)'s own link month (y-2)-12
   * when year y-1 was ALSO chain-linked (e.g., 2028 vs 2027).
   * Omit when year y-1 was fixed-base Laspeyres (e.g., 2027 vs 2026).
   */
  componentIndexPrevLink?: number;
  parentIndexPrevLink?: number;
  /**
   * Whether an annual December chain link occurred at (y-1)-12 (default: true).
   * When false (fixed-base Laspeyres), reduces identically to
   * `w * (I_{g,t} - I_{g,t-12}) / I_{t-12} * 100`.
   */
  isChainLinked?: boolean;
}

/**
 * Eurostat HICP / Ribe (1999) two-part annual chain-linked YoY contribution (in percentage points):
 *
 *   C_{g,t} = [ w_{g,y-1} * (I_{L_{y-1}} / I_{g,L_{y-1}}) * (I_{g,y-1,12} - I_{g,t-12}) / I_{t-12}
 *             + w_{g,y}   * (I_{y-1,12} / I_{t-12})       * (I_{g,t} - I_{g,y-1,12}) / I_{g,y-1,12} ] * 100
 *
 * When year y-1 is fixed-base (e.g. 2026), I_{L_{y-1}} / I_{g,L_{y-1}} = 100 / 100 = 1, giving:
 *   C_{g,t} = [ w_{g,y-1} * (I_{g,y-1,12} - I_{g,t-12}) / I_{t-12}
 *             + w_{g,y}   * (I_{y-1,12} / I_{t-12}) * (I_{g,t} - I_{g,y-1,12}) / I_{g,y-1,12} ] * 100
 *
 * Sums algebraically to the exact parent YoY change `((I_t / I_{t-12}) - 1) * 100`.
 */
export function computeRibeYoYContribution(input: RibeYoYContributionInput): number {
  const {
    prevYearWeightShare,
    currYearWeightShare,
    componentIndexPrevYear,
    componentIndexLink,
    componentIndexCurr,
    parentIndexPrevYear,
    parentIndexLink,
    componentIndexPrevLink,
    parentIndexPrevLink,
    isChainLinked = true,
  } = input;

  if (!Number.isFinite(parentIndexPrevYear) || parentIndexPrevYear <= 0) {
    return 0;
  }

  if (!isChainLinked) {
    return (
      ((currYearWeightShare * (componentIndexCurr - componentIndexPrevYear)) /
        parentIndexPrevYear) *
      100
    );
  }

  let part1 = 0;
  if (
    prevYearWeightShare > 0 &&
    Number.isFinite(componentIndexPrevYear) &&
    Number.isFinite(componentIndexLink)
  ) {
    const prevLinkRatio =
      typeof parentIndexPrevLink === 'number' &&
      typeof componentIndexPrevLink === 'number' &&
      parentIndexPrevLink > 0 &&
      componentIndexPrevLink > 0
        ? parentIndexPrevLink / componentIndexPrevLink
        : 1;
    part1 =
      prevYearWeightShare *
      prevLinkRatio *
      ((componentIndexLink - componentIndexPrevYear) / parentIndexPrevYear);
  }

  let part2 = 0;
  if (
    currYearWeightShare > 0 &&
    Number.isFinite(componentIndexLink) &&
    componentIndexLink > 0 &&
    Number.isFinite(componentIndexCurr) &&
    Number.isFinite(parentIndexLink)
  ) {
    part2 =
      currYearWeightShare *
      (parentIndexLink / parentIndexPrevYear) *
      ((componentIndexCurr - componentIndexLink) / componentIndexLink);
  }

  return (part1 + part2) * 100;
}

/**
 * Computes a group (or subgroup) monthly Laspeyres index with annual December chain-linking
 * starting in `firstChainYear` (default: 2027).
 *
 * - For years < firstChainYear (2023–2026): fixed-base Laspeyres over core `inIndex`
 *   items anchored at 2025-01 = 100 (preserving exact historical continuity).
 * - For each year Y >= firstChainYear: active basket weights are resolved via
 *   `resolveItemWeightForYear` (honoring explicit `weightsByYear` annual schedules so
 *   group weights sum to exact 100 without diluting unaffected subcategories). Newly
 *   tracked series enter when `chainFromPeriod <= Y-01` and a positive link-month
 *   price exists at `(Y-1)-12`. Each period in year Y is chained onto `index[(Y-1)-12]`
 *   using relative price movements from `(Y-1)-12`, guaranteeing zero base discontinuity.
 * - For brand-new subgroups with no pre-chain core items (e.g. stationery entering in 2027),
 *   the series anchors at `(Y-1)-12 = 100` (`basePeriod = (Y-1)-12`) and chains forward.
 */
export function computeChainLinkedGroupIndex(
  periods: string[],
  items: ChainLinkItemInput[],
  firstChainYear: number = FIRST_CHAIN_LINK_YEAR,
  options?: ChainLinkOptions
): ChainLinkedGroupResult {
  const coreItems = items.filter((it) => it.inIndex && it.intraGroupWeight > 0);
  const coreWeightSum = coreItems.reduce((sum, it) => sum + it.intraGroupWeight, 0);
  const hasCore = coreItems.length > 0 && coreWeightSum > 0;
  const forceChainYearSet = new Set(options?.forceChainYears ?? []);

  const indexByPeriod: Record<string, number> = {};
  const chainLinkYears: number[] = [];
  const activeBasketCountsByYear: Record<number, number> = {};
  const activeWeightsByYear: Record<number, Record<string, number>> = {};
  const coreWeightsMap: Record<string, number> = {};
  for (const it of coreItems) {
    coreWeightsMap[it.id] = it.intraGroupWeight;
  }
  let latestActiveWeights: Record<string, number> = hasCore ? { ...coreWeightsMap } : {};
  let basePeriod = periods.includes(DISPLAY_START_PERIOD)
    ? DISPLAY_START_PERIOD
    : (periods[0] ?? DISPLAY_START_PERIOD);

  if (items.length === 0) {
    for (const p of periods) indexByPeriod[p] = 100;
    return {
      indexByPeriod,
      chainLinkYears,
      activeBasketCountsByYear,
      latestActiveWeights: {},
      activeWeightsByYear,
      basePeriod,
    };
  }

  // Group periods by calendar year in chronological order
  const periodsByYear = new Map<number, string[]>();
  for (const p of periods) {
    const year = Number.parseInt(p.slice(0, 4), 10);
    const list = periodsByYear.get(year) ?? [];
    list.push(p);
    periodsByYear.set(year, list);
  }

  // Identify any core item that has no observation at or before DISPLAY_START_PERIOD
  // (e.g., an item entering in mid-2025). Such items are chain-linked at their first
  // observed period onto their peer class index rather than assuming index = 100.
  const lateCoreEntryPeriod = new Map<string, string>();
  const lateCoreResolvedLink = new Map<string, number>();
  for (const it of coreItems) {
    const baseIdx = it.internalMonthlyIndex[DISPLAY_START_PERIOD];
    if (typeof baseIdx === 'number' && Number.isFinite(baseIdx) && baseIdx > 0) {
      continue;
    }
    const firstValid = periods.find((p) => {
      const val = it.internalMonthlyIndex[p];
      return typeof val === 'number' && Number.isFinite(val) && val > 0;
    });
    if (firstValid && firstValid > DISPLAY_START_PERIOD) {
      lateCoreEntryPeriod.set(it.id, firstValid);
    }
  }

  const getEffectiveCoreItemIndex = (it: ChainLinkItemInput, p: string): number | undefined => {
    const raw = it.internalMonthlyIndex[p];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
      return undefined;
    }
    const entryPeriod = lateCoreEntryPeriod.get(it.id);
    if (!entryPeriod) {
      return raw;
    }
    if (p < entryPeriod) return undefined;
    const entryRaw = it.internalMonthlyIndex[entryPeriod];
    if (typeof entryRaw !== 'number' || !Number.isFinite(entryRaw) || entryRaw <= 0) {
      return undefined;
    }
    let linkIdx = lateCoreResolvedLink.get(it.id);
    if (linkIdx === undefined) {
      const explicit = options?.lateEntryLinkIndex?.[it.id];
      if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) {
        linkIdx = explicit;
      } else {
        // Fallback: active non-late peers at entryPeriod (class-mean link)
        let peerW = 0;
        let peerSum = 0;
        for (const peer of coreItems) {
          if (peer.id === it.id || lateCoreEntryPeriod.has(peer.id)) continue;
          const peerVal = peer.internalMonthlyIndex[entryPeriod];
          if (typeof peerVal === 'number' && Number.isFinite(peerVal) && peerVal > 0) {
            peerW += peer.intraGroupWeight;
            peerSum += peer.intraGroupWeight * peerVal;
          }
        }
        linkIdx = peerW > 0 ? peerSum / peerW : 100;
      }
      lateCoreResolvedLink.set(it.id, linkIdx);
    }
    return linkIdx * (raw / entryRaw);
  };

  // Class-mean imputation via dynamic active-weight renormalization:
  // items not yet observed in period p are excluded from both numerator and denominator
  // instead of being backward-filled with 100 (which caused artificial 0% YoY bias).
  const getCoreFixedIndex = (p: string): number | undefined => {
    let weightedSum = 0;
    let activeWeightSum = 0;
    for (const it of coreItems) {
      const val = getEffectiveCoreItemIndex(it, p);
      if (val !== undefined) {
        weightedSum += it.intraGroupWeight * val;
        activeWeightSum += it.intraGroupWeight;
      }
    }
    if (activeWeightSum <= 0) return undefined;
    return weightedSum / activeWeightSum;
  };

  let hasChained = false;

  for (const [year, yearPeriods] of [...periodsByYear.entries()].sort((a, b) => a[0] - b[0])) {
    if (year < firstChainYear) {
      if (hasCore) {
        activeBasketCountsByYear[year] = coreItems.length;
        activeWeightsByYear[year] = { ...coreWeightsMap };
        latestActiveWeights = { ...coreWeightsMap };
        for (const p of yearPeriods) {
          const val = getCoreFixedIndex(p);
          if (val !== undefined) {
            indexByPeriod[p] = val;
          }
        }
      } else {
        activeBasketCountsByYear[year] = 0;
        activeWeightsByYear[year] = {};
      }
      continue;
    }

    const linkPeriod = `${year - 1}-12`;
    const yearStartPeriod = `${year}-01`;
    const basket: Array<{
      id: string;
      isCore: boolean;
      weight: number;
      linkVal: number;
      usePrice: boolean;
      item: ChainLinkItemInput;
    }> = [];

    let admittedNewCount = 0;
    for (const it of items) {
      const targetWeight = resolveItemWeightForYear(it, year);
      if (targetWeight <= 0) continue;

      if (!it.inIndex && it.chainFromPeriod && it.chainFromPeriod > yearStartPeriod) {
        continue;
      }

      const priceLink = it.internalMonthlyPrice[linkPeriod];
      const idxLink = it.internalMonthlyIndex[linkPeriod];
      if (typeof priceLink === 'number' && Number.isFinite(priceLink) && priceLink > 0) {
        basket.push({
          id: it.id,
          isCore: it.inIndex,
          weight: targetWeight,
          linkVal: priceLink,
          usePrice: true,
          item: it,
        });
        if (!it.inIndex) admittedNewCount += 1;
      } else if (
        it.inIndex &&
        typeof idxLink === 'number' &&
        Number.isFinite(idxLink) &&
        idxLink > 0
      ) {
        basket.push({
          id: it.id,
          isCore: true,
          weight: targetWeight,
          linkVal: idxLink,
          usePrice: false,
          item: it,
        });
      }
    }

    const totalBasketWeight = basket.reduce((sum, b) => sum + b.weight, 0);

    // Brand-new subgroup with zero pre-chain core items (e.g., stationery entering in 2027)
    if (!hasCore) {
      if (basket.length === 0 || totalBasketWeight <= 0) {
        activeBasketCountsByYear[year] = 0;
        activeWeightsByYear[year] = {};
        continue;
      }

      let linkGroupIdx = indexByPeriod[linkPeriod];
      if (
        typeof linkGroupIdx !== 'number' ||
        !Number.isFinite(linkGroupIdx) ||
        linkGroupIdx <= 0
      ) {
        linkGroupIdx = 100;
        indexByPeriod[linkPeriod] = 100;
        basePeriod = linkPeriod;
      }

      hasChained = true;
      chainLinkYears.push(year);
      activeBasketCountsByYear[year] = basket.length;
      const yearWeights = Object.fromEntries(basket.map((b) => [b.id, b.weight]));
      activeWeightsByYear[year] = yearWeights;
      latestActiveWeights = yearWeights;

      for (const p of yearPeriods) {
        let subIndex = 0;
        for (const entry of basket) {
          const rawVal = entry.usePrice
            ? entry.item.internalMonthlyPrice[p]
            : entry.item.internalMonthlyIndex[p];
          const currentVal =
            typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0
              ? rawVal
              : entry.linkVal;
          subIndex += (entry.weight / totalBasketWeight) * (currentVal / entry.linkVal) * 100;
        }
        indexByPeriod[p] = linkGroupIdx * (subIndex / 100);
      }
      continue;
    }

    const linkGroupIdx = indexByPeriod[linkPeriod];
    if (typeof linkGroupIdx !== 'number' || !Number.isFinite(linkGroupIdx) || linkGroupIdx <= 0) {
      activeBasketCountsByYear[year] = coreItems.length;
      activeWeightsByYear[year] = { ...coreWeightsMap };
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        const val = getCoreFixedIndex(p);
        if (val !== undefined) indexByPeriod[p] = val;
      }
      continue;
    }

    const hasWeightScheduleChange = coreItems.some(
      (it) => resolveItemWeightForYear(it, year) !== it.intraGroupWeight
    );

    // Preserve pure fixed-base Laspeyres for groups that have never chained or changed weights
    if (
      admittedNewCount === 0 &&
      !hasWeightScheduleChange &&
      !hasChained &&
      !forceChainYearSet.has(year)
    ) {
      activeBasketCountsByYear[year] = coreItems.length;
      activeWeightsByYear[year] = { ...coreWeightsMap };
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        const val = getCoreFixedIndex(p);
        if (val !== undefined) indexByPeriod[p] = val;
      }
      continue;
    }

    if (totalBasketWeight <= 0) {
      activeBasketCountsByYear[year] = coreItems.length;
      activeWeightsByYear[year] = { ...coreWeightsMap };
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        const val = getCoreFixedIndex(p);
        if (val !== undefined) indexByPeriod[p] = val;
      }
      continue;
    }

    hasChained = true;
    chainLinkYears.push(year);
    activeBasketCountsByYear[year] = basket.length;
    const yearWeights = Object.fromEntries(basket.map((b) => [b.id, b.weight]));
    activeWeightsByYear[year] = yearWeights;
    latestActiveWeights = yearWeights;

    for (const p of yearPeriods) {
      let subIndex = 0;
      for (const entry of basket) {
        const rawVal = entry.usePrice
          ? entry.item.internalMonthlyPrice[p]
          : entry.item.internalMonthlyIndex[p];
        const currentVal =
          typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0
            ? rawVal
            : entry.linkVal;
        subIndex += (entry.weight / totalBasketWeight) * (currentVal / entry.linkVal) * 100;
      }
      indexByPeriod[p] = linkGroupIdx * (subIndex / 100);
    }
  }

  if (Object.keys(indexByPeriod).length === 0) {
    for (const p of periods) indexByPeriod[p] = 100;
  }

  return {
    indexByPeriod,
    chainLinkYears,
    activeBasketCountsByYear,
    latestActiveWeights,
    activeWeightsByYear,
    basePeriod,
  };
}

/**
 * Elementary-level Jevons geometric mean for aggregating multiple price observations
 * recorded within the same calendar month (IMF/ILO CPI Manual & Eurostat HICP standard).
 * Eliminates last-observation-wins sensitivity to late-month promotional or jump spikes.
 */
export function computeJevonsGeometricMean(prices: number[]): number {
  const valid = prices.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length === 0) return 0;
  if (valid.length === 1) return valid[0];
  const logSum = valid.reduce((sum, p) => sum + Math.log(p), 0);
  return Math.exp(logSum / valid.length);
}

/**
 * Computes full internal monthly price & index series (2023-01..latest, anchored at 2025-01 = 100)
 * and slices the public display representation to period >= 2025-01.
 *
 * Methodological safeguards (Issue #14):
 * - Multiple observations within a single month are aggregated via Jevons geometric mean
 *   (`computeJevonsGeometricMean`) rather than last-observation-wins.
 * - Unobserved months prior to an item's first observation are left `undefined` (never
 *   backward constant-filled or backward-extrapolated) to prevent 0% YoY distortion.
 * - `interpolated_chain` supports `interpolationMode: 'log_linear'` for independent retail/cafe
 *   items (pure geometric interpolation between anchors, flat carry-forward after the last
 *   anchor, zero coupling to `WEB_TUFE_CHAINS.food`).
 */
export function buildInternalItemSeries(
  observations: PriceObservation[],
  mode: TrackedItem['seriesMode'],
  chains: WebTufeChainIndices = getDefaultWebTufeChains(),
  options?: { interpolationMode?: InterpolationMode; periods?: string[] }
): {
  internalPrice: Record<string, number>;
  internalIndex: Record<string, number>;
} {
  const internalPeriods = options?.periods ?? INTERNAL_PERIODS;
  const latestPeriod = internalPeriods[internalPeriods.length - 1] ?? LATEST_PERIOD;
  const internalPrice: Record<string, number> = {};
  const internalIndex: Record<string, number> = {};

  const wtChainMap: Partial<Record<TrackedItem['seriesMode'], Record<string, number>>> = {
    webtufe_food_chain: chains.foodComplementary ?? chains.food,
    webtufe_apparel_chain: chains.apparel,
    webtufe_comms_chain: chains.comms,
    webtufe_alctob_chain: chains.alctob,
  };
  const wtChain = wtChainMap[mode];
  if (wtChain) {
    for (const p of internalPeriods) {
      internalIndex[p] = wtChain[p];
      internalPrice[p] = wtChain[p];
    }
    return { internalPrice, internalIndex };
  }

  if (observations.length === 0) {
    return { internalPrice, internalIndex };
  }

  const sortedObs = [...observations].sort((a, b) => a.date.localeCompare(b.date));

  if (mode === 'snapshot_only') {
    const firstObsPeriod = sortedObs[0].date.slice(0, 7);
    const startPeriod =
      firstObsPeriod >= DISPLAY_START_PERIOD ? firstObsPeriod : DISPLAY_START_PERIOD;

    const pricesByMonth = new Map<string, number[]>();
    let carryPrice: number | null = null;
    for (const obs of sortedObs) {
      const ym = obs.date.slice(0, 7);
      if (ym < startPeriod) {
        carryPrice = obs.price;
      } else {
        const list = pricesByMonth.get(ym) ?? [];
        list.push(obs.price);
        pricesByMonth.set(ym, list);
      }
    }

    for (const p of internalPeriods) {
      if (p < startPeriod) continue;
      const monthPrices = pricesByMonth.get(p);
      if (monthPrices && monthPrices.length > 0) {
        internalPrice[p] = computeJevonsGeometricMean(monthPrices);
        carryPrice = monthPrices[monthPrices.length - 1];
      } else if (carryPrice !== null) {
        internalPrice[p] = carryPrice;
      }
    }

    if (Object.keys(internalPrice).length === 0) {
      const latest = sortedObs[sortedObs.length - 1];
      internalPrice[latestPeriod] = latest.price;
      internalIndex[latestPeriod] = 100;
      return { internalPrice, internalIndex };
    }

    const firstDefined = internalPeriods.find((p) => internalPrice[p] !== undefined);
    const basePrice = firstDefined ? internalPrice[firstDefined] : sortedObs[0].price;
    for (const p of internalPeriods) {
      if (internalPrice[p] !== undefined) {
        internalIndex[p] = basePrice > 0 ? (internalPrice[p] / basePrice) * 100 : 100;
      }
    }
    return { internalPrice, internalIndex };
  }

  if (mode === 'step') {
    // Group observations by month; any tariff predating INTERNAL_BASE_PERIOD seeds carry-forward.
    const pricesByMonth = new Map<string, number[]>();
    let carryPrice: number | null = null;
    for (const obs of sortedObs) {
      const ym = obs.date.slice(0, 7);
      if (ym < INTERNAL_BASE_PERIOD) {
        carryPrice = obs.price;
      } else {
        const list = pricesByMonth.get(ym) ?? [];
        list.push(obs.price);
        pricesByMonth.set(ym, list);
      }
    }

    for (const p of internalPeriods) {
      const monthPrices = pricesByMonth.get(p);
      if (monthPrices && monthPrices.length > 0) {
        internalPrice[p] = computeJevonsGeometricMean(monthPrices);
        carryPrice = monthPrices[monthPrices.length - 1];
      } else if (carryPrice !== null) {
        internalPrice[p] = carryPrice;
      }
      // Months strictly before the first observation remain undefined (no backward constant-fill).
    }

    const firstDefined = internalPeriods.find((p) => internalPrice[p] !== undefined);
    const base =
      internalPrice[DISPLAY_START_PERIOD] ??
      (firstDefined !== undefined ? internalPrice[firstDefined] : undefined);
    if (base !== undefined && base > 0) {
      for (const p of internalPeriods) {
        if (internalPrice[p] !== undefined) {
          internalIndex[p] = (internalPrice[p] / base) * 100;
        }
      }
    }
    return { internalPrice, internalIndex };
  }

  // 'interpolated_chain': aggregate same-month observations with Jevons geometric mean,
  // never backward-extrapolate before the first observed anchor, and bridge interior gaps
  // via either log-linear geometric interpolation ('log_linear') or Web TÜFE food bridging.
  const interpMode: InterpolationMode = options?.interpolationMode ?? 'webtufe_food';
  const pricesByMonth = new Map<string, number[]>();
  for (const o of sortedObs) {
    const rawYm = o.date.slice(0, 7);
    const period = rawYm < INTERNAL_BASE_PERIOD ? INTERNAL_BASE_PERIOD : rawYm;
    const list = pricesByMonth.get(period) ?? [];
    list.push(o.price);
    pricesByMonth.set(period, list);
  }
  const byPeriod = new Map<string, number>();
  for (const [period, prices] of pricesByMonth.entries()) {
    byPeriod.set(period, computeJevonsGeometricMean(prices));
  }

  const anchors = internalPeriods.filter((p) => byPeriod.has(p)).map((p) => ({
    period: p,
    idx: internalPeriods.indexOf(p),
    price: byPeriod.get(p)!,
  }));

  if (anchors.length === 0) {
    return { internalPrice, internalIndex };
  }

  for (let i = 0; i < internalPeriods.length; i++) {
    const p = internalPeriods[i];
    if (byPeriod.has(p)) {
      internalPrice[p] = byPeriod.get(p)!;
      continue;
    }
    const prev = [...anchors].reverse().find((a) => a.idx < i);
    const next = anchors.find((a) => a.idx > i);

    if (prev && next) {
      if (interpMode === 'log_linear') {
        const frac = (i - prev.idx) / (next.idx - prev.idx);
        internalPrice[p] = prev.price * Math.pow(next.price / prev.price, frac);
      } else {
        const fPrev = chains.food[prev.period];
        const fNext = chains.food[next.period];
        const fCur = chains.food[p];
        const t =
          fNext === fPrev
            ? (i - prev.idx) / (next.idx - prev.idx)
            : (fCur - fPrev) / (fNext - fPrev);
        internalPrice[p] = prev.price + (next.price - prev.price) * Math.max(0, Math.min(1, t));
      }
    } else if (prev && !next) {
      if (interpMode === 'log_linear') {
        // Carry forward last observed anchor flat (zero external extrapolation)
        internalPrice[p] = prev.price;
      } else {
        const ratio = chains.food[p] / chains.food[prev.period];
        internalPrice[p] = prev.price * ratio;
      }
    }
    // Note: when !prev && next (months strictly prior to the first observed anchor),
    // internalPrice[p] is intentionally left undefined (no backward extrapolation).
  }

  const base = internalPrice[DISPLAY_START_PERIOD] ?? anchors[0].price;
  if (base > 0) {
    for (const p of internalPeriods) {
      if (internalPrice[p] !== undefined) {
        internalIndex[p] = (internalPrice[p] / base) * 100;
      }
    }
  }
  return { internalPrice, internalIndex };
}

function buildDisplayItemSeries(
  def: ItemDefinition,
  internalPrice: Record<string, number>,
  internalIndex: Record<string, number>,
  displayObservations: PriceObservation[],
  displayPeriods: string[]
): ItemSeriesPoint[] {
  if (def.inIndex) {
    return displayPeriods.filter((p) => internalPrice[p] !== undefined).map((p) => ({
      period: p,
      label: formatPeriodShort(p),
      price: Number(internalPrice[p].toFixed(2)),
      index: Number((internalIndex[p] ?? 100).toFixed(2)),
    }));
  }

  // Non-indexed / post-2025 baseline series: start from the item's own first period (>= 2025-01)
  if (def.seriesMode === 'snapshot_only') {
    const sourceObs = displayObservations.length > 0 ? displayObservations : def.observations;
    if (sourceObs.length === 0) return [];
    const basePrice = sourceObs[0].price;
    return sourceObs.map((obs) => {
      const p = obs.date.slice(0, 7);
      return {
        period: p,
        label: formatPeriodShort(p),
        price: Number(obs.price.toFixed(2)),
        index: basePrice > 0 ? Number(((obs.price / basePrice) * 100).toFixed(2)) : null,
      };
    });
  }

  const firstObsPeriod = def.observations[0]?.date.slice(0, 7) ?? DISPLAY_START_PERIOD;
  const startPeriod = firstObsPeriod > DISPLAY_START_PERIOD ? firstObsPeriod : DISPLAY_START_PERIOD;
  const slicePeriods = displayPeriods.filter((p) => p >= startPeriod);
  if (slicePeriods.length === 0) return [];

  const basePrice = internalPrice[slicePeriods[0]] || def.observations[0]?.price || 1;
  return slicePeriods.map((p) => {
    const price = internalPrice[p] ?? basePrice;
    return {
      period: p,
      label: formatPeriodShort(p),
      price: Number(price.toFixed(2)),
      index: basePrice > 0 ? Number(((price / basePrice) * 100).toFixed(2)) : null,
    };
  });
}

function hydrateItem(
  def: ItemDefinition,
  chains: WebTufeChainIndices,
  ctx: {
    internalPeriods: string[];
    displayPeriods: string[];
    latestPeriod: string;
    prevYearPeriod: string;
    lastDataUpdated: string;
  }
): InternalItemRecord {
  const { internalPrice, internalIndex } = buildInternalItemSeries(
    def.observations,
    def.seriesMode,
    chains,
    { interpolationMode: def.interpolationMode, periods: ctx.internalPeriods }
  );
  const latestObs = def.observations[def.observations.length - 1];
  const isWtChain = def.seriesMode.startsWith('webtufe_');
  const displayObservations = def.observations.filter(
    (o) => o.date.slice(0, 7) >= DISPLAY_START_PERIOD
  );

  // Public display-window maps (period >= 2025-01, 2025-01 = 100)
  const monthlyPrice: Record<string, number> = {};
  const monthlyIndex: Record<string, number> = {};
  for (const p of ctx.displayPeriods) {
    if (internalPrice[p] !== undefined) monthlyPrice[p] = internalPrice[p];
    if (internalIndex[p] !== undefined) monthlyIndex[p] = internalIndex[p];
  }

  const series = buildDisplayItemSeries(
    def,
    internalPrice,
    internalIndex,
    displayObservations,
    ctx.displayPeriods
  );

  const latestPrice = isWtChain
    ? Number((internalIndex[ctx.latestPeriod] ?? 100).toFixed(1))
    : latestObs?.price ?? 0;

  let yoyChange: number | null = null;
  let cumulativeChange: number | null = null;
  let totalChange: number | null = null;

  if (
    (def.inIndex || Boolean(def.chainFromPeriod)) &&
    internalIndex[ctx.latestPeriod] &&
    internalIndex[ctx.prevYearPeriod]
  ) {
    yoyChange = ((internalIndex[ctx.latestPeriod] / internalIndex[ctx.prevYearPeriod]) - 1) * 100;
  }
  if (
    def.inIndex &&
    internalIndex[DISPLAY_START_PERIOD] !== undefined &&
    internalIndex[ctx.latestPeriod] !== undefined
  ) {
    cumulativeChange = Number((internalIndex[ctx.latestPeriod] - 100).toFixed(2));
  } else if (series.length >= 2 && series[0].price > 0) {
    cumulativeChange = Number(
      (((series[series.length - 1].price / series[0].price) - 1) * 100).toFixed(2)
    );
  }
  if (def.observations.length >= 2) {
    const first = def.observations[0].price;
    const last = def.observations[def.observations.length - 1].price;
    if (first > 0) totalChange = ((last / first) - 1) * 100;
  } else if (isWtChain && internalIndex[ctx.latestPeriod] !== undefined) {
    totalChange = internalIndex[ctx.latestPeriod] - 100;
  }

  const { interpolationMode: _interpolationMode, ...trackedDef } = def;
  void _interpolationMode;

  return {
    internalMonthlyIndex: internalIndex,
    internalMonthlyPrice: internalPrice,
    item: {
      ...trackedDef,
      displayObservations,
      series,
      monthlyIndex,
      monthlyPrice,
      latestPrice,
      latestDate: latestObs ? latestObs.date : ctx.lastDataUpdated,
      yoyChange,
      cumulativeChange,
      totalChange,
    },
  };
}

function readRequiredTuikWeight(weights: Record<string, unknown>, key: string): number {
  const val = weights[key];
  if (!isFiniteNumber(val) || val <= 0) {
    throw new Error(`Invalid webtufe_and_weights.json tuik_2026_weights.${key}`);
  }
  return val;
}

interface GroupConfigEntry {
  id: GroupId;
  code: string;
  name: string;
  shortName: string;
  tuikGroupName: string;
  color: string;
  description: string;
  tuik2026OriginalWeight: number;
  tuik2026NormalizedWeight: number;
  studentBudgetWeight: number;
}

function buildGroupConfigs(
  rawTuikByGroup: Record<GroupId, number>,
  normalizedTuikByGroup: Record<GroupId, number>,
  studentWeightsByGroup: Record<GroupId, number>
): GroupConfigEntry[] {
  return [
    {
      id: 'gida',
      code: '01',
      name: 'Gıda ve Alkolsüz İçecekler',
      shortName: 'Gıda & Market',
      tuikGroupName: 'Gıda ve alkolsüz içecekler',
      color: '#B497FF',
      description:
        'Beytepe kampüs içi ŞOK Market temel ürün gözlemleri (%40) ile ŞOK ürünlerinin örtüşen 5 alt grubu arındırılmış tamamlayıcı Web TÜFE Gıda zinciri (%60).',
      tuik2026OriginalWeight: rawTuikByGroup.gida,
      tuik2026NormalizedWeight: normalizedTuikByGroup.gida,
      studentBudgetWeight: studentWeightsByGroup.gida,
    },
    {
      id: 'ulastirma',
      code: '02',
      name: 'Ulaştırma',
      shortName: 'Ulaştırma',
      tuikGroupName: 'Ulaştırma',
      color: '#F5B971',
      description:
        'Ankara EGO aylık sınırsız öğrenci abonmanı, öğrenci/tam tek biniş, Ankara dolmuş tarifeleri, TCDD YHT & AŞTİ Ankara–İstanbul şehirlerarası biletleri ile Hacettepe araç tanıtım pulu ve Sıhhiye otopark ücretleri.',
      tuik2026OriginalWeight: rawTuikByGroup.ulastirma,
      tuik2026NormalizedWeight: normalizedTuikByGroup.ulastirma,
      studentBudgetWeight: studentWeightsByGroup.ulastirma,
    },
    {
      id: 'barinma',
      code: '03',
      name: 'Konut ve Barınma',
      shortName: 'Barınma & Yurt',
      tuikGroupName: 'Konut, su, elektrik, gaz',
      color: '#5EEAD4',
      description:
        'Hacettepe Yurtları/Öğrenci Evleri ve KYK (%50), özel kampüs yurdu (%6), BETAM Ankara kiralık konut ilan göstergesi (%32) ile EPDK elektrik, Başkentgaz doğalgaz ve ASKİ su faturaları (%12).',
      tuik2026OriginalWeight: rawTuikByGroup.barinma,
      tuik2026NormalizedWeight: normalizedTuikByGroup.barinma,
      studentBudgetWeight: studentWeightsByGroup.barinma,
    },
    {
      id: 'yemekhane_kafe',
      code: '04',
      name: 'Yemekhane, Lokanta ve Kafe',
      shortName: 'Yemekhane & Kafe',
      tuikGroupName: 'Lokantalar ve konaklama hizmetleri',
      color: '#F56665',
      description:
        'Hacettepe Merkez Yemekhane rezervasyonlu/rezervasyonsuz öğün ve kahvaltı tarifeleri (%65), CoffeeLAB & Coffy BAM (%20) ve fakülte kantini çay/tost (%15); diğer kampüs işletmeleri otomatik takiptedir.',
      tuik2026OriginalWeight: rawTuikByGroup.yemekhane_kafe,
      tuik2026NormalizedWeight: normalizedTuikByGroup.yemekhane_kafe,
      studentBudgetWeight: studentWeightsByGroup.yemekhane_kafe,
    },
    {
      id: 'giyim',
      code: '05',
      name: 'Giyim ve Ayakkabı',
      shortName: 'Giyim & Ayakkabı',
      tuikGroupName: 'Giyim ve ayakkabı',
      color: '#38BDF8',
      description:
        'Kampüste giyim mağazası bulunmadığından doğrudan webtufe.com Giyim ve Ayakkabı aylık serisi ve 5 giyim alt grubunun aylık Web TÜFE endeksleri kullanılır.',
      tuik2026OriginalWeight: rawTuikByGroup.giyim,
      tuik2026NormalizedWeight: normalizedTuikByGroup.giyim,
      studentBudgetWeight: studentWeightsByGroup.giyim,
    },
    {
      id: 'spor_kultur',
      code: '06',
      name: 'Spor, Dinlence ve Kültür',
      shortName: 'Spor & Kültür',
      tuikGroupName: 'Eğlence, dinlence, spor ve kültür',
      color: '#E879F9',
      description:
        'Hacettepe Atletik havuz/fitness üyelikleri (%55) ile Ankara Devlet Tiyatroları öğrenci bileti, Büyülü Fener Ankara Film Festivali öğrenci bileti ve DÖSİMM MüzeKart İndirimli tarifeleri (%45).',
      tuik2026OriginalWeight: rawTuikByGroup.spor_kultur,
      tuik2026NormalizedWeight: normalizedTuikByGroup.spor_kultur,
      studentBudgetWeight: studentWeightsByGroup.spor_kultur,
    },
    {
      id: 'bilgi_iletisim',
      code: '07',
      name: 'Bilgi ve İletişim',
      shortName: 'İletişim & GSM',
      tuikGroupName: 'Bilgi ve iletişim',
      color: '#34D399',
      description:
        'Turkcell GNÇ, Vodafone FreeZone ve Türk Telekom Selfy mobil paketleri, TurkNet ev/yurt interneti, BTK TKÜ, Spotify & YouTube Premium Öğrenci abonelikleri ve Web TÜFE İletişim serisi.',
      tuik2026OriginalWeight: rawTuikByGroup.bilgi_iletisim,
      tuik2026NormalizedWeight: normalizedTuikByGroup.bilgi_iletisim,
      studentBudgetWeight: studentWeightsByGroup.bilgi_iletisim,
    },
    {
      id: 'alkol_tutun',
      code: '08',
      name: 'Alkollü İçecekler ve Tütün',
      shortName: 'Alkol & Tütün',
      tuikGroupName: 'Alkollü içecekler ve tütün',
      color: '#FB923C',
      description:
        'COICOP-2018 02.1–02.2 dağılımına uyumlu sigara (%78), bira (%10), yüksek alkollü içki (%10) resmi ÖTV zam tarihçeleri ve şarap/diğer tamamlayıcı Web TÜFE zinciri (%2).',
      tuik2026OriginalWeight: rawTuikByGroup.alkol_tutun,
      tuik2026NormalizedWeight: normalizedTuikByGroup.alkol_tutun,
      studentBudgetWeight: studentWeightsByGroup.alkol_tutun,
    },
    {
      id: 'egitim_kampus',
      code: '09',
      name: 'Eğitim ve Kampüs Hizmetleri',
      shortName: 'Eğitim',
      tuikGroupName: 'Eğitim hizmetleri',
      color: '#A19A96',
      description:
        'ÖSYM ALES, YDS, YÖKDİL, KPSS ve TUS ücretleri (%56), Resmî Gazete katkı payı ve Hacettepe SBE tezsiz YL tarifeleri (%20), TOEFL/IELTS (%12) ve mesleki lisans/sertifika sınavları — CFA, SEGEM, İSG, CompTIA Security+, AWS (%12); OfisGross kırtasiye (%30) ve SPL öğrenci modülü (%3) 2027 zincirine girer (YKS sepet dışıdır).',
      tuik2026OriginalWeight: rawTuikByGroup.egitim_kampus,
      tuik2026NormalizedWeight: normalizedTuikByGroup.egitim_kampus,
      studentBudgetWeight: studentWeightsByGroup.egitim_kampus,
    },
  ];
}

/**
 * Determines whether a tracked series has enough dated observations to appear
 * publicly on the website.
 */
export function isVisibleSeries(
  item: Pick<TrackedItem, 'inIndex' | 'observations'>
): boolean {
  if (item.inIndex) return true;
  if (item.observations.length < 2) return false;
  const distinctDates = new Set(item.observations.map((o) => o.date));
  return distinctDates.size >= 2;
}

/**
 * Builds a complementary Web TÜFE food chain by subtracting the weighted monthly movement
 * of the 5 overlapping subcategories directly measured in the ŞOK Market core basket.
 * Raw `webTufeChains.food` remains untouched for `interpolated_chain` gap-bridging to
 * avoid circularity.
 */
function buildComplementaryFoodChain(
  rawDefs: ItemDefinition[],
  webTufeChains: WebTufeChainIndices,
  internalPeriods: string[],
  overlapShare: number
): Record<string, number> {
  const sokCoreDefs = rawDefs.filter(
    (d) => d.groupId === 'gida' && d.inIndex && d.seriesMode !== 'webtufe_food_chain'
  );
  const sokWeightTotal = sokCoreDefs.reduce((s, d) => s + d.intraGroupWeight, 0);
  if (sokCoreDefs.length === 0 || sokWeightTotal <= 0) {
    return webTufeChains.food;
  }

  const sokChainInputs: ChainLinkItemInput[] = sokCoreDefs.map((d) => {
    const built = buildInternalItemSeries(d.observations, d.seriesMode, webTufeChains, {
      interpolationMode: d.interpolationMode,
      periods: internalPeriods,
    });
    return {
      id: d.id,
      inIndex: d.inIndex,
      intraGroupWeight: d.intraGroupWeight,
      chainFromPeriod: d.chainFromPeriod,
      chainWeight: d.chainWeight,
      weightsByYear: d.weightsByYear,
      internalMonthlyIndex: built.internalIndex,
      internalMonthlyPrice: built.internalPrice,
    };
  });

  const sokCoreIdx = computeChainLinkedGroupIndex(
    internalPeriods,
    sokChainInputs,
    FIRST_CHAIN_LINK_YEAR
  ).indexByPeriod;

  const rawComp: Record<string, number> = {};
  let level = 100;

  for (let i = 0; i < internalPeriods.length; i++) {
    const p = internalPeriods[i];
    if (i === 0) {
      rawComp[p] = 100;
      continue;
    }
    const prevP = internalPeriods[i - 1];
    const wtMom = webTufeChains.food[p] / webTufeChains.food[prevP] - 1;
    const sokMom = sokCoreIdx[p] / sokCoreIdx[prevP] - 1;
    const residualMom = (wtMom - overlapShare * sokMom) / (1 - overlapShare);
    const safeMom = Math.max(-0.25, Math.min(0.35, residualMom));
    level *= 1 + safeMom;
    rawComp[p] = level;
  }

  const base2025 = rawComp[DISPLAY_START_PERIOD] || 100;
  const rebased: Record<string, number> = {};
  for (const p of internalPeriods) {
    rebased[p] = (rawComp[p] / base2025) * 100;
  }
  return rebased;
}

export interface ChainedHeadlineResult {
  indexByPeriod: Record<string, number>;
  weightsByPeriod: Record<string, Record<GroupId, number>>;
  chainLinkYears: number[];
  linkPeriodByYear: Record<number, string>;
  groupYoYContribByPeriod: Record<string, Record<GroupId, number | null>>;
}

/**
 * Computes the headline index over `periods` from 9 group indices with non-retrospective
 * annual December chain-linking when active survey weights take effect (`effectiveFrom`).
 *
 * - When `effectiveFrom` is null or after the last period in `periods`, computes pure
 *   fixed-base Laspeyres with `baseWeights` (100% identical to historical behavior).
 * - When `effectiveFrom` falls inside `periods`, all historical periods `< effectiveFrom`
 *   remain strictly on `baseWeights` (zero retrospective revision), while periods
 *   `>= effectiveFrom` chain onto the preceding link month (December for January effective
 *   dates) using `activeWeights`, preserving exact level continuity and exact Ribe (1999)
 *   two-part additive YoY contributions.
 */
export function computeChainedHeadlineIndex(
  periods: string[],
  groupIndices: Record<GroupId, Record<string, number>>,
  baseWeights: Record<GroupId, number>,
  activeWeights: Record<GroupId, number>,
  effectiveFrom: string | null
): ChainedHeadlineResult {
  const baseTotal = ALL_GROUP_IDS.reduce((acc, gid) => acc + baseWeights[gid], 0);
  const activeTotal = ALL_GROUP_IDS.reduce((acc, gid) => acc + activeWeights[gid], 0);

  const indexByPeriod: Record<string, number> = {};
  const weightsByPeriod: Record<string, Record<GroupId, number>> = {};
  const linkPeriodByYear: Record<number, string> = {};
  const chainLinkYearSet = new Set<number>();

  const hasEffectivePeriod =
    effectiveFrom !== null &&
    isValidPeriod(effectiveFrom) &&
    periods.some((p) => p >= effectiveFrom);

  const effYear = hasEffectivePeriod ? Number.parseInt(effectiveFrom!.slice(0, 4), 10) : null;

  for (const p of periods) {
    if (!hasEffectivePeriod || p < effectiveFrom!) {
      let sum = 0;
      for (const gid of ALL_GROUP_IDS) {
        sum += (baseWeights[gid] / baseTotal) * groupIndices[gid][p];
      }
      indexByPeriod[p] = sum;
      weightsByPeriod[p] = baseWeights;
      continue;
    }

    const year = Number.parseInt(p.slice(0, 4), 10);
    const linkPeriod =
      year === effYear ? previousPeriod(effectiveFrom!) : `${year - 1}-12`;
    const linkHeadlineIdx = indexByPeriod[linkPeriod];

    if (
      typeof linkHeadlineIdx === 'number' &&
      Number.isFinite(linkHeadlineIdx) &&
      linkHeadlineIdx > 0
    ) {
      linkPeriodByYear[year] = linkPeriod;
      chainLinkYearSet.add(year);
      let relSum = 0;
      for (const gid of ALL_GROUP_IDS) {
        const groupLink = groupIndices[gid][linkPeriod];
        const ratio =
          typeof groupLink === 'number' && Number.isFinite(groupLink) && groupLink > 0
            ? groupIndices[gid][p] / groupLink
            : 1;
        relSum += (activeWeights[gid] / activeTotal) * ratio;
      }
      indexByPeriod[p] = linkHeadlineIdx * relSum;
      weightsByPeriod[p] = activeWeights;
    } else {
      let sum = 0;
      for (const gid of ALL_GROUP_IDS) {
        sum += (activeWeights[gid] / activeTotal) * groupIndices[gid][p];
      }
      indexByPeriod[p] = sum;
      weightsByPeriod[p] = activeWeights;
    }
  }

  const groupYoYContribByPeriod: Record<string, Record<GroupId, number | null>> = {};
  for (let t = 0; t < periods.length; t++) {
    const p = periods[t];
    const contribMap = {} as Record<GroupId, number | null>;
    if (t < 12) {
      for (const gid of ALL_GROUP_IDS) {
        contribMap[gid] = null;
      }
      groupYoYContribByPeriod[p] = contribMap;
      continue;
    }

    const prevY = periods[t - 12];
    const year = Number.parseInt(p.slice(0, 4), 10);
    const prevYear = Number.parseInt(prevY.slice(0, 4), 10);
    const linkP = linkPeriodByYear[year];
    const prevLinkP = linkPeriodByYear[prevYear];
    const currW = weightsByPeriod[p];
    const prevW = weightsByPeriod[prevY];
    const currTotal = ALL_GROUP_IDS.reduce((acc, gid) => acc + currW[gid], 0);
    const prevTotal = ALL_GROUP_IDS.reduce((acc, gid) => acc + prevW[gid], 0);

    for (const gid of ALL_GROUP_IDS) {
      if (linkP && indexByPeriod[linkP] !== undefined && groupIndices[gid][linkP] !== undefined) {
        contribMap[gid] = computeRibeYoYContribution({
          prevYearWeightShare: prevW[gid] / prevTotal,
          currYearWeightShare: currW[gid] / currTotal,
          componentIndexPrevYear: groupIndices[gid][prevY],
          componentIndexLink: groupIndices[gid][linkP],
          componentIndexCurr: groupIndices[gid][p],
          parentIndexPrevYear: indexByPeriod[prevY],
          parentIndexLink: indexByPeriod[linkP],
          componentIndexPrevLink: prevLinkP ? groupIndices[gid][prevLinkP] : undefined,
          parentIndexPrevLink: prevLinkP ? indexByPeriod[prevLinkP] : undefined,
          isChainLinked: true,
        });
      } else {
        const w = currW[gid] / currTotal;
        contribMap[gid] =
          ((w * (groupIndices[gid][p] - groupIndices[gid][prevY])) / indexByPeriod[prevY]) * 100;
      }
    }
    groupYoYContribByPeriod[p] = contribMap;
  }

  return {
    indexByPeriod,
    weightsByPeriod,
    chainLinkYears: [...chainLinkYearSet].sort((a, b) => a - b),
    linkPeriodByYear,
    groupYoYContribByPeriod,
  };
}

interface ValidatedEngineState {
  pricesDataset: PricesDataset;
  webtufeDataset: WebTufeDataset;
  surveyDataset: SurveyWeightsDataset;
  webtufeMap: Map<string, WebTufeMonthlyRow>;
  internalPeriods: string[];
  displayPeriods: string[];
  latestPeriod: string;
  prevYearPeriod: string;
  lastDataUpdated: string;
  latestFoodSubgroups: WebTufeSubgroup[];
  benchmarks: {
    wt2025: Record<string, number | null>;
    tuik2025: Record<string, number | null>;
  };
  rawTuikByGroup: Record<GroupId, number>;
  normalizedTuikByGroup: Record<GroupId, number>;
  resolvedStudentWeights: ResolvedStudentWeights;
  allRecords: InternalItemRecord[];
  visibleRecords: InternalItemRecord[];
}

function buildValidatedEngineState(
  rawPrices: unknown,
  rawWebTufe: unknown,
  rawSurvey: unknown
): ValidatedEngineState {
  const pricesDataset = parsePricesDataset(rawPrices);
  const webtufeDataset = parseWebTufeDataset(rawWebTufe);
  const surveyDataset = parseSurveyWeightsDataset(rawSurvey);

  const latestPeriod = detectLatestPeriod(webtufeDataset);
  const internalPeriods = buildInternalPeriodsList(latestPeriod);
  const displayPeriods = internalPeriods.filter((p) => p >= DISPLAY_START_PERIOD);
  const prevYearPeriod =
    internalPeriods.length >= 13
      ? internalPeriods[internalPeriods.length - 13]
      : DISPLAY_START_PERIOD;
  const lastDataUpdated = detectLastDataUpdated(pricesDataset, webtufeDataset, latestPeriod);

  const wtMap = buildWebTufeMap(webtufeDataset);
  const baseChains = buildWebTufeChains(internalPeriods, wtMap);
  const latestFoodSubgroups = getLatestWebTufeFoodSubgroups(webtufeDataset);
  const overlapShare = computeFoodOverlapWeightShare(
    webtufeDataset.tuik_2026_weights.gida_alkolsuz,
    latestFoodSubgroups
  );

  const preliminaryDefs = buildAllItemDefinitions(baseChains, {
    prices: pricesDataset,
    webtufe: webtufeDataset,
  });
  const resolvedChains: WebTufeChainIndices = {
    ...baseChains,
    foodComplementary: buildComplementaryFoodChain(
      preliminaryDefs,
      baseChains,
      internalPeriods,
      overlapShare
    ),
  };

  const hydrateCtx = {
    internalPeriods,
    displayPeriods,
    latestPeriod,
    prevYearPeriod,
    lastDataUpdated,
  };
  const allRecords = buildAllItemDefinitions(resolvedChains, {
    prices: pricesDataset,
    webtufe: webtufeDataset,
  }).map((def) => hydrateItem(def, resolvedChains, hydrateCtx));
  const visibleRecords = allRecords.filter((rec) => isVisibleSeries(rec.item));

  const tuikRaw = webtufeDataset.tuik_2026_weights;
  const rawTuikByGroup: Record<GroupId, number> = {
    gida: readRequiredTuikWeight(tuikRaw, 'gida_alkolsuz'),
    ulastirma: readRequiredTuikWeight(tuikRaw, 'ulastirma'),
    barinma: readRequiredTuikWeight(tuikRaw, 'konut'),
    yemekhane_kafe: readRequiredTuikWeight(tuikRaw, 'lokanta_konaklama'),
    giyim: readRequiredTuikWeight(tuikRaw, 'giyim_ayakkabi'),
    spor_kultur: readRequiredTuikWeight(tuikRaw, 'eglence_spor_kultur'),
    bilgi_iletisim: readRequiredTuikWeight(tuikRaw, 'bilgi_iletisim'),
    alkol_tutun: readRequiredTuikWeight(tuikRaw, 'alkol_tutun'),
    egitim_kampus: readRequiredTuikWeight(tuikRaw, 'egitim'),
  };
  const normalizedTuikByGroup = normalizeWeightsTo100(rawTuikByGroup);
  const resolvedStudentWeights = resolveStudentWeights(surveyDataset, latestPeriod);
  const benchmarks = buildBenchmarkIndices(displayPeriods, wtMap);

  return {
    pricesDataset,
    webtufeDataset,
    surveyDataset,
    webtufeMap: wtMap,
    internalPeriods,
    displayPeriods,
    latestPeriod,
    prevYearPeriod,
    lastDataUpdated,
    latestFoodSubgroups,
    benchmarks,
    rawTuikByGroup,
    normalizedTuikByGroup,
    resolvedStudentWeights,
    allRecords,
    visibleRecords,
  };
}

let cachedDefaultEngineState: ValidatedEngineState | null = null;
function getDefaultEngineState(): ValidatedEngineState {
  if (!cachedDefaultEngineState) {
    cachedDefaultEngineState = buildValidatedEngineState(
      pricesJson,
      webtufeJson,
      surveyWeightsJson
    );
  }
  return cachedDefaultEngineState;
}

function computeLateEntryLinkIndices(
  groupId: GroupId,
  records: InternalItemRecord[],
  internalPeriods: string[]
): Record<string, number> {
  const result: Record<string, number> = {};
  const specs = SUBGROUP_SPECS.filter((s) => s.groupId === groupId);
  const recordById = new Map(records.map((r) => [r.item.id, r]));

  for (const rec of records) {
    if (!rec.item.inIndex || rec.item.intraGroupWeight <= 0) continue;
    const baseVal = rec.internalMonthlyIndex[DISPLAY_START_PERIOD];
    if (typeof baseVal === 'number' && Number.isFinite(baseVal) && baseVal > 0) continue;

    const entryPeriod = internalPeriods.find((p) => {
      const v = rec.internalMonthlyIndex[p];
      return typeof v === 'number' && Number.isFinite(v) && v > 0;
    });
    if (!entryPeriod || entryPeriod <= DISPLAY_START_PERIOD) continue;

    const spec = specs.find((s) => s.itemIds.includes(rec.item.id));
    const peerRecords = (
      spec
        ? spec.itemIds
            .map((id) => recordById.get(id))
            .filter((r): r is InternalItemRecord => Boolean(r))
        : records
    ).filter(
      (peer) =>
        peer.item.id !== rec.item.id &&
        peer.item.inIndex &&
        peer.item.intraGroupWeight > 0 &&
        typeof peer.internalMonthlyIndex[DISPLAY_START_PERIOD] === 'number' &&
        typeof peer.internalMonthlyIndex[entryPeriod] === 'number'
    );

    const peerW = peerRecords.reduce((s, p) => s + p.item.intraGroupWeight, 0);
    if (peerW > 0) {
      const peerSum = peerRecords.reduce(
        (s, p) => s + p.item.intraGroupWeight * p.internalMonthlyIndex[entryPeriod],
        0
      );
      result[rec.item.id] = peerSum / peerW;
    }
  }
  return result;
}

function buildGroupSubgroups(params: {
  groupId: GroupId;
  groupRecords: InternalItemRecord[];
  groupChainResult: ChainLinkedGroupResult;
  lateEntryLinkIndex: Record<string, number>;
  groupWeight: number;
  weightTotal: number;
  prevYearGroupWeightShare: number;
  groupYoYContrib: number | null;
  prevYearHeadlineIndex: number | null;
  headlineLinkPeriod: string | undefined;
  headlineIndexAtLink: number | undefined;
  headlinePrevLinkPeriod: string | undefined;
  headlineIndexAtPrevLink: number | undefined;
  internalPeriods: string[];
  displayPeriods: string[];
  latestPeriod: string;
  prevYearPeriod: string;
  webtufeDataset: WebTufeDataset;
}): ExpenditureSubgroup[] {
  const {
    groupId,
    groupRecords,
    groupChainResult,
    lateEntryLinkIndex,
    groupWeight,
    weightTotal,
    prevYearGroupWeightShare,
    groupYoYContrib,
    prevYearHeadlineIndex,
    headlineLinkPeriod,
    headlineIndexAtLink,
    headlinePrevLinkPeriod,
    headlineIndexAtPrevLink,
    internalPeriods,
    displayPeriods,
    latestPeriod,
    prevYearPeriod,
    webtufeDataset,
  } = params;

  if (groupId === 'giyim') {
    const wtApparel = buildWebTufeApparelSubgroups(
      groupWeight,
      groupYoYContrib,
      getLatestWebTufeApparelSubgroupsMonthly(webtufeDataset)
    );
    if (wtApparel.length > 0) return wtApparel;
  }

  const activeWeights = groupChainResult.latestActiveWeights;
  const latestYear = Number.parseInt(latestPeriod.slice(0, 4), 10);
  const prevYear = Number.parseInt(prevYearPeriod.slice(0, 4), 10);
  const prevYearWeights = groupChainResult.activeWeightsByYear[prevYear] ?? activeWeights;
  const totalPrevYearWeight = Object.values(prevYearWeights).reduce((sum, w) => sum + w, 0);
  const isCurrentYearChained = groupChainResult.chainLinkYears.includes(latestYear);
  const isPrevYearChained = groupChainResult.chainLinkYears.includes(prevYear);
  const linkPeriod = `${latestYear - 1}-12`;
  const prevLinkPeriod = `${prevYear - 1}-12`;
  const groupFullIdx = groupChainResult.indexByPeriod;

  const recordById = new Map(groupRecords.map((rec) => [rec.item.id, rec]));
  const specs = SUBGROUP_SPECS.filter((s) => s.groupId === groupId);

  const rawEntries = specs
    .map((spec) => {
      const subRecords = spec.itemIds
        .map((id) => recordById.get(id))
        .filter((rec): rec is InternalItemRecord => Boolean(rec));

      const rawActiveWeight = subRecords.reduce(
        (sum, rec) => sum + (activeWeights[rec.item.id] ?? 0),
        0
      );
      const rawPrevYearWeight = subRecords.reduce(
        (sum, rec) => sum + (prevYearWeights[rec.item.id] ?? 0),
        0
      );
      return { spec, subRecords, rawActiveWeight, rawPrevYearWeight };
    })
    .filter((entry) => entry.rawActiveWeight > 0 && entry.subRecords.length > 0);

  if (rawEntries.length === 0) return [];

  const totalRawWeight = rawEntries.reduce((sum, e) => sum + e.rawActiveWeight, 0);
  const normalizedIntra = normalizeSubgroupWeightsTo100(rawEntries.map((e) => e.rawActiveWeight));

  return rawEntries.map((entry, idx) => {
    const chainResult = computeChainLinkedGroupIndex(
      internalPeriods,
      entry.subRecords.map((rec) => ({
        id: rec.item.id,
        inIndex: rec.item.inIndex,
        intraGroupWeight: rec.item.intraGroupWeight,
        chainFromPeriod: rec.item.chainFromPeriod,
        chainWeight: rec.item.chainWeight,
        weightsByYear: rec.item.weightsByYear,
        internalMonthlyIndex: rec.internalMonthlyIndex,
        internalMonthlyPrice: rec.internalMonthlyPrice,
      })),
      FIRST_CHAIN_LINK_YEAR,
      {
        forceChainYears: groupChainResult.chainLinkYears,
        lateEntryLinkIndex,
      }
    );

    const fullIdx = chainResult.indexByPeriod;
    const fullMoM: Record<string, number | null> = {};
    const fullYoY: Record<string, number | null> = {};

    for (let t = 0; t < internalPeriods.length; t++) {
      const p = internalPeriods[t];
      const currVal = fullIdx[p];
      if (currVal === undefined) {
        fullMoM[p] = null;
        fullYoY[p] = null;
        continue;
      }
      if (t > 0) {
        const prevVal = fullIdx[internalPeriods[t - 1]];
        fullMoM[p] = prevVal !== undefined && prevVal > 0 ? ((currVal / prevVal) - 1) * 100 : null;
      } else {
        fullMoM[p] = null;
      }
      if (t >= 12) {
        const prevYVal = fullIdx[internalPeriods[t - 12]];
        fullYoY[p] =
          prevYVal !== undefined && prevYVal > 0 ? ((currVal / prevYVal) - 1) * 100 : null;
      } else {
        fullYoY[p] = null;
      }
    }

    const basePeriod = chainResult.basePeriod;
    const series: SubgroupSeriesPoint[] = displayPeriods.filter(
      (p) => fullIdx[p] !== undefined
    ).map((p) => ({
      period: p,
      label: formatPeriodShort(p),
      index: Number(fullIdx[p].toFixed(2)),
      mom: fullMoM[p] !== null ? Number(fullMoM[p]!.toFixed(2)) : null,
      yoy: fullYoY[p] !== null ? Number(fullYoY[p]!.toFixed(2)) : null,
    }));

    const latestIndex = Number((fullIdx[latestPeriod] ?? 100).toFixed(2));
    const cumulativeChange =
      basePeriod === DISPLAY_START_PERIOD ? Number((latestIndex - 100).toFixed(2)) : null;
    const intraGroupWeight = normalizedIntra[idx];
    const headlineWeight = Number(((groupWeight * intraGroupWeight) / 100).toFixed(2));

    let headlineYoYContrib: number | null = null;
    const currWeightShare = entry.rawActiveWeight / totalRawWeight;
    const prevWeightShare =
      totalPrevYearWeight > 0 ? entry.rawPrevYearWeight / totalPrevYearWeight : 0;
    const hasRequiredPrevYear = prevWeightShare === 0 || fullIdx[prevYearPeriod] !== undefined;
    const hasRequiredLink = !isCurrentYearChained || fullIdx[linkPeriod] !== undefined;

    if (
      prevYearHeadlineIndex !== null &&
      prevYearHeadlineIndex > 0 &&
      groupFullIdx[prevYearPeriod] !== undefined &&
      groupFullIdx[prevYearPeriod] > 0 &&
      fullIdx[latestPeriod] !== undefined &&
      hasRequiredPrevYear &&
      hasRequiredLink
    ) {
      if (
        headlineLinkPeriod &&
        typeof headlineIndexAtLink === 'number' &&
        headlineIndexAtLink > 0 &&
        groupFullIdx[headlineLinkPeriod] !== undefined &&
        groupFullIdx[headlineLinkPeriod] > 0 &&
        fullIdx[headlineLinkPeriod] !== undefined
      ) {
        const currGroupWeightShare = groupWeight / weightTotal;
        const groupPrevLinkRatio =
          headlinePrevLinkPeriod &&
          typeof headlineIndexAtPrevLink === 'number' &&
          headlineIndexAtPrevLink > 0 &&
          groupFullIdx[headlinePrevLinkPeriod] > 0
            ? headlineIndexAtPrevLink / groupFullIdx[headlinePrevLinkPeriod]
            : 1;

        let subPart1Num = 0;
        if (prevWeightShare > 0 && fullIdx[prevYearPeriod] !== undefined) {
          const subPrevLinkRatio =
            isPrevYearChained && fullIdx[prevLinkPeriod] > 0 && groupFullIdx[prevLinkPeriod] > 0
              ? groupFullIdx[prevLinkPeriod] / fullIdx[prevLinkPeriod]
              : 1;
          subPart1Num =
            prevWeightShare * subPrevLinkRatio * (fullIdx[headlineLinkPeriod] - fullIdx[prevYearPeriod]);
        }

        let subPart2Num = 0;
        if (currWeightShare > 0) {
          if (isCurrentYearChained && fullIdx[headlineLinkPeriod] > 0) {
            subPart2Num =
              currWeightShare *
              groupFullIdx[headlineLinkPeriod] *
              ((fullIdx[latestPeriod] - fullIdx[headlineLinkPeriod]) / fullIdx[headlineLinkPeriod]);
          } else {
            subPart2Num = currWeightShare * (fullIdx[latestPeriod] - fullIdx[headlineLinkPeriod]);
          }
        }

        const headlinePart1 =
          prevYearGroupWeightShare * groupPrevLinkRatio * (subPart1Num / prevYearHeadlineIndex);
        const headlinePart2 =
          currGroupWeightShare *
          (headlineIndexAtLink / prevYearHeadlineIndex) *
          (subPart2Num / groupFullIdx[headlineLinkPeriod]);
        headlineYoYContrib = Number(((headlinePart1 + headlinePart2) * 100).toFixed(2));
      } else {
        const groupYoYContribPctPts = computeRibeYoYContribution({
          prevYearWeightShare: prevWeightShare,
          currYearWeightShare: currWeightShare,
          componentIndexPrevYear: fullIdx[prevYearPeriod] ?? 100,
          componentIndexLink: fullIdx[linkPeriod] ?? 100,
          componentIndexCurr: fullIdx[latestPeriod],
          parentIndexPrevYear: groupFullIdx[prevYearPeriod],
          parentIndexLink: groupFullIdx[linkPeriod] ?? groupFullIdx[prevYearPeriod],
          componentIndexPrevLink: isPrevYearChained ? fullIdx[prevLinkPeriod] : undefined,
          parentIndexPrevLink: isPrevYearChained ? groupFullIdx[prevLinkPeriod] : undefined,
          isChainLinked: isCurrentYearChained,
        });
        const headlineScale =
          (groupWeight / weightTotal) * (groupFullIdx[prevYearPeriod] / prevYearHeadlineIndex);
        headlineYoYContrib = Number((headlineScale * groupYoYContribPctPts).toFixed(2));
      }
    }

    return {
      id: entry.spec.id,
      groupId,
      code: entry.spec.code,
      name: entry.spec.name,
      shortName: entry.spec.shortName,
      description: entry.spec.description,
      dataOrigin: entry.spec.dataOrigin,
      intraGroupWeight,
      headlineWeight,
      basePeriod,
      series,
      latestIndex,
      cumulativeChange,
      latestMoM: fullMoM[latestPeriod] !== null ? Number(fullMoM[latestPeriod]!.toFixed(2)) : null,
      latestYoY: fullYoY[latestPeriod] !== null ? Number(fullYoY[latestPeriod]!.toFixed(2)) : null,
      headlineYoYContrib,
      underlyingSeriesCount: entry.subRecords.filter(
        (rec) => (activeWeights[rec.item.id] ?? 0) > 0
      ).length,
    };
  });
}

function monthsBetweenPeriods(fromYm: string, toYm: string): number {
  const [fy, fm] = fromYm.split('-').map((n) => Number.parseInt(n, 10));
  const [ty, tm] = toYm.split('-').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(fy) || !Number.isFinite(fm) || !Number.isFinite(ty) || !Number.isFinite(tm)) {
    return 0;
  }
  return (ty - fy) * 12 + (tm - fm);
}

function isMarketCarryForwardSeries(item: TrackedItem): boolean {
  return (
    item.seriesMode === 'interpolated_chain' ||
    item.id.startsWith('betam_') ||
    item.id.startsWith('endeksa_') ||
    item.id.startsWith('kira_') ||
    item.id.startsWith('sok_') ||
    item.id.startsWith('ofisgross_')
  );
}

function isCommunityConfidence(conf: string | undefined): boolean {
  return conf === 'community_reported' || conf === 'community_estimate';
}

function computeDataQuality(
  groups: ExpenditureGroup[],
  getGroupWeight: (g: ExpenditureGroup) => number,
  weightTotal: number,
  isPreliminary: boolean,
  activeWeightsByGroup: Record<GroupId, Record<string, number>>,
  displayPeriods: string[],
  latestPeriod: string
): DataQualityMetrics {
  let directRaw = 0;
  let interpolatedRaw = 0;
  let proxyRaw = 0;
  let communityRaw = 0;
  let sparseItemsCount = 0;
  let staleItemsCount = 0;
  let staleWeightRaw = 0;
  const staleItemIds: string[] = [];
  const totalDisplayMonths = Math.max(1, displayPeriods.length);

  for (const g of groups) {
    const groupShare = (getGroupWeight(g) / weightTotal) * 100;
    const activeWeights = activeWeightsByGroup[g.id] ?? {};
    const activeEntries = g.items
      .map((item) => ({
        item,
        weight: activeWeights[item.id] ?? (item.inIndex ? item.intraGroupWeight : 0),
      }))
      .filter((entry) => entry.weight > 0);
    const intraTotal = activeEntries.reduce((s, e) => s + e.weight, 0);
    if (intraTotal <= 0) continue;

    for (const { item, weight } of activeEntries) {
      const headlineShare = groupShare * (weight / intraTotal);
      const isProxyChain = item.seriesMode.startsWith('webtufe_') || item.confidence === 'webtufe';

      if (isProxyChain) {
        proxyRaw += headlineShare;
      } else if (item.seriesMode === 'interpolated_chain') {
        // Split interpolated_chain weight honestly between actually observed months in 2025+
        // and gap months bridged by Web TÜFE interpolation.
        const byPeriod = new Map<string, PriceObservation>();
        for (const obs of item.displayObservations) {
          byPeriod.set(obs.date.slice(0, 7), obs);
        }
        const observedMonths = Math.min(totalDisplayMonths, byPeriod.size);
        const obsRatio = observedMonths / totalDisplayMonths;
        interpolatedRaw += headlineShare * (1 - obsRatio);

        if (observedMonths > 0) {
          const communityObsMonths = [...byPeriod.values()].filter((o) =>
            isCommunityConfidence(o.confidence)
          ).length;
          const communityObsShare = communityObsMonths / observedMonths;
          communityRaw += headlineShare * obsRatio * communityObsShare;
          directRaw += headlineShare * obsRatio * (1 - communityObsShare);
        }
      } else if (isCommunityConfidence(item.confidence)) {
        communityRaw += headlineShare;
      } else {
        directRaw += headlineShare;
      }

      if (!isProxyChain && item.displayObservations.length <= 2) {
        sparseItemsCount += 1;
      }

      if (!isProxyChain) {
        const lastObsPeriod = item.observations[item.observations.length - 1]?.date.slice(0, 7);
        const lagMonths = lastObsPeriod
          ? monthsBetweenPeriods(lastObsPeriod, latestPeriod)
          : Number.POSITIVE_INFINITY;
        const staleThresholdMonths = isMarketCarryForwardSeries(item) ? 2 : 12;
        if (lagMonths >= staleThresholdMonths) {
          staleItemsCount += 1;
          staleWeightRaw += headlineShare;
          staleItemIds.push(item.id);
        }
      }
    }
  }

  // Round to 1 decimal while preserving exact 100.0 sum across all 4 quality buckets
  const interpolatedWeightPct = Number(interpolatedRaw.toFixed(1));
  const proxyWeightPct = Number(proxyRaw.toFixed(1));
  const communityWeightPct = Number(communityRaw.toFixed(1));
  const directObservedWeightPct = Number(
    Math.max(0, 100 - interpolatedWeightPct - proxyWeightPct - communityWeightPct).toFixed(1)
  );
  const staleWeightPct = Number(staleWeightRaw.toFixed(1));

  // Ensure directRaw is referenced and sanity-bounded
  void directRaw;

  return {
    directObservedWeightPct,
    interpolatedWeightPct,
    proxyWeightPct,
    communityWeightPct,
    sparseItemsCount,
    staleItemsCount,
    staleWeightPct,
    staleItemIds,
    isPreliminary,
  };
}

function buildHeadlineHighlights(
  groups: ExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  displayMonthCount: number,
  latestWebTufeFoodYoY: number | null
): HeadlineHighlight[] {
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const bySub = new Map(allSubgroups.map((s) => [s.id, s]));

  const diningGroup = byGroup.get('yemekhane_kafe')!;
  const transportGroup = byGroup.get('ulastirma')!;
  const housingGroup = byGroup.get('barinma')!;
  const foodGroup = byGroup.get('gida')!;

  const yemekhaneSub = bySub.get('yemekhane_merkez');
  const egoSub = bySub.get('ulastirma_ego');
  const dolmusSub = bySub.get('ulastirma_dolmus');
  const yurtSub = bySub.get('barinma_hu_yurt');
  const kiraSub = bySub.get('barinma_kira');
  const enerjiSub = bySub.get('barinma_enerji_su');

  const yemekhaneTitle = yemekhaneSub
    ? `Kampüs Yemekhane alt grubu son 12 ayda ${formatPct(yemekhaneSub.latestYoY, 1)}, Oca 2025 = 100 bazında ${formatPct(yemekhaneSub.cumulativeChange, 1, true)} yükseldi.`
    : `Yemekhane & Kafe grubu Oca 2025 = 100 bazında ${formatNumber(diningGroup.latestIndex, 1)} düzeyinde.`;

  const transportTitle =
    egoSub && dolmusSub
      ? `EGO Toplu Taşıma alt grubu yıllık ${formatPct(egoSub.latestYoY, 1)}, Minibüs & Dolmuş alt grubu ${formatPct(dolmusSub.latestYoY, 1)} arttı.`
      : `Ulaştırma grubu Oca 2025 = 100 bazında ${formatNumber(transportGroup.latestIndex, 1)} düzeyinde.`;

  const housingTitle =
    yurtSub && kiraSub && enerjiSub
      ? `Üniversite Yurtları yıllık ${formatPct(yurtSub.latestYoY, 1)}, Kiralık Konut ${formatPct(kiraSub.latestYoY, 1)}, Enerji & Su ${formatPct(enerjiSub.latestYoY, 1)} değişti.`
      : `Konut & Barınma grubu Oca 2025 = 100 bazında ${formatNumber(housingGroup.latestIndex, 1)} düzeyinde.`;

  return [
    {
      id: 'yemekhane',
      groupId: 'yemekhane_kafe',
      subgroupId: yemekhaneSub?.id,
      kicker: 'Yemekhane & Kafe',
      title: yemekhaneTitle,
      metric:
        yemekhaneSub?.latestYoY !== null && yemekhaneSub?.latestYoY !== undefined
          ? `${formatPct(yemekhaneSub.latestYoY, 1, true)} alt grup YoY`
          : `${formatPct(diningGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(diningGroup.latestYoY, 1)} · Oca 2025 = 100 kümülatif ${formatPct(diningGroup.cumulativeChange, 1, true)}`,
    },
    {
      id: 'ulastirma',
      groupId: 'ulastirma',
      subgroupId: egoSub?.id,
      kicker: 'Ulaştırma',
      title: transportTitle,
      metric:
        egoSub?.latestYoY !== null && egoSub?.latestYoY !== undefined
          ? `${formatPct(egoSub.latestYoY, 1, true)} EGO YoY`
          : `${formatPct(transportGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(transportGroup.latestYoY, 1)} · Oca 2025 = 100 kümülatif ${formatPct(transportGroup.cumulativeChange, 1, true)}`,
    },
    {
      id: 'barinma',
      groupId: 'barinma',
      subgroupId: yurtSub?.id,
      kicker: 'Konut & Barınma',
      title: housingTitle,
      metric: `${formatPct(housingGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Oca 2025 = 100 kümülatif ${formatPct(housingGroup.cumulativeChange, 1, true)} · Endeks ${formatNumber(housingGroup.latestIndex, 1)}`,
    },
    {
      id: 'gida',
      groupId: 'gida',
      subgroupId: 'gida_taze_genel',
      kicker: 'Gıda & Market',
      title: `Temel gıda alt grupları ve Web TÜFE Gıda zinciri ${displayMonthCount} aylık endeksi sürüklüyor.`,
      metric:
        latestWebTufeFoodYoY !== null
          ? `${formatPct(latestWebTufeFoodYoY, 2, true)} Web TÜFE Gıda`
          : `${formatPct(foodGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(foodGroup.latestYoY, 1)} · Oca 2025 = 100 kümülatif ${formatPct(foodGroup.cumulativeChange, 1, true)}`,
    },
  ];
}

export interface ComputeIndexReportOptions {
  pricesDataset?: unknown;
  webtufeDataset?: unknown;
  surveyWeightsDataset?: unknown;
}

export function computeIndexReport(
  weightProfile: WeightProfileId = 'student_budget',
  options?: ComputeIndexReportOptions
): IndexReport {
  const hasOverrides =
    options !== undefined &&
    (options.pricesDataset !== undefined ||
      options.webtufeDataset !== undefined ||
      options.surveyWeightsDataset !== undefined);

  const state = hasOverrides
    ? buildValidatedEngineState(
        options?.pricesDataset ?? pricesJson,
        options?.webtufeDataset ?? webtufeJson,
        options?.surveyWeightsDataset ?? surveyWeightsJson
      )
    : getDefaultEngineState();

  const {
    webtufeDataset,
    webtufeMap: wtMap,
    internalPeriods,
    displayPeriods,
    latestPeriod,
    prevYearPeriod,
    lastDataUpdated,
    latestFoodSubgroups,
    benchmarks,
    rawTuikByGroup,
    normalizedTuikByGroup,
    resolvedStudentWeights,
    allRecords,
    visibleRecords,
  } = state;

  const isSurveyEffectiveInLatest =
    resolvedStudentWeights.weightEffectiveFrom !== null &&
    resolvedStudentWeights.weightEffectiveFrom <= latestPeriod;
  const effectiveLatestStudentWeights = isSurveyEffectiveInLatest
    ? resolvedStudentWeights.weights
    : resolvedStudentWeights.proxyWeights;

  const groupConfigs = buildGroupConfigs(
    rawTuikByGroup,
    normalizedTuikByGroup,
    effectiveLatestStudentWeights
  );

  const internalGroupIndices = {} as Record<GroupId, Record<string, number>>;
  const internalGroupMoM = {} as Record<GroupId, Record<string, number | null>>;
  const internalGroupYoY = {} as Record<GroupId, Record<string, number | null>>;
  const chainLinkYearSet = new Set<number>();
  const activeWeightsByGroup = {} as Record<GroupId, Record<string, number>>;
  const chainResultByGroup = {} as Record<GroupId, ChainLinkedGroupResult>;
  const recordsByGroup = {} as Record<GroupId, InternalItemRecord[]>;
  const lateEntryLinkByGroup = {} as Record<GroupId, Record<string, number>>;

  const groups: ExpenditureGroup[] = groupConfigs.map((cfg) => {
    const records = visibleRecords.filter((rec) => rec.item.groupId === cfg.id);
    recordsByGroup[cfg.id] = records;
    const items = records.map((rec) => rec.item);
    const lateEntryLinkIndex = computeLateEntryLinkIndices(cfg.id, records, internalPeriods);
    lateEntryLinkByGroup[cfg.id] = lateEntryLinkIndex;

    const chainResult = computeChainLinkedGroupIndex(
      internalPeriods,
      records.map((rec) => ({
        id: rec.item.id,
        inIndex: rec.item.inIndex,
        intraGroupWeight: rec.item.intraGroupWeight,
        chainFromPeriod: rec.item.chainFromPeriod,
        chainWeight: rec.item.chainWeight,
        weightsByYear: rec.item.weightsByYear,
        internalMonthlyIndex: rec.internalMonthlyIndex,
        internalMonthlyPrice: rec.internalMonthlyPrice,
      })),
      FIRST_CHAIN_LINK_YEAR,
      { lateEntryLinkIndex }
    );
    for (const yr of chainResult.chainLinkYears) {
      chainLinkYearSet.add(yr);
    }
    chainResultByGroup[cfg.id] = chainResult;
    activeWeightsByGroup[cfg.id] = chainResult.latestActiveWeights;

    const fullIdx = chainResult.indexByPeriod;
    const fullMoM: Record<string, number | null> = {};
    const fullYoY: Record<string, number | null> = {};

    for (let t = 0; t < internalPeriods.length; t++) {
      const p = internalPeriods[t];
      if (t > 0) {
        const prevP = internalPeriods[t - 1];
        fullMoM[p] = ((fullIdx[p] / fullIdx[prevP]) - 1) * 100;
      } else {
        fullMoM[p] = null;
      }

      if (t >= 12) {
        const prevY = internalPeriods[t - 12];
        fullYoY[p] = ((fullIdx[p] / fullIdx[prevY]) - 1) * 100;
      } else {
        fullYoY[p] = null;
      }
    }

    internalGroupIndices[cfg.id] = fullIdx;
    internalGroupMoM[cfg.id] = fullMoM;
    internalGroupYoY[cfg.id] = fullYoY;

    // Slice public maps and series strictly to period >= DISPLAY_START_PERIOD (2025-01 = 100)
    const monthlyIndex: Record<string, number> = {};
    const monthlyMoM: Record<string, number | null> = {};
    const monthlyYoY: Record<string, number | null> = {};
    const series: GroupSeriesPoint[] = displayPeriods.map((p) => {
      const idx = Number(fullIdx[p].toFixed(2));
      const mom = fullMoM[p] !== null ? Number(fullMoM[p]!.toFixed(2)) : null;
      const yoy = fullYoY[p] !== null ? Number(fullYoY[p]!.toFixed(2)) : null;
      monthlyIndex[p] = fullIdx[p];
      monthlyMoM[p] = fullMoM[p];
      monthlyYoY[p] = fullYoY[p];
      return {
        period: p,
        label: formatPeriodShort(p),
        index: idx,
        mom,
        yoy,
      };
    });

    const latestIndex = Number(fullIdx[latestPeriod].toFixed(2));
    const cumulativeChange = Number((latestIndex - 100).toFixed(2));

    return {
      ...cfg,
      subgroups: [],
      items,
      series,
      monthlyIndex,
      monthlyMoM,
      monthlyYoY,
      latestIndex,
      cumulativeChange,
      latestMoM: fullMoM[latestPeriod],
      latestYoY: fullYoY[latestPeriod],
    };
  });

  const getGroupWeight = (g: ExpenditureGroup): number =>
    weightProfile === 'tuik_2026' ? g.tuik2026NormalizedWeight : g.studentBudgetWeight;

  const weightTotal = groups.reduce((acc, g) => acc + getGroupWeight(g), 0);

  // Build Headline index over internalPeriods anchored strictly at 2025-01 = 100.0,
  // preserving non-retrospective annual December chain-linking when active survey weights
  // take effect (METHODOLOGY §4.3.4).
  const headlineResult =
    weightProfile === 'tuik_2026'
      ? computeChainedHeadlineIndex(
          internalPeriods,
          internalGroupIndices,
          normalizedTuikByGroup,
          normalizedTuikByGroup,
          null
        )
      : computeChainedHeadlineIndex(
          internalPeriods,
          internalGroupIndices,
          resolvedStudentWeights.proxyWeights,
          resolvedStudentWeights.weights,
          resolvedStudentWeights.weightEffectiveFrom
        );

  for (const yr of headlineResult.chainLinkYears) {
    chainLinkYearSet.add(yr);
  }
  const internalHeadlineIndex = headlineResult.indexByPeriod;

  // Export ONLY display-window periods (period >= 2025-01, 2025-01 = 100.0)
  const headlineSeries: HeadlinePoint[] = displayPeriods.map((p) => {
    const internalT = internalPeriods.indexOf(p);
    const idxVal = internalHeadlineIndex[p];
    const roundedIdx = Number(idxVal.toFixed(2));
    const mom =
      internalT > 0
        ? ((idxVal / internalHeadlineIndex[internalPeriods[internalT - 1]]) - 1) * 100
        : null;
    const yoy =
      internalT >= 12
        ? ((idxVal / internalHeadlineIndex[internalPeriods[internalT - 12]]) - 1) * 100
        : null;

    const groupIndices = {} as Record<GroupId, number>;
    const groupYoY = {} as Record<GroupId, number | null>;
    const groupMoM = {} as Record<GroupId, number | null>;
    const groupYoYContrib = {} as Record<GroupId, number | null>;

    for (const g of groups) {
      groupIndices[g.id] = Number(internalGroupIndices[g.id][p].toFixed(2));
      groupYoY[g.id] = internalGroupYoY[g.id][p];
      groupMoM[g.id] = internalGroupMoM[g.id][p];
      groupYoYContrib[g.id] = headlineResult.groupYoYContribByPeriod[p]?.[g.id] ?? null;
    }

    const wtRow = wtMap.get(p);
    return {
      period: p,
      label: formatPeriodShort(p),
      index: roundedIdx,
      index2025: roundedIdx,
      mom: mom !== null ? Number(mom.toFixed(2)) : null,
      yoy: yoy !== null ? Number(yoy.toFixed(2)) : null,
      groupIndices,
      groupYoY,
      groupMoM,
      groupYoYContrib,
      webtufeIndex2025:
        benchmarks.wt2025[p] !== null ? Number(benchmarks.wt2025[p]!.toFixed(2)) : null,
      tuikIndex2025:
        benchmarks.tuik2025[p] !== null ? Number(benchmarks.tuik2025[p]!.toFixed(2)) : null,
      webtufeYoY: wtRow?.wt_yoy ?? null,
      tuikYoY: wtRow?.tuik_yoy ?? null,
      webtufeMoM: wtRow?.wt_mom ?? null,
      tuikMoM: wtRow?.tuik_mom ?? null,
      webtufeFoodYoY: wtRow?.food_wt_yoy ?? null,
      webtufeFoodMoM: wtRow?.food_wt_mom ?? null,
      tuikFoodYoY: wtRow?.food_tuik_yoy ?? null,
    };
  });

  const latestHeadline = headlineSeries[headlineSeries.length - 1];
  const previousHeadline = headlineSeries[headlineSeries.length - 2] ?? latestHeadline;
  const prevYearHeadlineIndex =
    internalPeriods.length >= 13 ? internalHeadlineIndex[prevYearPeriod] : null;
  const latestYear = Number.parseInt(latestPeriod.slice(0, 4), 10);
  const prevYear = Number.parseInt(prevYearPeriod.slice(0, 4), 10);
  const headlineLinkPeriod = headlineResult.linkPeriodByYear[latestYear];
  const headlinePrevLinkPeriod = headlineResult.linkPeriodByYear[prevYear];
  const prevYearGroupWeightsMap = headlineResult.weightsByPeriod[prevYearPeriod];
  const prevYearGroupWeightTotal = prevYearGroupWeightsMap
    ? ALL_GROUP_IDS.reduce((acc, gid) => acc + prevYearGroupWeightsMap[gid], 0)
    : weightTotal;

  // Populate COICOP / Web TÜFE-style subgroups for every main expenditure group
  for (const g of groups) {
    const prevYearGroupWeightShare = prevYearGroupWeightsMap
      ? prevYearGroupWeightsMap[g.id] / prevYearGroupWeightTotal
      : getGroupWeight(g) / weightTotal;

    g.subgroups = buildGroupSubgroups({
      groupId: g.id,
      groupRecords: recordsByGroup[g.id] ?? [],
      groupChainResult: chainResultByGroup[g.id],
      lateEntryLinkIndex: lateEntryLinkByGroup[g.id] ?? {},
      groupWeight: getGroupWeight(g),
      weightTotal,
      prevYearGroupWeightShare,
      groupYoYContrib: latestHeadline.groupYoYContrib[g.id] ?? null,
      prevYearHeadlineIndex,
      headlineLinkPeriod,
      headlineIndexAtLink: headlineLinkPeriod
        ? internalHeadlineIndex[headlineLinkPeriod]
        : undefined,
      headlinePrevLinkPeriod,
      headlineIndexAtPrevLink: headlinePrevLinkPeriod
        ? internalHeadlineIndex[headlinePrevLinkPeriod]
        : undefined,
      internalPeriods,
      displayPeriods,
      latestPeriod,
      prevYearPeriod,
      webtufeDataset,
    });
  }

  const allSubgroups = groups.flatMap((g) => g.subgroups);
  const allItems = visibleRecords.map((rec) => rec.item);
  const totalObservationCount = allItems.reduce((acc, item) => acc + item.observations.length, 0);

  const latestWtRow = [...webtufeDataset.webtufe_monthly]
    .filter((r) => r.wt_mom !== null && r.wt_mom !== undefined)
    .sort((a, b) => a.period.localeCompare(b.period))
    .at(-1);

  const latestWebTufePeriod = latestWtRow?.period ?? latestPeriod;
  const latestWebTufeIsPrelim = Boolean(latestWtRow?.prelim);
  const latestWebTufeYoY = latestWtRow?.wt_yoy ?? null;
  const latestWebTufeMoM = latestWtRow?.wt_mom ?? null;
  const latestWebTufeFoodYoY = latestWtRow?.food_wt_yoy ?? null;
  const latestWebTufeFoodMoM = latestWtRow?.food_wt_mom ?? null;

  const latestIndex = latestHeadline.index;
  const cumulativeChange = Number((latestIndex - 100).toFixed(2));

  const dataQuality = computeDataQuality(
    groups,
    getGroupWeight,
    weightTotal,
    latestWebTufeIsPrelim,
    activeWeightsByGroup,
    displayPeriods,
    latestPeriod
  );

  const deterministicHighlights = buildHeadlineHighlights(
    groups,
    allSubgroups,
    headlineSeries.length,
    latestWebTufeFoodYoY
  );
  const headlineHighlights = hasOverrides
    ? deterministicHighlights
    : resolveDailyHighlights(groups, allSubgroups, latestPeriod, deterministicHighlights);

  return {
    displayStartPeriod: DISPLAY_START_PERIOD,
    displayMonthCount: headlineSeries.length,
    periods: displayPeriods,
    latestPeriod,
    previousYearPeriod: prevYearPeriod,
    lastDataUpdated,
    chainLinkYears: [...chainLinkYearSet].sort((a, b) => a - b),
    stagedChainSeriesCount: allRecords.filter(
      (rec) =>
        !rec.item.inIndex &&
        Boolean(rec.item.chainFromPeriod) &&
        (rec.item.chainWeight ?? 0) > 0
    ).length,
    latestIndex,
    cumulativeChange,
    latestWebTufePeriod,
    latestWebTufeIsPrelim,
    latestWebTufeYoY,
    latestWebTufeMoM,
    latestWebTufeFoodYoY,
    latestWebTufeFoodMoM,
    latestFoodSubgroups,
    weightProfile,
    weightSource: resolvedStudentWeights.weightSource,
    dataQuality,
    headlineHighlights,
    groups,
    allSubgroups,
    totalSubgroupCount: allSubgroups.length,
    allItems,
    headlineSeries,
    latestHeadline,
    previousHeadline,
    totalSeriesCount: allItems.length,
    indexedSeriesCount: allItems.filter((i) => i.inIndex).length,
    pendingBaselineCount: allRecords.length - visibleRecords.length,
    totalObservationCount,
    coveredTuikWeightTotal: webtufeDataset.tuik_2026_weights.covered_total,
    excludedTuikGroups: webtufeDataset.tuik_2026_weights.excluded_groups.map((ex) => ({
      name: ex.name,
      weight: ex.weight,
    })),
    ...(hasOverrides
      ? {}
      : {
          editorialMonthlySummaries: getEditorialMonthlySummariesForProfile(weightProfile),
        }),
  };
}
